---
name: Campaign equipment tag identity
description: Stable ID, rename, retirement, and persistence semantics for campaign weapon and armor tags.
---

Campaign equipment tag IDs are reference identities shared by equipment, weapon mods, and perk conditions. Renaming changes only the displayed label; it must not regenerate the ID. Retiring a definition keeps its ID and label as a campaign tombstone. Hide retired tags from new choices, but include them for existing selections so users can still remove those references. A restored tag becomes available for new selections again. Preserve retirement state through campaign saves and portable exports. Custom weapons, armor, weapon mods, and perk conditions snapshot selected tag labels, so references remain readable if a definition is absent; refresh snapshots from live definitions and drop labels when their reference is deselected.

**Why:** Replacing IDs or deleting definitions breaks existing rule references and can lose the label needed to explain those references.

**How to apply:** Keep IDs authoritative and treat `retired` as availability, not as a change to how references match. Preserve reference-level labels through campaign saves and portable exports as a fallback for missing definitions. Editors should show selected retired or orphaned tags by the retained label and mark them as retired.
