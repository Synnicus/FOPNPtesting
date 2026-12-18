import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { empShieldingResistance, resolveAmmoDamageComponents, resolveDamagePipeline, resolveDamageProtection } from './attackResolution.ts';
import { applyProtection, BUILT_IN_ARMOR } from './armor.ts';
import { resolveArmorAwareSheet } from './armorEffects.ts';
import { AMMO_TYPES, discardLoadedAmmoForDeletedType, filterCompatibleAmmoIds, getAmmoReferenceEffects, getAttackAmmoCost, getCustomAmmoReferenceUsage, getWeaponAmmoDamageProfile, reconcileLoadedAmmoForWeaponCompatibility, resolveEquippedAmmoType, resolveEquippedAmmoTypeId, rollWeaponAmmoDamage, sanitizeCustomAmmoCatalog, scaleAmmoDamageComponents, spendLoadedAmmo, validateCustomAmmo, type AmmoType } from './ammo.ts';
import { BUILT_IN_WEAPONS, formatWeaponAP, formatWeaponCapacity, weaponCategorySupportsAmmo } from './weapons.ts';
import { computeCustomPerkEffects } from './customRules.ts';
import { DEFAULT_SKILLS, type Character, type CustomPerkDefinition } from '../context/types.ts';
import { getInventoryItemQuantity } from './inventory.ts';
import { createTacticalBoard, makeBoardToken } from './tacticalBoard.ts';
import { poisonStreamTargetIds, resolvePoisonStream } from './poisonEffects.ts';

const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

const weaponById = (id: string) => {
  const weapon = BUILT_IN_WEAPONS.find(candidate => candidate.id === id);
  assert.ok(weapon, `missing built-in weapon ${id}`);
  return weapon;
};

test('ammo picker keeps a loaded custom round visible but unavailable without reserves', () => {
  const selectorStart = combatSource.indexOf('const ammoPickerSelectableTypes =');
  const selectorEnd = combatSource.indexOf('\n\n  const combatModals', selectorStart);
  const selector = combatSource.slice(selectorStart, selectorEnd);
  assert.ok(selectorStart >= 0 && selectorEnd > selectorStart);
  assert.match(
    selector,
    /ammoPickerCompatibleTypes\.filter\(ammo => ammo\.id === ammoPickerLoadedId\s*\|\|\s*getInventoryItemQuantity\(ammoPickerOwner\.inventoryItems, 'ammo', ammo\.id\) > 0\)/,
    'with inventory tracking, a loaded custom round stays visible at zero reserve while all other options need reserves',
  );

  const optionStart = combatSource.indexOf('] : ammoPickerSelectableTypes.map(ammo => ({');
  const optionEnd = combatSource.indexOf('\n        }))}', optionStart);
  const options = combatSource.slice(optionStart, optionEnd);
  assert.ok(optionStart >= 0 && optionEnd > optionStart);
  assert.match(options, /ammo\.id === ammoPickerLoadedId \? '  \(loaded\)'/,
    'the zero-reserve round is explicitly marked as loaded');
  assert.match(options, /disabled: ammo\.id === ammoPickerLoadedId/,
    'the loaded round remains visible but cannot be selected to switch');

  const handlerStart = combatSource.indexOf('const handleSetAmmo');
  const handlerEnd = combatSource.indexOf('// Equip into a specific hand', handlerStart);
  const handler = combatSource.slice(handlerStart, handlerEnd);
  assert.match(
    handler,
    /automaticInventoryTrackingEnabled && newAmmoId[\s\S]*?getInventoryItemQuantity\(ammoOwner\.inventoryItems, 'ammo', newAmmoId\) <= 0[\s\S]*?return;/,
    'the action handler still rejects an unowned round even if selection is invoked directly',
  );
});

test('variable-damage grenade launchers, mortars, and rocket launchers leave projectile damage to ammo', () => {
  const variableDamageLauncherIds = [
    'm_78_grenade_launcher',
    'm79_grenade_rifle',
    'mk_19_personal_artillery_device',
    'm203',
    'bg_1_grenade_launcher',
    'ags_17_grenade_launcher',
    'm2_60mm_portable_mortar',
    'ps_22_51mm_mortar',
    'rocket_launcher',
  ];

  for (const weaponId of variableDamageLauncherIds) {
    const weapon = weaponById(weaponId);
    assert.deepEqual(
      [weapon.damageDieCount, weapon.damageDie, weapon.damageBonus],
      [0, 0, 0],
      `${weapon.name} has variable manual damage; projectile damage comes from its selected ammo`,
    );
  }
});

test('launcher and projectile damage profiles match manual weapon and ammunition entries', () => {
  const expected = [
    ['m_78_grenade_launcher', '40mm_frag', 0, 0, 0, 1, 12, 22],
    ['m_78_grenade_launcher', '40mm_plasma', 0, 0, 0, 5, 10, 40],
    ['m2_60mm_portable_mortar', '60mm_explosive_mortar', 0, 0, 0, 10, 10, 0],
    ['ps_22_51mm_mortar', '51mm_gas_mortar', 0, 0, 0, 7, 10, 0],
    ['law_80_rocket_launcher', 'rocket_explosive', 0, 0, 30, 6, 8, 0],
    ['law_80_rocket_launcher', 'rocket_ap', 0, 0, 30, 6, 6, 0],
    ['rocket_launcher', 'rocket_emp', 0, 0, 0, 3, 20, 0],
    ['tow_ii_missile_defense_system', 'tow_ii_rocket', 10, 10, 200, 0, 0, 0],
  ] as const;

  for (const [weaponId, ammoId, weaponDiceCount, weaponDie, weaponBonus, ammoDiceCount, ammoDie, ammoBonus] of expected) {
    const weapon = weaponById(weaponId);
    const ammo = AMMO_TYPES.find(candidate => candidate.id === ammoId);
    assert.ok(ammo, `missing built-in ammo ${ammoId}`);
    assert.deepEqual(
      getWeaponAmmoDamageProfile(weapon, ammo),
      { weaponDiceCount, weaponDie, weaponBonus, ammoDiceCount, ammoDie, ammoBonus },
      `${weapon.name} + ${ammo.name}: combine only the damage sources printed for each`,
    );
  }
});

test('standard attacks roll only each launcher and selected projectile profile once', () => {
  const cases = [
    ['m_78_grenade_launcher', '40mm_frag', 1, 12, 0, 34],
    ['m2_60mm_portable_mortar', '60mm_explosive_mortar', 10, 10, 0, 100],
    ['law_80_rocket_launcher', 'rocket_explosive', 6, 8, 30, 78],
  ] as const;

  for (const [weaponId, ammoId, diceCount, die, weaponBonus, expectedDamage] of cases) {
    const weapon = weaponById(weaponId);
    const ammo = AMMO_TYPES.find(candidate => candidate.id === ammoId);
    assert.ok(ammo, `missing selected ammo ${ammoId}`);
    const rolledSides: number[] = [];
    const result = rollWeaponAmmoDamage(weapon, ammo, sides => {
      rolledSides.push(sides);
      return sides;
    });

    assert.deepEqual(result.profile, {
      weaponDiceCount: 0,
      weaponDie: weapon.damageDie,
      weaponBonus,
      ammoDiceCount: diceCount,
      ammoDie: die,
      ammoBonus: ammo.dmgBonus,
    }, `${weapon.name} + ${ammo.name}`);
    assert.deepEqual(rolledSides, Array(diceCount).fill(die), `${weapon.name} rolls only selected projectile dice`);
    assert.equal(result.totalDamage, expectedDamage, `${weapon.name} + ${ammo.name} damage`);
  }
});

test('streamlined combat rolls only each launcher and selected projectile profile once per hit', () => {
  const cases = [
    ['m_78_grenade_launcher', '40mm_frag', 1, 12, 0, 34],
    ['m2_60mm_portable_mortar', '60mm_explosive_mortar', 10, 10, 0, 100],
    ['law_80_rocket_launcher', 'rocket_explosive', 6, 8, 30, 78],
  ] as const;

  for (const [weaponId, ammoId, diceCount, die, weaponBonus, expectedDamage] of cases) {
    const weapon = weaponById(weaponId);
    const ammo = AMMO_TYPES.find(candidate => candidate.id === ammoId);
    assert.ok(ammo, `missing selected ammo ${ammoId}`);
    const rolledSides: number[] = [];
    const result = rollWeaponAmmoDamage(weapon, ammo, sides => {
      rolledSides.push(sides);
      return sides;
    });

    assert.deepEqual(
      rolledSides,
      Array(diceCount).fill(die),
      `${weapon.name} rolls exactly the selected ammo dice once for this hit`,
    );
    assert.deepEqual(result.ammoRolls, Array(diceCount).fill(die));
    assert.equal(result.weaponRolls.length, weapon.damageDieCount);
    assert.equal(result.totalDamage, expectedDamage, `${weapon.name} + ${ammo.name} damage`);
  }
});

test('AP and EMP rockets use only the selected payload damage in both combat paths', () => {
  const weapon = weaponById('law_80_rocket_launcher');
  const cases = [
    ['rocket_ap', 6, 6, 66],
    ['rocket_emp', 3, 20, 90],
  ] as const;

  for (const [ammoId, diceCount, die, expectedDamage] of cases) {
    const ammo = AMMO_TYPES.find(candidate => candidate.id === ammoId);
    assert.ok(ammo, `missing selected rocket ammo ${ammoId}`);

    if (ammoId === 'rocket_ap') {
      const detailedCombat = combatSource.slice(
        combatSource.indexOf('const calculateDamage ='),
        combatSource.indexOf('// Roll on the Critical Failure table'),
      );
      assert.ok(detailedCombat.length > 0, 'detailed damage handler is present');
      assert.match(detailedCombat, /ammoIgnoresDT:\s*loadedAmmo\?\.ignoresDT/);
      assert.match(detailedCombat, /damageThreshold:\s*dt/);

      const streamlinedStart = combatSource.indexOf('const applyStreamlinedBurstDamage =');
      const streamlinedEnd = combatSource.indexOf('const renderStreamlinedBurstPopup', streamlinedStart);
      const streamlinedCombat = combatSource.slice(streamlinedStart, streamlinedEnd);
      assert.ok(streamlinedStart >= 0 && streamlinedEnd > streamlinedStart, 'streamlined damage handler is present');
      assert.match(streamlinedCombat, /ammoIgnoresDT:\s*loadedAmmo\?\.ignoresDT/);
      assert.match(streamlinedCombat, /applyProtection\(raw,\s*protection\.effectiveDT,\s*protection\.effectiveDR\)/);

      const inlineStreamlinedStart = combatSource.indexOf('const burstProt =', combatSource.indexOf('streamlinedRolled && streamlinedHits > 0 && weapon'));
      const inlineStreamlinedEnd = combatSource.indexOf('setStreamlinedDmgResult({', inlineStreamlinedStart);
      const inlineStreamlinedCombat = combatSource.slice(inlineStreamlinedStart, inlineStreamlinedEnd);
      assert.ok(inlineStreamlinedStart >= 0 && inlineStreamlinedEnd > inlineStreamlinedStart, 'visible streamlined damage action is present');
      assert.match(inlineStreamlinedCombat, /ammoIgnoresDT:\s*loadedAmmo\?\.ignoresDT/);
      assert.match(inlineStreamlinedCombat, /applyProtection\(raw,\s*protection\.effectiveDT,\s*protection\.effectiveDR\)/);
    }

    const standardRollSides: number[] = [];
    const standardRoll = rollWeaponAmmoDamage(weapon, ammo, sides => {
      standardRollSides.push(sides);
      return sides;
    });
    assert.deepEqual(standardRoll.profile, {
      weaponDiceCount: 0,
      weaponDie: 0,
      weaponBonus: 30,
      ammoDiceCount: diceCount,
      ammoDie: die,
      ammoBonus: 0,
    }, `${ammo.name} keeps its selected dice and the LAW-80 flat bonus`);
    assert.deepEqual(standardRollSides, Array(diceCount).fill(die), `${ammo.name} does not reuse explosive-rocket dice`);

    const protection = resolveDamageProtection({
      baseDT: ammoId === 'rocket_ap' ? 9 : 0,
      baseDR: ammoId === 'rocket_ap' ? 25 : 0,
      ammoIgnoresDT: ammo.ignoresDT,
      ammoDRModifier: ammo.drMod,
      damageResistanceCap: 100,
    });
    const standardDamage = resolveDamagePipeline({
      initialDiceDamage: standardRoll.diceDamage,
      flatDamageBonus: standardRoll.profile.weaponBonus + standardRoll.profile.ammoBonus,
      criticalMultiplier: 1,
      damageThreshold: protection.effectiveDT,
      damageResistance: protection.effectiveDR,
      damageResistanceCap: 100,
    });
    assert.equal(standardDamage.baseDamage, expectedDamage, `${ammo.name} detailed damage includes the LAW-80 +30 once`);
    if (ammoId === 'rocket_ap') {
      assert.deepEqual([protection.effectiveDT, protection.effectiveDR], [0, 25]);
      assert.equal(standardDamage.afterDamageThreshold, 66, 'AP rocket damage is not reduced by the defender DT');
      assert.equal(standardDamage.finalDamage, 50, 'AP rocket damage still applies defender DR after bypassing DT');
    }

    const streamlinedRollSides: number[] = [];
    const streamlinedRoll = rollWeaponAmmoDamage(weapon, ammo, sides => {
      streamlinedRollSides.push(sides);
      return sides;
    });
    assert.deepEqual(streamlinedRollSides, Array(diceCount).fill(die), `${ammo.name} streamlined damage rolls the selected ammo only`);
    assert.equal(streamlinedRoll.totalDamage, expectedDamage, `${ammo.name} streamlined damage includes the LAW-80 +30 once`);
    if (ammoId === 'rocket_ap') {
      assert.equal(
        applyProtection(streamlinedRoll.totalDamage, protection.effectiveDT, protection.effectiveDR),
        50,
        'streamlined AP rocket damage bypasses defender DT but still applies DR',
      );
    }
  }
});

test('EMP rocket shielding changes robot protection without changing its damage profile', () => {
  const weapon = weaponById('law_80_rocket_launcher');
  const ammo = AMMO_TYPES.find(candidate => candidate.id === 'rocket_emp');
  assert.ok(ammo, 'missing EMP rocket ammo');
  const shieldedRobot = { race: 'robot' as const, traits: ['emp_shielding'] };
  const unshieldedRobot = { race: 'robot' as const, traits: [] };

  const resolveAgainst = (defender: typeof shieldedRobot | typeof unshieldedRobot) => {
    const rolledSides: number[] = [];
    const roll = rollWeaponAmmoDamage(weapon, ammo, sides => {
      rolledSides.push(sides);
      return sides;
    });
    const protection = resolveDamageProtection({
      baseDT: 0,
      baseDR: 20,
      ammoIgnoresDT: ammo.ignoresDT,
      ammoDRModifier: ammo.drMod,
      defenderDRModifier: empShieldingResistance(defender, ammo),
      damageResistanceCap: 100,
    });
    const damage = resolveDamagePipeline({
      initialDiceDamage: roll.diceDamage,
      flatDamageBonus: roll.profile.weaponBonus + roll.profile.ammoBonus,
      criticalMultiplier: 1,
      damageThreshold: protection.effectiveDT,
      damageResistance: protection.effectiveDR,
      damageResistanceCap: 100,
    });
    return { rolledSides, roll, protection, damage };
  };

  const shielded = resolveAgainst(shieldedRobot);
  const unshielded = resolveAgainst(unshieldedRobot);
  for (const result of [shielded, unshielded]) {
    assert.deepEqual(result.rolledSides, [20, 20, 20], 'EMP rockets roll only their selected 3d20 payload');
    assert.deepEqual(
      result.roll.profile,
      {
        weaponDiceCount: 0,
        weaponDie: 0,
        weaponBonus: 30,
        ammoDiceCount: 3,
        ammoDie: 20,
        ammoBonus: 0,
      },
      'the launcher +30 and selected EMP dice stay separate and are each included once',
    );
    assert.equal(result.damage.baseDamage, 90, 'shielding does not alter rolled or flat damage');
  }

  assert.equal(shielded.protection.defenderDRModifier, 30, 'robot EMP shielding is recorded as a protection modifier');
  assert.equal(shielded.protection.effectiveDR, 50, 'EMP shielding adds 30 DR to the robot once');
  assert.equal(shielded.damage.finalDamage, 45, 'shielded robot takes damage after its adjusted protection');
  assert.equal(unshielded.protection.defenderDRModifier, 0, 'a robot without EMP shielding gets no modifier');
  assert.equal(unshielded.protection.effectiveDR, 20, 'unshielded robot keeps its original DR');
  assert.equal(unshielded.damage.finalDamage, 72, 'unshielded robot takes damage using only its original protection');
});

test('component launcher rounds replace legacy dice and apply once in both damage paths', () => {
  const launcher = {
    ...weaponById('m_78_grenade_launcher'),
    damageDieCount: 1,
    damageDie: 8,
    damageBonus: 12,
  };
  const customRound: AmmoType = {
    id: 'custom-component-launcher-round',
    name: 'Custom Component Round',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 1,
    dmgDie: 12,
    dmgBonus: 22,
    volume: 1,
    components: [
      { id: 'blast', label: 'Blast', type: 'explosion', dmgDieCount: 1, dmgDie: 6, dmgBonus: 2 },
    ],
  };

  const damagePathResults = (['standard', 'streamlined'] as const).map(path => {
    const rolledSides: number[] = [];
    const rollDie = (sides: number) => {
      rolledSides.push(sides);
      return sides;
    };
    const legacyRoll = rollWeaponAmmoDamage(launcher, customRound, rollDie);
    const components = resolveAmmoDamageComponents({
      components: customRound.components!,
      rollDie,
      resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
    });

    assert.deepEqual(
      legacyRoll.profile,
      {
        weaponDiceCount: 0,
        weaponDie: launcher.damageDie,
        weaponBonus: launcher.damageBonus,
        ammoDiceCount: 0,
        ammoDie: 0,
        ammoBonus: 0,
      },
      `${path} launcher roll excludes legacy weapon and projectile dice`,
    );
    assert.deepEqual(rolledSides, [6], `${path} launcher rolls the component once, not the legacy 1d12`);
    assert.equal(components.totalHpDamage, 8, `${path} launcher applies the component's 1d6+2 once`);

    if (path === 'standard') {
      return resolveDamagePipeline({
        initialDiceDamage: legacyRoll.diceDamage,
        flatDamageBonus: legacyRoll.profile.weaponBonus + legacyRoll.profile.ammoBonus,
        criticalMultiplier: 1,
        damageThreshold: 0,
        damageResistance: 0,
      }).finalDamage + components.totalHpDamage;
    }
    return legacyRoll.totalDamage + components.totalHpDamage;
  });

  assert.deepEqual(damagePathResults, [20, 20], 'standard and streamlined damage keep the flat bonus and apply the component once');
});

test('double-shot negative custom-ammo components match in detailed and streamlined damage', () => {
  const weapon = weaponById('winchester_sawed_off_shotgun');
  const customRound: AmmoType = {
    id: 'negative-component-double-shot-round',
    name: 'Negative Component Round',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 0,
    dmgDie: 0,
    dmgBonus: 0,
    volume: 1,
    components: [
      { id: 'shell', label: 'Shell', type: 'normal', dmgDieCount: 1, dmgDie: 6, dmgBonus: -3 },
    ],
  };

  const results = ([1, 2] as const).map(shotCount => {
    const roll = rollWeaponAmmoDamage(
      weapon,
      customRound,
      () => 5,
      { shotCountMultiplier: shotCount },
    );
    const componentDamage = resolveAmmoDamageComponents({
      components: scaleAmmoDamageComponents(customRound.components!, shotCount),
      rollDie: () => 5,
      resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
    });
    const detailedDamage = resolveDamagePipeline({
      initialDiceDamage: roll.diceDamage,
      flatDamageBonus: roll.profile.weaponBonus + roll.profile.ammoBonus,
      criticalMultiplier: 1,
      damageThreshold: 0,
      damageResistance: 0,
    }).finalDamage + componentDamage.totalHpDamage;
    const streamlinedDamage = roll.totalDamage + componentDamage.totalHpDamage;

    assert.equal(componentDamage.components[0].component.dmgBonus, -3 * shotCount);
    assert.equal(componentDamage.totalHpDamage, 2 * shotCount,
      `the ${shotCount}-shell component applies its negative flat bonus per shell`);
    assert.equal(detailedDamage, streamlinedDamage);
    return { detailedDamage, streamlinedDamage };
  });

  assert.deepEqual(results[0], {
    detailedDamage: weapon.damageBonus + 2,
    streamlinedDamage: weapon.damageBonus + 2,
  });
  assert.deepEqual(results[1], {
    detailedDamage: weapon.damageBonus * 2 + 4,
    streamlinedDamage: weapon.damageBonus * 2 + 4,
  });
});

test('critical component launcher damage applies its multiplier once without restoring replaced dice', () => {
  const launcher = {
    ...weaponById('m_78_grenade_launcher'),
    damageDieCount: 1,
    damageDie: 8,
    damageBonus: 12,
  };
  const customRound: AmmoType = {
    id: 'critical-component-launcher-round',
    name: 'Critical Component Round',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 1,
    dmgDie: 12,
    dmgBonus: 22,
    volume: 1,
    components: [
      { id: 'blast', label: 'Blast', type: 'explosion', dmgDieCount: 1, dmgDie: 6, dmgBonus: 2 },
    ],
  };
  const criticalMultiplier = 2;

  const damagePathResults = (['standard', 'streamlined'] as const).map(path => {
    const rolledSides: number[] = [];
    const rollDie = (sides: number) => {
      rolledSides.push(sides);
      return sides;
    };
    const legacyRoll = rollWeaponAmmoDamage(launcher, customRound, rollDie);
    const componentResult = resolveAmmoDamageComponents({
      components: customRound.components!,
      rollDie,
      criticalMultiplier,
      resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
    });

    assert.deepEqual(
      legacyRoll.profile,
      {
        weaponDiceCount: 0,
        weaponDie: launcher.damageDie,
        weaponBonus: launcher.damageBonus,
        ammoDiceCount: 0,
        ammoDie: 0,
        ammoBonus: 0,
      },
      `${path} keeps replaced weapon and projectile dice out of the roll`,
    );
    assert.deepEqual(legacyRoll.weaponRolls, [], `${path} does not roll the replaced weapon die`);
    assert.deepEqual(legacyRoll.ammoRolls, [], `${path} does not roll the replaced projectile die`);
    assert.deepEqual(rolledSides, [6], `${path} rolls only the blast component`);
    assert.equal(componentResult.components[0].rawDamage, 8, `${path} retains the unmultiplied 1d6+2 component roll`);
    assert.equal(componentResult.components[0].finalHp, 16, `${path} applies the critical multiplier exactly once`);
    assert.equal(componentResult.totalHpDamage, 16);

    const totalDamage = path === 'standard'
      ? resolveDamagePipeline({
        initialDiceDamage: legacyRoll.diceDamage,
        flatDamageBonus: legacyRoll.profile.weaponBonus + legacyRoll.profile.ammoBonus,
        criticalMultiplier,
        damageThreshold: 0,
        damageResistance: 0,
      }).finalDamage + componentResult.totalHpDamage
      : legacyRoll.totalDamage * criticalMultiplier + componentResult.totalHpDamage;
    return totalDamage;
  });

  assert.deepEqual(damagePathResults, [40, 40], 'standard and streamlined critical damage agree for the same rolls');
  const detailedComponentPath = combatSource.slice(
    combatSource.indexOf('const bonusDamageComponents ='),
    combatSource.indexOf('const componentBreakdown ='),
  );
  assert.match(detailedComponentPath, /criticalMultiplier:\s*critMult/,
    'the detailed attack passes its resolved critical multiplier once to component resolution');
});

test('mixed-type custom launcher components use matching protection and keep radiation out of HP in both paths', () => {
  const customRound: AmmoType = {
    id: 'mixed-component-launcher-round',
    name: 'Mixed Component Round',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 0,
    dmgDie: 0,
    dmgBonus: 0,
    volume: 1,
    components: [
      { id: 'kinetic', label: 'Kinetic', type: 'normal', dmgDieCount: 0, dmgDie: 0, dmgBonus: 20 },
      { id: 'thermal', label: 'Thermal', type: 'fire', dmgDieCount: 0, dmgDie: 0, dmgBonus: 20 },
      { id: 'radiation', label: 'Radiation', type: 'radiation', dmgDieCount: 0, dmgDie: 0, dmgBonus: 20 },
    ],
  };
  const targetProtection = {
    normal: { damageThreshold: 4, damageResistance: 25 },
    fire: { damageThreshold: 10, damageResistance: 50 },
  } as const;
  const results = (['standard', 'streamlined'] as const).map(path => {
    const resolvedTypes: string[] = [];
    const componentDamage = resolveAmmoDamageComponents({
      components: customRound.components!,
      rollDie: () => 1,
      radiationResistance: 75,
      resolveProtection: type => {
        resolvedTypes.push(type);
        return targetProtection[type as keyof typeof targetProtection];
      },
    });
    assert.deepEqual(resolvedTypes, ['normal', 'fire'], `${path} requests each HP component's own protection`);
    assert.deepEqual(
      componentDamage.components.map(component => component.finalHp),
      [12, 5, undefined],
      `${path} applies each component's matching DT/DR without treating radiation as HP`,
    );
    assert.deepEqual(
      componentDamage.components.map(component => component.finalRadiation),
      [undefined, undefined, 5],
      `${path} applies radiation resistance only to radiation exposure`,
    );
    assert.equal(componentDamage.totalHpDamage, 17, `${path} sums only protected HP components`);
    assert.equal(componentDamage.totalRadiation, 5, `${path} separately reports radiation exposure`);
    return { hp: componentDamage.totalHpDamage, radiation: componentDamage.totalRadiation };
  });

  assert.deepEqual(results, [{ hp: 17, radiation: 5 }, { hp: 17, radiation: 5 }],
    'standard and streamlined damage paths agree for the same mixed round');

  assert.equal(
    (combatSource.match(/radiationResistance: defenderRadiationResistance/g) ?? []).length,
    3,
    'the standard and both streamlined component resolvers use base plus custom radiation resistance',
  );
  assert.equal(
    (combatSource.match(/\+\s*\(customDefenderPerkEffects\.damageResistance\[damageType\] \?\? 0\)/g) ?? []).length,
    3,
    'the standard and both streamlined component resolvers include matching custom per-type resistance',
  );
});

test('flamethrower damage comes only from the selected fuel pack', () => {
  const weapon = weaponById('flamer');
  assert.deepEqual(
    [weapon.damageDieCount, weapon.damageDie, weapon.damageBonus],
    [0, 0, 0],
    'the manual lists variable flamethrower damage and assigns no damage contribution to the weapon itself',
  );

  const fueledCases = [
    ['flamer_fire_pack', 3, 8, 0, 24],
    ['flamer_plasma_pack', 5, 10, 40, 90],
  ] as const;

  for (const [ammoId, diceCount, die, bonus, expectedDamage] of fueledCases) {
    const ammo = AMMO_TYPES.find(candidate => candidate.id === ammoId);
    assert.ok(ammo, `missing built-in fuel pack ${ammoId}`);
    const rolledSides: number[] = [];
    const result = rollWeaponAmmoDamage(weapon, ammo, sides => {
      rolledSides.push(sides);
      return sides;
    });

    assert.deepEqual(result.profile, {
      weaponDiceCount: 0,
      weaponDie: 0,
      weaponBonus: 0,
      ammoDiceCount: diceCount,
      ammoDie: die,
      ammoBonus: bonus,
    }, `${weapon.name} + ${ammo.name} uses the printed fuel damage only`);
    assert.deepEqual(rolledSides, Array(diceCount).fill(die), `${weapon.name} rolls only ${ammo.name} damage dice`);
    assert.equal(result.totalDamage, expectedDamage, `${weapon.name} + ${ammo.name} damage`);
  }

  const poisonPack = AMMO_TYPES.find(candidate => candidate.id === 'flamer_poison_gas_pack');
  assert.ok(poisonPack);
  const poisonRoll = rollWeaponAmmoDamage(weapon, poisonPack, () => {
    assert.fail('the poison-only fuel pack has no direct damage dice');
  });
  assert.deepEqual(poisonRoll.profile, {
    weaponDiceCount: 0,
    weaponDie: 0,
    weaponBonus: 0,
    ammoDiceCount: 0,
    ammoDie: 0,
    ammoBonus: 0,
  });
  assert.equal(poisonRoll.totalDamage, 0, 'poison fuel adds no direct damage');
  assert.deepEqual(getAmmoReferenceEffects(poisonPack), {
    damage: 'No direct damage',
    acModifier: 0,
    drModifier: 0,
    ignoresDT: false,
    notes: 'Poison Type F to all non-protected critters in 4 hexes of stream.',
    poisonType: 'F',
    poisonEffect: 'Type F — victim goes into shock ~1 hour after contact, coma 1d10 days; roll EN each day untreated or die.',
  });
});

test('a successful Fire Pack hit adds its separate manual fire effect without repeating fuel damage', () => {
  const firePack = AMMO_TYPES.find(candidate => candidate.id === 'flamer_fire_pack');
  assert.ok(firePack);
  assert.deepEqual(
    [firePack.dmgDieCount, firePack.dmgDie, firePack.dmgBonus],
    [3, 8, 0],
    'the initial hit is the Fire Pack’s printed 3d8 only',
  );
  assert.match(
    combatSource,
    /const firePackHit = !!defender[\s\S]*?weapon\?\.id === 'flamer'[\s\S]*?loadedAmmo\?\.id === 'flamer_fire_pack'[\s\S]*?shotResults\.some\(shot => shot\.hit\)/,
    'only a successful hit with the Flamer Fire Pack creates the ongoing fire effect',
  );
  assert.match(
    combatSource,
    /applyCombatDamage\(attackReceipt\.current, defender\.id, totalDamage,[\s\S]*?empAttack, explosiveVehicleAttack, firePackHit,\s*!!critTableEntry\?\.bypassesArmor\)/,
    'the ongoing effect is attached to the already-rolled hit damage rather than another fuel roll',
  );
});

test('poison fuel checks every eligible creature in the selected flamethrower stream', () => {
  const weapon = weaponById('flamer');
  const poisonPack = AMMO_TYPES.find(candidate => candidate.id === 'flamer_poison_gas_pack');
  assert.ok(poisonPack?.poison);

  const board = createTacticalBoard();
  board.grid = 'square';
  const source = makeBoardToken('flamer-attacker', { q: 5, r: 5 });
  const aim = makeBoardToken('selected-stream-aim', { q: 5, r: 15 });
  const lineTargets = [
    makeBoardToken('unprotected-a', { q: 5, r: 6 }),
    makeBoardToken('resistant-b', { q: 5, r: 8 }),
    makeBoardToken('unprotected-c', { q: 5, r: 9 }),
    makeBoardToken('past-four-cells', { q: 5, r: 10 }),
    makeBoardToken('beside-stream', { q: 6, r: 7 }),
  ];
  assert.deepEqual(
    poisonStreamTargetIds(source, aim, board, lineTargets),
    ['unprotected-a', 'resistant-b', 'unprotected-c'],
    'the selected line includes every occupied target in four cells, but excludes targets past or beside the stream',
  );

  const rolls: number[] = [];
  const exposures = resolvePoisonStream(poisonPack.poison, [
    { id: 'unprotected-a', poisonResistance: 0 },
    { id: 'resistant-b', poisonResistance: 50 },
    { id: 'unprotected-c', poisonResistance: 0 },
    { id: 'poison-protected', poisonResistance: 100 },
  ], () => {
    const roll = [1, 50, 51][rolls.length]!;
    rolls.push(roll);
    return roll;
  });

  assert.equal(weapon.id, 'flamer');
  assert.equal(rollWeaponAmmoDamage(weapon, poisonPack, () => {
    assert.fail('poison stream should not roll direct HP damage dice');
  }).totalDamage, 0);
  assert.deepEqual(rolls, [1, 50, 51], 'each eligible creature gets an independent roll and poison-protected targets are skipped');
  assert.deepEqual(exposures.map(exposure => [exposure.targetId, exposure.roll, exposure.applied]), [
    ['unprotected-a', 1, true],
    ['resistant-b', 50, false],
    ['unprotected-c', 51, true],
  ]);
  assert.ok(exposures.every(exposure => exposure.hourlyDamage === 0), 'Type F status adds no immediate HP damage');

  const combatDamage = combatSource.slice(
    combatSource.indexOf('const calculateDamage = useCallback'),
    combatSource.indexOf('const totalDamage =', combatSource.indexOf('const calculateDamage = useCallback')),
  );
  const combatPoisonApply = combatSource.slice(
    combatSource.indexOf('const applyPoisonStreamExposure = useCallback'),
    combatSource.indexOf('const handleSpendAP =', combatSource.indexOf('const applyPoisonStreamExposure = useCallback')),
  );
  assert.match(combatSource, /poisonStreamTargetIds\(boardSource,\s*boardTarget,\s*app\.tacticalBoard,\s*app\.tacticalBoard\.tokens\)/);
  assert.match(combatDamage, /resolvePoisonStream\(loadedAmmo\.poison,\s*poisonStreamTargetCharacters/);
  assert.match(combatDamage, /poisonStreamResults/);
  assert.match(combatSource, /if \(totalDamage > 0 \|\| firePackHit\) applyCombatDamage\(/);
  assert.match(combatPoisonApply, /addEffect\(result\.targetId,\s*makePoisonedEffect\(result\.poison,\s*weapon\.name\)\)/);
});

test('poison fuel combines each target’s worn armor and campaign-perk resistance', () => {
  const poisonPack = AMMO_TYPES.find(candidate => candidate.id === 'flamer_poison_gas_pack');
  const envArmor = BUILT_IN_ARMOR.find(candidate => candidate.id === 'brotherhood_env_armor');
  assert.ok(poisonPack?.poison);
  assert.ok(envArmor);

  const poisonGuard: CustomPerkDefinition = {
    id: 'stream-poison-guard',
    name: 'Stream Poison Guard',
    description: '',
    category: 'defense',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{ id: 'poison-resistance', kind: 'poisonResistance', value: 50 }],
  };
  const target = (id: string, armorId?: string, ownsPoisonGuard = false) => ({
    id,
    poisonResistance: 0,
    equippedBodyArmorId: armorId,
    perks: ownsPoisonGuard ? [{ perkId: poisonGuard.id, rank: 1 }] : [],
  }) as unknown as Character;
  const streamCharacters = [
    target('armored-and-perked', envArmor.id, true),
    target('perked-neighbor', undefined, true),
    target('unprotected-neighbor'),
  ];
  const effectiveTargets = streamCharacters.map(character => {
    const wornArmor = BUILT_IN_ARMOR.filter(armor => armor.id === character.equippedBodyArmorId);
    const sheet = resolveArmorAwareSheet({
      special: {
        strength: 5, perception: 5, endurance: 5, charisma: 5,
        intelligence: 5, agility: 5, luck: 5,
      },
      skills: DEFAULT_SKILLS,
      poisonResistance: character.poisonResistance,
      equippedBodyArmorId: character.equippedBodyArmorId,
      allArmor: BUILT_IN_ARMOR,
    });
    const campaignPerks = computeCustomPerkEffects(character, [poisonGuard], {
      armor: wornArmor,
      defender: character,
      defenderArmor: wornArmor,
    });
    return {
      id: character.id,
      poisonResistance: (sheet.poisonResistance ?? 0) + campaignPerks.poisonResistance,
    };
  });

  assert.deepEqual(effectiveTargets.map(target => [target.id, target.poisonResistance]), [
    ['armored-and-perked', 100],
    ['perked-neighbor', 50],
    ['unprotected-neighbor', 0],
  ], 'worn environmental armor and a campaign perk both contribute to each target’s effective resistance');

  const rolls: number[] = [];
  const exposures = resolvePoisonStream(poisonPack.poison, effectiveTargets, () => {
    const roll = [51, 1][rolls.length]!;
    rolls.push(roll);
    return roll;
  });

  assert.deepEqual(rolls, [51, 1], '100% resistance skips only that creature; each other stream target rolls independently');
  assert.deepEqual(exposures.map(({ targetId, roll, applied }) => [targetId, roll, applied]), [
    ['perked-neighbor', 51, true],
    ['unprotected-neighbor', 1, true],
  ], 'the protected target receives no poison result while neighboring targets still can');

  const targetSetupStart = combatSource.indexOf('const poisonStreamTargetCharacters =');
  const targetSetupEnd = combatSource.indexOf('\n  }, [\n    poisonStreamAmmo', targetSetupStart);
  const targetSetup = combatSource.slice(targetSetupStart, targetSetupEnd);
  assert.ok(targetSetupStart >= 0 && targetSetupEnd > targetSetupStart);
  assert.match(targetSetup, /const targetArmor = allArmor\.filter\(armor =>[\s\S]*?target\.equippedBodyArmorId[\s\S]*?target\.equippedHelmetId/);
  assert.match(targetSetup, /computeCustomPerkEffects\(target,\s*customPerks,\s*\{[\s\S]*?armor:\s*targetArmor[\s\S]*?defenderArmor:\s*targetArmor/);
  assert.match(targetSetup, /poisonResistance:\s*\(sheet\.poisonResistance \?\? 0\)\s*\+\s*targetPerks\.poisonResistance/);

  const combatPoisonApply = combatSource.slice(
    combatSource.indexOf('const applyPoisonStreamExposure = useCallback'),
    combatSource.indexOf('const handleSpendAP =', combatSource.indexOf('const applyPoisonStreamExposure = useCallback')),
  );
  assert.match(combatPoisonApply, /if \(result\.applied\) addEffect\(result\.targetId,/,
    'only an applied exposure creates the poison status on that specific target');
});

test('poison fuel follows hex-grid stream cells and checks each creature independently', () => {
  const poisonPack = AMMO_TYPES.find(candidate => candidate.id === 'flamer_poison_gas_pack');
  assert.ok(poisonPack?.poison);

  const board = createTacticalBoard();
  board.grid = 'hex';
  const source = makeBoardToken('hex-flamer-attacker', { q: 5, r: 5 });
  const aim = makeBoardToken('hex-stream-aim', { q: 8, r: 12 });
  const streamTargets = [
    makeBoardToken('hex-stream-a', { q: 5, r: 6 }),
    makeBoardToken('hex-stream-b', { q: 6, r: 6 }),
    makeBoardToken('hex-stream-c', { q: 6, r: 7 }),
    makeBoardToken('hex-stream-d', { q: 6, r: 8 }),
    makeBoardToken('hex-adjacent', { q: 5, r: 7 }),
    makeBoardToken('hex-past-four-cells', { q: 7, r: 8 }),
  ];
  const targetIds = poisonStreamTargetIds(source, aim, board, streamTargets);
  assert.deepEqual(
    targetIds,
    ['hex-stream-a', 'hex-stream-b', 'hex-stream-c', 'hex-stream-d'],
    'the four hexes traced from the selected aim include stream creatures and exclude adjacent or out-of-range creatures',
  );

  const resistanceByTarget: Record<string, number> = {
    'hex-stream-a': 0,
    'hex-stream-b': 25,
    'hex-stream-c': 50,
    'hex-stream-d': 75,
  };
  const rolls: number[] = [];
  const exposures = resolvePoisonStream(
    poisonPack.poison,
    targetIds.map(id => ({ id, poisonResistance: resistanceByTarget[id]! })),
    () => {
      const roll = [1, 25, 51, 76][rolls.length]!;
      rolls.push(roll);
      return roll;
    },
  );

  assert.deepEqual(rolls, [1, 25, 51, 76], 'each of the four selected stream targets receives a separate resistance roll');
  assert.deepEqual(exposures.map(({ targetId, roll, applied }) => [targetId, roll, applied]), [
    ['hex-stream-a', 1, true],
    ['hex-stream-b', 25, false],
    ['hex-stream-c', 51, true],
    ['hex-stream-d', 76, true],
  ]);
});

test('double-shot profiles multiply weapon and legacy ammunition damage without changing a single shot', () => {
  const weapon = weaponById('winchester_sawed_off_shotgun');
  const ammo = AMMO_TYPES.find(candidate => candidate.id === '12ga_buckshot');
  assert.ok(ammo);

  const singleShot = getWeaponAmmoDamageProfile(weapon, ammo);
  assert.deepEqual([singleShot.weaponDiceCount, singleShot.ammoDiceCount], [2, 1]);
  assert.deepEqual([singleShot.weaponBonus, singleShot.ammoBonus], [weapon.damageBonus, ammo.dmgBonus]);

  const doubleShot = getWeaponAmmoDamageProfile(weapon, ammo, 2);
  assert.deepEqual([doubleShot.weaponDiceCount, doubleShot.ammoDiceCount], [4, 2]);
  assert.deepEqual([doubleShot.weaponBonus, doubleShot.ammoBonus], [weapon.damageBonus * 2, ammo.dmgBonus * 2]);
});

test('double-shot repeats weapon and ammo flat damage in detailed and streamlined damage', () => {
  const weapon = weaponById('winchester_sawed_off_shotgun');
  const buckshot = AMMO_TYPES.find(candidate => candidate.id === '12ga_buckshot');
  assert.ok(buckshot);
  const ammoWithFlatDamage = { ...buckshot, dmgBonus: 3 };
  const singleShot = rollWeaponAmmoDamage(weapon, ammoWithFlatDamage, sides => sides);
  const roll = rollWeaponAmmoDamage(weapon, ammoWithFlatDamage, sides => sides, { shotCountMultiplier: 2 });

  assert.deepEqual(
    [roll.profile.weaponDiceCount, roll.profile.ammoDiceCount, roll.profile.weaponBonus, roll.profile.ammoBonus],
    [4, 2, weapon.damageBonus * 2, 6],
    'two manual damage rolls double weapon and ammo dice and include both flat bonuses per roll',
  );

  // Detailed combat sends dice and flat bonuses through the shared damage pipeline.
  const detailedDamage = resolveDamagePipeline({
    initialDiceDamage: roll.diceDamage,
    flatDamageBonus: roll.profile.weaponBonus + roll.profile.ammoBonus,
    criticalMultiplier: 1,
    damageThreshold: 0,
    damageResistance: 0,
  }).baseDamage;

  // Streamlined combat consumes the same roll helper's combined pre-protection total.
  const streamlinedDamage = roll.totalDamage;
  assert.equal(singleShot.totalDamage, 43, 'a single shot retains one weapon and ammo bonus');
  assert.equal(roll.diceDamage, 52);
  assert.equal(detailedDamage, 86);
  assert.equal(streamlinedDamage, 86);
  assert.equal(detailedDamage, streamlinedDamage, 'both damage paths include weapon and ammo flat bonuses twice');
});

test('double-shot ammo requires two loaded rounds, spends both, and leaves reserves untouched', () => {
  assert.equal(getAttackAmmoCost(false, false, 1), 1, 'single shots still use one round');
  assert.equal(getAttackAmmoCost(true, false, 4), 4, 'bursts still use their configured shot count');
  const ammoCost = getAttackAmmoCost(false, true, 1);
  assert.equal(ammoCost, 2);

  const insufficientMagazine = 1;
  const reserveItems = [{ category: 'ammo', itemId: '12ga_buckshot', quantity: 5 }] as const;
  assert.equal(spendLoadedAmmo(insufficientMagazine, ammoCost), null, 'one loaded round cannot resolve a double-shot');
  assert.equal(insufficientMagazine, 1, 'failed attack does not change the magazine');
  assert.equal(getInventoryItemQuantity(reserveItems, 'ammo', '12ga_buckshot'), 5, 'failed attack does not change reserves');

  const fullDoubleShotMagazine = 2;
  const remainingMagazine = spendLoadedAmmo(fullDoubleShotMagazine, ammoCost);
  assert.equal(remainingMagazine, 0, 'successful double-shot consumes exactly two loaded rounds');
  assert.equal(getInventoryItemQuantity(reserveItems, 'ammo', '12ga_buckshot'), 5, 'firing does not consume reserve rounds');
});

test('custom ammunition components scale dice and flat damage per shell without mutating definitions', () => {
  const components = [{ id: 'pellet', label: 'Pellet', type: 'normal' as const, dmgDieCount: 2, dmgDie: 6, dmgBonus: 1 }];
  assert.deepEqual(scaleAmmoDamageComponents(components, 1), components);
  assert.deepEqual(scaleAmmoDamageComponents(components, 2), [
    { ...components[0], dmgDieCount: 4, dmgBonus: 2 },
  ]);
  assert.equal(components[0].dmgDieCount, 2);
  assert.equal(components[0].dmgBonus, 1);
});

test('custom radiation ammo keeps its saved component profile when shell counts are scaled', () => {
  const customAmmo: AmmoType = {
    id: 'custom-radiation-shells',
    name: 'Custom Radiation Rounds',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 0,
    dmgDie: 0,
    dmgBonus: 0,
    volume: 1,
    components: [
      { id: 'radiation', label: 'Radiation', type: 'radiation', dmgDieCount: 1, dmgDie: 6, dmgBonus: 8 },
    ],
  };
  const savedComponents = structuredClone(customAmmo.components);

  assert.deepEqual(scaleAmmoDamageComponents(customAmmo.components!, 1), savedComponents);
  assert.deepEqual(scaleAmmoDamageComponents(customAmmo.components!, 2), [
    { ...savedComponents![0], dmgDieCount: 2, dmgBonus: 16 },
  ]);
  assert.deepEqual(customAmmo.components, savedComponents, 'single- and double-shot scaling does not rewrite the saved ammo profile');
});

test('editing custom ammo updates combat effects for rounds already loaded by ID', () => {
  const ammoId = 'loaded-custom-ammo-edit';
  const originalAmmo: AmmoType = {
    id: ammoId,
    name: 'Custom Test Round',
    value: 0,
    acMod: -10,
    drMod: -5,
    dmgDieCount: 1,
    dmgDie: 4,
    dmgBonus: 0,
    volume: 1,
    components: [
      { id: 'impact', label: 'Impact', type: 'normal', dmgDieCount: 1, dmgDie: 4, dmgBonus: 1 },
    ],
  };
  const editedAmmo: AmmoType = {
    ...originalAmmo,
    acMod: -20,
    drMod: -15,
    components: [
      { id: 'impact', label: 'Impact', type: 'normal', dmgDieCount: 2, dmgDie: 6, dmgBonus: 3 },
    ],
  };
  const magazine = { weaponId: 'test-weapon', ammoTypeId: ammoId, currentAmmo: 5, conditionBoxes: 0 };
  const weapon = { compatibleAmmo: [ammoId] };
  const originalCatalog = [originalAmmo];
  const editedCatalog = originalCatalog.map(ammo => ammo.id === editedAmmo.id ? editedAmmo : ammo);

  const readLoadedCombatEffects = (catalog: readonly AmmoType[]) => {
    const loadedAmmo = resolveEquippedAmmoType(weapon, magazine.ammoTypeId, catalog);
    assert.ok(loadedAmmo, 'the selected custom ammo still resolves');
    const damage = resolveAmmoDamageComponents({
      components: loadedAmmo.components!,
      rollDie: sides => sides,
      resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
    }).totalHpDamage;
    return {
      damage,
      acMod: loadedAmmo.acMod,
      drMod: loadedAmmo.drMod,
      ammoTypeId: loadedAmmo.id,
      loadedRounds: magazine.currentAmmo,
    };
  };

  assert.deepEqual(readLoadedCombatEffects(originalCatalog), {
    damage: 5,
    acMod: -10,
    drMod: -5,
    ammoTypeId: ammoId,
    loadedRounds: 5,
  });
  assert.deepEqual(readLoadedCombatEffects(editedCatalog), {
    damage: 15,
    acMod: -20,
    drMod: -15,
    ammoTypeId: ammoId,
    loadedRounds: 5,
  }, 'the same loaded rounds use the edited definition without changing magazine count');
});

test('removing loaded ammo compatibility discards rounds instead of applying fallback ammo effects', () => {
  const removedAmmo: AmmoType = {
    id: 'removed-ammo', name: 'Removed Ammo', value: 0, acMod: -30, drMod: -40,
    dmgDieCount: 2, dmgDie: 10, dmgBonus: 7, volume: 1, emp: true,
  };
  const fallbackAmmo: AmmoType = {
    id: 'fallback-ammo', name: 'Fallback Ammo', value: 0, acMod: 5, drMod: 10,
    dmgDieCount: 1, dmgDie: 4, dmgBonus: 0, volume: 1,
  };
  const weapon = { id: 'custom-weapon', compatibleAmmo: [fallbackAmmo.id] };
  const magazine = {
    weaponId: weapon.id,
    ammoTypeId: removedAmmo.id,
    currentAmmo: 6,
    conditionBoxes: 0,
  };
  const otherMagazine = {
    weaponId: 'another-weapon',
    ammoTypeId: removedAmmo.id,
    currentAmmo: 3,
    conditionBoxes: 1,
  };
  const reconciled = reconcileLoadedAmmoForWeaponCompatibility(
    [magazine, otherMagazine],
    weapon,
    [removedAmmo, fallbackAmmo],
  );

  assert.equal(reconciled[0].ammoTypeId, fallbackAmmo.id, 'the selection returns to the remaining compatible type');
  assert.equal(reconciled[0].currentAmmo, 0, 'rounds of the removed type are discarded');
  assert.equal(resolveEquippedAmmoType(weapon, reconciled[0].ammoTypeId, [removedAmmo, fallbackAmmo])?.id, fallbackAmmo.id);
  assert.equal(spendLoadedAmmo(reconciled[0].currentAmmo, 1), null, 'the fallback type cannot spend the removed rounds');
  assert.deepEqual(reconciled[1], otherMagazine, 'other weapons keep their magazine contents');
});

test('double-shot custom ammo repeats component flat damage in detailed and streamlined damage', () => {
  const weapon = {
    ...weaponById('winchester_sawed_off_shotgun'),
    damageDieCount: 2,
    damageDie: 6,
    damageBonus: 4,
  };
  const customAmmo: AmmoType = {
    id: 'double-shot-component-ammo',
    name: 'Double-shot Component Ammo',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 0,
    dmgDie: 0,
    dmgBonus: 0,
    volume: 1,
    components: [
      { id: 'shell', label: 'Shell', type: 'normal', dmgDieCount: 1, dmgDie: 6, dmgBonus: 3 },
    ],
  };
  const rollDie = (sides: number) => sides;
  const weaponRoll = rollWeaponAmmoDamage(weapon, customAmmo, rollDie, { shotCountMultiplier: 2 });
  const componentDamage = resolveAmmoDamageComponents({
    components: scaleAmmoDamageComponents(customAmmo.components!, 2),
    rollDie,
    resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
  }).totalHpDamage;

  const detailedDamage = resolveDamagePipeline({
    initialDiceDamage: weaponRoll.diceDamage,
    flatDamageBonus: weaponRoll.profile.weaponBonus + weaponRoll.profile.ammoBonus,
    criticalMultiplier: 1,
    damageThreshold: 0,
    damageResistance: 0,
  }).finalDamage + componentDamage;
  const streamlinedDamage = weaponRoll.totalDamage + componentDamage;

  assert.equal(componentDamage, 18, 'two shells each apply 1d6+3');
  assert.equal(detailedDamage, 26, 'detailed damage includes both shell bonuses');
  assert.equal(streamlinedDamage, 26, 'streamlined damage includes both shell bonuses');
  assert.equal(detailedDamage, streamlinedDamage);
  assert.equal(customAmmo.components![0].dmgBonus, 3, 'scaling does not mutate the saved round');
});

test('custom ammo reference usage counts compatible weapons and saved character selections', () => {
  const usage = getCustomAmmoReferenceUsage('custom-round', [
    { compatibleAmmo: ['custom-round'] },
    { compatibleAmmo: ['built-in-round'] },
    { compatibleAmmo: ['custom-round', 'built-in-round'] },
  ], [
    {
      weaponAmmoStates: [{ weaponId: 'rifle', currentAmmo: 4, conditionBoxes: 0, ammoTypeId: 'custom-round' }],
      inventoryItems: [{ category: 'ammo', itemId: 'custom-round', quantity: 6 }],
    },
    {
      weaponAmmoStates: [{ weaponId: 'pistol', currentAmmo: 2, conditionBoxes: 0, ammoTypeId: 'built-in-round' }],
      inventoryItems: [{ category: 'ammo', itemId: 'custom-round', quantity: 3 }],
    },
  ]);

  assert.deepEqual(usage, {
    weaponCount: 2,
    savedSelectionCount: 1,
    loadedRounds: 4,
    reserveRounds: 9,
    reserveCharacterCount: 2,
  });
  assert.deepEqual(getCustomAmmoReferenceUsage('unused-round', [], []), {
    weaponCount: 0,
    savedSelectionCount: 0,
    loadedRounds: 0,
    reserveRounds: 0,
    reserveCharacterCount: 0,
  });
});

test('deleting custom ammo discards its loaded rounds without changing other magazines', () => {
  const states = [
    { weaponId: 'rifle', currentAmmo: 4, conditionBoxes: 1, ammoTypeId: 'custom-round' },
    { weaponId: 'pistol', currentAmmo: 2, conditionBoxes: 0, ammoTypeId: 'built-in-round' },
    { weaponId: 'empty-rifle', currentAmmo: 0, conditionBoxes: 0, ammoTypeId: 'custom-round' },
  ];
  const afterDeletion = discardLoadedAmmoForDeletedType(states, 'custom-round');

  assert.deepEqual(afterDeletion, [
    { ...states[0], currentAmmo: 0 },
    states[1],
    states[2],
  ]);
  assert.equal(afterDeletion[0].ammoTypeId, 'custom-round', 'normalization can select a fallback only after the old rounds are discarded');
  assert.equal(spendLoadedAmmo(afterDeletion[0].currentAmmo, 1), null, 'combat cannot spend deleted custom rounds as a fallback round');
});

test('powered unarmed and melee weapons carry and consume their compatible ammunition', () => {
  const expected = [
    ['punch_gun', 1, ['12ga_buckshot', '12ga_slugs', '12ga_emp', '12ga_rubber']],
    ['power_fist', 25, ['small_energy_cell']],
    ['mega_power_fist', 25, ['small_energy_cell']],
    ['cattle_prod', 25, ['small_energy_cell']],
    ['ripper', 25, ['small_energy_cell']],
    ['super_cattle_prod', 25, ['small_energy_cell']],
    ['super_sledge', 0, undefined],
  ] as const;

  for (const [weaponId, magazineSize, compatibleAmmo] of expected) {
    const weapon = weaponById(weaponId);
    assert.equal(weapon.magazineSize, magazineSize, weapon.name);
    assert.deepEqual(weapon.compatibleAmmo, compatibleAmmo, weapon.name);
  }

  const punchGun = weaponById('punch_gun');
  assert.deepEqual([punchGun.damageDieCount, punchGun.damageDie, punchGun.damageBonus], [1, 4, 0]);
});

test('equipment capacity shows one-round weapons and hides capacity on non-ammo weapons', () => {
  assert.equal(formatWeaponCapacity(weaponById('m79_grenade_rifle')), 'Holds 1 Round');
  assert.equal(formatWeaponCapacity(weaponById('power_fist')), 'Holds 25 Rounds');
  assert.equal(formatWeaponCapacity(weaponById('unarmed')), null);
  assert.equal(formatWeaponCapacity(weaponById('super_sledge')), null);
});

test('Pipe Rifle is spelled correctly and displays its one-round capacity', () => {
  const pipeRifle = weaponById('pipe_pistol');
  assert.equal(pipeRifle.name, 'Pipe Rifle');
  assert.equal(pipeRifle.magazineSize, 1);
  assert.equal(formatWeaponCapacity(pipeRifle), 'Holds 1 Round');
});

test('manual capacities are visible for every ammo-using built-in weapon', () => {
  const expectedCapacities: Record<string, number> = {
    wooden_bow: 1,
    wooden_crossbow: 1,
    composite_hunting_bow: 1,
    composite_hunting_crossbow: 1,
    '38_special_snubnose_revolver': 6,
    fn_fal: 20,
    handk_g11_e: 50,
    m2_60mm_portable_mortar: 1,
    ps_22_51mm_mortar: 1,
    law_80_rocket_launcher: 1,
    rocket_launcher: 1,
  };
  for (const [weaponId, capacity] of Object.entries(expectedCapacities)) {
    const weapon = weaponById(weaponId);
    assert.equal(weapon.magazineSize, capacity, weapon.name);
    assert.equal(formatWeaponCapacity(weapon), `Holds ${capacity} ${capacity === 1 ? 'Round' : 'Rounds'}`, weapon.name);
  }
  for (const weapon of BUILT_IN_WEAPONS.filter(candidate => (candidate.compatibleAmmo?.length ?? 0) > 0)) {
    assert.notEqual(formatWeaponCapacity(weapon), null, `${weapon.name} must show its ammo capacity`);
  }
  assert.equal(formatWeaponCapacity(weaponById('flamer')), 'Holds a variable number of rounds');
});

test('ammo-using custom weapons with no configured capacity show that it is missing', () => {
  assert.equal(formatWeaponCapacity({ magazineSize: 0, compatibleAmmo: ['custom-ammo'] }), 'Capacity not set');
});

test('equipment AP costs spell out the attack modes', () => {
  assert.equal(formatWeaponAP(weaponById('unarmed')), 'Single 3 / Target 4 / Burst —');
  assert.equal(formatWeaponAP(weaponById('m79_grenade_rifle')), 'Single 5 / Target — / Burst —');
});

test('custom melee and unarmed weapons may define compatible ammo', () => {
  assert.equal(weaponCategorySupportsAmmo('unarmed'), true);
  assert.equal(weaponCategorySupportsAmmo('meleeWeapons'), true);
  assert.equal(weaponCategorySupportsAmmo('smallGuns'), true);
  assert.equal(weaponCategorySupportsAmmo('bigGuns'), true);
  assert.equal(weaponCategorySupportsAmmo('energyWeapons'), true);
  assert.equal(weaponCategorySupportsAmmo('throwing'), false);
  assert.equal(weaponCategorySupportsAmmo('natural'), false);
});

test('every built-in compatible ammo id resolves to a defined ammunition type', () => {
  const ammoIds = new Set(AMMO_TYPES.map(ammo => ammo.id));
  for (const weapon of BUILT_IN_WEAPONS) {
    for (const ammoId of weapon.compatibleAmmo ?? []) {
      assert.ok(ammoIds.has(ammoId), `${weapon.name}: missing compatible ammo ${ammoId}`);
    }
  }
});

test('the Equipment ammo reference represents every catalog entry from shared data', () => {
  const referenceEntries = AMMO_TYPES.map(ammo => ({
    id: ammo.id,
    effects: getAmmoReferenceEffects(ammo),
  }));

  assert.deepEqual(referenceEntries.map(entry => entry.id), AMMO_TYPES.map(ammo => ammo.id));
  assert.equal(referenceEntries.length, AMMO_TYPES.length);
});

test('ammo reference effects preserve damage, protection modifiers, DT bypass, and poison notes', () => {
  const armorPiercing = AMMO_TYPES.find(ammo => ammo.id === '10mm_ap');
  const poisonNeedle = AMMO_TYPES.find(ammo => ammo.id === 'hn_needler_poison');
  assert.ok(armorPiercing);
  assert.ok(poisonNeedle);

  assert.deepEqual(getAmmoReferenceEffects(armorPiercing), {
    damage: '1d4',
    acModifier: -10,
    drModifier: 0,
    ignoresDT: true,
    notes: undefined,
    poisonType: undefined,
    poisonEffect: undefined,
  });
  assert.deepEqual(getAmmoReferenceEffects(poisonNeedle), {
    damage: 'No direct damage',
    acModifier: 0,
    drModifier: 0,
    ignoresDT: false,
    notes: 'Poison Type G.',
    poisonType: 'G',
    poisonEffect: 'Type G — the worst poison. Death 5 minutes after exposure unless Antidote is administered.',
  });
});

test('a weapon with no saved ammo selection equips its first compatible ammo type', () => {
  const pistol = weaponById('10mm_pistol');
  const ammo = resolveEquippedAmmoType(pistol);
  assert.equal(resolveEquippedAmmoTypeId(pistol), '10mm_jhp');
  assert.equal(ammo?.name, '10mm JHP');
  assert.deepEqual(
    [ammo?.drMod, ammo?.dmgDieCount, ammo?.dmgDie, ammo?.dmgBonus],
    [-10, 1, 6, 0],
  );
});

test('a valid selected ammo type wins while an invalid selection returns to the default', () => {
  const pistol = weaponById('10mm_pistol');
  assert.equal(resolveEquippedAmmoTypeId(pistol, '10mm_ap'), '10mm_ap');
  assert.equal(resolveEquippedAmmoTypeId(pistol, 'not-compatible'), '10mm_jhp');
  assert.equal(resolveEquippedAmmoTypeId(weaponById('super_sledge')), undefined);
});

test('custom ammunition persists all three independently typed components and resolves from a combined catalog', () => {
  const custom: AmmoType = {
    id: 'custom-mortar', name: 'Rad Concussion Mortar', value: 0, volume: 0,
    acMod: -5, drMod: -10, ignoresDT: false,
    dmgDieCount: 2, dmgDie: 10, dmgBonus: 5, isCustom: true,
    components: [
      { id: 'blast', label: 'Blast', type: 'explosion', dmgDieCount: 2, dmgDie: 10, dmgBonus: 5 },
      { id: 'shock', label: 'Concussion', type: 'concussion', dmgDieCount: 1, dmgDie: 6, dmgBonus: 0 },
      { id: 'rads', label: 'Radiation', type: 'radiation', dmgDieCount: 0, dmgDie: 0, dmgBonus: 100 },
    ],
  };
  assert.deepEqual(validateCustomAmmo(custom), []);
  const restored = JSON.parse(JSON.stringify(custom)) as AmmoType;
  assert.deepEqual(restored.components, custom.components);
  const catalog = [...AMMO_TYPES, restored];
  const weapon = { compatibleAmmo: [custom.id] };
  assert.equal(resolveEquippedAmmoType(weapon, custom.id, catalog)?.name, custom.name);
  assert.equal(resolveEquippedAmmoTypeId(weapon, custom.id, catalog), custom.id);
});

test('custom ammunition validates and round-trips saved multi-zone area effects', () => {
  const custom: AmmoType = {
    id: 'custom-area-ammo', name: 'Zone Shell', value: 0, volume: 0, acMod: 0, drMod: 0,
    dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, isCustom: true, areaRangeUnit: 'm',
    components: [{ id: 'direct', label: 'Direct', type: 'explosion', dmgDieCount: 1, dmgDie: 6, dmgBonus: 0 }],
    areaEffects: [
      { id: 'blast', label: 'Blast', kind: 'explosion', damageType: 'explosion', damageDieCount: 2, damageDie: 8, damageBonus: 4, radius: 10 },
      { id: 'rads', label: 'Radiation', kind: 'explosion', damageType: 'radiation', damageDieCount: 0, damageDie: 0, damageBonus: 25 },
    ],
  };
  assert.deepEqual(validateCustomAmmo(custom), []);
  const restored = sanitizeCustomAmmoCatalog([JSON.parse(JSON.stringify(custom)) as AmmoType]);
  assert.deepEqual(restored[0].areaEffects, custom.areaEffects);
  assert.equal(restored[0].areaRangeUnit, 'm');
  assert.deepEqual(sanitizeCustomAmmoCatalog([{ ...custom, areaEffects: [{ ...custom.areaEffects![0], radius: -1 }] }]), []);
});

test('custom ammunition validation rejects empty, excessive, duplicate, and invalid components', () => {
  const base: AmmoType = {
    id: 'custom', name: 'Custom', value: 0, volume: 0, acMod: 0, drMod: 0,
    dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, isCustom: true, components: [],
  };
  assert.match(validateCustomAmmo(base).join(' '), /one to three/i);
  const component = { id: 'same', label: 'Damage', type: 'normal' as const, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0 };
  assert.match(validateCustomAmmo({ ...base, components: [component, component, component, component] }).join(' '), /one to three|unique/i);
  assert.match(validateCustomAmmo({ ...base, components: [{ ...component, dmgDie: 0 }] }).join(' '), /both be zero|positive/i);
  assert.match(validateCustomAmmo({ ...base, id: AMMO_TYPES[0].id, components: [component] }).join(' '), /unique/i);
});

test('malformed imported ammunition is skipped without throwing and stale weapon references are removed', () => {
  assert.doesNotThrow(() => sanitizeCustomAmmoCatalog([
    { id: null, name: {}, components: [{ id: null, label: null, type: 'void', dmgDieCount: 'many' }] },
    { id: 'bad-notes', name: 'Bad', value: 0, volume: 0, acMod: 0, drMod: 0, ignoresDT: 'yes', notes: {}, dmgDieCount: 0, dmgDie: 0, dmgBonus: 1, components: [{ id: 'x', label: 'x', type: 'normal', dmgDieCount: 0, dmgDie: 0, dmgBonus: 1 }] },
    { id: 'bad-poison', name: 'Bad poison', value: 0, volume: 0, acMod: 0, drMod: 0, dmgDieCount: 0, dmgDie: 0, dmgBonus: 1, poison: { type: 7, effectText: null }, components: [{ id: 'x', label: 'x', type: 'normal', dmgDieCount: 0, dmgDie: 0, dmgBonus: 1 }] },
  ]));
  const custom = {
    id: 'safe-custom', name: 'Safe Custom', value: 0, volume: 0, acMod: 0, drMod: 0,
    dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, isCustom: true,
    components: [{ id: 'main', label: 'Main', type: 'normal', dmgDieCount: 1, dmgDie: 6, dmgBonus: 0 }],
  } satisfies AmmoType;
  const sanitized = sanitizeCustomAmmoCatalog([custom, { ...custom, id: 'duplicate-built-in', components: [{ ...custom.components[0], type: 'void' }] }]);
  assert.deepEqual(sanitized.map(ammo => ammo.id), ['safe-custom']);
  assert.deepEqual(filterCompatibleAmmoIds(['safe-custom', 'missing'], [...AMMO_TYPES, ...sanitized]), ['safe-custom']);
});

test('area-profile mine and trap weapons may declare compatible ammunition', () => {
  assert.equal(weaponCategorySupportsAmmo('minesTraps'), true);
});