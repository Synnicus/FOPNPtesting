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

/** Every configured mount seat reserves one seat that would otherwise hold a passenger. */
export function vehicleMountedWeaponSeatCount(
  weaponSlots: readonly { weaponId?: string | null; name?: string; quantity?: number }[] | undefined,
): number {
  return weaponSlots?.length ?? 0;
}

/** Capacity available to passengers after mounted-weapon seats are reserved. */
export function vehicleAvailablePassengerSeatCount(
  description: string | undefined,
  mountedWeaponSeats: number,
): number {
  const consumedSeats = Math.max(0, Math.min(100, Math.floor(mountedWeaponSeats) || 0));
  return Math.max(0, vehiclePassengerSeatCount(description) - consumedSeats);
}
