---
name: ElevenLabs generation concurrency
description: Rate-limit guidance for generating combat sound effects through the connected ElevenLabs integration.
---

Keep no more than four sound-generation requests in flight at once. Larger concurrent batches can receive HTTP 429 responses.

**Why:** A six-request generation batch exceeded the integration's accepted concurrency; retrying only the failed clip succeeded.

**How to apply:** Batch large sound-generation jobs in groups of up to four concurrent requests, and retry only failed items with backoff.
