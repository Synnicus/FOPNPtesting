import { getAvailableCombatAttackSoundPlayer } from './combatAttackSounds.ts';

export interface CombatAttackSoundPlayer {
  pause: () => void;
  isPlaying?: () => boolean;
}

export interface CombatAttackSoundSequence {
  shotCount: number;
  intervalMs: number;
  tailDurationMs: number;
  isEnabled: () => boolean;
  playShot: (shotIndex: number, playerIndex: number) => void;
}

export interface CombatAttackSoundPlayback {
  play: (sequence: CombatAttackSoundSequence) => void;
  cancelPending: () => void;
  interrupt: () => void;
}

export interface CombatSoundScheduler {
  now: () => number;
  setTimeout: (callback: () => void, delayMs: number) => unknown;
  clearTimeout: (timer: unknown) => void;
}

const systemScheduler: CombatSoundScheduler = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export function createCombatAttackSoundPlayback(
  players: readonly CombatAttackSoundPlayer[],
  scheduler: CombatSoundScheduler = systemScheduler,
): CombatAttackSoundPlayback {
  let sequenceId = 0;
  const timers = new Set<unknown>();
  const playerBusyUntil = Array.from({ length: players.length }, () => 0);

  const cancelPending = () => {
    sequenceId += 1;
    timers.forEach(timer => scheduler.clearTimeout(timer));
    timers.clear();
  };

  const interrupt = () => {
    cancelPending();
    playerBusyUntil.fill(0);
    players.forEach(player => {
      try {
        player.pause();
      } catch {
        // A player can be released while the screen is unmounting.
      }
    });
  };

  return {
    play(sequence) {
      // A new attack replaces the previous report sequence instead of waiting
      // behind its queued shots or active clip tails.
      interrupt();
      const currentSequenceId = sequenceId;
      const schedule = (callback: () => void, delayMs: number) => {
        let timer: unknown;
        timer = scheduler.setTimeout(() => {
          timers.delete(timer);
          callback();
        }, delayMs);
        timers.add(timer);
      };

      if (players.length === 0 || sequence.shotCount <= 0) return;

      const playShot = (shotIndex: number) => {
        if (currentSequenceId !== sequenceId || !sequence.isEnabled()) return;
        const nowMs = scheduler.now();
        const effectiveBusyUntil = playerBusyUntil.map((busyUntil, playerIndex) =>
          players[playerIndex].isPlaying?.()
            ? Math.max(busyUntil, nowMs + 50)
            : busyUntil,
        );
        const playerChoice = getAvailableCombatAttackSoundPlayer(effectiveBusyUntil, nowMs);
        if (playerChoice.playerIndex === null) {
          schedule(() => playShot(shotIndex), playerChoice.delayMs);
          return;
        }

        playerBusyUntil[playerChoice.playerIndex] = scheduler.now() + sequence.tailDurationMs;
        sequence.playShot(shotIndex, playerChoice.playerIndex);
        if (shotIndex + 1 < sequence.shotCount) {
          schedule(() => playShot(shotIndex + 1), sequence.intervalMs);
        }
      };

      playShot(0);
    },
    cancelPending,
    interrupt,
  };
}

export function pauseCombatVoiceCuePlayers(
  players: Iterable<{ pause: () => void }>,
): void {
  for (const player of players) {
    try {
      player.pause();
    } catch {
      // A player can be released while the screen is unmounting.
    }
  }
}
