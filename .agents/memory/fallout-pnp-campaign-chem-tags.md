---
name: Campaign chem tag retirement
description: Stable identity and saved-condition behavior for retired campaign chem tags.
---

Retire campaign chem tags instead of deleting them. Keep their IDs, labels, and chem assignments so existing perk conditions remain active and understandable; hide retired tags from new condition choices, but include them when editing a perk that already references one. Preserve a last-known label on the perk condition as a fallback when the tag definition is absent, and round-trip both retirement and label state in portable campaign exports.

**Why:** Removing a referenced definition can make a saved perk condition opaque or silently change which active chems satisfy it.

**How to apply:** When changing campaign chem-tag availability, preserve condition matching for existing references and expose a clear way to remove those references from the perk editor.
