---
name: Multiplayer campaign replica delivery
description: Reliable host-to-player campaign replica delivery across late joins, reloads, and large campaign copies
---

Trystero shared state defaults to 16 KB and allows at most 64 KB per value. The host-to-player campaign replica can exceed either limit, and a rejected state update can leave players waiting while smaller session summaries continue to arrive. Keep shared state for small replicas, but deliver the canonical current replica through an explicit player request and bounded chunks; have players retry until they validate and receive the complete copy.

**Why:** late-join state synchronization alone is not sufficient when a shared-state value exceeds its configured byte limit, and swallowed set failures look like a multiplayer desync.

**How to apply:** keep the campaign-replica status visible while diagnosing; use bounded authenticated chunks for larger copies and verify the complete payload before switching the player to GM-matching screens. Do not infer successful delivery from a connected peer or an updated session summary.
