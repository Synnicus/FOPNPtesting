import type { RaceType } from '../context/types';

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

export function defaultRaceStandee(race: RaceType | undefined): number {
  return DEFAULT_RACE_STANDEES[race ?? 'customRace'];
}

export function defaultRaceCardBackground(race: RaceType | undefined): number {
  return DEFAULT_RACE_CARD_BACKGROUNDS[race ?? 'customRace'];
}
