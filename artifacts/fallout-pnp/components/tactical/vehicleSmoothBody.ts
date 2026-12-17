import * as THREE from 'three';
import { smoothedVehicleOutline, type AlphaMask, type RgbaArtwork } from '../../data/vehicleArtworkExtrusion.ts';

export type SmoothBodyView = 'top' | 'right' | 'left' | 'front' | 'back';

/** Side, front and back silhouettes that carve the extruded footprint into the vehicle's real profile. */
export interface VehicleSilhouetteViews {
  side: RgbaArtwork;
  front: RgbaArtwork;
  back: RgbaArtwork;
}

const PROFILE_BINS = 64;
const SOLID_ALPHA = 40;

interface SilhouetteProfile {
  /** Per z-fraction (0 = front, 1 = back): solid span as height fractions above the ground. */
  columns: Array<{ bottom: number; top: number }>;
  /** Per height fraction: half-width fraction of the footprint (front/back union). */
  widths: number[];
  /** Per height fraction: solid z-fraction span from the side view. */
  spans: Array<{ a: number; b: number }>;
}

export function buildSilhouetteProfile(views: VehicleSilhouetteViews): SilhouetteProfile {
  const solid = (art: RgbaArtwork, x: number, y: number) => art.pixels[(y * art.width + x) * 4 + 3] > SOLID_ALPHA;
  const columns: SilhouetteProfile['columns'] = [];
  const side = views.side;
  for (let bin = 0; bin < PROFILE_BINS; bin++) {
    // z-fraction 0 is the front, which sits at the right edge of the side art.
    const x0 = Math.floor((1 - (bin + 1) / PROFILE_BINS) * side.width);
    const x1 = Math.max(x0 + 1, Math.ceil((1 - bin / PROFILE_BINS) * side.width));
    let top = side.height, bottom = -1;
    for (let y = 0; y < side.height; y++) for (let x = x0; x < Math.min(side.width, x1); x++) {
      if (solid(side, x, y)) { top = Math.min(top, y); bottom = Math.max(bottom, y); break; }
    }
    columns.push(bottom < 0 ? { bottom: 0, top: 0.03 } : { bottom: 1 - (bottom + 1) / side.height, top: 1 - top / side.height });
  }
  const widths: number[] = [];
  const spans: SilhouetteProfile['spans'] = [];
  for (let bin = 0; bin < PROFILE_BINS; bin++) {
    const yFrac = (bin + 0.5) / PROFILE_BINS;
    let width = 0;
    for (const art of [views.front, views.back]) {
      const y = Math.min(art.height - 1, Math.floor((1 - yFrac) * art.height));
      let min = art.width, max = -1;
      for (let x = 0; x < art.width; x++) if (solid(art, x, y)) { min = Math.min(min, x); max = Math.max(max, x); }
      if (max >= 0) width = Math.max(width, (max - min + 1) / art.width);
    }
    widths.push(Math.max(0.06, width));
    const sy = Math.min(side.height - 1, Math.floor((1 - yFrac) * side.height));
    let min = side.width, max = -1;
    for (let x = 0; x < side.width; x++) if (solid(side, x, sy)) { min = Math.min(min, x); max = Math.max(max, x); }
    spans.push(max >= 0 ? { a: 1 - (max + 1) / side.width, b: 1 - min / side.width } : { a: 0.45, b: 0.55 });
  }
  return { columns, widths, spans };
}

const pick = <T,>(items: T[], fraction: number): T => items[Math.min(items.length - 1, Math.max(0, Math.floor(fraction * items.length)))];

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
): SmoothVehicleBody | null {
  const outline = smoothedVehicleOutline(mask);
  if (!outline || !(width > 0) || !(length > 0) || !(height > 0)) return null;
  const toWorldX = (x: number) => -width / 2 + (x / mask.width) * width;
  const toWorldZ = (y: number) => -length / 2 + (y / mask.height) * length;
  const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(toWorldX(p.x), toWorldZ(p.y))));
  const bevel = Math.min(height * 0.18, Math.min(width, length) * 0.06);
  let extruded: THREE.BufferGeometry;
  try {
    extruded = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.001, height - bevel * 2),
      bevelEnabled: bevel > 0.001,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelOffset: -bevel,
      bevelSegments: 3,
      curveSegments: 1,
      steps: silhouettes ? 12 : 1,
    });
  } catch {
    return null;
  }
  const source = extruded.getAttribute('position');
  if (!source || source.count < 9) return null;
  // Shape (x, y, z) -> world (x, baseY + bevel + z, y); that swap mirrors the mesh, so flip winding.
  const positions = new Float32Array(source.count * 3);
  for (let i = 0; i < source.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const from = i + (k === 1 ? 2 : k === 2 ? 1 : 0);
      positions[(i + k) * 3] = source.getX(from);
      positions[(i + k) * 3 + 1] = baseY + bevel + source.getZ(from);
      positions[(i + k) * 3 + 2] = source.getY(from);
    }
  }
  extruded.dispose();
  const original = positions.slice();
  if (silhouettes) {
    const profile = buildSilhouetteProfile(silhouettes);
    for (let i = 0; i < positions.length; i += 3) {
      const zf = Math.min(1, Math.max(0, (positions[i + 2] + length / 2) / length));
      const yf = Math.min(1, Math.max(0, (positions[i + 1] - baseY) / height));
      const column = pick(profile.columns, zf);
      const yCarved = column.bottom + yf * Math.max(0.03, column.top - column.bottom);
      const span = pick(profile.spans, yCarved);
      positions[i] *= pick(profile.widths, yCarved);
      positions[i + 1] = baseY + yCarved * height;
      positions[i + 2] = -length / 2 + (span.a + zf * Math.max(0.02, span.b - span.a)) * length;
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  body.computeVertexNormals();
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
      // The roof art follows the uncarved footprint so it keeps its top-down alignment.
      bucket.uv.push(...(view === 'top'
        ? uvFor(view, original[i + k * 3], point.y, original[i + k * 3 + 2])
        : uvFor(view, point.x, point.y, point.z)));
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
