---
name: Expo Metro memory budget
description: Avoid OOM kills when cold-bundling the Fallout PnP web app in this Replit workspace.
---

Keep Metro's `maxWorkers` at one for the Fallout PnP Expo artifact.

**Why:** Cold web bundles use substantial memory in both the Expo process and Metro transformer workers. The workspace has an 8 GiB cgroup limit, and its default CPU-based worker count has coincided with transformer `SIGKILL` failures.

**How to apply:** Preserve the one-worker cap in `metro.config.js`. After changes to Metro configuration, restart the artifact workflow and verify both `/status` and `/` return successfully.
