# Atomic Tabletop VTT

Atomic Tabletop VTT is an unofficial fan-made virtual tabletop compatible with
Fallout PnP 2.0. Use pnpm from the repository root and preserve package boundaries.

## Monorepo layout

- `artifacts/fallout-pnp/` — Expo Router client for web and native platforms.
- `artifacts/api-server/` — shared Express API used for optional hosted services.
- `lib/api-spec/`, `lib/api-client-react/`, and `lib/api-zod/` — API contract,
  generated client hooks, and schemas.
- `lib/db/` — shared Drizzle database package.

## Commands

- `pnpm --filter @workspace/fallout-pnp run validate` — typecheck, rule tests,
  CI-output tests, and Expo compatibility checks.
- `pnpm --filter @workspace/fallout-pnp run export:web` — export the web app to
  `artifacts/fallout-pnp/dist/`.
- `pnpm --filter @workspace/api-server run dev` — run the shared API locally.

The web export copies static files from `artifacts/fallout-pnp/public/`, including
the terms and privacy pages. The root `wrangler.jsonc` points Cloudflare Workers
static asset deployment at the generated `artifacts/fallout-pnp/dist/` directory.
Cloudflare currently limits each static asset file to 25 MiB; keep individual
files below that limit. Re-export before deploying after app changes.

## Themes

- Default `western` theme: Amber, based on Fallout: New Vegas.
- `eastern` theme: Green, based on Fallout 3.

## Architecture

- Campaign snapshots persist on the client: IndexedDB on web, with
  AsyncStorage/platform-storage compatibility and migration paths.
- Campaign time advances through the shared `advanceCampaignTime` action and
  resolves scheduled campaign-time effects from client-side campaign state.
- The tactical board supports both Grid Snap and Free Movement; obstacle
  `blocksMovement` and `climbable` settings govern collision and elevation.
- P2P multiplayer state and transport are coordinated in
  `artifacts/fallout-pnp/context/MultiplayerContext.tsx` and
  `artifacts/fallout-pnp/data/multiplayerSync.ts`; UTF-8 packets must stay at or
  below 12,000 bytes. This is not a server-backed campaign database.
- Discord Activity integration uses `@discord/embedded-app-sdk` from
  `MultiplayerContext.tsx`.
- Cloudflare Workers serves the static web export. The separate Express API is
  optional and is skipped on `workers.dev`; map imports use a public CORS proxy
  fallback. The seven built-in Vault Radio recordings are bundled locally and
  must play without that API.

## FO3/FNV real-data calibration

Unskinned meshes such as hair, eyes, teeth, and weapons render properly. Skinned
outfits and face meshes—including `headhuman.nif` and ARMO/ARMA outfits—still
need verification against real FO3/FNV archives on disk. Do not treat synthetic
fixtures as real-archive validation. Check `NiSkinPartition` embedded triangle
and strip lists, especially cases where `NiTriShapeData.numTriangles` is `0`
and the actual triangles live in skin-partition blocks. Also verify
`BSShaderPPLightingProperty` and FaceGen material flags, plugin FormID remapping,
and CELL / WRLD / REFR loading for interiors and exterior worldspaces. Test
against local Steam `Data/` directories when available.
