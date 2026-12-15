import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import BoardArtworkManagerModal from '@/components/tactical/BoardArtworkManagerModal';
import UPNG from 'upng-js';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';
import { createTacticalBoard, makeBoardToken, type BoardCell, type TacticalBoard } from '@/data/tacticalBoard';

const ART_SIZE = 96;
const WALL_CELL = { q: 6, r: 6 };
const VEHICLE_CASES = [
  { id: 'ring', cell: { q: 3, r: 4 }, color: [218, 48, 163], accent: [245, 239, 220] },
  { id: 'narrow', cell: { q: 6, r: 4 }, color: [45, 151, 218], accent: [244, 213, 46] },
  { id: 'disconnected', cell: { q: 9, r: 4 }, color: [55, 180, 104], accent: [190, 65, 221] },
] as const;

function createWallArtwork() {
  const pixels = new Uint8Array(ART_SIZE * ART_SIZE * 4);
  const rect = (left: number, top: number, right: number, bottom: number, color: readonly number[]) => {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      pixels.set([color[0], color[1], color[2], 255], (y * ART_SIZE + x) * 4);
    }
  };
  rect(12, 8, 84, 88, [226, 64, 48]);
  for (let y = 32; y < 64; y++) {
    for (let x = 32; x < 64; x++) pixels.fill(0, (y * ART_SIZE + x) * 4, (y * ART_SIZE + x) * 4 + 4);
  }
  rect(68, 14, 76, 30, [30, 225, 220]);
  const png = UPNG.encode([pixels.buffer], ART_SIZE, ART_SIZE, 0);
  let binary = '';
  for (const byte of new Uint8Array(png)) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}

function createFlatObstacleArtwork() {
  const pixels = new Uint8Array(ART_SIZE * ART_SIZE * 4);
  for (let y = 12; y < 84; y++) for (let x = 12; x < 84; x++) {
    if ((x - 48) ** 2 + (y - 48) ** 2 > 36 ** 2) continue;
    pixels.set([55, 205, 105, 255], (y * ART_SIZE + x) * 4);
  }
  const png = UPNG.encode([pixels.buffer], ART_SIZE, ART_SIZE, 0);
  let binary = '';
  for (const byte of new Uint8Array(png)) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}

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

async function encodeWebp(pngUri: string): Promise<string> {
  const image = new Image();
  image.src = pngUri;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Could not load the browser artwork fixture.'));
  });
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the browser artwork fixture canvas.');
  context.drawImage(image, 0, 0);
  const dataUri = canvas.toDataURL('image/webp', 1);
  if (!dataUri.startsWith('data:image/webp;base64,')) {
    throw new Error('This browser cannot encode the WebP artwork fixture.');
  }
  return dataUri;
}

function createBrokenWebpDataUri(): string {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  new DataView(bytes.buffer).setUint32(4, 22, true);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  bytes.set([0x56, 0x50, 0x38, 0x20], 12); // VP8
  new DataView(bytes.buffer).setUint32(16, 10, true);
  bytes.set([0, 0, 0, 0x9d, 0x01, 0x2a, 0x60, 0, 0x60, 0], 20);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:image/webp;base64,${btoa(binary)}`;
}

function createOpaqueArtwork(): string {
  const canvas = document.createElement('canvas');
  canvas.width = ART_SIZE;
  canvas.height = ART_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the opaque WebP fixture canvas.');
  context.fillStyle = '#d93625';
  context.fillRect(0, 0, ART_SIZE, ART_SIZE);
  const dataUri = canvas.toDataURL('image/webp', 1);
  if (!dataUri.startsWith('data:image/webp;base64,')) {
    throw new Error('This browser cannot encode the opaque WebP fixture.');
  }
  return dataUri;
}

const testCharacters = VEHICLE_CASES.map(({ id }) => {
  const vehicle = BUILT_IN_VEHICLES.find(profile => profile.id === 'corvega_highwayman');
  if (!vehicle) throw new Error('Vehicle wrap browser fixture requires the built-in Corvega profile.');
  return spawnVehicleCharacter(vehicle, `vehicle-wrap-${id}`);
});
const testBoard: TacticalBoard = {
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
  obstacles: [
    {
      id: 'browser-artwork-vertical-wall',
      name: 'Browser Artwork Wall',
      q: WALL_CELL.q,
      r: WALL_CELL.r,
      width: 1,
      length: 1,
      facing: 0,
      displayMode: 'vertical' as const,
      wallEdge: 0,
      thickness: 0.1,
      imageDataUri: createWallArtwork(),
    },
    {
      id: 'browser-artwork-flat-obstacle',
      name: 'Browser Flat Artwork',
      q: 10,
      r: 6,
      width: 1,
      length: 1,
      facing: 0,
      imageDataUri: createFlatObstacleArtwork(),
    },
  ],
};

export default function VehicleArtworkTestScreen() {
  const centerRef = useRef<BoardCell>({ q: 6, r: 4 });
  const [pose, setPose] = useState<unknown>(null);
  const [board, setBoard] = useState(testBoard);
  const [webpSkins, setWebpSkins] = useState<Record<string, string> | null>(null);
  const [editorCase, setEditorCase] = useState<'transparent' | 'opaque' | 'broken' | null>(null);
  const opaqueWebp = useMemo(() => Platform.OS === 'web' ? createOpaqueArtwork() : '', []);
  const brokenWebp = useMemo(() => createBrokenWebpDataUri(), []);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    void Promise.all(VEHICLE_CASES.map(({ id, color, accent }) =>
      encodeWebp(createWrapArtwork(id, color, accent))))
      .then(uris => {
        if (!active) return;
        const skins = Object.fromEntries(VEHICLE_CASES.map(({ id }, index) => [id, uris[index]]));
        setWebpSkins(skins);
        setBoard(current => ({
          ...current,
          tokens: current.tokens.map(token => ({
            ...token,
            imageDataUri: skins[token.characterId.replace('vehicle-wrap-', '')] ?? token.imageDataUri,
          })),
        }));
      });
    return () => { active = false; };
  }, []);
  const cases = VEHICLE_CASES.map(({ id, color, accent }) => ({
    id,
    sampledColor: color.map(value => value.toString(16).padStart(2, '0')).join(''),
    detailColor: accent.map(value => value.toString(16).padStart(2, '0')).join(''),
    format: webpSkins?.[id]?.startsWith('data:image/webp;base64,') ? 'webp' : 'pending',
  }));

  if (!__DEV__ || Platform.OS !== 'web') return null;
  const activeEditorUri = editorCase === 'transparent'
    ? webpSkins?.ring
    : editorCase === 'opaque'
      ? opaqueWebp
      : editorCase === 'broken'
        ? brokenWebp
        : undefined;
  const editorToken = activeEditorUri ? {
    ...testBoard.tokens[0],
    imageDataUri: activeEditorUri,
    mapIconDataUri: undefined,
  } : null;
  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      <Text testID="vehicle-artwork-cases" style={{ display: 'none' }}>{JSON.stringify(cases)}</Text>
      <Text testID="vehicle-artwork-camera-pose" style={{ display: 'none' }}>{JSON.stringify(pose)}</Text>
      <Text testID="vehicle-artwork-webp-ready" style={{ display: 'none' }}>{webpSkins ? 'ready' : ''}</Text>
      {(['transparent', 'opaque', 'broken'] as const).map(kind => (
        <Pressable
          key={kind}
          testID={`vehicle-artwork-open-${kind}`}
          onPress={() => setEditorCase(kind)}
          style={{ display: 'none' }}
        />
      ))}
      <Text testID="vehicle-artwork-wall-state" style={{ display: 'none' }}>
        {JSON.stringify({
          center: WALL_CELL,
          thickness: board.obstacles.find(obstacle => obstacle.id === 'browser-artwork-vertical-wall')?.thickness,
        })}
      </Text>
      <Pressable
        testID="vehicle-artwork-wall-thin"
        onPress={() => setBoard(current => ({
          ...current,
          obstacles: current.obstacles.map(obstacle => obstacle.id === 'browser-artwork-vertical-wall'
            ? { ...obstacle, thickness: 0.1 }
            : obstacle),
        }))}
        style={{ display: 'none' }}
      />
      <Pressable
        testID="vehicle-artwork-wall-thick"
        onPress={() => setBoard(current => ({
          ...current,
          obstacles: current.obstacles.map(obstacle => obstacle.id === 'browser-artwork-vertical-wall'
            ? { ...obstacle, thickness: 0.4 }
            : obstacle),
        }))}
        style={{ display: 'none' }}
      />
      <Board3DCanvas
        board={board}
        characters={testCharacters}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        selectedId={null}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        initialFocusCell={{ q: 6, r: 4 }}
        initialCameraDistance={13}
        panMode={false}
        cameraControlsEnabled
        dragEnabled={false}
        onCameraPoseChange={setPose}
        onTap={() => {}}
        onDrop={() => {}}
        onFallback={() => {}}
      />
      {editorCase && editorToken ? (
        <BoardArtworkManagerModal
          board={board}
          character={testCharacters[0]}
          token={editorToken}
          onClose={() => setEditorCase(null)}
          onSave={() => {}}
        />
      ) : null}
    </View>
  );
}
