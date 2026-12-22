import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRecordIndex, type Fo3Record } from './esm.ts';
import { isFo3VehicleModel, normalizeFo3MeshPath, searchFo3VehicleMeshes } from './vehicleModels.ts';

test('normalizes local FO3/FNV mesh paths and validates persisted engine recipes', () => {
  assert.equal(normalizeFo3MeshPath('/meshes/Vehicles/JunkCar.NIF'), 'meshes\\Vehicles\\JunkCar.NIF');
  assert.equal(normalizeFo3MeshPath('vehicles\\car.nif'), 'meshes\\vehicles\\car.nif');

  assert.equal(isFo3VehicleModel({
    formId: 0x1234,
    meshPath: 'meshes\\vehicles\\junkcar.nif',
    displayName: 'Junk Car',
    scale: 1.25,
    rotationOffset: -90,
  }), true);
  assert.equal(isFo3VehicleModel({
    meshPath: 'textures\\car.dds',
    displayName: 'Not a mesh',
    scale: 1,
    rotationOffset: 0,
  }), false);
  assert.equal(isFo3VehicleModel({
    meshPath: 'meshes\\vehicles\\car.nif',
    displayName: 'Car',
    scale: 100,
    rotationOffset: 0,
  }), false);
});

test('searches loaded vehicle/static records and raw NIF paths without duplicating paths', () => {
  const records: Fo3Record[] = [
    {
      type: 'STAT',
      formId: 0x1234,
      plugin: 'FalloutNV.esm',
      editorId: 'JunkCar01',
      name: 'Junk Car',
      model: 'Vehicles\\JunkCar.nif',
    },
    {
      type: 'ACTI',
      formId: 0x5678,
      plugin: 'FalloutNV.esm',
      editorId: 'Campfire01',
      name: 'Campfire',
      model: 'Architecture\\Campfire.nif',
    },
  ];
  const index = buildRecordIndex([{ name: 'FalloutNV.esm', records }]);
  const choices = searchFo3VehicleMeshes(index, [
    'meshes\\vehicles\\junkcar.nif',
    'meshes\\vehicles\\motorcycle.nif',
    'meshes\\architecture\\campfire.nif',
  ], '');

  assert.deepEqual(choices.map(choice => choice.meshPath), [
    'meshes\\Vehicles\\JunkCar.nif',
    'meshes\\vehicles\\motorcycle.nif',
  ]);
  assert.equal(choices[0].formId, 0x1234);
  assert.equal(searchFo3VehicleMeshes(index, ['meshes\\vehicles\\motorcycle.nif'], 'motorcycle')[0]?.displayName, 'motorcycle');
});
