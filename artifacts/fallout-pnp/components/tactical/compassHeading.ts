export const COMPASS_DIRECTIONS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

export const COMPASS_STEP_DEGREES = 22.5;

export function getCompassHeading(value: number) {
  const normalized = ((value % 360) + 360) % 360;
  const index = Math.round(normalized / COMPASS_STEP_DEGREES) % COMPASS_DIRECTIONS.length;
  const roundedDegrees = Math.round(normalized * 10) / 10;
  const degrees = roundedDegrees >= 360 ? 0 : roundedDegrees;
  const degreesText = Number.isInteger(degrees) ? String(degrees) : degrees.toFixed(1);

  return {
    index,
    direction: COMPASS_DIRECTIONS[index],
    degrees,
    text: `${COMPASS_DIRECTIONS[index]} ${degreesText}°`,
  };
}

export function stepCompassHeading(value: number, step: -1 | 1) {
  const { index } = getCompassHeading(value);
  const nextIndex = (index + step + COMPASS_DIRECTIONS.length) % COMPASS_DIRECTIONS.length;
  return nextIndex * COMPASS_STEP_DEGREES;
}
