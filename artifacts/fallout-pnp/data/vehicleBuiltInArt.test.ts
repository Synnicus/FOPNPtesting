import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import UPNG from 'upng-js';
import { composeVehicleSilhouetteArtwork } from './vehicleArtworkExtrusion.ts';
import { BUILT_IN_VEHICLES, vehicleBoardFootprint } from './vehicles.ts';

const artDir = dirname(fileURLToPath(import.meta.url)) + '/../assets/images/vehicle-token-art/';
const artPath = (name: string) => `${artDir}${name}`;
const views = ['', '-front', '-back', '-side'];

function readPng(name: string) {
  const bytes = readFileSync(artPath(name));
  const decoded = UPNG.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return { width: decoded.width, height: decoded.height, pixels: new Uint8Array(UPNG.toRGBA8(decoded)[0]) };
}

test('every built-in vehicle has top, front, back and side art with matching layers', () => {
  const mapping = readFileSync(dirname(fileURLToPath(import.meta.url)) + '/vehicleTokenArt.ts', 'utf8');
  for (const vehicle of BUILT_IN_VEHICLES) {
    assert.ok(mapping.includes(`  ${vehicle.id}: {`), `${vehicle.id} is mapped`);
    for (const view of views) {
      const fillName = `${vehicle.id}${view}-fill.png`, lineName = `${vehicle.id}${view}-lines.png`;
      assert.ok(existsSync(artPath(fillName)) && existsSync(artPath(lineName)), `${vehicle.id}${view} files exist`);
      assert.ok(mapping.includes(fillName) && mapping.includes(lineName), `${vehicle.id}${view} is mapped`);
      const fill = readPng(fillName), lines = readPng(lineName);
      assert.equal(fill.width, lines.width);
      assert.equal(fill.height, lines.height);
      let bodyPixels = 0, linePixels = 0, brightBodyPixels = 0;
      for (let offset = 0; offset < fill.pixels.length; offset += 4) {
        if (fill.pixels[offset + 3] > 10) { bodyPixels++; if (fill.pixels[offset] > 10) brightBodyPixels++; }
        if (lines.pixels[offset + 3] > 10) linePixels++;
      }
      assert.ok(bodyPixels > 1500 && linePixels > 100, `${vehicle.id}${view} has a body and detail lines`);
      assert.equal(brightBodyPixels, 0, `${vehicle.id}${view} body layer is a black silhouette`);
    }
  }
});

test('silhouette composition draws white detail lines over a black body', () => {
  const fill = { width: 2, height: 1, pixels: new Uint8Array([0, 0, 0, 255, 0, 0, 0, 0]) };
  const lines = { width: 2, height: 1, pixels: new Uint8Array([255, 255, 255, 255, 255, 255, 255, 0]) };
  const body = composeVehicleSilhouetteArtwork(fill, { ...lines, pixels: new Uint8Array(8) });
  assert.deepEqual([...body!.pixels], [0, 0, 0, 255, 0, 0, 0, 0]);
  assert.deepEqual([...composeVehicleSilhouetteArtwork(fill, lines)!.pixels].slice(0, 4), [255, 255, 255, 255]);
  assert.equal(composeVehicleSilhouetteArtwork(fill, { width: 1, height: 1, pixels: new Uint8Array(4) }), null);
});

test('built-in vehicle board sizes keep real-world relative scale', () => {
  const size = (id: string) => {
    const vehicle = BUILT_IN_VEHICLES.find(candidate => candidate.id === id)!;
    const { width, length } = vehicleBoardFootprint(vehicle);
    return { width, length, area: width * length };
  };
  assert.ok(size('m1a1_abrams').length > size('m551_sheridan').length || size('m1a1_abrams').width > size('m551_sheridan').width);
  assert.ok(size('m1a1_abrams').area > size('humvee').area);
  assert.ok(size('bus').length > size('half_ton_truck').length);
  assert.ok(size('truck_cab_trailer').length >= size('bus').length);
  assert.ok(size('hot_air_balloon').width > size('ultralight').length);
  assert.ok(size('sport_hawg').area < size('corvega_highwayman').area);
  assert.deepEqual([size('sport_hawg').width, size('canoe').width], [1, 1]);
});
