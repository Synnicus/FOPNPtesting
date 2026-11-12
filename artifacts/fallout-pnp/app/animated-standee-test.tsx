import React, { useRef, useState } from 'react';
import { Platform, Text, TouchableOpacity, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { createTacticalBoard, makeBoardToken, type BoardCell, type TacticalBoard } from '@/data/tacticalBoard';

function gifDataUri(colors: readonly [readonly [number, number, number], readonly [number, number, number]]) {
  const bytes = [
    71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 0x80, 0, 0,
    ...colors[0], ...colors[1],
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0,
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x4c, 0x01, 0,
    0x3b,
  ];
  return `data:image/gif;base64,${btoa(String.fromCharCode(...bytes))}`;
}

const GIF_ARTWORKS = [
  gifDataUri([[255, 0, 0], [0, 255, 0]]),
  gifDataUri([[0, 0, 255], [0, 255, 0]]),
  gifDataUri([[255, 0, 255], [0, 255, 255]]),
] as const;
const CHARACTER_IDS = Array.from({ length: 6 }, (_, index) => `animated-standee-browser-fixture-${index}`);
const characters = CHARACTER_IDS.map((id, index) => {
  const premade = PREMADE_CHARACTERS[index % PREMADE_CHARACTERS.length];
  if (!premade) throw new Error('Animated standee browser fixture requires a premade character.');
  return createCharacterFromPremade(premade, id);
});
const POSITIONS: BoardCell[] = [
  { q: 3, r: 3 }, { q: 4, r: 3 }, { q: 5, r: 3 },
  { q: 3, r: 4 }, { q: 4, r: 4 }, { q: 5, r: 4 },
];
const initialBoard: TacticalBoard = {
  ...createTacticalBoard(),
  columns: 9,
  rows: 9,
  grid: 'square',
  animateStandeeGifs: true,
  tokens: CHARACTER_IDS.map((characterId, index) => ({
    ...makeBoardToken(characterId, POSITIONS[index]!),
    imageDataUri: GIF_ARTWORKS[index % GIF_ARTWORKS.length],
  })),
};

function TestButton({ testID, label, onPress }: {
  testID: string;
  label: string;
  onPress: () => void;
}) {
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

export default function AnimatedStandeeTestScreen() {
  const centerRef = useRef<BoardCell>({ q: 4, r: 4 });
  const [board, setBoard] = useState(initialBoard);
  const [artworkIndex, setArtworkIndex] = useState(0);
  const [cameraPose, setCameraPose] = useState<{
    theta: number; phi: number; distance: number; x: number; z: number;
  } | null>(null);

  if (!__DEV__ || Platform.OS !== 'web') return null;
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
          testID="animated-standee-toggle"
          label="Toggle GIF animation"
          onPress={() => setBoard(current => ({
            ...current,
            animateStandeeGifs: !current.animateStandeeGifs,
          }))}
        />
        <TestButton
          testID="animated-standee-change-map"
          label="Change map"
          onPress={() => setBoard(current => ({ ...current, columns: current.columns + 1 }))}
        />
        <TestButton
          testID="animated-standee-replace-artwork"
          label="Replace artwork"
          onPress={() => {
            const nextIndex = artworkIndex === 0 ? 1 : 0;
            setArtworkIndex(nextIndex);
            setBoard(current => ({
              ...current,
            tokens: current.tokens.map((token, index) => ({
              ...token,
              imageDataUri: GIF_ARTWORKS[(index + nextIndex) % GIF_ARTWORKS.length],
            })),
            }));
          }}
        />
        <Text testID="animated-standee-state" style={{ display: 'none' }}>
          {JSON.stringify({
            enabled: board.animateStandeeGifs,
            columns: board.columns,
            artworkIndex,
            standees: board.tokens.length,
          })}
        </Text>
        <Text testID="animated-standee-camera-pose" style={{ display: 'none' }}>
          {JSON.stringify(cameraPose)}
        </Text>
      </View>
      <Board3DCanvas
        board={board}
        characters={characters}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        selectedId={null}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        panMode={false}
        cameraControlsEnabled
        dragEnabled={false}
        onCameraPoseChange={setCameraPose}
        onTap={() => undefined}
        onDrop={() => undefined}
        onFallback={reason => { throw new Error(`Animated standee WebGL fixture failed: ${reason}`); }}
      />
    </View>
  );
}
