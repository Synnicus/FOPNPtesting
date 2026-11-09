---
name: Combat HUD browser sizing
description: Reliable viewport setup for responsive React Native Web browser tests.
---

For React Native Web browser checks, set the viewport before navigation when testing `useWindowDimensions`-driven layouts, since changing CDP metrics on a mounted page may leave those dimensions stale. Board-level flex layout can still resize live and deliver updated `onLayout` sizes; verify the measured board bounds when testing that behavior. In Chromium mouse-driven tests, use phone-shaped dimensions with `mobile: false` to avoid mobile emulation changing pointer-coordinate behavior.

**Why:** A phone-width test stayed at desktop component dimensions until the page was reloaded, while a tactical board resized correctly in place. Enabling mobile emulation also broke mouse-based token placement despite correct element bounds.

**How to apply:** For screen-level responsive tests, apply device metrics before navigation or reload after changing them. For mounted board resize tests, change metrics in place, wait for the board element bounds to update, then verify camera/grid behavior using browser coordinates.

For selected combatants on phone-sized mobile web, use the compact horizontal HUD even in portrait: miniature log on the left, portrait and status beside it, combat controls aligned right, and no AP/HP readout. Preserve native portrait and unrelated portrait layouts.

**Why:** The earlier horizontal HUD redesign was only activated in landscape, leaving the selected phone-portrait HUD with the old AP/HP display and icon-only log control.

**How to apply:** Activate the horizontal selected-character layout for narrow mobile-web floating HUDs as well as landscape. Keep native portrait and unselected floating-log layouts unchanged.

On phone-sized mobile web screens, keep the map as the backdrop: the combat log floats independently at bottom-left and selected-character controls float near bottom-center. Keep the header flush to the browser viewport and align its action buttons.

**Why:** Reserving a full-width dock row shrinks the map, while a fixed header offset duplicates browser chrome on phone viewports.

**How to apply:** Gate the overlay layout to mobile web phone-sized viewports, use safe-area insets only when present, and leave desktop and native layouts unchanged.

For Expo GL on web, observe container resizes and explicitly update the canvas CSS and backing dimensions using React Native's pixel ratio before syncing the renderer viewport. Polling the GL buffer alone is insufficient if the canvas itself remains at its old size.

**Why:** Browser testing showed the container changing from 1280×836 to 400×736 while the canvas and drawing buffer remained at 1280×836; resizing the canvas and viewport restored full-canvas rendering.

**How to apply:** Keep a canvas-container ResizeObserver and window-resize fallback, then verify the backing buffer and WebGL viewport match after orientation changes.

For 3D fit-camera browser assertions, use the rendered map canvas dimensions rather than the full browser window; headers and HUD areas can make the actual map viewport shorter.

**Why:** The fit distance is calculated from the tactical canvas aspect ratio, so using browser-window dimensions produces incorrect expected zoom values even when the battlefield is correctly framed.

**How to apply:** Measure the map canvas after its layout settles and use its width and height for projection, fit-distance, and resize assertions.
