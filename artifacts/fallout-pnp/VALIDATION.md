# Fallout PnP validation

Run the complete app validation from the workspace root:

```sh
pnpm --filter @workspace/fallout-pnp run validate
```

This runs the TypeScript check, rules tests, Expo's SDK dependency check
(`CI=1 pnpm exec expo install --check`), and Expo Doctor. To run only the Expo
compatibility checks:

```sh
pnpm --filter @workspace/fallout-pnp run check:expo-compat
```

The compatibility checks are read-only: they report SDK version drift and do
not install, upgrade, or rewrite dependencies. Use a network connection that
can reach the npm package registry and Expo's metadata services. If the output
reports a timeout, DNS, proxy, or registry/service connection error, restore
network access and rerun the check; that is not evidence of an incompatible
package. A report naming a package with an unsupported version is an actual
compatibility finding. Review and update only the affected Expo SDK package
versions intentionally, then rerun validation.

The CI failure label is selected by
`scripts/classify-validation-output.mjs`, and its representative Expo network,
SDK compatibility, and unrelated validation output are covered by local fixture
tests:

```sh
pnpm --filter @workspace/fallout-pnp run test:ci-classification
```

When Expo changes its diagnostic wording, update the classifier and add or
adjust a fixture in `scripts/fixtures/` so the expected CI label remains tested.

GitHub Actions runs this same `validate` script for pull requests and pushes
that change the app or its shared workspace dependencies. Its failure summary
labels Expo network/service access errors separately from SDK compatibility
findings. Failures during the earlier dependency-install step are also
classified: registry or network access errors are labeled as service outages,
while lockfile and package-resolution failures retain a separate label.
Dependency installation uses `pnpm install --frozen-lockfile`; CI does not
update dependencies.
