---
name: Burst audio tails
description: How multishot weapon cues preserve tails and remain distinguishable.
---

For multishot weapon audio, keep measured clip duration metadata synchronized with the mapped asset. Generated MP3 durations should use the Xing/Info frame count when present; raw frame scanning also counts the metadata frame and overstates playable duration. Space shots so at most three tails overlap, use dedicated players for attack cues, and wait rather than replacing a player whose tail is still active. On web, wall-clock tail expiry is not enough: keep a player reserved while its media element still reports active playback.

**Why:** Reusing a player or launching long weapon cues too quickly truncates tails or stacks sounds into an unclear wash. Browser playback can lag the scheduler's wall clock, so a timer-only reservation may expire while a long cue is still audible.

**How to apply:** When replacing or adding a weapon sound asset, measure its full clip length and update the tail metadata. For Xing/Info MP3s, calculate samples from the declared frame count and round duration up to milliseconds. Keep timing and player-allocation regression coverage in the combat audio tests, including a browser check that confirms media playback has ended before player reuse.
