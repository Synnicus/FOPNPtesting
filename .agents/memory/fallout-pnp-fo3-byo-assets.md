---
name: FO3/FNV BYO game assets
description: Experimental local game-asset 3D standees; decisions and unverified areas
---
Game files are never bundled or uploaded; only the folder handle persists (IndexedDB). Everything is gated by the campaign toggle and falls back to 2D on any failure. Character artwork can set `styleOverride` to keep its custom 2D sprite visible instead of the local FO3/FNV figure.
RACE model paths are indexed by head/body section and male/female markers. Resolve worn models from gender-specific ARMO/ARMA biped paths and optional ARMO BIPL → FLST → ARMA references; multiplayer state should carry form IDs and gender, never local paths.
**Why:** the user's BYO-files requirement; custom 2D artwork must remain an explicit choice even when a device has local FO3/FNV assets. No real game data was available to verify.
**How to apply:** follow the public Gamebryo `skin root × bone pose × skin-to-bone` equation and rebind after final figure transforms; validate against actual user-provided FO3/FNV assets because the workspace has no game archives. Building/object import and native desktop scanning are not implemented.
