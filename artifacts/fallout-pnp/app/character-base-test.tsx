import React, { useMemo, useState } from 'react';
import { Platform, Text, TouchableOpacity, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import { createTacticalBoard, makeBoardToken, type BoardToken } from '@/data/tacticalBoard';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { createCampaignBundle, parseCampaignFile } from '@/data/portableExports';
import ModelManagerModal from '@/components/tactical/ModelManagerModal';

const smallPortrait = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAICAYAAADeM14FAAAAGUlEQVR4nGP4H6DBgIwZsAn8R8ZkCuC3BQDLID7R9s0wxAAAAABJRU5ErkJggg==';
const largePortrait = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="4096" viewBox="0 0 2048 4096"><rect x="256" y="512" width="1536" height="3072" fill="#d2aa82"/></svg>',
)}`;
const portrait = Platform.OS === 'web' ? largePortrait : smallPortrait;
const portraitAdjustments = [
  { id: 'negative-small', imageScale: 0.75, imageOffsetY: -0.4 },
  { id: 'positive-small', imageScale: 0.75, imageOffsetY: 0.4 },
  { id: 'negative-large', imageScale: 1.5, imageOffsetY: -0.4 },
  { id: 'positive-large', imageScale: 1.5, imageOffsetY: 0.4 },
] as const;
const stl = `data:model/stl;base64,${btoa(`solid base-test
facet normal 0 0 1
outer loop
vertex -1 0 -1
vertex 1 0 -1
vertex 0 2 1
endloop
endfacet
endsolid base-test`)}`;

function glbDataUri(variant: 'nested-offset' | 'rotated-offset') {
  const positions = variant === 'nested-offset'
    ? [2, 3, 4, 4, 3, 4, 3, 6, 4]
    : [-3, 2, 1, -1, 2, 1, -2, 5, 1];
  const binary = new Uint8Array(new Float32Array(positions).buffer);
  const nodes = variant === 'nested-offset'
    ? [
      { translation: [1.5, -2.25, 0.75], rotation: [0, 0, 0.258819, 0.965926], children: [1] },
      { translation: [-0.4, 1.2, 2.1], rotation: [-0.21644, 0, 0, 0.976296], children: [2] },
      { translation: [2.2, -0.8, -1.1], rotation: [0, 0.389418, 0, 0.921061], mesh: 0 },
    ]
    : [
      { translation: [-2.75, 1.5, 3.25], rotation: [0.342898, 0.217763, -0.091644, 0.909247], children: [1] },
      { translation: [1.1, -3.2, 0.6], rotation: [0, 0, 0.382683, 0.92388], children: [2] },
      { translation: [-1.8, 2.4, 1.3], rotation: [0, -0.258819, 0, 0.965926], mesh: 0 },
    ];
  const document = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: binary.byteLength }],
    accessors: [{
      bufferView: 0,
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      min: [Math.min(...positions.filter((_, index) => index % 3 === 0)), Math.min(...positions.filter((_, index) => index % 3 === 1)), Math.min(...positions.filter((_, index) => index % 3 === 2))],
      max: [Math.max(...positions.filter((_, index) => index % 3 === 0)), Math.max(...positions.filter((_, index) => index % 3 === 1)), Math.max(...positions.filter((_, index) => index % 3 === 2))],
    }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes,
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const encodedJson = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(encodedJson.length / 4) * 4;
  const binaryLength = Math.ceil(binary.length / 4) * 4;
  const bytes = new Uint8Array(12 + 8 + jsonLength + 8 + binaryLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(encodedJson, 20);
  const binaryOffset = 20 + jsonLength;
  view.setUint32(binaryOffset, binaryLength, true);
  view.setUint32(binaryOffset + 4, 0x004e4942, true);
  bytes.set(binary, binaryOffset + 8);
  return `data:model/gltf-binary;base64,${btoa(String.fromCharCode(...bytes))}`;
}

const embeddedTextureWebp = 'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAIAASA0J7ACdLoB+AADsAD+72SX/lnz+Gzqc//I4/kcfyOP/lAgAAA=';

function texturedGlbDataUri(generator = 'character-base texture fixture') {
  const faceCorners = [
    { normal: [0, 0, 1], corners: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { normal: [0, 0, -1], corners: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
    { normal: [1, 0, 0], corners: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { normal: [-1, 0, 0], corners: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    { normal: [0, 1, 0], corners: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { normal: [0, -1, 0], corners: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const faceUvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const triangleCorners = [0, 1, 2, 0, 2, 3];
  for (const face of faceCorners) {
    for (const cornerIndex of triangleCorners) {
      positions.push(...face.corners[cornerIndex]);
      normals.push(...face.normal);
      uvs.push(...faceUvs[cornerIndex]);
    }
  }
  const positionBytes = new Uint8Array(new Float32Array(positions).buffer);
  const normalBytes = new Uint8Array(new Float32Array(normals).buffer);
  const uvBytes = new Uint8Array(new Float32Array(uvs).buffer);
  const webpBytes = Uint8Array.from(
    atob(embeddedTextureWebp),
    character => character.charCodeAt(0),
  );
  const textureOffset = positionBytes.length + normalBytes.length + uvBytes.length;
  const binary = new Uint8Array(textureOffset + webpBytes.length);
  binary.set(positionBytes);
  binary.set(normalBytes, positionBytes.length);
  binary.set(uvBytes, positionBytes.length + normalBytes.length);
  binary.set(webpBytes, textureOffset);
  const document = {
    asset: { version: '2.0', generator },
    buffers: [{ byteLength: binary.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length, byteLength: normalBytes.length, target: 34962 },
      { buffer: 0, byteOffset: positionBytes.length + normalBytes.length, byteLength: uvBytes.length, target: 34962 },
      { buffer: 0, byteOffset: textureOffset, byteLength: webpBytes.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: 36, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 36, type: 'VEC2' },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: {
      baseColorFactor: [1, 1, 1, 1],
      baseColorTexture: { index: 0 },
      metallicFactor: 0,
      roughnessFactor: 1,
    } }],
    textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }],
    images: [{ bufferView: 3, mimeType: 'image/webp' }],
    extensionsUsed: ['EXT_texture_webp'],
    extensionsRequired: ['EXT_texture_webp'],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const encodedJson = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(encodedJson.length / 4) * 4;
  const binaryLength = Math.ceil(binary.length / 4) * 4;
  const bytes = new Uint8Array(12 + 8 + jsonLength + 8 + binaryLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(encodedJson, 20);
  const binaryOffset = 20 + jsonLength;
  view.setUint32(binaryOffset, binaryLength, true);
  view.setUint32(binaryOffset + 4, 0x004e4942, true);
  bytes.set(binary, binaryOffset + 8);
  return `data:model/gltf-binary;base64,${btoa(String.fromCharCode(...bytes))}`;
}

const fallbackCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'harry')!, 'base-fallback'),
};
const portraitCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-portrait'),
  portrait,
};
const stlCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-stl'),
};
const glbCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-glb'),
};
const rotatedGlbCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-glb-rotated-offset'),
};
const texturedGlbCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'harry')!, 'base-textured-glb'),
  name: 'Textured GLB Fixture',
};
const sharedTexturedGlbCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-shared-textured-glb'),
  name: 'Shared Textured GLB Fixture',
};
const invalidModelCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-invalid-model'),
  name: 'Invalid Model Fallback Fixture',
  portrait: smallPortrait,
};
const invalidStlCharacter = {
  ...createCharacterFromPremade(PREMADE_CHARACTERS.find(item => item.premadeId === 'maverick')!, 'base-invalid-stl'),
  name: 'Invalid STL Fallback Fixture',
  portrait: smallPortrait,
};
const characters = [
  fallbackCharacter,
  portraitCharacter,
  stlCharacter,
  glbCharacter,
  rotatedGlbCharacter,
  texturedGlbCharacter,
  sharedTexturedGlbCharacter,
  ...(Platform.OS === 'web' ? [invalidModelCharacter] : []),
  ...(Platform.OS === 'web' ? [invalidStlCharacter] : []),
];
const makeToken = (characterId: string, q: number, extra: Partial<BoardToken> = {}) => ({
  ...makeBoardToken(characterId, { q, r: 8 }),
  ...extra,
});
const defaultBoard = {
  ...createTacticalBoard(),
  columns: 20,
  rows: 16,
  tokens: [
    makeToken(fallbackCharacter.id, 5),
    makeToken(portraitCharacter.id, 8),
    makeToken(stlCharacter.id, 11, { modelDataUri: stl, modelFormat: 'stl' }),
    makeToken(glbCharacter.id, 14, { modelDataUri: glbDataUri('nested-offset'), modelFormat: 'glb' }),
    makeToken(rotatedGlbCharacter.id, 17, { modelDataUri: glbDataUri('rotated-offset'), modelFormat: 'glb' }),
    makeToken(texturedGlbCharacter.id, 10, {
      r: 10,
      modelDataUri: texturedGlbDataUri(),
      modelFormat: 'glb',
      modelName: 'magenta-cyan embedded texture',
    }),
    makeToken(sharedTexturedGlbCharacter.id, 12, {
      r: 10,
      modelDataUri: texturedGlbDataUri(),
      modelFormat: 'glb',
      modelName: 'magenta-cyan shared embedded texture',
    }),
    ...(Platform.OS === 'web'
      ? [makeToken(invalidModelCharacter.id, 5, {
        r: 12,
        modelDataUri: 'data:model/gltf-binary;base64,AAAA',
        modelFormat: 'glb',
        modelName: 'invalid model fallback',
      }), makeToken(invalidStlCharacter.id, 8, {
        r: 12,
        modelDataUri: 'data:model/stl;base64,AAAA',
        modelFormat: 'stl',
        modelName: 'invalid STL fallback',
      })]
      : []),
  ],
};
const savedCampaignKey = 'character-base-regression-campaign';

function boardFromSavedCampaign() {
  if (typeof localStorage === 'undefined') return defaultBoard;
  const saved = localStorage.getItem(savedCampaignKey);
  if (!saved) return defaultBoard;
  const parsed = parseCampaignFile(saved);
  if (!parsed.ok || parsed.source !== 'portable' || !parsed.bundle.state.tacticalBoard) {
    throw new Error('The saved character-base regression campaign could not be restored.');
  }
  return parsed.bundle.state.tacticalBoard;
}

export default function CharacterBaseTestScreen() {
  const [board, setBoard] = useState(boardFromSavedCampaign);
  const [campaignSaveStatus, setCampaignSaveStatus] = useState('not-saved');
  const [modelManagerOpen, setModelManagerOpen] = useState(false);
  const [boardTextureStatus, setBoardTextureStatus] = useState('pending');
  const [previewTextureStatus, setPreviewTextureStatus] = useState('pending');
  const [boardTexturePixelStatus, setBoardTexturePixelStatus] = useState('pending');
  const [sharedBoardTexturePixelStatus, setSharedBoardTexturePixelStatus] = useState('pending');
  const [previewTexturePixelStatus, setPreviewTexturePixelStatus] = useState('pending');
  const [previewContactStatus, setPreviewContactStatus] = useState('pending');
  const [previewCharacterId, setPreviewCharacterId] = useState(texturedGlbCharacter.id);
  const [contacts, setContacts] = useState<Record<string, {
    characterId: string;
    kind: string;
    visibleBottom: number;
    baseTop: number;
    visibleAlphaTopInset?: number;
    visibleAlphaBottomInset?: number;
    imageScale?: number;
    imageOffsetY?: number;
    modelScale?: number;
  }>>({});
  const centerRef = useMemo(() => ({ current: { q: 10, r: 8 } }), []);
  const previewToken = board.tokens.find(token => token.characterId === previewCharacterId)!;
  const previewCharacter = characters.find(character => character.id === previewCharacterId)!;
  const setTextureStatus = (setStatus: (status: string) => void) => (contact: {
    characterId: string;
    mappedMaterialCount?: number;
    loadedTextureMapCount?: number;
  }) => {
    if (contact.characterId !== texturedGlbCharacter.id
      && contact.characterId !== sharedTexturedGlbCharacter.id) return;
    setStatus(`${contact.mappedMaterialCount ?? 0}/${contact.loadedTextureMapCount ?? 0}`);
  };
  const setTexturePixelStatus = (setStatus: (status: string) => void, location: 'board' | 'preview') => (sample: {
    characterId: string;
    red: number;
    green: number;
    blue: number;
    matchesExpectedTexture: boolean;
  }) => {
    if (sample.characterId !== texturedGlbCharacter.id
      && sample.characterId !== sharedTexturedGlbCharacter.id) return;
    if (sample.characterId === sharedTexturedGlbCharacter.id) {
      if (location === 'board') {
        setSharedBoardTexturePixelStatus(sample.matchesExpectedTexture
          ? 'board-texture-pixel-visible'
          : `board-pixel-${sample.red}-${sample.green}-${sample.blue}`);
      }
      return;
    }
    setStatus(sample.matchesExpectedTexture
      ? `${location}-texture-pixel-visible`
      : `${location}-pixel-${sample.red}-${sample.green}-${sample.blue}`);
  };
  const rebuildSharedTextureCombatant = () => {
    setBoardTexturePixelStatus('pending');
    setSharedBoardTexturePixelStatus('pending');
    setBoard(current => ({
      ...current,
      tokens: current.tokens.map(token => token.characterId === texturedGlbCharacter.id
        ? { ...token, modelScale: 1.2, modelDataUri: texturedGlbDataUri('updated single-combatant fixture') }
        : token),
    }));
  };
  const removeSharedTextureCombatant = () => {
    setBoardTexturePixelStatus('pending');
    setSharedBoardTexturePixelStatus('pending');
    setBoard(current => ({
      ...current,
      tokens: current.tokens.filter(token => token.characterId !== texturedGlbCharacter.id),
    }));
  };
  const adjustPortrait = (imageScale: number, imageOffsetY: number) => setBoard(current => ({
    ...current,
    tokens: current.tokens.map(token => token.characterId === portraitCharacter.id
      ? { ...token, imageScale, imageOffsetY }
      : token),
  }));
  const adjustGlbScale = (modelScale: number) => setBoard(current => ({
    ...current,
    tokens: current.tokens.map(token => token.modelFormat === 'glb'
      ? { ...token, modelScale }
      : token),
  }));
  const saveCampaign = () => {
    if (typeof localStorage === 'undefined') throw new Error('Campaign storage is unavailable in this browser test.');
    const bundle = createCampaignBundle({
      campaignName: 'Character base GLB regression',
      tacticalBoard: board,
      characters,
      customWeapons: [],
      customArmor: [],
      customBestiaryTemplates: [],
      initiativeEntries: [],
      currentRound: 1,
      combatActive: false,
      activeEntryId: null,
    }, []);
    localStorage.setItem(savedCampaignKey, JSON.stringify(bundle));
    setCampaignSaveStatus('saved');
  };

  if (!__DEV__) return null;
  return (
    <View style={{ flex: 1, backgroundColor: '#101820' }}>
      {portraitAdjustments.map((adjustment, index) => (
        <TouchableOpacity
          key={adjustment.id}
          testID={`character-base-adjust-portrait-${adjustment.id}`}
          onPress={() => adjustPortrait(adjustment.imageScale, adjustment.imageOffsetY)}
          style={{
            position: 'absolute',
            zIndex: 2,
            top: 8 + index * 42,
            left: 8,
            padding: 10,
            backgroundColor: '#263b4d',
          }}
        >
          <Text style={{ color: 'white' }}>{adjustment.id}</Text>
        </TouchableOpacity>
      ))}
      {[0.65, 1.8].map((modelScale, index) => (
        <TouchableOpacity
          key={modelScale}
          testID={`character-base-adjust-glb-scale-${modelScale}`}
          onPress={() => adjustGlbScale(modelScale)}
          style={{
            position: 'absolute',
            zIndex: 2,
            top: 176 + index * 42,
            left: 8,
            padding: 10,
            backgroundColor: '#263b4d',
          }}
        >
          <Text style={{ color: 'white' }}>glb-scale-{modelScale}</Text>
        </TouchableOpacity>
      ))}
      <TouchableOpacity
        testID="character-base-open-model-preview"
        onPress={() => {
          setPreviewTextureStatus('pending');
          setPreviewTexturePixelStatus('pending');
          setModelManagerOpen(true);
        }}
        style={{ position: 'absolute', zIndex: 2, top: 348, left: 8, padding: 10, backgroundColor: '#263b4d' }}
      >
        <Text style={{ color: 'white' }}>open-textured-model-preview</Text>
      </TouchableOpacity>
      {Platform.OS === 'web' ? [
        { id: glbCharacter.id, testId: 'character-base-preview-target-glb', label: 'preview-glb' },
        { id: stlCharacter.id, testId: 'character-base-preview-target-stl', label: 'preview-stl' },
        { id: invalidModelCharacter.id, testId: 'character-base-preview-target-invalid', label: 'preview-invalid' },
        { id: invalidStlCharacter.id, testId: 'character-base-preview-target-invalid-stl', label: 'preview-invalid-stl' },
      ].map(target => (
        <TouchableOpacity
          key={target.id}
          testID={target.testId}
          onPress={() => setPreviewCharacterId(target.id)}
          style={{ position: 'absolute', zIndex: 2, top: 390, left: 8, padding: 10, backgroundColor: '#263b4d' }}
        >
          <Text style={{ color: 'white' }}>{target.label}</Text>
        </TouchableOpacity>
      )) : null}
      <TouchableOpacity
        testID="character-base-save-campaign"
        onPress={saveCampaign}
        style={{ position: 'absolute', zIndex: 2, top: 260, left: 8, padding: 10, backgroundColor: '#263b4d' }}
      >
        <Text style={{ color: 'white' }}>save-campaign</Text>
      </TouchableOpacity>
      {Platform.OS === 'web' ? (
        <>
          <TouchableOpacity
            testID="character-base-rebuild-textured-combatant"
            onPress={rebuildSharedTextureCombatant}
            style={{ position: 'absolute', zIndex: 2, top: 552, left: 8, padding: 10, backgroundColor: '#263b4d' }}
          >
            <Text style={{ color: 'white' }}>rebuild-textured-combatant</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="character-base-remove-textured-combatant"
            onPress={removeSharedTextureCombatant}
            style={{ position: 'absolute', zIndex: 2, top: 594, left: 8, padding: 10, backgroundColor: '#263b4d' }}
          >
            <Text style={{ color: 'white' }}>remove-textured-combatant</Text>
          </TouchableOpacity>
        </>
      ) : null}
      <Text testID="character-base-contact-results" style={{ position: 'absolute', zIndex: 2, top: 270, left: 8, color: 'white' }}>
        {JSON.stringify(contacts)}
      </Text>
      <Text testID="character-base-campaign-models" style={{ position: 'absolute', zIndex: 2, top: 300, left: 8, color: 'white' }}>
        {JSON.stringify(board.tokens.filter(token => token.modelFormat === 'glb').map(({ characterId, modelFormat, modelDataUri, modelScale }) => ({
          characterId, modelFormat, modelDataUri, modelScale: modelScale ?? 1,
        })))}
      </Text>
      <Text testID="character-base-campaign-save-status" style={{ position: 'absolute', zIndex: 2, top: 330, left: 8, color: 'white' }}>
        {campaignSaveStatus}
      </Text>
      <Text testID="character-base-texture-board-status" style={{ position: 'absolute', zIndex: 2, top: 390, left: 8, color: 'white' }}>
        {boardTextureStatus}
      </Text>
      <Text testID="character-base-texture-preview-status" style={{ position: 'absolute', zIndex: 2, top: 420, left: 8, color: 'white' }}>
        {previewTextureStatus}
      </Text>
      <Text testID="character-base-texture-board-pixel-status" style={{ position: 'absolute', zIndex: 2, top: 450, left: 8, color: 'white' }}>
        {boardTexturePixelStatus}
      </Text>
      <Text testID="character-base-shared-texture-board-pixel-status" style={{ position: 'absolute', zIndex: 2, top: 540, left: 8, color: 'white' }}>
        {sharedBoardTexturePixelStatus}
      </Text>
      <Text testID="character-base-texture-preview-pixel-status" style={{ position: 'absolute', zIndex: 2, top: 480, left: 8, color: 'white' }}>
        {previewTexturePixelStatus}
      </Text>
      <Text testID="character-base-preview-contact-status" style={{ position: 'absolute', zIndex: 2, top: 510, left: 8, color: 'white' }}>
        {previewContactStatus}
      </Text>
      <Board3DCanvas
        board={board}
        characters={characters}
        obstacleLibrary={{ items: [], removedPresetIds: [] }}
        selectedId={null}
        attackerId={null}
        defenderId={null}
        activeId={null}
        centerRef={centerRef}
        initialFocusCell={{ q: 10, r: 10 }}
        panMode={false}
        cameraControlsEnabled
        dragEnabled={false}
        onVisualBaseContact={contact => {
          setContacts(current => ({
            ...current,
            [contact.characterId]: { ...contact, modelScale: board.tokens.find(token => token.characterId === contact.characterId)?.modelScale ?? 1 },
          }));
          setTextureStatus(setBoardTextureStatus)(contact);
        }}
        onVisualTexturePixelSample={setTexturePixelStatus(setBoardTexturePixelStatus, 'board')}
        onTap={() => {}}
        onDrop={() => {}}
        onFallback={() => {}}
      />
      {modelManagerOpen ? (
        <ModelManagerModal
          board={board}
          character={previewCharacter}
          token={previewToken}
          onClose={() => setModelManagerOpen(false)}
          onSave={patch => setBoard(current => ({
            ...current,
            tokens: current.tokens.map(token => token.characterId === previewCharacter.id ? { ...token, ...patch } : token),
          }))}
          onVisualBaseContact={contact => {
            setPreviewContactStatus(JSON.stringify(contact));
            setTextureStatus(setPreviewTextureStatus)(contact);
          }}
          onVisualTexturePixelSample={setTexturePixelStatus(setPreviewTexturePixelStatus, 'preview')}
        />
      ) : null}
    </View>
  );
}
