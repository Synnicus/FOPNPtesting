import type { GoogleMapGeoBounds, GoogleMapMosaic, GoogleMyMapData } from '../context/types.ts';

export const TILE_SIZE = 256;
export const MAX_TILE_ZOOM = 20;
export const MAX_MOSAIC_TILES_PER_AXIS = 4;
export const MAX_SECTORS = 48;
const MAX_LAT = 85.0511;

export type ImageryLayer = 'map' | 'sat';
export const LAYER_CODE: Record<ImageryLayer, 'm' | 's'> = { map: 'm', sat: 's' };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ─── Web Mercator ─────────────────────────────────────────────────────────────
/** Longitude to world X in [0,1]. */
export const lonToWorldX = (lon: number) => (clamp(lon, -180, 180) + 180) / 360;
/** Latitude to world Y in [0,1], y down. */
export function latToWorldY(lat: number): number {
  const rad = (clamp(lat, -MAX_LAT, MAX_LAT) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}
export const worldXToLon = (x: number) => x * 360 - 180;
export const worldYToLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

export interface WorldRect { x0: number; x1: number; y0: number; y1: number }

export function worldRect(b: GoogleMapGeoBounds): WorldRect {
  return { x0: lonToWorldX(b.minLon), x1: lonToWorldX(b.maxLon), y0: latToWorldY(b.maxLat), y1: latToWorldY(b.minLat) };
}

/** Width/height ratio of the bounds once projected to Web Mercator. */
export function mercatorAspect(b: GoogleMapGeoBounds): number {
  const r = worldRect(b);
  return Math.max(0.05, (r.x1 - r.x0) / Math.max(1e-9, r.y1 - r.y0));
}

/** Position of a coordinate inside the bounds as fractions [0,1], y down. */
export function projectMercator(b: GoogleMapGeoBounds, lon: number, lat: number): [number, number] {
  const r = worldRect(b);
  return [(lonToWorldX(lon) - r.x0) / (r.x1 - r.x0), (latToWorldY(lat) - r.y0) / (r.y1 - r.y0)];
}

/** Inverse of projectMercator. */
export function unprojectMercator(b: GoogleMapGeoBounds, fx: number, fy: number): [number, number] {
  const r = worldRect(b);
  return [worldXToLon(r.x0 + fx * (r.x1 - r.x0)), worldYToLat(r.y0 + fy * (r.y1 - r.y0))];
}

// ─── Region bounding box ──────────────────────────────────────────────────────
/** Bounding box over every placemark coordinate, padded 6% (at least 0.01°). */
export function computeRegionBounds(data: Pick<GoogleMyMapData, 'placemarks'>): GoogleMapGeoBounds {
  let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
  for (const p of data.placemarks) for (const [lon, lat] of p.coords) {
    minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
  }
  if (minLon > maxLon) return { minLon: -180, maxLon: 180, minLat: -MAX_LAT, maxLat: MAX_LAT };
  const padLon = Math.max((maxLon - minLon) * 0.06, 0.01);
  const padLat = Math.max((maxLat - minLat) * 0.06, 0.01);
  return {
    minLon: Math.max(-180, minLon - padLon),
    maxLon: Math.min(180, maxLon + padLon),
    minLat: Math.max(-MAX_LAT, minLat - padLat),
    maxLat: Math.min(MAX_LAT, maxLat + padLat),
  };
}

export const sameBounds = (a: GoogleMapGeoBounds, b: GoogleMapGeoBounds) =>
  ['minLon', 'maxLon', 'minLat', 'maxLat'].every(k => Math.abs(a[k as keyof GoogleMapGeoBounds] - b[k as keyof GoogleMapGeoBounds]) < 1e-9);

// ─── Tile URLs ────────────────────────────────────────────────────────────────
export type MapTileTheme = 'green' | 'amber';

/** Street-view colours per phosphor theme: dark water, mid-tone land, bright roads and borders. */
const MAP_THEME_COLORS: Record<MapTileTheme, { water: string; land: string; road: string; roadEdge: string }> = {
  green: { water: '020602', land: '0F2B14', road: '39FF88', roadEdge: '0A3A18' },
  amber: { water: '080401', land: '2B1B06', road: 'FFC857', roadEdge: '3A2606' },
};

/** Google `apistyle` rules: country borders 3px, state/province borders 1.5px. */
export function mapThemeStyle(theme: MapTileTheme): string {
  const c = MAP_THEME_COLORS[theme];
  const argb = (hex: string) => `#ff${hex.toLowerCase()}`;
  return [
    `s.t:6|s.e:g|p.c:${argb(c.water)}`,
    `s.t:5|s.e:g|p.c:${argb(c.land)}`,
    `s.t:2|s.e:g|p.c:${argb(c.land)}`,
    `s.t:3|s.e:g.f|p.c:${argb(c.road)}`,
    `s.t:3|s.e:g.s|p.c:${argb(c.roadEdge)}`,
    `s.t:17|s.e:g.s|p.c:${argb(c.road)}|p.w:3`,
    `s.t:18|s.e:g.s|p.c:${argb(c.road)}|p.w:1.5`,
    `s.e:l.t.f|p.c:${argb(c.road)}`,
    `s.e:l.t.s|p.c:${argb(c.water)}`,
  ].join(',');
}

const themeQuery = (layer: ImageryLayer, theme?: MapTileTheme) => (layer === 'map' && theme ? `&theme=${theme}` : '');

export function tileProxyUrl(base: string, layer: ImageryLayer, z: number, x: number, y: number, theme?: MapTileTheme): string {
  return `${base}/api/maps/tile?layer=${layer}&z=${z}&x=${x}&y=${y}${themeQuery(layer, theme)}`;
}

/** Direct public Google tile URL, used only for on-screen display when the API server is unreachable. */
export function tileDirectUrl(layer: ImageryLayer, z: number, x: number, y: number, theme?: MapTileTheme): string {
  const style = layer === 'map' && theme ? `&apistyle=${encodeURIComponent(mapThemeStyle(theme))}` : '';
  return `https://mt${(x + y) % 4}.google.com/vt/lyrs=${LAYER_CODE[layer]}&x=${x}&y=${y}&z=${z}${style}`;
}

/** Largest viewer zoom that still adds tile detail (street level, tile zoom 20). */
export function maxViewZoom(b: GoogleMapGeoBounds, displayWidthPx: number): number {
  const r = worldRect(b);
  const worldPx = Math.max(1e-9, r.x1 - r.x0) * TILE_SIZE;
  return clamp((2 ** MAX_TILE_ZOOM * worldPx) / Math.max(1, displayWidthPx), 40, 20000);
}

// ─── Visible tiles ────────────────────────────────────────────────────────────
/** Tile zoom whose 256px tiles roughly match the on-screen size of the bounds. */
export function tileZoomForDisplay(b: GoogleMapGeoBounds, displayWidthPx: number): number {
  const r = worldRect(b);
  const worldPx = Math.max(1e-9, r.x1 - r.x0) * TILE_SIZE;
  return clamp(Math.ceil(Math.log2(Math.max(1, displayWidthPx) / worldPx)), 0, MAX_TILE_ZOOM);
}

export interface PlacedTile { z: number; x: number; y: number; left: number; top: number; width: number; height: number }

/** Placement of tile (z,x,y) relative to the bounds as fractions (may fall outside 0..1). */
export function tilePlacement(b: GoogleMapGeoBounds, z: number, x: number, y: number, spanX = 1, spanY = 1): PlacedTile {
  const r = worldRect(b);
  const n = 2 ** z;
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  return { z, x, y, left: (x / n - r.x0) / w, top: (y / n - r.y0) / h, width: spanX / n / w, height: spanY / n / h };
}

/** Tiles at zoom z covering a viewport rectangle given in bounds fractions; capped to keep rendering bounded. */
export function visibleTiles(
  b: GoogleMapGeoBounds,
  z: number,
  view: { fx0: number; fx1: number; fy0: number; fy1: number },
  maxTiles = 80,
): PlacedTile[] {
  const r = worldRect(b);
  const n = 2 ** z;
  const wx0 = r.x0 + view.fx0 * (r.x1 - r.x0);
  const wx1 = r.x0 + view.fx1 * (r.x1 - r.x0);
  const wy0 = r.y0 + view.fy0 * (r.y1 - r.y0);
  const wy1 = r.y0 + view.fy1 * (r.y1 - r.y0);
  const tx0 = clamp(Math.floor(wx0 * n), 0, n - 1);
  const tx1 = clamp(Math.floor(wx1 * n), 0, n - 1);
  const ty0 = clamp(Math.floor(wy0 * n), 0, n - 1);
  const ty1 = clamp(Math.floor(wy1 * n), 0, n - 1);
  const out: PlacedTile[] = [];
  for (let y = ty0; y <= ty1; y += 1) for (let x = tx0; x <= tx1; x += 1) {
    if (out.length >= maxTiles) return out;
    out.push(tilePlacement(b, z, x, y));
  }
  return out;
}

// ─── Mosaic planning (offline caches) ─────────────────────────────────────────
export interface MosaicPlan { z: number; x0: number; y0: number; x1: number; y1: number }

/** Highest zoom at which the bounds span at most `maxPerAxis` tiles per axis. */
export function planMosaic(b: GoogleMapGeoBounds, maxPerAxis = MAX_MOSAIC_TILES_PER_AXIS): MosaicPlan {
  const r = worldRect(b);
  for (let z = MAX_TILE_ZOOM; z >= 0; z -= 1) {
    const n = 2 ** z;
    const x0 = clamp(Math.floor(r.x0 * n), 0, n - 1);
    const x1 = clamp(Math.floor(r.x1 * n - 1e-9), x0, n - 1);
    const y0 = clamp(Math.floor(r.y0 * n), 0, n - 1);
    const y1 = clamp(Math.floor(r.y1 * n - 1e-9), y0, n - 1);
    if (x1 - x0 + 1 <= maxPerAxis && y1 - y0 + 1 <= maxPerAxis) return { z, x0, y0, x1, y1 };
  }
  return { z: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
}

export const mosaicTileCount = (m: MosaicPlan) => (m.x1 - m.x0 + 1) * (m.y1 - m.y0 + 1);

/** Where a stitched mosaic image sits relative to the map bounds. */
export function mosaicPlacement(b: GoogleMapGeoBounds, m: GoogleMapMosaic | MosaicPlan): PlacedTile {
  return tilePlacement(b, m.z, m.x0, m.y0, m.x1 - m.x0 + 1, m.y1 - m.y0 + 1);
}

// ─── Tactical sector grid ─────────────────────────────────────────────────────
export interface GridCell {
  id: string;
  col: number;
  row: number;
  /** Fractions of the map bounds. */
  fx0: number; fy0: number; fx1: number; fy1: number;
  bounds: GoogleMapGeoBounds;
}
export interface SectorGrid { cols: number; rows: number; cells: GridCell[] }

export function columnLetters(col: number): string {
  let n = col;
  let out = '';
  do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return out;
}
export const cellId = (col: number, row: number) => `${columnLetters(col)}${row + 1}`;

/** Roughly square cells (in Mercator space) with the longer side split into `longSide` cells. */
export function sectorGrid(b: GoogleMapGeoBounds, longSide = 8): SectorGrid {
  const aspect = mercatorAspect(b);
  const cols = aspect >= 1 ? longSide : Math.max(1, Math.round(longSide * aspect));
  const rows = aspect >= 1 ? Math.max(1, Math.round(longSide / aspect)) : longSide;
  const cells: GridCell[] = [];
  for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1) {
    const fx0 = col / cols, fx1 = (col + 1) / cols, fy0 = row / rows, fy1 = (row + 1) / rows;
    const [minLon, maxLat] = unprojectMercator(b, fx0, fy0);
    const [maxLon, minLat] = unprojectMercator(b, fx1, fy1);
    cells.push({ id: cellId(col, row), col, row, fx0, fy0, fx1, fy1, bounds: { minLon, maxLon, minLat, maxLat } });
  }
  return { cols, rows, cells };
}

export function cellAt(grid: SectorGrid, fx: number, fy: number): GridCell | null {
  if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return null;
  const col = Math.min(grid.cols - 1, Math.floor(fx * grid.cols));
  const row = Math.min(grid.rows - 1, Math.floor(fy * grid.rows));
  return grid.cells[row * grid.cols + col] ?? null;
}

export const isSectorCached = (sectors: Record<string, GoogleMapMosaic> | undefined, id: string) =>
  Boolean(sectors?.[id]?.map && sectors[id].sat);
