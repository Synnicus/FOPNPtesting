---
name: Fallout PnP tutorial modal guidance
description: Keep tutorial controls usable when a modal step temporarily falls back to a target on the underlying screen.
---

When a tutorial step belongs to an open modal but its own target is temporarily unregistered, keep the guide panel on that modal's layer if the step has a fallback target. Do not draw the fallback highlight over unrelated modal contents; keep Next available above the dialog.

**Why:** A root-layer guide panel is covered by React Native Web's full-screen modal, making the tutorial's Next control inaccessible during a valid skip path.

**How to apply:** For App Tour steps with both a modal `layer` and `fallbackTarget`, render guidance on the modal layer until its requested target is registered or the step changes.
