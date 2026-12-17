---
name: GitHub push protection
description: How to prepare unpublished history when GitHub blocks a push for a committed credential.
---

GitHub push protection scans all commits reachable from the branch being pushed, not only the branch tip. Removing a credential only from the current file does not remove it from earlier commit snapshots.

**Why:** A push was rejected for a Google Cloud credential in an older `.replit` snapshot, even though later workspace state had changed.

**How to apply:** Compare outgoing commits with the remote base, remove the credential from every affected snapshot, move runtime credentials into Replit Secrets, verify secret existence without reading its value, and retry a normal push. Do not bypass push protection.
