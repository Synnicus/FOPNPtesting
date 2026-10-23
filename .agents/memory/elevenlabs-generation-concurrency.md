---
name: ElevenLabs sound generation
description: Use the connected ElevenLabs API for effects and keep generation concurrency within provider limits.
---

Use the connected ElevenLabs API integration for sound effects instead of the generic media-generation callback, which may require a paid generation mode even when the user’s ElevenLabs connection is ready. Keep no more than four sound-generation requests in flight at once.

**Why:** The connected API successfully generated audio, while the generic generation callback required a paid mode; a six-request batch also exceeded the connection’s accepted concurrency and returned HTTP 429.

**How to apply:** For user-requested sound effects, call the ready ElevenLabs connector through its proxy; batch no more than four requests at a time and retry only failed items with backoff.
