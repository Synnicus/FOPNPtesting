const MIN_CAMERA_DISTANCE = 2.5;
const MAX_CAMERA_DISTANCE = 1000;
const CAMERA_FOV_RADIANS = 42 * Math.PI / 180;
export const RESET_CAMERA_PHI = Math.PI / 2;
const MAX_ORBIT_PHI = RESET_CAMERA_PHI - 0.1;

export function initialCameraFocus<T extends { characterId: string }>(
  tokens: readonly T[],
  activeId: string | null,
): T | undefined {
  return tokens.find(token => token.characterId === activeId) ?? tokens[0];
}

export function isCameraOnStandeeFront(
  camera: { x: number; z: number },
  standee: { x: number; z: number },
  headingDegrees: number,
): boolean {
  const heading = headingDegrees * Math.PI / 180;
  // The base-facing arrow points toward -Z at 0 degrees. Keep this vector in
  // the same compass convention as the arrow and facingGroup rotation.
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  return (camera.x - standee.x) * forwardX + (camera.z - standee.z) * forwardZ >= 0;
}

export function standeeArtworkFrontHeading(directionDegrees: number): number {
  // The standee plane is yawed by -directionDegrees, while PlaneGeometry's
  // unmirrored front normal starts at +Z. Its visible artwork front is
  // therefore opposite the base arrow's compass direction.
  return ((directionDegrees + 180) % 360 + 360) % 360;
}

export function clampCameraPhi(phi: number): number {
  // Keep manual orbit just shy of straight overhead. The exact bird's-eye
  // pose is reserved for the map-fit/reset button to avoid the orbit singularity.
  return Math.max(0.02, Math.min(MAX_ORBIT_PHI, phi));
}

export function pinchCameraDistance(startDistance: number, startTouchDistance: number, currentTouchDistance: number): number {
  return Math.max(
    MIN_CAMERA_DISTANCE,
    Math.min(MAX_CAMERA_DISTANCE, startDistance * startTouchDistance / Math.max(1, currentTouchDistance)),
  );
}

export function fitCameraDistance(
  width: number,
  height: number,
  columns: number,
  rows: number,
  grid: 'hex' | 'square',
): number {
  const aspect = Math.max(0.05, width / Math.max(1, height));
  const mapWidth = columns + (grid === 'hex' ? rows / 2 : 0);
  const mapHeight = rows * (grid === 'hex' ? Math.sqrt(3) / 2 : 1);
  const tangent = Math.tan(CAMERA_FOV_RADIANS / 2);
  const distanceByHeight = mapHeight / (2 * tangent);
  const distanceByWidth = mapWidth / (2 * tangent * aspect);
  return Math.max(MIN_CAMERA_DISTANCE, distanceByHeight, distanceByWidth) * 1.12;
}

export function fitCameraDistanceForArea(width: number, height: number, areaWidth: number, areaHeight: number): number {
  const aspect = Math.max(0.05, width / Math.max(1, height));
  const tangent = Math.tan(CAMERA_FOV_RADIANS / 2);
  const distanceByHeight = Math.max(1, areaHeight) / (2 * tangent);
  const distanceByWidth = Math.max(1, areaWidth) / (2 * tangent * aspect);
  return Math.max(MIN_CAMERA_DISTANCE, distanceByHeight, distanceByWidth) * 1.12;
}

export function floorTextureLayout(
  floorWidth: number,
  floorHeight: number,
  backgroundScale: number,
  hasUploadedMap: boolean,
  textureWidth = floorWidth,
  textureHeight = floorHeight,
): { repeatX: number; repeatY: number; offsetX: number; offsetY: number; repeats: boolean; mirrored: boolean } {
  const scale = Math.max(0.1, backgroundScale);
  if (hasUploadedMap) {
    return {
      repeatX: floorWidth / (Math.max(0.1, textureWidth) * scale),
      repeatY: floorHeight / (Math.max(0.1, textureHeight) * scale),
      offsetX: 0,
      offsetY: 0,
      repeats: true,
      mirrored: true,
    };
  }
  const tileSize = 18 * scale;
  return {
    repeatX: floorWidth / tileSize,
    repeatY: floorHeight / tileSize,
    offsetX: 0.173,
    offsetY: 0.287,
    repeats: true,
    mirrored: false,
  };
}

export function panCameraFocus(
  start: { theta: number; phi: number; distance: number; x: number; z: number },
  dx: number,
  dy: number,
  viewportHeight: number,
): { x: number; z: number } {
  const worldPerPixel = (2 * Math.max(MIN_CAMERA_DISTANCE, start.distance)
    * Math.tan(CAMERA_FOV_RADIANS / 2)) / Math.max(180, viewportHeight);
  const sinPhi = Math.max(0.15, Math.sin(start.phi));
  return {
    x: start.x - dx * worldPerPixel * Math.cos(start.theta)
      - dy * worldPerPixel * Math.sin(start.theta) / sinPhi,
    z: start.z + dx * worldPerPixel * Math.sin(start.theta)
      - dy * worldPerPixel * Math.cos(start.theta) / sinPhi,
  };
}
