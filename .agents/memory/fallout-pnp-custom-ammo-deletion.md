---
name: Custom ammunition deletion
description: Loaded-magazine behavior when a custom ammunition definition is deleted or orphaned.
---

Deleting a custom ammunition definition discards all rounds loaded with that type. The deletion confirmation reports the loaded and carried reserve round counts before the change. Orphaned saved selections also discard loaded rounds before normalizing to a compatible ammunition type.

**Why:** otherwise a deleted custom round could silently inherit a different round's damage, protection modifiers, or special effects.

**How to apply:** preserve this behavior in future deletion, import, and normalization changes; never keep loaded counts when their ammunition ID no longer resolves to that same type.
