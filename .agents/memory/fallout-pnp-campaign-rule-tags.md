---
name: Campaign equipment tag identity
description: Stable ID, rename, retirement, and persistence semantics for campaign weapon and armor tags.
---

Campaign equipment tag IDs are reference identities shared by equipment, weapon mods, and perk conditions. Renaming changes only the displayed label; it must not regenerate the ID. Retiring a definition keeps its ID and label as a campaign tombstone. Hide retired tags from new choices, but include them for existing selections so users can still remove those references. A restored tag becomes available for new selections again. Preserve retirement state through campaign saves and portable exports.

**Why:** Replacing IDs or deleting definitions breaks existing rule references and loses the label needed to explain those references.

**How to apply:** When editing campaign tag behavior, keep the ID authoritative and treat `retired` as definition availability, not as a change to how existing tag references match.
