import * as THREE from 'three';
import { resolveBackgroundSceneryId, type BackgroundSceneryId } from '../../data/backgroundScenery.ts';

export interface BackgroundSceneryBuildOptions {
  sceneryId?: unknown;
  terrainPresetId?: unknown;
  centerX: number;
  centerZ: number;
  referenceRadius: number;
  ridgeColor: string;
  ridgeHighlightColor: string;
  horizonColor: string;
}

interface SceneryLayer {
  name: 'near' | 'mid' | 'far';
  radius: number;
  width: number;
  elevation: number;
  opacity: number;
  haze: number;
  heightScale: number;
}

interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotationY?: number;
}

interface BranchSegment {
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
}

const LAYER_NAMES = ['near', 'mid', 'far'] as const;
const TAU = Math.PI * 2;
const SCENERY_COLOR_TONES: Partial<Record<BackgroundSceneryId, { ridge: string; highlight: string }>> = {
  'blasted-out-city': { ridge: '#594a40', highlight: '#8a694f' },
  'canyon-mesas': { ridge: '#795737', highlight: '#b28754' },
  'irradiated-swamp-dead-woods': { ridge: '#26372b', highlight: '#526247' },
  'mountain-peaks': { ridge: '#515252', highlight: '#85837a' },
  'open-desert-flats': { ridge: '#79613e', highlight: '#b69a69' },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function seededUnit(seed: number): number {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function layerColor(base: string, horizon: string, haze: number, extraHaze = 0): THREE.Color {
  return new THREE.Color(base).lerp(new THREE.Color(horizon), clamp(haze + extraHaze, 0, 0.92));
}

function makeLayerMaterial(color: THREE.Color, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 1,
    metalness: 0,
    transparent: opacity < 0.999,
    opacity,
    depthWrite: opacity >= 0.96,
    side: THREE.DoubleSide,
  });
}

function addInstancedShapes(
  group: THREE.Group,
  name: string,
  geometry: THREE.BufferGeometry,
  color: THREE.Color,
  opacity: number,
  transforms: InstanceTransform[],
): THREE.InstancedMesh | null {
  if (!transforms.length) {
    geometry.dispose();
    return null;
  }
  const mesh = new THREE.InstancedMesh(geometry, makeLayerMaterial(color, opacity), transforms.length);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const object = new THREE.Object3D();
  transforms.forEach((transform, index) => {
    object.position.set(transform.x, transform.y, transform.z);
    object.rotation.set(0, transform.rotationY ?? 0, 0);
    object.scale.set(transform.sx, transform.sy, transform.sz);
    object.updateMatrix();
    mesh.setMatrixAt(index, object.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  return mesh;
}

function addBranchSegments(
  group: THREE.Group,
  name: string,
  geometry: THREE.BufferGeometry,
  color: THREE.Color,
  opacity: number,
  segments: BranchSegment[],
): THREE.InstancedMesh | null {
  if (!segments.length) {
    geometry.dispose();
    return null;
  }
  const mesh = new THREE.InstancedMesh(geometry, makeLayerMaterial(color, opacity), segments.length);
  mesh.name = name;
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  segments.forEach((segment, index) => {
    direction.copy(segment.end).sub(segment.start);
    const length = direction.length();
    if (length < 0.001) return;
    midpoint.copy(segment.start).add(segment.end).multiplyScalar(0.5);
    orientation.setFromUnitVectors(up, direction.normalize());
    scale.set(segment.radius, length, segment.radius);
    matrix.compose(midpoint, orientation, scale);
    mesh.setMatrixAt(index, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  return mesh;
}

function hillHeight(angle: number, layerIndex: number, style: BackgroundSceneryId): number {
  const frequency = layerIndex + 2;
  const broad = Math.sin(angle * frequency + layerIndex * 1.7) * 0.5 + 0.5;
  const broken = Math.sin(angle * (frequency * 2.7) + 0.8) * 0.5 + 0.5;
  const fine = Math.cos(angle * (frequency * 6.3) - layerIndex) * 0.5 + 0.5;
  const variation = broad * 0.56 + broken * 0.31 + fine * 0.13;
  if (style === 'open-desert-flats') return 1.5 + variation * 5.5;
  if (style === 'irradiated-swamp-dead-woods') return 2 + variation * 4.2;
  if (style === 'blasted-out-city') return 1.5 + variation * 3.8;
  if (style === 'canyon-mesas') return 3 + variation * 5.5;
  if (style === 'mountain-peaks') return 7 + variation * 17;
  return 4 + variation * 17;
}

function makeRidgeBand(
  centerX: number,
  centerZ: number,
  layer: SceneryLayer,
  layerIndex: number,
  sceneryId: BackgroundSceneryId,
  ridgeColor: string,
  ridgeHighlightColor: string,
  horizonColor: string,
): THREE.Mesh {
  const segments = 160;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const base = layerColor(ridgeColor, horizonColor, layer.haze);
  const highlight = layerColor(ridgeHighlightColor, horizonColor, layer.haze, 0.04);
  const addVertex = (x: number, y: number, z: number, color: THREE.Color) => {
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    return positions.length / 3 - 1;
  };
  const outerRadius = layer.radius + layer.width;
  const groundY = -2;
  const styleHeightScale = sceneryId === 'open-desert-flats' ? 0.55
    : sceneryId === 'irradiated-swamp-dead-woods' ? 0.72
      : sceneryId === 'blasted-out-city' ? 0.58
        : sceneryId === 'canyon-mesas' ? 0.76
          : sceneryId === 'mountain-peaks' ? 1.12
            : 1;

  for (let index = 0; index < segments; index++) {
    const angle0 = index / segments * TAU;
    const angle1 = (index + 1) / segments * TAU;
    const height0 = (hillHeight(angle0, layerIndex, sceneryId) * styleHeightScale * layer.heightScale) + layer.elevation;
    const height1 = (hillHeight(angle1, layerIndex, sceneryId) * styleHeightScale * layer.heightScale) + layer.elevation;
    const outerHeight0 = layer.elevation + (height0 - layer.elevation) * 0.76;
    const outerHeight1 = layer.elevation + (height1 - layer.elevation) * 0.76;
    const crest0 = base.clone().lerp(highlight, clamp((height0 - layer.elevation) / 28, 0.08, 0.8));
    const crest1 = base.clone().lerp(highlight, clamp((height1 - layer.elevation) / 28, 0.08, 0.8));
    const cos0 = Math.cos(angle0);
    const sin0 = Math.sin(angle0);
    const cos1 = Math.cos(angle1);
    const sin1 = Math.sin(angle1);

    const innerBase0 = addVertex(centerX + cos0 * layer.radius, groundY, centerZ + sin0 * layer.radius, base);
    const innerTop0 = addVertex(centerX + cos0 * layer.radius, height0, centerZ + sin0 * layer.radius, crest0);
    const innerTop1 = addVertex(centerX + cos1 * layer.radius, height1, centerZ + sin1 * layer.radius, crest1);
    const innerBase1 = addVertex(centerX + cos1 * layer.radius, groundY, centerZ + sin1 * layer.radius, base);
    indices.push(innerBase0, innerTop0, innerTop1, innerBase0, innerTop1, innerBase1);

    const outerBase0 = addVertex(centerX + cos0 * outerRadius, groundY, centerZ + sin0 * outerRadius, base);
    const outerBase1 = addVertex(centerX + cos1 * outerRadius, groundY, centerZ + sin1 * outerRadius, base);
    const outerTop1 = addVertex(centerX + cos1 * outerRadius, outerHeight1, centerZ + sin1 * outerRadius, crest1);
    const outerTop0 = addVertex(centerX + cos0 * outerRadius, outerHeight0, centerZ + sin0 * outerRadius, crest0);
    indices.push(outerBase0, outerBase1, outerTop1, outerBase0, outerTop1, outerTop0);

    const crestInner0 = addVertex(centerX + cos0 * layer.radius, height0, centerZ + sin0 * layer.radius, crest0);
    const crestOuter0 = addVertex(centerX + cos0 * outerRadius, outerHeight0, centerZ + sin0 * outerRadius, crest0);
    const crestOuter1 = addVertex(centerX + cos1 * outerRadius, outerHeight1, centerZ + sin1 * outerRadius, crest1);
    const crestInner1 = addVertex(centerX + cos1 * layer.radius, height1, centerZ + sin1 * layer.radius, crest1);
    indices.push(crestInner0, crestOuter0, crestOuter1, crestInner0, crestOuter1, crestInner1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    transparent: layer.opacity < 0.999,
    opacity: layer.opacity,
    depthWrite: layer.opacity >= 0.96,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `scenery-${layer.name}-ridge-band`;
  mesh.renderOrder = 20 + layerIndex;
  return mesh;
}

function makeCityLayer(
  group: THREE.Group,
  options: BackgroundSceneryBuildOptions,
  layer: SceneryLayer,
  layerIndex: number,
  color: THREE.Color,
): void {
  const bodyGeometry = new THREE.BoxGeometry(1, 1, 1);
  const spireGeometry = new THREE.ConeGeometry(0.65, 1, 5, 1);
  const beamGeometry = new THREE.BoxGeometry(1, 1, 1);
  const bodies: InstanceTransform[] = [];
  const spires: InstanceTransform[] = [];
  const frames: InstanceTransform[] = [];
  const overpasses: InstanceTransform[] = [];
  const count = layerIndex === 0 ? 28 : layerIndex === 1 ? 24 : 20;
  const heightScale = layer.heightScale;
  const innerRadius = layer.radius + layer.width * 0.12;
  const outerRadius = layer.radius + layer.width * 0.9;

  for (let index = 0; index < count; index++) {
    const angle = index / count * TAU + layerIndex * 0.09;
    const variation = seededUnit(index + 100 + layerIndex * 47);
    const radius = innerRadius + seededUnit(index + 340 + layerIndex * 71) * (outerRadius - innerRadius);
    const height = (10 + variation * 28) * heightScale;
    const width = (4 + seededUnit(index + 620) * 7) * heightScale;
    const depth = (4 + seededUnit(index + 910) * 7) * heightScale;
    const x = options.centerX + Math.cos(angle) * radius;
    const z = options.centerZ + Math.sin(angle) * radius;
    const yaw = angle * 0.72;
    if (index % 4 !== 0) {
      bodies.push({ x, y: layer.elevation + height / 2, z, sx: width, sy: height, sz: depth, rotationY: yaw });
    }
    if (index % 2 === 0) {
      spires.push({
        x: x + Math.cos(angle) * width * 0.12,
        y: layer.elevation + height + heightScale * 1.3,
        z: z + Math.sin(angle) * depth * 0.12,
        sx: width * 0.54,
        sy: heightScale * (2.5 + variation * 4),
        sz: depth * 0.54,
        rotationY: yaw + 0.35,
      });
    }
    if (index % 4 === 0) {
      const halfWidth = width * 0.44;
      const halfDepth = depth * 0.44;
      for (const [localX, localZ] of [
        [-halfWidth, -halfDepth],
        [halfWidth, -halfDepth],
        [halfWidth, halfDepth],
        [-halfWidth, halfDepth],
      ]) {
        const rotatedX = (localX as number) * Math.cos(yaw) + (localZ as number) * Math.sin(yaw);
        const rotatedZ = -(localX as number) * Math.sin(yaw) + (localZ as number) * Math.cos(yaw);
        frames.push({
          x: x + rotatedX,
          y: layer.elevation + height / 2,
          z: z + rotatedZ,
          sx: 0.42 * heightScale,
          sy: height,
          sz: 0.42 * heightScale,
          rotationY: yaw,
        });
      }
      frames.push({
        x,
        y: layer.elevation + height,
        z,
        sx: width,
        sy: 0.38 * heightScale,
        sz: 0.38 * heightScale,
        rotationY: yaw,
      });
      frames.push({
        x,
        y: layer.elevation + height,
        z,
        sx: 0.38 * heightScale,
        sy: 0.38 * heightScale,
        sz: depth,
        rotationY: yaw,
      });
    }
  }

  for (let index = 0; index < 6; index++) {
    const angle = index / 6 * TAU + 0.24;
    const radius = (layer.radius + layer.width * 0.45);
    const height = (7 + seededUnit(index + 1200) * 8) * heightScale;
    overpasses.push({
      x: options.centerX + Math.cos(angle) * radius,
      y: layer.elevation + height,
      z: options.centerZ + Math.sin(angle) * radius,
      sx: layer.width * 0.7,
      sy: 0.9 * heightScale,
      sz: 1.1 * heightScale,
      rotationY: angle + Math.PI / 2,
    });
  }

  addInstancedShapes(group, 'scenery-city-ruined-towers', bodyGeometry, color, layer.opacity, bodies);
  addInstancedShapes(group, 'scenery-city-jagged-spires', spireGeometry, color.clone().lerp(new THREE.Color('#25272a'), 0.16), layer.opacity, spires);
  addInstancedShapes(group, 'scenery-city-hollow-frames', beamGeometry, color.clone().lerp(new THREE.Color('#111619'), 0.28), layer.opacity, frames);
  addInstancedShapes(group, 'scenery-city-broken-overpasses', new THREE.BoxGeometry(1, 1, 1), color, layer.opacity, overpasses);
}

function makeMesaLayer(
  group: THREE.Group,
  options: BackgroundSceneryBuildOptions,
  layer: SceneryLayer,
  layerIndex: number,
  color: THREE.Color,
  highlight: THREE.Color,
): void {
  const bodyGeometry = new THREE.CylinderGeometry(0.72, 1, 1, 7, 1);
  const capGeometry = new THREE.CylinderGeometry(0.74, 0.86, 0.24, 7, 1);
  const bodies: InstanceTransform[] = [];
  const caps: InstanceTransform[] = [];
  const count = layerIndex === 0 ? 13 : layerIndex === 1 ? 11 : 9;
  for (let index = 0; index < count; index++) {
    const angle = index / count * TAU + 0.18 * layerIndex;
    const radius = layer.radius + layer.width * (0.15 + seededUnit(index + 410 + layerIndex) * 0.78);
    const height = (6 + seededUnit(index + 730) * 16) * layer.heightScale;
    const width = (4.5 + seededUnit(index + 920) * 8) * layer.heightScale;
    const depth = (4.5 + seededUnit(index + 1130) * 8) * layer.heightScale;
    const x = options.centerX + Math.cos(angle) * radius;
    const z = options.centerZ + Math.sin(angle) * radius;
    bodies.push({ x, y: layer.elevation + height / 2, z, sx: width, sy: height, sz: depth, rotationY: angle });
    caps.push({
      x,
      y: layer.elevation + height + 0.1,
      z,
      sx: width * 0.72,
      sy: 0.24 * layer.heightScale,
      sz: depth * 0.72,
      rotationY: angle,
    });
  }
  addInstancedShapes(group, 'scenery-canyon-stepped-mesas', bodyGeometry, color, layer.opacity, bodies);
  addInstancedShapes(group, 'scenery-canyon-flat-plateaus', capGeometry, highlight, layer.opacity, caps);
}

function makeDeadWoodLayer(
  group: THREE.Group,
  options: BackgroundSceneryBuildOptions,
  layer: SceneryLayer,
  layerIndex: number,
  trunkColor: THREE.Color,
  branchColor: THREE.Color,
): void {
  const trunkGeometry = new THREE.CylinderGeometry(0.72, 1.15, 1, 5, 1);
  const branchGeometry = new THREE.CylinderGeometry(0.38, 0.75, 1, 4, 1);
  const trunks: BranchSegment[] = [];
  const branches: BranchSegment[] = [];
  const count = layerIndex === 0 ? 38 : layerIndex === 1 ? 32 : 26;

  for (let index = 0; index < count; index++) {
    const angle = index / count * TAU + layerIndex * 0.08;
    const radius = layer.radius + layer.width * (0.1 + seededUnit(index + 275 + layerIndex) * 0.8);
    const x = options.centerX + Math.cos(angle) * radius;
    const z = options.centerZ + Math.sin(angle) * radius;
    const height = (9 + seededUnit(index + 540) * 14) * layer.heightScale;
    const base = new THREE.Vector3(x, layer.elevation, z);
    const crown = new THREE.Vector3(
      x + (seededUnit(index + 818) - 0.5) * 3 * layer.heightScale,
      layer.elevation + height,
      z + (seededUnit(index + 1164) - 0.5) * 3 * layer.heightScale,
    );
    trunks.push({ start: base, end: crown, radius: 0.55 * layer.heightScale });
    for (let branchIndex = 0; branchIndex < 3; branchIndex++) {
      const branchT = 0.42 + branchIndex * 0.16;
      const start = base.clone().lerp(crown, branchT);
      const branchAngle = angle + (branchIndex % 2 === 0 ? 1 : -1) * (0.7 + seededUnit(index + branchIndex * 67) * 0.5);
      const length = height * (0.28 - branchIndex * 0.035);
      const end = new THREE.Vector3(
        start.x + Math.cos(branchAngle) * length,
        start.y + height * (0.1 - branchIndex * 0.025),
        start.z + Math.sin(branchAngle) * length,
      );
      branches.push({ start, end, radius: 0.2 * layer.heightScale });
    }
  }

  addBranchSegments(group, 'scenery-deadwood-trunks', trunkGeometry, trunkColor, layer.opacity, trunks);
  addBranchSegments(group, 'scenery-deadwood-twisted-branches', branchGeometry, branchColor, layer.opacity, branches);
}

function makeMountainLayer(
  group: THREE.Group,
  options: BackgroundSceneryBuildOptions,
  layer: SceneryLayer,
  layerIndex: number,
  rockColor: THREE.Color,
  peakColor: THREE.Color,
): void {
  const mountainGeometry = new THREE.ConeGeometry(1, 1, 6, 1);
  const peakGeometry = new THREE.ConeGeometry(0.78, 0.28, 6, 1);
  const mountains: InstanceTransform[] = [];
  const peaks: InstanceTransform[] = [];
  const count = layerIndex === 0 ? 18 : layerIndex === 1 ? 15 : 12;
  for (let index = 0; index < count; index++) {
    const angle = index / count * TAU + layerIndex * 0.13;
    const radius = layer.radius + layer.width * (0.1 + seededUnit(index + 90 + layerIndex) * 0.82);
    const height = (20 + seededUnit(index + 230) * 32) * layer.heightScale;
    const width = (6 + seededUnit(index + 520) * 9) * layer.heightScale;
    const depth = (6 + seededUnit(index + 870) * 9) * layer.heightScale;
    const x = options.centerX + Math.cos(angle) * radius;
    const z = options.centerZ + Math.sin(angle) * radius;
    mountains.push({
      x,
      y: layer.elevation + height / 2,
      z,
      sx: width,
      sy: height,
      sz: depth,
      rotationY: angle + seededUnit(index + 1400) * 0.5,
    });
    if (index % 2 === 0) {
      peaks.push({
        x,
        y: layer.elevation + height * 0.89,
        z,
        sx: width * 0.62,
        sy: Math.max(0.2, height * 0.15),
        sz: depth * 0.62,
        rotationY: angle,
      });
    }
  }
  addInstancedShapes(group, 'scenery-mountain-jagged-ridges', mountainGeometry, rockColor, layer.opacity, mountains);
  addInstancedShapes(group, 'scenery-mountain-pale-peaks', peakGeometry, peakColor, layer.opacity, peaks);
}

function layerProfiles(referenceRadius: number): SceneryLayer[] {
  const factors = [0.66, 0.92, 1.18];
  const widths = [0.31, 0.31, 0.33];
  const elevations = [0, 3, 6];
  const opacities = [0.98, 0.86, 0.7];
  const haze = [0.08, 0.35, 0.65];
  const heightScales = [1, 0.76, 0.56];
  return LAYER_NAMES.map((name, index) => ({
    name,
    radius: referenceRadius * factors[index],
    width: Math.max(10, referenceRadius * widths[index]),
    elevation: elevations[index],
    opacity: opacities[index],
    haze: haze[index],
    heightScale: heightScales[index],
  }));
}

export function buildBackgroundScenery(options: BackgroundSceneryBuildOptions): THREE.Group {
  const id = resolveBackgroundSceneryId(options.sceneryId, options.terrainPresetId);
  const tone = SCENERY_COLOR_TONES[id];
  const ridgeColor = tone
    ? `#${new THREE.Color(options.ridgeColor).lerp(new THREE.Color(tone.ridge), 0.5).getHexString()}`
    : options.ridgeColor;
  const ridgeHighlightColor = tone
    ? `#${new THREE.Color(options.ridgeHighlightColor).lerp(new THREE.Color(tone.highlight), 0.5).getHexString()}`
    : options.ridgeHighlightColor;
  const scenery = new THREE.Group();
  scenery.name = `background-scenery-${id}`;
  const layers = layerProfiles(options.referenceRadius);

  layers.forEach((layer, layerIndex) => {
    const layerGroup = new THREE.Group();
    layerGroup.name = `background-scenery-layer-${layer.name}`;
    layerGroup.userData = {
      sceneryId: id,
      radius: layer.radius,
      elevation: layer.elevation,
      opacity: layer.opacity,
      haze: layer.haze,
    };
    const band = makeRidgeBand(
      options.centerX,
      options.centerZ,
      layer,
      layerIndex,
      id,
      ridgeColor,
      ridgeHighlightColor,
      options.horizonColor,
    );
    layerGroup.add(band);
    const base = layerColor(ridgeColor, options.horizonColor, layer.haze);
    const highlight = layerColor(ridgeHighlightColor, options.horizonColor, layer.haze, 0.05);

    switch (id) {
      case 'blasted-out-city':
        makeCityLayer(layerGroup, options, layer, layerIndex, base);
        break;
      case 'canyon-mesas':
        makeMesaLayer(layerGroup, options, layer, layerIndex, base, highlight);
        break;
      case 'irradiated-swamp-dead-woods':
        makeDeadWoodLayer(
          layerGroup,
          options,
          layer,
          layerIndex,
          base.clone().lerp(new THREE.Color(ridgeColor), 0.2),
          highlight,
        );
        break;
      case 'mountain-peaks':
        makeMountainLayer(layerGroup, options, layer, layerIndex, base, highlight);
        break;
      case 'layered-rolling-hills':
      case 'open-desert-flats':
        break;
    }

    scenery.add(layerGroup);
  });
  return scenery;
}
