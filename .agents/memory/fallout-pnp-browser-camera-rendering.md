---
name: Browser 3D camera captures
description: Initial render timing for pixel-based browser checks of the 3D tactical board.
---

The first camera-pose callback can arrive just before the 3D board completes its first status-bar render. Pixel-based screenshots taken immediately may incorrectly report missing visuals.

**Why:** The browser camera regression intermittently found no health-bar pixels until the initial render had settled.

**How to apply:** Before the first screenshot pixel assertion, wait for a rendered frame or poll for expected pixels; a camera pose alone does not prove the latest scene has been drawn.
