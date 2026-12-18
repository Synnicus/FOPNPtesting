---
name: Combat visualizer popup layering
description: Keep critical-result tables visible above the combat visualizer attack sheet.
---

Combat-resolution sheets that must cover the combat visualizer should render in its own overlay stack, not as competing root-level modals. Smaller critical tables belong inside the attack-popup layer; full area-damage sheets use a full-screen visualizer overlay. Keep calculator-only presentations as regular modals.

**Why:** Nested React Native/Web modals can appear behind the combat visualizer or make their controls seem unresponsive. The visualizer's overlay stack is consistently above its board and controls.

**How to apply:** For future resolution flows that must cover visualizer controls, pass inline content through the visualizer popup contract and render it at the appropriate size within that layer. Crash-resolution sheets should use the inline layer while the visualizer is open and the root modal only when it is closed; never mount both presentations at once. Keep other root modals for calculator-only flows.

An attack popup opened from the combat visualizer remains visible after both hits and misses so players can read the result. A hit keeps the visible route to damage; aiming-cost mode must show the resolved attack instead of returning to its pre-roll AIM panel.

**Why:** New players need clear miss feedback, and successful attacks must not lose the damage step.

**How to apply:** Keep visualizer-originated attack rolls in the visualizer popup, display each resolved result there, and preserve the existing critical-confirmation-to-damage transition. Do not force this popup behavior on calculator-only rolls.

Choosing a target after a resolved shot resets that attack before the next aim. The visualizer popup's Confirm Results action is the explicit reset path: it clears the prior result and primes the popup for another attack. Once a result action starts, lock and dim the other attack-result buttons until that reset.

**Why:** Repeated targeting can select the same defender without changing its ID, so selection-change effects alone cannot clear stale results; simultaneous result actions can also overwrite each other.

**How to apply:** Reset when the visualizer reports a new aim, and after Confirm Results reopen the appropriate attack/AIM state. Keep this reset local to the visualizer flow; calculator-only controls retain their current behavior.

For inline sheets, account for the safe-area inset on the visualizer root: the root view is inset, so an absolute overlay using `top: 0` and `bottom: 0` can start below the viewport and extend past its bottom on mobile.

**Why:** A mobile browser regression found the AoE sheet's lower controls outside the screen even though it was mounted in the correct z-layer.

**How to apply:** When a visualizer sheet must fill the screen, compensate its inline overlay bounds for the root safe-area inset and verify the last controls with real pointer hits after scrolling.
