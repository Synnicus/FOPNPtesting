---
name: Tracked log fixtures
description: Avoid accidentally ignored test fixtures in the Replit workspace.
---

Use a trackable extension such as `.txt` for committed sample logs and log fixtures. This environment applies a global `*.log` ignore rule, so new `.log` fixtures may work locally while remaining absent from version control.

**Why:** A classifier test suite referenced `.log` fixtures that were not tracked because of the environment-wide ignore rule.

**How to apply:** Before relying on a new `.log` fixture, check `git check-ignore`; prefer `.txt` for repository fixtures.
