import React, { useMemo, useRef } from 'react';
import { Platform, Text, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter, vehicleBoardFootprint } from '@/data/vehicles';
import { createTacticalBoard, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';

const COLUMNS = 32;
const ROWS = 24;
const VEHICLE_CASES = [
  { id: 'm60a2', cell: { q: 4, r: 5 } },
  { id: 'bus', cell: { q: 17, r: 5 } },
  { id: 'corvega_highwayman', cell: { q: 27, r: 5 } },
  { id: 'hot_air_balloon', cell: { q: 16, r: 17 } },
] as const;

const VEHICLES = VEHICLE_CASES.map(({ id }) => {
  const profile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === id);
  if (!profile) throw new Error(`Vehicle side browser fixture requires the built-in ${id} profile.`);
  return spawnVehicleCharacter(profile, `vehicle-sides-${id}`);
});

const BOARD = {
  ...createTacticalBoard(),
  columns: COLUMNS,
  rows: ROWS,
  grid: 'square' as const,
  tokens: VEHICLE_CASES.map(({ id, cell }) => {
    const vehicle = BUILT_IN_VEHICLES.find(profile => profile.id === id);
    if (!vehicle) throw new Error(`Vehicle side browser fixture requires the built-in ${id} profile.`);
    const footprint = vehicleBoardFootprint(vehicle);
    return makeBoardToken(`vehicle-sides-${id}`, cell, true, footprint);
  }),
};

export default function VehicleSidesTestScreen() {
  const centerRef = useRef<BoardCell>({ q: COLUMNS / 2, r: ROWS / 2 });
  const characters = useMemo(() => VEHICLES, []);

  if (!__DEV__ || Platform.OS !== 'web') return null;
  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <Text testID="vehicle-sides-test-state" style={{ display: 'none' }}>
        {JSON.stringify({ ids: VEHICLE_CASES.map(vehicle => vehicle.id), ready: true })}
      </Text>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          zIndex: 2,
          top: 12,
          left: 12,
          padding: 10,
          borderRadius: 6,
          backgroundColor: 'rgba(10, 18, 25, 0.84)',
        }}
      >
        <Text style={{ color: 'white', fontSize: 13, fontWeight: '700' }}>Built-in vehicle side-art check</Text>
        <Text style={{ color: '#d1d9df', fontSize: 12 }}>M60A2 tank · Bus · Corvega · Hot air balloon</Text>
      </View>
      <Board3DCanvas
        board={BOARD}
        characters={characters}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        selectedId={null}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        initialFocusCell={{ q: COLUMNS / 2, r: ROWS / 2 }}
        initialCameraDistance={34}
        panMode={false}
        dragEnabled={false}
        cameraControlsEnabled
        onTap={() => {}}
        onDrop={() => {}}
        onFallback={reason => {
          console.error(`Vehicle side browser fixture fallback: ${reason}`);
        }}
      />
    </View>
  );
}
