---
name: Browser multitouch tests
description: Chromium CDP touch-event behavior that affects browser tests for the 3D board.
---

When dispatching a multi-touch gesture through Chromium CDP, do not assume a `touchMove` at the same coordinates as `touchStart` will reach the page. Move both contacts symmetrically to a distinct baseline before changing their separation.

**Why:** Chromium may omit an unchanged touch move, leaving the app to interpret the first actual movement only as pinch initialization rather than a zoom update.

**How to apply:** For fixed-midpoint pinch tests, introduce a tiny opposite offset to the initial contacts, then move both back to the intended starting distance before expanding or contracting them. Assert real `touchstart`, `touchmove`, and `touchend` events reached the board.
