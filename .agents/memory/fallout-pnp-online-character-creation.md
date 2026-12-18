---
name: Online player character creation
description: The selected assignment behavior for characters created by online players.
---

When an online player has no assigned character, they may create a character from the full Character Editor. The GM host validates, creates, and assigns that character to the player immediately. The player cannot create another character while assigned.

**Why:** The user chose immediate creation and assignment rather than waiting for GM approval.

**How to apply:** Preserve host-side validation and the single-assigned-character rule when changing multiplayer character creation.

An unassigned online player may choose any unassigned active player character when player restrictions are off; the GM host validates and applies the assignment. When restrictions are on, the player sends a private assignment request to the GM instead.

**Why:** the user requested direct self-assignment for open sessions and a DM-mediated request when restrictions apply.

**How to apply:** keep character availability and single-player ownership checks authoritative on the host; never let a restricted client assign itself directly.
