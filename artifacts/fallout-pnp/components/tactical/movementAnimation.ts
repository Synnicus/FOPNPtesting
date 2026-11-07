export interface MovementPoint {
  x: number;
  y: number;
}

export interface MovementAnimation {
  points: MovementPoint[];
  cumulativeDistances: number[];
  totalDistance: number;
  startedAt: number;
  durationMs: number;
}

export function createMovementAnimation(
  from: MovementPoint,
  to: MovementPoint,
  route: readonly MovementPoint[] = [],
  startedAt = Date.now(),
  durationPerUnitMs = 300,
): MovementAnimation | null {
  const points: MovementPoint[] = [];
  for (const point of [from, ...route, to]) {
    const previous = points[points.length - 1];
    if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > 0.0001) {
      points.push({ x: point.x, y: point.y });
    }
  }
  if (points.length < 2) return null;
  const cumulativeDistances = [0];
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const point = points[index];
    cumulativeDistances.push(
      cumulativeDistances[index - 1] + Math.hypot(point.x - previous.x, point.y - previous.y),
    );
  }
  const totalDistance = cumulativeDistances[cumulativeDistances.length - 1];
  if (totalDistance <= 0.0001) return null;
  return {
    points,
    cumulativeDistances,
    totalDistance,
    startedAt,
    durationMs: Math.min(4200, Math.max(750, totalDistance * durationPerUnitMs)),
  };
}

export function sampleMovementAnimation(
  animation: MovementAnimation,
  now = Date.now(),
): { point: MovementPoint; complete: boolean } {
  const linearProgress = Math.min(1, Math.max(0, (now - animation.startedAt) / animation.durationMs));
  const easedProgress = linearProgress * linearProgress * (3 - 2 * linearProgress);
  const distance = animation.totalDistance * easedProgress;
  if (linearProgress >= 1) {
    return { point: animation.points[animation.points.length - 1], complete: true };
  }
  let segmentIndex = 1;
  while (
    segmentIndex < animation.cumulativeDistances.length - 1
    && animation.cumulativeDistances[segmentIndex] < distance
  ) segmentIndex++;
  const startDistance = animation.cumulativeDistances[segmentIndex - 1];
  const segmentDistance = animation.cumulativeDistances[segmentIndex] - startDistance;
  const segmentProgress = segmentDistance > 0 ? (distance - startDistance) / segmentDistance : 1;
  const from = animation.points[segmentIndex - 1];
  const to = animation.points[segmentIndex];
  return {
    point: {
      x: from.x + (to.x - from.x) * segmentProgress,
      y: from.y + (to.y - from.y) * segmentProgress,
    },
    complete: false,
  };
}
