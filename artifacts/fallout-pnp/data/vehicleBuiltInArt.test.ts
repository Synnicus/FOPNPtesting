import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import UPNG from 'upng-js';
import { composeVehicleSilhouetteArtwork } from './vehicleArtworkExtrusion.ts';
import { BUILT_IN_VEHICLES, vehicleBoardFootprint } from './vehicles.ts';
import { vehicleArtworkSource } from './vehicleArtSource.ts';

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
      // The hot air balloon looks the same from every side, so front and back reuse its side art.
      if (vehicle.id === 'hot_air_balloon' && (view === '-front' || view === '-back')) continue;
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

test('uploaded vehicle artwork stays ahead of bundled artwork', () => {
  const bundled = 'data:image/png;base64,bundled';
  assert.equal(vehicleArtworkSource({ mapIconDataUri: 'map-photo' }, undefined, undefined, bundled), 'map-photo');
  assert.equal(vehicleArtworkSource({ imageDataUri: 'board-photo' }, undefined, undefined, bundled), 'board-photo');
  assert.equal(vehicleArtworkSource({}, { portrait: 'catalog-photo' }, undefined, bundled), 'catalog-photo');
  assert.equal(vehicleArtworkSource({}, undefined, 'character-photo', bundled), 'character-photo');
  assert.equal(vehicleArtworkSource({}, undefined, undefined, bundled), bundled);
});

test('2D and 3D visualizers both select vehicle art through the shared resolver', () => {
  const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), '../components/tactical');
  const twoD = readFileSync(resolve(componentDir, 'BoardCanvas.tsx'), 'utf8');
  const threeD = readFileSync(resolve(componentDir, 'Board3DCanvas.tsx'), 'utf8');
  assert.match(twoD, /vehicleArtworkSource/);
  assert.match(twoD, /builtInVehicleTopUri\(builtInVehicleArtId\(ch\?\.vehicle\)\)/);
  assert.match(threeD, /vehicleArtworkSource/);
  assert.match(threeD, /loadBuiltInVehicleArt\(builtInId\)/);
});

test('customized built-in copies retain their source art without inheriting built-in behavior', () => {
  const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), '../components/tactical');
  const artResolver = readFileSync(resolve(componentDir, 'builtInVehicleArt.ts'), 'utf8');
  const equipment = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../app/(tabs)/equipment.tsx'), 'utf8');
  const vehicles = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'vehicles.ts'), 'utf8');
  assert.match(artResolver, /vehicle\?\.isCustom\s*\?\s*vehicle\.builtInCatalogId/);
  assert.match(equipment, /vehicle\.builtInCatalogId \?\? builtInVehicleCatalogId\(vehicle\)/);
  assert.match(vehicles, /snapshot\.builtInCatalogId \?\? \(!snapshot\.isCustom \? snapshot\.id : undefined\)/);
});

test('LAV-150 ST, Abrams and Dragoon artwork stays cropped inside transparent bounds', () => {
  for (const id of ['lav_150_st', 'm1a1_abrams', 'dragoon_apc']) {
    for (const view of views) {
      const suffix = view || '';
      const fill = readPng(`${id}${suffix}-fill.png`);
      const lines = readPng(`${id}${suffix}-lines.png`);
      const { width, height } = fill;
      assert.equal(lines.width, width, `${id}${suffix} layer widths match`);
      assert.equal(lines.height, height, `${id}${suffix} layer heights match`);
      let visible = 0, linePixels = 0;
      let minX = width, minY = height, maxX = -1, maxY = -1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        const fillAlpha = fill.pixels[offset + 3];
        const lineAlpha = lines.pixels[offset + 3];
        if (fillAlpha > 10) {
          visible++;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
        if (lineAlpha > 10) {
          linePixels++;
          assert.ok(fillAlpha > 0, `${id}${suffix} detail marks stay within the vehicle silhouette`);
        }
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          assert.equal(fillAlpha, 0, `${id}${suffix} fill background stays transparent at the canvas edge`);
          assert.equal(lineAlpha, 0, `${id}${suffix} detached line marks do not touch the canvas edge`);
        }
      }
      for (const [start, end] of [[0, Math.ceil(height * 0.12)], [Math.floor(height * 0.85), height]]) {
        const coverage = (y: number) => {
          let covered = 0;
          for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4;
            if (fill.pixels[offset + 3] > 10 || lines.pixels[offset + 3] > 10) covered++;
          }
          return covered;
        };
        for (let y = start; y < end;) {
          if (coverage(y) < width * 0.82) { y++; continue; }
          const markStart = y;
          while (y < end && coverage(y) >= width * 0.82) y++;
          const markEnd = y - 1;
          if (markEnd - markStart < 1 || markStart === 0 || markEnd === height - 1) continue;
          const average = Array.from({ length: markEnd - markStart + 1 }, (_, index) => coverage(markStart + index))
            .reduce((sum, count) => sum + count, 0) / (markEnd - markStart + 1);
          const adjacent = Math.max(coverage(markStart - 1), coverage(markEnd + 1));
          assert.ok(average < adjacent * 1.35, `${id}${suffix} has no detached horizontal edge marks`);
        }
      }
      assert.ok(visible > 1_500, `${id}${suffix} keeps a substantial vehicle silhouette`);
      assert.ok(linePixels > 100, `${id}${suffix} keeps legible internal detail`);
      const margin = Math.ceil(Math.min(width, height) * 0.01);
      assert.ok(minX >= margin && minY >= margin
        && maxX < width - margin && maxY < height - margin,
      `${id}${suffix} has a transparent crop margin`);
    }
  }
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
