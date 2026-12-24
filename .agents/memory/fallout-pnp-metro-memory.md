---
name: Expo Metro memory budget
description: Avoid OOM kills when cold-bundling the Fallout PnP web app in this Replit workspace.
---

Keep Metro's `maxWorkers` at one for the Fallout PnP Expo artifact.

**Why:** Cold web bundles use substantial memory in both the Expo process and Metro transformer workers. The workspace has an 8 GiB cgroup limit, and its default CPU-based worker count has coincided with transformer `SIGKILL` failures.

The Expo dev process may also hit Node's default ~2 GiB old-space limit during a cold web bundle even with one Metro worker. In this shared 8 GiB workspace, a 4 GiB dev heap cap plus other active processes caused cgroup OOM kills; a 3 GiB dev cap completed the cold web bundle. The standalone web export has previously needed a 4 GiB cap, so do not run it while Expo is active.

**How to apply:** Preserve the one-worker cap in `metro.config.js` and use a 3 GiB heap for the Expo dev workflow in this workspace. For a cold web export, stop the Expo artifact workflow, run the export with `NODE_OPTIONS=--max-old-space-size=4096`, then restart the workflow and confirm the dev URL responds. Cold browser requests may take longer than 30 seconds while Metro compiles; allow the first bundle to finish before retrying.
