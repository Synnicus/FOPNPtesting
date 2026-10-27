import React, { useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import type { BoardCanvasHandle } from '@/components/tactical/BoardCanvas';
import { createTacticalBoard, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';

const testVehicle = spawnVehicleCharacter(BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman')!, 'camera-test-vehicle');
const board = {
  ...createTacticalBoard(),
  columns: 20,
  rows: 16,
  tokens: [makeBoardToken(testVehicle.id, { q: 10, r: 8 }, true)],
};

function TestButton({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{ backgroundColor: '#263b4d', padding: 10, borderRadius: 6 }}
    >
      <Text style={{ color: 'white', fontSize: 13 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function CameraTestScreen() {
  const centerRef = useRef<BoardCell>({ q: 0, r: 0 });
  const cameraRef = useRef<BoardCanvasHandle | null>(null);
  const [testBoard, setTestBoard] = useState(board);
  const [panMode, setPanMode] = useState(false);
  const [locked, setLocked] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [dropCount, setDropCount] = useState(0);
  const [pose, setPose] = useState<{ theta: number; phi: number; distance: number; x: number; z: number } | null>(null);
  const token = testBoard.tokens[0];

  if (!__DEV__) return null;

  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <View style={{ position: 'absolute', zIndex: 2, top: 8, left: 8, right: 8, flexDirection: 'row', gap: 8 }}>
        <TestButton testID="camera-test-pan" label="Pan" onPress={() => setPanMode(true)} />
        <TestButton testID="camera-test-orbit" label="Orbit" onPress={() => setPanMode(false)} />
        <TestButton testID="camera-test-reset" label="Reset" onPress={() => cameraRef.current?.fit()} />
        <TestButton testID="camera-test-lock" label={locked ? 'Unlock' : 'Placement lock'} onPress={() => setLocked(value => !value)} />
        <TestButton testID="camera-test-placement" label={placing ? 'Stop placement' : 'Placement preview'} onPress={() => setPlacing(value => !value)} />
        <Text testID="camera-test-mode" style={{ color: 'white', alignSelf: 'center' }}>
          {panMode ? 'pan' : 'orbit'}
        </Text>
        <Text testID="camera-test-token-cell" style={{ color: 'white', alignSelf: 'center' }}>
          {`${token.q},${token.r}`}
        </Text>
        <Text testID="camera-test-drop-count" style={{ color: 'white', alignSelf: 'center' }}>
          {dropCount}
        </Text>
        <Text testID="camera-test-pose" style={{ color: 'white', alignSelf: 'center' }}>
          {pose ? JSON.stringify(pose) : 'No camera gesture recorded'}
        </Text>
      </View>
      <Board3DCanvas
        ref={cameraRef}
        board={testBoard}
        characters={[testVehicle]}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        selectedId={null}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        panMode={panMode}
        cameraControlsEnabled={!locked}
        dragEnabled
        dragTokenId={placing ? token.characterId : null}
        onCameraPoseChange={setPose}
        onTap={() => {}}
        onDrop={(characterId, cell) => {
          setDropCount(count => count + 1);
          setTestBoard(current => ({
            ...current,
            tokens: current.tokens.map(item => item.characterId === characterId ? { ...item, ...cell } : item),
          }));
        }}
        onFallback={() => {}}
      />
    </View>
  );
}
