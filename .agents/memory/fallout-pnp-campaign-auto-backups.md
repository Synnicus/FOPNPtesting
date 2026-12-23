---
name: Campaign auto-backups
description: Local recovery snapshot identity and storage boundary for campaign state.
---

Keep campaign recovery history separate from the primary campaign snapshot database and key it by a persisted device-local campaign identity. Exclude that identity from portable campaign JSON so exports and imports keep their existing format; a campaign file imported onto a device receives its own local identity.

**Why:** The app has no stable campaign ID in its portable format, campaign names can change or collide, and bumping the existing IndexedDB version can break test clients that open it at version 1.

**How to apply:** Preserve identity across normal campaign saves and recovery restores, generate a new one when a portable campaign is imported, and keep recovery data local rather than adding it to campaign bundles.
