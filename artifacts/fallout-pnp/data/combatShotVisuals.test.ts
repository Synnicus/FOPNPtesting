import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBoardShotAnimations,
  projectileKindForWeapon,
  sampleShotAnimation,
  shotAnimationDurationMs,
} from './combatShotVisuals.ts';

const weapon = {
  category: 'smallGuns',
  damageType: 'normal',
  tags: [] as string[],
} as const;

test('ranged gun tracers default to yellow and laser/plasma tags select their colors', () => {
  assert.equal(projectileKindForWeapon(weapon), 'ballistic');
  assert.equal(projectileKindForWeapon({ ...weapon, damageType: 'laser' }), 'laser');
  assert.equal(projectileKindForWeapon({ ...weapon, tags: ['laser-weapon'] }), 'laser');
  assert.equal(projectileKindForWeapon({ ...weapon, tags: ['plasma-weapon'] }), 'plasma');
  assert.equal(projectileKindForWeapon({ ...weapon, category: 'meleeWeapons', damageType: 'laser' }), null);
});

test('plasma projectiles travel slower and laser hits hold a connected beam for one second', () => {
  const plasma = createBoardShotAnimations({
    id: 'plasma', attackerId: 'a', defenderId: 'd', from: { q: 0, r: 0 }, to: { q: 4, r: 0 },
    weapon: { ...weapon, damageType: 'plasma' }, hits: [true], startedAt: 1000,
  })[0];
  const laser = createBoardShotAnimations({
    id: 'laser', attackerId: 'a', defenderId: 'd', from: { q: 0, r: 0 }, to: { q: 4, r: 0 },
    weapon: { ...weapon, damageType: 'laser' }, hits: [true], startedAt: 1000,
  })[0];
  assert.ok(plasma.travelMs > laser.travelMs);
  assert.equal(laser.holdMs, 1000);
  assert.equal(sampleShotAnimation(laser, 1140).beamVisible, true);
  assert.equal(sampleShotAnimation(laser, 900).visible, false);
  assert.equal(sampleShotAnimation(laser, 2140).beamVisible, true);
  assert.equal(sampleShotAnimation(laser, 2271).visible, false);
  assert.ok(shotAnimationDurationMs([laser]) >= 1140);
});

test('misses overshoot the target timing while hits generate a red-flash window', () => {
  const [hit, miss] = createBoardShotAnimations({
    id: 'burst', attackerId: 'a', defenderId: 'd', from: { q: 0, r: 0 }, to: { q: 4, r: 0 },
    weapon, hits: [true, false], startedAt: 500,
  });
  assert.equal(hit.delayMs, 0);
  assert.equal(miss.delayMs, 70);
  assert.equal(sampleShotAnimation(hit, 600).flashOpacity, 0);
  assert.equal(sampleShotAnimation(hit, 690).flashOpacity, 1);
  assert.equal(sampleShotAnimation(miss, 700).projectileVisible, true);
});
