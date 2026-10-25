/**
 * Passenger capacity is printed as text in the vehicle catalog (for example,
 * "2 cab, 5 bed" or "4–20"). Use the listed maximum for ranges and add
 * separately listed seating groups.
 */
export function vehiclePassengerSeatCount(description: string | undefined): number {
  if (!description) return 0;
  const counts = description.match(/\d+\s*(?:[–—-]\s*\d+)?/g) ?? [];
  const total = counts.reduce((sum, count) => {
    const range = count.match(/(\d+)\s*[–—-]\s*(\d+)/);
    return sum + Number(range?.[2] ?? count.match(/\d+/)?.[0] ?? 0);
  }, 0);
  return Math.max(0, Math.min(100, total));
}
