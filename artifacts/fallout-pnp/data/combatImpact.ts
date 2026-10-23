export interface CombatImpactPlayer {
  volume: number;
  seekTo: (seconds: number) => Promise<void>;
  play: () => void;
  pause: () => void;
}

export interface CombatImpactResult {
  damage: number;
  radiationExposure?: number;
}

export interface CombatImpactPlayback {
  request: () => void;
  interrupt: () => void;
}

export function hasDirectCombatDamage(damage: number): boolean {
  return damage > 0;
}

export function hasAreaCombatDamage(results: readonly CombatImpactResult[]): boolean {
  return results.some(result => result.damage > 0);
}

export function requestCombatImpact(
  player: CombatImpactPlayer,
  isCombatSoundsEnabled: () => boolean,
  getCombatSoundsVolume: () => number = () => 1,
): void {
  createCombatImpactPlayback(player, isCombatSoundsEnabled, getCombatSoundsVolume).request();
}

export function createCombatImpactPlayback(
  player: CombatImpactPlayer,
  isCombatSoundsEnabled: () => boolean,
  getCombatSoundsVolume: () => number = () => 1,
): CombatImpactPlayback {
  let requestId = 0;
  const combatVolume = () => {
    const volume = getCombatSoundsVolume();
    return Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
  };

  return {
    request() {
      const currentRequestId = ++requestId;
      if (!isCombatSoundsEnabled()) return;

      void player.seekTo(0)
        .then(() => {
          if (currentRequestId !== requestId || !isCombatSoundsEnabled()) return;
          player.volume = 0.55 * combatVolume();
          player.play();
        })
        .catch(() => {});
    },
    interrupt() {
      requestId += 1;
      try {
        player.pause();
      } catch {
        // The player may already be released while its screen is unmounting.
      }
    },
  };
}
