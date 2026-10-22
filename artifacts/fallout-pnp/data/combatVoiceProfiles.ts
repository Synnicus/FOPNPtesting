import type { Character, CustomCombatVoiceProfile } from '../context/types.ts';

export const MAX_CUSTOM_COMBAT_VOICE_PROFILES = 24;
export const MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES = 6 * 1024 * 1024;
export const MAX_CUSTOM_COMBAT_VOICE_AUDIO_TOTAL_BYTES = 20 * 1024 * 1024;

function decodedBase64Bytes(uri: string): number | null {
  const comma = uri.indexOf(',');
  if (comma < 0 || comma > 64 || uri.length - comma - 1 > Math.ceil(MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES * 4 / 3) + 4) return null;
  if (!/^data:audio\/(?:mpeg|mp3|wav|x-wav|ogg|aac|mp4|webm);base64$/i.test(uri.slice(0, comma))) return null;
  const body = uri.slice(comma + 1);
  if (body.length % 4 !== 0 || !/^[a-z0-9+/]*={0,2}$/i.test(body)) return null;
  const paddingIndex = body.indexOf('=');
  if (paddingIndex >= 0 && paddingIndex < body.length - (body.endsWith('==') ? 2 : 1)) return null;
  return Math.floor(body.length * 3 / 4) - (body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0);
}

export function isCustomCombatVoiceProfile(value: unknown): value is CustomCombatVoiceProfile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const profile = value as Record<string, unknown>;
  if (typeof profile.id !== 'string' || !profile.id.trim() || profile.id.length > 128
    || typeof profile.label !== 'string' || !profile.label.trim() || profile.label.length > 80
    || typeof profile.description !== 'string' || profile.description.length > 300
    || typeof profile.hitAudioDataUri !== 'string'
    || typeof profile.downAudioDataUri !== 'string') return false;
  const hitBytes = decodedBase64Bytes(profile.hitAudioDataUri);
  const downBytes = decodedBase64Bytes(profile.downAudioDataUri);
  return hitBytes !== null && downBytes !== null
    && hitBytes <= MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES
    && downBytes <= MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES;
}

export function isCustomCombatVoiceProfileCollection(value: unknown): value is CustomCombatVoiceProfile[] {
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_COMBAT_VOICE_PROFILES
    || !value.every(isCustomCombatVoiceProfile)) return false;
  const ids = new Set<string>();
  let totalBytes = 0;
  for (const profile of value) {
    if (ids.has(profile.id)) return false;
    ids.add(profile.id);
    totalBytes += (decodedBase64Bytes(profile.hitAudioDataUri) ?? 0)
      + (decodedBase64Bytes(profile.downAudioDataUri) ?? 0);
  }
  return totalBytes <= MAX_CUSTOM_COMBAT_VOICE_AUDIO_TOTAL_BYTES;
}

export interface CharacterHpSoundEvent {
  character: Character;
  kind: 'hit' | 'down';
}

/** Compares saved HP snapshots so the voice cue always belongs to the damaged defender. */
export function getCharacterHpSoundEvents(
  previousHp: ReadonlyMap<string, number>,
  characters: readonly Character[],
): CharacterHpSoundEvent[] {
  const events: CharacterHpSoundEvent[] = [];
  for (const character of characters) {
    if (character.vehicle) continue;
    const before = previousHp.get(character.id);
    if (before === undefined || character.currentHp >= before) continue;
    if (before > 0 && character.currentHp <= 0) events.push({ character, kind: 'down' });
    else if (character.currentHp > 0) events.push({ character, kind: 'hit' });
  }
  return events;
}
