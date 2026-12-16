---
name: Pip-Boy map imagery
description: Online XYZ imagery, region bounds, and offline mosaic caches in the Google My Maps viewer
---
Google My Maps viewer uses Web Mercator with public Google XYZ tiles (lyrs=m street, lyrs=s sat) proxied through `/api/maps/tile`; direct URL is a display-only fallback.
Offline caches are stitched tile mosaics (overview at import, per-grid-cell "Enhance Sector") stored as data URIs in `googleMap.region`; capture is web-only (canvas).

**Why:** the user asked for no-API-key imagery with on-demand sector caching instead of pre-downloading the region.
**How to apply:** SVG overlays must sit in an absolutely positioned wrapper or the absolutely positioned tile layers paint over them on RN-web. Re-sync that changes the region drops the overview and cell-keyed sectors. Untested on native; Google tile use without a key may conflict with Google's terms.
