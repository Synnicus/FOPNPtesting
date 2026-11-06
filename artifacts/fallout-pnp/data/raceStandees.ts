import type { RaceType } from '../context/types';
import { getBuiltInRaceTagId } from './races.ts';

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
});

const FERAL_GHOUL_STANDEE = require('../assets/images/race-standees/feralGhoul.png');
const FERAL_GHOUL_PORTRAIT = require('../assets/images/race-portraits/feralGhoul.png');
const FERAL_GHOUL_CARD_BACKGROUND = require('../assets/images/race-card-backgrounds/feralGhoul.png');
const TOP_FOCUSED_RACE_PORTRAITS = new Set<number>([
  DEFAULT_RACE_PORTRAITS.human,
  DEFAULT_RACE_PORTRAITS.ghoul,
  DEFAULT_RACE_PORTRAITS.superMutant,
  DEFAULT_RACE_PORTRAITS.halfMutant,
  DEFAULT_RACE_PORTRAITS.robot,
  FERAL_GHOUL_PORTRAIT,
]);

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
    { 'race-feral-ghoul': FERAL_GHOUL_STANDEE },
  );
}

/** Resolve the square crop for circular tokens, compact portraits, and crew badges. */
export function defaultRacePortrait(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  return resolveRaceArtwork(
    race,
    raceTagIds,
    DEFAULT_RACE_PORTRAITS_BY_TAG,
    DEFAULT_RACE_PORTRAITS,
    { 'race-feral-ghoul': FERAL_GHOUL_PORTRAIT },
  );
}

/** Heads in upright humanoid art sit at the top; creature silhouettes are framed centrally. */
export function defaultRacePortraitFocusY(race: RaceType | undefined, raceTagIds: readonly string[] = []): 0 | 0.5 {
  return TOP_FOCUSED_RACE_PORTRAITS.has(defaultRacePortrait(race, raceTagIds)) ? 0 : 0.5;
}

/** Resolve the matching negative card art with the same tag-first behavior. */
export function defaultRaceCardBackground(race: RaceType | undefined, raceTagIds: readonly string[] = []): number {
  return resolveRaceArtwork(
    race,
    raceTagIds,
    DEFAULT_RACE_CARD_BACKGROUNDS_BY_TAG,
    DEFAULT_RACE_CARD_BACKGROUNDS,
    { 'race-feral-ghoul': FERAL_GHOUL_CARD_BACKGROUND },
  );
}
