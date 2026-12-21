---
name: Multiplayer board sync
description: Live tactical-board sync design, content-addressed character artwork, and its limits
---
Players receive the GM's active board as a public view: stored characters' tokens removed; character images and user-authored GLB/STL character models are content-addressed and streamed in chunks no larger than 12 KB. A separate host-authored artwork snapshot hydrates these assets for every campaign character, including stored/off-board characters. Obstacle models and FO3/FNV game files are never streamed.

**Why:** the user now requires all peers to see custom character portraits, 2D sprites, and GLB/STL models while each player keeps their own locally chosen game files. Never stream FO3/FNV game archives or local extracted paths.

**How to apply:** sequence gaps trigger a player resync request; animation events are derived on the host from state diffs (move/attack/damage/heal/stance). The player view is a 2D read-only board; background is stretched to the grid, not tiled. Asset uploads are accepted only for the player's assigned character and then re-broadcast by the host.

When a player has the full campaign copy, use the host's latest public board-character vitals for map rendering instead of assuming the campaign replica is current.

**Why:** The full replica channel can skip subsequent updates when a campaign exceeds its shared-state size limit, while the sequenced board channel continues to carry live HP/AP deltas.

**How to apply:** Merge the host's current HP, max HP, AP, position, knockout, and vehicle state onto the player's local character records for the tactical board. Preserve private sheet and inventory data from the local campaign copy.
