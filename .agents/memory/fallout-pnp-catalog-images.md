---
name: Fallout PnP catalog image portability
description: Persistence and transfer rules for user-added bestiary and vehicle photos.
---

Treat catalog photos as user-supplied campaign data. Store validated image data inside campaign state for built-in bestiary and vehicle entries; this avoids device-local file references that break after switching devices or importing a campaign. Custom vehicle portraits can continue using the existing portable-asset flow.

Keep trucks and buses together in the shared vehicle category, with a bundled vector fallback that matches the app's other vehicle silhouettes.

**Why:** Users add images before spawning catalog entries, so the image must travel with the campaign and appear on spawned combatants. The app should not bundle official artwork. The user confirmed that trucks and buses should share a category rather than splitting buses out.

**How to apply:** For new catalog-image features, validate MIME type and size, sanitize imported values, preserve the image through export/import, and test that spawned entries inherit it. Use the shared truck/bus vector as fallback art across equipment rows, 2D tokens, and 3D extrusion.
