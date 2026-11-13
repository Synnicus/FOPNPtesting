---
name: GM mine and trap placement
description: Separate tactical-board device placement from a character spending AP to lay a mine or trap.
---

Mine and trap placement from the Combat Visualizer is a GM action: it does not require a selected character, does not charge character AP, and has no character owner. The GM still confirms whether the Traps check succeeds before a device is staged for placement; the device is saved only after placement is confirmed. The calculator's character action remains character-owned and costs its normal AP on either outcome. After a successful character check, canceling the staged placement leaves the AP spent but creates no device.

**Why:** The user wants mines and traps placed from the board menu to count as GM placement rather than an action by whichever character happens to be selected. Character AP is committed for the Traps-check attempt, not for the later board-position confirmation.

**How to apply:** Keep the two placement paths distinct. Use a non-character owner for board-menu devices, preserve their manually confirmed success/failure flow, and do not alter the AP or owner behavior of the character-driven Lay Mine action. Stage successful devices as movable previews and persist them only on placement confirmation. Browser coverage of character Lay Mine must use the real calculator action menu; the isolated visualizer fixture exercises the GM-owned path and cannot validate character AP spending.

Treat the `gm-placement:` owner marker as permanently non-character-owned during perk resolution, including if a campaign character happens to share that ID. Triggered board devices must use the shared owner resolver rather than falling back to the currently selected combatant.

**Why:** GM-placed devices have no setter, so a selected combatant's Demolition Expert must not change their blast damage or timing.

**How to apply:** Keep GM ownership distinct from character setter IDs and test the triggered area attack with an expert character present.

## Arming state

GM-placed devices and devices placed after a successful character Traps check start armed. A character who fails the Traps check still places the device, but it starts disarmed; it can later be armed or disarmed from the selected-device controls. A triggered device is spent and cannot be rearmed.

**Why:** The user specified that failed character placement leaves a disarmed device, while GM placement and successful character placement produce armed devices.

**How to apply:** Keep the skill outcome separate from placement confirmation: character failures still stage a placement preview, but persist `disarmed`; GM failures continue to place nothing, and any placed GM device is armed. Only armed devices can detonate.
