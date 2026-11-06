import assert from 'node:assert/strict';
import test from 'node:test';
import { CONDITION_IDS } from './conditions.ts';
import {
  combatStatusBadgeSvg,
  combatStatusBadgesFor,
  type CombatStatusBadgePalette,
  type CombatStatusCharacter,
} from './combatStatusBadges.ts';

const palette: CombatStatusBadgePalette = {
  border: '#334433',
  destructive: '#b83a28',
  warning: '#e1b84c',
  warningForeground: '#0a0908',
};

function character(overrides: Partial<CombatStatusCharacter> = {}): CombatStatusCharacter {
  return {
    vehicle: undefined,
    position: 'standing',
    injuries: [],
    effects: [],
    conditions: [],
    wearingGasMask: false,
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    ...overrides,
  };
}

test('status badges omit standing and every inactive condition', () => {
  assert.deepEqual(combatStatusBadgesFor(character()), []);
});

test('status badges include only present character conditions in a stable stack order', () => {
  const result = combatStatusBadgesFor(character({
    position: 'prone',
    injuries: [{
      id: 'broken-leg',
      location: 'leftLeg',
      severity: 'broken',
      description: 'Broken leg',
      toHitPenalty: 0,
      skillPenalty: {},
      movementPenalty: 0,
      isActive: true,
    }],
    effects: [{ id: 'chem', name: 'Stimpak', chemId: 'stimpak', isActive: true } as NonNullable<CombatStatusCharacter['effects']>[number]],
    conditions: [CONDITION_IDS.majorWithdrawal, CONDITION_IDS.drunk],
    wearingGasMask: true,
    isKnockedOut: true,
    knockOutRoundsLeft: 4,
  }));
  assert.deepEqual(result, [
    { kind: 'prone' },
    { kind: 'broken-limb' },
    { kind: 'chem' },
    { kind: 'withdrawal' },
    { kind: 'gas-mask' },
    { kind: 'drunk' },
    { kind: 'unconscious', count: 4 },
  ]);
});

test('inactive chems and healed broken limbs do not create badges', () => {
  assert.deepEqual(combatStatusBadgesFor(character({
    injuries: [{
      id: 'healed-arm',
      location: 'rightArm',
      severity: 'broken',
      description: 'Healed',
      toHitPenalty: 0,
      skillPenalty: {},
      movementPenalty: 0,
      isActive: false,
    }],
    effects: [{ id: 'inactive-chem', name: 'Buffout', chemId: 'buffout', isActive: false } as NonNullable<CombatStatusCharacter['effects']>[number]],
  })), []);
});

test('vehicles do not receive character-only status badges', () => {
  assert.deepEqual(combatStatusBadgesFor(character({ vehicle: {} as NonNullable<CombatStatusCharacter['vehicle']>, position: 'prone' })), []);
});

test('badge art uses warning color and renders the unconscious-round count', () => {
  const svg = combatStatusBadgeSvg({ kind: 'unconscious', count: 12 }, palette);
  assert.match(svg, /fill="#e1b84c"/);
  assert.match(svg, /font-size="13"/);
  assert.match(svg, />12<\/text>/);
});
