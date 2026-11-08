---
name: Combat one-shot audio interruptions
description: Expo Audio interruption recovery behavior for short combat sound effects.
---

Treat short combat effects as one-shot sounds, not resumable media. Expo Audio's native interruption handling can resume a paused player when iOS reports `shouldResume` or Android restores audio focus. Apply this to every separate combat player pool: invalidate queued weapon shots, pause weapon and active voice players when leaving, then pause again on return before clearing tracked voice players.

**Why:** A resumed impact, weapon shot, or voice cue can play after its combat action has ended, and pending timers or seeks can finish after the app returns to the foreground.

**How to apply:** Invalidate pending one-shot playback and pause its players when the app leaves the foreground; pause again on return so native automatic recovery cannot replay old cues. Retain tracked voice-player references until that return pause runs. Only new eligible combat events should request audio.
