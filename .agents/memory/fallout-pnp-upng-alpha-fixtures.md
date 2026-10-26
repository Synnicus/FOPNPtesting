---
name: UPNG alpha test fixtures
description: Avoid malformed indexed PNG fixtures when testing transparent vehicle artwork.
---

When generating PNG alpha fixtures with UPNG, use a distinct opaque foreground color and transparent black for transparent pixels. Reusing the foreground RGB under zero alpha can cause the palette encoder to create an invalid indexed PNG that the app decoder rejects.

**Why:** A mixed-alpha fixture encoded with the same RGB under visible and transparent pixels produced an invalid palette image, making a valid transparency test report as unsupported.

**How to apply:** Prefer known-good fixture pixels such as opaque red plus transparent black, and verify the generated data URI decodes before asserting the transparency classification.
