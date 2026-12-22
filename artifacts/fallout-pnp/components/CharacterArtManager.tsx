import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { Feather } from '@expo/vector-icons';
import { Modal, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { Character, Fo3VehicleModel } from '@/context/types';
import { useColors } from '@/hooks/useColors';
import { useFo3Assets } from '@/hooks/useFo3Assets';
import {
  boardAppearancePatchFromTokenPatch,
  applyCharacterBoardAppearance,
  createTacticalBoard,
  makeBoardToken,
  mergeCharacterBoardAppearance,
  type BoardToken,
} from '@/data/tacticalBoard';
import {
  getFo3Library,
  isFo3PickerSupported,
  listFo3Assets,
  pickFo3DataFolder,
  subscribeFo3Library,
} from '@/data/fo3/library';
import { searchFo3VehicleMeshes, normalizeFo3MeshPath, type Fo3VehicleMeshChoice } from '@/data/fo3/vehicleModels';
import BoardArtworkManagerModal from '@/components/tactical/BoardArtworkManagerModal';
import Fo3CharacterCreatorModal from '@/components/tactical/Fo3CharacterCreatorModal';

type ArtKind = 'portrait' | 'sprite' | 'model' | 'engine';

function configuredArt(character: Character, kind: ArtKind): boolean {
  if (kind === 'portrait') return !!(character.portrait || character.vehicle?.portrait);
  if (kind === 'sprite') {
    return !!(character.boardAppearance?.imageDataUri || character.portrait || character.vehicle?.portrait);
  }
  if (kind === 'model') return !!character.boardAppearance?.modelDataUri;
  return character.vehicle ? !!character.vehicle.fo3VehicleModel : !!character.fo3Appearance;
}

function StatusBadge({ label, active }: { label: string; active: boolean }) {
  const colors = useColors();
  return (
    <View
      accessibilityLabel={`${label}: ${active ? 'configured' : 'not configured'}`}
      style={{
        minHeight: 22,
        paddingHorizontal: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: active ? colors.primary + '99' : colors.border,
        backgroundColor: active ? colors.primary + '19' : colors.secondary,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
      }}
    >
      <Feather name={active ? 'check-square' : 'square'} size={11} color={active ? colors.primary : colors.mutedForeground} />
      <Text style={{ color: active ? colors.primary : colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 8 }}>
        {label}
      </Text>
    </View>
  );
}

function ArtAuditRow({ character, onPress }: { character: Character; onPress: () => void }) {
  const colors = useColors();
  const kind = character.vehicle ? 'VEHICLE' : character.type === 'pc' ? 'PLAYER' : 'NPC';
  return (
    <TouchableOpacity
      testID={`character-art-row-${character.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Edit art for ${character.name}, ${kind}`}
      onPress={onPress}
      style={{
        padding: 10,
        gap: 8,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Feather name={character.vehicle ? 'truck' : character.type === 'pc' ? 'user' : 'users'} size={15} color={colors.primary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
            {character.name}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>{kind}</Text>
        </View>
        <Feather name="chevron-right" size={16} color={colors.primary} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
        <StatusBadge label="PORTRAIT" active={configuredArt(character, 'portrait')} />
        <StatusBadge label="2D SPRITE" active={configuredArt(character, 'sprite')} />
        <StatusBadge label="3D MODEL" active={configuredArt(character, 'model')} />
        <StatusBadge label="ENGINE MODEL" active={configuredArt(character, 'engine')} />
      </View>
    </TouchableOpacity>
  );
}

function VehicleEngineModelModal({
  character,
  onClose,
  onSave,
  onOpenBoardArt,
}: {
  character: Character;
  onClose: () => void;
  onSave: (model: Fo3VehicleModel | undefined) => void;
  onOpenBoardArt: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { fo3LocalAssetsEnabled } = useApp();
  const library = useSyncExternalStore(subscribeFo3Library, getFo3Library, getFo3Library);
  const existing = character.vehicle?.fo3VehicleModel;
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Fo3VehicleModel | undefined>(existing ? { ...existing } : undefined);
  const [scaleText, setScaleText] = useState(String(existing?.scale ?? 1));
  const [rotationText, setRotationText] = useState(String(existing?.rotationOffset ?? 0));
  const colorsWithStatus = library.status;
  const archivedPaths = useMemo(
    () => colorsWithStatus === 'ready' ? listFo3Assets('meshes\\', /\.nif$/) : [],
    [colorsWithStatus, library.archives],
  );
  const choices = useMemo(() => {
    const available = new Set(archivedPaths.map(path => normalizeFo3MeshPath(path).toLowerCase()));
    return searchFo3VehicleMeshes(library.index, archivedPaths, query)
      .filter(choice => available.has(normalizeFo3MeshPath(choice.meshPath).toLowerCase()));
  }, [archivedPaths, library.index, query]);
  const fo3Active = useFo3Assets();
  const pickerSupported = isFo3PickerSupported();
  const scaleValue = Number(scaleText);
  const rotationValue = Number(rotationText);
  const validTransform = Number.isFinite(scaleValue) && scaleValue >= 0.05 && scaleValue <= 20
    && Number.isFinite(rotationValue) && rotationValue >= -360 && rotationValue <= 360;

  const choose = (choice: Fo3VehicleMeshChoice) => {
    setDraft({
      ...(choice.formId !== undefined ? { formId: choice.formId } : {}),
      meshPath: normalizeFo3MeshPath(choice.meshPath),
      displayName: choice.displayName,
      scale: draft?.scale ?? 1,
      rotationOffset: draft?.rotationOffset ?? 0,
    });
  };

  const updateScale = (value: string) => {
    setScaleText(value);
    const scale = Number(value);
    if (draft && Number.isFinite(scale) && scale >= 0.05 && scale <= 20) setDraft({ ...draft, scale });
  };
  const updateRotation = (value: string) => {
    setRotationText(value);
    const rotationOffset = Number(value);
    if (draft && Number.isFinite(rotationOffset) && rotationOffset >= -360 && rotationOffset <= 360) {
      setDraft({ ...draft, rotationOffset });
    }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{
        flex: 1,
        paddingTop: Platform.OS === 'web' ? 67 : insets.top,
        paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom,
        backgroundColor: colors.background,
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>VEHICLE ENGINE MODEL</Text>
            <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 10, marginTop: 3 }}>{character.name}</Text>
          </View>
          <TouchableOpacity testID="character-art-engine-close" accessibilityRole="button" accessibilityLabel="Close engine model selector" onPress={onClose} style={{ padding: 6 }}>
            <Feather name="x" size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }} keyboardShouldPersistTaps="handled">
          <View style={{ padding: 10, gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card }}>
            {draft ? (
              <>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>{draft.displayName}</Text>
                <Text selectable style={{ color: colors.mutedForeground, fontSize: 8 }}>{draft.meshPath}</Text>
                {draft.formId !== undefined ? <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>Form ID: {draft.formId.toString(16).toUpperCase()}</Text> : null}
              </>
            ) : (
              <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>No FO3/FNV engine model selected. The current 2D vehicle artwork remains the fallback.</Text>
            )}
          </View>
          <View style={{ flexDirection: width < 540 ? 'column' : 'row', gap: 8 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>MODEL SCALE</Text>
              <TextInput
                testID="character-art-engine-scale"
                value={scaleText}
                onChangeText={updateScale}
                keyboardType="decimal-pad"
                accessibilityLabel="Engine model scale"
                placeholder="1"
                style={{ padding: 9, borderWidth: 1, borderColor: colors.border, borderRadius: 7, color: colors.text }}
              />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>ROTATION OFFSET (DEGREES)</Text>
              <TextInput
                testID="character-art-engine-rotation"
                value={rotationText}
                onChangeText={updateRotation}
                keyboardType="numbers-and-punctuation"
                accessibilityLabel="Engine model rotation offset"
                placeholder="0"
                style={{ padding: 9, borderWidth: 1, borderColor: colors.border, borderRadius: 7, color: colors.text }}
              />
            </View>
          </View>
          {!fo3Active ? (
            <View style={{ gap: 7 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                {library.status === 'ready'
                  ? 'Enable Local Fallout 3 / New Vegas 3D Assets in Campaign Settings to use this model in the 3D visualizer.'
                  : pickerSupported
                    ? library.message || 'Load your local Fallout 3 / New Vegas Data folder to search vehicle meshes. Game files stay on this device.'
                    : 'Local game files require desktop Chrome/Edge with folder access. This device can keep using 2D vehicle artwork.'}
              </Text>
              {pickerSupported && library.status !== 'ready' ? (
                <TouchableOpacity
                  testID="character-art-engine-pick-folder"
                  accessibilityRole="button"
                  onPress={() => { void pickFo3DataFolder(); }}
                  style={{ minHeight: 38, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.primary + '88', borderRadius: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                >
                  <Feather name="folder" size={14} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>CHOOSE GAME DATA FOLDER</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              Search local static-record meshes and archived NIF files. Only the mesh path and form ID are saved; the game files are not copied.
            </Text>
          )}
          <TextInput
            testID="character-art-engine-search"
            value={query}
            onChangeText={setQuery}
            editable={fo3Active}
            placeholder={fo3Active ? 'Search junk cars, trucks, motorcycles, vertibirds…' : 'Load and enable local game assets to search'}
            placeholderTextColor={colors.mutedForeground}
            style={{ padding: 9, borderWidth: 1, borderColor: colors.border, borderRadius: 7, color: colors.text, fontSize: 11 }}
          />
          {fo3Active ? (
            <View style={{ maxHeight: 350, borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' }}>
              <ScrollView keyboardShouldPersistTaps="handled">
                {choices.map(choice => {
                  const selected = draft?.meshPath.toLowerCase() === choice.meshPath.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={`${choice.formId ?? 'path'}-${choice.meshPath}`}
                      testID={`character-art-engine-choice-${choice.meshPath.replace(/[^a-z0-9]+/gi, '-')}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${choice.displayName}`}
                      accessibilityState={{ selected }}
                      onPress={() => choose(choice)}
                      style={{ paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: selected ? colors.secondary : colors.card }}
                    >
                      <Text numberOfLines={1} style={{ color: selected ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                        {choice.displayName}
                      </Text>
                      <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 8 }}>{choice.meshPath}</Text>
                    </TouchableOpacity>
                  );
                })}
                {!choices.length ? (
                  <Text style={{ padding: 10, color: colors.mutedForeground, fontSize: 10 }}>
                    {query.trim() ? 'No matching loaded vehicle or static meshes.' : 'No vehicle-like meshes found. Search by name or path.'}
                  </Text>
                ) : null}
              </ScrollView>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            <TouchableOpacity
              testID="character-art-engine-save"
              accessibilityRole="button"
              disabled={!draft || !validTransform}
              onPress={() => { if (draft && validTransform) onSave({ ...draft, scale: scaleValue, rotationOffset: rotationValue }); }}
              style={{ minHeight: 38, paddingHorizontal: 12, borderRadius: 7, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              <Feather name="check" size={14} color={colors.primaryForeground} />
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 9 }}>SAVE ENGINE MODEL</Text>
            </TouchableOpacity>
            {existing ? (
              <TouchableOpacity
                testID="character-art-engine-clear"
                accessibilityRole="button"
                onPress={() => onSave(undefined)}
                style={{ minHeight: 38, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, flexDirection: 'row', alignItems: 'center', gap: 5 }}
              >
                <Feather name="trash-2" size={13} color={colors.destructive} />
                <Text style={{ color: colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 9 }}>CLEAR MODEL</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onOpenBoardArt}
              style={{ minHeight: 38, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, flexDirection: 'row', alignItems: 'center', gap: 5 }}
            >
              <Feather name="image" size={13} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>2D / UPLOADED 3D ART</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

export default function CharacterArtManager({ characters }: { characters: readonly Character[] }) {
  const app = useApp();
  const colors = useColors();
  const fo3Active = useFo3Assets();
  const [editingCharacter, setEditingCharacter] = useState<Character | null>(null);
  const [editingVehicle, setEditingVehicle] = useState<Character | null>(null);
  const artEntities = useMemo(
    () => characters.filter(character => !character.combatDevice),
    [characters],
  );
  const selected = editingCharacter ?? editingVehicle;
  const existingToken = selected ? app.tacticalBoard.tokens.find(token => token.characterId === selected.id) : undefined;
  const token: BoardToken | undefined = selected
    ? applyCharacterBoardAppearance(
      existingToken ?? makeBoardToken(
        selected.id,
        { q: 10, r: 10 },
        !!selected.vehicle,
        selected.vehicle ? {
          width: selected.vehicle.boardHexWidth ?? 2,
          length: selected.vehicle.boardHexLength ?? 2,
        } : undefined,
      ),
      selected,
    )
    : undefined;
  const previewBoard = useMemo(() => createTacticalBoard(), []);

  const openEditor = (character: Character) => {
    if (character.vehicle) setEditingVehicle(character);
    else setEditingCharacter(character);
  };
  const updateCharacter = (character: Character, patch: Partial<Character>) => {
    app.updateCharacter({ ...character, ...patch });
  };
  const saveVehicleModel = (character: Character, model: Fo3VehicleModel | undefined) => {
    if (!character.vehicle) return;
    const vehicle = { ...character.vehicle, fo3VehicleModel: model };
    updateCharacter(character, { vehicle });
    setEditingVehicle(null);
  };
  const openBoardArtFromVehicle = () => {
    setEditingCharacter(editingVehicle);
    setEditingVehicle(null);
  };
  const saveBoardArt = (character: Character, patch: Partial<BoardToken>) => {
    const appearancePatch = boardAppearancePatchFromTokenPatch(patch);
    updateCharacter(character, {
      boardAppearance: mergeCharacterBoardAppearance(character.boardAppearance, appearancePatch),
    });
  };

  return (
    <View style={{ gap: 10 }} testID="campaign-character-art-manager">
      <View style={{ padding: 10, gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card }}>
        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>CHARACTER ART AUDIT</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 14 }}>
          Select a player character, NPC, or vehicle to open its visual editor. FO3/FNV game files stay local to the device.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          {(['PORTRAIT', '2D SPRITE', '3D MODEL', 'ENGINE MODEL'] as const).map(label => (
            <Text key={label} style={{ color: colors.mutedForeground, fontSize: 8 }}>{label}</Text>
          ))}
        </View>
      </View>
      {artEntities.map(character => (
        <ArtAuditRow key={character.id} character={character} onPress={() => openEditor(character)} />
      ))}
      {!artEntities.length ? (
        <View style={{ padding: 16, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card }}>
          <Feather name="image" size={22} color={colors.mutedForeground} />
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 7 }}>No player characters, NPCs, or vehicles are saved in this campaign.</Text>
        </View>
      ) : null}
      {selected && token && editingCharacter && fo3Active ? (
        <Fo3CharacterCreatorModal
          board={app.tacticalBoard}
          character={editingCharacter}
          token={token}
          onClose={() => setEditingCharacter(null)}
          onSave={fo3Appearance => updateCharacter(editingCharacter, { fo3Appearance })}
          onStyleOverrideChange={styleOverride => updateCharacter(editingCharacter, {
            boardAppearance: { ...editingCharacter.boardAppearance, styleOverride },
          })}
        />
      ) : null}
      {selected && token && editingCharacter && !fo3Active ? (
        <BoardArtworkManagerModal
          board={previewBoard}
          character={editingCharacter}
          token={token}
          onClose={() => setEditingCharacter(null)}
          onStyleOverrideChange={styleOverride => updateCharacter(editingCharacter, {
            boardAppearance: { ...editingCharacter.boardAppearance, styleOverride },
          })}
          onSave={patch => saveBoardArt(editingCharacter, patch)}
        />
      ) : null}
      {editingVehicle ? (
        <VehicleEngineModelModal
          character={editingVehicle}
          onClose={() => setEditingVehicle(null)}
          onSave={model => saveVehicleModel(editingVehicle, model)}
          onOpenBoardArt={openBoardArtFromVehicle}
        />
      ) : null}
      {selected?.vehicle && token && editingCharacter ? (
        <BoardArtworkManagerModal
          board={previewBoard}
          character={editingCharacter}
          token={token}
          onClose={() => setEditingCharacter(null)}
          onSave={patch => saveBoardArt(editingCharacter, patch)}
        />
      ) : null}
    </View>
  );
}
