---
name: Fallout PnP inventory and ammunition
description: Durable rules for carried inventory, ammunition reserve counts, weight, and NPC provisioning.
---

Reserve ammunition is always stored as individual rounds, never as boxes. Ammunition weight is a campaign gameplay option that defaults off. When enabled, edit box weight and rounds per box in Equipment > Ammo; carried round weight is box weight divided by rounds per box. The manual's Vol field gives rounds per box but does not specify package pounds, so use rounded estimates until a campaign sets its own.

When Automatic Inventory Tracking is enabled, preserve existing loaded magazines and give player characters zero reserve rounds by default. Provision NPCs about ten turns of ammunition per ammo-using weapon, based on that weapon's strongest legal firing mode, and do not provision the same weapon repeatedly.

**Why:** the user chose box-based weight editing, an off-by-default campaign toggle, and individual-round inventory counts; the manual specifies package counts but not package weight.

**How to apply:** keep reserve counts in rounds in combat, consume rounds from inventory when reloading, and ignore ammo weight in carry totals whenever the campaign toggle is off.

Doctor's Bags are reusable and must not be consumed when used.

**Why:** the user explicitly requested that Doctor's Bags aren't consumed.

**How to apply:** under Automatic Inventory Tracking, require a carried bag but keep its quantity; do not extend this exception to medical kits or chems.

## Ammo type switching AP policy

The standard combat calculator's Change Ammo action costs the selected weapon's effective reload AP cost, charged only after a different ammo type is selected; canceling costs nothing. Tactical visualizer character controls and GM override menus remain free.

**Why:** the user explicitly distinguished AP-costed calculator ammo changes from the free visualizer and GM flows.

**How to apply:** keep the shared picker parameterized by cost mode, derive the cost from the selected weapon's reload modifiers, and spend AP only after a valid selection.
