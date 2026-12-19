import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import type { Character, CustomCombatVoiceProfile } from '../context/types.ts';
import {
  getCharacterHpSoundEvents,
  isCustomCombatVoiceProfileCollection,
} from './combatVoiceProfiles.ts';
import { getBestiaryCombatSoundProfileId } from './combatSoundProfiles.ts';
import { pauseCombatVoiceCuePlayers } from './combatSoundPlayback.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

const character = (id: string, hp: number, extra: Partial<Character> = {}) => ({
  id,
  name: id,
  type: 'npc',
  race: 'human',
  currentHp: hp,
  ...extra,
}) as Character;

test('damage voice events belong to the damaged defender and down takes precedence at zero HP', () => {
  const defender = character('defender', 0);
  const vehicle = character('vehicle', 4, { vehicle: {} as Character['vehicle'] });
  const events = getCharacterHpSoundEvents(
    new Map([['attacker', 12], ['defender', 1], ['vehicle', 8]]),
    [character('attacker', 12), defender, vehicle],
  );
  assert.deepEqual(events.map(event => ({ id: event.character.id, kind: event.kind })), [
    { id: 'defender', kind: 'down' },
  ]);
});

test('living damage plays hit, while healed, unchanged, and already-down characters are silent', () => {
  const events = getCharacterHpSoundEvents(
    new Map([['hit', 9], ['healed', 4], ['same', 3], ['already-down', 0]]),
    [
      character('hit', 8),
      character('healed', 6),
      character('same', 3),
      character('already-down', -1),
    ],
  );
  assert.deepEqual(events.map(event => ({ id: event.character.id, kind: event.kind })), [
    { id: 'hit', kind: 'hit' },
  ]);
});

test('character injury cues use the latest selected campaign Combat Sounds preference', () => {
  assert.match(combatScreen, /combatSoundsEnabledRef\.current = app\.combatSoundsEnabled;/);
  assert.match(combatScreen, /combatVoiceVolumeRef\.current = app\.combatVoiceVolume;/);
  const soundEffect = combatScreen.slice(
    combatScreen.indexOf('const previousCharacterHpRef'),
    combatScreen.indexOf('const lastAreaImpactRequestId'),
  );
  assert.match(soundEffect, /getCharacterHpSoundEvents\(previousHp, characters\)/);
  assert.match(soundEffect, /if \(source !== undefined\) playCombatSfx\(source, 0\.54, undefined, true\)/);
  const sharedSoundPlayer = combatScreen.slice(
    combatScreen.indexOf('const playCombatSfx = useCallback'),
    combatScreen.indexOf('const playCombatImpact'),
  );
  assert.match(sharedSoundPlayer, /if \(!combatSoundsEnabledRef\.current\) return/);
  assert.match(sharedSoundPlayer, /if \(isVoiceCue\) combatVoiceCuePlayersRef\.current\.add\(player\)/);
});

test('lifecycle interruptions pause voice cues and resume with clean attack players', () => {
  const paused: string[] = [];
  pauseCombatVoiceCuePlayers([
    { pause: () => paused.push('voice one') },
    { pause: () => paused.push('voice two') },
  ]);
  assert.deepEqual(paused, ['voice one', 'voice two']);

  assert.match(combatScreen, /state !== 'active'[\s\S]*?combatImpactPlayback\.interrupt\(\);[\s\S]*?interruptCombatSoundCues\(\)/);
  assert.match(combatScreen, /if \(wasInterrupted\) \{[\s\S]*?combatImpactPlayback\.interrupt\(\);[\s\S]*?interruptCombatSoundCues(?:\(true\))?/);
  assert.match(combatScreen, /pauseCombatVoiceCuePlayers\(combatVoiceCuePlayersRef\.current\)/);
  assert.match(combatScreen, /interruptCombatSoundCues\(true\)/);
  assert.match(combatScreen, /if \(clearVoiceCuePlayers\) combatVoiceCuePlayersRef\.current\.clear\(\)/);
});

test('voice profile validation accepts campaign audio and enforces unique IDs and size limits', () => {
  const profile: CustomCombatVoiceProfile = {
    id: 'voice_test',
    label: 'Test voice',
    description: 'Custom creature',
    hitAudioDataUri: 'data:audio/mpeg;base64,AQID',
    downAudioDataUri: 'data:audio/wav;base64,BAUG',
  };
  assert.equal(isCustomCombatVoiceProfileCollection([profile]), true);
  assert.equal(isCustomCombatVoiceProfileCollection([profile, profile]), false);
  assert.equal(isCustomCombatVoiceProfileCollection([{ ...profile, hitAudioDataUri: 'https://example.invalid/voice.mp3' }]), false);
  assert.equal(isCustomCombatVoiceProfileCollection([{
    ...profile,
    hitAudioDataUri: `data:audio/mpeg;base64,${'A'.repeat(9 * 1024 * 1024)}`,
  }]), false);
});

test('a Bestiary voice override takes precedence over its prior automatic profile', () => {
  const customProfile: CustomCombatVoiceProfile = {
    id: 'voice_custom_raider',
    label: 'Raider grunt',
    description: '',
    hitAudioDataUri: 'data:audio/mpeg;base64,AQID',
    downAudioDataUri: 'data:audio/mpeg;base64,BAUG',
  };
  assert.equal(getBestiaryCombatSoundProfileId({
    name: 'Raider',
    category: 'human',
    combatSoundProfileId: customProfile.id,
  }, [customProfile]), customProfile.id);
});
