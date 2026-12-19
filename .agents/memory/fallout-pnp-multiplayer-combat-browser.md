---
name: Multiplayer attack browser timing
description: Reliable Chromium verification of multiplayer projectile and combat-motion phases
---

For multiplayer projectile regressions, inspect renderer-frame history relative to each event's `startedAt` and travel duration instead of requiring a recoil or impact pose at the instant a browser automation command returns. CDP evaluation, peer relay, and headless WebGL scheduling can consume the short recoil window before a live-frame assertion runs.

**Why:** recoil and impact are brief, distinct phases, while a projectile remains visible longer; a current-frame-only assertion can falsely report missing motion after the renderer already passed through it.

**How to apply:** record shot and combat-motion frames with timestamps in a web-only test route, then assert attacker recoil during its event-relative window and defender impact during the hit's post-travel window. Use isolated browser profiles for each peer.

When a player automatically rebuilds its room after a transport interruption, preserve the current combat-effect event IDs and visible event list through that room replacement, but cancel pending retry timers.

**Why:** an in-flight action from the old room can arrive after the new room forms; clearing deduplication state lets that old attack animate a second time.

**How to apply:** keep combat-effect deduplication state only for transparent reconnects; explicit session leave or switching rooms must still clear it.
