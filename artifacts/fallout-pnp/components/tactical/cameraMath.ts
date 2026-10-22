const MIN_CAMERA_DISTANCE = 2.5;
const MAX_CAMERA_DISTANCE = 1000;
const CAMERA_FOV_RADIANS = 42 * Math.PI / 180;
export const RESET_CAMERA_PHI = Math.PI / 2;
const MAX_ORBIT_PHI = RESET_CAMERA_PHI - 0.1;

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
): { repeatX: number; repeatY: number; offsetX: number; offsetY: number; repeats: boolean } {
  if (hasUploadedMap) return { repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, repeats: false };
  const tileSize = 18 * Math.max(0.1, backgroundScale);
  return {
    repeatX: floorWidth / tileSize,
    repeatY: floorHeight / tileSize,
    offsetX: 0.173,
    offsetY: 0.287,
    repeats: true,
  };
}
