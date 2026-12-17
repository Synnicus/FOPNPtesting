---
name: Node test imports
description: Import path constraints for the app's direct Node TypeScript test runner.
---

Direct `node:test` runs using Node's TypeScript stripping do not resolve the app's `@/` aliases. Tests that import a module with those aliases fail before reaching assertions.

**Why:** The configured rules test command runs data tests directly in Node without the app's bundler or alias resolver.

**How to apply:** Keep pure data modules used by direct tests on relative imports, or isolate the tested logic from modules that import application aliases.

Direct Node tests also cannot import the app localization module as-is because its JSON imports omit Node's required `type: "json"` import attribute.

**Why:** The app bundler accepts the existing JSON import syntax, but Node's direct TypeScript test runner enforces ESM JSON import attributes before tests execute.

**How to apply:** Test localization data without importing that bundled module directly, or isolate the tested translation logic from its JSON-loading layer.

Relative imports from a tested TypeScript data module should include the `.ts` extension when they must run directly under Node's type stripping.

**Why:** Node's ESM resolver does not apply the extensionless resolution behavior used by the app bundler.

**How to apply:** Keep imports between directly tested data modules relative and explicit, including the `.ts` extension.

When a directly tested TypeScript module passes a URL to `node:fs` or `node:url`, use the URL class imported from `node:url` instead of the DOM global URL type.

**Why:** This workspace's DOM and Node URL declarations can be structurally incompatible even though both are named `URL`.

**How to apply:** Import `URL as NodeURL` from `node:url` for file-URL construction in app tests.

Runtime-transpiled React test harnesses must target modern JavaScript.

**Why:** TypeScript's default ES5 target turned spreads of Map iterators into empty arrays in the test harness, falsely erasing carried inventory even though the app's normal bundler handled it correctly.

**How to apply:** set an explicit ES2022-or-newer target in test `transpileModule` hooks; do not change production inventory logic to compensate for a harness-only transpilation defect.

Node loader-hook tests that expose stub modules through a synthetic URL such as `test:` cannot resolve package imports relative to that URL.

**Why:** The synthetic scheme has no package-resolution base, so an import like `react` fails before the stub runs.

**How to apply:** For lightweight component harnesses, expose already-loaded dependencies through a temporary global and have the synthetic module read that value; keep regular imports in file-backed modules.
