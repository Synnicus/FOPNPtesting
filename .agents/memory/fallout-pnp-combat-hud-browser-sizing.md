---
name: Combat HUD browser sizing
description: Reliable viewport setup for responsive React Native Web browser tests.
---

For responsive layout checks on React Native Web, set the browser viewport before navigating or reloading the app. Changing CDP viewport metrics on an already-mounted page may not update `useWindowDimensions` and dependent layout state.

**Why:** A phone-width test stayed at desktop component dimensions until the page was reloaded after setting the viewport.

**How to apply:** In browser automation, apply device metrics first, clear isolated test storage if needed, then navigate/reload before measuring responsive component bounds.
