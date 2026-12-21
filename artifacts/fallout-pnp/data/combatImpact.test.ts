import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import { DEFAULT_SKILLS, type Armor, type Character, type InitiativeEntry } from '../context/types.ts';
import { BUILT_IN_ARMOR } from './armor.ts';
import {
  createCombatImpactPlayback,
  hasAreaCombatDamage,
  hasDirectCombatDamage,
  requestCombatImpact,
  type CombatImpactPlayer,
} from './combatImpact.ts';
import { applyRabidKillAPReward } from './combatRewards.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const appContext = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
const campaignOptionsModal = readFileSync(
  new URL('../components/CampaignOptionsModal.tsx', import.meta.url),
  'utf8',
);
const vaultRadioContext = readFileSync(
  new URL('../context/VaultRadioContext.tsx', import.meta.url),
  'utf8',
);

function createPlayer(seekTo: () => Promise<void> = () => Promise.resolve()) {
  const calls = { seekTo: 0, play: 0, pause: 0 };
  const player: CombatImpactPlayer = {
    volume: 1,
    seekTo: async seconds => {
      assert.equal(seconds, 0);
      calls.seekTo += 1;
      await seekTo();
    },
    play: () => { calls.play += 1; },
    pause: () => { calls.pause += 1; },
  };
  return { player, calls };
}

const flushPromises = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function combatant(id: string, overrides: Partial<Character> = {}): Character {
  return {
    id, name: id, type: 'pc', race: 'human', level: 1, xp: 0,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    maxHp: 30, currentHp: 30, armorClass: 5, tempAC: 0, maxAP: 7, currentAP: 7,
    position: 'standing', sequence: 10, skills: { ...DEFAULT_SKILLS },
    taggedSkills: [], unspentSkillPoints: 0, perks: [], radiationResistance: 0,
    gasResistance: 0, electricityResistance: 0, weaponAmmoStates: [], injuries: [],
    isKnockedOut: false, knockOutRoundsLeft: 0, conditions: [],
    ...overrides,
  };
}

function initiativeEntry(character: Character): InitiativeEntry {
  return {
    id: `entry-${character.id}`, characterId: character.id, name: character.name,
    initiative: 10, sequence: character.sequence, currentAP: character.currentAP, maxAP: character.maxAP,
    currentHp: character.currentHp, maxHp: character.maxHp, armorClass: character.armorClass,
    tempAC: 0, position: character.position, hasActed: false, isActive: false,
  };
}

test('direct and area impacts require positive HP damage', () => {
  assert.equal(hasDirectCombatDamage(4), true);
  assert.equal(hasDirectCombatDamage(0), false);
  assert.equal(hasDirectCombatDamage(-1), false);

  assert.equal(hasAreaCombatDamage([]), false);
  assert.equal(hasAreaCombatDamage([{ damage: 0 }]), false);
  assert.equal(hasAreaCombatDamage([{ damage: 0, radiationExposure: 8 }]), false);
  assert.equal(hasAreaCombatDamage([{ damage: 0 }, { damage: 3 }]), true);
});

test('Rabid earns 5 AP for each lethal combat hit, mirrored and capped', () => {
  const attacker = { id: 'attacker', currentHp: 12, currentAP: 2, traits: ['rabid'] };
  const firstTarget = { id: 'first-target', currentHp: 0, currentAP: 0 };
  const secondTarget = { id: 'second-target', currentHp: 0, currentAP: 0 };
  const firstEntry = { characterId: attacker.id, currentAP: attacker.currentAP };

  const firstKill = applyRabidKillAPReward(
    [attacker, firstTarget],
    [firstEntry],
    firstTarget.id,
    3,
    attacker.id,
    () => 20,
  );
  assert.ok(firstKill);
  assert.equal(firstKill.characters[0].currentAP, 7);
  assert.equal(firstKill.initiativeEntries[0].currentAP, 7);

  const secondKill = applyRabidKillAPReward(
    [firstKill.characters[0], secondTarget],
    [{ ...firstKill.initiativeEntries[0] }],
    secondTarget.id,
    1,
    attacker.id,
    () => 20,
  );
  assert.ok(secondKill);
  assert.equal(secondKill.characters[0].currentAP, 12, 'each separate kill awards another 5 AP');
  assert.equal(secondKill.initiativeEntries[0].currentAP, 12);

  const cappedTarget = { id: 'capped-target', currentHp: 0, currentAP: 0 };
  const cappedKill = applyRabidKillAPReward(
    [{ ...secondKill.characters[0], currentAP: 18 }, cappedTarget],
    [secondKill.initiativeEntries[0]],
    cappedTarget.id,
    1,
    attacker.id,
    () => 20,
  );
  assert.ok(cappedKill);
  assert.equal(cappedKill.characters[0].currentAP, 20);
  assert.equal(cappedKill.initiativeEntries[0].currentAP, 20);
});

test('nonlethal damage and non-Rabid kills award no AP', () => {
  const target = { id: 'target', currentHp: 0, currentAP: 0 };
  const initiativeEntries = [{ characterId: 'attacker', currentAP: 3 }];
  const rabid = { id: 'attacker', currentHp: 10, currentAP: 3, traits: ['rabid'] };
  const nonRabid = { ...rabid, traits: [] };

  assert.equal(
    applyRabidKillAPReward([rabid, { ...target, currentHp: 4 }], initiativeEntries, target.id, 5, rabid.id, () => 20),
    null,
    'nonlethal damage is not a kill',
  );
  assert.equal(
    applyRabidKillAPReward([nonRabid, target], initiativeEntries, target.id, 5, nonRabid.id, () => 20),
    null,
    'a non-Rabid attacker receives no kill reward',
  );
});

test('combat damage applies the Rabid reward helper to the lethal target transition', () => {
  assert.match(appContext, /applyRabidKillAPReward\([\s\S]*?characterId,[\s\S]*?target\.currentHp,[\s\S]*?attackerCharacterId/);
});

test('replaying a lethal receipt does not award Rabid AP twice', async () => {
  const id = `rabid-receipt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const storageUrl = `test:${id}-storage`;
  const storageGlobal = `__${id.replaceAll('-', '_')}Storage`;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@react-native-async-storage/async-storage') return { url: storageUrl, shortCircuit: true };
      if (specifier === 'react-native' || specifier === 'expo-file-system') return { url: `test:${specifier}`, shortCircuit: true };
      if (specifier.startsWith('@/')) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === storageUrl) return { format: 'module', shortCircuit: true, source: `export default globalThis.${storageGlobal};` };
      if (url === 'test:react-native') return { format: 'module', shortCircuit: true, source: "export const Platform = { OS: 'web' };" };
      if (url === 'test:expo-file-system') return { format: 'module', shortCircuit: true, source: 'export class Directory {} export const Paths = {};' };
      if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
        return {
          format: 'module',
          shortCircuit: true,
          source: ts.transpileModule(readFileSync(fileURLToPath(new URL(url)), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React },
          }).outputText,
        };
      }
      return nextLoad(url, context);
    },
  });
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    [key: string]: unknown;
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals[storageGlobal] = {
    async getItem() { return null; },
    async setItem() {},
  };

  let renderer: ReactTestRenderer | undefined;
  try {
    const { AppProvider, useApp } = await import('../context/AppContext.tsx');
    let app: ReturnType<typeof useApp> | undefined;
    function Consumer() {
      app = useApp();
      return null;
    }
    await act(async () => {
      renderer = create(React.createElement(AppProvider, null, React.createElement(Consumer)));
    });

    const attacker = combatant(`${id}-attacker`, {
      currentAP: 0,
      traits: ['rabid'],
      special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 10, luck: 5 },
    });
    const firstTarget = combatant(`${id}-first`, { currentHp: 3, maxHp: 3 });
    const secondTarget = combatant(`${id}-second`, { currentHp: 3, maxHp: 3 });
    const effectTarget = combatant(`${id}-effect`, { currentHp: 3, maxHp: 3 });
    const expiredEffectTarget = combatant(`${id}-expired-effect`, { currentHp: 3, maxHp: 3 });
    await act(async () => {
      app!.addCharacter(attacker);
      app!.addCharacter(firstTarget);
      app!.addCharacter(secondTarget);
      app!.addCharacter(effectTarget);
      app!.addCharacter(expiredEffectTarget);
    });
    const characters = [attacker, firstTarget, secondTarget, effectTarget, expiredEffectTarget].map(character =>
      app!.characters.find(candidate => candidate.id === character.id)!,
    );
    await act(async () => characters.forEach(character => app!.addInitiativeEntry(initiativeEntry(character))));

    const applyLethalReceipt = (receiptId: string, targetId: string) => {
      app!.applyCombatDamage(receiptId, targetId, 3, 1, undefined, undefined, attacker.id);
    };
    await act(async () => applyLethalReceipt(`${id}-receipt-one`, firstTarget.id));
    await act(async () => applyLethalReceipt(`${id}-receipt-one`, firstTarget.id));

    const afterReplay = app!.characters.find(character => character.id === attacker.id)!;
    const attackerEntry = () => app!.initiativeEntries.find(entry => entry.characterId === attacker.id)!;
    assert.equal(afterReplay.currentAP, 5, 'replaying the same lethal receipt awards the 5 AP bonus only once');
    assert.equal(attackerEntry().currentAP, 5, 'the initiative AP mirrors the character after the replay');

    await act(async () => applyLethalReceipt(`${id}-receipt-two`, secondTarget.id));
    const afterSecondKill = app!.characters.find(character => character.id === attacker.id)!;
    assert.equal(afterSecondKill.currentAP, 10, 'a distinct lethal receipt awards another 5 AP');
    assert.equal(attackerEntry().currentAP, 10, 'the initiative AP stays synchronized after the distinct kill');

    await act(async () => app!.addEffect(attacker.id, {
      id: `${id}-agility-effect`,
      kind: 'other',
      name: 'Combat Agility',
      statMods: { agility: 2 },
      isActive: true,
    }));
    assert.equal(attackerEntry().maxAP, 10, 'adding a generic effect does not refresh the stored initiative maximum');

    await act(async () => applyLethalReceipt(`${id}-receipt-effect`, effectTarget.id));
    const afterEffectKill = app!.characters.find(character => character.id === attacker.id)!;
    assert.equal(afterEffectKill.currentAP, 11, 'the kill caps its reward at the effect-adjusted maximum AP');
    assert.equal(attackerEntry().currentAP, 11, 'the initiative entry receives the same capped AP total');
    assert.equal(attackerEntry().maxAP, 11, 'the initiative maximum refreshes to match the active combat effect');

    await act(async () => app!.removeEffect(attacker.id, `${id}-agility-effect`));
    await act(async () => applyLethalReceipt(`${id}-receipt-expired-effect`, expiredEffectTarget.id));
    const afterExpiredEffectKill = app!.characters.find(character => character.id === attacker.id)!;
    assert.equal(afterExpiredEffectKill.currentAP, 10, 'the next kill respects the lower maximum after the effect expires');
    assert.equal(attackerEntry().currentAP, 10, 'the initiative entry mirrors AP after the maximum decreases');
    assert.equal(attackerEntry().maxAP, 10, 'the initiative maximum refreshes after the effect expires');

    const armorId = `${id}-rabid-armor`;
    const armorBase = BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!;
    const armorWithoutAgility: Armor = {
      ...armorBase,
      id: armorId,
      name: 'Rabid AP Test Armor',
      effects: { special: {}, skills: {} },
      isCustom: true,
    };
    const armorWithAgility: Armor = {
      ...armorWithoutAgility,
      effects: { special: { agility: 2 }, skills: {} },
    };
    const armorAttacker = combatant(`${id}-armor-attacker`, {
      currentAP: 0,
      traits: ['rabid'],
      special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
      equippedBodyArmorId: armorId,
    });
    const armorTargets = [
      combatant(`${id}-armor-target-one`, { currentHp: 3, maxHp: 3 }),
      combatant(`${id}-armor-target-two`, { currentHp: 3, maxHp: 3 }),
      combatant(`${id}-armor-target-three`, { currentHp: 3, maxHp: 3 }),
    ];
    await act(async () => {
      app!.addCustomArmor(armorWithoutAgility);
      app!.addCharacter(armorAttacker);
      armorTargets.forEach(target => app!.addCharacter(target));
    });
    const armorCharacters = [armorAttacker, ...armorTargets].map(character =>
      app!.characters.find(candidate => candidate.id === character.id)!,
    );
    await act(async () => armorCharacters.forEach(character => app!.addInitiativeEntry(initiativeEntry(character))));
    const armorAttackerEntry = () => app!.initiativeEntries.find(entry => entry.characterId === armorAttacker.id)!;
    const applyArmorKill = (receiptId: string, targetId: string) => {
      app!.applyCombatDamage(receiptId, targetId, 3, 1, undefined, undefined, armorAttacker.id);
    };

    await act(async () => applyArmorKill(`${id}-armor-kill-one`, armorTargets[0].id));
    assert.equal(app!.characters.find(character => character.id === armorAttacker.id)!.currentAP, 5);
    assert.equal(armorAttackerEntry().currentAP, 5, 'initiative AP mirrors the first reward at the unmodified armor cap');

    await act(async () => app!.updateCustomArmor(armorWithAgility));
    const increasedArmorMaxAP = armorAttackerEntry().maxAP;
    assert.equal(increasedArmorMaxAP, 8, 'worn armor Agility raises the maximum AP during combat');
    await act(async () => applyArmorKill(`${id}-armor-kill-two`, armorTargets[1].id));
    assert.equal(app!.characters.find(character => character.id === armorAttacker.id)!.currentAP, increasedArmorMaxAP);
    assert.equal(armorAttackerEntry().currentAP, increasedArmorMaxAP, 'the kill uses the increased armor-adjusted cap');
    assert.equal(armorAttackerEntry().maxAP, increasedArmorMaxAP);

    await act(async () => app!.updateCustomArmor(armorWithoutAgility));
    const decreasedArmorMaxAP = armorAttackerEntry().maxAP;
    assert.equal(decreasedArmorMaxAP, 7, 'removing the worn armor Agility lowers the maximum AP during combat');
    assert.equal(app!.characters.find(character => character.id === armorAttacker.id)!.currentAP, decreasedArmorMaxAP);
    await act(async () => applyArmorKill(`${id}-armor-kill-three`, armorTargets[2].id));
    assert.equal(app!.characters.find(character => character.id === armorAttacker.id)!.currentAP, decreasedArmorMaxAP);
    assert.equal(armorAttackerEntry().currentAP, decreasedArmorMaxAP, 'the kill remains capped after the armor maximum falls');
    assert.equal(armorAttackerEntry().maxAP, decreasedArmorMaxAP);
  } finally {
    await act(async () => renderer?.unmount());
    hooks.deregister();
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    delete globals[storageGlobal];
  }
});

test('disabled Combat Sounds skips audio work; enabled Combat Sounds plays one impact', async () => {
  const muted = createPlayer();
  requestCombatImpact(muted.player, () => false);
  await flushPromises();
  assert.deepEqual(muted.calls, { seekTo: 0, play: 0, pause: 0 });

  const enabled = createPlayer();
  requestCombatImpact(enabled.player, () => true);
  await flushPromises();
  assert.equal(enabled.player.volume, 0.55);
  assert.deepEqual(enabled.calls, { seekTo: 1, play: 1, pause: 0 });
});

test('combat volume scales impacts from silent to full volume', async () => {
  for (const volume of [0, 0.4, 1]) {
    const { player, calls } = createPlayer();
    requestCombatImpact(player, () => true, () => volume);
    await flushPromises();
    assert.equal(player.volume, 0.55 * volume);
    assert.equal(calls.play, 1);
  }
});

test('impact playback uses the latest combat volume after its seek completes', async () => {
  let resolveSeek!: () => void;
  let volume = 0.2;
  const { player } = createPlayer(() => new Promise<void>(resolve => { resolveSeek = resolve; }));
  requestCombatImpact(player, () => true, () => volume);
  volume = 0.7;
  resolveSeek();
  await flushPromises();
  assert.equal(player.volume, 0.55 * 0.7);
});

test('turning Combat Sounds off while the player seeks suppresses the pending impact', async () => {
  let resolveSeek!: () => void;
  let enabled = true;
  const { player, calls } = createPlayer(() => new Promise<void>(resolve => { resolveSeek = resolve; }));
  requestCombatImpact(player, () => enabled);

  enabled = false;
  resolveSeek();
  await flushPromises();

  assert.deepEqual(calls, { seekTo: 1, play: 0, pause: 0 });
});

test('an interrupted seek is discarded and the next enabled impact plays once', async () => {
  let resolveFirstSeek!: () => void;
  let seekCount = 0;
  const { player, calls } = createPlayer(() => {
    seekCount += 1;
    return seekCount === 1
      ? new Promise<void>(resolve => { resolveFirstSeek = resolve; })
      : Promise.resolve();
  });
  const playback = createCombatImpactPlayback(player, () => true);

  playback.request();
  playback.interrupt();
  resolveFirstSeek();
  await flushPromises();
  assert.deepEqual(calls, { seekTo: 1, play: 0, pause: 1 });

  playback.request();
  await flushPromises();
  assert.deepEqual(calls, { seekTo: 2, play: 1, pause: 1 });
});

test('an interrupted impact is stopped on return and disabled sounds stay muted', async () => {
  let enabled = true;
  const { player, calls } = createPlayer();
  const playback = createCombatImpactPlayback(player, () => enabled);

  playback.request();
  await flushPromises();
  assert.equal(calls.play, 1);

  playback.interrupt();
  playback.interrupt();
  enabled = false;
  playback.request();
  await flushPromises();

  assert.deepEqual(calls, { seekTo: 1, play: 1, pause: 2 });
});

test('combat impacts use only the saved Combat Sounds preference', async () => {
  for (const systemSoundsEnabled of [false, true]) {
    for (const musicEnabled of [false, true]) {
      for (const combatSoundsEnabled of [false, true]) {
        const { player, calls } = createPlayer();
        const preferences = { systemSoundsEnabled, musicEnabled, combatSoundsEnabled };
        requestCombatImpact(player, () => preferences.combatSoundsEnabled);
        await flushPromises();
        assert.equal(
          calls.play,
          combatSoundsEnabled ? 1 : 0,
          `system=${systemSoundsEnabled}, radio=${musicEnabled}, combat=${combatSoundsEnabled}`,
        );
      }
    }
  }
});

test('direct and area combat handlers request at most one impact for HP damage only', () => {
  assert.match(combatScreen, /if \(hasDirectCombatDamage\(totalDamage\)\) playCombatImpact\(\)/);
  assert.match(combatScreen, /if \(hasAreaCombatDamage\(areaAttackReceipt\.results\)\) playCombatImpact\(\)/);
  assert.match(combatScreen, /lastAreaImpactRequestId\.current === areaAttackReceipt\.requestId/);
  assert.match(combatScreen, /attackApplied\.current \|\|/);
  assert.match(combatScreen, /createCombatImpactPlayback\([\s\S]*?\(\) => combatSoundsEnabledRef\.current,[\s\S]*?\(\) => combatEffectsVolumeRef\.current/);
  assert.match(combatScreen, /AppState\.addEventListener\('change', state =>/);
  assert.match(combatScreen, /if \(wasInterrupted\) \{[\s\S]*?combatImpactPlayback\.interrupt\(\)/);
  assert.match(combatScreen, /useAudioPlayer\(require\('\.\.\/\.\.\/assets\/combat-impact\.wav'\)\)/);
  assert.doesNotMatch(combatScreen, /systemSoundsEnabled|musicEnabled|musicVolume/);
});

test('audio options keep sound toggles independent and separate radio playback from station selection', () => {
  assert.match(campaignOptionsModal, /label="System sounds"[\s\S]*?value=\{systemSoundsEnabled\}[\s\S]*?onValueChange=\{setSystemSoundsEnabled\}/);
  assert.match(campaignOptionsModal, /label="Combat Sounds"[\s\S]*?value=\{combatSoundsEnabled\}[\s\S]*?onValueChange=\{setCombatSoundsEnabled\}/);
  assert.match(campaignOptionsModal, /\{combatSoundsEnabled && \([\s\S]*?label="Character voice volume"[\s\S]*?value=\{combatVoiceVolume\}[\s\S]*?onValueChange=\{setCombatVoiceVolume\}[\s\S]*?testID="combat-voice-volume"[\s\S]*?testButtonTestID="combat-voice-volume-test"/);
  assert.match(campaignOptionsModal, /label="Weapon and vehicle effects volume"[\s\S]*?value=\{combatEffectsVolume\}[\s\S]*?onValueChange=\{setCombatEffectsVolume\}[\s\S]*?testID="combat-effects-volume"[\s\S]*?testButtonTestID="combat-effects-volume-test"/);
  assert.match(campaignOptionsModal, /<PreferenceSwitchRow[\s\S]*?label=\{followsGmRadio \? 'Synced with GM Radio' : 'Enable Radio'\}[\s\S]*?value=\{musicEnabled\}[\s\S]*?onValueChange=\{setMusicEnabled\}[\s\S]*?disabled=\{followsGmRadio\}/);
  assert.match(campaignOptionsModal, /description=\{followsGmRadio[\s\S]*?Pauses in the background and resumes on return/);
  assert.match(campaignOptionsModal, /testID="radio-local-mute"/);
  assert.match(vaultRadioContext, /player\.addListener\('playbackStatusUpdate', status => \{\s*setIsRadioPlaying\(status\.playing\)/);
  assert.match(campaignOptionsModal, /testID="radio-station-change"[\s\S]*?onPress=\{\(\) => setShowRadioStations\(true\)\}/);
  assert.match(campaignOptionsModal, /<RadioStationsModal[\s\S]*?visible=\{showRadioStations\}/);
  assert.doesNotMatch(campaignOptionsModal, /label="Enable Vault Radio"|vault-radio-toggle/);
});
