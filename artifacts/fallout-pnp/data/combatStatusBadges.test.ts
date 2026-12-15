import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { CONDITION_IDS } from './conditions.ts';
import {
  combatStatusBadgeSvg,
  combatStatusBadgeHorizontalOffset,
  combatStatusBadgeStackOffset,
  combatStatusBadgeStackStartOffset,
  combatStatusBadgesFor,
  type CombatStatusBadgePalette,
  type CombatStatusCharacter,
} from './combatStatusBadges.ts';

const board2dSource = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url), 'utf8');
const board3dSource = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');
const characterStatusPanelSource = readFileSync(new URL('../components/tactical/CharacterStatusPanel.tsx', import.meta.url), 'utf8');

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
    addictions: [],
    wearingGasMask: false,
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    ...overrides,
  };
}

test('status badges omit standing and every inactive condition', () => {
  assert.deepEqual(combatStatusBadgesFor(character()), []);
});

test('active crippled limb injuries show the broken-limb badge', () => {
  assert.deepEqual(combatStatusBadgesFor(character({
    injuries: [{
      id: 'crippled-arm',
      location: 'leftArm',
      severity: 'crippled',
      description: 'Crippled arm',
      toHitPenalty: 0,
      skillPenalty: {},
      movementPenalty: 0,
      isActive: true,
    }],
  })), [{ kind: 'broken-limb' }]);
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

test('per-chem addiction entries show the withdrawal badge', () => {
  assert.deepEqual(combatStatusBadgesFor(character({
    addictions: [{ chemId: 'jet', stage: CONDITION_IDS.minorWithdrawal }],
  })), [{ kind: 'withdrawal' }]);
  assert.match(characterStatusPanelSource, /addictionChemNames\.get\(addiction\.chemId\) \?\? addiction\.lastKnownChemName \?\? addiction\.chemId/);
});

test('crouching and prone positions produce only their own posture badge', () => {
  const postureKinds = (position: 'crouching' | 'prone') =>
    combatStatusBadgesFor(character({ position }))
      .filter(badge => badge.kind === 'crouching' || badge.kind === 'prone')
      .map(badge => badge.kind);

  assert.deepEqual(postureKinds('crouching'), ['crouching']);
  assert.deepEqual(postureKinds('prone'), ['prone']);
});

test('chem and withdrawal badges have a visible gap in both visualizer modes', () => {
  const badges = combatStatusBadgesFor(character({
    effects: [{ id: 'active-chem', name: 'Jet', chemId: 'jet', isActive: true } as NonNullable<CombatStatusCharacter['effects']>[number]],
    addictions: [{ chemId: 'jet', stage: CONDITION_IDS.minorWithdrawal }],
  }));
  const chemIndex = badges.findIndex(badge => badge.kind === 'chem');
  const withdrawalIndex = badges.findIndex(badge => badge.kind === 'withdrawal');

  assert.notEqual(chemIndex, -1);
  assert.notEqual(withdrawalIndex, -1);
  assert.equal(combatStatusBadgeStackOffset(withdrawalIndex, 20) - combatStatusBadgeStackOffset(chemIndex, 20), 26);
  assert.ok(combatStatusBadgeStackOffset(1, 0.2) - 0.2 > 0);
  const standardBadgeX = combatStatusBadgeHorizontalOffset(1, 1, 0.2);
  const oversizedBadgeX = combatStatusBadgeHorizontalOffset(8, 3, 0.2, 1);
  assert.ok(Math.abs(standardBadgeX) < 0.55 + 0.03 + 0.1);
  assert.ok(Math.abs(oversizedBadgeX) + 0.1 <= 0.5);
  assert.ok(board2dSource.includes('combatStatusBadgeStackOffset(index, size)'));
  assert.ok(board3dSource.includes('combatStatusBadgeStackOffset(index, statusBadgeSize)'));
  assert.ok(board3dSource.includes('combatStatusBadgeHorizontalOffset('));
});

test('2D badge stacks are centered on the token and use 60% of their previous size', () => {
  const size = 12;
  for (const count of [1, 2, 3, 4]) {
    const start = combatStatusBadgeStackStartOffset(count, size);
    const badgeCenters = Array.from({ length: count }, (_, index) =>
      start + size / 2 + combatStatusBadgeStackOffset(index, size),
    );
    const stackCenter = badgeCenters.reduce((sum, center) => sum + center, 0) / count;
    assert.ok(Math.abs(stackCenter) < 1e-9, `${count} badges should center on the token`);
  }
  assert.equal(size / 20, 0.6);
  assert.match(board2dSource, /const size = 12;/);
  assert.match(board2dSource, /combatStatusBadgeStackStartOffset\(statusBadges\.length, size\)/);
});

test('crouching badge uses the supplied figure inside the circular border', () => {
  const svg = combatStatusBadgeSvg({ kind: 'crouching' }, palette);
  assert.match(svg, /<image x="8\.5" y="4\.75" width="15" height="22\.5"/);
  assert.match(svg, /href="data:image\/png;base64,/);
  // The image's farthest corner stays within the badge's inner border radius.
  assert.ok(Math.hypot(7.5, 11.25) < 14.4);
});

test('prone badge uses the supplied figure inside the circular border', () => {
  const svg = combatStatusBadgeSvg({ kind: 'prone' }, palette);
  assert.match(svg, /<image x="3\.5" y="11\.85" width="25" height="8\.3"/);
  assert.match(svg, /href="data:image\/png;base64,/);
  assert.ok(Math.hypot(12.5, 4.15) < 14.4);
});

test('withdrawal badge uses the supplied syringe inside the circular border', () => {
  const svg = combatStatusBadgeSvg({ kind: 'withdrawal' }, palette);
  assert.match(svg, /<image x="6" y="6" width="20" height="20"/);
  assert.match(svg, /href="data:image\/png;base64,/);
  assert.ok(Math.hypot(10, 10) < 14.4);
});

test('injury badge uses the supplied broken bone inside the circular border', () => {
  const svg = combatStatusBadgeSvg({ kind: 'broken-limb' }, palette);
  assert.match(svg, /<image x="3\.5" y="10\.65" width="25" height="10\.7"/);
  assert.match(svg, /href="data:image\/png;base64,/);
  assert.ok(Math.hypot(12.5, 5.35) < 14.4);
});

test('active-chem badge uses the supplied syringe inside the circular border', () => {
  const svg = combatStatusBadgeSvg({ kind: 'chem' }, palette);
  assert.match(svg, /<image x="6" y="6" width="20" height="20"/);
  assert.match(svg, /href="data:image\/png;base64,/);
  assert.ok(Math.hypot(10, 10) < 14.4);
});

test('gas-mask badge uses the supplied illustration inside the circular border', () => {
  const svg = combatStatusBadgeSvg({ kind: 'gas-mask' }, palette);
  assert.match(svg, /<image x="6" y="6" width="20" height="20"/);
  assert.match(svg, /href="data:image\/png;base64,/);
  assert.ok(Math.hypot(10, 10) < 14.4);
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
