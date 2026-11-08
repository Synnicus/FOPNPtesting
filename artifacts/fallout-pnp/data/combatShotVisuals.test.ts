import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBoardShotAnimations,
  createCinematicShotAnimations,
  CINEMATIC_ATTACKER_HOLD_MS,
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

test('cinematic bursts hold on the attacker, track one slow shot, then sequence follow-up shots', () => {
  const shots = createBoardShotAnimations({
    id: 'cinematic-burst', attackerId: 'a', defenderId: 'd',
    from: { q: 0, r: 0 }, to: { q: 4, r: 0 }, weapon,
    hits: [true, false, true], startedAt: 500,
  });
  const cinematic = createCinematicShotAnimations(shots, 500);
  assert.equal(cinematic[0].delayMs, CINEMATIC_ATTACKER_HOLD_MS);
  assert.equal(cinematic[0].travelMs, 1_500);
  assert.equal(cinematic[1].delayMs, CINEMATIC_ATTACKER_HOLD_MS + 1_500 + 150);
  assert.ok(cinematic[1].travelMs > shots[1].travelMs);
  assert.equal(cinematic[1].hit, false);
  assert.equal(cinematic[2].delayMs, cinematic[1].delayMs + 120);
  assert.equal(cinematic[0].startedAt, 500);
});

test('miss projectiles remain visible through their overshoot fade while hit projectiles stop at impact', () => {
  const [hit, miss] = createBoardShotAnimations({
    id: 'fade', attackerId: 'a', defenderId: 'd', from: { q: 0, r: 0 }, to: { q: 4, r: 0 },
    weapon, hits: [true, false], startedAt: 500,
  });
  assert.equal(sampleShotAnimation(hit, 691).projectileVisible, false);
  assert.equal(sampleShotAnimation(miss, 760).projectileVisible, true);
  assert.ok(sampleShotAnimation(miss, 760).opacity > 0);
  assert.equal(sampleShotAnimation(miss, 900).projectileVisible, false);
});
