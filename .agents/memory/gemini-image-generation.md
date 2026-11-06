---
name: Gemini image generation
description: The user's billing preference and provider constraint for generated images in this project.
---

Use the user's separately paid Gemini integration for image generation. Do not use the Replit AI Integrations proxy for image-generation calls.

**Why:** The user pays Gemini separately and explicitly asked to avoid spending Replit credits on image generation.

**How to apply:** Before generating images, verify the separately paid Gemini integration is available. If it is not visible, stop and ask for its integration name or connection status; do not fall back to the Replit proxy or ask the user to paste a key.
