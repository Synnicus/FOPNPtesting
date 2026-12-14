import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import {
  areaVehicleSystemSelectionMissing,
  areaDamageProfileToAttack,
  assignDirectHitToNearestZone,
  buildAreaDamageZones,
  createCustomAmmoAreaDamageProfiles,
  createCustomWeaponAreaDamageProfiles,
  directHitHasValidZone,
  VEHICLE_CANNON_AREA_PROFILES,
  type AreaAttack,
} from './areaEffects.ts';
import { submitAreaAttackOnce } from './areaAttackSubmission.ts';
import { resolveEquippedAmmoType } from './ammo.ts';
import { resolveAmmoDamageComponents } from './attackResolution.ts';
import { CRITICAL_HIT_TABLE, resolveVehicleCriticalHit } from './criticals.ts';
import { applyVehicleBlastDamage, BUILT_IN_VEHICLES, spawnVehicleCharacter } from './vehicles.ts';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from './premades.ts';
import { createVehicleInitiativeEntry } from './initiativeSync.ts';
import { makeBoardToken } from './tacticalBoard.ts';
import {
  createCampaignBundle,
  parseCampaignFile,
  type CampaignStateSnapshot,
} from './portableExports.ts';
import type { AmmoType } from './ammo.ts';
import { EMPTY_NATURAL_PROTECTION, type Character, type Weapon } from '../context/types.ts';

const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

test('vehicle blast overkill reduces Structure and every selected system to zero HP', () => {
  const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  assert.ok(humvee);
  const spawned = spawnVehicleCharacter(humvee, 'vehicle-blast-overkill');
  const structure = spawned.vehicle!.systems.find(system => system.kind === 'structure')!;
  const engine = spawned.vehicle!.systems.find(system => system.kind === 'engine')!;
  const tire = spawned.vehicle!.systems.find(system => system.kind === 'tire')!;
  const selectedSystemIds = [engine.id, tire.id];
  const vehicle = {
    ...spawned.vehicle!,
    systems: spawned.vehicle!.systems.map(system => ({
      ...system,
      currentHp: system.id === structure.id ? 4
        : selectedSystemIds.includes(system.id) ? 2
          : system.currentHp,
    })),
  };

  const damaged = applyVehicleBlastDamage(vehicle, 500, selectedSystemIds);

  for (const systemId of [structure.id, ...selectedSystemIds]) {
    assert.equal(
      damaged.systems.find(system => system.id === systemId)?.currentHp,
      0,
      `system ${systemId} cannot have negative HP after excess blast damage`,
    );
  }
});

test('normal weapon attacks pass imported EMP ammo and the selected vehicle system to AppContext', () => {
  assert.match(combatSource, /const loadedAmmo: AmmoType \| null = resolveEquippedAmmoType\(weapon, ammoTypeId, allAmmo\) \?\? null;/);
  assert.match(combatSource, /const empAttack = !!weapon\?\.emp \|\| !!loadedAmmo\?\.emp;/);
  assert.match(combatSource, /const explosiveVehicleAttack = !!weapon && \([\s\S]*?loadedAmmo\?\.components\?\.some\(component => component\.type === 'explosion'\)/);
  assert.match(combatSource, /applyCombatDamage\(attackReceipt\.current, defender\.id, totalDamage,[\s\S]*?selectedVehicleDamageSystem\?\.id, attacker\?\.id, empAttack, explosiveVehicleAttack, firePackHit,\s*!!critTableEntry\?\.bypassesArmor\)/);
  assert.match(combatSource, /if \(defender\?\.vehicle && empAttack\s*&&\s*\(!selectedVehicleDamageSystem \|\| !isVehicleSystemElectronic\(selectedVehicleDamageSystem\)\)\) return;/);
  assert.match(combatSource, /const vehicleSystemSelectionValid = !vehicleTargeting\s*\|\|\s*\(!!selectedVehicleSystem && \(!empAttack \|\| isVehicleSystemElectronic\(selectedVehicleSystem\)\)\);/);
  assert.match(combatSource, /if \(shot\.isCrit\) \{[\s\S]*?critMult = critMult \* 1\.5|if \(shot\.isCrit\) \{[\s\S]*?critMult = fx\.damageMultiplier/);
});

test('combat area selection passes its zone and multiple vehicle systems to AppContext', () => {
  const modal = combatSource.slice(
    combatSource.indexOf('function AreaAttackModal'),
    combatSource.indexOf('function CombatSkillModal'),
  );

  assert.match(modal, /return \{ \.\.\.previous, \[c\.id\]: zone\.id \};/);
  assert.match(modal, /current\.includes\(system\.id\)\s*\?\s*current\.filter\(id => id !== system\.id\)\s*:\s*\[\.\.\.current, system\.id\]/);
  assert.match(modal, /targetZones,/);
  assert.match(modal, /vehicleSystemTargets,/);
  assert.match(modal, /onApply\(\{\s*\.\.\.attackToApply,\s*vehicleSystemTargets:\s*vehicleSystemTargetsForApply,\s*\}, applyTargetIds\)/);
  assert.match(modal, /storedIds\.filter\(id => systems\.some\(candidate => candidate\.id === id\)\)/);
  assert.match(modal, /areaVehicleSystemSelectionMissing\(/);
  assert.match(modal, /submitAreaAttackOnce\(applyingRef,\s*\(\) => \{/);
  const summaryStart = modal.indexOf('{summary ? (');
  const summaryEnd = modal.indexOf(') : (', summaryStart);
  assert.ok(summaryStart >= 0 && summaryEnd > summaryStart, 'the result summary has a distinct render branch');
  const summaryView = modal.slice(summaryStart, summaryEnd);
  assert.match(modal, /summary \? 'Applied once\. Closing this summary will not apply it again\.'/);
  assert.doesNotMatch(summaryView, /aoe-apply|onApply\(/, 'the summary only reports results and cannot submit another blast');
});

test('direct-hit area target stays assigned to the nearest blast zone', () => {
  const zones = [
    { id: 'center', label: 'Center', minDistance: 0, maxDistance: 0, rangeUnit: 'hex' as const, effects: [] },
    {
      id: 'near',
      label: 'Near',
      minDistance: 1,
      maxDistance: 1,
      rangeUnit: 'hex' as const,
      effects: [{
        id: 'blast',
        kind: 'explosion' as const,
        damageDieCount: 0,
        damageDie: 0,
        damageBonus: 0,
        damageType: 'explosion' as const,
        rawDamage: 0,
      }],
    },
    {
      id: 'outer',
      label: 'Outer',
      minDistance: 2,
      maxDistance: 3,
      rangeUnit: 'hex' as const,
      effects: [{
        id: 'blast',
        kind: 'explosion' as const,
        damageDieCount: 0,
        damageDie: 0,
        damageBonus: 0,
        damageType: 'explosion' as const,
        rawDamage: 0,
      }],
    },
  ];
  const assigned = assignDirectHitToNearestZone(
    { direct: 'outer', bystander: 'outer' },
    'direct',
    zones,
  );
  assert.deepEqual(assigned, { direct: 'near', bystander: 'outer' });
  assert.deepEqual(
    assignDirectHitToNearestZone(assigned, 'direct', []),
    { bystander: 'outer' },
    'without any valid zone, the direct-hit target cannot remain assigned outside the blast',
  );

  const modal = combatSource.slice(
    combatSource.indexOf('function AreaAttackModal'),
    combatSource.indexOf('function CombatSkillModal'),
  );
  assert.match(modal, /assignDirectHitToNearestZone\(initialTargetZones,\s*initialAttack\.directHitTargetId,\s*initialZones\)/);
  assert.match(modal, /const resolvedTargetZones = assignDirectHitToNearestZone\(/);
  assert.match(modal, /const profileTargetIds = Object\.entries\(resolvedTargetZones\)/);
  assert.match(modal, /targetZones: resolvedTargetZones/);
  assert.match(modal, /disabled=\{initialAttack\?\.directHitTargetId === c\.id && zone\.id !== nearestBlastZoneId\}/);
  assert.match(modal, /if \(initialAttack\?\.directHitTargetId === c\.id && zone\.id !== nearestBlastZoneId\) return previous;/);
  assert.match(modal, /disabled=\{initialAttack\?\.directHitTargetId === c\.id\}/, 'direct-hit targets cannot be moved outside the blast');
});

test('opening a direct-hit profile without ranges blocks stale zones until a nearest zone exists', () => {
  const profile = {
    id: 'custom:missing-range-direct-hit',
    name: 'Missing range direct hit',
    rangeUnit: 'hex' as const,
    effects: [{
      id: 'blast',
      kind: 'explosion' as const,
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'explosion' as const,
    }],
  };
  const staleTargetZones = { direct: `${profile.id}:zone:5` };
  const initialZones = buildAreaDamageZones(profile, {}, { blast: 6 });
  const resolvedOnOpen = assignDirectHitToNearestZone(staleTargetZones, 'direct', initialZones);

  assert.deepEqual(initialZones, [], 'a profile without configured ranges has no blast zones');
  assert.deepEqual(resolvedOnOpen, {}, 'opening the modal removes its stale direct-hit zone');
  assert.equal(directHitHasValidZone(resolvedOnOpen, 'direct', initialZones), false);
  const submittedWithoutRange = { targetZones: resolvedOnOpen };
  assert.equal(Object.hasOwn(submittedWithoutRange.targetZones, 'direct'), false);

  const configuredZones = buildAreaDamageZones(profile, { [profile.id]: { blast: 3 } }, { blast: 6 });
  const resolvedAfterRange = assignDirectHitToNearestZone(resolvedOnOpen, 'direct', configuredZones);
  assert.equal(directHitHasValidZone(resolvedAfterRange, 'direct', configuredZones), true);
  assert.equal(resolvedAfterRange.direct, configuredZones[0].id, 'the impact point returns to the nearest valid zone');

  const modal = combatSource.slice(
    combatSource.indexOf('function AreaAttackModal'),
    combatSource.indexOf('function CombatSkillModal'),
  );
  assert.match(modal, /directHitZoneMissing[\s\S]*?directHitHasValidZone\(resolvedTargetZones/);
  assert.match(modal, /disabled=\{[\s\S]*?directHitZoneMissing/);
  assert.match(modal, /if \(directHitZoneMissing\) return;/);
  assert.match(modal, /targetZones:\s*resolvedTargetZones/);
});

test('editing a missing blast range while open moves only the direct hit to the new nearest zone', () => {
  const profile = {
    id: 'custom:range-edit-regression',
    name: 'Range edit regression',
    rangeUnit: 'hex' as const,
    effects: [
      {
        id: 'blast',
        kind: 'explosion' as const,
        damageDieCount: 0,
        damageDie: 0,
        damageBonus: 0,
        damageType: 'explosion' as const,
        radius: 5,
      },
      {
        id: 'fragmentation',
        kind: 'explosion' as const,
        damageDieCount: 0,
        damageDie: 0,
        damageBonus: 0,
        damageType: 'explosion' as const,
      },
    ],
  };
  const initialZones = buildAreaDamageZones(profile, {}, { blast: 10, fragmentation: 4 });
  const initialTargetZones = {
    direct: initialZones[0].id,
    bystander: initialZones[0].id,
  };

  // This models saving the missing range while the modal stays open: its
  // updated rangeOverrides prop rebuilds the available zones immediately.
  const updatedZones = buildAreaDamageZones(
    profile,
    { [profile.id]: { fragmentation: 2 } },
    { blast: 10, fragmentation: 4 },
  );
  const updatedTargetZones = assignDirectHitToNearestZone(
    initialTargetZones,
    'direct',
    updatedZones,
  );
  const submittedAttack: AreaAttack = {
    kind: 'explosion',
    rawDamage: 10,
    profileId: profile.id,
    zones: updatedZones,
    targetZones: updatedTargetZones,
    directHitTargetId: 'direct',
  };

  assert.equal(updatedZones[0].id, `${profile.id}:zone:2`);
  assert.equal(submittedAttack.targetZones?.direct, updatedZones[0].id);
  assert.equal(
    submittedAttack.targetZones?.bystander,
    initialTargetZones.bystander,
    'editing the impact range must not change another target’s selected zone',
  );

  const modal = combatSource.slice(
    combatSource.indexOf('function AreaAttackModal'),
    combatSource.indexOf('function CombatSkillModal'),
  );
  assert.match(modal, /onSaveRange\(areaProfile\.id,\s*componentId,\s*range\)/);
  assert.match(modal, /const areaZones = areaProfile\s*\? buildAreaDamageZones\(\s*areaProfile,\s*rangeOverrides/);
  assert.match(modal, /setTargetZones\(previous => assignDirectHitToNearestZone\([\s\S]*?areaZones,\s*\)\);\s*\},\s*\[visible,\s*initialAttack\?\.directHitTargetId,\s*nearestBlastZoneId\]\)/);
  assert.match(modal, /targetZones:\s*resolvedTargetZones/);
});

test('area blast system validation ignores stale systems but requires a valid added system', () => {
  const eligible = ['engine', 'drive'];
  assert.equal(areaVehicleSystemSelectionMissing(['structure', 'engine'], eligible, false), false);
  assert.equal(areaVehicleSystemSelectionMissing(['removed-system', 'drive'], eligible, false), false);
  assert.equal(areaVehicleSystemSelectionMissing(['structure'], eligible, false), true);
  assert.equal(areaVehicleSystemSelectionMissing(['engine', 'drive'], eligible, true), true);
  assert.equal(areaVehicleSystemSelectionMissing(['removed-system', 'engine'], eligible, true), false);
});

test('AOE sheet renders in the combat visualizer overlay instead of a competing root modal', () => {
  const visualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  const modal = combatSource.slice(
    combatSource.indexOf('function AreaAttackModal'),
    combatSource.indexOf('function CombatSkillModal'),
  );
  assert.match(combatSource, /visible=\{showAreaAttack && !showBoard\}/);
  assert.match(combatSource, /areaAttackPopup=\{showAreaAttack \? \([\s\S]*?<AreaAttackModal visible inline/);
  assert.match(visualizer, /\{p\.areaAttackPopup\}/);
  assert.match(modal, /testID="combat-visualizer-area-attack-popup-layer"/);
});

test('AppContext applies vehicle blasts once and confines multi-vehicle EMP to chosen electronics', async () => {
  const storageUrl = 'test:vehicle-blast-storage';
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@react-native-async-storage/async-storage') {
        return { url: storageUrl, shortCircuit: true };
      }
      if (specifier === 'react-native' || specifier === 'expo-file-system') {
        return { url: `test:${specifier}`, shortCircuit: true };
      }
      if (specifier.startsWith('@/')) {
        return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      }
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === storageUrl) {
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export default globalThis.__vehicleBlastStorage;',
        };
      }
      if (url === 'test:react-native') {
        return { format: 'module', shortCircuit: true, source: "export const Platform = { OS: 'web' };" };
      }
      if (url === 'test:expo-file-system') {
        return { format: 'module', shortCircuit: true, source: 'export class Directory {} export const Paths = {};' };
      }
      if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
        return {
          format: 'module',
          shortCircuit: true,
          source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React },
          }).outputText,
        };
      }
      return nextLoad(url, context);
    },
  });
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __vehicleBlastStorage?: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: string): Promise<void>;
    };
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let storedCampaignSnapshot: string | null = null;
  globals.__vehicleBlastStorage = {
    async getItem() {
      return storedCampaignSnapshot;
    },
    async setItem(_key, value) {
      storedCampaignSnapshot = value;
    },
  };

  let renderer: ReactTestRenderer | undefined;
  try {
    const { AppProvider, useApp } = await import('../context/AppContext.tsx');
    let app: ReturnType<typeof useApp> | undefined;
    const current = () => app as ReturnType<typeof useApp>;
    function Consumer() {
      app = useApp();
      return null;
    }

    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    assert.ok(app);

    const wreckageVehicle = {
      ...spawnVehicleCharacter(
        BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee')!,
        'wreckage-escape-vehicle',
      ),
    };
    const otherVehicle = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee')!,
      'wreckage-escape-other-vehicle',
    );
    const trapped = {
      ...createCharacterFromPremade(
        PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
        'wreckage-escape-trapped',
      ),
      wreckageEscape: {
        vehicleCharacterId: wreckageVehicle.id,
        roundsRemaining: 3,
        brokenLimb: true,
      },
    };
    const injuredHelper = {
      ...createCharacterFromPremade(
        PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
        'wreckage-escape-injured-helper',
      ),
      injuries: [{
        id: 'wreckage-escape-helper-injury',
        location: 'leftArm' as const,
        severity: 'crippled' as const,
        description: 'Injured helper',
        toHitPenalty: 0,
        skillPenalty: {},
        movementPenalty: 0,
        isActive: true,
      }],
    };
    const otherVehicleHelper = createCharacterFromPremade(
      PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
      'wreckage-escape-other-vehicle-helper',
    );
    const eligibleHelper = createCharacterFromPremade(
      PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
      'wreckage-escape-eligible-helper',
    );
    wreckageVehicle.vehicleCrew = {
      pilotCharacterId: eligibleHelper.id,
      passengerCharacterIds: { '1': trapped.id, '2': injuredHelper.id },
      restrainedCharacterIds: [trapped.id],
    };
    otherVehicle.vehicleCrew = { pilotCharacterId: otherVehicleHelper.id };
    await act(async () => {
      current().addCharacter(wreckageVehicle);
      current().addCharacter(otherVehicle);
      current().addCharacter(trapped);
      current().addCharacter(injuredHelper);
      current().addCharacter(otherVehicleHelper);
      current().addCharacter(eligibleHelper);
    });
    const makeCharacterTurnEntry = (character: Character, initiative: number) => ({
      id: `wreckage-escape-entry-${character.id}`,
      characterId: character.id,
      name: character.name,
      initiative,
      sequence: character.sequence,
      currentAP: character.maxAP,
      maxAP: character.maxAP,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
      armorClass: character.armorClass,
      tempAC: 0,
      position: character.position,
      hasActed: false,
      isActive: false,
    });
    await act(async () => current().startCombat([
      makeCharacterTurnEntry(trapped, 40),
      makeCharacterTurnEntry(injuredHelper, 30),
      makeCharacterTurnEntry(otherVehicleHelper, 20),
      makeCharacterTurnEntry(eligibleHelper, 10),
    ]));
    assert.equal(current().activeEntryId, `wreckage-escape-entry-${trapped.id}`);
    let helpResult = true;
    await act(async () => {
      helpResult = current().helpWreckageCrew(eligibleHelper.id, trapped.id);
    });
    assert.equal(helpResult, false, 'an eligible ally cannot help outside their own turn');
    assert.equal(
      current().characters.find(character => character.id === trapped.id)?.wreckageEscape?.roundsRemaining,
      3,
      'an out-of-turn attempt leaves the escape countdown unchanged',
    );

    await act(async () => current().nextTurn());
    assert.equal(current().activeEntryId, `wreckage-escape-entry-${injuredHelper.id}`);
    assert.equal(
      current().characters.find(character => character.id === trapped.id)?.wreckageEscape?.roundsRemaining,
      2,
      'the trapped survivor uses one escape round when their turn ends',
    );
    helpResult = true;
    await act(async () => {
      helpResult = current().helpWreckageCrew(injuredHelper.id, trapped.id);
    });
    assert.equal(helpResult, false, 'a same-vehicle ally with an active injury cannot help');
    assert.equal(
      current().characters.find(character => character.id === trapped.id)?.wreckageEscape?.roundsRemaining,
      2,
      'an injured helper leaves the countdown unchanged',
    );

    await act(async () => current().nextTurn());
    assert.equal(current().activeEntryId, `wreckage-escape-entry-${otherVehicleHelper.id}`);
    helpResult = true;
    await act(async () => {
      helpResult = current().helpWreckageCrew(otherVehicleHelper.id, trapped.id);
    });
    assert.equal(helpResult, false, 'an ally in a different vehicle cannot help');
    assert.equal(
      current().characters.find(character => character.id === trapped.id)?.wreckageEscape?.roundsRemaining,
      2,
      'a helper from another vehicle leaves the countdown unchanged',
    );

    await act(async () => current().nextTurn());
    assert.equal(current().activeEntryId, `wreckage-escape-entry-${eligibleHelper.id}`);
    helpResult = false;
    await act(async () => {
      helpResult = current().helpWreckageCrew(eligibleHelper.id, trapped.id);
    });
    assert.equal(helpResult, true, 'an uninjured same-vehicle ally can help on their active turn');
    assert.equal(
      current().characters.find(character => character.id === trapped.id)?.wreckageEscape,
      undefined,
      'help frees the survivor before the remaining escape rounds elapse',
    );
    assert.equal(
      current().characters.find(character => character.id === eligibleHelper.id)?.currentAP,
      0,
      'help spends the helper’s full turn',
    );
    assert.equal(
      current().initiativeEntries.find(entry => entry.characterId === eligibleHelper.id)?.currentAP,
      0,
      'the helper’s initiative entry also records the spent turn',
    );
    const updatedWreckageVehicle = current().characters.find(character => character.id === wreckageVehicle.id)!;
    assert.equal(
      Object.values(updatedWreckageVehicle.vehicleCrew?.passengerCharacterIds ?? {}).includes(trapped.id),
      false,
      'help removes the survivor from their vehicle seat',
    );
    assert.equal(
      updatedWreckageVehicle.vehicleCrew?.restrainedCharacterIds?.includes(trapped.id),
      false,
      'help removes the survivor from the vehicle restraint list',
    );
    await act(async () => current().endCombat());

    const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
    assert.ok(humvee);
    const vehicle = spawnVehicleCharacter(humvee, 'blast-target');
    const structure = vehicle.vehicle!.systems.find(system => system.kind === 'structure')!;
    const engine = vehicle.vehicle!.systems.find(system => system.kind === 'engine')!;
    const tire = vehicle.vehicle!.systems.find(system => system.kind === 'tire')!;
    const drive = vehicle.vehicle!.systems.find(system => system.kind === 'drive')!;
    const blastZone = {
      id: 'near-zone',
      label: 'Near zone',
      minDistance: 0,
      maxDistance: 2,
      rangeUnit: 'hex' as const,
      effects: [{
        id: 'blast',
        label: 'Blast',
        kind: 'explosion' as const,
        damageType: 'explosion' as const,
        damageDieCount: 0,
        damageDie: 0,
        damageBonus: 0,
        rawDamage: 20,
      }],
    };
    const assignedBlast: AreaAttack = {
      kind: 'explosion',
      rawDamage: 20,
      damageType: 'explosion',
      profileId: 'vehicle-blast-test',
      zones: [blastZone],
      targetZones: { [vehicle.id]: blastZone.id },
      vehicleSystemTargets: { [vehicle.id]: [engine.id, tire.id] },
      directHitTargetId: vehicle.id,
    };

    await act(async () => current().addCharacter(vehicle));
    const blastSubmission = { current: false };
    let submittedBlastRequests = 0;
    await act(async () => {
      for (let tap = 0; tap < 3; tap++) {
        submitAreaAttackOnce(blastSubmission, () => {
          submittedBlastRequests++;
          current().applyAreaAttack(assignedBlast, [vehicle.id]);
        });
      }
    });
    assert.equal(submittedBlastRequests, 1, 'rapid apply taps submit one combat request');

    let updated = current().characters.find(character => character.id === vehicle.id)!;
    let receipt = current().areaAttackReceipt!;
    const blastDamage = receipt.results.find(result => result.targetId === vehicle.id)!.damage;
    assert.ok(blastDamage > 0, 'the selected blast zone should resolve positive damage');
    const directHitResult = receipt.results.find(result => result.targetId === vehicle.id)!;
    assert.equal(directHitResult.zoneId, blastZone.id);
    assert.equal(directHitResult.directHit, true, 'the cannon target remains identified as the blast impact point');
    assert.equal(updated.vehicle?.systems.find(system => system.id === structure.id)?.currentHp, structure.currentHp - blastDamage);
    assert.equal(updated.vehicle?.systems.find(system => system.id === engine.id)?.currentHp, engine.currentHp - blastDamage);
    assert.equal(updated.vehicle?.systems.find(system => system.id === tire.id)?.currentHp, tire.currentHp - blastDamage);
    assert.equal(updated.vehicle?.systems.find(system => system.id === drive.id)?.currentHp, drive.currentHp);
    assert.equal(updated.currentHp, structure.currentHp - blastDamage, 'combatant HP follows Structure without applying the blast twice');

    const secondBlastZone = {
      ...blastZone,
      id: 'far-zone',
      label: 'Far zone',
      effects: [{ ...blastZone.effects[0], rawDamage: 60 }],
    };
    const secondBlastVehicle = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
      'multi-vehicle-blast-target',
    );
    const unassignedBlastVehicle = spawnVehicleCharacter(humvee, 'unassigned-area-blast-target');
    const secondBlastStructure = secondBlastVehicle.vehicle!.systems.find(system => system.kind === 'structure')!;
    const secondBlastEngine = secondBlastVehicle.vehicle!.systems.find(system => system.kind === 'engine')!;
    const secondBlastTread = secondBlastVehicle.vehicle!.systems.find(system => system.kind === 'tread')!;
    const secondBlastControls = secondBlastVehicle.vehicle!.systems.find(system => system.kind === 'controls')!;
    await act(async () => {
      current().addCharacter(secondBlastVehicle);
      current().addCharacter(unassignedBlastVehicle);
    });
    const multiVehicleTargets = [vehicle.id, secondBlastVehicle.id, unassignedBlastVehicle.id];
    const assignedVehicleTargets = [vehicle.id, secondBlastVehicle.id];
    const multiVehicleBefore = Object.fromEntries(multiVehicleTargets.map(targetId => {
      const target = current().characters.find(character => character.id === targetId)!;
      return [targetId, target.vehicle!];
    }));
    await act(async () => {
      current().applyAreaAttack({
        ...assignedBlast,
        zones: [blastZone, secondBlastZone],
        targetZones: {
          [vehicle.id]: blastZone.id,
          [secondBlastVehicle.id]: secondBlastZone.id,
          [unassignedBlastVehicle.id]: 'removed-zone-from-old-area-profile',
        },
        vehicleSystemTargets: {
          [vehicle.id]: [engine.id, tire.id],
          [secondBlastVehicle.id]: [secondBlastEngine.id, secondBlastTread.id],
        },
        directHitTargetId: vehicle.id,
      }, multiVehicleTargets);
    });
    const multiVehicleReceipt = current().areaAttackReceipt!;
    assert.deepEqual(
      multiVehicleReceipt.results.map(result => result.targetId).sort(),
      [...assignedVehicleTargets].sort(),
      'one blast request produces results only for vehicles assigned to valid zones',
    );
    const multiVehicleDamage = new Map(
      multiVehicleReceipt.results.map(result => [result.targetId, result.damage]),
    );
    assert.ok(multiVehicleDamage.get(vehicle.id)! > 0);
    assert.ok(multiVehicleDamage.get(secondBlastVehicle.id)! > 0);
    assert.equal(multiVehicleReceipt.results.find(result => result.targetId === vehicle.id)?.zoneId, blastZone.id);
    assert.equal(multiVehicleReceipt.results.find(result => result.targetId === vehicle.id)?.directHit, true);
    assert.equal(multiVehicleReceipt.results.find(result => result.targetId === secondBlastVehicle.id)?.zoneId, secondBlastZone.id);
    assert.equal(multiVehicleReceipt.results.find(result => result.targetId === secondBlastVehicle.id)?.directHit, undefined);
    for (const [targetId, selectedSystems, untouchedSystems] of [
      [vehicle.id, [structure, engine, tire], [drive]],
      [secondBlastVehicle.id, [secondBlastStructure, secondBlastEngine, secondBlastTread], [secondBlastControls]],
    ] as const) {
      const after = current().characters.find(character => character.id === targetId)!;
      const before = multiVehicleBefore[targetId]!;
      const damage = multiVehicleDamage.get(targetId)!;
      for (const system of selectedSystems) {
        assert.equal(
          after.vehicle!.systems.find(candidate => candidate.id === system.id)?.currentHp,
          Math.max(0, before.systems.find(candidate => candidate.id === system.id)!.currentHp - damage),
          `${after.name}'s ${system.name} loses only its own zone damage once`,
        );
      }
      for (const system of untouchedSystems) {
        assert.equal(
          after.vehicle!.systems.find(candidate => candidate.id === system.id)?.currentHp,
          before.systems.find(candidate => candidate.id === system.id)!.currentHp,
          `${after.name}'s unselected ${system.name} is not damaged`,
        );
      }
      assert.equal(
        after.currentHp,
        after.vehicle!.systems.find(system => system.kind === 'structure')!.currentHp,
        `${after.name}'s combatant HP follows Structure without duplicate damage`,
      );
    }
    const unassignedAfter = current().characters.find(character => character.id === unassignedBlastVehicle.id)!;
    assert.equal(
      multiVehicleDamage.has(unassignedBlastVehicle.id),
      false,
      'a vehicle assigned to a removed zone is absent from the area-attack receipt',
    );
    assert.deepEqual(
      unassignedAfter.vehicle!.systems,
      multiVehicleBefore[unassignedBlastVehicle.id]!.systems,
      'a vehicle without a valid zone assignment takes no blast damage',
    );
    assert.equal(
      unassignedAfter.currentHp,
      multiVehicleBefore[unassignedBlastVehicle.id]!.systems.find(system => system.kind === 'structure')!.currentHp,
      'the unassigned vehicle combatant HP remains aligned with its unchanged Structure',
    );

    const beforeEmptyZoneAttack = current().characters.find(character => character.id === vehicle.id)!.vehicle!;
    await act(async () => {
      current().applyAreaAttack({ ...assignedBlast, zones: [] }, [vehicle.id]);
    });
    assert.deepEqual(
      current().areaAttackReceipt!.results,
      [],
      'an explicitly empty zone list cannot fall back to generic area damage',
    );
    assert.deepEqual(
      current().characters.find(character => character.id === vehicle.id)!.vehicle!.systems,
      beforeEmptyZoneAttack.systems,
      'an empty zone list leaves the vehicle systems unchanged',
    );

    const structureSelectedVehicle = spawnVehicleCharacter(humvee, 'structure-selected-blast-target');
    const structureSelected = structureSelectedVehicle.vehicle!.systems.find(system => system.kind === 'structure')!;
    const structureSelectedEngine = structureSelectedVehicle.vehicle!.systems.find(system => system.kind === 'engine')!;
    await act(async () => current().addCharacter(structureSelectedVehicle));
    const beforeStructureSelected = current().characters.find(
      character => character.id === structureSelectedVehicle.id,
    )!.vehicle!;
    await act(async () => {
      current().applyAreaAttack({
        ...assignedBlast,
        targetZones: { [structureSelectedVehicle.id]: blastZone.id },
        vehicleSystemTargets: {
          [structureSelectedVehicle.id]: [structureSelected.id, structureSelectedEngine.id],
        },
        directHitTargetId: structureSelectedVehicle.id,
      }, [structureSelectedVehicle.id]);
    });
    const afterStructureSelectedCharacter = current().characters.find(
      character => character.id === structureSelectedVehicle.id,
    )!;
    const afterStructureSelected = afterStructureSelectedCharacter.vehicle!;
    const structureSelectedDamage = current().areaAttackReceipt!.results.find(
      result => result.targetId === structureSelectedVehicle.id,
    )!.damage;
    assert.ok(structureSelectedDamage > 0, 'the Structure-selected blast resolves positive damage');
    for (const system of [structureSelected, structureSelectedEngine]) {
      assert.equal(
        afterStructureSelected.systems.find(candidate => candidate.id === system.id)?.currentHp,
        Math.max(0, beforeStructureSelected.systems.find(candidate => candidate.id === system.id)!.currentHp
          - structureSelectedDamage),
        `${system.name} loses the resolved blast damage exactly once when Structure is selected`,
      );
    }
    assert.equal(
      afterStructureSelectedCharacter.currentHp,
      afterStructureSelected.systems.find(system => system.kind === 'structure')!.currentHp,
      'combatant HP continues to follow Structure after the Structure-selected blast',
    );

    const staleSelectionVehicle = spawnVehicleCharacter(humvee, 'stale-system-blast-target');
    await act(async () => current().addCharacter(staleSelectionVehicle));
    const beforeStaleSelection = current().characters.find(
      character => character.id === staleSelectionVehicle.id,
    )!.vehicle!;
    await act(async () => {
      current().applyAreaAttack({
        ...assignedBlast,
        targetZones: { [staleSelectionVehicle.id]: blastZone.id },
        vehicleSystemTargets: {
          [staleSelectionVehicle.id]: ['removed-system-from-old-vehicle-model'],
        },
        directHitTargetId: staleSelectionVehicle.id,
      }, [staleSelectionVehicle.id]);
    });
    const afterStaleSelectionCharacter = current().characters.find(
      character => character.id === staleSelectionVehicle.id,
    )!;
    const afterStaleSelection = afterStaleSelectionCharacter.vehicle!;
    const staleSelectionDamage = current().areaAttackReceipt!.results.find(
      result => result.targetId === staleSelectionVehicle.id,
    )!.damage;
    assert.ok(staleSelectionDamage > 0, 'the stale-system blast still resolves positive damage');
    const staleSelectionStructure = beforeStaleSelection.systems.find(system => system.kind === 'structure')!;
    assert.equal(
      afterStaleSelection.systems.find(system => system.id === staleSelectionStructure.id)?.currentHp,
      Math.max(0, staleSelectionStructure.currentHp - staleSelectionDamage),
      'Structure takes the resolved blast damage exactly once despite the stale selected-system ID',
    );
    for (const system of beforeStaleSelection.systems.filter(system => system.kind !== 'structure')) {
      assert.equal(
        afterStaleSelection.systems.find(candidate => candidate.id === system.id)?.currentHp,
        system.currentHp,
        `stale selection leaves ${system.name} unchanged`,
      );
    }
    assert.equal(
      afterStaleSelectionCharacter.currentHp,
      afterStaleSelection.systems.find(system => system.kind === 'structure')!.currentHp,
      'combatant HP remains aligned with Structure after the stale-system blast',
    );

    const cannonProfile = VEHICLE_CANNON_AREA_PROFILES.find(
      profile => profile.id === 'vehicle-cannon:rheinmetall_120mm_gun',
    );
    assert.ok(cannonProfile, 'the M1A1-mounted 120mm cannon has a built-in area profile');
    const cannonZones = buildAreaDamageZones(cannonProfile, {}, { blast: 70, concussion: 6 });
    const cannonImpactZone = cannonZones.find(zone => zone.minDistance === 0);
    assert.ok(cannonImpactZone);
    assert.deepEqual(
      cannonImpactZone.effects.map(effect => effect.id),
      ['blast', 'concussion'],
      'the impact zone contains both the cannon blast and concussion effects',
    );
    const cannonTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
      'cannon-blast-target',
    );
    const cannonEngine = cannonTarget.vehicle!.systems.find(system => system.kind === 'engine')!;
    const cannonTread = cannonTarget.vehicle!.systems.find(system => system.kind === 'tread')!;
    const cannonControls = cannonTarget.vehicle!.systems.find(system => system.kind === 'controls')!;
    const cannonAttack: AreaAttack = {
      ...areaDamageProfileToAttack(cannonProfile),
      zones: cannonZones,
      targetZones: assignDirectHitToNearestZone({}, cannonTarget.id, cannonZones),
      vehicleSystemTargets: { [cannonTarget.id]: [cannonEngine.id, cannonTread.id] },
      directHitTargetId: cannonTarget.id,
    };
    await act(async () => current().addCharacter(cannonTarget));
    const cannonBefore = current().characters.find(character => character.id === cannonTarget.id)!.vehicle!;
    await act(async () => {
      current().applyAreaAttack(cannonAttack, [cannonTarget.id]);
    });
    const cannonAfterCharacter = current().characters.find(character => character.id === cannonTarget.id)!;
    const cannonAfter = cannonAfterCharacter.vehicle!;
    const cannonReceipt = current().areaAttackReceipt!.results.find(
      result => result.targetId === cannonTarget.id,
    )!;
    const cannonDamage = cannonReceipt.damage;
    assert.ok(cannonDamage > 0, 'the combined cannon effects resolve positive damage');
    assert.equal(cannonReceipt.zoneId, cannonImpactZone.id, 'the direct hit remains in the nearest impact zone');
    assert.equal(cannonReceipt.directHit, true, 'the receipt retains the direct-hit impact-point marker');
    assert.deepEqual(
      cannonReceipt.componentBreakdown?.map(component => component.split(':')[0]),
      ['Blast', 'Concussion'],
      'the receipt reports both resolved cannon effects',
    );
    for (const system of [
      cannonBefore.systems.find(candidate => candidate.kind === 'structure')!,
      cannonEngine,
      cannonTread,
    ]) {
      assert.equal(
        cannonAfter.systems.find(candidate => candidate.id === system.id)?.currentHp,
        Math.max(0, system.currentHp - cannonDamage),
        `${system.name} loses the aggregate cannon damage exactly once`,
      );
    }
    assert.equal(
      cannonAfter.systems.find(system => system.id === cannonControls.id)?.currentHp,
      cannonControls.currentHp,
      'the unselected Controls system remains unchanged',
    );
    assert.equal(
      cannonAfterCharacter.currentHp,
      Math.max(0, cannonBefore.systems.find(system => system.kind === 'structure')!.currentHp - cannonDamage),
      'combatant HP follows Structure without applying the cannon damage twice',
    );
    const expectedCannonSystemHp = new Map(
      cannonAfter.systems.map(system => [system.id, system.currentHp]),
    );
    let cannonCampaignSaved = false;
    await act(async () => {
      cannonCampaignSaved = await current().retryCampaignSave();
    });
    assert.equal(cannonCampaignSaved, true, 'the vehicle cannon damage is saved with the campaign');
    assert.ok(storedCampaignSnapshot, 'the saved cannon campaign snapshot is available for reload');

    await act(async () => renderer!.unmount());
    renderer = undefined;
    app = undefined;
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    assert.ok(app);
    const restoredCannon = current().characters.find(character => character.id === cannonTarget.id);
    assert.ok(restoredCannon?.vehicle, 'the cannon target restores from the saved campaign');
    for (const system of cannonAfter.systems) {
      assert.equal(
        restoredCannon.vehicle.systems.find(candidate => candidate.id === system.id)?.currentHp,
        expectedCannonSystemHp.get(system.id),
        `${system.name} retains its cannon damage state after campaign reload`,
      );
    }
    assert.equal(
      restoredCannon.currentHp,
      cannonAfterCharacter.currentHp,
      'combatant HP remains aligned with Structure after campaign reload',
    );

    const beforeEmp = current().characters.find(character => character.id === vehicle.id)!.vehicle!;
    const empAttack: AreaAttack = {
      ...assignedBlast,
      emp: true,
      vehicleSystemTargets: { [vehicle.id]: engine.id },
    };
    await act(async () => {
      current().applyAreaAttack(empAttack, [vehicle.id]);
    });

    updated = current().characters.find(character => character.id === vehicle.id)!;
    receipt = current().areaAttackReceipt!;
    const empDamage = receipt.results.find(result => result.targetId === vehicle.id)!.damage;
    assert.ok(empDamage > 0);
    assert.equal(updated.vehicle?.systems.find(system => system.id === engine.id)?.currentHp, beforeEmp.systems.find(system => system.id === engine.id)!.currentHp - empDamage);
    assert.equal(updated.vehicle?.systems.find(system => system.id === structure.id)?.currentHp, beforeEmp.systems.find(system => system.id === structure.id)!.currentHp);
    assert.equal(updated.vehicle?.systems.find(system => system.id === tire.id)?.currentHp, beforeEmp.systems.find(system => system.id === tire.id)!.currentHp);

    const beforeBlockedEmp = updated.vehicle!;
    await act(async () => {
      current().applyAreaAttack({
        ...empAttack,
        vehicleSystemTargets: { [vehicle.id]: tire.id },
      }, [vehicle.id]);
    });

    updated = current().characters.find(character => character.id === vehicle.id)!;
    receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === vehicle.id)?.damage, 0);
    assert.deepEqual(updated.vehicle?.systems, beforeBlockedEmp.systems, 'EMP must not damage a non-electronic system or Structure');

    const trackedVehicle = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm60a2')!,
      'tread-crash-target',
    );
    const trackedTread = trackedVehicle.vehicle!.systems.find(system => system.kind === 'tread')!;
    await act(async () => current().addCharacter(trackedVehicle));
    await act(async () => {
      current().startCombat([createVehicleInitiativeEntry(trackedVehicle)]);
      current().updateTacticalBoard(board => ({
        ...board,
        tokens: [...board.tokens, { ...makeBoardToken(trackedVehicle.id, { q: 5, r: 5 }, true), speedKph: 37 }],
      }));
    });
    await act(async () => {
      current().applyCombatDamage('tread-crash-direct', trackedVehicle.id, 41, 1, undefined, trackedTread.id);
    });
    let crash = current().pendingVehicleTreadCrashes[0];
    assert.equal(crash?.vehicleCharacterId, trackedVehicle.id);
    assert.equal(crash?.speedKph, 37, 'the board speed is captured before the vehicle is stopped');
    assert.equal(crash?.wasMoving, true);
    await act(async () => current().dismissPendingVehicleTreadCrash(crash!.id));
    assert.equal(current().pendingVehicleTreadCrashes.length, 1, 'closing the crash sheet keeps the pending result');
    assert.equal(current().pendingVehicleTreadCrashes[0]?.dismissed, true);
    await act(async () => current().reopenPendingVehicleTreadCrash(crash!.id));
    assert.equal(current().pendingVehicleTreadCrashes[0]?.dismissed, false);
    await act(async () => current().completePendingVehicleCrash(crash!.id));
    assert.equal(current().pendingVehicleTreadCrashes.length, 0);

    const criticalTreadVehicle = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm60a2')!,
      'tread-critical-immediate-crash-target',
    );
    criticalTreadVehicle.vehicle = { ...criticalTreadVehicle.vehicle!, inMotion: true };
    const criticalTread = criticalTreadVehicle.vehicle.systems.find(system => system.kind === 'tread')!;
    await act(async () => current().addCharacter(criticalTreadVehicle));
    await act(async () => {
      current().updateTacticalBoard(board => ({
        ...board,
        tokens: [...board.tokens, { ...makeBoardToken(criticalTreadVehicle.id, { q: 8, r: 8 }, true), speedKph: 37 }],
      }));
    });
    const criticalBefore = current().characters.find(character => character.id === criticalTreadVehicle.id)!;
    const criticalResult = resolveVehicleCriticalHit(
      criticalBefore,
      CRITICAL_HIT_TABLE.find(entry => entry.roll === 10)!,
      criticalTread.id,
    );
    assert.ok(criticalResult);
    await act(async () => current().updateCharacter(criticalResult.character));
    const stoppedCriticalTarget = current().characters.find(character => character.id === criticalTreadVehicle.id)!;
    assert.equal(stoppedCriticalTarget.vehicle?.inMotion, false, 'Instant Death on a tread immediately stops the vehicle');
    assert.deepEqual(
      stoppedCriticalTarget.vehicle?.systems.filter(system => system.id !== criticalTread.id),
      criticalBefore.vehicle?.systems.filter(system => system.id !== criticalTread.id),
      'Instant Death changes only the selected tread system',
    );
    const criticalCrash = current().pendingVehicleTreadCrashes.find(
      event => event.vehicleCharacterId === criticalTreadVehicle.id,
    );
    assert.ok(criticalCrash, 'updating the critical result queues crash handling while combat is active');
    assert.equal(criticalCrash.cause, 'tread-failure');
    assert.equal(criticalCrash.wasMoving, true);
    assert.equal(criticalCrash.speedKph, 37, 'the crash keeps the speed captured before the tread stopped the vehicle');
    await act(async () => current().completePendingVehicleCrash(criticalCrash.id));
    assert.equal(
      current().pendingVehicleTreadCrashes.some(event => event.id === criticalCrash.id),
      false,
      'the focused critical regression leaves no extra pending crash in the rest of the combat test',
    );

    const armorBypassTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'humvee')!,
      'armor-bypass-critical-target',
    );
    const selectedEngine = armorBypassTarget.vehicle!.systems.find(system => system.kind === 'engine')!;
    const structureBeforeArmorBypass = armorBypassTarget.vehicle!.systems.find(system => system.kind === 'structure')!;
    const otherSystemsBeforeArmorBypass = armorBypassTarget.vehicle!.systems.filter(
      system => system.id !== selectedEngine.id,
    );
    await act(async () => current().addCharacter(armorBypassTarget));
    await act(async () => current().applyCombatDamage(
      'armor-bypass-critical-explosive',
      armorBypassTarget.id,
      17,
      1,
      undefined,
      selectedEngine.id,
      undefined,
      false,
      true,
      false,
      true,
    ));
    let armorBypassUpdated = current().characters.find(character => character.id === armorBypassTarget.id)!;
    assert.equal(
      armorBypassUpdated.vehicle?.systems.find(system => system.id === selectedEngine.id)?.currentHp,
      selectedEngine.currentHp - 17,
      'armor-bypass critical damage reaches the combat-selected Engine',
    );
    assert.deepEqual(
      armorBypassUpdated.vehicle?.systems.filter(system => system.id !== selectedEngine.id),
      otherSystemsBeforeArmorBypass,
      'Structure and all other systems remain unchanged even when the attack is explosive',
    );
    assert.deepEqual(
      armorBypassUpdated.vehicle?.systems.find(system => system.kind === 'structure'),
      structureBeforeArmorBypass,
    );

    const selectedStructure = armorBypassUpdated.vehicle!.systems.find(system => system.kind === 'structure')!;
    const systemsBeforeStructureHit = armorBypassUpdated.vehicle!.systems.filter(
      system => system.id !== selectedStructure.id,
    );
    await act(async () => current().applyCombatDamage(
      'armor-bypass-critical-structure',
      armorBypassTarget.id,
      11,
      1,
      undefined,
      selectedStructure.id,
      undefined,
      false,
      true,
      false,
      true,
    ));
    armorBypassUpdated = current().characters.find(character => character.id === armorBypassTarget.id)!;
    assert.equal(
      armorBypassUpdated.vehicle?.systems.find(system => system.id === selectedStructure.id)?.currentHp,
      selectedStructure.currentHp - 11,
      'Structure receives damage when it is the selected system',
    );
    assert.deepEqual(
      armorBypassUpdated.vehicle?.systems.filter(system => system.id !== selectedStructure.id),
      systemsBeforeStructureHit,
      'selecting Structure leaves every subsystem unchanged',
    );

    const areaTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
      'tread-crash-area-target',
    );
    const areaTread = areaTarget.vehicle!.systems.find(system => system.kind === 'tread')!;
    await act(async () => current().addCharacter(areaTarget));
    await act(async () => {
      current().applyAreaAttack({
        ...assignedBlast,
        profileId: 'tread-crash-area-test',
        zones: [{
          ...blastZone,
          effects: [{ ...blastZone.effects[0], rawDamage: 500 }],
        }],
        targetZones: { [areaTarget.id]: blastZone.id },
        vehicleSystemTargets: { [areaTarget.id]: areaTread.id },
      }, [areaTarget.id]);
    });
    crash = current().pendingVehicleTreadCrashes[0];
    assert.equal(crash?.vehicleCharacterId, areaTarget.id);
    assert.equal(crash?.speedKph, null, 'missing board speed remains unknown and must be entered by the GM');
    assert.equal(crash?.wasMoving, true);

    const customBlastEffect = {
      id: 'emp-pulse',
      label: 'EMP pulse',
      kind: 'explosion' as const,
      damageType: 'explosion' as const,
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 30,
      radius: 2,
    };
    const customOuterEmpEffect = {
      ...customBlastEffect,
      id: 'outer-pulse',
      label: 'Outer pulse',
      dmgBonus: 10,
      radius: 8,
    };
    const customEmpAmmo: AmmoType = {
      id: 'campaign-emp-ammo',
      name: 'Campaign EMP Round',
      value: 0,
      acMod: 0,
      drMod: 0,
      dmgDieCount: 0,
      dmgDie: 0,
      dmgBonus: 0,
      volume: 0,
      components: [{
        id: 'pulse-damage',
        label: 'Pulse',
        type: 'explosion',
        dmgDieCount: 1,
        dmgDie: 6,
        dmgBonus: 30,
      }],
      areaEffects: [customBlastEffect, customOuterEmpEffect],
      hasBlastRadius: true,
      emp: true,
      isCustom: true,
    };
    const customEmpWeapon: Weapon = {
      id: 'campaign-emp-rifle',
      name: 'Campaign EMP Rifle',
      category: 'smallGuns',
      damageType: 'normal',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      skill: 'smallGuns',
      burstLimit: 1,
      isDoubleShot: false,
      magazineSize: 10,
      weight: 5,
      minStr: 3,
      rangeNormal: 30,
      knockdownChance: 0,
      mods: [],
      isCustom: true,
      compatibleAmmo: [customEmpAmmo.id],
      attackDelivery: 'ranged',
      apSingle: 4,
      apTargeted: 5,
      apBurst: null,
    };
    const customEmpMine: Weapon = {
      id: 'campaign-emp-mine',
      name: 'Campaign EMP Mine',
      category: 'minesTraps',
      damageType: 'explosion',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 30,
      skill: 'traps',
      burstLimit: 1,
      isDoubleShot: false,
      magazineSize: 0,
      weight: 0,
      minStr: 0,
      rangeNormal: 0,
      knockdownChance: 0,
      mods: [],
      isCustom: true,
      customAreaEffects: [customBlastEffect],
      hasBlastRadius: true,
      emp: true,
    };
    const placedEmpMine = {
      ...createCharacterFromPremade(
        PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
        'restored-emp-mine-device',
      ),
      name: `${customEmpMine.name} — armed`,
      equippedWeaponId: customEmpMine.id,
      inventoryWeaponIds: [customEmpMine.id],
      combatDevice: {
        kind: 'mine' as const,
        weaponId: customEmpMine.id,
        ownerCharacterId: 'gm-placement:restored-emp-mine-device',
        status: 'armed' as const,
      },
    };
    const campaign = JSON.parse(current().exportCampaign()) as Record<string, unknown>;
    campaign.customAmmo = [customEmpAmmo];
    campaign.customWeapons = [customEmpMine, customEmpWeapon];
    let importedCampaign = false;
    await act(async () => {
      importedCampaign = (await current().importCampaign(JSON.stringify(campaign))).ok;
    });
    assert.equal(importedCampaign, true, 'campaign containing custom EMP ammo and mine imports');
    await act(async () => {
      current().addCharacter(placedEmpMine);
      current().updateTacticalBoard(board => ({
        ...board,
        tokens: [...board.tokens, makeBoardToken(placedEmpMine.id, { q: 0, r: 0 })],
      }));
    });
    let savedCampaign = false;
    await act(async () => {
      savedCampaign = await current().retryCampaignSave();
    });
    assert.equal(savedCampaign, true, 'imported EMP campaign is saved before reopening');
    assert.ok(storedCampaignSnapshot, 'saved campaign snapshot is available for reload');

    await act(async () => renderer!.unmount());
    renderer = undefined;
    app = undefined;
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    assert.ok(app);
    assert.equal(current().customAmmo.find(ammo => ammo.id === customEmpAmmo.id)?.emp, true,
      'custom EMP ammunition restores from the saved campaign');
    assert.equal(current().customWeapons.find(weapon => weapon.id === customEmpMine.id)?.emp, true,
      'custom EMP mine restores from the saved campaign');
    const restoredPlacedMine = current().characters.find(character => character.id === placedEmpMine.id);
    assert.equal(restoredPlacedMine?.combatDevice?.weaponId, customEmpMine.id,
      'the placed mine retains its custom weapon reference after reload');
    assert.equal(restoredPlacedMine?.combatDevice?.status, 'armed',
      'the placed mine remains armed after reload');
    assert.deepEqual(
      current().tacticalBoard.tokens.find(token => token.characterId === placedEmpMine.id),
      makeBoardToken(placedEmpMine.id, { q: 0, r: 0 }),
      'the placed mine remains on the saved tactical board after reload',
    );

    const importedAmmoProfile = createCustomAmmoAreaDamageProfiles(current().allAmmo)
      .find(profile => profile.id === `custom-ammo:${customEmpAmmo.id}`);
    const importedMineProfile = createCustomWeaponAreaDamageProfiles(current().allWeapons)
      .find(profile => profile.id === `custom-weapon:${customEmpMine.id}`);
    assert.ok(importedAmmoProfile, 'imported custom ammunition creates a combat profile');
    assert.ok(importedMineProfile, 'imported custom mine creates a combat profile');
    assert.equal(importedAmmoProfile.emp, true);
    assert.equal(importedMineProfile.emp, true);
    assert.deepEqual(
      importedAmmoProfile.effects.map(effect => [effect.id, effect.radius]),
      [['emp-pulse', 2], ['outer-pulse', 8]],
      'the saved EMP round restores both authored blast ranges',
    );
    const importedEmpWeapon = current().allWeapons.find(weapon => weapon.id === customEmpWeapon.id);
    assert.ok(importedEmpWeapon, 'compatible custom weapon imports with the campaign');

    const importedTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
      'imported-emp-target',
    );
    const empEngine = importedTarget.vehicle!.systems.find(system => system.kind === 'engine')!;
    const empControls = importedTarget.vehicle!.systems.find(system => system.kind === 'controls')!;
    const empDrive = importedTarget.vehicle!.systems.find(system => system.kind === 'drive')!;
    const empStructure = importedTarget.vehicle!.systems.find(system => system.kind === 'structure')!;
    const empTiresOrTreads = importedTarget.vehicle!.systems.filter(system =>
      system.kind === 'tire' || system.kind === 'tread');
    const currentEmpVehicle = () =>
      current().characters.find(character => character.id === importedTarget.id)!.vehicle!;
    const makeImportedEmpAttack = (
      profile: NonNullable<typeof importedAmmoProfile>,
      systemId: string,
      sourceDeviceId?: string,
    ): AreaAttack => {
      const rawDamageByEffect = Object.fromEntries(
        profile.effects.map(effect => [effect.id ?? 'main', 40]),
      );
      const zone = buildAreaDamageZones(profile, {}, rawDamageByEffect)
        .find(candidate => candidate.minDistance === 0);
      assert.ok(zone, `${profile.name} has a resolvable blast zone`);
      return {
        ...areaDamageProfileToAttack(profile),
        rawDamage: 40,
        zones: [zone],
        targetZones: { [importedTarget.id]: zone.id },
        vehicleSystemTargets: { [importedTarget.id]: systemId },
        ...(sourceDeviceId ? { sourceDeviceId } : {}),
      };
    };
    const assertOnlySelectedSystemChanged = (
      before: typeof importedTarget.vehicle,
      after: typeof importedTarget.vehicle,
      selectedSystemId: string,
      source: string,
    ) => {
      assert.ok(before && after);
      const damageBySystem = before.systems.map(system => ({
        id: system.id,
        before: system.currentHp,
        after: after.systems.find(candidate => candidate.id === system.id)?.currentHp,
      }));
      for (const system of damageBySystem) {
        if (system.id === selectedSystemId) {
          assert.ok(system.after! < system.before!, `${source}: selected system takes damage`);
        } else {
          assert.equal(system.after, system.before, `${source}: unrelated system ${system.id} remains unchanged`);
        }
      }
      assert.equal(after.systems.find(system => system.id === empStructure.id)?.currentHp,
        before.systems.find(system => system.id === empStructure.id)?.currentHp,
        `${source}: Structure remains unchanged`);
      for (const system of empTiresOrTreads) {
        assert.equal(after.systems.find(candidate => candidate.id === system.id)?.currentHp, system.currentHp,
          `${source}: ${system.name} remain unchanged`);
      }
    };

    const nearEmpTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
      'reloaded-multizone-emp-near-target',
    );
    const farEmpTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
      'reloaded-multizone-emp-far-target',
    );
    const nearSelectedSystem = nearEmpTarget.vehicle!.systems.find(system => system.kind === 'controls')!;
    const farSelectedSystem = farEmpTarget.vehicle!.systems.find(system => system.kind === 'engine')!;
    assert.equal(nearSelectedSystem.kind, 'controls');
    assert.equal(farSelectedSystem.kind, 'engine');
    await act(async () => {
      current().addCharacter(nearEmpTarget);
      current().addCharacter(farEmpTarget);
    });
    const restoredZones = buildAreaDamageZones(
      importedAmmoProfile,
      {},
      { 'emp-pulse': 40, 'outer-pulse': 15 },
    );
    const nearZone = restoredZones.find(zone => zone.minDistance === 0 && zone.maxDistance === 2);
    const farZone = restoredZones.find(zone => zone.minDistance === 3 && zone.maxDistance === 8);
    assert.ok(nearZone, 'the restored round builds its inner multi-effect zone');
    assert.ok(farZone, 'the restored round builds its outer pulse-only zone');
    assert.deepEqual(nearZone.effects.map(effect => effect.id), ['emp-pulse', 'outer-pulse']);
    assert.deepEqual(farZone.effects.map(effect => effect.id), ['outer-pulse']);
    const nearBefore = current().characters.find(character => character.id === nearEmpTarget.id)!.vehicle!;
    const farBefore = current().characters.find(character => character.id === farEmpTarget.id)!.vehicle!;
    const multiVehicleEmpAttack: AreaAttack = {
      ...areaDamageProfileToAttack(importedAmmoProfile),
      rawDamage: 0,
      zones: restoredZones,
      targetZones: {
        [nearEmpTarget.id]: nearZone.id,
        [farEmpTarget.id]: farZone.id,
      },
      vehicleSystemTargets: {
        [nearEmpTarget.id]: nearSelectedSystem.id,
        [farEmpTarget.id]: farSelectedSystem.id,
      },
    };
    assert.equal(multiVehicleEmpAttack.emp, true, 'one area attack applies the EMP profile to both vehicles');
    await act(async () => {
      current().applyAreaAttack(multiVehicleEmpAttack, [nearEmpTarget.id, farEmpTarget.id]);
    });
    const restoredMultiZoneReceipt = current().areaAttackReceipt!;
    const nearResult = restoredMultiZoneReceipt.results.find(result => result.targetId === nearEmpTarget.id)!;
    const farResult = restoredMultiZoneReceipt.results.find(result => result.targetId === farEmpTarget.id)!;
    assert.equal(nearResult.zoneId, nearZone.id, 'the near target resolves the restored inner zone');
    assert.equal(farResult.zoneId, farZone.id, 'the distant target resolves the restored outer zone');
    assert.deepEqual(nearResult.vehicleSystemIds, [nearSelectedSystem.id],
      'the near vehicle result names only its selected electronic system');
    assert.deepEqual(farResult.vehicleSystemIds, [farSelectedSystem.id],
      'the far vehicle result names only its independently selected electronic system');
    assert.ok(nearResult.damage > farResult.damage && farResult.damage > 0,
      'the inner zone applies its additional authored pulse damage');
    const assertSelectedEmpSystemDamage = (
      before: NonNullable<typeof nearEmpTarget.vehicle>,
      after: NonNullable<typeof nearEmpTarget.vehicle>,
      selectedSystemId: string,
      damage: number,
      label: string,
    ) => {
      for (const system of before.systems) {
        const afterHp = after.systems.find(candidate => candidate.id === system.id)!.currentHp;
        if (system.id === selectedSystemId) {
          assert.equal(system.currentHp - afterHp, Math.min(damage, system.currentHp),
            `${label}: selected electronic system takes only its zone damage`);
        } else {
          assert.equal(afterHp, system.currentHp,
            `${label}: unrelated system ${system.name} stays unchanged`);
        }
      }
    };
    assertSelectedEmpSystemDamage(
      nearBefore,
      current().characters.find(character => character.id === nearEmpTarget.id)!.vehicle!,
      nearSelectedSystem.id,
      nearResult.damage,
      'near EMP target',
    );
    assertSelectedEmpSystemDamage(
      farBefore,
      current().characters.find(character => character.id === farEmpTarget.id)!.vehicle!,
      farSelectedSystem.id,
      farResult.damage,
      'far EMP target',
    );

    await act(async () => current().addCharacter(importedTarget));
    const gunner = {
      ...createCharacterFromPremade(
        PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
        'imported-emp-gunner',
      ),
      equippedWeaponId: importedEmpWeapon.id,
      inventoryWeaponIds: [importedEmpWeapon.id],
      weaponAmmoStates: [{
        weaponId: importedEmpWeapon.id,
        currentAmmo: 1,
        conditionBoxes: 0,
        ammoTypeId: customEmpAmmo.id,
      }],
    };
    await act(async () => current().addCharacter(gunner));
    const selectedRound = resolveEquippedAmmoType(
      importedEmpWeapon,
      current().characters.find(character => character.id === gunner.id)!
        .weaponAmmoStates.find(state => state.weaponId === importedEmpWeapon.id)?.ammoTypeId,
      current().allAmmo,
    );
    assert.equal(selectedRound?.id, customEmpAmmo.id, 'the imported compatible EMP round remains selected');
    assert.equal(selectedRound.emp, true);
    assert.equal(importedEmpWeapon.emp, undefined, 'the EMP behavior comes from ammunition, not the weapon');
    assert.equal(selectedRound.components?.[0]?.type, 'explosion');

    const weaponAttackDamage = resolveAmmoDamageComponents({
      components: selectedRound.components!,
      rollDie: () => 6,
      resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
    }).totalHpDamage;
    assert.ok(weaponAttackDamage > 0, 'the imported round resolves positive weapon-attack damage');
    const applyImportedEmpWeaponAttack = (
      targetCharacterId: string,
      systemId: string,
      requestId: string,
      empAttack = true,
      explosiveAttack = true,
      damage = weaponAttackDamage,
    ) => current().applyCombatDamage(
      requestId,
      targetCharacterId,
      damage,
      1,
      undefined,
      systemId,
      gunner.id,
      empAttack,
      explosiveAttack,
    );
    const beforeWeaponAttack = currentEmpVehicle();
    await act(async () => {
      applyImportedEmpWeaponAttack(
        importedTarget.id,
        empControls.id,
        'imported-emp-weapon-attack',
        !!importedEmpWeapon.emp || !!selectedRound.emp,
        !!importedEmpWeapon && (
          !!importedEmpWeapon.emp
          || importedEmpWeapon.damageType === 'explosion'
          || !!selectedRound.components?.some(component => component.type === 'explosion')
          || !!selectedRound.areaEffects?.some(effect => effect.damageType === 'explosion')
        ),
      );
    });
    assertOnlySelectedSystemChanged(
      beforeWeaponAttack,
      currentEmpVehicle(),
      empControls.id,
      'normal weapon attack with imported EMP ammunition',
    );

    const criticalTarget = {
      ...importedTarget,
      id: 'imported-emp-critical-target',
      name: 'Imported EMP Critical Target',
      vehicle: {
        ...importedTarget.vehicle!,
        systems: importedTarget.vehicle!.systems.map(system => ({ ...system })),
      },
    };
    await act(async () => current().addCharacter(criticalTarget));
    const beforeCriticalWeaponAttack = criticalTarget.vehicle!;
    const criticalResolvedDamage = weaponAttackDamage * 3;
    await act(async () => {
      applyImportedEmpWeaponAttack(
        criticalTarget.id,
        empControls.id,
        'imported-emp-critical-weapon-attack',
        !!importedEmpWeapon.emp || !!selectedRound.emp,
        true,
        criticalResolvedDamage,
      );
    });
    const afterCriticalWeaponAttack = current().characters
      .find(character => character.id === criticalTarget.id)!.vehicle!;
    const expectedCriticalSystemDamage = Math.min(
      criticalResolvedDamage,
      beforeCriticalWeaponAttack.systems.find(system => system.id === empControls.id)!.currentHp,
    );
    assert.equal(
      beforeCriticalWeaponAttack.systems.find(system => system.id === empControls.id)!.currentHp
        - afterCriticalWeaponAttack.systems.find(system => system.id === empControls.id)!.currentHp,
      expectedCriticalSystemDamage,
      'critical EMP attack applies resolved damage to the selected electronic system, capped at its remaining HP',
    );
    assertOnlySelectedSystemChanged(
      beforeCriticalWeaponAttack,
      afterCriticalWeaponAttack,
      empControls.id,
      'critical normal weapon attack with imported EMP ammunition',
    );

    const tireTarget = spawnVehicleCharacter(
      BUILT_IN_VEHICLES.find(candidate => candidate.id === 'humvee')!,
      'imported-emp-tire-target',
    );
    const empTire = tireTarget.vehicle!.systems.find(system => system.kind === 'tire')!;
    await act(async () => current().addCharacter(tireTarget));
    const invalidEmpWeaponTargets = [
      [importedTarget.id, empStructure.id, 'Structure'],
      ...empTiresOrTreads.map(system => [importedTarget.id, system.id, system.name] as const),
      [tireTarget.id, empTire.id, empTire.name] as const,
    ];
    for (const [targetId, systemId, systemName] of invalidEmpWeaponTargets) {
      const before = current().characters.find(character => character.id === targetId)!.vehicle!.systems;
      await act(async () => {
        applyImportedEmpWeaponAttack(targetId, systemId, `imported-emp-weapon-invalid-${systemId}`);
      });
      const after = current().characters.find(character => character.id === targetId)!.vehicle!.systems;
      assert.deepEqual(after, before,
        `normal weapon attack with imported EMP ammunition leaves ${systemName} and every vehicle system unchanged`);
    }

    const beforeOrdinaryWeaponAttack = current().characters.find(character => character.id === tireTarget.id)!.vehicle!;
    await act(async () => {
      applyImportedEmpWeaponAttack(
        tireTarget.id,
        empTire.id,
        'ordinary-weapon-targeting-tire',
        false,
        false,
        1,
      );
    });
    const afterOrdinaryWeaponAttack = current().characters.find(character => character.id === tireTarget.id)!.vehicle!;
    assert.equal(afterOrdinaryWeaponAttack.systems.find(system => system.id === empTire.id)?.currentHp,
      empTire.currentHp - 1, 'ordinary non-EMP weapon attacks retain selected-system targeting');
    assert.equal(afterOrdinaryWeaponAttack.systems.find(system => system.kind === 'structure')?.currentHp,
      beforeOrdinaryWeaponAttack.systems.find(system => system.kind === 'structure')?.currentHp,
      'ordinary non-explosive attacks do not damage Structure when another system is selected');
    for (const system of beforeOrdinaryWeaponAttack.systems.filter(system => system.id !== empTire.id)) {
      assert.equal(afterOrdinaryWeaponAttack.systems.find(candidate => candidate.id === system.id)?.currentHp,
        system.currentHp, `ordinary non-EMP attack leaves unrelated system ${system.name} unchanged`);
    }

    for (const [source, profile, selectedSystem] of [
      ['custom EMP ammunition', importedAmmoProfile, empEngine],
      ['custom EMP mine', importedMineProfile, empDrive],
    ] as const) {
      const before = currentEmpVehicle();
      const sourceDeviceId = source === 'custom EMP mine' ? placedEmpMine.id : undefined;
      const attack = makeImportedEmpAttack(profile, selectedSystem.id, sourceDeviceId);
      await act(async () => {
        current().applyAreaAttack(attack, [importedTarget.id], sourceDeviceId, customEmpMine.name);
      });
      const after = currentEmpVehicle();
      const receipt = current().areaAttackReceipt!;
      assert.ok(receipt.results.find(result => result.targetId === importedTarget.id)!.damage > 0,
        `${source}: the selected vehicle system receives resolved EMP damage`);
      assertOnlySelectedSystemChanged(before, after, selectedSystem.id, source);
    }
    assert.equal(
      current().characters.find(character => character.id === placedEmpMine.id)?.combatDevice?.status,
      'triggered',
      'detonating the restored board mine spends it',
    );

    const occupant = createCharacterFromPremade(
      PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
      'crash-reload-occupant',
    );
    await act(async () => current().addCharacter(occupant));
    const pendingCrash = current().pendingVehicleTreadCrashes.find(
      event => event.vehicleCharacterId === areaTarget.id,
    );
    assert.ok(pendingCrash, 'tread failure is still pending after campaign state changes');
    const savedOccupantRoll = {
      damageDice: [3, 7, 2],
      limbCheck: 50,
      headWound: false,
      brokenLimb: false,
      brokenLimbRoll: 50,
      brokenLimbChance: 19,
    };
    await act(async () => current().updatePendingVehicleTreadCrash(pendingCrash.id, {
      speedText: '37',
      occupantIds: [occupant.id],
      restrainedIds: [occupant.id],
      crashRolls: { [occupant.id]: savedOccupantRoll },
      frameRolls: [8, 4, 6],
      limbLocations: {},
      sinkingGearIds: ['stowed-rifle'],
    }));
    await act(async () => current().dismissPendingVehicleTreadCrash(pendingCrash.id));
    assert.equal(
      current().pendingVehicleTreadCrashes.find(event => event.id === pendingCrash.id)?.dismissed,
      true,
      'the unresolved crash is dismissed before creating the campaign backup',
    );

    const portableCampaign = createCampaignBundle(
      JSON.parse(current().exportCampaign()) as CampaignStateSnapshot,
      [],
    );
    const orphanedCrash = {
      ...pendingCrash,
      id: `${pendingCrash.id}-orphan`,
      vehicleCharacterId: 'removed-vehicle-character',
      vehicleName: 'Removed vehicle',
    };
    portableCampaign.state.pendingVehicleTreadCrashes = [
      ...(portableCampaign.state.pendingVehicleTreadCrashes ?? []),
      orphanedCrash,
    ];
    portableCampaign.state.campaignName = 'Campaign with an orphaned crash';
    const parsedPortableCampaign = parseCampaignFile(JSON.stringify(portableCampaign));
    assert.equal(parsedPortableCampaign.ok, true, 'campaign backup containing an unfinished crash is valid');
    if (!parsedPortableCampaign.ok || parsedPortableCampaign.source !== 'portable') {
      throw new Error('Expected a portable campaign backup.');
    }
    assert.equal(
      parsedPortableCampaign.bundle.state.pendingVehicleTreadCrashes?.some(event => event.id === orphanedCrash.id),
      false,
      'import parsing discards a crash whose vehicle character was removed',
    );
    assert.equal(
      parsedPortableCampaign.bundle.state.pendingVehicleTreadCrashes?.some(event => event.id === pendingCrash.id),
      true,
      'discarding the orphan leaves the valid vehicle crash intact',
    );
    assert.equal(
      parsedPortableCampaign.bundle.state.pendingVehicleTreadCrashes?.filter(event => event.id === pendingCrash.id).length,
      1,
      'the portable campaign contains exactly one copy of the pending crash',
    );
    assert.deepEqual(
      parsedPortableCampaign.bundle.state.pendingVehicleTreadCrashes?.find(event => event.id === pendingCrash.id),
      current().pendingVehicleTreadCrashes.find(event => event.id === pendingCrash.id),
      'the backup preserves dismissed state, captured speed, and pending crash choices',
    );
    let portableImport: { ok: boolean } = { ok: false };
    await act(async () => {
      portableImport = await current().importCampaign(JSON.stringify(parsedPortableCampaign.bundle.state));
    });
    assert.equal(portableImport.ok, true, 'the portable campaign backup imports');
    assert.equal(current().campaignName, 'Campaign with an orphaned crash',
      'valid campaign data still imports when an orphaned crash is discarded');
    assert.equal(
      current().pendingVehicleTreadCrashes.filter(event => event.id === pendingCrash.id).length,
      1,
      'importing the portable campaign restores exactly one pending crash',
    );
    assert.equal(
      current().pendingVehicleTreadCrashes.some(event => event.id === orphanedCrash.id),
      false,
      'an orphaned crash draft is not restored into the campaign',
    );
    const restoredCrash = current().pendingVehicleTreadCrashes.find(event => event.id === pendingCrash.id);
    assert.ok(restoredCrash, 'unfinished crash event restores from a campaign backup');
    assert.equal(restoredCrash.dismissed, true, 'the restored crash prompt remains dismissed');
    assert.equal(restoredCrash.speedKph, null, 'captured unknown board speed stays distinct from GM speed');
    assert.equal(restoredCrash.resolution?.speedText, '37', 'GM-entered speed restores independently');
    assert.deepEqual(restoredCrash.resolution?.occupantIds, [occupant.id]);
    assert.deepEqual(restoredCrash.resolution?.restrainedIds, [occupant.id]);
    assert.deepEqual(restoredCrash.resolution?.crashRolls?.[occupant.id], savedOccupantRoll);
    assert.deepEqual(restoredCrash.resolution?.frameRolls, [8, 4, 6]);
    assert.deepEqual(restoredCrash.resolution?.sinkingGearIds, ['stowed-rifle']);
    await act(async () => current().reopenPendingVehicleTreadCrash(restoredCrash.id));
    assert.equal(
      current().pendingVehicleTreadCrashes.find(event => event.id === restoredCrash.id)?.dismissed,
      false,
      'the GM can deliberately reopen the restored crash prompt',
    );

    assert.equal(await current().retryCampaignSave(), true, 'unfinished resolution is committed before simulated reload');
    assert.ok(storedCampaignSnapshot);

    await act(async () => renderer!.unmount());
    renderer = undefined;
    app = undefined;
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    const reloadedCrash = current().pendingVehicleTreadCrashes.find(event => event.id === pendingCrash.id);
    assert.ok(reloadedCrash, 'unfinished crash event restores after provider reload');
    assert.equal(reloadedCrash.speedKph, null, 'captured unknown board speed remains unknown');
    assert.equal(reloadedCrash.resolution?.speedText, '37', 'GM-entered speed restores independently');
    assert.deepEqual(reloadedCrash.resolution?.occupantIds, [occupant.id]);
    assert.deepEqual(reloadedCrash.resolution?.restrainedIds, [occupant.id]);
    assert.deepEqual(reloadedCrash.resolution?.crashRolls?.[occupant.id], savedOccupantRoll);
    assert.deepEqual(reloadedCrash.resolution?.frameRolls, [8, 4, 6]);
    assert.deepEqual(reloadedCrash.resolution?.sinkingGearIds, ['stowed-rifle']);

    const treadHpBeforeCompletion = current().characters.find(character => character.id === areaTarget.id)!
      .vehicle!.systems.find(system => system.kind === 'tread')!.currentHp;
    await act(async () => current().completePendingVehicleCrash(reloadedCrash.id));
    assert.equal(current().pendingVehicleTreadCrashes.some(event => event.id === reloadedCrash.id), false);
    assert.equal(current().characters.find(character => character.id === areaTarget.id)!
      .vehicle!.systems.find(system => system.kind === 'tread')!.currentHp, treadHpBeforeCompletion,
    'completing the pending prompt does not replay the tread damage');
    assert.equal(await current().retryCampaignSave(), true);
    await act(async () => renderer!.unmount());
    renderer = undefined;
    app = undefined;
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    assert.equal(current().pendingVehicleTreadCrashes.some(event => event.id === reloadedCrash.id), false,
      'completed event does not return after another reload');

    const fireTarget = {
      ...createCharacterFromPremade(
        PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!,
        'fire-pack-regression-target',
      ),
      name: 'Fire Pack Regression Target',
      currentHp: 100,
      maxHp: 100,
      equippedBodyArmorId: 'leather_armor_mk2',
      naturalProtection: {
        ...EMPTY_NATURAL_PROTECTION,
        dtFire: 1,
        drFire: 10,
      },
      areaEffects: [],
    };
    await act(async () => current().addCharacter(fireTarget));
    await act(async () => current().startCombat([{
      id: `entry-${fireTarget.id}`,
      characterId: fireTarget.id,
      name: fireTarget.name,
      initiative: 10,
      sequence: fireTarget.sequence,
      currentAP: fireTarget.currentAP,
      maxAP: fireTarget.maxAP,
      currentHp: fireTarget.currentHp,
      maxHp: fireTarget.maxHp,
      armorClass: fireTarget.armorClass,
      tempAC: 0,
      position: fireTarget.position,
      hasActed: false,
      isActive: true,
    }]));
    await act(async () => current().applyCombatDamage(
      'fire-pack-regression-hit',
      fireTarget.id,
      24,
      1,
      undefined,
      undefined,
      undefined,
      false,
      false,
      true,
    ));
    let burning = current().characters.find(character => character.id === fireTarget.id)!;
    assert.equal(burning.currentHp, 76, 'the 3d8 Fire Pack damage is applied once as the initial hit');
    assert.deepEqual(
      burning.areaEffects?.map(effect => [
        effect.kind, effect.damageDieCount, effect.damageDie, effect.damageBonus,
      ]),
      [['fire', 1, 6, 0]],
      'the separate ongoing effect is 1d6, not another 3d8 fuel roll',
    );

    const missedFireTarget = {
      ...fireTarget,
      id: 'fire-pack-regression-miss-target',
      name: 'Missed Fire Pack Target',
      areaEffects: [],
    };
    await act(async () => current().addCharacter(missedFireTarget));
    await act(async () => current().applyCombatDamage(
      'fire-pack-regression-miss',
      missedFireTarget.id,
      0,
      0,
      undefined,
      undefined,
      undefined,
      false,
      false,
      false,
    ));
    const missed = current().characters.find(character => character.id === missedFireTarget.id)!;
    assert.equal(missed.currentHp, 100, 'a missed Fire Pack attack does not apply the 3d8 fuel damage');
    assert.deepEqual(missed.areaEffects, [], 'a missed Fire Pack attack does not start a persistent fire');

    const originalRandom = Math.random;
    try {
      Math.random = () => 0.999999;
      await act(async () => current().nextTurn());
    } finally {
      Math.random = originalRandom;
    }
    burning = current().characters.find(character => character.id === fireTarget.id)!;
    assert.equal(burning.currentHp, 73,
      'the initial 3d8 hit stays separate and a maximum 1d6 fire tick is reduced to 3');
    assert.equal(burning.areaEffects?.length, 1, 'fire persists until the character spends a full round extinguishing it');

    const burningEffect = burning.areaEffects![0]!;
    await act(async () => current().markAreaEffectForRemoval(fireTarget.id, burningEffect.id));
    try {
      Math.random = () => 0.999999;
      await act(async () => current().nextTurn());
    } finally {
      Math.random = originalRandom;
    }
    const extinguished = current().characters.find(character => character.id === fireTarget.id)!;
    assert.equal(extinguished.currentHp, 70,
      'the final maximum 1d6 fire tick is reduced by body armor and natural fire protection too');
    assert.deepEqual(extinguished.areaEffects, [], 'fire is removed after the extinguishing turn tick');
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    hooks.deregister();
    delete globals.__vehicleBlastStorage;
    if (previousActEnvironment === undefined) delete globals.IS_REACT_ACT_ENVIRONMENT;
    else globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test('AppContext confines cannon splash to each nearby character zone', async () => {
  const storageUrl = 'test:cannon-splash-storage';
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@react-native-async-storage/async-storage') {
        return { url: storageUrl, shortCircuit: true };
      }
      if (specifier === 'react-native' || specifier === 'expo-file-system') {
        return { url: `test:${specifier}`, shortCircuit: true };
      }
      if (specifier.startsWith('@/')) {
        return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      }
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === storageUrl) {
        return {
          format: 'module',
          shortCircuit: true,
          source: 'export default globalThis.__cannonSplashStorage;',
        };
      }
      if (url === 'test:react-native') {
        return { format: 'module', shortCircuit: true, source: "export const Platform = { OS: 'web' };" };
      }
      if (url === 'test:expo-file-system') {
        return { format: 'module', shortCircuit: true, source: 'export class Directory {} export const Paths = {};' };
      }
      if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
        return {
          format: 'module',
          shortCircuit: true,
          source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React },
          }).outputText,
        };
      }
      return nextLoad(url, context);
    },
  });
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __cannonSplashStorage?: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: string): Promise<void>;
    };
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let storedCampaignSnapshot: string | null = null;
  globals.__cannonSplashStorage = {
    async getItem() {
      return storedCampaignSnapshot;
    },
    async setItem(_key, value) {
      storedCampaignSnapshot = value;
    },
  };

  let renderer: ReactTestRenderer | undefined;
  try {
    const { AppProvider, useApp } = await import('../context/AppContext.tsx');
    let app: ReturnType<typeof useApp> | undefined;
    const current = () => app as ReturnType<typeof useApp>;
    function Consumer() {
      app = useApp();
      return null;
    }

    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    assert.ok(app);

    const cannonProfile = VEHICLE_CANNON_AREA_PROFILES.find(
      profile => profile.id === 'vehicle-cannon:rheinmetall_120mm_gun',
    );
    assert.ok(cannonProfile, 'the built-in 120 mm cannon profile exists');
    const zones = buildAreaDamageZones(cannonProfile, {}, { blast: 70, concussion: 6 });
    const innerBlastZone = zones.find(zone => zone.minDistance === 0 && zone.maxDistance === 20);
    const outerConcussionZone = zones.find(zone => zone.minDistance === 21 && zone.maxDistance === 100);
    assert.ok(innerBlastZone, 'the inner zone contains the full cannon blast');
    assert.ok(outerConcussionZone, 'the outer zone extends the concussion range');
    assert.deepEqual(innerBlastZone.effects.map(effect => effect.id), ['blast', 'concussion']);
    assert.deepEqual(outerConcussionZone.effects.map(effect => effect.id), ['concussion']);

    const maverick = PREMADE_CHARACTERS.find(premade => premade.premadeId === 'maverick')!;
    const makeProtectedTarget = (id: string, name: string): Character => ({
      ...createCharacterFromPremade(maverick, id),
      name,
      maxHp: 300,
      currentHp: 300,
      equippedBodyArmorId: undefined,
      equippedHelmetId: undefined,
      naturalProtection: {
        ...EMPTY_NATURAL_PROTECTION,
        dtExplosion: 5,
        drExplosion: 25,
      },
    });
    const innerTarget = makeProtectedTarget('cannon-inner-character', 'Inner target');
    const outerTarget = makeProtectedTarget('cannon-outer-character', 'Outer target');
    await act(async () => {
      current().addCharacter(innerTarget);
      current().addCharacter(outerTarget);
    });

    const attack: AreaAttack = {
      ...areaDamageProfileToAttack(cannonProfile),
      zones,
      targetZones: {
        [innerTarget.id]: innerBlastZone.id,
        [outerTarget.id]: outerConcussionZone.id,
      },
    };
    await act(async () => {
      current().applyAreaAttack(attack, [innerTarget.id, outerTarget.id]);
    });

    const receipt = current().areaAttackReceipt!;
    const innerResult = receipt.results.find(result => result.targetId === innerTarget.id)!;
    const outerResult = receipt.results.find(result => result.targetId === outerTarget.id)!;
    assert.equal(innerResult.zoneId, innerBlastZone.id);
    assert.deepEqual(
      innerResult.componentBreakdown?.map(component => component.split(':')[0]),
      ['Blast', 'Concussion'],
      'the inner character receives both blast and concussion',
    );
    assert.deepEqual(
      outerResult.componentBreakdown?.map(component => component.split(':')[0]),
      ['Concussion'],
      'the outer character receives no blast damage',
    );
    assert.equal(innerResult.damage, 54, 'blast DT and DR plus concussion DR are each applied once');
    assert.equal(outerResult.damage, 5, 'outer concussion ignores DT and applies DR once');
    assert.equal(
      current().characters.find(character => character.id === innerTarget.id)?.currentHp,
      innerTarget.currentHp - innerResult.damage,
      'the inner character loses exactly the receipt damage',
    );
    assert.equal(
      current().characters.find(character => character.id === outerTarget.id)?.currentHp,
      outerTarget.currentHp - outerResult.damage,
      'the outer character loses only concussion damage',
    );
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    hooks.deregister();
    delete globals.__cannonSplashStorage;
    if (previousActEnvironment === undefined) delete globals.IS_REACT_ACT_ENVIRONMENT;
    else globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
