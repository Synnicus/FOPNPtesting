import React, { useMemo, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import BoardCanvas from '@/components/tactical/BoardCanvas';
import type { Character } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';
import { createTacticalBoard, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';
import { vehiclePassengerSeatCount } from '@/data/vehicleSeats';

const BOARD_COLUMNS = 50;
const BOARD_ROWS = 30;
const VEHICLE_ID = 'browser-full-crew-vehicle';
const SAMPLE_CHARACTER = PREMADE_CHARACTERS[0];
const MAX_CAPACITY_VEHICLE = BUILT_IN_VEHICLES.reduce((largest, candidate) =>
  vehiclePassengerSeatCount(candidate.passengers) > vehiclePassengerSeatCount(largest.passengers)
    ? candidate
    : largest,
);
const PASSENGER_COUNT = vehiclePassengerSeatCount(MAX_CAPACITY_VEHICLE.passengers);
const PILOT_ID = 'browser-full-crew-pilot';
const GUNNER_ID = 'browser-full-crew-gunner';
const PASSENGER_IDS = Array.from({ length: PASSENGER_COUNT }, (_, index) =>
  `browser-full-crew-passenger-${index + 1}`,
);
const OCCUPANT_IDS = [PILOT_ID, GUNNER_ID, ...PASSENGER_IDS];
const VEHICLE = {
  ...spawnVehicleCharacter(MAX_CAPACITY_VEHICLE, VEHICLE_ID),
  name: 'Full Crew Coach',
  vehicleCrew: {
    pilotCharacterId: PILOT_ID,
    gunnerCharacterId: GUNNER_ID,
    passengerCharacterIds: Object.fromEntries(
      PASSENGER_IDS.map((id, index) => [String(index + 1), id]),
    ),
  },
};

function createOccupant(id: string, seatIndex: number): Character {
  if (!SAMPLE_CHARACTER) throw new Error('Crew portrait browser fixture requires a premade character.');
  return {
    ...createCharacterFromPremade(SAMPLE_CHARACTER, id),
    name: `Crew Member ${seatIndex + 1}`,
  };
}

const CREW = OCCUPANT_IDS.map(createOccupant);
const BOARD = {
  ...createTacticalBoard(),
  columns: BOARD_COLUMNS,
  rows: BOARD_ROWS,
  grid: 'square' as const,
  tokens: [makeBoardToken(VEHICLE_ID, { q: BOARD_COLUMNS / 2, r: BOARD_ROWS / 2 }, true, {
    width: 2,
    length: 2,
  })],
};

export default function VehicleCrewBadgesTestScreen() {
  const centerRef = useRef<BoardCell>({ q: BOARD_COLUMNS / 2, r: BOARD_ROWS / 2 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lastHit, setLastHit] = useState<string | null>(null);
  const characters = useMemo(() => [VEHICLE, ...CREW], []);

  if (!__DEV__ || Platform.OS !== 'web') return null;
  return (
    <View style={{ flex: 1 }}>
      <Text testID="vehicle-crew-badges-test-state" style={{ display: 'none' }}>
        {JSON.stringify({
          passengerCount: PASSENGER_COUNT,
          occupantIds: OCCUPANT_IDS,
          selectedId,
          lastHit,
        })}
      </Text>
      <BoardCanvas
        board={BOARD}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        characters={characters}
        selectedId={selectedId}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        dragEnabled={false}
        cameraControlsEnabled={false}
        onTap={(_cell, hit) => {
          setLastHit(hit ? `${hit.kind}:${hit.id}` : 'empty');
          setSelectedId(hit?.kind === 'crew' ? hit.id : null);
        }}
        onDrop={() => {}}
      />
    </View>
  );
}
