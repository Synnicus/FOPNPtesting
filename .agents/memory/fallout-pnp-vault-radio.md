---
name: Fallout PnP Vault Radio
description: Soundtrack storage, playback, and custom-label scope.
---

The user explicitly chose to bundle the seven built-in Public Domain 1920s Vault Radio recordings locally, accepting the roughly 49 MiB app-size increase so built-in playback works without Replit App Storage or a network connection. App Storage may remain an optional source for custom tracks.

**Why:** Offline-ready playback and removing Replit backend dependence now take priority over keeping the native bundle smaller.

**How to apply:** Keep the built-in audio files and static asset references in the app; keep station order and song metadata in campaign data without embedding audio bytes. Treat remote custom-track discovery as optional and never make built-in playback wait on it.

The user later requested station-specific names, descriptions, ordered song slots, and per-song title/artist metadata to be campaign data included in portable campaign JSON. Imported station slots retain filenames as references only; the audio itself is never embedded and missing files must be replaceable in the editor. The built-in Vault Radio descriptor is "Public Domain 1920's".

**Why:** The user wants campaign exports to restore the station setup across devices while avoiding audio-file duplication and leaving missing recordings to be relinked by the receiving user.

**How to apply:** Keep each station's ordered file references and editable labels in campaign state, validate them during import, and never serialize audio bytes or URLs. Preserve unavailable song slots so users can relink them without losing metadata.
