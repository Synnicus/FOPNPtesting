---
name: Campaign chem tag retirement
description: Stable identity and saved-condition behavior for retired campaign chem tags.
---

Retire campaign chem tags instead of deleting them. Keep their IDs, labels, and chem assignments so existing perk conditions remain active and understandable; hide retired tags from new condition choices, but include them when editing a perk that already references one. Preserve last-known labels on both perk conditions and each tagged chem profile so missing definitions remain readable; retain stable IDs until a GM explicitly removes a stale reference. Round-trip retirement and fallback label state in portable campaign exports.

**Why:** Removing a referenced definition can make a saved perk condition opaque or silently change which active chems satisfy it; saved profile IDs also determine whether a custom chem matches its campaign group.

**How to apply:** When changing campaign chem-tag availability, preserve condition matching and readable profile names for existing references. Give the GM an explicit way to remove a missing profile ID from the tag editor.
