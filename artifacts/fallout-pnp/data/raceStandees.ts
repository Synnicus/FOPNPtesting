import type { PortraitFitMode, PortraitOffset, RaceType } from '../context/types';
import { getBuiltInRaceTagId, getRacePortraitCardKind } from './races.ts';

/** Bundled portrait standees used only when a character has no custom artwork. */
export const DEFAULT_RACE_STANDEES: Record<RaceType, number> = {
  human: require('../assets/images/race-standees/human.png'),
  ghoul: require('../assets/images/race-standees/ghoul.png'),
  superMutant: require('../assets/images/race-standees/superMutant.png'),
  halfMutant: require('../assets/images/race-standees/halfMutant.png'),
  robot: require('../assets/images/race-standees/robot.png'),
  deathclaw: require('../assets/images/race-standees/deathclaw.png'),
  dog: require('../assets/images/race-standees/dog.png'),
  molerat: require('../assets/images/race-standees/molerat.png'),
  yaoguai: require('../assets/images/race-standees/yaoguai.png'),
  radscorpion: require('../assets/images/race-standees/radscorpion.png'),
  centaur: require('../assets/images/race-standees/centaur.png'),
  floater: require('../assets/images/race-standees/floater.png'),
  brahmin: require('../assets/images/race-standees/brahmin.png'),
  customRace: require('../assets/images/race-standees/customRace.png'),
};

/** Square, portrait-focused crops for tokens, HUD portraits, and vehicle crew badges. */
export const DEFAULT_RACE_PORTRAITS: Record<RaceType, number> = {
  human: require('../assets/images/race-portraits/human.png'),
  ghoul: require('../assets/images/race-portraits/ghoul.png'),
  superMutant: require('../assets/images/race-portraits/superMutant.png'),
  halfMutant: require('../assets/images/race-portraits/halfMutant.png'),
  robot: require('../assets/images/race-portraits/robot.png'),
  deathclaw: require('../assets/images/race-portraits/deathclaw.png'),
  dog: require('../assets/images/race-portraits/dog.png'),
  molerat: require('../assets/images/race-portraits/molerat.png'),
  yaoguai: require('../assets/images/race-portraits/yaoguai.png'),
  radscorpion: require('../assets/images/race-portraits/radscorpion.png'),
  centaur: require('../assets/images/race-portraits/centaur.png'),
  floater: require('../assets/images/race-portraits/floater.png'),
  brahmin: require('../assets/images/race-portraits/brahmin.png'),
  customRace: require('../assets/images/race-portraits/customRace.png'),
};

/** Negative standees used as full-card art when no character portrait is set. */
export const DEFAULT_RACE_CARD_BACKGROUNDS: Record<RaceType, number> = {
  human: require('../assets/images/race-card-backgrounds/human.png'),
  ghoul: require('../assets/images/race-card-backgrounds/ghoul.png'),
  superMutant: require('../assets/images/race-card-backgrounds/superMutant.png'),
  halfMutant: require('../assets/images/race-card-backgrounds/halfMutant.png'),
  robot: require('../assets/images/race-card-backgrounds/robot.png'),
  deathclaw: require('../assets/images/race-card-backgrounds/deathclaw.png'),
  dog: require('../assets/images/race-card-backgrounds/dog.png'),
  molerat: require('../assets/images/race-card-backgrounds/molerat.png'),
  yaoguai: require('../assets/images/race-card-backgrounds/yaoguai.png'),
  radscorpion: require('../assets/images/race-card-backgrounds/radscorpion.png'),
  centaur: require('../assets/images/race-card-backgrounds/centaur.png'),
  floater: require('../assets/images/race-card-backgrounds/floater.png'),
  brahmin: require('../assets/images/race-card-backgrounds/brahmin.png'),
  customRace: require('../assets/images/race-card-backgrounds/customRace.png'),
};

const DEFAULT_RACE_STANDEES_BY_TAG: Record<string, number> = Object.fromEntries(
  Object.entries(DEFAULT_RACE_STANDEES)
    .map(([race, image]) => [getBuiltInRaceTagId(race), image])
    .filter((entry): entry is [string, number] => typeof entry[0] === 'string'),
);
Object.assign(DEFAULT_RACE_STANDEES_BY_TAG, {
  'race-coyote': require('../assets/images/race-standees/coyote.png'),
  'race-gecko': require('../assets/images/race-standees/gecko.png'),
  'race-giant-ant': require('../assets/images/race-standees/giantAnt.png'),
  'race-giant-cockroach': require('../assets/images/race-standees/giantCockroach.png'),
  'race-giant-rat': require('../assets/images/race-standees/giantRat.png'),
  'race-mantis': require('../assets/images/race-standees/mantis.png'),
  'race-pigrat': require('../assets/images/race-standees/pigrat.png'),
  'race-rad-rat': require('../assets/images/race-standees/radRat.png'),
  'race-spitting-plant': require('../assets/images/race-standees/spittingPlant.png'),
  'race-wolf': require('../assets/images/race-standees/wolf.png'),
  'race-flailer': require('../assets/images/race-standees/flailer.png'),
  'race-crawler': require('../assets/images/race-standees/crawler.png'),
  'race-protectron': require('../assets/images/race-standees/protectron.png'),
  'race-mr-handy': require('../assets/images/race-standees/mrHandy.png'),
  'race-sentry-bot': require('../assets/images/race-standees/sentryBot.png'),
  'race-eyebot': require('../assets/images/race-standees/eyebot.png'),
});
const DEFAULT_RACE_PORTRAITS_BY_TAG: Record<string, number> = Object.fromEntries(
  Object.entries(DEFAULT_RACE_PORTRAITS)
    .map(([race, image]) => [getBuiltInRaceTagId(race), image])
    .filter((entry): entry is [string, number] => typeof entry[0] === 'string'),
);
Object.assign(DEFAULT_RACE_PORTRAITS_BY_TAG, {
  'race-coyote': require('../assets/images/race-portraits/coyote.png'),
  'race-gecko': require('../assets/images/race-portraits/gecko.png'),
  'race-giant-ant': require('../assets/images/race-portraits/giantAnt.png'),
  'race-giant-cockroach': require('../assets/images/race-portraits/giantCockroach.png'),
  'race-giant-rat': require('../assets/images/race-portraits/giantRat.png'),
  'race-mantis': require('../assets/images/race-portraits/mantis.png'),
  'race-pigrat': require('../assets/images/race-portraits/pigrat.png'),
  'race-rad-rat': require('../assets/images/race-portraits/radRat.png'),
  'race-spitting-plant': require('../assets/images/race-portraits/spittingPlant.png'),
  'race-wolf': require('../assets/images/race-portraits/wolf.png'),
  'race-flailer': require('../assets/images/race-portraits/flailer.png'),
  'race-crawler': require('../assets/images/race-portraits/crawler.png'),
  'race-protectron': require('../assets/images/race-portraits/protectron.png'),
  'race-mr-handy': require('../assets/images/race-portraits/mrHandy.png'),
  'race-sentry-bot': require('../assets/images/race-portraits/sentryBot.png'),
  'race-eyebot': require('../assets/images/race-portraits/eyebot.png'),
});
const DEFAULT_RACE_CARD_BACKGROUNDS_BY_TAG: Record<string, number> = Object.fromEntries(
  Object.entries(DEFAULT_RACE_CARD_BACKGROUNDS)
    .map(([race, image]) => [getBuiltInRaceTagId(race), image])
    .filter((entry): entry is [string, number] => typeof entry[0] === 'string'),
);
Object.assign(DEFAULT_RACE_CARD_BACKGROUNDS_BY_TAG, {
  'race-coyote': require('../assets/images/race-card-backgrounds/coyote.png'),
  'race-gecko': require('../assets/images/race-card-backgrounds/gecko.png'),
  'race-giant-ant': require('../assets/images/race-card-backgrounds/giantAnt.png'),
  'race-giant-cockroach': require('../assets/images/race-card-backgrounds/giantCockroach.png'),
  'race-giant-rat': require('../assets/images/race-card-backgrounds/giantRat.png'),
  'race-mantis': require('../assets/images/race-card-backgrounds/mantis.png'),
  'race-pigrat': require('../assets/images/race-card-backgrounds/pigrat.png'),
  'race-rad-rat': require('../assets/images/race-card-backgrounds/radRat.png'),
  'race-spitting-plant': require('../assets/images/race-card-backgrounds/spittingPlant.png'),
  'race-wolf': require('../assets/images/race-card-backgrounds/wolf.png'),
  'race-flailer': require('../assets/images/race-card-backgrounds/flailer.png'),
  'race-crawler': require('../assets/images/race-card-backgrounds/crawler.png'),
  'race-protectron': require('../assets/images/race-card-backgrounds/protectron.png'),
  'race-mr-handy': require('../assets/images/race-card-backgrounds/mrHandy.png'),
  'race-sentry-bot': require('../assets/images/race-card-backgrounds/sentryBot.png'),
  'race-eyebot': require('../assets/images/race-card-backgrounds/eyebot.png'),
});

const FERAL_GHOUL_STANDEE = require('../assets/images/race-standees/feralGhoul.png');
const FERAL_GHOUL_PORTRAIT = require('../assets/images/race-portraits/feralGhoul.png');
const FERAL_GHOUL_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/feralGhoul.png');
const NCR_TROOPER_STANDEE = require('../assets/images/race-standees/ncrTrooper.png');
const NCR_TROOPER_PORTRAIT = require('../assets/images/race-portraits/ncrTrooper.png');
const NCR_TROOPER_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/ncrTrooper.png');
const VETERAN_RAIDER_STANDEE = require('../assets/images/race-standees/veteranRaider.png');
const VETERAN_RAIDER_PORTRAIT = require('../assets/images/race-portraits/veteranRaider.png');
const VETERAN_RAIDER_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/veteranRaider.png');
const RAIDER_SCAVENGER_STANDEE = require('../assets/images/race-standees/raiderScavenger.png');
const RAIDER_SCAVENGER_PORTRAIT = require('../assets/images/race-portraits/raiderScavenger.png');
const RAIDER_SCAVENGER_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/raiderScavenger.png');
const RAIDER_WARLORD_STANDEE = require('../assets/images/race-standees/raiderWarlord.png');
const RAIDER_WARLORD_PORTRAIT = require('../assets/images/race-portraits/raiderWarlord.png');
const RAIDER_WARLORD_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/raiderWarlord.png');
const TRIBAL_WARRIOR_STANDEE = require('../assets/images/race-standees/tribalWarrior.png');
const TRIBAL_WARRIOR_PORTRAIT = require('../assets/images/race-portraits/tribalWarrior.png');
const TRIBAL_WARRIOR_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/tribalWarrior.png');
const BROTHERHOOD_PALADIN_STANDEE = require('../assets/images/race-standees/brotherhoodPaladin.png');
const BROTHERHOOD_PALADIN_PORTRAIT = require('../assets/images/race-portraits/brotherhoodPaladin.png');
const BROTHERHOOD_PALADIN_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/brotherhoodPaladin.png');
const ENCLAVE_SOLDIER_STANDEE = require('../assets/images/race-standees/enclaveSoldier.png');
const ENCLAVE_SOLDIER_PORTRAIT = require('../assets/images/race-portraits/enclaveSoldier.png');
const ENCLAVE_SOLDIER_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/enclaveSoldier.png');
const DEATHCLAW_TOKEN_PORTRAIT = require('../assets/images/race-portraits/deathclawToken.png');
const FERAL_GHOUL_TOKEN_PORTRAIT = require('../assets/images/race-portraits/feralGhoulToken.png');
const THREE_D_WHITE_BACKGROUND_CUTOUTS = new Map<number, number>([
  [DEFAULT_RACE_STANDEES_BY_TAG['race-flailer'], require('../assets/images/race-standees-3d/flailer.png')],
  [DEFAULT_RACE_STANDEES_BY_TAG['race-crawler'], require('../assets/images/race-standees-3d/crawler.png')],
  [DEFAULT_RACE_STANDEES_BY_TAG['race-protectron'], require('../assets/images/race-standees-3d/protectron.png')],
  [DEFAULT_RACE_STANDEES_BY_TAG['race-mr-handy'], require('../assets/images/race-standees-3d/mrHandy.png')],
  [DEFAULT_RACE_STANDEES_BY_TAG['race-sentry-bot'], require('../assets/images/race-standees-3d/sentryBot.png')],
  [DEFAULT_RACE_STANDEES_BY_TAG['race-eyebot'], require('../assets/images/race-standees-3d/eyebot.png')],

  [DEFAULT_RACE_STANDEES.brahmin, require('../assets/images/race-standees-3d/brahmin.png')],
  [DEFAULT_RACE_STANDEES.centaur, require('../assets/images/race-standees-3d/centaur.png')],
  [DEFAULT_RACE_STANDEES.customRace, require('../assets/images/race-standees-3d/customRace.png')],
  [DEFAULT_RACE_STANDEES.deathclaw, require('../assets/images/race-standees-3d/deathclaw.png')],
  [DEFAULT_RACE_STANDEES.dog, require('../assets/images/race-standees-3d/dog.png')],
  [FERAL_GHOUL_STANDEE, require('../assets/images/race-standees-3d/feralGhoul.png')],
  [NCR_TROOPER_STANDEE, require('../assets/images/race-standees-3d/ncrTrooper.png')],
  [VETERAN_RAIDER_STANDEE, require('../assets/images/race-standees-3d/veteranRaider.png')],
  [RAIDER_SCAVENGER_STANDEE, require('../assets/images/race-standees-3d/raiderScavenger.png')],
  [RAIDER_WARLORD_STANDEE, require('../assets/images/race-standees-3d/raiderWarlord.png')],
  [TRIBAL_WARRIOR_STANDEE, require('../assets/images/race-standees-3d/tribalWarrior.png')],
  [BROTHERHOOD_PALADIN_STANDEE, require('../assets/images/race-standees-3d/brotherhoodPaladin.png')],
  [ENCLAVE_SOLDIER_STANDEE, require('../assets/images/race-standees-3d/enclaveSoldier.png')],
  [DEFAULT_RACE_STANDEES.floater, require('../assets/images/race-standees-3d/floater.png')],
  [DEFAULT_RACE_STANDEES.ghoul, require('../assets/images/race-standees-3d/ghoul.png')],
  [DEFAULT_RACE_STANDEES.halfMutant, require('../assets/images/race-standees-3d/halfMutant.png')],
  [DEFAULT_RACE_STANDEES.human, require('../assets/images/race-standees-3d/human.png')],
  [DEFAULT_RACE_STANDEES.molerat, require('../assets/images/race-standees-3d/molerat.png')],
  [DEFAULT_RACE_STANDEES.radscorpion, require('../assets/images/race-standees-3d/radscorpion.png')],
  [DEFAULT_RACE_STANDEES.robot, require('../assets/images/race-standees-3d/robot.png')],
  [DEFAULT_RACE_STANDEES.superMutant, require('../assets/images/race-standees-3d/superMutant.png')],
  [DEFAULT_RACE_STANDEES.yaoguai, require('../assets/images/race-standees-3d/yaoguai.png')],
]);
const TOP_FOCUSED_RACE_PORTRAITS = new Set<number>([
  DEFAULT_RACE_PORTRAITS.human,
  DEFAULT_RACE_PORTRAITS.ghoul,
  DEFAULT_RACE_PORTRAITS.superMutant,
  DEFAULT_RACE_PORTRAITS.halfMutant,
  DEFAULT_RACE_PORTRAITS.robot,
  FERAL_GHOUL_PORTRAIT,
  DEFAULT_RACE_PORTRAITS_BY_TAG['race-protectron'],
  DEFAULT_RACE_PORTRAITS_BY_TAG['race-mr-handy'],
  DEFAULT_RACE_PORTRAITS_BY_TAG['race-sentry-bot'],
  NCR_TROOPER_PORTRAIT,
  VETERAN_RAIDER_PORTRAIT,
  RAIDER_SCAVENGER_PORTRAIT,
  RAIDER_WARLORD_PORTRAIT,
  TRIBAL_WARRIOR_PORTRAIT,
  BROTHERHOOD_PALADIN_PORTRAIT,
  ENCLAVE_SOLDIER_PORTRAIT,
]);
export interface RaceCardPortraitFraming {
  kind: 'humanoid' | 'creature';
  fit: PortraitFitMode;
  offset: PortraitOffset;
  width: number;
  height: number;
}

/**
 * Card framing is distinct from the square crop used by tokens and HUD portraits.
 * Creatures use contain so their recognizable body stays visible; humanoids use
 * a portrait window with the head anchored high.
 */
export function defaultRaceCardPortraitFraming(
  race: RaceType | undefined,
  raceTagIds: readonly string[] = [],
  viewportWidth = 0,
  overrides: { fit?: PortraitFitMode; offset?: PortraitOffset } = {},
): RaceCardPortraitFraming {
  const kind = getRacePortraitCardKind(race, raceTagIds);
  const desktop = viewportWidth >= 900;
  const defaultFit: PortraitFitMode = kind === 'creature' ? 'contain' : 'cover';
  const defaultOffset: PortraitOffset = kind === 'creature'
    ? { x: 0.5, y: 0.5 }
    : { x: 0.5, y: desktop ? 0.04 : 0.02 };
  const hasSavedOverride = overrides.fit !== undefined || overrides.offset !== undefined;

  return {
    kind,
    fit: overrides.fit ?? (hasSavedOverride ? 'cover' : defaultFit),
    offset: overrides.offset ?? (hasSavedOverride ? { x: 0.5, y: 0.5 } : defaultOffset),
    width: kind === 'creature'
      ? (desktop ? 104 : 60)
      : (desktop ? 96 : 68),
    height: kind === 'creature'
      ? (desktop ? 96 : 64)
      : (desktop ? 104 : 72),
  };
}

function resolveRaceArtwork(
  race: RaceType | undefined,
  raceTagIds: readonly string[],
  artworkByTag: Record<string, number>,
  artworkByRace: Record<RaceType, number>,
  subtypeOverrides: Record<string, number>,
): number {
  for (const [tag, artwork] of Object.entries(subtypeOverrides)) {
    if (raceTagIds.includes(tag)) return artwork;
  }
  const canonicalTag = getBuiltInRaceTagId(race ?? 'customRace');
  const explicitTagArtwork = raceTagIds
    .filter(tag => tag !== canonicalTag)
    .map(tag => artworkByTag[tag])
    .find((artwork): artwork is number => artwork !== undefined);
  if (explicitTagArtwork !== undefined) return explicitTagArtwork;
  const canonicalTagArtwork = canonicalTag && raceTagIds.includes(canonicalTag)
    ? artworkByTag[canonicalTag]
    : undefined;
  if (canonicalTagArtwork !== undefined) return canonicalTagArtwork;
  const taggedArtwork = raceTagIds
    .map(tag => artworkByTag[tag])
    .find((artwork): artwork is number => artwork !== undefined);
  if (taggedArtwork !== undefined) return taggedArtwork;
  const fallbackTagArtwork = canonicalTag ? artworkByTag[canonicalTag] : undefined;
  return fallbackTagArtwork ?? artworkByRace[race ?? 'customRace'];
}

/** Resolve fallback standee art through racial identity tags, then the mechanical race. */
export function defaultRaceStandee(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  return resolveRaceArtwork(
    race,
    raceTagIds,
    DEFAULT_RACE_STANDEES_BY_TAG,
    DEFAULT_RACE_STANDEES,
    { 'race-feral-ghoul': FERAL_GHOUL_STANDEE, 'race-ncr-trooper': NCR_TROOPER_STANDEE, 'race-veteran-raider': VETERAN_RAIDER_STANDEE, 'race-raider-scavenger': RAIDER_SCAVENGER_STANDEE, 'race-raider-warlord': RAIDER_WARLORD_STANDEE, 'race-tribal-warrior': TRIBAL_WARRIOR_STANDEE, 'race-brotherhood-paladin': BROTHERHOOD_PALADIN_STANDEE, 'race-enclave-soldier': ENCLAVE_SOLDIER_STANDEE },
  );
}

/** Use white-background-removed art for 3D fallback standees without changing 2D previews. */
export function defaultRaceStandee3D(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  const standee = defaultRaceStandee(race, raceTagIds);
  return THREE_D_WHITE_BACKGROUND_CUTOUTS.get(standee) ?? standee;
}

/** Enlarge selected default species standees without affecting custom artwork. */
export function defaultRaceStandeeScaleMultiplier(
  race: RaceType | undefined,
  raceTagIds: readonly string[] = [],
  hasCustomArtwork = false,
  bestiaryTemplateId?: string,
): number {
  if (hasCustomArtwork) return 1;
  if (bestiaryTemplateId === 'greater_radscorpion'
    || bestiaryTemplateId === 'greater_molerat'
    || bestiaryTemplateId === 'greater_pigrat') return 2;
  const standee = defaultRaceStandee(race, raceTagIds);
  if (standee === DEFAULT_RACE_STANDEES.superMutant) return 1.3;
  if (standee === DEFAULT_RACE_STANDEES.brahmin) return 2;
  if (standee === DEFAULT_RACE_STANDEES_BY_TAG['race-mr-handy']) return 1.25;
  if (standee === DEFAULT_RACE_STANDEES_BY_TAG['race-sentry-bot']) return 1.75;
  if (standee === RAIDER_WARLORD_STANDEE || standee === BROTHERHOOD_PALADIN_STANDEE || standee === ENCLAVE_SOLDIER_STANDEE) return 1.2;
  return standee === DEFAULT_RACE_STANDEES.deathclaw || standee === DEFAULT_RACE_STANDEES.centaur ? 2 : 1;
}

/** Default vertical lift for default standees whose silhouette floats above the ground. */
export function defaultRaceStandeeOffsetY(
  race: RaceType | undefined,
  raceTagIds: readonly string[] = [],
  hasCustomArtwork = false,
): number {
  if (hasCustomArtwork) return 0;
  const standee = defaultRaceStandee(race, raceTagIds);
  if (standee === DEFAULT_RACE_STANDEES_BY_TAG['race-mr-handy']) return 0.1;
  return standee === DEFAULT_RACE_STANDEES_BY_TAG['race-eyebot'] ? 0.35 : 0;
}

/** Resolve the square crop for circular tokens, compact portraits, and crew badges. */
export function defaultRacePortrait(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  return resolveRaceArtwork(
    race,
    raceTagIds,
    DEFAULT_RACE_PORTRAITS_BY_TAG,
    DEFAULT_RACE_PORTRAITS,
    { 'race-feral-ghoul': FERAL_GHOUL_PORTRAIT, 'race-ncr-trooper': NCR_TROOPER_PORTRAIT, 'race-veteran-raider': VETERAN_RAIDER_PORTRAIT, 'race-raider-scavenger': RAIDER_SCAVENGER_PORTRAIT, 'race-raider-warlord': RAIDER_WARLORD_PORTRAIT, 'race-tribal-warrior': TRIBAL_WARRIOR_PORTRAIT, 'race-brotherhood-paladin': BROTHERHOOD_PALADIN_PORTRAIT, 'race-enclave-soldier': ENCLAVE_SOLDIER_PORTRAIT },
  );
}

/** Give edge-cropped creature silhouettes extra white margin inside circular 2D tokens. */
export function defaultRaceTokenPortrait(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  const portrait = defaultRacePortrait(race, raceTagIds);
  if (portrait === DEFAULT_RACE_PORTRAITS.deathclaw) return DEATHCLAW_TOKEN_PORTRAIT;
  if (portrait === FERAL_GHOUL_PORTRAIT) return FERAL_GHOUL_TOKEN_PORTRAIT;
  return portrait;
}

/** Heads in upright humanoid art sit at the top; creature silhouettes are framed centrally. */
export function defaultRacePortraitFocusY(race: RaceType | undefined, raceTagIds: readonly string[] = []): 0 | 0.5 {
  return TOP_FOCUSED_RACE_PORTRAITS.has(defaultRacePortrait(race, raceTagIds)) ? 0 : 0.5;
}

/** Inverted full-card silhouettes keep the top of the subject visible on wide cards. */
export function defaultRaceCardBackgroundOffset(
  _race: RaceType | undefined,
  _raceTagIds: readonly string[] = [],
): PortraitOffset {
  return { x: 0.5, y: 0.06 };
}

/** Resolve the matching negative card art with the same tag-first behavior. */
export function defaultRaceCardBackground(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  return resolveRaceArtwork(
    race,
    raceTagIds,
    DEFAULT_RACE_CARD_BACKGROUNDS_BY_TAG,
    DEFAULT_RACE_CARD_BACKGROUNDS,
    { 'race-feral-ghoul': FERAL_GHOUL_CARD_BACKGROUND, 'race-ncr-trooper': NCR_TROOPER_CARD_BACKGROUND, 'race-veteran-raider': VETERAN_RAIDER_CARD_BACKGROUND, 'race-raider-scavenger': RAIDER_SCAVENGER_CARD_BACKGROUND, 'race-raider-warlord': RAIDER_WARLORD_CARD_BACKGROUND, 'race-tribal-warrior': TRIBAL_WARRIOR_CARD_BACKGROUND, 'race-brotherhood-paladin': BROTHERHOOD_PALADIN_CARD_BACKGROUND, 'race-enclave-soldier': ENCLAVE_SOLDIER_CARD_BACKGROUND },
  );
}
