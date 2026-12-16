import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cellAt, columnLetters, computeRegionBounds, isSectorCached, latToWorldY, lonToWorldX, mercatorAspect,
  mosaicPlacement, planMosaic, projectMercator, sectorGrid, tileDirectUrl, tilePlacement, tileProxyUrl,
  tileZoomForDisplay, unprojectMercator, visibleTiles, worldYToLat,
} from './mapTiles.ts';
import { mergeResync, normalizeGoogleMapData } from './googleMyMaps.ts';
import type { GoogleMyMapData } from '../context/types.ts';

const vegas = { minLon: -115.4, maxLon: -114.9, minLat: 35.9, maxLat: 36.4 };
const data = (coords: [number, number][]): GoogleMyMapData => ({
  syncedAt: 1,
  layers: [{ id: 'l', name: 'L' }],
  icons: [],
  placemarks: coords.map((c, i) => ({ id: `p${i}`, name: `P${i}`, description: '', layerId: 'l', kind: 'point' as const, coords: [c] })),
  visibility: {},
});

test('Web Mercator round-trips and puts the equator mid-map', () => {
  assert.equal(lonToWorldX(-180), 0);
  assert.equal(lonToWorldX(180), 1);
  assert.ok(Math.abs(latToWorldY(0) - 0.5) < 1e-12);
  assert.ok(Math.abs(worldYToLat(latToWorldY(36.1)) - 36.1) < 1e-9);
  const [fx, fy] = projectMercator(vegas, -115.15, 36.15);
  const [lon, lat] = unprojectMercator(vegas, fx, fy);
  assert.ok(Math.abs(lon + 115.15) < 1e-9 && Math.abs(lat - 36.15) < 1e-9);
});

test('region bounds cover every marker with padding and clamp to the Mercator limit', () => {
  const b = computeRegionBounds(data([[-115, 36], [-114, 37]]));
  assert.ok(b.minLon < -115 && b.maxLon > -114 && b.minLat < 36 && b.maxLat > 37);
  assert.deepEqual(computeRegionBounds(data([])), { minLon: -180, maxLon: 180, minLat: -85.0511, maxLat: 85.0511 });
  assert.ok(computeRegionBounds(data([[0, 89]])).maxLat <= 85.0511);
});

test('tile URLs and placement follow the XYZ scheme', () => {
  assert.equal(tileProxyUrl('https://api.test', 'sat', 5, 3, 4), 'https://api.test/api/maps/tile?layer=sat&z=5&x=3&y=4');
  assert.match(tileDirectUrl('map', 5, 3, 4), /lyrs=m&x=3&y=4&z=5$/);
  const whole = { minLon: -180, maxLon: 180, minLat: -85.0511, maxLat: 85.0511 };
  const t = tilePlacement(whole, 1, 1, 0);
  assert.ok(Math.abs(t.left - 0.5) < 1e-9 && Math.abs(t.width - 0.5) < 1e-9 && Math.abs(t.top) < 1e-3);
});

test('display zoom grows with on-screen size and visible tiles cover the viewport', () => {
  assert.ok(tileZoomForDisplay(vegas, 2000) > tileZoomForDisplay(vegas, 400));
  const z = tileZoomForDisplay(vegas, 800);
  const tiles = visibleTiles(vegas, z, { fx0: 0, fx1: 1, fy0: 0, fy1: 1 });
  assert.ok(tiles.length >= 1);
  assert.ok(Math.min(...tiles.map(t => t.left)) <= 1e-9 && Math.max(...tiles.map(t => t.left + t.width)) >= 1 - 1e-9);
  assert.ok(visibleTiles(vegas, 15, { fx0: -50, fx1: 50, fy0: -50, fy1: 50 }, 10).length <= 10);
});

test('mosaic plans stay within the per-axis tile budget and contain the bounds', () => {
  const plan = planMosaic(vegas);
  assert.ok(plan.x1 - plan.x0 + 1 <= 4 && plan.y1 - plan.y0 + 1 <= 4);
  const place = mosaicPlacement(vegas, plan);
  assert.ok(place.left <= 1e-9 && place.top <= 1e-9 && place.left + place.width >= 1 - 1e-9 && place.top + place.height >= 1 - 1e-9);
  const sectorPlan = planMosaic(sectorGrid(vegas).cells[0].bounds);
  assert.ok(sectorPlan.z > plan.z, 'a single sector is cached at higher detail than the whole region');
});

test('sector grid labels columns by letter and rows by number and locates cells', () => {
  assert.equal(columnLetters(0), 'A');
  assert.equal(columnLetters(26), 'AA');
  const grid = sectorGrid(vegas);
  assert.equal(grid.cells.length, grid.cols * grid.rows);
  assert.deepEqual(grid.cells.slice(0, 3).map(c => c.id), ['A1', 'B1', 'C1']);
  assert.equal(grid.cells[grid.cols].id, 'A2');
  assert.equal(cellAt(grid, 0.01, 0.01)?.id, 'A1');
  assert.equal(cellAt(grid, 0.999, 0.999)?.id, grid.cells.at(-1)?.id);
  assert.equal(cellAt(grid, 1.2, 0.5), null);
  assert.ok(Math.abs(mercatorAspect(vegas) - grid.cols / grid.rows) < 0.2);
});

test('sector cache status needs both Street and Satellite imagery', () => {
  const m = { z: 1, x0: 0, y0: 0, x1: 0, y1: 0, cachedAt: 1 };
  assert.equal(isSectorCached(undefined, 'A1'), false);
  assert.equal(isSectorCached({ A1: { ...m, map: 'x' } }, 'A1'), false);
  assert.equal(isSectorCached({ A1: { ...m, map: 'x', sat: 'y' } }, 'A1'), true);
});

test('region imagery survives normalization and rejects invalid caches', () => {
  const uri = 'data:image/jpeg;base64,AAAA';
  const good = { z: 12, x0: 700, y0: 1600, x1: 701, y1: 1601, map: uri, sat: uri, cachedAt: 5 };
  const base = { ...data([[-115, 36]]), region: { bounds: vegas, overview: good, sectors: { B3: good, bad: good, C1: { ...good, z: 30 }, D1: { ...good, map: 'https://evil', sat: undefined } } } };
  const out = normalizeGoogleMapData(base);
  assert.deepEqual(out?.region?.bounds, vegas);
  assert.equal(out?.region?.overview?.map, uri);
  assert.deepEqual(Object.keys(out?.region?.sectors ?? {}), ['B3']);
  assert.equal(normalizeGoogleMapData({ ...base, region: { bounds: { minLon: 5, maxLon: 1, minLat: 0, maxLat: 1 } } })?.region, undefined);
});

test('re-sync keeps caches while the region is unchanged and refits otherwise', () => {
  const prev = data([[-115, 36], [-114, 37]]);
  const bounds = computeRegionBounds(prev);
  const overview = { z: 8, x0: 1, y0: 1, x1: 2, y1: 2, map: 'data:image/jpeg;base64,AA', cachedAt: 1 };
  const withCache = { ...prev, region: { bounds, overview, sectors: {} } };
  const { visibility: _v, syncedAt: _s, ...same } = prev;
  assert.equal(mergeResync(withCache, same, 9).region?.overview, overview);
  const { visibility: _v2, syncedAt: _s2, ...moved } = data([[-100, 30], [-99, 31]]);
  const refit = mergeResync(withCache, moved, 9).region;
  assert.equal(refit?.overview, undefined);
  assert.ok(refit && refit.bounds.minLon > -101);
});
