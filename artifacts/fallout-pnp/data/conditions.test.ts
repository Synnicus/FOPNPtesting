import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADDICTION_STATUS_IDS,
  CONDITION_IDS,
  applyTemporaryDerivedDeltas,
  computeConditionModifiers,
  computeTemporaryDerivedDeltas,
  getAllConditionDefinitions,
  findBuiltInConditionNameConflict,
  isCharacterAddictionList,
  isAddictionStatusId,
  isCampaignStatusDefinition,
  isHealingBlocked,
  normalizeCharacterAddictions,
  rememberDeletedChemName,
  setCharacterAddiction,
  resolveHpChange,
} from './conditions.ts';

test('addiction stages are tracked and updated independently per chem', () => {
  assert.deepEqual(ADDICTION_STATUS_IDS, [
    CONDITION_IDS.dependent,
    CONDITION_IDS.minorWithdrawal,
    CONDITION_IDS.majorWithdrawal,
    CONDITION_IDS.addictionRecovery,
  ]);
  assert.equal(isAddictionStatusId(CONDITION_IDS.majorWithdrawal), true);
  assert.equal(isAddictionStatusId(CONDITION_IDS.drunk), false);

  const jet = setCharacterAddiction(undefined, 'jet', CONDITION_IDS.minorWithdrawal);
  const multipleChems = setCharacterAddiction(jet, 'psycho', CONDITION_IDS.majorWithdrawal);
  const progressedJet = setCharacterAddiction(multipleChems, 'jet', CONDITION_IDS.addictionRecovery);
  assert.deepEqual(progressedJet, [
    { chemId: 'psycho', stage: CONDITION_IDS.majorWithdrawal },
    { chemId: 'jet', stage: CONDITION_IDS.addictionRecovery },
  ]);
  assert.equal(isCharacterAddictionList(progressedJet), true);
  assert.equal(isCharacterAddictionList([...progressedJet, progressedJet[0]]), false);

  const modifiers = computeConditionModifiers({ conditions: [], addictions: progressedJet });
  assert.deepEqual(modifiers.statMods, {
    agility: -3,
    perception: -3,
    endurance: -2,
    strength: -1,
  });
  assert.equal(modifiers.blocksHealing, true);
  assert.deepEqual(modifiers.active.map(condition => condition.sourceChemId), ['psycho', 'jet']);
  assert.notEqual(modifiers.active[0].id, modifiers.active[1].id);
});

test('custom chem names survive addiction updates, deletion, and normalization', () => {
  const addiction = setCharacterAddiction(undefined, 'custom-chem-1', CONDITION_IDS.minorWithdrawal, 'Ashen Tonic');
  const progressed = setCharacterAddiction(addiction, 'custom-chem-1', CONDITION_IDS.majorWithdrawal);
  const afterDelete = rememberDeletedChemName(progressed, 'custom-chem-1', 'Ashen Tonic');
  assert.deepEqual(afterDelete, [{
    chemId: 'custom-chem-1',
    stage: CONDITION_IDS.majorWithdrawal,
    lastKnownChemName: 'Ashen Tonic',
  }]);
  assert.deepEqual(normalizeCharacterAddictions(afterDelete), afterDelete);
  assert.equal(isCharacterAddictionList(afterDelete), true);
});

test('deleting a chem only updates its addiction name and preserves IDs and stages', () => {
  const addictions = [
    { chemId: 'custom-chem-1', stage: CONDITION_IDS.minorWithdrawal },
    { chemId: 'jet', stage: CONDITION_IDS.addictionRecovery },
  ];
  assert.deepEqual(rememberDeletedChemName(addictions, 'custom-chem-1', 'Ashen Tonic'), [
    { chemId: 'custom-chem-1', stage: CONDITION_IDS.minorWithdrawal, lastKnownChemName: 'Ashen Tonic' },
    { chemId: 'jet', stage: CONDITION_IDS.addictionRecovery },
  ]);
});

test('minor withdrawal applies AGI/PER penalties and blocks healing', () => {
  const char = { conditions: [CONDITION_IDS.minorWithdrawal] };
  assert.deepEqual(computeConditionModifiers(char), {
    statMods: { agility: -1, perception: -1 },
    blocksHealing: true,
    active: [
      {
        id: CONDITION_IDS.minorWithdrawal,
        name: 'Minor Withdrawal',
        description: '−1 Agility, −1 Perception. Cannot heal while active.',
        statMods: { agility: -1, perception: -1 },
        blocksHealing: true,
      },
    ],
  });
  assert.equal(isHealingBlocked(char), true);
});

test('major withdrawal and recovery penalties stack while unknown legacy strings are preserved and ignored', () => {
  const result = computeConditionModifiers({
    conditions: [CONDITION_IDS.majorWithdrawal, 'legacy-condition', CONDITION_IDS.addictionRecovery],
  });
  assert.deepEqual(result.statMods, {
    agility: -3,
    perception: -3,
    endurance: -2,
    strength: -1,
  });
  assert.equal(result.blocksHealing, true);
  assert.equal(result.active.length, 2);
});

test('addiction recovery lowers END without blocking healing', () => {
  const char = { conditions: [CONDITION_IDS.addictionRecovery] };
  assert.deepEqual(computeConditionModifiers(char).statMods, { endurance: -1 });
  assert.equal(isHealingBlocked(char), false);
  assert.equal(resolveHpChange({ ...char, currentHp: 4, maxHp: 10 }, 3), 7);
});

test('per-chem withdrawal blocks healing even when no legacy condition is present', () => {
  const character = {
    conditions: [],
    addictions: [{ chemId: 'jet', stage: CONDITION_IDS.minorWithdrawal }],
    currentHp: 4,
    maxHp: 10,
  };
  assert.equal(isHealingBlocked(character), true);
  assert.equal(resolveHpChange(character, 3), 4);
});

test('healing is blocked but damage still applies and clamps', () => {
  const char = { conditions: [CONDITION_IDS.minorWithdrawal], currentHp: 5, maxHp: 10 };
  assert.equal(resolveHpChange(char, 4), 5);
  assert.equal(resolveHpChange(char, -3), 2);
  assert.equal(resolveHpChange(char, -99), 0);
});

test('campaign statuses are visible by name but do not add unconfigured mechanical effects', () => {
  const status = {
    id: 'custom-status-marked',
    name: 'Marked by the Ash',
    description: 'A GM-tracked campaign status.',
    retired: true,
  };
  const definitions = getAllConditionDefinitions([status]);
  assert.equal(definitions.find(condition => condition.id === status.id)?.name, status.name);
  assert.deepEqual(computeConditionModifiers({ conditions: [status.id] }, [status]), {
    statMods: {},
    blocksHealing: false,
    active: [{
      id: status.id,
      name: status.name,
      description: status.description,
      statMods: {},
      blocksHealing: false,
      control: 'user-or-gm',
    }],
  });
  assert.equal(isCampaignStatusDefinition(status), true);
  assert.equal(isCampaignStatusDefinition({ ...status, retired: 'yes' }), false);
  assert.equal(isCampaignStatusDefinition({ ...status, id: CONDITION_IDS.drunk }), false);
});

test('campaign status names match built-in condition labels regardless of case or surrounding spaces', () => {
  assert.equal(findBuiltInConditionNameConflict('  dRuNk  '), 'Drunk');
  assert.equal(findBuiltInConditionNameConflict(' MINOR WITHDRAWAL '), 'Minor Withdrawal');
  assert.equal(findBuiltInConditionNameConflict('A campaign-specific status'), undefined);
  assert.equal(findBuiltInConditionNameConflict('   '), undefined);

  const savedStatus = {
    id: 'custom-status-existing',
    name: 'Drunkard',
    description: 'An existing campaign status.',
  };
  assert.equal(isCampaignStatusDefinition(savedStatus), true);
  assert.equal(getAllConditionDefinitions([savedStatus]).find(
    condition => condition.name === savedStatus.name,
  )?.id, savedStatus.id);
});

test('working AGI and PER penalties propagate to AP, AC, and Sequence', () => {
  const stored = {
    strength: 5, perception: 5, endurance: 5, charisma: 5,
    intelligence: 5, agility: 5, luck: 5,
  };
  const deltas = computeTemporaryDerivedDeltas(stored, { ...stored, perception: 2, agility: 2 });
  assert.deepEqual(deltas, { maxAP: -1, armorClass: -3, sequence: -6 });
  assert.deepEqual(
    applyTemporaryDerivedDeltas({ maxAP: 7, armorClass: 5, sequence: 10 }, deltas),
    { maxAP: 6, armorClass: 2, sequence: 4 },
  );
});