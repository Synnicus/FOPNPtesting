import React, { useMemo, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import type { Character } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';
import { createTacticalBoard, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';

type TestCameraPose = { theta: number; phi: number; distance: number; x: number; z: number };

const BOARD_COLUMNS = 13;
const BOARD_ROWS = 9;
const VEHICLE_ID = 'browser-crew-vehicle';
const SAMPLE_CHARACTER = PREMADE_CHARACTERS[0];
const VEHICLE_PROFILE = BUILT_IN_VEHICLES.find(candidate => candidate.id === 'corvega_highwayman');
if (!VEHICLE_PROFILE) throw new Error('Crew portrait browser fixture requires the built-in Corvega profile.');
const PILOT_ID = 'browser-crew-pilot';
const GUNNER_ID = 'browser-crew-gunner';
const PASSENGER_ID = 'browser-crew-passenger';
const OCCUPANT_IDS = [PILOT_ID, GUNNER_ID, PASSENGER_ID];
const VEHICLE = {
  ...spawnVehicleCharacter(VEHICLE_PROFILE, VEHICLE_ID),
  name: 'Crew Test Vehicle',
  vehicleCrew: {
    pilotCharacterId: PILOT_ID,
    gunnerCharacterId: GUNNER_ID,
    passengerCharacterIds: { '1': PASSENGER_ID },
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
  const [loadedPortraitIds, setLoadedPortraitIds] = useState<string[]>([]);
  const [cameraPose, setCameraPose] = useState<TestCameraPose | null>(null);
  const characters = useMemo(() => [VEHICLE, ...CREW], []);

  if (!__DEV__ || Platform.OS !== 'web') return null;
  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <Text testID="vehicle-crew-badges-test-state" style={{ display: 'none' }}>
        {JSON.stringify({
          occupantIds: OCCUPANT_IDS,
          pilotId: PILOT_ID,
          gunnerId: GUNNER_ID,
          passengerId: PASSENGER_ID,
          selectedId,
          lastHit,
          loadedPortraitIds,
          cameraPose,
        })}
      </Text>
      <Board3DCanvas
        board={BOARD}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        characters={characters}
        selectedId={selectedId}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        initialFocusCell={{ q: BOARD_COLUMNS / 2, r: BOARD_ROWS / 2 }}
        initialCameraDistance={8}
        panMode={false}
        dragEnabled={false}
        cameraControlsEnabled={false}
        onTap={(_cell, hit) => {
          setLastHit(hit ? `${hit.kind}:${hit.id}` : 'empty');
          setSelectedId(hit?.id ?? null);
        }}
        onCameraPoseChange={setCameraPose}
        onCrewBadgeTextureLoaded={characterId => {
          setLoadedPortraitIds(current => current.includes(characterId)
            ? current
            : [...current, characterId]);
        }}
        onDrop={() => {}}
        onFallback={reason => {
          setLastHit(`fallback:${reason}`);
        }}
      />
    </View>
  );
}
