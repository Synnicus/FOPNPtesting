import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBoardMeleeAnimation,
  createBoardRangedMotionAnimations,
  createBoardRangedMotionAnimationsFromEvents,
  createBoardShotAnimations,
  createCinematicShotAnimations,
  CINEMATIC_ATTACKER_HOLD_MS,
  MELEE_LUNGE_CELLS,
  meleeAnimationDurationMs,
  projectileKindForWeapon,
  rangedMotionAnimationDurationMs,
  sampleMeleeAnimation,
  sampleShotImpactShake,
  sampleShotAnimation,
  sampleShotRecoil,
  SHOT_RECOIL_DURATION_MS,
  shotAnimationDurationMs,
} from './combatShotVisuals.ts';
import type { CombatFxEvent } from './combatFx.ts';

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

test('ranged attacks recoil at fire time and shake defenders only on a hit impact', () => {
  const [hit, miss] = createBoardShotAnimations({
    id: 'motion', attackerId: 'a', defenderId: 'd', from: { q: 0, r: 0 }, to: { q: 4, r: 0 },
    weapon, hits: [true, false], startedAt: 1000,
  });
  assert.equal(sampleShotRecoil(hit, 1000), 0);
  assert.ok(sampleShotRecoil(hit, 1030) > 0);
  assert.equal(sampleShotRecoil(hit, 1000 + SHOT_RECOIL_DURATION_MS), 0);
  assert.equal(sampleShotImpactShake(miss, 1000 + miss.delayMs + miss.travelMs + 60), 0);
  assert.ok(sampleShotImpactShake(hit, 1000 + hit.delayMs + hit.travelMs + 60) > 0);
  assert.equal(sampleShotImpactShake(hit, 1000 + hit.delayMs + hit.travelMs + 240), 0);
});

test('ranged motion follows projectile timing and supplies timing for non-projectile ranged weapons', () => {
  const shots = createBoardShotAnimations({
    id: 'ranged', attackerId: 'a', defenderId: 'd', from: { q: 0, r: 0 }, to: { q: 4, r: 0 },
    weapon, hits: [true, false], startedAt: 1000,
  });
  const projectileMotion = createBoardRangedMotionAnimations({
    id: 'ranged', attackerId: 'a', defenderId: 'd', hits: [true, false], startedAt: 1000, shots,
  });
  assert.equal(projectileMotion[0].travelMs, shots[0].travelMs);
  assert.equal(projectileMotion[1].delayMs, shots[1].delayMs);
  assert.equal(projectileMotion[1].hit, false);

  const fallbackMotion = createBoardRangedMotionAnimations({
    id: 'custom-ranged', attackerId: 'a', defenderId: 'd', hits: [true, false], startedAt: 2000,
  });
  assert.equal(fallbackMotion[0].travelMs, 180);
  assert.equal(fallbackMotion[1].delayMs, 70);
  assert.ok(rangedMotionAnimationDurationMs(fallbackMotion) > fallbackMotion[1].delayMs);
});

test('remote ranged events animate recoil and impact with and without projectiles', () => {
  const events: CombatFxEvent[] = [
    {
      id: 'remote-shot',
      createdAt: 1000,
      kind: 'attack',
      attackerTokenId: 'a',
      targetTokenId: 'd',
      motion: {
        kind: 'ranged',
        from: { q: 0, r: 0 },
        to: { q: 4, r: 0 },
        projectileKind: 'ballistic',
        color: '#f4d23c',
        hits: [true, false],
        startedAt: 1000,
        delayMs: 10,
        travelMs: 190,
      },
    },
    {
      id: 'remote-custom-ranged',
      createdAt: 1000,
      kind: 'attack',
      attackerTokenId: 'a',
      targetTokenId: 'd',
      motion: {
        kind: 'rangedMotion',
        hits: [true],
        startedAt: 1000,
        delayMs: 0,
        travelMs: 180,
      },
    },
  ];
  const animations = createBoardRangedMotionAnimationsFromEvents(events);
  assert.deepEqual(animations.map(animation => animation.id), [
    'remote-shot-ranged-0',
    'remote-shot-ranged-1',
    'remote-custom-ranged-ranged-0',
  ]);
  assert.deepEqual(animations.map(({ hit, delayMs, travelMs }) => ({ hit, delayMs, travelMs })), [
    { hit: true, delayMs: 10, travelMs: 190 },
    { hit: false, delayMs: 80, travelMs: 190 },
    { hit: true, delayMs: 0, travelMs: 180 },
  ]);
});

test('melee motions lunge to an apex, recover, then shake a hit defender briefly', () => {
  const hit = createBoardMeleeAnimation({
    id: 'melee-hit', attackerId: 'a', defenderId: 'd', hit: true, startedAt: 2000,
  });
  const miss = { ...hit, id: 'melee-miss', hit: false };
  assert.equal(sampleMeleeAnimation(hit, 2000).lungeCells, 0);
  assert.ok(sampleMeleeAnimation(hit, 2080).lungeCells > 0);
  assert.equal(sampleMeleeAnimation(hit, 2160).lungeCells, MELEE_LUNGE_CELLS);
  assert.ok(sampleMeleeAnimation(hit, 2200).defenderShakeCells !== 0);
  assert.equal(sampleMeleeAnimation(miss, 2200).defenderShakeCells, 0);
  assert.equal(sampleMeleeAnimation(hit, 2000 + meleeAnimationDurationMs()).active, false);
});
