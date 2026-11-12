---
name: Character-base browser fixture sequencing
description: Ordering constraints for model-manager preview checks and browser-only board mutations in the character-base fixture.
---

In character-base browser regression tests, complete model-manager preview checks before removing the selected combatant from the fixture board. The preview derives its selected token from current board state, so removing that actor early leaves the preview with a missing token.

**Why:** The preview flow timed out when a test removed its current target before opening the model manager.

**How to apply:** Keep add/update/remove interactions after any preview workflow that uses the same fixture character; use a separate fixture if those actions must happen earlier.
