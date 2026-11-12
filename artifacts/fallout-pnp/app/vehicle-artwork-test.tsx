import React, { useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import UPNG from 'upng-js';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';
import { createTacticalBoard, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';

const ART_SIZE = 96;
const VEHICLE_CASES = [
  { id: 'ring', cell: { q: 3, r: 4 }, color: [218, 48, 163], accent: [245, 239, 220] },
  { id: 'narrow', cell: { q: 6, r: 4 }, color: [45, 151, 218], accent: [244, 213, 46] },
  { id: 'disconnected', cell: { q: 9, r: 4 }, color: [55, 180, 104], accent: [190, 65, 221] },
] as const;

function createWrapArtwork(caseId: typeof VEHICLE_CASES[number]['id'], color: readonly number[], accent: readonly number[]) {
  const pixels = new Uint8Array(ART_SIZE * ART_SIZE * 4);
  const put = (x: number, y: number, rgb: readonly number[]) => {
    if (x < 0 || x >= ART_SIZE || y < 0 || y >= ART_SIZE) return;
    const offset = (y * ART_SIZE + x) * 4;
    pixels.set([rgb[0], rgb[1], rgb[2], 255], offset);
  };
  const rect = (left: number, top: number, right: number, bottom: number, rgb: readonly number[]) => {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) put(x, y, rgb);
  };
  const clearRect = (left: number, top: number, right: number, bottom: number) => {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) pixels.fill(0, (y * ART_SIZE + x) * 4, (y * ART_SIZE + x) * 4 + 4);
    }
  };

  if (caseId === 'ring') {
    rect(12, 12, 84, 84, color);
    clearRect(31, 31, 65, 65);
    rect(44, 16, 52, 28, accent);
    rect(17, 44, 22, 52, [56, 232, 222]);
  } else if (caseId === 'narrow') {
    rect(20, 15, 76, 81, color);
    rect(46, 20, 50, 76, accent); // Four-pixel pinstripe.
    rect(7, 43, 13, 53, [244, 100, 42]); // Detached front detail.
    rect(83, 43, 89, 53, [244, 100, 42]); // Detached rear detail.
    rect(34, 16, 38, 24, [245, 239, 220]);
    rect(58, 72, 62, 80, [245, 239, 220]);
  } else {
    rect(16, 18, 80, 78, color);
    clearRect(33, 33, 63, 63);
    rect(23, 13, 73, 17, accent); // Narrow roof rail.
    rect(8, 44, 13, 51, accent); // Disconnected mirror.
    rect(83, 44, 88, 51, accent); // Disconnected mirror.
    rect(18, 82, 26, 86, [237, 210, 55]);
    rect(70, 82, 78, 86, [237, 210, 55]);
  }

  const png = UPNG.encode([pixels.buffer], ART_SIZE, ART_SIZE, 0);
  let binary = '';
  for (const byte of new Uint8Array(png)) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}

const testCharacters = VEHICLE_CASES.map(({ id }) => {
  const vehicle = BUILT_IN_VEHICLES.find(profile => profile.id === 'corvega_highwayman');
  if (!vehicle) throw new Error('Vehicle wrap browser fixture requires the built-in Corvega profile.');
  return spawnVehicleCharacter(vehicle, `vehicle-wrap-${id}`);
});
const testBoard = {
  ...createTacticalBoard(),
  columns: 13,
  rows: 9,
  grid: 'square' as const,
  tokens: VEHICLE_CASES.map(({ id, cell, color, accent }) => ({
    ...makeBoardToken(`vehicle-wrap-${id}`, cell, true, { width: 2, length: 2 }),
    width: 2,
    length: 2,
    extrusionHeight: 0.8,
    imageDataUri: createWrapArtwork(id, color, accent),
  })),
};

export default function VehicleArtworkTestScreen() {
  const centerRef = useRef<BoardCell>({ q: 6, r: 4 });
  const [pose, setPose] = useState<unknown>(null);
  const cases = VEHICLE_CASES.map(({ id, color, accent }) => ({
    id,
    sampledColor: color.map(value => value.toString(16).padStart(2, '0')).join(''),
    detailColor: accent.map(value => value.toString(16).padStart(2, '0')).join(''),
  }));

  if (!__DEV__ || Platform.OS !== 'web') return null;
  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <Text testID="vehicle-artwork-cases" style={{ display: 'none' }}>{JSON.stringify(cases)}</Text>
      <Text testID="vehicle-artwork-camera-pose" style={{ display: 'none' }}>{JSON.stringify(pose)}</Text>
      <Board3DCanvas
        board={testBoard}
        characters={testCharacters}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        selectedId={null}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        initialFocusCell={{ q: 6, r: 4 }}
        initialCameraDistance={11}
        panMode={false}
        cameraControlsEnabled={false}
        dragEnabled={false}
        onCameraPoseChange={setPose}
        onTap={() => {}}
        onDrop={() => {}}
        onFallback={() => {}}
      />
    </View>
  );
}
