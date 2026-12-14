---
name: Fallout PnP portable imports
description: Safety and portability rules for campaign bundles containing embedded character portraits.
---

Portable campaign imports must validate the complete stable campaign structure and unique IDs before writing portrait files or replacing app state. Remove every imported portrait URI first; only a validated embedded asset matched by character or custom vehicle ID may add a portrait back. Restore campaign portraits independently: if one asset fails to materialize, leave that portrait unset, count and report the failure, and continue restoring other portraits. Campaign replacement may commit with partial portraits when the caller explicitly enables partial restoration; persist the normalized imported state successfully before publishing it as the active campaign. If the commit fails, clean up the isolated import session.

**Why:** Device-local, blob, and remote URIs are not portable and can become dead references or unexpected network requests. Shallow validation can replace a valid campaign with structurally unusable data. A corrupt optional portrait should not discard valid campaign data or other restored images, while a failed campaign save must not make an unsaved replacement appear active.

**How to apply:** Keep portrait MIME/base64 and size limits at the parse boundary, restore assets sequentially into isolated storage, and let each campaign-import caller explicitly choose whether portrait failures block the commit. When partial restoration is allowed, preserve successful portraits and report the failed count. Persist before switching active state, and preserve legacy raw JSON compatibility separately from the versioned bundle path. For legacy-only checks, validate the specific unsafe field rather than imposing the complete portable character schema. For optional embedded artwork such as board icons, discard only the malformed artwork and retain otherwise valid campaign data and assets.

Before replacing the active campaign, show the validated campaign name and key counts, then require explicit confirmation before restoring portraits or persisting state. Cancel must leave both active state and storage unchanged.

**Why:** A replacement is destructive to unsaved campaign work, and users need to identify the selected file before any imported assets or campaign data are written.

**How to apply:** Parse and validate first, but defer portrait materialization and the campaign commit until confirmation. Apply this to direct file imports and saved-campaign loads.

Individual character and equipment imports preserve exported IDs. Reject collisions with built-in equipment IDs; for custom-record collisions, require an explicit replace, keep-existing, or cancel choice before mutating state.

**Why:** Stable IDs preserve character loadout references, while silent replacement can overwrite campaign-specific custom gear or characters.

**How to apply:** Add non-conflicting linked equipment automatically. Apply one conflict choice consistently to matching character and equipment records, and never materialize an imported portrait when the character itself is being skipped.

Character-specific board artwork and 3D miniature settings belong to the character record, not only to a placed token. Portable campaign and character transfers must retain those fields so removing or moving a token does not lose its appearance.

**Why:** Board tokens are map placement state and may be deleted or recreated; the character's appearance should remain stable across board changes.

**How to apply:** Save board appearance edits on the character, render them over legacy token-local data, and validate them when importing portable records.