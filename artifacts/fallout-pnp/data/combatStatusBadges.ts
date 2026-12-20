import type { Character } from '../context/types.ts';
import { hasGasMaskProtection } from './armorEffects.ts';
import { CHEM_BADGE_FIGURE_DATA_URI } from './chemBadgeImage.ts';
import { CONDITION_IDS } from './conditions.ts';
import { CROUCHING_BADGE_FIGURE_DATA_URI } from './crouchingBadgeImage.ts';
import { GAS_MASK_BADGE_FIGURE_DATA_URI } from './gasMaskBadgeImage.ts';
import { INJURY_BADGE_FIGURE_DATA_URI } from './injuryBadgeImage.ts';
import { PRONE_BADGE_FIGURE_DATA_URI } from './proneBadgeImage.ts';
import { SPEAKING_BADGE_FIGURE_DATA_URI } from './speakingBadgeImage.ts';
import { WITHDRAWAL_BADGE_FIGURE_DATA_URI } from './withdrawalBadgeImage.ts';

export {
  CHEM_BADGE_FIGURE_DATA_URI,
  CROUCHING_BADGE_FIGURE_DATA_URI,
  GAS_MASK_BADGE_FIGURE_DATA_URI,
  INJURY_BADGE_FIGURE_DATA_URI,
  PRONE_BADGE_FIGURE_DATA_URI,
  SPEAKING_BADGE_FIGURE_DATA_URI,
  WITHDRAWAL_BADGE_FIGURE_DATA_URI,
};

export type CombatStatusBadgeKind =
  | 'crouching'
  | 'prone'
  | 'broken-limb'
  | 'chem'
  | 'withdrawal'
  | 'gas-mask'
  | 'drunk'
  | 'unconscious'
  | 'speaking';

/** Discord speaking indicator; always rendered as the last badge so other badges never shift. */
export const SPEAKING_STATUS_BADGE: CombatStatusBadge = { kind: 'speaking' };

export interface CombatStatusBadge {
  kind: CombatStatusBadgeKind;
  count?: number;
}

export type CombatStatusCharacter = Pick<
  Character,
  'vehicle' | 'position' | 'injuries' | 'effects' | 'conditions' | 'addictions' | 'wearingGasMask' | 'equippedHelmetId' | 'isKnockedOut' | 'knockOutRoundsLeft'
>;

export interface CombatStatusBadgePalette {
  border: string;
  destructive: string;
  warning: string;
  warningForeground: string;
}

/** Space badges by 1.3 diameters to keep adjacent status icons distinct. */
export function combatStatusBadgeStackOffset(index: number, size: number): number {
  return Math.max(0, Math.floor(index)) * Math.max(0, size) * 1.3;
}

/** Offset the first badge so the complete vertical stack centers on its token. */
export function combatStatusBadgeStackStartOffset(count: number, size: number): number {
  const badgeCount = Math.max(0, Math.floor(count));
  const badgeSize = Math.max(0, size);
  if (badgeCount === 0) return 0;
  return -(combatStatusBadgeStackOffset(badgeCount - 1, badgeSize) + badgeSize) / 2;
}

/** Keep 3D badges close to the figure while staying inside one board cell. */
export function combatStatusBadgeHorizontalOffset(
  visualSize: number,
  modelScale: number,
  badgeSize: number,
  cellSize = 1,
): number {
  const iconSize = Math.max(0, badgeSize);
  const gap = 0.015;
  const maxArtworkEdge = Math.max(0, Math.max(0, cellSize) / 2 - gap - iconSize);
  const estimatedArtworkEdge = Math.max(0.16, Math.max(0, visualSize) * 0.28 * Math.max(0, modelScale));
  const artworkEdge = Math.min(maxArtworkEdge, estimatedArtworkEdge);
  return -(artworkEdge + gap + iconSize / 2);
}

const BADGE_GREEN = '#54a960';
const BADGE_WHITE = '#ffffff';
const BADGE_BLACK = '#151515';
const BADGE_RED = '#b83a28';

export function combatStatusBadgesFor(character: CombatStatusCharacter): CombatStatusBadge[] {
  if (character.vehicle) return [];

  const badges: CombatStatusBadge[] = [];
  if (character.position === 'crouching') badges.push({ kind: 'crouching' });
  else if (character.position === 'prone') badges.push({ kind: 'prone' });
  if (character.injuries.some(injury =>
    injury.isActive
      && (injury.severity === 'broken' || injury.severity === 'crippled')
      && (injury.location === 'leftArm' || injury.location === 'rightArm'
        || injury.location === 'leftLeg' || injury.location === 'rightLeg'),
  )) badges.push({ kind: 'broken-limb' });
  if ((character.effects ?? []).some(effect => effect.isActive && !!effect.chemId)) badges.push({ kind: 'chem' });
  if ((character.addictions ?? []).length > 0 || (character.conditions ?? []).some(id => (
    id === CONDITION_IDS.minorWithdrawal
    || id === CONDITION_IDS.majorWithdrawal
    || id === CONDITION_IDS.addictionRecovery
  ))) badges.push({ kind: 'withdrawal' });
  if (hasGasMaskProtection(character)) badges.push({ kind: 'gas-mask' });
  if ((character.conditions ?? []).includes(CONDITION_IDS.drunk)) badges.push({ kind: 'drunk' });
  if (character.isKnockedOut) {
    badges.push({ kind: 'unconscious', count: Math.max(0, Math.floor(character.knockOutRoundsLeft || 0)) });
  }
  return badges;
}

export function combatStatusBadgeSvg(badge: CombatStatusBadge, palette: CombatStatusBadgePalette): string {
  const white = BADGE_WHITE;
  const black = BADGE_BLACK;
  const green = BADGE_GREEN;
  const red = palette.destructive || BADGE_RED;
  let background = white;
  let graphic = '';
  switch (badge.kind) {
    case 'crouching':
      graphic = `<image x="8.5" y="4.75" width="15" height="22.5" href="${CROUCHING_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'prone':
      graphic = `<image x="3.5" y="11.85" width="25" height="8.3" href="${PRONE_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'broken-limb':
      background = red;
      graphic = `<image x="3.5" y="10.65" width="25" height="10.7" href="${INJURY_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'chem':
      background = green;
      graphic = `<image x="6" y="6" width="20" height="20" href="${CHEM_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'withdrawal':
      background = red;
      graphic = `<image x="6" y="6" width="20" height="20" href="${WITHDRAWAL_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'gas-mask':
      background = green;
      graphic = `<image x="6" y="6" width="20" height="20" href="${GAS_MASK_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'drunk':
      background = green;
      graphic = `
        <path d="M13 6h6v4l2 2v11.5c0 1.4-1.1 2.5-2.5 2.5h-5c-1.4 0-2.5-1.1-2.5-2.5V12l2-2z" fill="${white}"/>
        <path d="M13 16h6" stroke="${green}" stroke-width="1.8"/>
        <path d="M14 6V4h4v2" fill="none" stroke="${white}" stroke-width="1.6" stroke-linejoin="round"/>
      `;
      break;
    case 'speaking':
      graphic = `<image x="5" y="5" width="22" height="22" href="${SPEAKING_BADGE_FIGURE_DATA_URI}" preserveAspectRatio="xMidYMid meet"/>`;
      break;
    case 'unconscious': {
      background = palette.warning;
      const count = String(Math.max(0, Math.min(99, Math.floor(badge.count ?? 0))));
      const size = count.length > 1 ? 13 : 16;
      graphic = `<text x="16" y="21.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="${size}" font-weight="900" fill="${palette.warningForeground}">${count}</text>`;
      break;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="${background}" stroke="${palette.border}" stroke-width="1.2"/>${graphic}</svg>`;
}

export function combatStatusBadgeDataUri(badge: CombatStatusBadge, palette: CombatStatusBadgePalette): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(combatStatusBadgeSvg(badge, palette))}`;
}
