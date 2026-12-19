import type { Weapon } from '@/context/types';
import type { BoardCell } from './tacticalBoard';
import type { CombatFxEvent } from './combatFx';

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

export interface BoardMeleeAnimation {
  id: string;
  attackerId: string;
  defenderId: string;
  hit: boolean;
  startedAt: number;
}

export interface BoardRangedMotionAnimation {
  id: string;
  attackerId: string;
  defenderId: string;
  hit: boolean;
  startedAt: number;
  delayMs: number;
  travelMs: number;
}

export interface MeleeAnimationSample {
  active: boolean;
  lungeCells: number;
  defenderShakeCells: number;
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
  missFeedbackOpacity?: number;
  reducedMotion?: boolean;
  positionScreen?: { x: number; y: number };
  targetScreen?: { x: number; y: number };
  flashScreen?: { x: number; y: number };
}

export interface BoardCombatMotionFrame {
  characterId: string;
  x: number;
  z: number;
}

const RANGED_GUN_CATEGORIES = new Set<Weapon['category']>(['smallGuns', 'bigGuns', 'energyWeapons']);
export const SHOT_FLASH_DURATION_MS = 200;
export const SHOT_MISS_FADE_MS = 130;
export const SHOT_TRACER_TAIL_CELLS = 0.4;
export const SHOT_MISS_OVERSHOOT_CELLS = 0.75;
export const CINEMATIC_ATTACKER_HOLD_MS = 2_000;
export const CINEMATIC_BURST_SPACING_MS = 120;
export const CINEMATIC_BURST_FIRST_SHOT_GAP_MS = 150;
export const SHOT_RECOIL_CELLS = 0.17;
export const SHOT_RECOIL_DURATION_MS = 210;
export const SHOT_IMPACT_SHAKE_CELLS = 0.12;
export const SHOT_IMPACT_SHAKE_DURATION_MS = 240;
export const MELEE_LUNGE_CELLS = 0.34;
export const MELEE_LUNGE_APEX_MS = 160;
export const MELEE_LUNGE_RECOVERY_MS = 230;
export const MELEE_DEFENDER_SHAKE_CELLS = 0.13;
export const MELEE_DEFENDER_SHAKE_DURATION_MS = 250;
export const FALLBACK_RANGED_TRAVEL_MS = 180;
export const FALLBACK_RANGED_SHOT_SPACING_MS = 70;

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

export function createBoardMeleeAnimation(input: BoardMeleeAnimation): BoardMeleeAnimation {
  return { ...input };
}

export function createBoardRangedMotionAnimations(input: {
  id: string;
  attackerId: string;
  defenderId: string;
  hits: readonly boolean[];
  startedAt: number;
  shots?: readonly Pick<BoardShotAnimation, 'hit' | 'startedAt' | 'delayMs' | 'travelMs'>[];
}): BoardRangedMotionAnimation[] {
  if (input.shots?.length) {
    return input.shots.map((shot, index) => ({
      id: `${input.id}-ranged-${index}`,
      attackerId: input.attackerId,
      defenderId: input.defenderId,
      hit: shot.hit,
      startedAt: shot.startedAt,
      delayMs: shot.delayMs,
      travelMs: shot.travelMs,
    }));
  }
  return input.hits.map((hit, index) => ({
    id: `${input.id}-ranged-${index}`,
    attackerId: input.attackerId,
    defenderId: input.defenderId,
    hit,
    startedAt: input.startedAt,
    delayMs: index * FALLBACK_RANGED_SHOT_SPACING_MS,
    travelMs: FALLBACK_RANGED_TRAVEL_MS,
  }));
}

export function createBoardRangedMotionAnimationsFromEvents(
  events: readonly CombatFxEvent[],
): BoardRangedMotionAnimation[] {
  return events.flatMap(event => {
    const motion = event.motion;
    if ((motion?.kind !== 'ranged' && motion?.kind !== 'rangedMotion')
      || !event.attackerTokenId || !event.targetTokenId) return [];
    const shots = motion.hits.map((hit, index) => ({
      hit,
      startedAt: motion.startedAt,
      delayMs: motion.delayMs + index * 70,
      travelMs: motion.travelMs,
    }));
    return createBoardRangedMotionAnimations({
      id: event.id,
      attackerId: event.attackerTokenId,
      defenderId: event.targetTokenId,
      hits: motion.hits,
      startedAt: motion.startedAt,
      shots,
    });
  });
}

export function sampleShotRecoil(shot: Pick<BoardShotAnimation, 'startedAt' | 'delayMs'>, now: number): number {
  const age = now - shot.startedAt - shot.delayMs;
  if (age < 0 || age >= SHOT_RECOIL_DURATION_MS) return 0;
  if (age <= 55) {
    const rise = age / 55;
    return SHOT_RECOIL_CELLS * (1 - Math.pow(1 - rise, 3));
  }
  const settle = (age - 55) / (SHOT_RECOIL_DURATION_MS - 55);
  const spring = 1 - settle;
  return SHOT_RECOIL_CELLS * spring * (0.82 + 0.18 * Math.cos(settle * Math.PI * 4));
}

export function sampleShotImpactShake(
  shot: Pick<BoardShotAnimation, 'hit' | 'startedAt' | 'delayMs' | 'travelMs'>,
  now: number,
): number {
  if (!shot.hit) return 0;
  const age = now - shot.startedAt - shot.delayMs - shot.travelMs;
  if (age < 0 || age >= SHOT_IMPACT_SHAKE_DURATION_MS) return 0;
  const progress = age / SHOT_IMPACT_SHAKE_DURATION_MS;
  const envelope = Math.sin(Math.PI * progress);
  return SHOT_IMPACT_SHAKE_CELLS * envelope * Math.sin(progress * Math.PI * 10);
}

export function rangedMotionAnimationDurationMs(animations: readonly BoardRangedMotionAnimation[]): number {
  return animations.reduce((duration, animation) => Math.max(
    duration,
    animation.delayMs + Math.max(
      SHOT_RECOIL_DURATION_MS,
      animation.travelMs + SHOT_IMPACT_SHAKE_DURATION_MS,
    ),
  ), 0);
}

export function meleeAnimationDurationMs(): number {
  return Math.max(
    MELEE_LUNGE_APEX_MS + MELEE_LUNGE_RECOVERY_MS,
    MELEE_LUNGE_APEX_MS + MELEE_DEFENDER_SHAKE_DURATION_MS,
  );
}

export function sampleMeleeAnimation(animation: BoardMeleeAnimation, now: number): MeleeAnimationSample {
  const age = now - animation.startedAt;
  const duration = meleeAnimationDurationMs();
  let lungeCells = 0;
  if (age >= 0 && age < MELEE_LUNGE_APEX_MS) {
    const progress = age / MELEE_LUNGE_APEX_MS;
    lungeCells = MELEE_LUNGE_CELLS * (1 - Math.pow(1 - progress, 3));
  } else if (age >= MELEE_LUNGE_APEX_MS && age < MELEE_LUNGE_APEX_MS + MELEE_LUNGE_RECOVERY_MS) {
    const progress = (age - MELEE_LUNGE_APEX_MS) / MELEE_LUNGE_RECOVERY_MS;
    const eased = progress * progress * (3 - 2 * progress);
    lungeCells = MELEE_LUNGE_CELLS * (1 - eased);
  }
  let defenderShakeCells = 0;
  const shakeAge = age - MELEE_LUNGE_APEX_MS;
  if (animation.hit && shakeAge >= 0 && shakeAge < MELEE_DEFENDER_SHAKE_DURATION_MS) {
    const progress = shakeAge / MELEE_DEFENDER_SHAKE_DURATION_MS;
    defenderShakeCells = MELEE_DEFENDER_SHAKE_CELLS
      * Math.sin(Math.PI * progress)
      * Math.sin(progress * Math.PI * 10);
  }
  return {
    active: age < duration,
    lungeCells,
    defenderShakeCells,
  };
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
