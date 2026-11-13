import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import type { Character, Weapon } from '../context/types.ts';
import { createCampaignBundle, parseCampaignFile, type CampaignStateSnapshot } from './portableExports.ts';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from './premades.ts';
import { computeWeaponPerkEffects, getWeaponPerkOwner } from './weaponPerkEffects.ts';
import { BUILT_IN_WEAPONS, getWeaponAreaAttack } from './weapons.ts';

const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

const mineCandidate = BUILT_IN_WEAPONS.find(weapon => weapon.id === 't13_antipersonnel_mine');
const mineProfileId = mineCandidate?.areaAttackProfileId;
if (!mineCandidate || !mineProfileId) {
  throw new Error('The regression fixture requires the built-in T-13 mine profile.');
}
const mine = mineCandidate;

const customTrap: Weapon = {
  id: 'custom-authored-explosive-trap',
  name: 'Homemade Trap',
  category: 'minesTraps',
  damageType: 'normal',
  damageDieCount: 0,
  damageDie: 0,
  damageBonus: 0,
  skill: 'traps',
  burstLimit: 1,
  isDoubleShot: false,
  magazineSize: 0,
  weight: 0,
  minStr: 1,
  rangeNormal: 0,
  knockdownChance: 0,
  mods: [],
  isCustom: true,
  tags: [],
  hasBlastRadius: true,
  areaRangeUnit: 'hex',
  customAreaEffects: [{
    id: 'main',
    label: 'Configured blast',
    kind: 'explosion',
    damageType: 'explosion',
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    radius: 5,
  }],
};

function character(id: string, name: string, hasDemolitionExpert = false): Character {
  const premade = PREMADE_CHARACTERS.find(candidate => candidate.premadeId === 'maverick');
  assert.ok(premade, 'the regression fixture requires Maverick as a character template');
  const result = createCharacterFromPremade(premade, id);
  return {
    ...result,
    name,
    perks: hasDemolitionExpert ? [{ perkId: 'demolition_expert', rank: 1 }] : [],
    naturalProtection: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    maxHp: 300,
    currentHp: 300,
  };
}

function placedDevice(setter: Character, id: string, weapon: Weapon, kind: 'mine' | 'trap'): Character {
  return {
    ...setter,
    id,
    name: `${setter.name}'s ${weapon.name}`,
    type: 'npc',
    race: 'robot',
    perks: [],
    equippedWeaponId: weapon.id,
    inventoryWeaponIds: [weapon.id],
    combatDevice: {
      kind,
      weaponId: weapon.id,
      ownerCharacterId: setter.id,
      status: 'armed',
    },
  };
}

function gmPlacedDevice(id: string, weapon: Weapon, kind: 'mine' | 'trap' = 'trap'): Character {
  const template = PREMADE_CHARACTERS[0];
  assert.ok(template, 'the regression fixture requires a character template');
  return {
    ...createCharacterFromPremade(template, id),
    id,
    name: `GM-placed ${weapon.name}`,
    type: 'npc',
    perks: [],
    equippedWeaponId: weapon.id,
    inventoryWeaponIds: [weapon.id],
    combatDevice: {
      kind,
      weaponId: weapon.id,
      ownerCharacterId: `gm-placement:${id}`,
      status: 'armed',
    },
  };
}

function deviceAttack(
  device: Character,
  weapon: Weapon,
  campaignCharacters: Character[],
  getPerk: Parameters<typeof computeWeaponPerkEffects>[2],
) {
  const owner = getWeaponPerkOwner(device, campaignCharacters);
  const effects = computeWeaponPerkEffects(owner, weapon, getPerk);
  const areaAttack = getWeaponAreaAttack(weapon);
  assert.ok(areaAttack, `${weapon.name} must expose its configured area profile`);
  return {
    owner,
    attack: {
      ...areaAttack,
      rawDamage: 100,
      damageMultiplier: effects.setExplosiveDamageMultiplier,
      detonationTimingGuaranteed: effects.detonationTimingGuaranteed,
      notes: [...(areaAttack.notes ?? []), ...effects.areaAttackNotes],
      sourceDeviceId: device.id,
    },
  };
}

test('placed mine and custom trap combat resolve Demolition Expert from their setter', async () => {
  const storageUrl = 'test:placed-explosive-storage';
  registerHooks({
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
          source: 'export default globalThis.__placedExplosiveStorage;',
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
  const { getPerkById } = await import('./perks.ts');

  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __placedExplosiveStorage?: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: string): Promise<void>;
    };
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  let storedCampaign: string | null = null;
  globals.__placedExplosiveStorage = {
    async getItem(key) {
      return key === '@fallout_pnp_v4' ? storedCampaign : null;
    },
    async setItem(key, value) {
      if (key === '@fallout_pnp_v4') storedCampaign = value;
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

    const mount = async () => act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });
    await mount();
    assert.ok(app);

    const expertSetter = character('mine-setter-expert', 'Expert Setter', true);
    const ordinarySetter = character('mine-setter-ordinary', 'Ordinary Setter');
    const laterExpert = character('mine-trigger-expert', 'Unrelated Expert', true);
    const firstMine = placedDevice(expertSetter, 'mine-set-by-expert', mine, 'mine');
    const secondMine = placedDevice(ordinarySetter, 'mine-set-by-ordinary', mine, 'mine');
    const transferredExpertMine = placedDevice(expertSetter, 'transferred-mine-set-by-expert', mine, 'mine');
    const transferredOrdinaryMine = placedDevice(ordinarySetter, 'transferred-mine-set-by-ordinary', mine, 'mine');
    const customExpertSetter = character('custom-trap-setter-expert', 'Custom Expert Setter', true);
    const customOrdinarySetter = character('custom-trap-setter-ordinary', 'Custom Ordinary Setter');
    const customExpertTrap = placedDevice(customExpertSetter, 'custom-trap-set-by-expert', customTrap, 'trap');
    const customOrdinaryTrap = placedDevice(customOrdinarySetter, 'custom-trap-set-by-ordinary', customTrap, 'trap');
    const gmCustomTrap = gmPlacedDevice('gm-custom-trap', customTrap);
    const gmPortableMine = gmPlacedDevice('gm-portable-mine', mine, 'mine');
    const syntheticOwnerExpert = character(
      `gm-placement:${gmPortableMine.id}`,
      'Expert with a colliding synthetic owner ID',
      true,
    );
    const target = character('mine-blast-target', 'Blast Target');

    await act(async () => {
      current().addCustomWeapon(customTrap);
      [expertSetter, ordinarySetter, laterExpert, firstMine, secondMine,
        transferredExpertMine, transferredOrdinaryMine,
        customExpertSetter, customOrdinarySetter, customExpertTrap, customOrdinaryTrap,
        gmCustomTrap, gmPortableMine, syntheticOwnerExpert, target]
        .forEach(record => current().addCharacter(record));
    });

    const campaignSnapshot = JSON.parse(current().exportCampaign()) as CampaignStateSnapshot;
    const portableCampaign = createCampaignBundle(campaignSnapshot, []);
    const parsedPortableCampaign = parseCampaignFile(JSON.stringify(portableCampaign));
    assert.equal(parsedPortableCampaign.ok, true, 'the portable campaign export parses before transfer');
    if (!parsedPortableCampaign.ok || parsedPortableCampaign.source !== 'portable') {
      throw new Error('Expected a portable campaign export');
    }
    const portableExpertMine = parsedPortableCampaign.bundle.state.characters
      .find(record => record.id === transferredExpertMine.id)!;
    const portableOrdinaryMine = parsedPortableCampaign.bundle.state.characters
      .find(record => record.id === transferredOrdinaryMine.id)!;
    const portableExpertTrap = parsedPortableCampaign.bundle.state.characters
      .find(record => record.id === customExpertTrap.id)!;
    const portableOrdinaryTrap = parsedPortableCampaign.bundle.state.characters
      .find(record => record.id === customOrdinaryTrap.id)!;
    assert.equal(portableExpertMine.combatDevice?.ownerCharacterId, expertSetter.id);
    assert.equal(portableOrdinaryMine.combatDevice?.ownerCharacterId, ordinarySetter.id);
    assert.equal(portableExpertTrap.combatDevice?.ownerCharacterId, customExpertSetter.id,
      'portable export retains the custom trap setter with Demolition Expert');
    assert.equal(portableOrdinaryTrap.combatDevice?.ownerCharacterId, customOrdinarySetter.id,
      'portable export retains the custom trap setter without Demolition Expert');
    const portableCustomTrap = parsedPortableCampaign.bundle.state.customWeapons
      .find(weapon => weapon.id === customTrap.id);
    assert.ok(portableCustomTrap, 'portable export retains the custom trap weapon definition');
    assert.deepEqual(portableCustomTrap.customAreaEffects, customTrap.customAreaEffects);
    await act(async () => {
      assert.deepEqual(
        await current().importCampaign(JSON.stringify(parsedPortableCampaign.bundle.state)),
        { ok: true },
        'portable campaign import succeeds',
      );
    });

    await act(async () => renderer?.unmount());
    renderer = undefined;
    app = undefined;
    await mount();
    const reloadedCharacters = current().characters;
    const reloadedCustomTrap = current().allWeapons.find(weapon => weapon.id === customTrap.id);
    assert.ok(reloadedCustomTrap, 'reload restores the custom trap weapon definition');
    assert.deepEqual(reloadedCustomTrap.customAreaEffects, customTrap.customAreaEffects);
    const reloadedExpertMine = reloadedCharacters.find(record => record.id === transferredExpertMine.id)!;
    const reloadedOrdinaryMine = reloadedCharacters.find(record => record.id === transferredOrdinaryMine.id)!;
    const reloadedExpertTrap = reloadedCharacters.find(record => record.id === customExpertTrap.id)!;
    const reloadedOrdinaryTrap = reloadedCharacters.find(record => record.id === customOrdinaryTrap.id)!;
    const reloadedGmMine = reloadedCharacters.find(record => record.id === gmPortableMine.id)!;
    const reloadedSyntheticOwnerExpert = reloadedCharacters
      .find(record => record.id === syntheticOwnerExpert.id)!;
    assert.equal(reloadedExpertMine.combatDevice?.ownerCharacterId, expertSetter.id,
      'reload retains the Demolition Expert setter ID');
    assert.equal(reloadedOrdinaryMine.combatDevice?.ownerCharacterId, ordinarySetter.id,
      'reload retains the ordinary setter ID despite another character having Demolition Expert');
    assert.equal(reloadedExpertTrap.combatDevice?.ownerCharacterId, customExpertSetter.id,
      'reload retains the custom trap setter with Demolition Expert');
    assert.equal(reloadedOrdinaryTrap.combatDevice?.ownerCharacterId, customOrdinarySetter.id,
      'reload retains the custom trap setter without Demolition Expert');
    assert.equal(reloadedGmMine.combatDevice?.ownerCharacterId, `gm-placement:${gmPortableMine.id}`,
      'portable transfer and reload retain the GM-only synthetic owner marker');
    assert.equal(reloadedSyntheticOwnerExpert.perks[0]?.perkId, 'demolition_expert',
      'the campaign includes an expert whose ID exactly matches the mine’s synthetic owner ID');

    const transferredExpertBlast = deviceAttack(reloadedExpertMine, mine, reloadedCharacters, getPerkById);
    assert.equal(transferredExpertBlast.owner?.id, expertSetter.id);
    assert.equal(transferredExpertBlast.attack.damageMultiplier, 1.5);
    assert.equal(transferredExpertBlast.attack.detonationTimingGuaranteed, true);
    assert.match(transferredExpertBlast.attack.notes.join(' '), /damage ×1\.5; detonation timing guaranteed/i);
    await act(async () => {
      current().applyAreaAttack(transferredExpertBlast.attack, [target.id], reloadedExpertMine.id, mine.name);
    });
    let transferredReceipt = current().areaAttackReceipt!;
    assert.equal(transferredReceipt.results.find(result => result.targetId === target.id)?.damage, 150);
    assert.ok(transferredReceipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));

    const transferredOrdinaryBlast = deviceAttack(reloadedOrdinaryMine, mine, current().characters, getPerkById);
    assert.equal(transferredOrdinaryBlast.owner?.id, ordinarySetter.id);
    assert.equal(transferredOrdinaryBlast.attack.damageMultiplier, 1,
      'an unrelated character’s Demolition Expert perk does not affect this mine');
    assert.equal(transferredOrdinaryBlast.attack.detonationTimingGuaranteed, false);
    await act(async () => {
      current().applyAreaAttack(
        transferredOrdinaryBlast.attack, [target.id], reloadedOrdinaryMine.id, mine.name,
      );
    });
    transferredReceipt = current().areaAttackReceipt!;
    assert.equal(transferredReceipt.results.find(result => result.targetId === target.id)?.damage, 100);
    assert.ok(!transferredReceipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));

    const savedCharacters = current().characters;
    const savedFirstMine = savedCharacters.find(record => record.id === firstMine.id)!;
    assert.equal(savedFirstMine.combatDevice?.ownerCharacterId, expertSetter.id);
    assert.deepEqual(savedFirstMine.perks, [], 'the placed device must not carry a copied perk');

    const expertSetBlast = deviceAttack(savedFirstMine, mine, savedCharacters, getPerkById);
    assert.equal(expertSetBlast.owner?.id, expertSetter.id);
    assert.equal(expertSetBlast.attack.damageMultiplier, 1.5);
    assert.equal(expertSetBlast.attack.detonationTimingGuaranteed, true);
    assert.match(expertSetBlast.attack.notes.join(' '), /damage ×1\.5; detonation timing guaranteed/i);

    await act(async () => {
      current().applyAreaAttack(expertSetBlast.attack, [target.id], savedFirstMine.id, mine.name);
    });
    let receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === target.id)?.damage, 150);
    assert.ok(receipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));
    assert.equal(current().characters.find(record => record.id === firstMine.id)?.combatDevice?.status, 'triggered');

    const ordinarySetBlast = deviceAttack(secondMine, mine, current().characters, getPerkById);
    assert.equal(ordinarySetBlast.owner?.id, ordinarySetter.id);
    assert.equal(ordinarySetBlast.attack.damageMultiplier, 1);
    assert.equal(ordinarySetBlast.attack.detonationTimingGuaranteed, false);
    await act(async () => {
      current().applyAreaAttack(ordinarySetBlast.attack, [target.id], secondMine.id, mine.name);
    });
    receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === target.id)?.damage, 100);
    assert.ok(!receipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));
    assert.equal(current().characters.find(record => record.id === secondMine.id)?.combatDevice?.status, 'triggered');
    assert.equal(laterExpert.perks[0]?.perkId, 'demolition_expert');

    const savedCustomExpertTrap = current().characters.find(record => record.id === customExpertTrap.id)!;
    const savedCustomOrdinaryTrap = current().characters.find(record => record.id === customOrdinaryTrap.id)!;
    assert.equal(savedCustomExpertTrap.combatDevice?.ownerCharacterId, customExpertSetter.id);
    assert.equal(savedCustomOrdinaryTrap.combatDevice?.ownerCharacterId, customOrdinarySetter.id);
    assert.deepEqual(savedCustomExpertTrap.perks, [], 'the custom trap must not carry copied perks');

    const customExpertBlast = deviceAttack(
      savedCustomExpertTrap, reloadedCustomTrap, current().characters, getPerkById,
    );
    assert.equal(customExpertBlast.owner?.id, customExpertSetter.id);
    assert.equal(customExpertBlast.attack.profileId, `custom-weapon:${reloadedCustomTrap.id}`);
    assert.equal(customExpertBlast.attack.damageMultiplier, 1.5);
    assert.equal(customExpertBlast.attack.detonationTimingGuaranteed, true);
    assert.match(customExpertBlast.attack.notes.join(' '), /damage ×1\.5; detonation timing guaranteed/i);
    await act(async () => {
      current().applyAreaAttack(customExpertBlast.attack, [target.id], savedCustomExpertTrap.id, customTrap.name);
    });
    receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === target.id)?.damage, 150);
    assert.ok(receipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));

    const customOrdinaryBlast = deviceAttack(
      savedCustomOrdinaryTrap, reloadedCustomTrap, current().characters, getPerkById,
    );
    assert.equal(customOrdinaryBlast.owner?.id, customOrdinarySetter.id);
    assert.equal(customOrdinaryBlast.attack.damageMultiplier, 1);
    assert.equal(customOrdinaryBlast.attack.detonationTimingGuaranteed, false);
    await act(async () => {
      current().applyAreaAttack(customOrdinaryBlast.attack, [target.id], savedCustomOrdinaryTrap.id, customTrap.name);
    });
    receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === target.id)?.damage, 100);
    assert.ok(!receipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));
    assert.equal(current().characters.find(record => record.id === customExpertTrap.id)?.combatDevice?.status, 'triggered');
    assert.equal(current().characters.find(record => record.id === customOrdinaryTrap.id)?.combatDevice?.status, 'triggered');

    const savedGmCustomTrap = current().characters.find(record => record.id === gmCustomTrap.id)!;
    assert.equal(savedGmCustomTrap.combatDevice?.ownerCharacterId, `gm-placement:${gmCustomTrap.id}`);
    assert.deepEqual(savedGmCustomTrap.perks, [], 'the GM-placed trap must not carry copied perks');
    const gmCustomBlast = deviceAttack(savedGmCustomTrap, customTrap, current().characters, getPerkById);
    assert.equal(gmCustomBlast.owner, null, 'a GM-placed trap must not resolve the selected expert as its setter');
    assert.equal(gmCustomBlast.attack.damageMultiplier, 1);
    assert.equal(gmCustomBlast.attack.detonationTimingGuaranteed, false);
    assert.ok(!gmCustomBlast.attack.notes.some(note => /Demolition Expert/i.test(note)));
    await act(async () => {
      current().applyAreaAttack(gmCustomBlast.attack, [target.id], savedGmCustomTrap.id, customTrap.name);
    });
    receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === target.id)?.damage, 100);
    assert.ok(!receipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));
    assert.equal(current().characters.find(record => record.id === gmCustomTrap.id)?.combatDevice?.status, 'triggered');

    const gmMineBlast = deviceAttack(reloadedGmMine, mine, current().characters, getPerkById);
    assert.equal(gmMineBlast.owner, null,
      'a synthetic owner ID never resolves to a character, even when that character has Demolition Expert');
    assert.equal(gmMineBlast.attack.damageMultiplier, 1);
    assert.equal(gmMineBlast.attack.detonationTimingGuaranteed, false);
    assert.ok(!gmMineBlast.attack.notes.some(note => /Demolition Expert/i.test(note)));
    await act(async () => {
      current().applyAreaAttack(gmMineBlast.attack, [target.id], reloadedGmMine.id, mine.name);
    });
    receipt = current().areaAttackReceipt!;
    assert.equal(receipt.results.find(result => result.targetId === target.id)?.damage, 100);
    assert.ok(!receipt.results.find(result => result.targetId === target.id)?.notes
      .some(note => /set explosive detonates on time/i.test(note)));
    assert.equal(current().characters.find(record => record.id === gmPortableMine.id)?.combatDevice?.status, 'triggered');
  } finally {
    await act(async () => renderer?.unmount());
    delete globals.__placedExplosiveStorage;
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});

test('character-laid devices retain their setter while GM-placed devices have no character owner', () => {
  const placementStart = combatSource.indexOf('const resolveLayDeviceAttempt');
  const placementEnd = combatSource.indexOf('// Defend:', placementStart);
  const placement = combatSource.slice(placementStart, placementEnd);
  assert.match(placement, /const placementActor = gmPlacement \? null : attacker/);
  assert.match(placement, /deviceOwnerCharacterId = placementActor\?\.id \?\? `gm-placement:\$\{id\}`/);
  assert.match(placement, /ownerCharacterId:\s*deviceOwnerCharacterId/);

  assert.match(combatSource, /getWeaponPerkOwner\(attacker,\s*characters\)/);
  assert.match(combatSource, /computeWeaponPerkEffects\(weaponPerkOwner,\s*weapon,\s*getPerkById\)/);
  const triggerStart = combatSource.indexOf('const openWeaponAreaAttack');
  const triggerEnd = combatSource.indexOf('const handleAreaAttackApply', triggerStart);
  const trigger = combatSource.slice(triggerStart, triggerEnd);
  assert.match(trigger, /damageMultiplier:\s*areaPerkEffects\.setExplosiveDamageMultiplier/);
  assert.match(trigger, /detonationTimingGuaranteed:\s*true/);
  assert.match(trigger, /sourceDeviceId:\s*attacker\.id/);

  const visualizerStart = combatSource.indexOf('const openVisualizerDeviceDetonation');
  const visualizerEnd = combatSource.indexOf('const handleAreaAttackApply', visualizerStart);
  const visualizerDetonation = combatSource.slice(visualizerStart, visualizerEnd);
  assert.match(visualizerDetonation, /getWeaponPerkOwner\(device,\s*characters\)/);
  assert.match(visualizerDetonation, /computeWeaponPerkEffects\(owner,\s*deviceWeapon,\s*getPerkById\)/);
  assert.match(visualizerDetonation, /damageMultiplier:\s*perkEffects\.setExplosiveDamageMultiplier/);
  assert.match(visualizerDetonation, /detonationTimingGuaranteed:\s*true/);
});
