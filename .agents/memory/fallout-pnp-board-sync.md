---
name: Multiplayer board sync
description: Live tactical-board sync design (full view on join, deltas, events, chunked image streaming) and its limits
---
Players receive the GM's active board as a public view: stored characters' tokens removed, every image replaced by a content-addressed `asset:<hash>-<length>` ref, 3D models and any non-image `data:` string dropped. Images stream from the host in 12k-char chunks and are accepted only if requested, size-matched, hash-matched and valid images.

**Why:** the earlier snapshot deliberately excluded portrait/model assets; the user then asked for p2p asset streaming, so only user-authored images are shared. FO3/FNV game files must never be streamed to peers (copyright, BYO files).

**How to apply:** sequence gaps trigger a player resync request; animation events are derived on the host from state diffs (move/attack/damage/heal/stance). The player view is a 2D read-only board; background is stretched to the grid, not tiled. Images are sourced from the host only, not relayed between players. Untested against real browsers with multiple peers.

When a player has the full campaign copy, use the host's latest public board-character vitals for map rendering instead of assuming the campaign replica is current.

**Why:** The full replica channel can skip subsequent updates when a campaign exceeds its shared-state size limit, while the sequenced board channel continues to carry live HP/AP deltas.

**How to apply:** Merge the host's current HP, max HP, AP, position, knockout, and vehicle state onto the player's local character records for the tactical board. Preserve private sheet and inventory data from the local campaign copy.
