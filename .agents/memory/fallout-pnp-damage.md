---
name: Fallout PnP Damage Formula
description: Damage calculation logic including DT/DR split and damage type system
---

## Damage Formula
`finalDmg = max(0, (baseDmg − DT) × (1 − DR/100))`
- DT (Damage Threshold) applied first as flat reduction
- DR (Damage Resistance) applied as percentage after DT
- Implemented in `applyProtection(rawDamage, dt, dr)` in `data/armor.ts`

## 5 Damage Types
`DamageType = 'normal' | 'laser' | 'fire' | 'plasma' | 'explosion'`
- Labels: N / L / F / P / E (exported as `DAMAGE_TYPE_LABELS` from types.ts)
- 'bio' removed in v4
- Fire: flamethrowers, venom, acid. Plasma: plasma weapons. Explosion: grenades/rockets.

## Armor Fields (per damage type)
- `dtNormal, dtLaser, dtFire, dtPlasma, dtExplosion` — flat threshold
- `drNormal, drLaser, drFire, drPlasma, drExplosion` — percentage resistance (0-90% cap)
- `acBonus` — added to character's base AC

## Field Mapping in index.tsx
```typescript
const dtFieldMap = { normal: 'dtNormal', laser: 'dtLaser', fire: 'dtFire', plasma: 'dtPlasma', explosion: 'dtExplosion' };
const drFieldMap = { normal: 'drNormal', laser: 'drLaser', fire: 'drFire', plasma: 'drPlasma', explosion: 'drExplosion' };
```

## Initiative/Round Tracker
Integrated into the combat screen (index.tsx) — no separate initiative tab.
- ROUNDS button in top right toggles the tracker panel
- `startCombat(entries)` sorts by initiative desc, sequence as tiebreaker
- `nextTurn()`: converts unspent AP → tempAC for current actor; auto-advances round when all acted
- `nextRound()`: resets all AP to max, clears tempAC

**Why:** DT-then-DR is the Fallout PnP rulebook formula. 'bio' was dropped as a damage type in v4.

Melee Damage (MD): manual table = `max(1, STR−5)` (STR 1-6→1, 7→2, 8→3…). Bonus HtH Damage perk (+2/rank) and trait bonuses (Heavy Handed +4, Domesticated −2) raise MD itself — add them inside the MD term only, never also via the generic perk-damage path (double-count risk).

Double-shot shotguns make two damage rolls from one hit roll (manual pp. 30–31). Legacy ammunition damage, including its printed flat `+N`, applies per roll; multiply both its dice and flat bonus by the barrel count.

**Why:** the manual defines a double-shot as two damage rolls, and ammunition contributes the firearm's damage for each shot.

**How to apply:** keep both detailed and streamlined combat on the shared ammo damage profile so each barrel receives one copy of legacy ammunition damage.
