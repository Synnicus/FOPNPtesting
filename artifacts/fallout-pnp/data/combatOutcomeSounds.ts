export type CombatOutcomeSoundKind = 'miss' | 'critical';

export interface CombatOutcomeShot {
  hit: boolean;
  isCrit: boolean;
}

export interface CombatOutcomeSoundPlayer {
  volume: number;
  seekTo: (seconds: number) => Promise<void>;
  play: () => void;
}

export type CombatOutcomeSoundPlayers = Record<
  CombatOutcomeSoundKind,
  CombatOutcomeSoundPlayer
>;

export function getCombatOutcomeSoundKind(
  shots: readonly CombatOutcomeShot[],
): CombatOutcomeSoundKind | null {
  if (shots.some(shot => shot.hit && shot.isCrit)) return 'critical';
  if (shots.length > 0 && shots.every(shot => !shot.hit)) return 'miss';
  return null;
}

export function requestCombatOutcomeSound(
  kind: CombatOutcomeSoundKind,
  players: CombatOutcomeSoundPlayers,
  isCombatSoundsEnabled: () => boolean,
  getCombatSoundsVolume: () => number = () => 1,
): void {
  if (!isCombatSoundsEnabled()) return;

  const player = players[kind];
  void player.seekTo(0)
    .then(() => {
      if (!isCombatSoundsEnabled()) return;
      const volume = getCombatSoundsVolume();
      player.volume = 0.6 * (Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0);
      player.play();
    })
    .catch(() => {});
}
