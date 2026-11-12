---
name: Fallout PnP combat modal layering
description: React Native Web modal stacking behavior in the combat visualizer.
---

When a combat picker must overlay the visualizer, mount its modal subtree only while it is visible, even if the picker component itself is hoisted outside the visualizer. Clear action-picker state when the visualizer closes so a hidden picker cannot appear over the calculator.

**Why:** Source-level sibling order alone did not prevent a previously mounted hidden modal from ending up behind the full-screen visualizer on React Native Web.

**How to apply:** For combat picker overlays, combine conditional modal rendering with root-level placement after the visualizer; verify the interactive browser flow, not only the JSX order. Browser bounds and hit-testing checks must wait for the modal's entrance animation to finish before asserting its final position.
