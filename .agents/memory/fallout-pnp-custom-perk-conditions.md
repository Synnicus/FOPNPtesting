---
name: Fallout PnP custom perk conditions
description: Semantics for perk eligibility, attacker/defender triggers, and derived combat-state tags.
---

Custom perk race eligibility (`requiresRaceTags`) controls who may acquire the perk. Attacker/defender conditions are runtime gates for when its effects apply; keep both concepts available because either may be useful independently.

Defender race, gear, condition, position, unconsciousness, active chem, and ongoing hazard checks should read canonical character state (`raceTags`, equipped IDs, `conditions`, `position`, `isKnockedOut`, active effects, and area effects) rather than storing duplicate status flags. A chem's stable profile identifier can serve as its default chem-specific tag; optional tags extend that classification.

**Why:** Duplicated state can become stale when combat changes a character's position or effects, while eligibility and combat triggers answer different rules questions.

**How to apply:** When extending custom perk conditions, use the shared condition matcher and pass the current attack target plus its resolved gear into the combat calculation.
