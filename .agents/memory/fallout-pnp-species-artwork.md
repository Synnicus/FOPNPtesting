---
name: Bestiary species artwork
description: How to keep new species-specific standees and character-card silhouettes visually consistent.
---

Create each species standee as a distinct silhouette, then derive its negative card-background silhouette from the same alpha mask rather than generating a second independent image.

**Why:** A shared source mask keeps character-card artwork and combat-board standees aligned while matching the app's compact monochrome fallback-art style.

**How to apply:** When adding default artwork for a built-in bestiary identity tag, bundle both the transparent standee and its inverse card background, and map both to that same tag.
