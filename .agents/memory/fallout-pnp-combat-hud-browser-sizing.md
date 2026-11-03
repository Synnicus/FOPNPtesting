---
name: Combat HUD browser sizing
description: Reliable viewport setup for responsive React Native Web browser tests.
---

For React Native Web browser checks, set the viewport before navigation when testing `useWindowDimensions`-driven layouts, since changing CDP metrics on a mounted page may leave those dimensions stale. Board-level flex layout can still resize live and deliver updated `onLayout` sizes; verify the measured board bounds when testing that behavior. In Chromium mouse-driven tests, use phone-shaped dimensions with `mobile: false` to avoid mobile emulation changing pointer-coordinate behavior.

**Why:** A phone-width test stayed at desktop component dimensions until the page was reloaded, while a tactical board resized correctly in place. Enabling mobile emulation also broke mouse-based token placement despite correct element bounds.

**How to apply:** For screen-level responsive tests, apply device metrics before navigation or reload after changing them. For mounted board resize tests, change metrics in place, wait for the board element bounds to update, then verify camera/grid behavior using browser coordinates.

Combat visualizer landscape adaptations must stay gated to mobile web landscape; preserve the existing portrait layout.

**Why:** The user explicitly clarified that landscape restructuring must not alter portrait orientation.

**How to apply:** Keep portrait and native layouts on their existing path, and verify landscape-specific changes at a landscape mobile-browser viewport.

In mobile web landscape, keep the map as the full-screen backdrop: the combat log floats independently at bottom-left and the selected-character controls float at bottom-center. Keep the top header flush to the viewport and align its action buttons.

**Why:** The user wants landscape screen space reclaimed without changing portrait presentation.

**How to apply:** Only remove the extra top offset and use independent bottom overlays in the mobile-web landscape layout. Keep the portrait dock and header spacing unchanged.
