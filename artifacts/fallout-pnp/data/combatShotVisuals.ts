import type { Weapon } from '@/context/types';
import type { BoardCell } from './tacticalBoard';

export type ProjectileKind = 'ballistic' | 'laser' | 'plasma';

export const PROJECTILE_COLORS: Record<ProjectileKind, string> = {
  ballistic: '#f4d23c',
  laser: '#ff3434',
  plasma: '#42d66b',
};

export interface BoardShotAnimation {
  id: string;
  attackerId: string;
  defenderId: string;
  from: BoardCell;
  to: BoardCell;
  kind: ProjectileKind;
  color: string;
  hit: boolean;
  startedAt: number;
  delayMs: number;
  travelMs: number;
  holdMs: number;
}

export interface ShotAnimationSample {
  visible: boolean;
  projectileVisible: boolean;
  beamVisible: boolean;
  progress: number;
  opacity: number;
  flashOpacity: number;
}

export interface BoardShotRenderFrame {
  id: string;
  kind: ProjectileKind;
  hit: boolean;
  projectileVisible: boolean;
  beamVisible: boolean;
  progress: number;
  opacity: number;
  flashOpacity: number;
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  end: { x: number; y: number; z: number };
  flashVisible?: boolean;
  flashMeshOpacity?: number;
  positionScreen?: { x: number; y: number };
  targetScreen?: { x: number; y: number };
}

const RANGED_GUN_CATEGORIES = new Set<Weapon['category']>(['smallGuns', 'bigGuns', 'energyWeapons']);
export const SHOT_FLASH_DURATION_MS = 200;
export const SHOT_MISS_FADE_MS = 130;
export const SHOT_TRACER_TAIL_CELLS = 0.4;
export const SHOT_MISS_OVERSHOOT_CELLS = 0.75;
export const CINEMATIC_ATTACKER_HOLD_MS = 2_000;
export const CINEMATIC_BURST_SPACING_MS = 120;
export const CINEMATIC_BURST_FIRST_SHOT_GAP_MS = 150;

/** Retimes only the board visuals; attack rolls, damage, and AP remain unchanged. */
export function createCinematicShotAnimations(
  shots: readonly BoardShotAnimation[],
  startedAt: number,
): BoardShotAnimation[] {
  if (!shots.length) return [];
  const first = shots[0];
  const trackedTravelMs = first.kind === 'plasma' ? 1_850 : first.kind === 'laser' ? 1_250 : 1_500;
  return shots.map((shot, index) => {
    if (index === 0) {
      return {
        ...shot,
        startedAt,
        delayMs: CINEMATIC_ATTACKER_HOLD_MS,
        travelMs: trackedTravelMs,
      };
    }
    return {
      ...shot,
      startedAt,
      delayMs: CINEMATIC_ATTACKER_HOLD_MS
        + trackedTravelMs
        + CINEMATIC_BURST_FIRST_SHOT_GAP_MS
        + (index - 1) * CINEMATIC_BURST_SPACING_MS,
      travelMs: Math.max(340, Math.round(shot.travelMs * 1.8)),
    };
  });
}

export function projectileKindForWeapon(
  weapon: Pick<Weapon, 'category' | 'damageType'> & { tags?: readonly string[] } | null | undefined,
): ProjectileKind | null {
  if (!weapon || !RANGED_GUN_CATEGORIES.has(weapon.category)) return null;
  const tags = (weapon.tags ?? []).map(tag => tag.toLowerCase());
  if (weapon.damageType === 'laser' || tags.some(tag => tag.includes('laser'))) return 'laser';
  if (weapon.damageType === 'plasma' || tags.some(tag => tag.includes('plasma'))) return 'plasma';
  return 'ballistic';
}

export function createBoardShotAnimations(input: {
  id: string;
  attackerId: string;
  defenderId: string;
  from: BoardCell;
  to: BoardCell;
  weapon: Pick<Weapon, 'category' | 'damageType'> & { tags?: readonly string[] } | null | undefined;
  hits: readonly boolean[];
  startedAt: number;
}): BoardShotAnimation[] {
  const kind = projectileKindForWeapon(input.weapon);
  if (!kind) return [];
  const travelMs = kind === 'plasma' ? 320 : kind === 'laser' ? 140 : 190;
  const holdMs = kind === 'laser' ? 1_000 : 0;
  return input.hits.map((hit, index) => ({
    id: `${input.id}-${index}`,
    attackerId: input.attackerId,
    defenderId: input.defenderId,
    from: { ...input.from },
    to: { ...input.to },
    kind,
    color: PROJECTILE_COLORS[kind],
    hit,
    startedAt: input.startedAt,
    delayMs: index * 70,
    travelMs,
    holdMs: hit ? holdMs : 0,
  }));
}

export function shotAnimationDurationMs(shots: readonly BoardShotAnimation[]): number {
  return shots.reduce((max, shot) => {
    const hold = shot.kind === 'laser' && shot.hit ? shot.holdMs : 0;
    const afterTravel = Math.max(
      hold + SHOT_MISS_FADE_MS,
      shot.hit ? SHOT_FLASH_DURATION_MS : 0,
    );
    return Math.max(max, shot.delayMs + shot.travelMs + afterTravel);
  }, 0);
}

export function sampleShotAnimation(shot: BoardShotAnimation, now: number): ShotAnimationSample {
  const age = now - shot.startedAt - shot.delayMs;
  const progress = Math.max(0, Math.min(1, age / shot.travelMs));
  const afterTravel = age - shot.travelMs;
  const fadeStartAge = shot.travelMs + (shot.kind === 'laser' && shot.hit ? shot.holdMs : 0);
  const visible = age >= 0 && age < fadeStartAge + SHOT_MISS_FADE_MS;
  const opacity = !visible
    ? 0
    : age <= fadeStartAge
      ? 1
      : Math.max(0, 1 - (age - fadeStartAge) / SHOT_MISS_FADE_MS);
  const flashAge = age - shot.travelMs;
  const flashOpacity = shot.hit && flashAge >= 0 && flashAge < SHOT_FLASH_DURATION_MS
    ? 1 - flashAge / SHOT_FLASH_DURATION_MS
    : 0;
  return {
    visible,
    projectileVisible: visible && shot.kind !== 'laser' && (!shot.hit || age <= shot.travelMs),
    beamVisible: visible && shot.kind === 'laser',
    progress,
    opacity,
    flashOpacity,
  };
}
