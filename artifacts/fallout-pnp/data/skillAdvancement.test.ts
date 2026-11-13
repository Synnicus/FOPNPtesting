import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySkillPointOperation,
  canChangeSkillTag,
  canChangeSkillTags,
  rebaseSkillValue,
  reconcileUnspentSkillPoints,
} from './skillAdvancement.ts';
import { calcBaseSkills } from './derived.ts';
import {
  applyImmediateTraitSpecial,
  calculateSkillPointsPerLevel,
  calculateTotalSkillPointPool,
} from './effectiveRules.ts';
import {
  reverseCustomPerkOneTimeGrants,
  syncCustomPerkOneTimeGrants,
} from './customRules.ts';
import { refundPerk } from './perkRefund.ts';
import type { Character, CustomPerkDefinition, SPECIALStats } from '../context/types.ts';

test('normal skill spends one point for +1%', () => {
  assert.deepEqual(
    applySkillPointOperation({
      currentValue: 40,
      baseValue: 35,
      unspentSkillPoints: 3,
      tagged: false,
      direction: 1,
    }),
    { skillValue: 41, unspentSkillPoints: 2, changed: true },
  );
});

test('tagged skill spends one point for +2%', () => {
  assert.deepEqual(
    applySkillPointOperation({
      currentValue: 40,
      baseValue: 35,
      unspentSkillPoints: 3,
      tagged: true,
      direction: 1,
    }),
    { skillValue: 42, unspentSkillPoints: 2, changed: true },
  );
});

test('tagged refund reverses one +2% operation and refunds one point', () => {
  assert.deepEqual(
    applySkillPointOperation({
      currentValue: 42,
      baseValue: 40,
      unspentSkillPoints: 0,
      tagged: true,
      direction: -1,
    }),
    { skillValue: 40, unspentSkillPoints: 1, changed: true },
  );
});

test('refund cannot cross below base, including legacy odd tagged offsets', () => {
  assert.deepEqual(
    applySkillPointOperation({
      currentValue: 41,
      baseValue: 40,
      unspentSkillPoints: 0,
      tagged: true,
      direction: -1,
    }),
    { skillValue: 40, unspentSkillPoints: 1, changed: true },
  );
  assert.equal(
    applySkillPointOperation({
      currentValue: 40,
      baseValue: 40,
      unspentSkillPoints: 0,
      tagged: true,
      direction: -1,
    }).changed,
    false,
  );
});

test('skill cannot increase without an unspent point', () => {
  assert.equal(
    applySkillPointOperation({
      currentValue: 40,
      baseValue: 35,
      unspentSkillPoints: 0,
      tagged: true,
      direction: 1,
    }).changed,
    false,
  );
});

test('tag changes are locked after tagged or untagged allocations to conserve points', () => {
  const taggedPurchase = applySkillPointOperation({
    currentValue: 40,
    baseValue: 40,
    unspentSkillPoints: 1,
    tagged: true,
    direction: 1,
  });
  assert.equal(canChangeSkillTags([taggedPurchase.skillValue], [40]), false);
  const taggedRefund = applySkillPointOperation({
    currentValue: taggedPurchase.skillValue,
    baseValue: 40,
    unspentSkillPoints: taggedPurchase.unspentSkillPoints,
    tagged: true,
    direction: -1,
  });
  assert.deepEqual(taggedRefund, { skillValue: 40, unspentSkillPoints: 1, changed: true });
  assert.equal(canChangeSkillTags([taggedRefund.skillValue], [40]), true);

  const normalPurchase = applySkillPointOperation({
    currentValue: 40,
    baseValue: 40,
    unspentSkillPoints: 1,
    tagged: false,
    direction: 1,
  });
  assert.equal(canChangeSkillTags([normalPurchase.skillValue], [40]), false);
  const normalRefund = applySkillPointOperation({
    currentValue: normalPurchase.skillValue,
    baseValue: 40,
    unspentSkillPoints: normalPurchase.unspentSkillPoints,
    tagged: false,
    direction: -1,
  });
  assert.deepEqual(normalRefund, { skillValue: 40, unspentSkillPoints: 1, changed: true });
  assert.equal(canChangeSkillTags([normalRefund.skillValue], [40]), true);
  assert.equal(canChangeSkillTags([40, 55], [40, 55]), true);
});

test('tag changes lock only the skill whose purchased offset would be revalued', () => {
  assert.equal(canChangeSkillTag(42, 40), false);
  assert.equal(canChangeSkillTag(35, 35), true);
  assert.equal(canChangeSkillTag(34, 35), true);
  assert.equal(canChangeSkillTags([42, 35], [40, 35]), false);
});

test('a race-induced base increase preserves a tagged purchase and its lock', () => {
  const purchase = applySkillPointOperation({
    currentValue: 40,
    baseValue: 40,
    unspentSkillPoints: 1,
    tagged: true,
    direction: 1,
  });
  const newBase = 50;
  const rebasedValue = rebaseSkillValue(purchase.skillValue, 40, newBase);
  assert.equal(rebasedValue, 52);
  assert.equal(canChangeSkillTags([rebasedValue], [newBase]), false);

  const refund = applySkillPointOperation({
    currentValue: rebasedValue,
    baseValue: newBase,
    unspentSkillPoints: purchase.unspentSkillPoints,
    tagged: true,
    direction: -1,
  });
  assert.deepEqual(refund, { skillValue: newBase, unspentSkillPoints: 1, changed: true });
  assert.equal(canChangeSkillTags([refund.skillValue], [newBase]), true);
});

test('a lower-Intelligence race changes the pool without changing points already spent', () => {
  // Human INT 5 at level 1: 15 total, one point spent.
  const reconciled = reconcileUnspentSkillPoints(14, 15, 13);
  assert.equal(reconciled, 12);
  assert.equal(13 - reconciled, 1);

  // Refunding that one purchase returns to the full new pool, not beyond it.
  assert.equal(reconciled + 1, 13);
});

test('pool reductions preserve overspend debt so refunds cannot mint points', () => {
  const oldBase = 40;
  const purchasedValue = oldBase + 15;
  let unspent = reconcileUnspentSkillPoints(0, 15, 13);
  let skillValue = purchasedValue;
  assert.equal(unspent, -2);

  for (let i = 0; i < 15; i += 1) {
    const refund = applySkillPointOperation({
      currentValue: skillValue,
      baseValue: oldBase,
      unspentSkillPoints: unspent,
      tagged: false,
      direction: -1,
    });
    assert.equal(refund.changed, true);
    skillValue = refund.skillValue;
    unspent = refund.unspentSkillPoints;
  }

  assert.equal(skillValue, oldBase);
  assert.equal(unspent, 13);
  assert.equal(canChangeSkillTags([skillValue], [oldBase]), true);
});

test('Intelligence-granting perk refunds restore the pool and preserve debt and skill offsets', () => {
  const perk: CustomPerkDefinition = {
    id: 'intelligence-training',
    name: 'Intelligence Training',
    description: 'A permanent Intelligence increase.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    effects: [{
      id: 'intelligence-grant',
      kind: 'specialBonus',
      special: 'intelligence',
      value: 1,
      application: 'oneTime',
    }],
  };
  const special: SPECIALStats = {
    strength: 5,
    perception: 5,
    endurance: 5,
    charisma: 5,
    intelligence: 5,
    agility: 5,
    luck: 5,
  };
  const baseSkills = calcBaseSkills(special);
  const initial = {
    special,
    traits: [],
    level: 2,
    unspentSkillPoints: -10,
    skills: { ...baseSkills, science: baseSkills.science + 7 },
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const poolTotal = (character: Character) =>
    calculateSkillPointsPerLevel(character.special.intelligence, character.traits)
      * character.level;
  const applyRankChange = (
    character: Character,
    previousRank: number,
    targetRank: number,
  ): Character => {
    const oldTotal = poolTotal(character);
    const updated = {
      ...character,
      perks: character.perks.map(owned => owned.perkId === perk.id
        ? { ...owned, rank: targetRank }
        : owned),
    };
    const withGrants = syncCustomPerkOneTimeGrants(updated, perk, previousRank, targetRank);
    return {
      ...withGrants,
      unspentSkillPoints: reconcileUnspentSkillPoints(
        character.unspentSkillPoints,
        oldTotal,
        poolTotal(withGrants),
      ),
    };
  };

  const rankOne = applyRankChange(initial, 0, 1);
  assert.equal(rankOne.special.intelligence, 6);
  assert.equal(poolTotal(rankOne), 34);
  assert.equal(rankOne.unspentSkillPoints, -6);

  const rankTwo = applyRankChange(rankOne, 1, 2);
  assert.equal(rankTwo.special.intelligence, 7);
  assert.equal(poolTotal(rankTwo), 38);
  assert.equal(rankTwo.unspentSkillPoints, -2);

  const refunded = applyRankChange(rankTwo, 2, 1);
  assert.equal(refunded.perks[0].rank, 1);
  assert.equal(refunded.special.intelligence, 6);
  assert.equal(poolTotal(refunded), 34);
  assert.equal(refunded.unspentSkillPoints, -6);
  assert.equal(refunded.skills.science, baseSkills.science + 4 + 7);
  assert.equal(refunded.skills.science - calcBaseSkills(refunded.special).science, 7);
  // Match the all-ranks refund flow: reverse recorded grants, remove the perk,
  // then reconcile the old and new pools without clamping signed debt.
  const removedPerk = refundPerk(rankTwo.perks, perk.id);
  const withoutGrants = reverseCustomPerkOneTimeGrants(rankTwo, perk.id);
  const updatedWithoutPerk = { ...withoutGrants, perks: removedPerk.perks };
  const allRanksRefunded = {
    ...updatedWithoutPerk,
    unspentSkillPoints: reconcileUnspentSkillPoints(
      rankTwo.unspentSkillPoints,
      poolTotal(rankTwo),
      poolTotal(updatedWithoutPerk),
    ),
  };

  assert.equal(allRanksRefunded.perks.some(owned => owned.perkId === perk.id), false);
  assert.equal(allRanksRefunded.special.intelligence, 5);
  assert.equal(poolTotal(allRanksRefunded), 30);
  assert.equal(allRanksRefunded.unspentSkillPoints, -10);
  assert.equal(allRanksRefunded.skills.science, baseSkills.science + 7);
  assert.equal(allRanksRefunded.skills.science - calcBaseSkills(allRanksRefunded.special).science, 7);
});

test('one-rank Intelligence perk grants and refunds use Skilled and Gifted skill-point modifiers', () => {
  const perk: CustomPerkDefinition = {
    id: 'intelligence-training-trait-test',
    name: 'Intelligence Training',
    description: 'A permanent Intelligence increase.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{
      id: 'intelligence-grant',
      kind: 'specialBonus',
      special: 'intelligence',
      value: 1,
      application: 'oneTime',
    }],
  };
  const traits = ['skilled', 'gifted'] as const;

  for (const trait of traits) {
    const special: SPECIALStats = {
      strength: 5,
      perception: 5,
      endurance: 5,
      charisma: 5,
      intelligence: 5,
      agility: 5,
      luck: 5,
    };
    const baseSkills = calcBaseSkills(special);
    const initial = {
      special,
      traits: [trait],
      level: 2,
      unspentSkillPoints: -10,
      skills: { ...baseSkills, science: baseSkills.science + 7 },
      perks: [],
    } as unknown as Character;
    const poolTotal = (character: Character) => {
      const traitAdjusted = applyImmediateTraitSpecial(character.special, character.traits);
      return calculateTotalSkillPointPool(
        traitAdjusted.intelligence,
        character.traits,
        character.level,
      );
    };
    const initialPool = poolTotal(initial);
    const expectedInitialPool = trait === 'skilled' ? 40 : 24;
    assert.equal(initialPool, expectedInitialPool, `${trait}: level-two pool uses trait formula`);
    const withGrant = syncCustomPerkOneTimeGrants(
      { ...initial, perks: [{ perkId: perk.id, rank: 1 }] },
      perk,
      0,
      1,
    );
    const afterGrant = {
      ...withGrant,
      unspentSkillPoints: reconcileUnspentSkillPoints(
        initial.unspentSkillPoints,
        initialPool,
        poolTotal(withGrant),
      ),
    };

    assert.equal(afterGrant.special.intelligence, 6, `${trait}: Intelligence grant applied`);
    assert.equal(poolTotal(afterGrant), expectedInitialPool + 4, `${trait}: granted Intelligence updates total pool`);
    assert.equal(afterGrant.unspentSkillPoints, -6, `${trait}: signed debt preserved`);
    assert.equal(
      afterGrant.skills.science - calcBaseSkills(afterGrant.special).science,
      7,
      `${trait}: purchased skill offset preserved`,
    );

    const refunded = refundPerk(afterGrant.perks, perk.id);
    const withoutGrant = reverseCustomPerkOneTimeGrants(afterGrant, perk.id);
    const afterRefundBase = { ...withoutGrant, perks: refunded.perks };
    const afterRefund = {
      ...afterRefundBase,
      unspentSkillPoints: reconcileUnspentSkillPoints(
        afterGrant.unspentSkillPoints,
        poolTotal(afterGrant),
        poolTotal(afterRefundBase),
      ),
    };

    assert.equal(afterRefund.perks.length, 0, `${trait}: perk rank refunded`);
    assert.equal(afterRefund.special.intelligence, 5, `${trait}: Intelligence grant reversed`);
    assert.equal(poolTotal(afterRefund), initialPool, `${trait}: total pool restored`);
    assert.equal(afterRefund.unspentSkillPoints, -10, `${trait}: signed debt restored`);
    assert.equal(
      afterRefund.skills.science - calcBaseSkills(afterRefund.special).science,
      7,
      `${trait}: purchased skill offset preserved after refund`,
    );
  }
});