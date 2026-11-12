---
name: Obstacle gesture browser tests
description: Reliable browser checks for obstacle editing and map taps on short landscape viewports.
---

For screen-based obstacle tests, project board-cell taps onto the ground plane because 3D picking resolves the board cell from the floor intersection, even when art is raised. Choose affected cells by checking candidate points against every visible overlay; on phone layouts, nearby cells may all sit under the editor or floating HUD. In short landscape views, assert the editor stays inside the viewport, can scroll to affected-hex controls, and does not cover camera controls.

**Why:** Raised artwork and compact landscape overlays can make a visually plausible tap land on a different board cell or make every neighboring hex unreachable.

**How to apply:** Use current camera geometry, target the floor for cell-based taps, and search outward for an unobscured map point rather than assuming the nearest hex is available.
