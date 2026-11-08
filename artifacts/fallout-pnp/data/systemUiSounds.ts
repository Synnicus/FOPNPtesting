export interface SystemUiSoundPlayer {
  volume: number;
  seekTo: (seconds: number) => Promise<void>;
  play: () => void;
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
