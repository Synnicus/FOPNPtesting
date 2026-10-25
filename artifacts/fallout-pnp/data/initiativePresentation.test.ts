import assert from 'node:assert/strict';
import test from 'node:test';
import { getInitiativeAutoScrollOffset, getInitiativeRoleStates } from './initiativePresentation.ts';

test('initiative roles remain independent for active, attacker, target, and focus', () => {
  assert.deepEqual(getInitiativeRoleStates('attacker', {
    activeId: 'turn',
    attackerId: 'attacker',
    defenderId: 'target',
    focusedId: 'attacker',
  }), {
    isActive: false,
    isAttacker: true,
    isTarget: false,
    isFocused: true,
  });
  assert.deepEqual(getInitiativeRoleStates('turn', {
    activeId: 'turn',
    attackerId: 'attacker',
    defenderId: 'target',
    focusedId: 'target',
  }), {
    isActive: true,
    isAttacker: false,
    isTarget: false,
    isFocused: false,
  });
});

test('initiative auto-follow leaves a visible item and the current manual scroll position alone', () => {
  assert.equal(getInitiativeAutoScrollOffset({ x: 140, width: 80 }, 100, 240), null);
  assert.equal(getInitiativeAutoScrollOffset({ x: 30, width: 80 }, 100, 240), 22);
  assert.equal(getInitiativeAutoScrollOffset({ x: 330, width: 80 }, 100, 240), 178);
  assert.equal(getInitiativeAutoScrollOffset({ x: 330, width: 80 }, 0, 0), null);
});
