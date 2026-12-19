import type { BoardCell } from './tacticalBoard.ts';

export type CombatFxOutcome = 'hit' | 'miss';
export type CombatFxKind = 'attack' | 'hit' | 'miss' | 'vehicle' | 'voice' | 'healing' | 'consumable' | 'status';
export type CombatFxMotion =
  | {
      kind: 'ranged';
      from: BoardCell;
      to: BoardCell;
      projectileKind: 'ballistic' | 'laser' | 'plasma';
      color: string;
      hits: boolean[];
      startedAt: number;
      delayMs: number;
      travelMs: number;
    }
  | {
      kind: 'rangedMotion';
      hits: boolean[];
      startedAt: number;
      delayMs: number;
      travelMs: number;
    }
  | { kind: 'melee'; hit: boolean; startedAt: number };

/** Compact, bounded event sent through the multiplayer room and reused by both board renderers. */
export interface CombatFxEvent {
  id: string;
  createdAt: number;
  kind: CombatFxKind;
  attackerTokenId?: string;
  targetTokenId?: string;
  weaponSoundProfileId?: string;
  vehicleSoundProfileId?: string;
  voiceSoundProfileId?: string;
  voiceCue?: 'hit' | 'down';
  outcome?: CombatFxOutcome;
  damageType?: string;
  projectileColor?: string;
  damage?: number;
  itemName?: string;
  effectSummary?: string;
  statusText?: string;
  motion?: CombatFxMotion;
}

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const DAMAGE_TYPES = new Set(['normal', 'laser', 'fire', 'plasma', 'explosion', 'gas', 'radiation', 'electricity', 'poison']);

function validText(value: unknown, max = 120): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function validCell(value: unknown): value is BoardCell {
  if (!value || typeof value !== 'object') return false;
  const cell = value as Partial<BoardCell>;
  return Number.isInteger(cell.q) && Math.abs(cell.q!) <= 1000
    && Number.isInteger(cell.r) && Math.abs(cell.r!) <= 1000;
}

export function isCombatFxEvent(value: unknown): value is CombatFxEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const event = value as Partial<CombatFxEvent>;
  if (!validText(event.id, 128) || !ID_PATTERN.test(event.id)
    || !Number.isFinite(event.createdAt) || (event.createdAt ?? 0) < 0
    || !['attack', 'hit', 'miss', 'vehicle', 'voice', 'healing', 'consumable', 'status'].includes(event.kind ?? '')
    || (event.attackerTokenId !== undefined && (!validText(event.attackerTokenId, 128) || !ID_PATTERN.test(event.attackerTokenId)))
    || (event.targetTokenId !== undefined && (!validText(event.targetTokenId, 128) || !ID_PATTERN.test(event.targetTokenId)))
    || (event.weaponSoundProfileId !== undefined && !validText(event.weaponSoundProfileId, 128))
    || (event.vehicleSoundProfileId !== undefined && !validText(event.vehicleSoundProfileId, 32))
    || (event.voiceSoundProfileId !== undefined && !validText(event.voiceSoundProfileId, 128))
    || (event.voiceCue !== undefined && event.voiceCue !== 'hit' && event.voiceCue !== 'down')
    || (event.outcome !== undefined && event.outcome !== 'hit' && event.outcome !== 'miss')
    || (event.damageType !== undefined && !DAMAGE_TYPES.has(event.damageType))
    || (event.projectileColor !== undefined && !HEX_COLOR_PATTERN.test(event.projectileColor))
    || (event.damage !== undefined && (!Number.isFinite(event.damage) || event.damage < 0 || event.damage > 1_000_000))
    || (event.itemName !== undefined && !validText(event.itemName, 100))
    || (event.effectSummary !== undefined && !validText(event.effectSummary, 160))
    || (event.statusText !== undefined && !validText(event.statusText, 160))) return false;

  if (event.motion?.kind === 'ranged') {
    return validCell(event.motion.from) && validCell(event.motion.to)
      && ['ballistic', 'laser', 'plasma'].includes(event.motion.projectileKind)
      && HEX_COLOR_PATTERN.test(event.motion.color)
      && Array.isArray(event.motion.hits) && event.motion.hits.length > 0 && event.motion.hits.length <= 40
      && event.motion.hits.every(hit => typeof hit === 'boolean')
      && Number.isFinite(event.motion.startedAt)
      && Number.isFinite(event.motion.delayMs) && event.motion.delayMs >= 0 && event.motion.delayMs <= 30_000
      && Number.isFinite(event.motion.travelMs) && event.motion.travelMs > 0 && event.motion.travelMs <= 30_000;
  }
  if (event.motion?.kind === 'rangedMotion') {
    return Array.isArray(event.motion.hits) && event.motion.hits.length > 0 && event.motion.hits.length <= 40
      && event.motion.hits.every(hit => typeof hit === 'boolean')
      && Number.isFinite(event.motion.startedAt)
      && Number.isFinite(event.motion.delayMs) && event.motion.delayMs >= 0 && event.motion.delayMs <= 30_000
      && Number.isFinite(event.motion.travelMs) && event.motion.travelMs > 0 && event.motion.travelMs <= 30_000;
  }
  if (event.motion?.kind === 'melee') {
    return typeof event.motion.hit === 'boolean' && Number.isFinite(event.motion.startedAt);
  }
  return event.motion === undefined;
}

/** Rebase sender timestamps to the receiver's clock before rendering or relaying an event. */
export function normalizeCombatFxEventTimestamps(event: CombatFxEvent, receivedAt = Date.now()): CombatFxEvent {
  return {
    ...event,
    createdAt: receivedAt,
    ...(event.motion ? { motion: { ...event.motion, startedAt: receivedAt } } : {}),
  };
}

export interface FloatingCombatTextLine {
  text: string;
  delayMs: number;
}

export interface CombatFloatingText {
  id: string;
  targetTokenId: string;
  text: string;
  startedAt: number;
  color: string;
}

export interface CombatFloatingTextSample {
  yOffset: number;
  opacity: number;
  visible: boolean;
}

/** Stable short callouts, with status following the primary result instead of replacing it. */
export function formatCombatFloatingText(event: CombatFxEvent): FloatingCombatTextLine[] {
  let main: string | null = null;
  if (event.kind === 'miss') main = 'MISS!';
  else if (event.kind === 'hit' || event.kind === 'attack' && typeof event.damage === 'number') {
    main = typeof event.damage === 'number' && event.damage > 0
      ? `HIT! · ${Math.round(event.damage)} DAMAGE`
      : 'HIT!';
  } else if (event.kind === 'healing') {
    main = `${event.itemName?.trim() || 'Healing'} + ${Math.round(event.damage ?? 0)} HP`;
  } else if (event.kind === 'consumable') {
    const item = event.itemName?.trim() || 'Item';
    main = event.effectSummary ? `${item} (${event.effectSummary})` : item;
  } else if (event.kind === 'vehicle') {
    main = event.effectSummary || null;
  }
  const lines: FloatingCombatTextLine[] = main ? [{ text: main, delayMs: 0 }] : [];
  if (event.statusText?.trim()) lines.push({ text: event.statusText.trim().toUpperCase(), delayMs: lines.length ? 240 : 0 });
  return lines;
}

export function createCombatFloatingText(
  event: CombatFxEvent,
  themeColor: string,
): CombatFloatingText[] {
  if (!event.targetTokenId) return [];
  return formatCombatFloatingText(event).map((line, index) => ({
    id: `${event.id}:${index}`,
    targetTokenId: event.targetTokenId!,
    text: line.text,
    startedAt: event.createdAt + line.delayMs,
    color: themeColor,
  }));
}

export function sampleCombatFloatingText(
  item: CombatFloatingText,
  now: number,
): CombatFloatingTextSample {
  const age = now - item.startedAt;
  const holdDuration = 4_080;
  const fadeDuration = 640;
  const duration = holdDuration + fadeDuration;
  if (age < 0 || age >= duration) return { yOffset: 0, opacity: 0, visible: false };
  const travelProgress = Math.min(1, age / 6_000);
  const fadeIn = Math.min(1, age / 120);
  const fadeOut = age < holdDuration ? 1 : Math.max(0, 1 - (age - holdDuration) / fadeDuration);
  return {
    yOffset: -42 * travelProgress,
    opacity: fadeIn * fadeOut,
    visible: true,
  };
}

