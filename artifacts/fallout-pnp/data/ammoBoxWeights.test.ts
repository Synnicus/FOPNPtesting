import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AMMO_TYPES, getAmmoBoxWeightFields, type AmmoWeightProfile } from './ammo.ts';
import { getAmmoRoundWeight } from './inventory.ts';
import type { CharacterInventoryItem } from '../context/types.ts';

// Fallout PnP 2.0, pp. 101–103: the ammo table defines Vol as rounds per box.
// The manual does not provide a pounds-per-box value; that remains campaign-editable.
const MANUAL_ROUNDS_PER_BOX: Record<string, number> = {
  bb: 100, arrow: 5, dart: 5, bolt: 5, speargun_bolt: 1, '22': 50,
  '223_fmj': 20, '223_ap': 20, '308': 50, '357_magnum': 50, '38': 10,
  '44_magnum_jhp': 20, '44_magnum_ap': 20, '45': 50, '50': 100,
  '50_uc': 100, '50_bmg': 100, '12ga_buckshot': 20, '12ga_slugs': 20,
  '12ga_emp': 20, '12ga_rubber': 20, '2mm_ec': 20, '47mm_caseless': 20,
  '5mm': 50, '556mm': 50, '762mm': 50, '765mm': 50, '9mm_jhp': 20,
  '9mm_ap': 20, '9mm_ball': 20, '10mm_jhp': 20, '10mm_ap': 20,
  '14mm_jhp': 20, '14mm_ap': 20, hn_needler: 10, hn_needler_ap: 10,
  hn_needler_poison: 10, hn_needler_biotoxin: 10, rocket_explosive: 10,
  rocket_ap: 10, rocket_emp: 10, tow_ii_rocket: 5, '40mm_frag': 5,
  '40mm_plasma': 5, '40mm_pulse': 5, '51mm_explosive_mortar': 5,
  '51mm_gas_mortar': 5, '60mm_explosive_mortar': 5, '60mm_plasma_mortar': 5,
  '60mm_pulse_mortar': 5, flamer_fire_pack: 10, flamer_plasma_pack: 10,
  flamer_poison_gas_pack: 5, small_energy_cell: 20, micro_fusion_cell: 20,
};

test('every built-in ammo box quantity matches the manual Volume entry', () => {
  assert.deepEqual(Object.fromEntries(AMMO_TYPES.map(ammo => [ammo.id, ammo.volume])), MANUAL_ROUNDS_PER_BOX);
  assert.equal(AMMO_TYPES.length, 55);
});

test('ammunition editor defaults package count to manual Volume and derives per-round weight', () => {
  const ammo = AMMO_TYPES.find(item => item.id === '5mm')!;
  assert.deepEqual(getAmmoBoxWeightFields(ammo), {
    weightPerBox: 1,
    roundsPerBox: 50,
    weightPerRound: 0.02,
  });
  assert.deepEqual(getAmmoBoxWeightFields(ammo, { mode: 'box', weightPerBox: 2.5, roundsPerBox: 50 }), {
    weightPerBox: 2.5,
    roundsPerBox: 50,
    weightPerRound: 0.05,
  });
  assert.equal(getAmmoRoundWeight({ category: 'ammo', itemId: ammo.id, quantity: 200 }, {
    mode: 'box', weightPerBox: 2.5, roundsPerBox: 50,
  }), 0.05);
});

test('legacy per-round profiles can transition to editable boxes without changing their unit weight', () => {
  const ammo = AMMO_TYPES.find(item => item.id === '5mm')!;
  const fields = getAmmoBoxWeightFields(ammo, { mode: 'round', weightPerRound: 0.08 });
  assert.deepEqual(fields, { weightPerBox: 4, roundsPerBox: 50, weightPerRound: 0.08 });
  const migrated: AmmoWeightProfile = { mode: 'box', weightPerBox: fields.weightPerBox, roundsPerBox: fields.roundsPerBox };
  assert.equal(getAmmoRoundWeight({ category: 'ammo', itemId: ammo.id, quantity: 1 } as CharacterInventoryItem, migrated), 0.08);
});

test('equipment owns all-ammo box weight editing and Campaign no longer shows a separate manager', () => {
  const equipment = readFileSync(decodeURIComponent(new URL('../app/(tabs)/equipment.tsx', import.meta.url).pathname), 'utf8');
  const campaign = readFileSync(decodeURIComponent(new URL('../app/(tabs)/campaign.tsx', import.meta.url).pathname), 'utf8');
  const options = readFileSync(decodeURIComponent(new URL('../components/CampaignOptionsModal.tsx', import.meta.url).pathname), 'utf8');
  assert.match(equipment, /equipment-ammo-weight-box-/);
  assert.match(equipment, /equipment-ammo-rounds-box-/);
  assert.match(equipment, /weightEnabled \? <View testID=\{`equipment-ammo-package-/);
  assert.ok(equipment.includes('setAmmoWeightProfile(item.id, profile)'));
  assert.ok(equipment.includes('ammoWeightProfiles[item.id]'));
  assert.ok(options.includes('testID="ammo-weight-toggle"'));
  assert.ok(options.includes('onValueChange={setAmmoWeightEnabled}'));
  assert.doesNotMatch(campaign, /campaign-ammo-weights-open|CampaignAmmoWeightsPanel|Manage Ammunition Weights/);
});

