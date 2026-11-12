export interface SystemUiSoundPlayer {
  volume: number;
  seekTo: (seconds: number) => Promise<void>;
  play: () => void;
}

export async function playSystemUiSound(
  player: SystemUiSoundPlayer,
  isEnabled: () => boolean,
  volume: number,
): Promise<boolean> {
  if (!isEnabled()) return false;

  player.volume = volume;
  try {
    await player.seekTo(0);
  } catch {
    return false;
  }

  if (!isEnabled()) return false;
  player.play();
  return true;
}

const UI_CLICK_DEBOUNCE_MS = 70;

export function createSystemUiClickPlayback(
  player: SystemUiSoundPlayer,
  isEnabled: () => boolean,
  isMainMenuRoute: () => boolean,
  now: () => number = Date.now,
): { play: () => void } {
  let lastPlayedAt = 0;

  return {
    play() {
      if (!isEnabled() || isMainMenuRoute()) return;

      const requestedAt = now();
      if (requestedAt - lastPlayedAt < UI_CLICK_DEBOUNCE_MS) return;
      lastPlayedAt = requestedAt;

      player.volume = 0.35;
      void player.seekTo(0)
        .then(() => {
          if (isEnabled() && !isMainMenuRoute()) {
            player.play();
          }
        })
        .catch(() => {});
    },
  };
}
