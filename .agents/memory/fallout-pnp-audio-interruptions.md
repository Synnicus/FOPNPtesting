---
name: Combat one-shot audio interruptions
description: Expo Audio interruption recovery behavior for short combat sound effects.
---

Treat short combat effects as one-shot sounds, not resumable media. Expo Audio's native interruption handling can resume a paused player when iOS reports `shouldResume` or Android restores audio focus.

**Why:** A resumed impact can play after the combat action has ended, and a pending seek can also finish after the app returns to the foreground.

**How to apply:** Invalidate pending one-shot playback and pause its player when the app leaves the foreground; pause again on return so native automatic recovery cannot replay the old effect. Only a new eligible combat event should request another impact.
