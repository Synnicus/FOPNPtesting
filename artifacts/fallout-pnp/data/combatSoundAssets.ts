import type {
  BuiltInCombatVoiceProfileId,
  BuiltInCombatWeaponSoundProfileId,
  CombatVoiceProfileId,
  CombatWeaponSoundProfileId,
  CustomCombatVoiceProfile,
  CustomCombatWeaponSoundProfile,
} from '../context/types.ts';
import type { CombatAttackSoundFamily } from './combatAttackSounds.ts';
import { getCustomCombatWeaponSoundAudio } from './combatWeaponSoundProfiles.ts';

export type CombatAudioSource = number | string;

export const COMBAT_VOICE_SOUND_ASSETS: Record<BuiltInCombatVoiceProfileId, { hit: number; down: number }> = {
  humanMale: { hit: require('../assets/combat-generated/voice-human-male-hit.mp3'), down: require('../assets/combat-generated/voice-human-male-down.mp3') },
  humanFemale: { hit: require('../assets/combat-generated/voice-human-female-hit.mp3'), down: require('../assets/combat-generated/voice-human-female-down.mp3') },
  ghoulMale: { hit: require('../assets/combat-generated/voice-ghoul-male-hit.mp3'), down: require('../assets/combat-generated/voice-ghoul-male-down.mp3') },
  ghoulFemale: { hit: require('../assets/combat-generated/voice-ghoul-female-hit.mp3'), down: require('../assets/combat-generated/voice-ghoul-female-down.mp3') },
  superMutant: { hit: require('../assets/combat-generated/voice-super-mutant-hit.mp3'), down: require('../assets/combat-generated/voice-super-mutant-down.mp3') },
  feralGhoul: { hit: require('../assets/combat-generated/voice-feral-ghoul-hit.mp3'), down: require('../assets/combat-generated/voice-feral-ghoul-down.mp3') },
  deathclaw: { hit: require('../assets/combat-generated/voice-deathclaw-hit.mp3'), down: require('../assets/combat-generated/voice-deathclaw-down.mp3') },
  genericBeast: { hit: require('../assets/combat-generated/voice-generic-beast-hit.mp3'), down: require('../assets/combat-generated/voice-generic-beast-down.mp3') },
  genericBeastSmall: { hit: require('../assets/combat-generated/voice-generic-beast-small-hit.mp3'), down: require('../assets/combat-generated/voice-generic-beast-small-down.mp3') },
  insectoidSerpentine: { hit: require('../assets/combat-generated/voice-insectoid-serpentine-hit.mp3'), down: require('../assets/combat-generated/voice-insectoid-serpentine-down.mp3') },
  brahmin: { hit: require('../assets/combat-generated/voice-brahmin-hit.mp3'), down: require('../assets/combat-generated/voice-brahmin-down.mp3') },
  dog: { hit: require('../assets/combat-generated/voice-dog-hit.mp3'), down: require('../assets/combat-generated/voice-dog-down.mp3') },
  smallRobot: { hit: require('../assets/combat-generated/voice-small-robot-hit.mp3'), down: require('../assets/combat-generated/voice-small-robot-down.mp3') },
  largeRobot: { hit: require('../assets/combat-generated/voice-large-robot-hit.mp3'), down: require('../assets/combat-generated/voice-large-robot-down.mp3') },
};

export function getCombatVoiceSoundAssets(
  profileId: CombatVoiceProfileId,
  customProfiles: readonly CustomCombatVoiceProfile[] = [],
): { hit: CombatAudioSource; down: CombatAudioSource } | undefined {
  const builtIn = COMBAT_VOICE_SOUND_ASSETS[profileId as BuiltInCombatVoiceProfileId];
  if (builtIn) return builtIn;
  const custom = customProfiles.find(profile => profile.id === profileId);
  return custom
    ? { hit: custom.hitAudioDataUri, down: custom.downAudioDataUri }
    : undefined;
}

export const COMBAT_WEAPON_SOUND_ASSETS: Record<BuiltInCombatWeaponSoundProfileId, number> = {
  akRifle: require('../assets/combat-generated/weapon-ak-rifle.mp3'),
  assaultRifle: require('../assets/combat-generated/weapon-assault-rifle.mp3'),
  battleRifle: require('../assets/combat-generated/weapon-battle-rifle.mp3'),
  huntingRifle: require('../assets/combat-generated/weapon-hunting-rifle.mp3'),
  sniperRifle: require('../assets/combat-generated/weapon-sniper-rifle.mp3'),
  lightPistol: require('../assets/combat-generated/weapon-light-pistol.mp3'),
  heavyPistol: require('../assets/combat-generated/weapon-heavy-pistol.mp3'),
  revolver: require('../assets/combat-generated/weapon-revolver.mp3'),
  smg: require('../assets/combat-generated/weapon-smg.mp3'),
  pumpShotgun: require('../assets/combat-generated/weapon-pump-shotgun.mp3'),
  automaticShotgun: require('../assets/combat-generated/weapon-automatic-shotgun.mp3'),
  heavyMachineGun: require('../assets/combat-generated/weapon-heavy-machine-gun.mp3'),
  minigun: require('../assets/combat-generated/weapon-minigun.mp3'),
  grenadeLauncher: require('../assets/combat-generated/weapon-grenade-launcher-with-impact.mp3'),
  mortar: require('../assets/combat-generated/weapon-mortar-with-impact.mp3'),
  rocketLauncher: require('../assets/combat-generated/weapon-rocket-launcher-with-impact.mp3'),
  flamethrower: require('../assets/combat-generated/weapon-flamethrower.mp3'),
  laserPistol: require('../assets/combat-generated/weapon-laser-pistol.mp3'),
  laserRifle: require('../assets/combat-generated/weapon-laser-rifle.mp3'),
  plasmaPistol: require('../assets/combat-generated/weapon-plasma-pistol.mp3'),
  plasmaRifle: require('../assets/combat-generated/weapon-plasma-rifle.mp3'),
  pulseEnergy: require('../assets/combat-generated/weapon-pulse-energy.mp3'),
  gaussEnergy: require('../assets/combat-generated/weapon-gauss-weapon.mp3'),
  specialEnergy: require('../assets/combat-generated/weapon-special-energy.mp3'),
  heavyEnergy: require('../assets/combat-generated/weapon-heavy-energy.mp3'),
  primitiveProjectile: require('../assets/combat-generated/weapon-primitive-projectile.mp3'),
  airGun: require('../assets/combat-generated/weapon-air-gun-v2.mp3'),
  waterJet: require('../assets/combat-generated/weapon-water-jet-v2-balanced.mp3'),
  blade: require('../assets/combat-generated/weapon-blade.mp3'),
  blunt: require('../assets/combat-generated/weapon-blunt-v2.mp3'),
  unarmed: require('../assets/combat-generated/weapon-unarmed.mp3'),
  natural: require('../assets/combat-generated/weapon-natural.mp3'),
  laser: require('../assets/combat-generated/weapon-laser.mp3'),
  blast: require('../assets/combat-generated/weapon-blast.mp3'),
  throw: require('../assets/combat-generated/weapon-throw.mp3'),
};

export function getCombatWeaponSoundAsset(
  profileId: CombatWeaponSoundProfileId,
  customProfiles: readonly CustomCombatWeaponSoundProfile[] = [],
): CombatAudioSource | undefined {
  const builtIn = Object.prototype.hasOwnProperty.call(COMBAT_WEAPON_SOUND_ASSETS, profileId)
    ? COMBAT_WEAPON_SOUND_ASSETS[profileId as BuiltInCombatWeaponSoundProfileId]
    : undefined;
  return builtIn ?? getCustomCombatWeaponSoundAudio(profileId, customProfiles);
}

export const COMBAT_LEGACY_ATTACK_SOUND_ASSETS: Record<CombatAttackSoundFamily, number> = {
  firearm: require('../assets/combat-firearm-shot.wav'),
  blade: require('../assets/combat-generated/weapon-blade.mp3'),
  blunt: require('../assets/combat-generated/weapon-unarmed.mp3'),
  laser: require('../assets/combat-generated/weapon-laser.mp3'),
  blast: require('../assets/combat-generated/weapon-blast.mp3'),
  throw: require('../assets/combat-generated/weapon-throw.mp3'),
};
