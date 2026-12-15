---
name: Fallout PnP addiction tracking
description: The per-chem withdrawal/recovery model and stage-first cause assignment.
---

Track dependency, withdrawal, and recovery independently for each chem. Addiction checks create a no-penalty dependency stage; withdrawal penalties begin only after the chem supply runs out. Users choose the status stage first; an unassigned status remains visible until a chem cause is attached. Multiple causes are represented as distinct per-chem entries, not collapsed into one shared status.

**Why:** The user chose per-chem tracking and requested selecting the status before assigning its cause. The manual separates addiction from withdrawal, which begins when a character cannot get more of the drug.

**How to apply:** Preserve one addiction entry per chem, allow cause assignment from the visible status card, and keep each chem’s stage independently editable. An automatic addiction roll records dependency without immediately applying withdrawal penalties.
