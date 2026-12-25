import * as THREE from 'three';
import {
  resolveTacticalWeatherPreset,
  tacticalCelestialAzimuth,
  type TacticalLightingCondition,
  type TacticalMoonPhase,
  type TacticalTimeOfDay,
  type TacticalWeatherParticleType,
  type TacticalWeatherPreset,
  type TacticalWeatherPresetId,
} from '../../data/combatLighting.ts';
import { buildBackgroundScenery } from './backgroundScenery3d.ts';

export interface SkyboxWeatherOptions {
  width: number;
  depth: number;
  centerX: number;
  centerZ: number;
  timeOfDay: TacticalTimeOfDay;
  lightingCondition: TacticalLightingCondition;
  weatherPresetId?: TacticalWeatherPresetId;
  backgroundSceneryId?: unknown;
  terrainPresetId?: unknown;
  moonPhase: TacticalMoonPhase;
  northDirection: number;
  skyboxEnabled: boolean;
  weatherLightingEnabled: boolean;
  themeBackground: string;
  themeCard: string;
  themeAccent: string;
}

export interface AtmosphereLighting {
  skyBackground: THREE.Color;
  fog: THREE.FogExp2 | null;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  keyColor: THREE.Color;
  keyIntensity: number;
  keyPosition: THREE.Vector3;
  fillColor: THREE.Color;
  fillIntensity: number;
  fillPosition: THREE.Vector3;
  shadowsEnabled: boolean;
}

interface ParticleField {
  object: THREE.Points | THREE.LineSegments;
  kind: TacticalWeatherParticleType;
  origins: Float32Array;
  velocities: Float32Array;
  bounds: number;
  ceiling: number;
  lineLength: number;
  windAngleDegrees: number;
  windTiltDegrees: number;
}

export interface WeatherParticleState {
  fields: ParticleField[];
}

export interface SkyboxWeatherScene {
  group: THREE.Group;
  skirt: THREE.Mesh | null;
  particles: WeatherParticleState | null;
  lighting: AtmosphereLighting;
  skyMaterial: THREE.MeshBasicMaterial | null;
}

interface SkyPalette {
  zenith: string;
  horizon: string;
  ridge: string;
  ridgeHighlight: string;
  star: string;
  sun: string;
  moon: string;
  fog: string;
  ground: string;
  ambientColor: string;
  ambientIntensity: number;
  keyColor: string;
  keyIntensity: number;
  fillColor: string;
  fillIntensity: number;
  fogDensity: number;
}

const SKY_PALETTES: Record<TacticalTimeOfDay, SkyPalette> = {
  dawn: {
    zenith: '#27364f', horizon: '#d98555', ridge: '#392b2b', ridgeHighlight: '#684336',
    star: '#f5dfbd', sun: '#ffc47e', moon: '#c7d7f0', fog: '#a7755d', ground: '#51412f',
    ambientColor: '#f0b186', ambientIntensity: 0.38, keyColor: '#ffc18b', keyIntensity: 1.2,
    fillColor: '#e7a981', fillIntensity: 0.24, fogDensity: 0.0032,
  },
  day: {
    zenith: '#367b98', horizon: '#b6c6a0', ridge: '#353a2d', ridgeHighlight: '#59634b',
    star: '#fff1cf', sun: '#fff1b7', moon: '#d6e5f2', fog: '#aebc9e', ground: '#5c5038',
    ambientColor: '#fff0cf', ambientIntensity: 0.56, keyColor: '#fff1d1', keyIntensity: 1.55,
    fillColor: '#d8e0cf', fillIntensity: 0.3, fogDensity: 0.0015,
  },
  sunset: {
    zenith: '#302c51', horizon: '#df764c', ridge: '#34272e', ridgeHighlight: '#714535',
    star: '#ffdfbd', sun: '#ffb66f', moon: '#c7d7f0', fog: '#a66a56', ground: '#4f3a30',
    ambientColor: '#d88d71', ambientIntensity: 0.32, keyColor: '#ff9a67', keyIntensity: 1.02,
    fillColor: '#c58d91', fillIntensity: 0.2, fogDensity: 0.0038,
  },
  dusk: {
    zenith: '#1d253b', horizon: '#805b68', ridge: '#292938', ridgeHighlight: '#514052',
    star: '#d9d8e8', sun: '#e5a071', moon: '#c6d9ee', fog: '#665563', ground: '#343432',
    ambientColor: '#a18fa9', ambientIntensity: 0.25, keyColor: '#ba8e9e', keyIntensity: 0.52,
    fillColor: '#8193a7', fillIntensity: 0.18, fogDensity: 0.0044,
  },
  night: {
    zenith: '#08111d', horizon: '#283b4c', ridge: '#121d27', ridgeHighlight: '#263b48',
    star: '#dbe9f5', sun: '#a9c9df', moon: '#b9d5f2', fog: '#243847', ground: '#202a2b',
    ambientColor: '#8297ae', ambientIntensity: 0.18, keyColor: '#abc8e5', keyIntensity: 0.32,
    fillColor: '#7088a2', fillIntensity: 0.12, fogDensity: 0.0036,
  },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerpColor(a: string, b: string, amount: number): THREE.Color {
  return new THREE.Color(a).lerp(new THREE.Color(b), clamp(amount, 0, 1));
}

function smoothstep(value: number, min: number, max: number): number {
  const t = clamp((value - min) / Math.max(0.0001, max - min), 0, 1);
  return t * t * (3 - 2 * t);
}

export type MoonVisualPhase = TacticalMoonPhase | 'half';

export interface MoonVisualState {
  visible: boolean;
  illuminatedFraction: number;
  earthshineOpacity: number;
  phaseAngleDegrees: number;
}

export function sunElevationDegrees(timeOfDay: TacticalTimeOfDay): number {
  const elevations: Record<TacticalTimeOfDay, number> = {
    dawn: 5,
    day: 72,
    sunset: 4,
    dusk: -5,
    night: -18,
  };
  return elevations[timeOfDay];
}

export function sunPositionForTimeOfDay(
  timeOfDay: TacticalTimeOfDay,
  northDirection: number,
  radius = 1,
): { x: number; y: number; z: number; azimuthDegrees: number; elevationDegrees: number } {
  const azimuthDegrees = tacticalCelestialAzimuth(timeOfDay, northDirection);
  const elevationDegrees = sunElevationDegrees(timeOfDay);
  const azimuth = THREE.MathUtils.degToRad(azimuthDegrees);
  const elevation = THREE.MathUtils.degToRad(elevationDegrees);
  const horizontal = Math.cos(elevation) * radius;
  return {
    x: Math.sin(azimuth) * horizontal,
    y: Math.sin(elevation) * radius,
    z: -Math.cos(azimuth) * horizontal,
    azimuthDegrees,
    elevationDegrees,
  };
}

export function moonPhaseVisualState(phase: MoonVisualPhase): MoonVisualState {
  const phaseAngleDegrees: Record<MoonVisualPhase, number> = {
    none: 0,
    new: 180,
    crescent: 130,
    half: 90,
    full: 0,
  };
  const phaseAngle = THREE.MathUtils.degToRad(phaseAngleDegrees[phase]);
  return {
    visible: phase !== 'none',
    illuminatedFraction: (1 + Math.cos(phaseAngle)) / 2,
    earthshineOpacity: phase === 'new' ? 0.17 : 0.025,
    phaseAngleDegrees: phaseAngleDegrees[phase],
  };
}

function createCircleMaskTexture(size: number, softEdge: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const radius = Math.hypot(nx, ny);
      const alpha = Math.round(clamp((1 + softEdge - radius) / softEdge, 0, 1) * 255);
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = alpha;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createRadialGlowTexture(size: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const radius = Math.hypot(nx, ny);
      const alpha = Math.round(Math.pow(clamp(1 - radius, 0, 1), 2.4) * 255);
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = alpha;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createMoonTexture(phase: MoonVisualPhase): THREE.DataTexture {
  const size = 128;
  const state = moonPhaseVisualState(phase);
  const angle = THREE.MathUtils.degToRad(state.phaseAngleDegrees);
  const lightX = Math.sin(angle);
  const lightZ = Math.cos(angle);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = 1 - ((y + 0.5) / size) * 2;
      const radiusSquared = nx * nx + ny * ny;
      const radius = Math.sqrt(radiusSquared);
      const edge = clamp((1.015 - radius) * 55, 0, 1);
      const z = Math.sqrt(Math.max(0, 1 - radiusSquared));
      const illuminated = smoothstep(nx * lightX + z * lightZ, -0.08, 0.08);
      const rim = smoothstep(radius, 0.72, 0.98);
      const dark = [43, 61, 78];
      const light = [226, 237, 244];
      const newMoonColor = [139, 176, 202];
      const offset = (y * size + x) * 4;
      if (phase === 'new') {
        const strength = 0.3 + rim * 0.7;
        data[offset] = Math.round(newMoonColor[0] * strength);
        data[offset + 1] = Math.round(newMoonColor[1] * strength);
        data[offset + 2] = Math.round(newMoonColor[2] * strength);
        data[offset + 3] = Math.round(edge * state.earthshineOpacity * (0.38 + rim * 0.62) * 255);
      } else {
        data[offset] = Math.round(dark[0] + (light[0] - dark[0]) * illuminated);
        data[offset + 1] = Math.round(dark[1] + (light[1] - dark[1]) * illuminated);
        data[offset + 2] = Math.round(dark[2] + (light[2] - dark[2]) * illuminated);
        data[offset + 3] = Math.round(edge * (0.14 + illuminated * 0.86) * 255);
      }
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function deterministicUnit(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function skyPalette(
  timeOfDay: TacticalTimeOfDay,
  condition: TacticalLightingCondition,
  weatherPreset: TacticalWeatherPreset,
): SkyPalette {
  const base = { ...SKY_PALETTES[timeOfDay] };
  const sceneCondition = weatherPreset.sceneLightingCondition || condition;
  if (sceneCondition === 'light_clouds' || sceneCondition === 'medium_clouds' || sceneCondition === 'heavy_clouds') {
    const cloudMix = sceneCondition === 'heavy_clouds' ? 0.62 : sceneCondition === 'medium_clouds' ? 0.34 : 0.16;
    base.zenith = lerpColor(base.zenith, '#687277', cloudMix).getStyle();
    base.horizon = lerpColor(base.horizon, '#81827a', cloudMix * 0.86).getStyle();
    base.fog = lerpColor(base.fog, '#85847b', cloudMix * 0.9).getStyle();
  } else if (sceneCondition === 'total_cave_darkness') {
    base.zenith = '#030508';
    base.horizon = '#090c10';
    base.fog = '#080b0e';
    base.ambientIntensity = 0.1;
  } else if (sceneCondition === 'bad_indoor_light' || sceneCondition === 'medium_lit_building') {
    base.zenith = lerpColor(base.zenith, '#34332e', 0.7).getStyle();
    base.horizon = lerpColor(base.horizon, '#575044', 0.55).getStyle();
    base.fog = '#49463d';
    base.fogDensity = Math.max(base.fogDensity, 0.006);
  }
  if (weatherPreset.skyTint) {
    const amount = weatherPreset.skyTintStrength ?? 0.35;
    base.zenith = lerpColor(base.zenith, weatherPreset.skyTint, amount).getStyle();
    base.horizon = lerpColor(base.horizon, weatherPreset.skyTint, Math.min(1, amount + 0.12)).getStyle();
  }
  if (weatherPreset.fogTint) base.fog = weatherPreset.fogTint;
  if (weatherPreset.fogDensity !== undefined) {
    base.fogDensity = Math.max(base.fogDensity, weatherPreset.fogDensity);
  }
  if (weatherPreset.radioactive) {
    const green = weatherPreset.skyTint ?? '#4caf35';
    base.ambientColor = lerpColor(base.ambientColor, green, 0.56).getStyle();
    base.keyColor = lerpColor(base.keyColor, '#8edb48', 0.72).getStyle();
    base.fillColor = lerpColor(base.fillColor, '#70b947', 0.66).getStyle();
    base.ambientIntensity = Math.max(base.ambientIntensity, 0.34);
    base.keyIntensity = Math.max(base.keyIntensity, 0.82);
    base.fillIntensity = Math.max(base.fillIntensity, 0.22);
  }
  return base;
}

function makeSkyDome(
  palette: SkyPalette,
  centerX: number,
  centerZ: number,
  radius: number,
  timeOfDay: TacticalTimeOfDay,
  moonPhase: TacticalMoonPhase,
  northDirection: number,
): { group: THREE.Group; material: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  group.name = 'procedural-skybox';
  const skyMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 24),
    skyMaterial,
  );
  dome.position.set(centerX, 0, centerZ);
  const positions = dome.geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const zenith = new THREE.Color(palette.zenith);
  const horizon = new THREE.Color(palette.horizon);
  for (let index = 0; index < positions.count; index++) {
    const height = positions.getY(index) / radius;
    const blend = smoothstep(height, -0.05, 0.72);
    const color = horizon.clone().lerp(zenith, blend);
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }
  dome.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  group.add(dome);

  if (timeOfDay === 'dusk' || timeOfDay === 'night') {
    const starCount = timeOfDay === 'night' ? 280 : 130;
    const starPositions = new Float32Array(starCount * 3);
    for (let index = 0; index < starCount; index++) {
      const azimuth = deterministicUnit(index + 11) * Math.PI * 2;
      const elevation = 0.08 + deterministicUnit(index + 419) * 1.18;
      const horizontal = Math.cos(elevation) * radius * 0.985;
      starPositions[index * 3] = centerX + Math.sin(azimuth) * horizontal;
      starPositions[index * 3 + 1] = Math.sin(elevation) * radius * 0.985;
      starPositions[index * 3 + 2] = centerZ - Math.cos(azimuth) * horizontal;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    group.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      color: palette.star,
      size: 1.05,
      sizeAttenuation: false,
      transparent: true,
      opacity: timeOfDay === 'night' ? 0.9 : 0.5,
      depthWrite: false,
    })));
  }

  const celestialRadius = radius * 0.94;
  const addGlowSprite = (color: string, size: number, opacity: number, map: THREE.Texture) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map,
      color,
      transparent: true,
      opacity,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    }));
    sprite.scale.set(size, size, 1);
    sprite.renderOrder = 30;
    group.add(sprite);
    return sprite;
  };
  const sunElevation = sunElevationDegrees(timeOfDay);
  if (sunElevation >= 0) {
    const sun = sunPositionForTimeOfDay(timeOfDay, northDirection, celestialRadius);
    const sunPoint = new THREE.Vector3(centerX + sun.x, sun.y, centerZ + sun.z);
    const sunGlow = addGlowSprite(palette.sun, radius * 0.16, 0.7, createRadialGlowTexture(96));
    sunGlow.name = 'sun-corona';
    sunGlow.position.copy(sunPoint);
    const sunDisc = addGlowSprite('#ffffff', radius * 0.035, 1, createCircleMaskTexture(64, 0.035));
    sunDisc.name = 'sun-disc';
    sunDisc.position.copy(sunPoint);
    sunDisc.renderOrder = 31;
  }

  const moonState = moonPhaseVisualState(moonPhase);
  if (moonState.visible && (timeOfDay === 'dusk' || timeOfDay === 'night')) {
    const moonAzimuth = THREE.MathUtils.degToRad(tacticalCelestialAzimuth(timeOfDay, northDirection));
    const moonElevationDegrees = timeOfDay === 'dusk' ? 14 : 48;
    const moonElevation = THREE.MathUtils.degToRad(moonElevationDegrees);
    const moonPoint = new THREE.Vector3(
      centerX + Math.sin(moonAzimuth) * Math.cos(moonElevation) * celestialRadius,
      Math.sin(moonElevation) * celestialRadius,
      centerZ - Math.cos(moonAzimuth) * Math.cos(moonElevation) * celestialRadius,
    );
    const moonGlow = addGlowSprite(palette.moon, radius * 0.11, moonPhase === 'new' ? 0.2 : 0.3, createRadialGlowTexture(80));
    moonGlow.position.copy(moonPoint);
    moonGlow.name = 'moon-corona';
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createMoonTexture(moonPhase),
      color: '#ffffff',
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }));
    moon.name = 'moon-phase-disc';
    moon.scale.set(radius * 0.04, radius * 0.04, 1);
    moon.position.copy(moonPoint);
    moon.renderOrder = 31;
    group.add(moon);
  }
  return { group, material: skyMaterial };
}

type Vec3Tuple = readonly [number, number, number];

function writeRainStreakVertices(
  target: Float32Array,
  targetOffset: number,
  originX: number,
  originY: number,
  originZ: number,
  velocityX: number,
  velocityY: number,
  velocityZ: number,
  length: number,
  halfWidth: number,
): void {
  const speed = Math.hypot(velocityX, velocityY, velocityZ) || 1;
  const directionX = velocityX / speed;
  const directionY = velocityY / speed;
  const directionZ = velocityZ / speed;
  let sideX = directionY;
  let sideY = -directionX;
  let sideZ = 0;
  const sideLength = Math.hypot(sideX, sideY, sideZ);
  if (sideLength < 1e-6) {
    sideX = 1;
    sideY = 0;
    sideZ = 0;
  } else {
    sideX /= sideLength;
    sideY /= sideLength;
  }
  const tailX = originX - directionX * length;
  const tailY = originY - directionY * length;
  const tailZ = originZ - directionZ * length;
  target.set([
    originX + sideX * halfWidth, originY + sideY * halfWidth, originZ + sideZ * halfWidth,
    tailX + sideX * halfWidth, tailY + sideY * halfWidth, tailZ + sideZ * halfWidth,
    originX - sideX * halfWidth, originY - sideY * halfWidth, originZ - sideZ * halfWidth,
    tailX - sideX * halfWidth, tailY - sideY * halfWidth, tailZ - sideZ * halfWidth,
  ], targetOffset);
}

/** Two narrow rain rails whose projected angle exactly follows the particle velocity. */
export function rainStreakVertices(
  origin: Vec3Tuple,
  velocity: Vec3Tuple,
  length: number,
  halfWidth = 0.012,
): number[] {
  const output = new Float32Array(12);
  writeRainStreakVertices(
    output,
    0,
    origin[0],
    origin[1],
    origin[2],
    velocity[0],
    velocity[1],
    velocity[2],
    length,
    halfWidth,
  );
  return Array.from(output);
}

export function rainParticleCount(intensity: number): number {
  return Math.round(220 + 2100 * Math.pow(clamp(intensity, 0, 1), 1.5));
}

export function snowParticleCount(intensity: number): number {
  return Math.round(450 + 1250 * clamp(intensity, 0, 1));
}

function particleField(
  count: number,
  bounds: number,
  ceiling: number,
  kind: Exclude<TacticalWeatherParticleType, 'none' | 'legacy-mixed'>,
  color: string,
  seed: number,
  motion: Pick<TacticalWeatherPreset, 'windAngleDegrees' | 'windTiltDegrees' | 'windSpeed' | 'fallSpeed'>,
): ParticleField {
  const isRain = kind === 'rain';
  const origins = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const renderedPositions = new Float32Array(count * (isRain ? 12 : 3));
  const renderedColors = isRain ? new Float32Array(count * 12) : null;
  const slateRain = new THREE.Color('#42545b');
  const phosphorRain = new THREE.Color('#c2d8d4');
  const rainLength = clamp(motion.fallSpeed * 0.045, 0.72, 1.8);
  const windAngle = THREE.MathUtils.degToRad(motion.windAngleDegrees);
  const windX = Math.cos(windAngle);
  const windZ = Math.sin(windAngle);
  for (let index = 0; index < count; index++) {
    const x = (deterministicUnit(index + seed) * 2 - 1) * bounds;
    const y = deterministicUnit(index + seed + 101) * ceiling;
    const z = (deterministicUnit(index + seed + 211) * 2 - 1) * bounds;
    origins[index * 3] = x;
    origins[index * 3 + 1] = y;
    origins[index * 3 + 2] = z;
    if (kind === 'rain') {
      const fallSpeed = motion.fallSpeed || 13;
      const horizontalSpeed = Math.tan(THREE.MathUtils.degToRad(motion.windTiltDegrees)) * fallSpeed;
      velocities[index * 3] = windX * horizontalSpeed;
      velocities[index * 3 + 1] = -fallSpeed;
      velocities[index * 3 + 2] = windZ * horizontalSpeed;
    } else if (kind === 'dust') {
      const gust = motion.windSpeed * (0.78 + deterministicUnit(index + seed + 317) * 0.44);
      velocities[index * 3] = windX * gust + (deterministicUnit(index + seed + 503) - 0.5) * 0.42;
      velocities[index * 3 + 1] = (deterministicUnit(index + seed + 401) - 0.5) * 0.9;
      velocities[index * 3 + 2] = windZ * gust + (deterministicUnit(index + seed + 701) - 0.5) * 0.42;
    } else if (kind === 'snow') {
      const fallSpeed = motion.fallSpeed * (0.72 + deterministicUnit(index + seed + 401) * 0.56);
      const tiltedSpeed = Math.tan(THREE.MathUtils.degToRad(motion.windTiltDegrees)) * fallSpeed;
      const horizontalSpeed = motion.windSpeed + tiltedSpeed;
      velocities[index * 3] = windX * horizontalSpeed + (deterministicUnit(index + seed + 317) - 0.5) * 0.55;
      velocities[index * 3 + 1] = -fallSpeed;
      velocities[index * 3 + 2] = windZ * horizontalSpeed + (deterministicUnit(index + seed + 503) - 0.5) * 0.55;
    } else {
      const gust = motion.windSpeed * (0.78 + deterministicUnit(index + seed + 317) * 0.44);
      velocities[index * 3] = windX * gust + (deterministicUnit(index + seed + 503) - 0.5) * 0.35;
      velocities[index * 3 + 1] = -(0.25 + deterministicUnit(index + seed + 401) * 0.9);
      velocities[index * 3 + 2] = windZ * gust + (deterministicUnit(index + seed + 701) - 0.5) * 0.35;
    }
    if (isRain) {
      const positionOffset = index * 12;
      writeRainStreakVertices(
        renderedPositions,
        positionOffset,
        x,
        y,
        z,
        velocities[index * 3],
        velocities[index * 3 + 1],
        velocities[index * 3 + 2],
        rainLength,
        0.012,
      );
      const colorOffset = index * 12;
      slateRain.toArray(renderedColors!, colorOffset);
      slateRain.toArray(renderedColors!, colorOffset + 3);
      phosphorRain.toArray(renderedColors!, colorOffset + 6);
      phosphorRain.toArray(renderedColors!, colorOffset + 9);
    } else {
      renderedPositions[index * 3] = x;
      renderedPositions[index * 3 + 1] = y;
      renderedPositions[index * 3 + 2] = z;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(renderedPositions, 3));
  if (renderedColors) geometry.setAttribute('color', new THREE.BufferAttribute(renderedColors, 3));
  const material = isRain
    ? new THREE.LineBasicMaterial({
      color: '#ffffff',
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    })
    : new THREE.PointsMaterial({
      color,
      size: kind === 'dust' ? 1.45 : 1.8,
      sizeAttenuation: false,
      transparent: true,
      opacity: kind === 'radstorm' ? 0.86 : 0.62,
      depthWrite: false,
    });
  const object = isRain
    ? new THREE.LineSegments(geometry, material as THREE.LineBasicMaterial)
    : new THREE.Points(geometry, material as THREE.PointsMaterial);
  object.frustumCulled = false;
  return {
    object,
    kind,
    origins,
    velocities,
    bounds,
    ceiling,
    lineLength: isRain ? rainLength : 0,
    windAngleDegrees: motion.windAngleDegrees,
    windTiltDegrees: motion.windTiltDegrees,
  };
}

function makeWeatherParticles(
  options: SkyboxWeatherOptions,
  preset: TacticalWeatherPreset,
): { group: THREE.Group; state: WeatherParticleState | null } {
  const group = new THREE.Group();
  group.name = 'procedural-weather';
  if (preset.particleType === 'none' || preset.intensity <= 0) return { group, state: null };
  const bounds = Math.max(14, Math.hypot(options.width, options.depth) * 0.55);
  const ceiling = 34;
  const fields: ParticleField[] = [];
  const center = new THREE.Vector3(options.centerX, 0, options.centerZ);
  const legacy = preset.id.startsWith('legacy-');
  const make = (
    kind: 'rain' | 'dust' | 'snow' | 'radstorm',
    count: number,
    seed: number,
    color: string,
  ) => fields.push(particleField(count, bounds, ceiling, kind, color, seed, preset));

  switch (preset.particleType) {
    case 'rain':
      make('rain', rainParticleCount(preset.intensity), 71, preset.particleColor);
      break;
    case 'dust':
      make('dust', Math.round(50 + 240 * preset.intensity), 127, preset.particleColor);
      break;
    case 'snow':
      make('snow', snowParticleCount(preset.intensity), 41, preset.particleColor);
      break;
    case 'radstorm':
      make('radstorm', Math.round((legacy ? 180 : 140) + (legacy ? 120 : 240) * preset.intensity), 211, preset.particleColor);
      make('dust', legacy ? 100 : Math.round(70 + 110 * preset.intensity), 813, preset.particleColor);
      break;
    case 'legacy-mixed':
      make('rain', Math.round(90 + 220 * preset.intensity), 71, '#c2d8d4');
      make('dust', Math.round(70 + 140 * preset.intensity), 127, options.themeAccent);
      break;
  }
  for (const field of fields) {
    field.object.position.copy(center);
    group.add(field.object);
  }
  return { group, state: { fields } };
}

export function buildSkyboxWeather(options: SkyboxWeatherOptions): SkyboxWeatherScene {
  const group = new THREE.Group();
  group.name = 'combat-atmosphere';
  const weatherPreset = resolveTacticalWeatherPreset(
    options.weatherPresetId,
    options.lightingCondition,
    options.timeOfDay,
    options.moonPhase,
  );
  const palette = skyPalette(options.timeOfDay, options.lightingCondition, weatherPreset);
  const level = weatherPreset.intensity;
  const maxDimension = Math.max(options.width, options.depth);
  const horizonRadius = clamp(maxDimension * 1.8, 180, 260);
  const skyRadius = clamp(maxDimension * 4, 500, 920);
  let skirt: THREE.Mesh | null = null;
  let skyMaterial: THREE.MeshBasicMaterial | null = null;

  if (options.skyboxEnabled) {
    const skirtWidth = Math.max(options.width * 16, (horizonRadius + 32) * 2);
    const skirtDepth = Math.max(options.depth * 16, (horizonRadius + 32) * 2);
    const groundGeometry = new THREE.PlaneGeometry(skirtWidth, skirtDepth);
    const groundMaterial = new THREE.MeshStandardMaterial({
      color: options.themeCard,
      roughness: 1,
      metalness: 0,
    });
    skirt = new THREE.Mesh(groundGeometry, groundMaterial);
    skirt.name = 'outer-wasteland-skirt';
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.set(options.centerX, -0.04, options.centerZ);
    skirt.receiveShadow = options.weatherLightingEnabled;
    group.add(skirt);

    const edgePoints = [
      new THREE.Vector3(-0.5, 0.015, -0.5),
      new THREE.Vector3(options.width - 0.5, 0.015, -0.5),
      new THREE.Vector3(options.width - 0.5, 0.015, options.depth - 0.5),
      new THREE.Vector3(-0.5, 0.015, options.depth - 0.5),
    ];
    const boundary = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(edgePoints),
      new THREE.LineBasicMaterial({
        color: options.themeAccent,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
        depthWrite: false,
        fog: false,
      }),
    );
    boundary.name = 'playable-board-boundary';
    boundary.renderOrder = 1000;
    group.add(boundary);
    group.add(buildBackgroundScenery({
      sceneryId: options.backgroundSceneryId,
      terrainPresetId: options.terrainPresetId,
      centerX: options.centerX,
      centerZ: options.centerZ,
      referenceRadius: horizonRadius,
      ridgeColor: palette.ridge,
      ridgeHighlightColor: palette.ridgeHighlight,
      horizonColor: palette.horizon,
    }));
    const sky = makeSkyDome(
      palette,
      options.centerX,
      options.centerZ,
      skyRadius,
      options.timeOfDay,
      options.moonPhase,
      options.northDirection,
    );
    group.add(sky.group);
    skyMaterial = sky.material;
  }

  const weather = options.weatherLightingEnabled
    ? makeWeatherParticles(options, weatherPreset)
    : { group: new THREE.Group(), state: null };
  group.add(weather.group);

  const azimuth = THREE.MathUtils.degToRad(tacticalCelestialAzimuth(options.timeOfDay, options.northDirection));
  const lightElevationDegrees = options.timeOfDay === 'night'
    ? (options.moonPhase === 'none' ? 18 : 48)
    : sunElevationDegrees(options.timeOfDay);
  const elevation = THREE.MathUtils.degToRad(lightElevationDegrees);
  const lightRadius = Math.max(100, maxDimension * 1.35);
  const moonIntensity: Record<TacticalMoonPhase, number> = {
    none: 0,
    new: 0.06,
    crescent: 0.22,
    full: 0.48,
  };
  const keyIntensity = options.timeOfDay === 'night'
    ? moonIntensity[options.moonPhase]
    : palette.keyIntensity;
  const keyColor = weatherPreset.radioactive
    ? palette.keyColor
    : options.timeOfDay === 'night' ? palette.moon : palette.keyColor;
  const fogDensity = options.weatherLightingEnabled
    ? Math.max(palette.fogDensity, weatherPreset.fogDensity ?? 0)
      + (weatherPreset.id.startsWith('legacy-') ? level * 0.0038 : 0)
    : 0;
  const lighting: AtmosphereLighting = {
    skyBackground: new THREE.Color(options.skyboxEnabled ? palette.horizon : options.themeBackground),
    fog: options.weatherLightingEnabled ? new THREE.FogExp2(palette.fog, fogDensity) : null,
    ambientColor: new THREE.Color(palette.ambientColor),
    ambientIntensity: options.timeOfDay === 'night' && options.moonPhase === 'none'
      ? 0.13
      : palette.ambientIntensity,
    keyColor: new THREE.Color(keyColor),
    keyIntensity,
    keyPosition: new THREE.Vector3(
      options.centerX + Math.sin(azimuth) * Math.cos(elevation) * lightRadius,
      Math.sin(elevation) * lightRadius,
      options.centerZ - Math.cos(azimuth) * Math.cos(elevation) * lightRadius,
    ),
    fillColor: new THREE.Color(palette.fillColor),
    fillIntensity: options.timeOfDay === 'night' ? 0.08 : palette.fillIntensity,
    fillPosition: new THREE.Vector3(
      options.centerX - Math.sin(azimuth) * lightRadius * 0.6,
      Math.max(8, lightRadius * 0.28),
      options.centerZ + Math.cos(azimuth) * lightRadius * 0.6,
    ),
    shadowsEnabled: options.weatherLightingEnabled,
  };
  return { group, skirt, particles: weather.state, lighting, skyMaterial };
}

export function applyBuiltInTerrainToSkirt(
  skirt: THREE.Mesh | null,
  terrainTexture: THREE.Texture,
  textureScale: number,
): void {
  if (!skirt || !(skirt.material instanceof THREE.MeshStandardMaterial)) return;
  const texture = terrainTexture.clone();
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  const tileSize = 18 * Math.max(0.1, textureScale);
  const skirtWidth = (skirt.geometry as THREE.PlaneGeometry).parameters.width;
  const skirtDepth = (skirt.geometry as THREE.PlaneGeometry).parameters.height;
  texture.repeat.set(skirtWidth / tileSize, skirtDepth / tileSize);
  texture.offset.set(0.173, 0.287);
  texture.needsUpdate = true;
  skirt.material.map?.dispose();
  skirt.material.map = texture;
  skirt.material.color.set('#ffffff');
  skirt.material.needsUpdate = true;
}

export function updateWeatherParticles(
  state: WeatherParticleState | null,
  deltaSeconds: number,
  centerX?: number,
  centerZ?: number,
): void {
  if (!state || deltaSeconds <= 0) return;
  const delta = Math.min(0.06, deltaSeconds);
  for (const field of state.fields) {
    if (centerX !== undefined) field.object.position.x = centerX;
    if (centerZ !== undefined) field.object.position.z = centerZ;
    const attribute = field.object.geometry.getAttribute('position') as THREE.BufferAttribute;
    const positions = attribute.array as Float32Array;
    const isRain = field.object instanceof THREE.LineSegments;
    const count = field.origins.length / 3;
    for (let index = 0; index < count; index++) {
      const offset = index * 3;
      field.origins[offset] += field.velocities[offset] * delta;
      field.origins[offset + 1] += field.velocities[offset + 1] * delta;
      field.origins[offset + 2] += field.velocities[offset + 2] * delta;
      if (field.origins[offset + 1] < -1) {
        field.origins[offset + 1] = field.ceiling;
        field.origins[offset] = (deterministicUnit(index + Math.floor(Date.now() / 1000)) * 2 - 1) * field.bounds;
        field.origins[offset + 2] = (deterministicUnit(index + 101 + Math.floor(Date.now() / 1000)) * 2 - 1) * field.bounds;
      }
      if (field.origins[offset] > field.bounds) field.origins[offset] = -field.bounds;
      if (field.origins[offset] < -field.bounds) field.origins[offset] = field.bounds;
      if (field.origins[offset + 2] > field.bounds) field.origins[offset + 2] = -field.bounds;
      if (field.origins[offset + 2] < -field.bounds) field.origins[offset + 2] = field.bounds;
      const outputOffset = index * (isRain ? 12 : 3);
      if (isRain) {
        writeRainStreakVertices(
          positions,
          outputOffset,
          field.origins[offset],
          field.origins[offset + 1],
          field.origins[offset + 2],
          field.velocities[offset],
          field.velocities[offset + 1],
          field.velocities[offset + 2],
          field.lineLength,
          0.012,
        );
      } else {
        positions[outputOffset] = field.origins[offset];
        positions[outputOffset + 1] = field.origins[offset + 1];
        positions[outputOffset + 2] = field.origins[offset + 2];
      }
    }
    attribute.needsUpdate = true;
  }
}
