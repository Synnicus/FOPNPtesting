import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import BoardCanvas from '@/components/tactical/BoardCanvas';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import { loadBuiltInVehicleArt } from '@/components/tactical/builtInVehicleArt';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter, vehicleBoardFootprint } from '@/data/vehicles';
import { createTacticalBoard, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';

const VEHICLE_ID = 'browser-built-in-corvega';
const VEHICLE_PROFILE = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!VEHICLE_PROFILE) throw new Error('Built-in vehicle art browser check requires the Corvega profile.');

const VEHICLE = spawnVehicleCharacter(VEHICLE_PROFILE, VEHICLE_ID);
const FOOTPRINT = vehicleBoardFootprint(VEHICLE_PROFILE);
const VEHICLE_CELL = { q: 4, r: 4 };
const BOARD = {
  ...createTacticalBoard(),
  columns: 9,
  rows: 9,
  grid: 'square' as const,
  tokens: [makeBoardToken(VEHICLE_ID, VEHICLE_CELL, true, FOOTPRINT)],
};

function topArtworkColors(art: NonNullable<Awaited<ReturnType<typeof loadBuiltInVehicleArt>>>) {
  const frequencies = new Map<number, number>();
  const pixels = art.views.top.pixels;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] < 240) continue;
    const color = (pixels[index] << 16) | (pixels[index + 1] << 8) | pixels[index + 2];
    frequencies.set(color, (frequencies.get(color) ?? 0) + 1);
  }
  return [...frequencies.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 16)
    .map(([color]) => [(color >> 16) & 255, (color >> 8) & 255, color & 255]);
}

type CameraPose = { theta: number; phi: number; distance: number; x: number; z: number };

export default function VehicleBuiltInArtTestScreen() {
  const centerRef = useRef<BoardCell>(VEHICLE_CELL);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [art, setArt] = useState<Awaited<ReturnType<typeof loadBuiltInVehicleArt>>>(null);
  const [cameraPose, setCameraPose] = useState<CameraPose | null>(null);
  const characters = useMemo(() => [VEHICLE], []);

  useEffect(() => {
    let active = true;
    void loadBuiltInVehicleArt(VEHICLE.vehicle?.builtInCatalogId).then(result => {
      if (active) setArt(result);
    });
    return () => { active = false; };
  }, []);

  if (!__DEV__ || Platform.OS !== 'web') return null;
  const state = {
    mode,
    vehicleId: VEHICLE.id,
    builtInCatalogId: VEHICLE.vehicle?.builtInCatalogId,
    artReady: !!art,
    topDataUri: art?.topDataUri ?? null,
    topColors: art ? topArtworkColors(art) : [],
    cameraPose,
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <Text testID="vehicle-built-in-art-state" style={{ display: 'none' }}>{JSON.stringify(state)}</Text>
      <Pressable testID="vehicle-built-in-art-show-2d" onPress={() => setMode('2d')} style={{ display: 'none' }} />
      <Pressable testID="vehicle-built-in-art-show-3d" onPress={() => setMode('3d')} style={{ display: 'none' }} />
      {mode === '2d' ? (
        <BoardCanvas
          board={BOARD}
          obstacleLibrary={{ items: [], removedPresetIds: [] }}
          characters={characters}
          selectedId={null}
          attackerId={null}
          defenderId={null}
          activeId={null}
          dragEnabled={false}
          cameraControlsEnabled={false}
          centerRef={centerRef}
          onTap={() => {}}
          onDrop={() => {}}
        />
      ) : (
        <Board3DCanvas
          board={BOARD}
          characters={characters}
          obstacleLibrary={{ items: [], removedPresetIds: [] }}
          selectedId={null}
          attackerId={null}
          defenderId={null}
          activeId={null}
          centerRef={centerRef}
          initialFocusCell={VEHICLE_CELL}
          initialCameraDistance={8}
          panMode={false}
          cameraControlsEnabled={false}
          dragEnabled={false}
          onCameraPoseChange={setCameraPose}
          onTap={() => {}}
          onDrop={() => {}}
          onFallback={() => {}}
        />
      )}
      <Text testID={`vehicle-built-in-art-renderer-${mode}`} style={{ display: 'none' }}>{mode}</Text>
    </View>
  );
}
