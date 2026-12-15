---
name: Fallout PnP custom perk conditions
description: Semantics for perk eligibility, attacker/defender triggers, and derived combat-state tags.
---

Custom perk race eligibility (`requiresRaceTags`) controls who may acquire the perk. Attacker/defender conditions are runtime gates for when its effects apply; keep both concepts available because either may be useful independently.

Defender race, gear, condition, position, unconsciousness, active chem, and ongoing hazard checks should read canonical character state (`raceTags`, equipped IDs, `conditions`, `position`, `isKnockedOut`, active effects, and area effects) rather than storing duplicate status flags. A chem's stable profile identifier can serve as its default chem-specific tag; optional tags extend that classification.

**Why:** Duplicated state can become stale when combat changes a character's position or effects, while eligibility and combat triggers answer different rules questions.

**How to apply:** When extending custom perk conditions, use the shared condition matcher and pass the current attack target plus its resolved gear into the combat calculation.

Campaign-defined status conditions use opaque stable IDs and must match the character's saved status ID exactly. Display-name edits do not change those IDs; built-in and legacy status values can retain normalized matching.

**Why:** Normalizing custom IDs can merge distinct IDs that differ only by case or punctuation, making a saved perk react to the wrong status.

**How to apply:** Branch custom status matching by its `custom-status-` ID prefix and compare against `Character.conditions` directly.

On web, the defender chem condition menu can remain expanded while switching between creating and editing perks in the same manager. Browser tests should inspect/wait for the option state before toggling the menu.

**Why:** Repeatedly clicking a toggle after the form changes may close an already-open menu and make a valid saved condition appear missing.

**How to apply:** In browser tests that edit a perk after opening its condition picker, verify the target option directly before clicking it; only toggle the picker when its current state is known.

Perk builder: condition groups combine with AND by default; `conditions.matchMode: 'any'` is the opt-in OR across groups (values inside a group are always any-of). The editor groups fields as Requirements → Trigger → Effects, and saving scopes conditions to the chosen trigger card so hidden values never gate a perk.

**Why:** flat AND/OR dropdowns confused GMs; legacy perks without `matchMode` must keep AND behavior.

**How to apply:** new condition groups must be added to `customRuleConditionMatches` as a `group(...)` entry and to the trigger key lists in `customPerkBuilder.ts`.
