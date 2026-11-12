---
name: Browser tactical token taps
description: Reliable screen-coordinate selection of combatants on the 2D tactical board in browser tests.
---

For 2D tactical-board browser tests, derive the map tap from the center of the token's rendered portrait/base geometry. Do not tap the token group's transform origin or the first arbitrary path: that can land on the facing arrow rather than the selectable token.

**Why:** React Native Web's SVG group transform origin is not necessarily the combatant's map position, and a character's first path may be its facing indicator. Those taps can hit empty ground and deselect instead of selecting the expected combatant.

**How to apply:** Locate the token's centered circle geometry (or central vehicle body when no circle is available), transform its local center through `getScreenCTM()`, and dispatch a browser mouse tap there. Assert the selected combatant name changed before treating a popup closure as a type-switch pass.
