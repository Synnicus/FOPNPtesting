---
name: Combat visualizer popup layering
description: Keep critical-result tables visible above the combat visualizer attack sheet.
---

Critical-hit and critical-failure tables in the combat visualizer should render inside its attack-popup layer, not as separate root-level modals. Keep the calculator-only table presentation as a regular modal.

**Why:** The combat visualizer uses its own layered popup stack; resolution content needs to share that stack to stay above the attack controls.

**How to apply:** For future combat-roll flows that must cover visualizer controls, pass an inline overlay through the visualizer popup contract and keep the root modal limited to calculator mode.
