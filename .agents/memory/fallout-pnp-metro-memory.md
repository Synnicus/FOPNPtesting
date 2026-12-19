---
name: Expo Metro memory budget
description: Avoid OOM kills when cold-bundling the Fallout PnP web app in this Replit workspace.
---

Keep Metro's `maxWorkers` at one for the Fallout PnP Expo artifact.

**Why:** Cold web bundles use substantial memory in both the Expo process and Metro transformer workers. The workspace has an 8 GiB cgroup limit, and its default CPU-based worker count has coincided with transformer `SIGKILL` failures.

The Expo dev process may also hit Node's default ~2 GiB old-space limit during a cold web bundle even with one Metro worker. A 4 GiB old-space cap allowed the full bundle to finish in this workspace.

**How to apply:** Preserve the one-worker cap in `metro.config.js`. If startup logs show a Node heap OOM during cold web bundling, set the dev process heap to 4 GiB, restart the artifact workflow, and verify the app root loads. First cold browser requests can take longer than 30 seconds while Metro compiles.
