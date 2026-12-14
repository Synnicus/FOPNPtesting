---
name: Custom ammunition lifecycle
description: Loaded-magazine behavior when custom ammunition definitions are edited or deleted.
---

Editing a custom ammunition definition keeps its stable ID, so loaded magazines immediately use the edited combat effects without changing their round count. Deleting a custom ammunition definition instead discards all rounds loaded with that type. The deletion confirmation reports the loaded and carried reserve round counts before the change. Orphaned saved selections also discard loaded rounds before normalizing to a compatible ammunition type.

**Why:** an edit intentionally changes what an existing custom round does, while deletion must never silently convert rounds to another type's damage, protection modifiers, or special effects.

**How to apply:** preserve the ID when editing; discard loaded counts when deleting or when a saved ID no longer resolves to the same type.
