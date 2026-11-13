import React, { useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import type { BoardCanvasHandle } from '@/components/tactical/BoardCanvas';
import {
  createTacticalBoard, makeBoardToken, obstacleOccupiedCells,
  type BoardCell, type BoardObstacle,
} from '@/data/tacticalBoard';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';

const testVehicle = spawnVehicleCharacter(BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman')!, 'camera-test-vehicle');
const standeeCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(character => character.premadeId === 'harry')!, 'camera-test-standee'),
  currentHp: 16,
  currentAP: 7,
};
const tallModelCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick')!, 'camera-test-tall-model'),
  currentHp: 13,
  currentAP: 7,
};
const overlapRearCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(character => character.premadeId === 'harry')!, 'camera-test-overlap-rear'),
  maxHp: 20,
  currentHp: 15,
  currentAP: 7,
};
const overlapFrontCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick')!, 'camera-test-overlap-front'),
  maxHp: 20,
  currentHp: 0,
  currentAP: 0,
};
const overlapStandeeArtwork = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAACACAYAAAC7gW9qAAAAuklEQVR4nO3QwQkAIAwEwTRjZZZvEVqDkCOfWcg/N1Wh1j6381J/xgIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJje8x0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABgEeCW2dWlIjnVIAAAAAElFTkSuQmCC';
const tallStlModel = 'data:model/stl;base64,c29saWQgdGFsbApmYWNldCBub3JtYWwgMCAwIDEKb3V0ZXIgbG9vcAp2ZXJ0ZXggLTEgMCAtMQp2ZXJ0ZXggMSAwIC0xCnZlcnRleCAwIDggMAplbmRsb29wCmVuZGZhY2V0CmZhY2V0IG5vcm1hbCAwIDAgMQpvdXRlciBsb29wCnZlcnRleCAxIDAgLTEKdmVydGV4IDEgMCAxCnZlcnRleCAwIDggMAplbmRsb29wCmVuZGZhY2V0CmZhY2V0IG5vcm1hbCAwIDAgMQpvdXRlciBsb29wCnZlcnRleCAxIDAgMQp2ZXJ0ZXggLTEgMCAxCnZlcnRleCAwIDggMAplbmRsb29wCmVuZGZhY2V0CmZhY2V0IG5vcm1hbCAwIDAgMQpvdXRlciBsb29wCnZlcnRleCAtMSAwIDEKdmVydGV4IC0xIDAgLTEKdmVydGV4IDAgOCAwCmVuZGxvb3AKZW5kZmFjZXQKZW5kc29saWQgdGFsbA==';
const transparentGlbModel = 'data:model/gltf-binary;base64,Z2xURgIAAACwAgAATAIAAEpTT057ImFzc2V0Ijp7InZlcnNpb24iOiIyLjAiLCJnZW5lcmF0b3IiOiJjYW1lcmEgdHJhbnNwYXJlbmN5IGZpeHR1cmUifSwic2NlbmUiOjAsInNjZW5lcyI6W3sibm9kZXMiOlswXX1dLCJub2RlcyI6W3sibWVzaCI6MH1dLCJtZXNoZXMiOlt7InByaW1pdGl2ZXMiOlt7ImF0dHJpYnV0ZXMiOnsiUE9TSVRJT04iOjB9LCJtYXRlcmlhbCI6MCwibW9kZSI6NH1dfV0sIm1hdGVyaWFscyI6W3sicGJyTWV0YWxsaWNSb3VnaG5lc3MiOnsiYmFzZUNvbG9yRmFjdG9yIjpbMC43NSwwLjIsMC4yNSwwLjNdLCJtZXRhbGxpY0ZhY3RvciI6MCwicm91Z2huZXNzRmFjdG9yIjoxfSwiYWxwaGFNb2RlIjoiQkxFTkQiLCJkb3VibGVTaWRlZCI6dHJ1ZX1dLCJidWZmZXJzIjpbeyJieXRlTGVuZ3RoIjo3Mn1dLCJidWZmZXJWaWV3cyI6W3siYnVmZmVyIjowLCJieXRlT2Zmc2V0IjowLCJieXRlTGVuZ3RoIjo3MiwidGFyZ2V0IjozNDk2Mn1dLCJhY2Nlc3NvcnMiOlt7ImJ1ZmZlclZpZXciOjAsImJ5dGVPZmZzZXQiOjAsImNvbXBvbmVudFR5cGUiOjUxMjYsImNvdW50Ijo2LCJ0eXBlIjoiVkVDMyIsIm1pbiI6Wy0xLDAsMF0sIm1heCI6WzEsOCwwXX1dfSBIAAAAQklOAAAAgL8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgD8AAABBAAAAAAAAgL8AAAAAAAAAAAAAgD8AAABBAAAAAAAAgL8AAABBAAAAAA==';
const testObstacle: BoardObstacle = {
  id: 'camera-test-grid-obstacle',
  name: 'Camera Test Grid Obstacle',
  imageDataUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAQMAAACTPww9AAAAAXNSR0IB2cksfwAAAAZQTFRFAAAAkGo+BgefuQAAAAJ0Uk5TAP9bkSK1AAAADklEQVR4nGNgYEgAQgYAAwgAwZZ0khYAAAAASUVORK5CYII=',
  q: 7,
  r: 10,
  width: 1.8,
  length: 1.1,
  facing: 0,
  occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }],
  blocksMovement: true,
};
const board = {
  ...createTacticalBoard(),
  columns: 20,
  rows: 16,
  obstacles: [testObstacle],
  tokens: [
    makeBoardToken(testVehicle.id, { q: 10, r: 8 }, true),
    makeBoardToken(standeeCharacter.id, { q: 8, r: 8 }),
    { ...makeBoardToken(tallModelCharacter.id, { q: 12, r: 8 }), modelDataUri: tallStlModel, modelFormat: 'stl' as const, modelScale: 3 },
  ],
};
const testCharacters = [testVehicle, standeeCharacter, tallModelCharacter];
const overlapTestCharacters = [overlapRearCharacter, overlapFrontCharacter];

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
  const [transparentGlbLoaded, setTransparentGlbLoaded] = useState(false);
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
        <Text testID="camera-test-grid" style={{ color: 'white', alignSelf: 'center' }}>
          {testBoard.grid}
        </Text>
        <Text testID="camera-test-glb-loaded" style={{ position: 'absolute', left: -1000, top: -1000 }}>
          {transparentGlbLoaded ? 'glb' : 'loading'}
        </Text>
        <Text testID="camera-test-overlap-loaded" style={{ position: 'absolute', left: -1000, top: -1000 }}>
          {testBoard.tokens.some(item => item.characterId === overlapFrontCharacter.id) ? 'ready' : 'idle'}
        </Text>
        <Text testID="camera-test-obstacle-cells" style={{ color: 'white', alignSelf: 'center' }}>
          {JSON.stringify(obstacleOccupiedCells(testBoard.obstacles[0], testBoard.grid))}
        </Text>
        <Text testID="camera-test-pose" style={{ color: 'white', alignSelf: 'center' }}>
          {pose ? JSON.stringify(pose) : 'No camera gesture recorded'}
        </Text>
        <TouchableOpacity
          testID="camera-test-use-transparent-glb"
          accessibilityRole="button"
          onPress={() => setTestBoard(current => ({
            ...current,
            tokens: current.tokens.map(item => item.characterId === tallModelCharacter.id
              ? { ...item, modelDataUri: transparentGlbModel, modelFormat: 'glb' as const }
              : item),
          }))}
          style={{ position: 'absolute', left: -1000, top: -1000 }}
        >
          <Text>Use transparent GLB fixture</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="camera-test-use-overlap-fixture"
          accessibilityRole="button"
          onPress={() => setTestBoard(current => ({
            ...current,
            tokens: [
              {
                ...makeBoardToken(overlapFrontCharacter.id, { q: 9, r: 8 }),
                imageDataUri: overlapStandeeArtwork,
                imageScale: 1,
                standeeScaleX: 1.3,
                standeeScaleY: 4,
              },
              makeBoardToken(overlapRearCharacter.id, { q: 9, r: 7 }),
            ],
          }))}
          style={{ position: 'absolute', zIndex: 3, top: 48, left: 8, backgroundColor: '#263b4d', padding: 10, borderRadius: 6 }}
        >
          <Text style={{ color: 'white', fontSize: 13 }}>Overlap fixture</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="camera-test-use-square-grid"
          accessibilityRole="button"
          onPress={() => setTestBoard(current => ({
            ...current,
            grid: current.grid === 'square' ? 'hex' : 'square',
          }))}
          style={{ position: 'absolute', left: -1000, top: -1000 }}
        >
          <Text>Toggle square-grid fixture</Text>
        </TouchableOpacity>
      </View>
      <Board3DCanvas
        ref={cameraRef}
        board={testBoard}
        characters={testBoard.tokens.some(item => item.characterId === overlapFrontCharacter.id)
          ? overlapTestCharacters
          : testCharacters}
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
        onVisualBaseContact={contact => {
          if (contact.characterId === tallModelCharacter.id && contact.kind === 'glb') {
            setTransparentGlbLoaded(true);
          }
        }}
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
