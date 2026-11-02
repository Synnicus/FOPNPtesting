import React, { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import { createTacticalBoard, makeBoardToken, type BoardToken } from '@/data/tacticalBoard';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { createCampaignBundle, parseCampaignFile } from '@/data/portableExports';

const portrait = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAICAYAAADeM14FAAAAGUlEQVR4nGP4H6DBgIwZsAn8R8ZkCuC3BQDLID7R9s0wxAAAAABJRU5ErkJggg==';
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
const characters = [fallbackCharacter, portraitCharacter, stlCharacter, glbCharacter, rotatedGlbCharacter];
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
        testID="character-base-save-campaign"
        onPress={saveCampaign}
        style={{ position: 'absolute', zIndex: 2, top: 260, left: 8, padding: 10, backgroundColor: '#263b4d' }}
      >
        <Text style={{ color: 'white' }}>save-campaign</Text>
      </TouchableOpacity>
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
        onVisualBaseContact={contact => setContacts(current => ({
          ...current,
          [contact.characterId]: { ...contact, modelScale: board.tokens.find(token => token.characterId === contact.characterId)?.modelScale ?? 1 },
        }))}
        onTap={() => {}}
        onDrop={() => {}}
        onFallback={() => {}}
      />
    </View>
  );
}
