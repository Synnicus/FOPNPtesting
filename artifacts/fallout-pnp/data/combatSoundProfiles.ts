import type {
  BestiaryCategory,
  BestiaryTemplate,
  BuiltInCombatVoiceProfileId,
  BuiltInCombatWeaponSoundProfileId,
  Character,
  CombatVoiceProfileId,
  CustomCombatVoiceProfile,
  CombatWeaponSoundProfileId,
  CustomCombatWeaponSoundProfile,
  RaceType,
  Weapon,
  WeaponCategory,
} from '../context/types.ts';

export interface CombatVoiceSoundProfile {
  id: CombatVoiceProfileId;
  label: string;
  description: string;
}

export interface CombatWeaponSoundProfile {
  id: CombatWeaponSoundProfileId;
  label: string;
  description: string;
  intervalMs: number;
  tailMs?: number;
}

type BuiltInCombatWeaponSoundProfile = Omit<CombatWeaponSoundProfile, 'id'> & {
  id: BuiltInCombatWeaponSoundProfileId;
};

export const COMBAT_WEAPON_SOUND_BASE_VOLUME = 0.48;

// Measured encoded clip lengths, including their audible tails. Multishot playback
// allows at most three concurrent tails so each new shot remains distinguishable.
export const COMBAT_WEAPON_SOUND_TAIL_MS: Record<BuiltInCombatWeaponSoundProfileId, number> = {
  akRifle: 810,
  assaultRifle: 810,
  battleRifle: 1045,
  huntingRifle: 1045,
  sniperRifle: 1307,
  lightPistol: 889,
  heavyPistol: 967,
  revolver: 810,
  smg: 810,
  pumpShotgun: 1072,
  automaticShotgun: 1072,
  heavyMachineGun: 1124,
  minigun: 836,
  grenadeLauncher: 6061,
  mortar: 6244,
  rocketLauncher: 6400,
  flamethrower: 1228,
  laserPistol: 889,
  laserRifle: 889,
  plasmaPistol: 810,
  plasmaRifle: 889,
  pulseEnergy: 810,
  gaussEnergy: 2874,
  specialEnergy: 889,
  heavyEnergy: 4206,
  primitiveProjectile: 1672,
  airGun: 1411,
  waterJet: 1228,
  blade: 1280,
  blunt: 1228,
  unarmed: 889,
  natural: 758,
  laser: 1516,
  blast: 3788,
  throw: 1307,
};

export const COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS = 3;

export const COMBAT_VOICE_PROFILES: readonly CombatVoiceSoundProfile[] = [
  { id: 'humanMale', label: 'Human — male', description: 'Human male hit groan and down yell.' },
  { id: 'humanFemale', label: 'Human — female', description: 'Human female hit groan and down yell.' },
  { id: 'ghoulMale', label: 'Ghoul — male', description: 'Raspy male voice with decayed vocal texture.' },
  { id: 'ghoulFemale', label: 'Ghoul — female', description: 'Raspy female voice with decayed vocal texture.' },
  { id: 'superMutant', label: 'Super mutant', description: 'Deep, strained, guttural grunt and down cry.' },
  { id: 'feralGhoul', label: 'Feral ghoul', description: 'Short, harsh, breath-driven creature vocalizations.' },
  { id: 'deathclaw', label: 'Deathclaw', description: 'Low, heavy reptilian growls and pain sounds.' },
  { id: 'genericBeast', label: 'Generic Beast', description: 'Lower-pitched general animal hit and down vocalizations.' },
  { id: 'genericBeastSmall', label: 'Generic Beast - Small', description: 'Original-pitch general animal hit and down vocalizations.' },
  { id: 'insectoidSerpentine', label: 'Insectoid / Serpentine', description: 'Aggressive hiss on a hit; a rasping hiss that ends in a heavy thud when down.' },
  { id: 'brahmin', label: 'Brahmin', description: 'Distressed cow moo on a hit; a fading moo followed by a body thud when down.' },
  { id: 'dog', label: 'Dog', description: 'Canine hit yelp and defeated whimper.' },
  { id: 'smallRobot', label: 'Small robot', description: 'Sharp metal impact and angry high-pitched buzz; metallic crash with modem-like shutdown.' },
  { id: 'largeRobot', label: 'Large robot', description: 'Solid metal impact followed by a deep robotic alert and low electronic shutdown.' },
];

export const COMBAT_WEAPON_SOUND_PROFILES: readonly BuiltInCombatWeaponSoundProfile[] = [
  { id: 'akRifle', label: 'AK-pattern rifle', description: 'AK-47, AK-74, and AK-112', intervalMs: 285 },
  { id: 'assaultRifle', label: 'Assault rifle', description: 'Non-AK military assault rifles', intervalMs: 270 },
  { id: 'battleRifle', label: 'Battle rifle', description: 'Full-power service rifles', intervalMs: 320 },
  { id: 'huntingRifle', label: 'Hunting rifle', description: 'Hunting and general-purpose rifles', intervalMs: 440 },
  { id: 'sniperRifle', label: 'Sniper rifle', description: 'Precision rifles with a heavier report', intervalMs: 500 },
  { id: 'lightPistol', label: 'Light pistol', description: 'Compact and service pistols', intervalMs: 280 },
  { id: 'heavyPistol', label: 'Heavy pistol', description: 'Large-caliber semi-automatic pistols', intervalMs: 320 },
  { id: 'revolver', label: 'Revolver', description: 'Six-shot and magnum revolvers', intervalMs: 350 },
  { id: 'smg', label: 'Submachine gun', description: 'Compact automatic firearms', intervalMs: 190 },
  { id: 'pumpShotgun', label: 'Pump / break-action shotgun', description: 'Pump, double-barrel, and standard shotguns', intervalMs: 520 },
  { id: 'automaticShotgun', label: 'Automatic shotgun', description: 'Combat and automatic shotguns', intervalMs: 340 },
  { id: 'heavyMachineGun', label: 'Heavy machine gun', description: 'Belt-fed and squad-support machine guns', intervalMs: 190 },
  { id: 'minigun', label: 'Minigun', description: 'Rotary multi-barrel guns', intervalMs: 115 },
  { id: 'grenadeLauncher', label: 'Grenade launcher', description: 'Grenade rifles and launchers', intervalMs: 600 },
  { id: 'mortar', label: 'Mortar', description: 'Portable mortar launchers', intervalMs: 750 },
  { id: 'rocketLauncher', label: 'Rocket launcher', description: 'Rocket and missile launchers', intervalMs: 700 },
  { id: 'flamethrower', label: 'Flamethrower', description: 'Fuel-jet weapons', intervalMs: 540 },
  { id: 'laserPistol', label: 'Laser pistol', description: 'Compact laser sidearms', intervalMs: 310 },
  { id: 'laserRifle', label: 'Laser rifle', description: 'Laser rifles and carbines', intervalMs: 330 },
  { id: 'plasmaPistol', label: 'Plasma pistol', description: 'Compact plasma sidearms', intervalMs: 340 },
  { id: 'plasmaRifle', label: 'Plasma rifle', description: 'Plasma rifles and heavy bolts', intervalMs: 380 },
  { id: 'pulseEnergy', label: 'Pulse energy weapon', description: 'Pulse pistols and rifles', intervalMs: 340 },
  { id: 'gaussEnergy', label: 'Gauss weapon', description: 'Gauss pistols, rifles, and miniguns', intervalMs: 400 },
  { id: 'specialEnergy', label: 'Special energy weapon', description: 'Alien blasters and unusual energy weapons', intervalMs: 330 },
  { id: 'heavyEnergy', label: 'Heavy energy weapon', description: 'Gatling lasers, beamers, and cannons', intervalMs: 250 },
  { id: 'primitiveProjectile', label: 'Bow / primitive projectile', description: 'Bows, crossbows, slings, blowguns, and spear guns', intervalMs: 440 },
  { id: 'airGun', label: 'Air gun', description: 'BB and air rifles', intervalMs: 380 },
  { id: 'waterJet', label: 'Water blaster', description: 'Water-jet toy weapons', intervalMs: 420 },
  { id: 'blade', label: 'Blade / slicing', description: 'Cinematic steel slice and short contact ring', intervalMs: 410 },
  { id: 'blunt', label: 'Blunt weapon', description: 'Weighty cinematic blunt impact', intervalMs: 350 },
  { id: 'unarmed', label: 'Unarmed strike', description: 'Punch or kick with a close, heavy body impact', intervalMs: 350 },
  { id: 'natural', label: 'Natural attack', description: 'Claw or bite impact with a textured organic thump', intervalMs: 380 },
  { id: 'laser', label: 'Generic energy beam', description: 'Built-in energy sound', intervalMs: 330 },
  { id: 'blast', label: 'Explosive impact', description: 'Built-in explosive sound', intervalMs: 700 },
  { id: 'throw', label: 'Thrown projectile', description: 'Built-in thrown-weapon sound', intervalMs: 460 },
];

export function getCombatWeaponSoundProfile(
  id?: CombatWeaponSoundProfileId | null,
  customProfiles: readonly CustomCombatWeaponSoundProfile[] = [],
): CombatWeaponSoundProfile | undefined {
  if (!id) return undefined;
  const builtIn = COMBAT_WEAPON_SOUND_PROFILES.find(profile => profile.id === id);
  if (builtIn) return builtIn;
  const custom = customProfiles.find(profile => profile.id === id);
  return custom ? {
      id: custom.id,
      label: custom.label,
      description: 'Campaign sound',
      intervalMs: 350,
      tailMs: custom.durationMs ?? 1000,
  } : undefined;
}

export function getCombatWeaponSoundPlaybackIntervalMs(
  profile: CombatWeaponSoundProfile,
  shotCount: number,
): number {
  if (shotCount <= 1) return profile.intervalMs;
  const tailAwareInterval = Math.ceil(
    (COMBAT_WEAPON_SOUND_TAIL_MS[profile.id as BuiltInCombatWeaponSoundProfileId] ?? profile.tailMs ?? 1000)
      / COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS,
  );
  return Math.max(profile.intervalMs, tailAwareInterval);
}

export function getDefaultCombatWeaponSoundProfileId(category: WeaponCategory): CombatWeaponSoundProfileId {
  switch (category) {
    case 'bigGuns': return 'heavyMachineGun';
    case 'energyWeapons': return 'laserPistol';
    case 'meleeWeapons': return 'blade';
    case 'unarmed': return 'unarmed';
    case 'natural': return 'natural';
    case 'throwing': return 'primitiveProjectile';
    case 'minesTraps': return 'blast';
    default: return 'lightPistol';
  }
}

export function getCombatWeaponSoundProfileId(
  weapon: Pick<Weapon, 'id' | 'name' | 'category' | 'damageType' | 'tags' | 'combatSoundProfileId' | 'areaAttackProfileId' | 'hasBlastRadius'> | null | undefined,
  customProfiles: readonly CustomCombatWeaponSoundProfile[] = [],
): CombatWeaponSoundProfileId | null {
  if (!weapon) return null;
  if (weapon.combatSoundProfileId
    && (COMBAT_WEAPON_SOUND_PROFILES.some(profile => profile.id === weapon.combatSoundProfileId)
      || customProfiles.some(profile => profile.id === weapon.combatSoundProfileId))) return weapon.combatSoundProfileId;
  const name = `${weapon.id} ${weapon.name}`.toLocaleLowerCase();
  const tags = new Set((weapon.tags ?? []).map(tag => tag.toLocaleLowerCase().replace(/_/g, '-')));
  const hasTag = (...values: string[]) => values.some(value => tags.has(value));

  if (weapon.category === 'minesTraps' || weapon.hasBlastRadius) return 'blast';
  if (weapon.category === 'throwing') return /\b(?:knife|blade|sword|axe|shiv|spear)\b/i.test(name) ? 'blade' : 'throw';
  if (weapon.category === 'unarmed') return 'unarmed';
  if (weapon.category === 'natural') return 'natural';
  if (weapon.category === 'meleeWeapons') {
    return /\b(?:blade|knife|sword|shiv|machete|cleaver|axe|spear|scalpel|ripper|chainsaw|shredder|lacerator|claw|mandible|thorn)\b/i.test(name)
      ? 'blade' : 'blunt';
  }

  if (weapon.category === 'energyWeapons' || weapon.damageType === 'laser' || weapon.damageType === 'plasma') {
    if (/gauss/.test(name)) return 'gaussEnergy';
    if (/pulse/.test(name)) return 'pulseEnergy';
    if (/plasma/.test(name)) return /pistol/.test(name) ? 'plasmaPistol' : 'plasmaRifle';
    if (/laser/.test(name)) return /pistol/.test(name) ? 'laserPistol' : 'laserRifle';
    if (/gatling|beamer|cannon|ion/.test(name)) return 'heavyEnergy';
    return 'specialEnergy';
  }

  if (weapon.category === 'bigGuns') {
    if (hasTag('flamethrower') || /flamethrower|flamer/.test(name)) return 'flamethrower';
    if (hasTag('mortar') || /mortar/.test(name)) return 'mortar';
    if (hasTag('missile-rocket-launcher') || /rocket launcher|tow-ii|law-80/.test(name)) return 'rocketLauncher';
    if (hasTag('grenade-launcher') || /grenade launcher|grenade rifle/.test(name)) return 'grenadeLauncher';
    if (/gauss/.test(name)) return 'gaussEnergy';
    if (/minigun/.test(name)) return 'minigun';
    return 'heavyMachineGun';
  }

  if (weapon.category === 'smallGuns') {
    if (/ak(?:[-_ ]?(?:47|74|112))/.test(name)) return 'akRifle';
    if (hasTag('flamethrower') || /flamer|flamethrower/.test(name)) return 'flamethrower';
    if (hasTag('grenade-launcher') || /grenade launcher/.test(name)) return 'grenadeLauncher';
    if (hasTag('mortar')) return 'mortar';
    if (hasTag('missile-rocket-launcher')) return 'rocketLauncher';
    if (hasTag('shotgun') || /shotgun|caws|jackhammer|silverhawk/.test(name)) {
      return /combat|automatic|caws|jackhammer/.test(name) ? 'automaticShotgun' : 'pumpShotgun';
    }
    if (hasTag('revolver') || /revolver/.test(name)) return 'revolver';
    if (hasTag('smg') || /submachine|smg|machine pistol|vz61|mp-?5|mp-?9|p90|calico/.test(name)) return 'smg';
    if (hasTag('sniper-rifle') || /sniper/.test(name)) return 'sniperRifle';
    if (hasTag('battle-rifle') || /battle rifle|m14|fn fal/.test(name)) return 'battleRifle';
    if (hasTag('assault-rifle') && /ak(?:[-_ ]?(?:47|74|112))/.test(name)) return 'akRifle';
    if (hasTag('assault-rifle')) return 'assaultRifle';
    if (/browning automatic rifle/.test(name)) return 'heavyMachineGun';
    if (hasTag('bow') || hasTag('crossbow') || hasTag('sling') || hasTag('blowgun') || /spear gun/.test(name)) return 'primitiveProjectile';
    if (/bb gun|air rifle/.test(name)) return 'airGun';
    if (/super soaker|water blaster/.test(name)) return 'waterJet';
    if (/gauss/.test(name)) return 'gaussEnergy';
    if (/needler|alien blaster|spasm gun|solar scorcher/.test(name)) return 'specialEnergy';
    if (hasTag('rifle') || /rifle|carbine/.test(name)) return 'huntingRifle';
    if (hasTag('pistol') && /10mm|14mm|\.223|\.45|desert eagle|44 magnum/.test(name)) return 'heavyPistol';
    return 'lightPistol';
  }

  if (weapon.damageType === 'explosion') return 'blast';
  return getDefaultCombatWeaponSoundProfileId(weapon.category);
}

export function getWeaponsUsingCombatWeaponSoundProfile(
  profileId: CombatWeaponSoundProfileId,
  weapons: readonly Pick<Weapon, 'id' | 'name' | 'category' | 'damageType' | 'tags' | 'combatSoundProfileId' | 'areaAttackProfileId' | 'hasBlastRadius'>[],
  customProfiles: readonly CustomCombatWeaponSoundProfile[] = [],
): Pick<Weapon, 'id' | 'name' | 'category' | 'damageType' | 'tags' | 'combatSoundProfileId' | 'areaAttackProfileId' | 'hasBlastRadius'>[] {
  return weapons.filter(weapon =>
    getCombatWeaponSoundProfileId(weapon, customProfiles) === profileId);
}

function inferVoiceProfile(input: { name?: string; race?: RaceType; category?: BestiaryCategory }): CombatVoiceProfileId {
  const name = input.name?.toLocaleLowerCase() ?? '';
  if (/feral ghoul/.test(name)) return 'feralGhoul';
  if (/deathclaw/.test(name) || input.race === 'deathclaw') return 'deathclaw';
  if (/brahmin/.test(name) || input.race === 'brahmin') return 'brahmin';
  if (/super mutant|nightkin/.test(name) || input.race === 'superMutant') return 'superMutant';
  if (input.race === 'dog' || /\bdog\b/.test(name)) return 'dog';
  if (input.race === 'robot' || input.category === 'robot') {
    return /sentry|tank|heavy|large/.test(name) ? 'largeRobot' : 'smallRobot';
  }
  if (input.race === 'ghoul' || input.category === 'ghoul') return 'ghoulMale';
  if (input.race === 'human' || input.category === 'human' || input.race === 'halfMutant') return 'humanMale';
  return 'genericBeast';
}

const BUILT_IN_BESTIARY_VOICE_DEFAULTS: Readonly<Record<string, BuiltInCombatVoiceProfileId>> = {
  giant_rat: 'genericBeastSmall',
  rad_rat: 'genericBeastSmall',
  lesser_molerat: 'genericBeastSmall',
  lesser_pigrat: 'genericBeastSmall',
  giant_cockroaches: 'insectoidSerpentine',
  giant_ants: 'insectoidSerpentine',
  mantis: 'insectoidSerpentine',
  brahmin: 'brahmin',
  lesser_radscorpion: 'insectoidSerpentine',
  greater_radscorpion: 'insectoidSerpentine',
  spitting_plant: 'insectoidSerpentine',
  gecko: 'insectoidSerpentine',
  fire_gecko: 'insectoidSerpentine',
  golden_gecko: 'insectoidSerpentine',
};

export function getCombatCharacterSoundProfileId(
  character: Pick<Character, 'name' | 'race' | 'combatSoundProfileId' | 'bestiaryTemplateId'>,
  customProfiles: readonly CustomCombatVoiceProfile[] = [],
): CombatVoiceProfileId {
  const selectedId = character.combatSoundProfileId;
  if (selectedId && (COMBAT_VOICE_PROFILES.some(profile => profile.id === selectedId)
    || customProfiles.some(profile => profile.id === selectedId))) return selectedId;
  const bestiaryDefault = character.bestiaryTemplateId
    ? BUILT_IN_BESTIARY_VOICE_DEFAULTS[character.bestiaryTemplateId]
    : undefined;
  if (bestiaryDefault) return bestiaryDefault;
  return inferVoiceProfile(character);
}

export function getBestiaryCombatSoundProfileId(
  template: Pick<BestiaryTemplate, 'name' | 'race' | 'category' | 'combatSoundProfileId'>,
  customProfiles: readonly CustomCombatVoiceProfile[] = [],
): CombatVoiceProfileId {
  const selectedId = template.combatSoundProfileId;
  if (selectedId && (COMBAT_VOICE_PROFILES.some(profile => profile.id === selectedId)
    || customProfiles.some(profile => profile.id === selectedId))) return selectedId;
  return inferVoiceProfile(template);
}

export function getCombatVoiceProfile(
  id: CombatVoiceProfileId,
  customProfiles: readonly CustomCombatVoiceProfile[] = [],
): CombatVoiceSoundProfile {
  return COMBAT_VOICE_PROFILES.find(profile => profile.id === id)
    ?? customProfiles.find(profile => profile.id === id)
    ?? COMBAT_VOICE_PROFILES[0];
}
