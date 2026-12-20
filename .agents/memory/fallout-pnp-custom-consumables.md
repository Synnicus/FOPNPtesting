---
name: Custom consumable mechanics
description: Custom consumables now have an optional programmatic `mechanics` block; what is and is not automated
---
Custom consumables may carry `mechanics` (instant HP/RAD/poison/AP, two timed stages, drunk flag, addiction chance/recovery/withdrawal). Resolved by `data/customConsumableEffects.ts` through the same effect/addiction/condition paths as built-in chems. `effectText` stays GM notes.

**Why:** the user explicitly asked for automation (earlier rule was descriptive-only).
**How to apply:** SPECIAL, AC, AP, DR, Sequence, resist and healing-rate mods and SPECIAL withdrawal are automatic. Skill, DT and carry-weight mods are stored on effects but not yet consumed by the sheet. Poison and non-SPECIAL withdrawal are log-only. Stage progression is manual (NEXT STAGE); durations are informational. Custom chem-picker items don't yet run mechanics outside `handleUseCarriedItem`.
