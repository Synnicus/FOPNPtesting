import * as THREE from 'three';
import { smoothedVehicleOutline, type AlphaMask } from '../../data/vehicleArtworkExtrusion.ts';

export type SmoothBodyView = 'top' | 'right' | 'left' | 'front' | 'back';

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
      steps: 1,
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
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  body.computeVertexNormals();
  body.computeBoundingBox();
  const box = body.boundingBox!;
  const w = Math.max(1e-6, box.max.x - box.min.x);
  const l = Math.max(1e-6, box.max.z - box.min.z);
  const h = Math.max(1e-6, box.max.y - box.min.y);

  const buckets: Record<SmoothBodyView, { p: number[]; uv: number[]; c: number[] }> = {
    top: { p: [], uv: [], c: [] }, right: { p: [], uv: [], c: [] }, left: { p: [], uv: [], c: [] },
    front: { p: [], uv: [], c: [] }, back: { p: [], uv: [], c: [] },
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const uvFor = (view: SmoothBodyView, x: number, y: number, z: number): [number, number] => {
    const v = Math.min(1, Math.max(0, (y - box.min.y) / h));
    switch (view) {
      case 'top': return [(x - box.min.x) / w, 1 - (z - box.min.z) / l];
      case 'right': return [1 - (z - box.min.z) / l, v];
      case 'left': return [(z - box.min.z) / l, v];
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
    for (const point of [a, b, c]) {
      bucket.p.push(point.x, point.y, point.z);
      bucket.uv.push(...uvFor(view, point.x, point.y, point.z));
      bucket.c.push(1, 1, 1, dominance);
    }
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
