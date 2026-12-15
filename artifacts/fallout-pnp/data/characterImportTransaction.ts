import type { AmmoType } from './ammo.ts';
import type {
  Armor,
  CampaignRaceTag,
  Character,
  CustomCombatWeaponSoundProfile,
  Weapon,
} from '../context/types.ts';
import type { PortableCharacterBundle } from './portableExports.ts';

export interface CharacterImportSnapshot {
  characters: Character[];
  customWeapons: Weapon[];
  customArmor: Armor[];
  customAmmo: AmmoType[];
  campaignRaceTags: CampaignRaceTag[];
  customCombatWeaponSoundProfiles?: CustomCombatWeaponSoundProfile[];
}

export type CharacterSoundProfileChoices = Readonly<Record<string, 'replace' | 'keep'>>;

export function mergeCharacterSoundProfiles(
  current: readonly CustomCombatWeaponSoundProfile[],
  incoming: readonly CustomCombatWeaponSoundProfile[] = [],
  choices: CharacterSoundProfileChoices = {},
): CustomCombatWeaponSoundProfile[] {
  const merged = [...current];
  for (const profile of incoming) {
    const existingIndex = merged.findIndex(existing => existing.id === profile.id);
    if (existingIndex < 0) {
      merged.push(profile);
    } else if (choices[profile.id] !== 'keep') {
      merged[existingIndex] = profile;
    }
  }
  return merged;
}

/**
 * Build a complete individual-character import before returning anything for
 * the caller to commit. A failure while preparing the character therefore
 * cannot leave linked equipment or campaign tags partially applied.
 */
export function applyPortableCharacterBundle<T extends CharacterImportSnapshot>(
  current: T,
  bundle: PortableCharacterBundle,
  choice: 'replace' | 'keep' | 'cancel',
  importCharacter: boolean,
  prepareCharacter: (candidate: T, character: Character, replaceExisting: boolean) => T,
  soundProfileChoices: CharacterSoundProfileChoices = {},
): T {
  if (choice === 'cancel') return current;

  const mergeEquipment = <Item extends { id: string }>(
    existingItems: Item[],
    importedItems: Item[],
  ): Item[] => {
    const merged = [...existingItems];
    for (const item of importedItems) {
      const existingIndex = merged.findIndex(existing => existing.id === item.id);
      if (existingIndex >= 0) {
        if (choice === 'replace') merged[existingIndex] = item;
      } else {
        merged.push(item);
      }
    }
    return merged;
  };

  const existingAmmoIds = new Set(current.customAmmo.map(ammo => ammo.id));
  const customAmmo = [...current.customAmmo];
  for (const ammo of bundle.customAmmo ?? []) {
    if (existingAmmoIds.has(ammo.id)) continue;
    customAmmo.push(ammo);
    existingAmmoIds.add(ammo.id);
  }

  let campaignRaceTags = current.campaignRaceTags;
  if (importCharacter && bundle.campaignRaceTags?.length) {
    const mergedTags = new Map(campaignRaceTags.map(tag => [tag.id, tag]));
    for (const tag of bundle.campaignRaceTags) {
      if (choice === 'replace' || !mergedTags.has(tag.id)) mergedTags.set(tag.id, tag);
    }
    campaignRaceTags = [...mergedTags.values()];
  }

  const candidate = {
    ...current,
    customWeapons: mergeEquipment(current.customWeapons, bundle.customWeapons),
    customArmor: mergeEquipment(current.customArmor, bundle.customArmor),
    customAmmo,
    campaignRaceTags,
    customCombatWeaponSoundProfiles: mergeCharacterSoundProfiles(
      current.customCombatWeaponSoundProfiles ?? [],
      bundle.customCombatWeaponSoundProfiles,
      soundProfileChoices,
    ),
  };
  return importCharacter
    ? prepareCharacter(candidate, bundle.character, choice === 'replace')
    : candidate;
}
