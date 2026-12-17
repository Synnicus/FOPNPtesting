export interface MapGestureView {
  zoom: number;
  x: number;
  y: number;
}

export interface MapGestureSize {
  width: number;
  height: number;
}

export interface MapGesturePoint {
  x: number;
  y: number;
}

/** Pan the map so a point in map coordinates lands at the viewport center. */
export function centerMapOnPoint(
  view: MapGestureView,
  mapSize: MapGestureSize,
  point: MapGesturePoint,
): MapGestureView {
  if (mapSize.width <= 0 || mapSize.height <= 0
    || !Number.isFinite(point.x) || !Number.isFinite(point.y)
    || !Number.isFinite(view.zoom) || view.zoom <= 0) return view;
  return {
    ...view,
    x: (mapSize.width / 2 - point.x) * view.zoom,
    y: (mapSize.height / 2 - point.y) * view.zoom,
  };
}

/** Zoom while keeping the map point under an anchor stationary in the viewport. */
export function zoomMapAtPoint(
  view: MapGestureView,
  size: MapGestureSize,
  zoom: number,
  anchor: MapGesturePoint,
): MapGestureView {
  if (!Number.isFinite(zoom) || zoom <= 0 || !Number.isFinite(view.zoom) || view.zoom <= 0) return view;
  const ratio = zoom / view.zoom;
  const centerX = size.width / 2;
  const centerY = size.height / 2;
  return {
    zoom,
    x: anchor.x - centerX - ratio * (anchor.x - centerX - view.x),
    y: anchor.y - centerY - ratio * (anchor.y - centerY - view.y),
  };
}

/** Cursor-centered zoom amount for a browser wheel event. */
export function wheelZoom(
  view: MapGestureView,
  size: MapGestureSize,
  deltaY: number,
  minZoom: number,
  maxZoom: number,
  anchor: MapGesturePoint,
): MapGestureView {
  if (!Number.isFinite(deltaY)) return view;
  const zoom = Math.min(maxZoom, Math.max(minZoom, view.zoom * Math.exp(-deltaY * 0.0015)));
  return zoomMapAtPoint(view, size, zoom, anchor);
}

/** Two-finger pinch zoom centered on the viewport. */
export function pinchZoom(
  start: MapGestureView,
  size: MapGestureSize,
  startDistance: number,
  distance: number,
  minZoom: number,
  maxZoom: number,
): MapGestureView {
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(distance) || distance <= 0) return start;
  const zoom = Math.min(maxZoom, Math.max(minZoom, start.zoom * distance / startDistance));
  return zoomMapAtPoint(start, size, zoom, { x: size.width / 2, y: size.height / 2 });
}
