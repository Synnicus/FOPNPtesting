import type { CustomCombatWeaponSoundProfile } from '../context/types.ts';
import { COMBAT_WEAPON_SOUND_PROFILES } from './combatSoundProfiles.ts';

export const MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES = 24;
export const MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES = 6 * 1024 * 1024;
export const MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_TOTAL_BYTES = 20 * 1024 * 1024;

export function decodedCombatWeaponSoundBytes(uri: string): number | null {
  const comma = uri.indexOf(',');
  if (comma < 0 || comma > 64
    || uri.length - comma - 1 > Math.ceil(MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES * 4 / 3) + 4
    || !/^data:audio\/(?:mpeg|mp3|wav|x-wav|ogg|aac|mp4|webm);base64$/i.test(uri.slice(0, comma))) return null;
  const body = uri.slice(comma + 1);
  if (body.length % 4 !== 0 || !/^[a-z0-9+/]*={0,2}$/i.test(body)) return null;
  const paddingIndex = body.indexOf('=');
  if (paddingIndex >= 0 && paddingIndex < body.length - (body.endsWith('==') ? 2 : 1)) return null;
  return Math.floor(body.length * 3 / 4) - (body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0);
}

export function isCustomCombatWeaponSoundProfile(value: unknown): value is CustomCombatWeaponSoundProfile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const profile = value as Record<string, unknown>;
  if (typeof profile.id !== 'string' || !profile.id.trim() || profile.id.length > 128
    || COMBAT_WEAPON_SOUND_PROFILES.some(builtIn => builtIn.id === profile.id)
    || typeof profile.label !== 'string' || !profile.label.trim() || profile.label.length > 80
    || (profile.durationMs !== undefined
      && (!Number.isSafeInteger(profile.durationMs) || (profile.durationMs as number) <= 0
        || (profile.durationMs as number) > 24 * 60 * 60 * 1000))
    || typeof profile.audioDataUri !== 'string') return false;
  const bytes = decodedCombatWeaponSoundBytes(profile.audioDataUri);
  return bytes !== null && bytes > 0 && bytes <= MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES;
}

export function isCustomCombatWeaponSoundProfileCollection(
  value: unknown,
): value is CustomCombatWeaponSoundProfile[] {
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES
    || !value.every(isCustomCombatWeaponSoundProfile)) return false;
  const ids = new Set<string>();
  let totalBytes = 0;
  for (const profile of value) {
    if (ids.has(profile.id)) return false;
    ids.add(profile.id);
    totalBytes += decodedCombatWeaponSoundBytes(profile.audioDataUri) ?? 0;
  }
  return totalBytes <= MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_TOTAL_BYTES;
}

export function updateCustomCombatWeaponSoundProfile(
  profiles: readonly CustomCombatWeaponSoundProfile[],
  profileId: string,
  changes: Pick<CustomCombatWeaponSoundProfile, 'label' | 'audioDataUri' | 'durationMs'>,
): CustomCombatWeaponSoundProfile[] | null {
  if (!profiles.some(profile => profile.id === profileId)) return null;
  const updated = profiles.map(profile => profile.id === profileId
    ? { ...profile, ...changes, id: profile.id }
    : profile);
  return isCustomCombatWeaponSoundProfileCollection(updated) ? updated : null;
}

export function mergeImportedCombatWeaponSoundProfile(
  profiles: CustomCombatWeaponSoundProfile[],
  incoming: CustomCombatWeaponSoundProfile | undefined,
  choice: 'replace' | 'keep',
): CustomCombatWeaponSoundProfile[] {
  if (!incoming) return profiles;
  const existing = profiles.findIndex(profile => profile.id === incoming.id);
  if (existing < 0) return [...profiles, incoming];
  if (choice === 'keep') return profiles;
  return profiles.map(profile => profile.id === incoming.id ? incoming : profile);
}

export function getCustomCombatWeaponSoundAudio(
  profileId: string,
  profiles: readonly CustomCombatWeaponSoundProfile[],
): string | undefined {
  return profiles.find(profile => profile.id === profileId)?.audioDataUri;
}
