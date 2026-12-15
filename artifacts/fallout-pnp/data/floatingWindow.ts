/**
 * Pure geometry and gating rules for the desktop-only floating Combat Calculator
 * window. Kept free of React so the clamp/resize/maximize behavior is testable.
 */

export interface WindowRect { x: number; y: number; width: number; height: number }
/** Usable area for the window, in the coordinate space of its container. */
export interface WindowBounds { width: number; height: number; top: number; bottom: number }
export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const FLOATING_MIN_WIDTH = 380;
export const FLOATING_MIN_HEIGHT = 320;
export const FLOATING_MINIMIZED_WIDTH = 300;
export const FLOATING_MINIMIZED_HEIGHT = 40;
/** Viewport width at or above which the floating window may be offered. */
export const FLOATING_DESKTOP_MIN_WIDTH = 900;
const EDGE_MARGIN = 8;
/** Space kept clear along the bottom when maximized so the battlefield HUD stays usable. */
export const FLOATING_HUD_RESERVE = 168;

/** Desktop web / executable only: wide viewport, fine pointer, never native or phone landscape. */
export function isFloatingCalculatorEligible(input: {
  platform: string;
  width: number;
  finePointer: boolean;
  mobileWebLandscape: boolean;
}): boolean {
  return input.platform === 'web'
    && input.width >= FLOATING_DESKTOP_MIN_WIDTH
    && input.finePointer
    && !input.mobileWebLandscape;
}

const areaHeight = (bounds: WindowBounds) => Math.max(0, bounds.height - bounds.top - bounds.bottom);

function maxSize(bounds: WindowBounds) {
  return {
    width: Math.max(FLOATING_MIN_WIDTH, bounds.width - EDGE_MARGIN * 2),
    height: Math.max(FLOATING_MIN_HEIGHT, areaHeight(bounds) - EDGE_MARGIN * 2),
  };
}

/** Keep size inside min/max and the whole window inside the bounds. */
export function clampRect(rect: WindowRect, bounds: WindowBounds): WindowRect {
  const max = maxSize(bounds);
  const width = Math.min(max.width, Math.max(FLOATING_MIN_WIDTH, rect.width));
  const height = Math.min(max.height, Math.max(FLOATING_MIN_HEIGHT, rect.height));
  const maxX = Math.max(0, bounds.width - width);
  const minY = bounds.top;
  const maxY = Math.max(minY, bounds.height - bounds.bottom - height);
  return {
    width,
    height,
    x: Math.min(maxX, Math.max(0, rect.x)),
    y: Math.min(maxY, Math.max(minY, rect.y)),
  };
}

export function defaultFloatingRect(bounds: WindowBounds): WindowRect {
  const width = Math.min(520, Math.max(FLOATING_MIN_WIDTH, Math.round(bounds.width * 0.36)));
  const height = Math.min(640, Math.max(FLOATING_MIN_HEIGHT, Math.round(areaHeight(bounds) * 0.7)));
  return clampRect({
    width,
    height,
    x: bounds.width - width - 16,
    y: bounds.top + 56,
  }, bounds);
}

/** Fill the workspace but leave the bottom HUD strip uncovered. */
export function maximizedFloatingRect(bounds: WindowBounds): WindowRect {
  const reserve = Math.min(FLOATING_HUD_RESERVE, Math.max(0, areaHeight(bounds) - FLOATING_MIN_HEIGHT - EDGE_MARGIN * 2));
  return clampRect({
    x: EDGE_MARGIN,
    y: bounds.top + EDGE_MARGIN,
    width: bounds.width - EDGE_MARGIN * 2,
    height: areaHeight(bounds) - EDGE_MARGIN * 2 - reserve,
  }, bounds);
}

/** Compact header bar that can be dragged anywhere inside the bounds. */
export function minimizedFloatingRect(position: { x: number; y: number }, bounds: WindowBounds): WindowRect {
  const width = Math.min(FLOATING_MINIMIZED_WIDTH, bounds.width);
  const maxY = Math.max(bounds.top, bounds.height - bounds.bottom - FLOATING_MINIMIZED_HEIGHT);
  return {
    width,
    height: FLOATING_MINIMIZED_HEIGHT,
    x: Math.min(Math.max(0, bounds.width - width), Math.max(0, position.x)),
    y: Math.min(maxY, Math.max(bounds.top, position.y)),
  };
}

export function dragFloatingRect(start: WindowRect, dx: number, dy: number, bounds: WindowBounds): WindowRect {
  return clampRect({ ...start, x: start.x + dx, y: start.y + dy }, bounds);
}

export function resizeFloatingRect(
  start: WindowRect,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  bounds: WindowBounds,
): WindowRect {
  const max = maxSize(bounds);
  let { x, y, width, height } = start;
  if (edge.includes('e')) width = start.width + dx;
  if (edge.includes('s')) height = start.height + dy;
  if (edge.includes('w')) { width = start.width - dx; }
  if (edge.includes('n')) { height = start.height - dy; }
  width = Math.min(max.width, Math.max(FLOATING_MIN_WIDTH, width));
  height = Math.min(max.height, Math.max(FLOATING_MIN_HEIGHT, height));
  // West/north edges move the origin so the opposite edge stays anchored.
  if (edge.includes('w')) x = start.x + start.width - width;
  if (edge.includes('n')) y = start.y + start.height - height;
  return clampRect({ x, y, width, height }, bounds);
}
