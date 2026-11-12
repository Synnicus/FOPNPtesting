---
name: Browser map color captures
description: Avoid false positives in screenshot-based color assertions on tactical maps.
---

For browser pixel tests of standee or token textures, do not treat color counts over the whole canvas as proof that the artwork rendered. Terrain backgrounds and map overlays can contain the same colors.

**Why:** A desert map can contribute many yellow pixels even when the tested standee's animation is disabled.

**How to apply:** Prefer sampling projected standee bounds. If scanning broader areas, choose test colors absent from the map background and keep UI controls outside the sampled region.
