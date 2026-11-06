import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character, VehicleProfile } from '../context/types.ts';
import {
  AIMED_BODY_TARGETS,
  aimedBodyTarget,
  aimedTargetArchetype,
  vehicleSystemAimRegion,
} from './aimedTargeting.ts';
import { BUILT_IN_VEHICLES } from './vehicles.ts';

const character = (overrides: Partial<Character> = {}): Character => ({
  id: 'target',
  name: 'Target',
  type: 'npc',
  race: 'human',
  raceTags: [],
  vehicle: undefined,
  ...overrides,
} as Character);

test('aimed body zones preserve manual penalties and map side-specific injuries', () => {
  assert.deepEqual(AIMED_BODY_TARGETS.map(target => target.key), [
    'torso', 'head', 'eyes', 'groin', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg',
  ]);

  const byKey = new Map(AIMED_BODY_TARGETS.map(target => [target.key, target]));
  for (const key of ['leftArm', 'rightArm'] as const) {
    const target = byKey.get(key)!;
    assert.equal(target.bodyPart, 'arms');
    assert.equal(target.injuryLocation, key);
    assert.equal(target.rangedPenalty, 30);
    assert.equal(target.meleePenalty, 15);
  }
  for (const key of ['leftLeg', 'rightLeg'] as const) {
    const target = byKey.get(key)!;
    assert.equal(target.bodyPart, 'legs');
    assert.equal(target.injuryLocation, key);
    assert.equal(target.rangedPenalty, 20);
    assert.equal(target.meleePenalty, 10);
  }
  assert.equal(byKey.get('eyes')?.rangedPenalty, 60);
  assert.equal(byKey.get('head')?.rangedPenalty, 40);
  assert.equal(byKey.get('groin')?.rangedPenalty, 30);
  assert.equal(byKey.get('torso')?.rangedPenalty, 0);
  assert.equal(aimedBodyTarget('leftArm')?.injuryLocation, 'leftArm');
  assert.equal(aimedBodyTarget('unknown'), null);
});

test('racial tags select the correct creature diagram, with humanoid as the safe default', () => {
  const cases: Array<[Partial<Character>, string]> = [
    [{ race: 'human' }, 'humanoid'],
    [{ race: 'ghoul' }, 'humanoid'],
    [{ race: 'superMutant' }, 'humanoid'],
    [{ race: 'dog' }, 'dog'],
    [{ race: 'customRace', raceTags: ['race-coyote'] }, 'dog'],
    [{ race: 'customRace', raceTags: ['RACE-WOLF'] }, 'dog'],
    [{ race: 'robot' }, 'robot'],
    [{ race: 'deathclaw' }, 'deathclaw'],
    [{ race: 'radscorpion' }, 'radscorpion'],
    [{ race: 'brahmin' }, 'brahmin'],
  ];
  for (const [overrides, expected] of cases) {
    assert.equal(aimedTargetArchetype(character(overrides)), expected);
  }
});

test('vehicle categories select car, military car, and tank diagrams', () => {
  const profile = (vehicleId: string): VehicleProfile => ({
    ...BUILT_IN_VEHICLES.find(item => item.id === vehicleId)!,
  });
  assert.equal(aimedTargetArchetype(character({ vehicle: profile('canyonero_suv') })), 'car');
  assert.equal(aimedTargetArchetype(character({ vehicle: profile('humvee') })), 'militaryCar');
  assert.equal(aimedTargetArchetype(character({ vehicle: profile('m1a1_abrams') })), 'tank');
});

test('vehicle system kinds map to distinct vehicle target regions', () => {
  const systems = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee')!.systems;
  const regions = systems.map((system, index) => vehicleSystemAimRegion(system, index));
  assert.ok(regions.some(region => region.includes('driver')));
  assert.ok(regions.some(region => region.includes('wheel')));
  assert.ok(regions.some(region => region.includes('engine')));
  assert.ok(regions.some(region => region.includes('hull')));
});
