import type { Character } from '../context/types.ts';
import { CONDITION_IDS } from './conditions.ts';

export type CombatStatusBadgeKind =
  | 'crouching'
  | 'prone'
  | 'broken-limb'
  | 'chem'
  | 'withdrawal'
  | 'gas-mask'
  | 'drunk'
  | 'unconscious';

export interface CombatStatusBadge {
  kind: CombatStatusBadgeKind;
  count?: number;
}

export type CombatStatusCharacter = Pick<
  Character,
  'vehicle' | 'position' | 'injuries' | 'effects' | 'conditions' | 'wearingGasMask' | 'isKnockedOut' | 'knockOutRoundsLeft'
>;

export interface CombatStatusBadgePalette {
  border: string;
  destructive: string;
  warning: string;
  warningForeground: string;
}

const BADGE_GREEN = '#54a960';
const BADGE_WHITE = '#ffffff';
const BADGE_BLACK = '#151515';
const BADGE_RED = '#b83a28';

export function combatStatusBadgesFor(character: CombatStatusCharacter): CombatStatusBadge[] {
  if (character.vehicle) return [];

  const badges: CombatStatusBadge[] = [];
  if (character.position === 'crouching') badges.push({ kind: 'crouching' });
  if (character.position === 'prone') badges.push({ kind: 'prone' });
  if (character.injuries.some(injury =>
    injury.isActive
      && injury.severity === 'broken'
      && (injury.location === 'leftArm' || injury.location === 'rightArm'
        || injury.location === 'leftLeg' || injury.location === 'rightLeg'),
  )) badges.push({ kind: 'broken-limb' });
  if ((character.effects ?? []).some(effect => effect.isActive && !!effect.chemId)) badges.push({ kind: 'chem' });
  if ((character.conditions ?? []).some(id => (
    id === CONDITION_IDS.minorWithdrawal
    || id === CONDITION_IDS.majorWithdrawal
    || id === CONDITION_IDS.addictionRecovery
  ))) badges.push({ kind: 'withdrawal' });
  if (character.wearingGasMask) badges.push({ kind: 'gas-mask' });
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
      graphic = `
        <circle cx="10.4" cy="8.2" r="2.4" fill="${black}"/>
        <path d="M12.5 10.5 16 12l2 4-3 2-4-1-2 4-3-1 2.8-5.2 4.3.5 1.2-2-3.1-1.5z" fill="${black}"/>
        <path d="M13.4 12.2h11.1m-2.2-1.4v2.8m-8.6-1.4-3 3" fill="none" stroke="${black}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="m8.7 18.5 3.4 1.2 2.9 2.8m-6.3-2.2-2.3 2.6" fill="none" stroke="${black}" stroke-width="2.2" stroke-linecap="round"/>
      `;
      break;
    case 'prone':
      graphic = `
        <circle cx="7.4" cy="15.1" r="2.3" fill="${black}"/>
        <path d="m9.2 14.1 4.7-2 4.2 1.3 3.3-.2v3l-5.2.5-3.2-1-3.1 2.9-4.1-.3" fill="${black}"/>
        <path d="M12.2 12.3h12.2m-2.1-1.3v2.6m-9.9-1.3-2.6 2.1" fill="none" stroke="${black}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="m10 17.4-2.1 3.2m5.3-2.7 2.8 2.8" fill="none" stroke="${black}" stroke-width="2.1" stroke-linecap="round"/>
      `;
      break;
    case 'broken-limb':
      background = red;
      graphic = `
        <path d="m9.2 8.7 13.1 14" fill="none" stroke="${white}" stroke-width="4.8" stroke-linecap="round"/>
        <circle cx="8.2" cy="7.7" r="3" fill="${white}"/>
        <circle cx="23.1" cy="23.6" r="3" fill="${white}"/>
        <path d="m14.1 14 2.6-2.1-.3 3.1 2.2 1.1" fill="none" stroke="${red}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      break;
    case 'chem':
      background = green;
      graphic = `
        <path d="m10 21 10-10m-2.3-2.3 4.6 4.6m-2.7-6.5 4.6 4.6M8.4 22.6 6.5 24.5m3.5-8.9 4.4 4.4m-1.7-8.9 4.4 4.4" fill="none" stroke="${white}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="m19.1 7.7 2.1-2.1m1.7 1.7 2.1-2.1m-2.1 4.3 2.1-2.1" fill="none" stroke="${white}" stroke-width="1.6" stroke-linecap="round"/>
      `;
      break;
    case 'withdrawal':
      background = red;
      graphic = `
        <path d="m10 21 10-10m-2.3-2.3 4.6 4.6m-2.7-6.5 4.6 4.6M8.4 22.6 6.5 24.5m3.5-8.9 4.4 4.4m-1.7-8.9 4.4 4.4" fill="none" stroke="${white}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="m19.1 7.7 2.1-2.1m1.7 1.7 2.1-2.1m-2.1 4.3 2.1-2.1" fill="none" stroke="${white}" stroke-width="1.6" stroke-linecap="round"/>
      `;
      break;
    case 'gas-mask':
      graphic = `
        <path d="M8 11.1 16 8l8 3.1-.8 7.1c-.3 3.1-2.8 5.5-7.2 6.9-4.4-1.4-6.9-3.8-7.2-6.9z" fill="${black}"/>
        <circle cx="12.3" cy="15.4" r="2.1" fill="${white}"/>
        <circle cx="19.7" cy="15.4" r="2.1" fill="${white}"/>
        <path d="M14 20h4m-2-3v3m-8-6-2.5-1.5m16.5 1.5 2.5-1.5" fill="none" stroke="${black}" stroke-width="1.6" stroke-linecap="round"/>
      `;
      break;
    case 'drunk':
      background = green;
      graphic = `
        <path d="M13 6h6v4l2 2v11.5c0 1.4-1.1 2.5-2.5 2.5h-5c-1.4 0-2.5-1.1-2.5-2.5V12l2-2z" fill="${white}"/>
        <path d="M13 16h6" stroke="${green}" stroke-width="1.8"/>
        <path d="M14 6V4h4v2" fill="none" stroke="${white}" stroke-width="1.6" stroke-linejoin="round"/>
      `;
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
