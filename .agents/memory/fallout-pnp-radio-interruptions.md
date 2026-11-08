---
name: Vault Radio interruptions
description: Expected radio playback and preference behavior around native app lifecycle and audio-focus interruptions.
---

Vault Radio is continuous media, not a one-shot combat cue. By default, Expo Audio pauses it when the app backgrounds and resumes the current session when the app returns. Calls or other audio-focus interruptions resume only when the OS grants resumption: iOS uses the interruption's `shouldResume` option, and Android uses audio-focus gain. Notifications that do not interrupt audio focus do not force a pause. The saved station and volume are campaign preferences and must not change during any lifecycle interruption.

**Why:** The user wants predictable music behavior without applying combat-cue rules to the radio or altering campaign preferences.

**How to apply:** Preserve the Expo Audio lifecycle defaults unless the radio policy changes. Verify background/return on both native platforms, and test real call/audio-focus interruptions on devices where available; a browser preview is not a native interruption test.
