---
name: Persisted browser test fixtures
description: Browser regression fixtures that reload campaign state without resetting data under test.
---

Check persisted board fixtures independently from temporary test actors. If an actor was deliberately removed before reload, re-create only that actor; do not reseed the board when saved map data already exists.

**Why:** A route that treats a cleaned-up actor as proof the campaign is uninitialized can overwrite the saved map and hide or cause persistence regressions.

**How to apply:** On test-route startup, inspect the saved campaign for stable fixture IDs, preserve existing maps, and restore transient actors separately.
