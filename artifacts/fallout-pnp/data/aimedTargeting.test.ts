import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character, VehicleProfile } from '../context/types.ts';
import { TARGETED_CRIT_BONUS, TARGETED_CRIT_EFFECTS } from './criticals.ts';
import {
  AIMED_BODY_TARGETS,
  aimedBodyTarget,
  aimedTargetArchetype,
  aimedTargetHandWeaponIds,
  aimedTargetRegionPoint,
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
    assert.equal(TARGETED_CRIT_BONUS[target.bodyPart], 10);
    assert.equal(TARGETED_CRIT_EFFECTS[target.bodyPart].cripples, 'arm');
  }
  for (const key of ['leftLeg', 'rightLeg'] as const) {
    const target = byKey.get(key)!;
    assert.equal(target.bodyPart, 'legs');
    assert.equal(target.injuryLocation, key);
    assert.equal(target.rangedPenalty, 20);
    assert.equal(target.meleePenalty, 10);
    assert.equal(TARGETED_CRIT_BONUS[target.bodyPart], 20);
    assert.equal(TARGETED_CRIT_EFFECTS[target.bodyPart].cripples, 'leg');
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

test('a custom race profile diagram overrides inferred racial tags', () => {
  const customProfile = {
    id: 'custom-canid',
    name: 'Clockwork Hound',
    aimedTargetArchetype: 'robot',
  };
  assert.equal(aimedTargetArchetype(character({
    race: 'customRace',
    raceTags: ['race-wolf'],
    customRaceId: customProfile.id,
    customRaceProfile: customProfile as Character['customRaceProfile'],
  })), 'robot');

  assert.equal(aimedTargetArchetype(character({
    race: 'customRace',
    raceTags: ['race-wolf'],
    customRaceId: 'different-profile',
    customRaceProfile: customProfile as Character['customRaceProfile'],
  })), 'dog', 'a mismatched character snapshot does not override tag inference');
  assert.equal(aimedTargetArchetype(character({
    race: 'customRace',
    raceTags: ['race-wolf'],
  })), 'dog', 'legacy custom races still use their inferred tag diagram');
});

test('vehicle categories select car, military car, and tank diagrams', () => {
  const profile = (vehicleId: string): VehicleProfile => ({
    ...BUILT_IN_VEHICLES.find(item => item.id === vehicleId)!,
  });
  assert.equal(aimedTargetArchetype(character({ vehicle: profile('canyonero_suv') })), 'car');
  assert.equal(aimedTargetArchetype(character({ vehicle: profile('humvee') })), 'militaryCar');
  assert.equal(aimedTargetArchetype(character({ vehicle: profile('m1a1_abrams') })), 'tank');
});

test('target diagram reports the weapon held in each arm without inventing occupancy', () => {
  assert.deepEqual(aimedTargetHandWeaponIds({
    leftHandWeaponId: 'knife',
    rightHandWeaponId: 'pistol',
    equippedWeaponId: 'pistol',
  }), { left: 'knife', right: 'pistol' });
  assert.deepEqual(aimedTargetHandWeaponIds({
    equippedWeaponId: 'rifle',
  }), { left: undefined, right: 'rifle' });
  assert.deepEqual(aimedTargetHandWeaponIds({
    leftHandWeaponId: 'knife',
  }), { left: 'knife', right: undefined });
  assert.deepEqual(aimedTargetHandWeaponIds(null), { left: undefined, right: undefined });
});

test('vehicle system kinds map to distinct vehicle target regions', () => {
  const systems = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee')!.systems;
  const regions = systems.map((system, index) => vehicleSystemAimRegion(system, index));
  assert.ok(regions.some(region => region.includes('driver')));
  assert.ok(regions.some(region => region.includes('wheel')));
  assert.ok(regions.some(region => region.includes('engine')));
  assert.ok(regions.some(region => region.includes('hull')));
});

test('every target archetype has distinct left and right limb aim points', () => {
  const archetypes = [
    'humanoid', 'dog', 'robot', 'deathclaw', 'radscorpion', 'brahmin',
  ] as const;
  for (const archetype of archetypes) {
    const leftArm = aimedTargetRegionPoint(archetype, 'leftArm');
    const rightArm = aimedTargetRegionPoint(archetype, 'rightArm');
    const leftLeg = aimedTargetRegionPoint(archetype, 'leftLeg');
    const rightLeg = aimedTargetRegionPoint(archetype, 'rightLeg');
    const head = aimedTargetRegionPoint(archetype, 'head');
    const eyes = aimedTargetRegionPoint(archetype, 'eyes');
    const torso = aimedTargetRegionPoint(archetype, 'torso');

    assert.notDeepEqual(leftArm, rightArm, `${archetype} arm anchors must differ`);
    assert.notDeepEqual(leftLeg, rightLeg, `${archetype} leg anchors must differ`);
    assert.notDeepEqual(head, eyes, `${archetype} head and eye anchors must differ`);
    for (const point of [leftArm, rightArm, leftLeg, rightLeg, head, eyes, torso]) {
      assert.ok(point.x >= 0 && point.x <= 120, `${archetype} x anchor is within the figure`);
      assert.ok(point.y >= 0 && point.y <= 220, `${archetype} y anchor is within the figure`);
    }
  }
});

test('car, military-car, and tank system regions point to different vehicle features', () => {
  for (const archetype of ['car', 'militaryCar', 'tank'] as const) {
    const structure = aimedTargetRegionPoint(archetype, 'hull body');
    const controls = aimedTargetRegionPoint(archetype, 'driver controls cabin');
    const engine = aimedTargetRegionPoint(archetype, 'engine rear');
    const wheelOrTrack = aimedTargetRegionPoint(
      archetype,
      archetype === 'tank' ? 'track 1' : 'wheel tire 1',
    );
    const secondWheelOrTrack = aimedTargetRegionPoint(
      archetype,
      archetype === 'tank' ? 'track 2' : 'wheel tire 2',
    );

    assert.notDeepEqual(structure, controls);
    assert.notDeepEqual(structure, engine);
    assert.notDeepEqual(wheelOrTrack, secondWheelOrTrack);
  }
});
