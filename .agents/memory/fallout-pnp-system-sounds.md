---
name: Campaign System sounds
description: Campaign preference changes during asynchronous system UI sound preparation.
---

System UI sounds must check the currently selected campaign's preference both before beginning playback and again after asynchronous audio preparation completes. Do not let a callback captured while sounds were enabled play after a switch to a campaign where they are disabled.

**Why:** Campaign loading can finish while a click sound is awaiting `seekTo`; a stale closure would otherwise play feedback against the newly selected campaign's preference.

**How to apply:** When campaign settings gate asynchronous system sound effects, read current preference state at the final playback decision, not only when the sound request starts.
