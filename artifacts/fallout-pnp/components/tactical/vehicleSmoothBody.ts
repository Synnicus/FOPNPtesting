import * as THREE from 'three';
import { smoothedVehicleOutline, type AlphaMask, type RgbaArtwork } from '../../data/vehicleArtworkExtrusion.ts';

export type SmoothBodyView = 'top' | 'right' | 'left' | 'front' | 'back';

/** Side, front and back silhouettes that carve the extruded footprint into the vehicle's real profile. */
export interface VehicleSilhouetteViews {
  side: RgbaArtwork;
  front: RgbaArtwork;
  back: RgbaArtwork;
}

const PROFILE_BINS = 48;
const SOLID_ALPHA = 40;

/** One flat-roofed slab of the vehicle: a height range plus the share of the top-view footprint it covers. */
export interface VehicleLayer {
  /** Height range as fractions of the side-art height (0 = ground). */
  y0: number;
  y1: number;
  /** Length span as fractions of the footprint, 0 = front. */
  zStart: number;
  zEnd: number;
  /** Width as a fraction of the footprint, centered. */
  width: number;
}

/** Hand-tuned slab plans for built-in vehicles whose automatic split is wrong. 'single' means one plain slab. */
export const VEHICLE_LAYER_OVERRIDES: Record<string, 'single' | VehicleLayer[]> = {
  dune_buggy: 'single', canyonero_suv: 'single', corvega_highwayman: 'single',
  crotchrocket: 'single', indian_chief: 'single', sport_hawg: 'single', chopper: 'single',
  lav_150_st: 'single', dragoon_apc: 'single', ultralight: 'single',
  // Basket below the point where the ropes meet the envelope; envelope above.
  hot_air_balloon: [
    { y0: 0, y1: 0.5, zStart: 0.32, zEnd: 0.68, width: 0.36 },
    { y0: 0.5, y1: 0.98, zStart: 0.04, zEnd: 0.96, width: 0.92 },
  ],
  // Hull, then a wide turret base, then the narrower sloped turret roof.
  bradley_m2_ifv: [
    { y0: 0, y1: 0.48, zStart: 0.03, zEnd: 0.97, width: 0.92 },
    { y0: 0.48, y1: 0.62, zStart: 0.35, zEnd: 0.82, width: 0.68 },
    { y0: 0.62, y1: 0.7, zStart: 0.45, zEnd: 0.77, width: 0.55 },
  ],
};

/**
 * Splits the vehicle into one or two flat-roofed slabs (e.g. hull + turret, or basket + balloon)
 * using the side and front/back silhouettes. Each slab keeps a constant footprint so roofs stay flush.
 */
export function planVehicleLayers(views: VehicleSilhouetteViews): VehicleLayer[] {
  const solid = (art: RgbaArtwork, x: number, y: number) => art.pixels[(y * art.width + x) * 4 + 3] > SOLID_ALPHA;
  const rows: Array<{ y: number; a: number; b: number; w: number }> = [];
  const side = views.side;
  for (let bin = 0; bin < PROFILE_BINS; bin++) {
    const yFrac = (bin + 0.5) / PROFILE_BINS;
    const sy = Math.min(side.height - 1, Math.floor((1 - yFrac) * side.height));
    let min = side.width, max = -1;
    for (let x = 0; x < side.width; x++) if (solid(side, x, sy)) { min = Math.min(min, x); max = Math.max(max, x); }
    if (max < 0) continue;
    let w = 0;
    for (const art of [views.front, views.back]) {
      const y = Math.min(art.height - 1, Math.floor((1 - yFrac) * art.height));
      let lo = art.width, hi = -1;
      for (let x = 0; x < art.width; x++) if (solid(art, x, y)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      if (hi >= 0) w = Math.max(w, (hi - lo + 1) / art.width);
    }
    if (w <= 0) continue;
    // The side art's front is its right edge.
    rows.push({ y: yFrac, a: 1 - (max + 1) / side.width, b: 1 - min / side.width, w });
  }
  if (!rows.length) return [];
  const step = 1 / PROFILE_BINS;
  const make = (set: typeof rows, y0: number, y1: number): VehicleLayer => ({
    y0, y1,
    zStart: Math.min(...set.map(r => r.a)), zEnd: Math.max(...set.map(r => r.b)),
    width: Math.max(...set.map(r => r.w)),
  });
  const top = rows[rows.length - 1].y + step / 2;
  const variance = (set: typeof rows) => {
    if (!set.length) return 0;
    const mean = (f: (r: typeof rows[number]) => number) => set.reduce((t, r) => t + f(r), 0) / set.length;
    const ml = mean(r => r.b - r.a), mw = mean(r => r.w);
    return set.reduce((t, r) => t + (r.b - r.a - ml) ** 2 + (r.w - mw) ** 2, 0);
  };
  const whole = variance(rows);
  let best = -1, bestCost = whole;
  for (let i = 3; i < rows.length - 3; i++) {
    const cost = variance(rows.slice(0, i)) + variance(rows.slice(i));
    if (cost < bestCost) { bestCost = cost; best = i; }
  }
  // Only split when two slabs describe the silhouette clearly better than one.
  if (best < 0 || whole - bestCost < whole * 0.35) return [make(rows, 0, top)];
  const split = rows[best].y - step / 2;
  return [make(rows.slice(0, best), 0, split), make(rows.slice(best), split, top)];
}

export interface SmoothVehicleBody {
  /** Solid bevelled body in the vehicle's tint colour. */
  body: THREE.BufferGeometry;
  /** Per-view overlay geometry with projected UVs and a vertex alpha that fades art out toward curved corners. */
  views: Partial<Record<SmoothBodyView, THREE.BufferGeometry>>;
}

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * Builds a rounded vehicle body from the artwork silhouette: smoothed outline, bevelled top edge,
 * and one projected overlay surface per view (top, left/right sides, front, back).
 * The vehicle's front points toward -Z, matching the board's token convention.
 */
export function buildSmoothVehicleBody(
  mask: AlphaMask,
  width: number,
  length: number,
  height: number,
  baseY = 0.05,
  silhouettes?: VehicleSilhouetteViews,
  layerOverride?: 'single' | VehicleLayer[],
): SmoothVehicleBody | null {
  if (!(width > 0) || !(length > 0) || !(height > 0)) return null;
  const toWorldX = (x: number) => -width / 2 + (x / mask.width) * width;
  const toWorldZ = (y: number) => -length / 2 + (y / mask.height) * length;
  const plan = Array.isArray(layerOverride) ? layerOverride : layerOverride === 'single' || !silhouettes ? [] : planVehicleLayers(silhouettes);
  const layers: VehicleLayer[] = plan.length ? plan : [{ y0: 0, y1: 1, zStart: 0, zEnd: 1, width: 1 }];
  const chunks: Float32Array[] = [];
  for (const layer of layers) {
    // Carve this slab's footprint out of the top-view mask.
    const layerMask: AlphaMask = { width: mask.width, height: mask.height, pixels: new Uint8Array(mask.pixels.length) };
    for (let py = 0; py < mask.height; py++) {
      const fz = (py + 0.5) / mask.height;
      if (fz < layer.zStart - 0.005 || fz > layer.zEnd + 0.005) continue;
      for (let px = 0; px < mask.width; px++) {
        if (!mask.pixels[py * mask.width + px]) continue;
        if (Math.abs((px + 0.5) / mask.width - 0.5) <= layer.width / 2 + 0.005) layerMask.pixels[py * mask.width + px] = 1;
      }
    }
    const outline = smoothedVehicleOutline(layerMask);
    const layerHeight = (layer.y1 - layer.y0) * height;
    if (!outline || layerHeight <= 0.005) continue;
    const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(toWorldX(p.x), toWorldZ(p.y))));
    const bevel = Math.min(layerHeight * 0.18, Math.min(width, length) * 0.06);
    let extruded: THREE.BufferGeometry;
    try {
      extruded = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.001, layerHeight - bevel * 2),
        bevelEnabled: bevel > 0.001,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelOffset: -bevel,
        bevelSegments: 3,
        curveSegments: 1,
        steps: 1,
      });
    } catch {
      continue;
    }
    const source = extruded.getAttribute('position');
    if (source && source.count >= 9) {
      // Shape (x, y, z) -> world (x, base + bevel + z, y); that swap mirrors the mesh, so flip winding.
      const out = new Float32Array(source.count * 3);
      const base = baseY + layer.y0 * height + bevel;
      for (let i = 0; i < source.count; i += 3) {
        for (let k = 0; k < 3; k++) {
          const from = i + (k === 1 ? 2 : k === 2 ? 1 : 0);
          out[(i + k) * 3] = source.getX(from);
          out[(i + k) * 3 + 1] = base + source.getZ(from);
          out[(i + k) * 3 + 2] = source.getY(from);
        }
      }
      chunks.push(out);
    }
    extruded.dispose();
  }
  if (!chunks.length) return null;
  const positions = new Float32Array(chunks.reduce((t, chunk) => t + chunk.length, 0));
  let cursor = 0;
  for (const chunk of chunks) { positions.set(chunk, cursor); cursor += chunk.length; }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  body.computeVertexNormals();
  // Art maps against the full vehicle volume so every slab stays aligned with its source image.
  const box = { min: new THREE.Vector3(-width / 2, baseY, -length / 2) };
  const w = width, l = length, h = height;

  const buckets: Record<SmoothBodyView, { p: number[]; uv: number[]; c: number[] }> = {
    top: { p: [], uv: [], c: [] }, right: { p: [], uv: [], c: [] }, left: { p: [], uv: [], c: [] },
    front: { p: [], uv: [], c: [] }, back: { p: [], uv: [], c: [] },
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const uvFor = (view: SmoothBodyView, x: number, y: number, z: number): [number, number] => {
    const v = Math.min(1, Math.max(0, (y - box.min.y) / h));
    switch (view) {
      case 'top': return [(x - box.min.x) / w, 1 - (z - box.min.z) / l];
      case 'right':
      case 'left': return [1 - (z - box.min.z) / l, v]; // front of the art always meets the vehicle's front (-Z); the far side shows it mirrored
      case 'front': return [1 - (x - box.min.x) / w, v];
      default: return [(x - box.min.x) / w, v];
    }
  };
  for (let i = 0; i < positions.length; i += 9) {
    a.fromArray(positions, i); b.fromArray(positions, i + 3); c.fromArray(positions, i + 6);
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    if (!Number.isFinite(n.x)) continue;
    let view: SmoothBodyView;
    let dominance: number;
    if (n.y > 0.6) { view = 'top'; dominance = smoothstep(0.7, 0.95, n.y); }
    else if (Math.abs(n.x) >= Math.abs(n.z)) { view = n.x > 0 ? 'right' : 'left'; dominance = smoothstep(0.55, 0.9, Math.abs(n.x)); }
    else { view = n.z < 0 ? 'front' : 'back'; dominance = smoothstep(0.55, 0.9, Math.abs(n.z)); }
    if (dominance <= 0.01) continue;
    const bucket = buckets[view];
    [a, b, c].forEach((point, k) => {
      bucket.p.push(point.x, point.y, point.z);
      bucket.uv.push(...uvFor(view, point.x, point.y, point.z));
      bucket.c.push(1, 1, 1, dominance);
    });
  }
  const views: SmoothVehicleBody['views'] = {};
  (Object.keys(buckets) as SmoothBodyView[]).forEach(view => {
    const bucket = buckets[view];
    if (!bucket.p.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bucket.p), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bucket.uv), 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bucket.c), 4));
    views[view] = geometry;
  });
  if (!views.top) { body.dispose(); return null; }
  return { body, views };
}
