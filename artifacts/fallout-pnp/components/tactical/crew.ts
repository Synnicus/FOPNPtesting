import type { Character } from '../../context/types.ts';
import { makeBoardToken, type TacticalBoard } from '../../data/tacticalBoard.ts';

type Role = 'pilotCharacterId' | 'gunnerCharacterId';
export type VehicleCrewSeat =
  | { kind: 'pilot' }
  | { kind: 'gunner' }
  | { kind: 'passenger'; seatNumber: number };

export const vehicleCrewIds = (v: Character) => [
  v.vehicleCrew?.pilotCharacterId,
  v.vehicleCrew?.gunnerCharacterId,
  ...Object.values(v.vehicleCrew?.passengerCharacterIds ?? {}),
].filter(Boolean) as string[];
const crewIds = vehicleCrewIds;

export function findVehicleCrewAssignment(
  characters: readonly Character[],
  characterId: string,
): { vehicle: Character; seat: VehicleCrewSeat } | null {
  for (const vehicle of characters) {
    if (!vehicle.vehicle || vehicle.inStorage) continue;
    const crew = vehicle.vehicleCrew;
    if (crew?.pilotCharacterId === characterId) return { vehicle, seat: { kind: 'pilot' } };
    if (crew?.gunnerCharacterId === characterId) return { vehicle, seat: { kind: 'gunner' } };
    for (const [number, id] of Object.entries(crew?.passengerCharacterIds ?? {})) {
      const seatNumber = Number(number);
      if (id === characterId && Number.isInteger(seatNumber) && seatNumber > 0) {
        return { vehicle, seat: { kind: 'passenger', seatNumber } };
      }
    }
  }
  return null;
}

/** Horizontal offset for a crew portrait in a centered row. */
export function vehicleCrewBadgeOffset(index: number, count: number, step: number): number {
  if (count <= 0 || !Number.isFinite(index) || !Number.isFinite(step)) return 0;
  return (index - (count - 1) / 2) * step;
}

/** Characters seated in a deployed vehicle; they are drawn and hit-tested through the vehicle token only. */
export function boardedIds(characters: readonly Character[]): Set<string> {
  return new Set(characters.filter(c => !c.inStorage && c.vehicle).flatMap(crewIds));
}

/** Board tokens that should render: existing, not stored, and not boarded in a vehicle. */
export function visibleTokens(board: TacticalBoard, characters: readonly Character[]) {
  const boarded = boardedIds(characters);
  return board.tokens.filter(t => {
    const ch = characters.find(x => x.id === t.characterId);
    return !!ch && !ch.inStorage && !boarded.has(t.characterId);
  });
}

/**
 * Sets or clears one crew seat. A character can sit in only one seat of one vehicle:
 * earlier seats are detached first. Boarding removes the independent token; leaving restores it at the vehicle.
 */
export function assignVehicleSeatExclusive(args: {
  characters: readonly Character[]; vehicleId: string; seat: VehicleCrewSeat; crewId: string | undefined;
  updateCharacter: (c: Character) => void; updateBoard: (fn: (b: TacticalBoard) => TacticalBoard) => void;
}) {
  const { characters, vehicleId, seat, crewId } = args;
  const before = boardedIds(characters);
  const changed = new Map<string, Character>();
  for (const v of characters) {
    if (!v.vehicle || v.inStorage) continue;
    let crew = { ...(v.vehicleCrew ?? {}) };
    let dirty = false;
    let passengers = { ...(crew.passengerCharacterIds ?? {}) };
    if (crewId) {
      for (const r of ['pilotCharacterId', 'gunnerCharacterId'] as const) {
        if (crew[r] === crewId && !(v.id === vehicleId && seat.kind === (r === 'pilotCharacterId' ? 'pilot' : 'gunner'))) {
          crew = { ...crew, [r]: undefined };
          dirty = true;
        }
      }
      for (const [number, id] of Object.entries(passengers)) {
        if (id === crewId && !(v.id === vehicleId && seat.kind === 'passenger' && Number(number) === seat.seatNumber)) {
          delete passengers[number];
          dirty = true;
        }
      }
    }
    if (v.id === vehicleId) {
      if (seat.kind === 'pilot') crew = { ...crew, pilotCharacterId: crewId };
      else if (seat.kind === 'gunner') crew = { ...crew, gunnerCharacterId: crewId };
      else if (Number.isInteger(seat.seatNumber) && seat.seatNumber > 0) {
        if (crewId) passengers[String(seat.seatNumber)] = crewId;
        else delete passengers[String(seat.seatNumber)];
      }
      crew = { ...crew, passengerCharacterIds: Object.keys(passengers).length ? passengers : undefined };
      dirty = true;
    } else if (dirty) {
      crew = { ...crew, passengerCharacterIds: Object.keys(passengers).length ? passengers : undefined };
    }
    if (dirty) changed.set(v.id, { ...v, vehicleCrew: crew });
  }
  changed.forEach(c => args.updateCharacter(c));
  const after = new Set<string>();
  for (const v of characters) {
    if (v.inStorage || !v.vehicle) continue;
    (crewIds(changed.get(v.id) ?? v)).forEach(id => after.add(id));
  }
  const released = [...before].filter(id => !after.has(id));
  args.updateBoard(b => {
    let tokens = b.tokens.filter(t => !after.has(t.characterId));
    for (const id of released) {
      if (tokens.some(t => t.characterId === id)) continue;
      const host = characters.find(v => v.vehicle && crewIds(v).includes(id));
      const at = tokens.find(t => t.characterId === host?.id) ?? b.tokens.find(t => t.characterId === vehicleId);
      if (at && characters.some(c => c.id === id && !c.inStorage)) tokens = [...tokens, makeBoardToken(id, { q: at.q, r: at.r })];
    }
    return { ...b, tokens };
  });
}

/** Compatibility wrapper for existing pilot/gunner creation and edit flows. */
export function assignCrewExclusive(args: {
  characters: readonly Character[]; vehicleId: string; role: Role; crewId: string | undefined;
  updateCharacter: (c: Character) => void; updateBoard: (fn: (b: TacticalBoard) => TacticalBoard) => void;
}) {
  assignVehicleSeatExclusive({
    ...args,
    seat: args.role === 'pilotCharacterId' ? { kind: 'pilot' } : { kind: 'gunner' },
  });
}
