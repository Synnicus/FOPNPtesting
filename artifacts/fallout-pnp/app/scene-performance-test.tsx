import React, { useMemo, useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import {
  createTacticalBoard,
  makeBoardToken,
  type BoardCell,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';

const MODEL_COUNT = 6;
const TRIANGLES_PER_MODEL = 5000;

function makeLargeStlModel(seed: number) {
  const bytes = new Uint8Array(84 + TRIANGLES_PER_MODEL * 50);
  const header = new TextEncoder().encode(`Tactical map performance fixture ${seed}`);
  bytes.set(header.subarray(0, 80));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, TRIANGLES_PER_MODEL, true);
  let offset = 84;
  const writeVertex = (x: number, y: number, z: number) => {
    view.setFloat32(offset, x, true);
    view.setFloat32(offset + 4, y, true);
    view.setFloat32(offset + 8, z, true);
    offset += 12;
  };
  const segments = 50;
  const vertexAt = (latitude: number, longitude: number) => {
    const theta = Math.PI * latitude / segments;
    const phi = Math.PI * 2 * longitude / segments;
    const ripple = 1 + 0.035 * Math.sin((latitude + seed) * (longitude + 1) * 0.07);
    const radius = (0.9 + seed * 0.025) * ripple;
    return [
      radius * Math.sin(theta) * Math.cos(phi),
      radius * Math.cos(theta),
      radius * Math.sin(theta) * Math.sin(phi),
    ] as const;
  };
  const writeTriangle = (
    first: readonly [number, number, number],
    second: readonly [number, number, number],
    third: readonly [number, number, number],
  ) => {
    const ab = [second[0] - first[0], second[1] - first[1], second[2] - first[2]];
    const ac = [third[0] - first[0], third[1] - first[1], third[2] - first[2]];
    let normal = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const center = [
      (first[0] + second[0] + third[0]) / 3,
      (first[1] + second[1] + third[1]) / 3,
      (first[2] + second[2] + third[2]) / 3,
    ];
    if (normal[0] * center[0] + normal[1] * center[1] + normal[2] * center[2] < 0) {
      [second, third] = [third, second];
      normal = normal.map(value => -value);
    }
    const normalLength = Math.hypot(...normal) || 1;
    for (const value of normal) {
      view.setFloat32(offset, value / normalLength, true);
      offset += 4;
    }
    writeVertex(...first);
    writeVertex(...second);
    writeVertex(...third);
    view.setUint16(offset, 0, true);
    offset += 2;
  };
  for (let latitude = 0; latitude < segments; latitude += 1) {
    for (let longitude = 0; longitude < segments; longitude += 1) {
      const upperLeft = vertexAt(latitude, longitude);
      const upperRight = vertexAt(latitude, longitude + 1);
      const lowerLeft = vertexAt(latitude + 1, longitude);
      const lowerRight = vertexAt(latitude + 1, longitude + 1);
      writeTriangle(upperLeft, lowerLeft, lowerRight);
      writeTriangle(upperLeft, lowerRight, upperRight);
    }
  }
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return `data:model/stl;base64,${btoa(binary)}`;
}

const characters = PREMADE_CHARACTERS.slice(0, MODEL_COUNT).map((premade, index) => ({
  ...createCharacterFromPremade(premade, `scene-performance-${index}`),
  currentHp: 18,
  currentAP: 6,
}));

const initialBoard: TacticalBoard = {
  ...createTacticalBoard(),
  columns: 24,
  rows: 18,
  tokens: characters.map((character, index) => ({
    ...makeBoardToken(character.id, { q: 5 + (index % 3) * 4, r: 5 + Math.floor(index / 3) * 5 }),
    modelDataUri: makeLargeStlModel(index + 1),
    modelFormat: 'stl',
  })),
};

function TestButton({
  testID,
  label,
  onPress,
}: {
  testID: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{ backgroundColor: '#263b4d', padding: 9, borderRadius: 6 }}
    >
      <Text style={{ color: 'white', fontSize: 12 }}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function ScenePerformanceTestScreen() {
  const centerRef = useRef<BoardCell>({ q: 0, r: 0 });
  const [board, setBoard] = useState(initialBoard);
  const [actors, setActors] = useState(characters);
  const [selectedId, setSelectedId] = useState<string | null>(characters[0]?.id ?? null);
  const [loadedIds, setLoadedIds] = useState<Set<string>>(() => new Set());
  const selectedToken = board.tokens.find(token => token.characterId === characters[0]?.id);
  const loadedCount = loadedIds.size;
  const library = useMemo(() => ({ items: [], removedPresetIds: [] }), []);

  if (!__DEV__) return null;

  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <View style={{
        position: 'absolute',
        zIndex: 2,
        top: 8,
        left: 8,
        right: 8,
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
      }}>
        <TestButton
          testID="scene-performance-select"
          label="Select another miniature"
          onPress={() => setSelectedId(characters[1]?.id ?? null)}
        />
        <TestButton
          testID="scene-performance-move"
          label="Move first miniature"
          onPress={() => setBoard(current => ({
            ...current,
            tokens: current.tokens.map(token => token.characterId === characters[0]?.id
              ? { ...token, q: token.q + 1 }
              : token),
          }))}
        />
        <TestButton
          testID="scene-performance-damage"
          label="Change first miniature HP/AP"
          onPress={() => setActors(current => current.map((character, index) => index === 0
            ? { ...character, currentHp: Math.max(1, character.currentHp - 1), currentAP: Math.max(0, character.currentAP - 1) }
            : character))}
        />
        <Text testID="scene-performance-loaded" style={{ color: 'white', alignSelf: 'center' }}>
          {loadedCount}
        </Text>
        <Text testID="scene-performance-selected" style={{ color: 'white', alignSelf: 'center' }}>
          {selectedId ?? 'none'}
        </Text>
        <Text testID="scene-performance-first-cell" style={{ color: 'white', alignSelf: 'center' }}>
          {selectedToken ? `${selectedToken.q},${selectedToken.r}` : 'missing'}
        </Text>
      </View>
      <Board3DCanvas
        board={board}
        characters={actors}
        obstacleLibrary={library}
        selectedId={selectedId}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        panMode={false}
        cameraControlsEnabled
        dragEnabled={false}
        onVisualBaseContact={contact => {
          if (contact.kind !== 'stl') return;
          setLoadedIds(current => {
            if (current.has(contact.characterId)) return current;
            const next = new Set(current);
            next.add(contact.characterId);
            return next;
          });
        }}
        onTap={() => undefined}
        onDrop={() => undefined}
        onFallback={() => undefined}
      />
    </View>
  );
}
