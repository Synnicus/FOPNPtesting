---
name: Multiplayer campaign replica delivery
description: Reliable host-to-player campaign replica delivery across late joins, reloads, and large campaign copies
---

Trystero shared state defaults to 16 KB and allows at most 64 KB per value. The host-to-player campaign replica can exceed either limit, and a rejected state update can leave players waiting while smaller session summaries continue to arrive. Keep shared state for small replicas, but deliver the canonical current replica through an explicit player request and bounded chunks; have players retry until they validate and receive the complete copy.

**Why:** late-join state synchronization alone is not sufficient when a shared-state value exceeds its configured byte limit, and swallowed set failures look like a multiplayer desync.

**How to apply:** keep the campaign-replica status visible while diagnosing; use bounded authenticated chunks for larger copies and verify the complete payload before switching the player to campaign-backed screens. Do not infer successful delivery from a connected peer or an updated session summary.

A validated campaign copy is enough to enable the online player's combat calculator; tactical-board synchronization is a separate prerequisite for the visualizer. Player attacks send validated resource-spend, result, and damage intents to the GM host, which applies AP/ammunition, HP damage, radiation, and poison effects.

**Why:** the user chose host-applied player results, and requiring the visualizer's board copy blocked the calculator even when its campaign data was ready.

**How to apply:** gate calculator access and host action submission on campaign-copy readiness; gate visualizer use on both campaign and board readiness. Keep the GM host authoritative for shared combat state.

The GM roster may mark a player's campaign copy as received only after the player validates the complete replica and acknowledges it. A host push asks connected players to refresh; keep an existing valid copy active until its replacement arrives.

**Why:** sending P2P chunks does not prove the recipient assembled and validated the full campaign, and clearing a good copy during refresh would make the player fall back to local data.

**How to apply:** initialize connected peers as waiting, track received/error acknowledgements per player, and retain the last valid replica during a manual refresh.
