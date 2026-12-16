---
name: Floating calculator mouse gestures
description: Pointer listener cleanup for moving and resizing the floating combat calculator.
---

Register drag and resize move/release listeners in the capture phase. The floating window deliberately stops pointer events from bubbling into the battlefield, which also blocks bubble-phase listeners on `window`.

**Why:** a release inside the floating calculator could be stopped at its root, leaving the active gesture and cursor movement stuck.

**How to apply:** match pointer IDs, stop when the mouse reports no pressed buttons, and clean up on pointer release/cancel, lost capture, mouseup, window blur/pagehide, document visibility loss, and unmount.
