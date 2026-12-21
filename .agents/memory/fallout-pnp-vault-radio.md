---
name: Fallout PnP Vault Radio
description: Soundtrack storage, playback, and custom-label scope.
---

The user explicitly chose to bundle the seven built-in Public Domain 1920s Vault Radio recordings locally, accepting the roughly 49 MiB app-size increase so built-in playback works without Replit App Storage or a network connection. App Storage may remain an optional source for custom tracks.

**Why:** Offline-ready playback and removing Replit backend dependence now take priority over keeping the native bundle smaller.

**How to apply:** Keep the built-in audio files and static asset references in the app; keep station order and song metadata in campaign data without embedding audio bytes. Treat remote custom-track discovery as optional and never make built-in playback wait on it.

The user later requested station-specific names, descriptions, ordered song slots, and per-song title/artist metadata to be campaign data included in portable campaign JSON. Uploaded App Storage tracks remain filename references; users may also configure a custom stream URL or audio data URI. The built-in Vault Radio descriptor is "Public Domain 1920's".

**Why:** The user wants campaign exports to restore the station setup across devices while avoiding audio-file duplication and leaving missing recordings to be relinked by the receiving user.

**How to apply:** Keep each station's ordered song metadata in campaign state and validate it during import. Do not send inline audio as ordinary multiplayer campaign replica data: custom audio is attached only to the live GM radio state and externalized by the existing content-addressed chunked P2P transport. Built-in audio always resolves from bundled app assets. Player volume and mute stay local. Apply the GM's playback offset plus elapsed time since local receipt; device wall clocks may not match. Multiplayer radio transport still needs a real multi-peer browser test.
