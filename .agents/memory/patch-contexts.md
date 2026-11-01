---
name: Structured patch contexts
description: Apply precise edits to multiple distant regions with the workspace patch tool.
---

For edits in multiple distant regions, use separate `@@` context anchors with unchanged nearby text. Never prefix an `@@` anchor with `+` or `-`; that makes it added or removed file content rather than a separator.

**Why:** A localization catalog was briefly made invalid when patch anchors were interpreted as literal JSON lines.

**How to apply:** Keep each hunk anchored to nearby source text, then verify structured files parse and run their relevant tests.
