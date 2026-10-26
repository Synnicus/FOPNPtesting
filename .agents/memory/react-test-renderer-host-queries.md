---
name: React test renderer host queries
description: Avoid duplicate matches when tests wrap native host elements in test components.
---

When a React test component forwards props to a host element, a prop query may match both the wrapper and the rendered host. Do not assume `findAllByProps` results correspond one-to-one with rendered host rows; use `findByProps` to confirm presence and assert uniqueness against the underlying data model.

**Why:** Native component stubs in renderer tests commonly add a wrapper layer, so repeated props can make a correct single UI row look duplicated in a test.

**How to apply:** When a renderer test reports extra prop matches, inspect the test stubs and assert item identity/count in the data, separately from verifying that the UI row is present.
