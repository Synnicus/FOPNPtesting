import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import type { Character } from '../context/types.ts';
import { MINE_TRAP_PROFILES } from './areaEffects.ts';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from './premades.ts';
import { computeWeaponPerkEffects, getWeaponPerkOwner } from './weaponPerkEffects.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';

const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

const mineCandidate = BUILT_IN_WEAPONS.find(weapon => weapon.id === 't13_antipersonnel_mine');
const mineProfileId = mineCandidate?.areaAttackProfileId;
if (!mineCandidate || !mineProfileId) {
  throw new Error('The regression fixture requires the built-in T-13 mine profile.');
}
const mine = mineCandidate;
const mineProfile = MINE_TRAP_PROFILES[mineProfileId];
if (!mineProfile) throw new Error('The built-in T-13 mine must have a blast profile.');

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

function placedMine(setter: Character, id: string): Character {
  return {
    ...setter,
    id,
    name: `${setter.name}'s T-13 mine`,
    type: 'npc',
    race: 'robot',
    perks: [],
    equippedWeaponId: mine.id,
    inventoryWeaponIds: [mine.id],
    combatDevice: {
      kind: 'mine',
      weaponId: mine.id,
      ownerCharacterId: setter.id,
      status: 'armed',
    },
  };
}

function mineAttack(
  device: Character,
  campaignCharacters: Character[],
  getPerk: Parameters<typeof computeWeaponPerkEffects>[2],
) {
  const owner = getWeaponPerkOwner(device, campaignCharacters);
  const effects = computeWeaponPerkEffects(owner, mine, getPerk);
  return {
    owner,
    attack: {
      ...mineProfile,
      rawDamage: 100,
      damageMultiplier: effects.setExplosiveDamageMultiplier,
      detonationTimingGuaranteed: effects.detonationTimingGuaranteed,
      notes: [...(mineProfile.notes ?? []), ...effects.areaAttackNotes],
      sourceDeviceId: device.id,
    },
  };
}

test('placed mine combat resolves Demolition Expert from its setter through campaign state', async () => {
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
  globals.__placedExplosiveStorage = {
    async getItem() {
      return null;
    },
    async setItem() {},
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

    const expertSetter = character('mine-setter-expert', 'Expert Setter', true);
    const ordinarySetter = character('mine-setter-ordinary', 'Ordinary Setter');
    const laterExpert = character('mine-trigger-expert', 'Unrelated Expert', true);
    const firstMine = placedMine(expertSetter, 'mine-set-by-expert');
    const secondMine = placedMine(ordinarySetter, 'mine-set-by-ordinary');
    const target = character('mine-blast-target', 'Blast Target');

    await act(async () => {
      [expertSetter, ordinarySetter, laterExpert, firstMine, secondMine, target]
        .forEach(record => current().addCharacter(record));
    });

    const savedCharacters = current().characters;
    const savedFirstMine = savedCharacters.find(record => record.id === firstMine.id)!;
    assert.equal(savedFirstMine.combatDevice?.ownerCharacterId, expertSetter.id);
    assert.deepEqual(savedFirstMine.perks, [], 'the placed device must not carry a copied perk');

    const expertSetBlast = mineAttack(savedFirstMine, savedCharacters, getPerkById);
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

    const ordinarySetBlast = mineAttack(secondMine, current().characters, getPerkById);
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
});
