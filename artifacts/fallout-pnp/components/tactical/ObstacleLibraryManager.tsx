import React, { useState } from 'react';
import { Image, Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Asset } from 'expo-asset';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  createBuildingDefinition, createTacticalBoard, DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS, DEFAULT_OBSTACLE_HEIGHT_METERS,
  DEFAULT_OBSTACLE_THICKNESS_METERS,
  MAX_OBSTACLE_IMAGE_LENGTH, MAX_OBSTACLE_LIBRARY_ITEMS, MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS,
  isObstacleImage, obstacleLibraryItemAssetBytes,
  type BoardGrid, type ObstacleLibrary, type ObstacleLibraryItem,
} from '@/data/tacticalBoard';
import { translateText } from '@/data/localization';
import { Btn, Note, Row } from './ui';
import { pickBoardImage, readBoardAssetBase64 } from './boardAssets';
import { pickBoardModel } from './modelAssetPicker';
import ObstacleLibraryItemEditor from './ObstacleLibraryItemEditor';
import ObstacleLibraryModelEditor from './ObstacleLibraryModelEditor';
import Fo3ObjectBrowser from './Fo3ObjectBrowser';
import { useFo3Assets } from '@/hooks/useFo3Assets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBuildingWorkshop } from '@/context/BuildingWorkshopContext';

export const DEFAULT_OBSTACLE_PRESETS = [
  { id: 'preset-cracked-boulder', name: 'Cracked boulder', image: require('../../assets/images/obstacle-rock-boulder.png'), width: 2, length: 2, blocksMovement: false, blocksSight: true, providesCover: true, difficultTerrain: true },
  { id: 'preset-rock-formation', name: 'Rock formation', image: require('../../assets/images/obstacle-rock-formation.png'), width: 3, length: 2, blocksMovement: false, blocksSight: true, providesCover: true, difficultTerrain: true },
  { id: 'preset-junk-pile', name: 'Junk pile', image: require('../../assets/images/obstacle-junk-pile.png'), width: 2, length: 2, blocksMovement: false, blocksSight: true, providesCover: true, difficultTerrain: true },
  { id: 'preset-junk-fence', name: 'Junk fence', image: require('../../assets/images/obstacle-junk-fence.png'), width: 4, length: 1, displayMode: 'vertical', defaultThickness: DEFAULT_OBSTACLE_THICKNESS_METERS, blocksMovement: true, blocksSight: true, providesCover: true, difficultTerrain: true },
  { id: 'preset-shotgun-shack', name: 'Shotgun shack', image: require('../../assets/images/shotgun-shack-wood.png'), roofImage: require('../../assets/images/shotgun-shack-tin.jpg'), width: 4, length: 3, displayMode: 'building', defaultHeight: 2.75, blocksMovement: false, blocksSight: false, providesCover: true, difficultTerrain: false },
] as const;

export type ObstaclePreset = typeof DEFAULT_OBSTACLE_PRESETS[number];

export function withPremadeObstacleDefaults(item: ObstacleLibraryItem): ObstacleLibraryItem {
  const preset = DEFAULT_OBSTACLE_PRESETS.find(candidate => candidate.id === item.id);
  if (!preset) return item;
  const olderJunkFenceDefaults = item.id === 'preset-junk-fence' && item.displayMode === undefined;
  return {
    ...item,
    displayMode: item.displayMode ?? ('displayMode' in preset ? preset.displayMode : 'flat'),
    defaultThickness: item.defaultThickness ?? ('defaultThickness' in preset
      ? preset.defaultThickness
      : DEFAULT_OBSTACLE_THICKNESS_METERS),
    blocksMovement: olderJunkFenceDefaults ? true : item.blocksMovement ?? preset.blocksMovement,
    blocksSight: item.blocksSight ?? preset.blocksSight,
    providesCover: item.providesCover ?? preset.providesCover,
    difficultTerrain: item.difficultTerrain ?? preset.difficultTerrain,
  };
}

export async function materializeObstaclePreset(preset: ObstaclePreset): Promise<ObstacleLibraryItem> {
  const loadImage = async (source: number, mime: 'png' | 'jpeg') => {
    const asset = Asset.fromModule(source);
    await asset.downloadAsync();
    const base64 = await readBoardAssetBase64(asset.localUri ?? asset.uri);
    return `data:image/${mime};base64,${base64}`;
  };
  const imageDataUri = await loadImage(preset.image, 'png');
  const building = 'roofImage' in preset
    ? (() => {
      const base = createBuildingDefinition();
      return base;
    })()
    : undefined;
  const roofTextureDataUri = 'roofImage' in preset ? await loadImage(preset.roofImage, 'jpeg') : undefined;
  const buildingDefinition = building
    ? {
      ...building,
      walls: Object.fromEntries(Object.keys(building.walls).map(side => [side, {
        textureDataUri: imageDataUri, repeatX: 2, repeatY: 1, repeatAtEnds: true,
      }])) as typeof building.walls,
      roofStyle: 'gable' as const,
      roofTextureDataUri,
      roofRepeatX: 2,
      roofRepeatY: 1,
      doorwaySide: 'south' as const,
      doorwayWidth: 0.95,
      doorwayHeight: 2.1,
      doorwayOffset: 1.525,
    }
    : undefined;
  return {
    id: preset.id,
    name: preset.name,
    imageDataUri,
    width: preset.width,
    length: preset.length,
    defaultHeight: 'defaultHeight' in preset ? preset.defaultHeight : DEFAULT_OBSTACLE_HEIGHT_METERS,
    defaultExtrusionHeight: 'defaultHeight' in preset ? preset.defaultHeight : DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    displayMode: ('displayMode' in preset ? preset.displayMode : 'flat'),
    defaultThickness: ('defaultThickness' in preset ? preset.defaultThickness : DEFAULT_OBSTACLE_THICKNESS_METERS),
    customSupportHeight: false,
    blocksMovement: preset.blocksMovement,
    blocksSight: preset.blocksSight,
    providesCover: preset.providesCover,
    difficultTerrain: preset.difficultTerrain,
    ...(buildingDefinition ? { building: buildingDefinition } : {}),
  };
}

export function ObstacleLibraryManager(props: {
  visible: boolean;
  library: ObstacleLibrary;
  grid: BoardGrid;
  metersPerCell: number;
  referencedItemIds: ReadonlySet<string>;
  updateLibrary: (update: (library: ObstacleLibrary) => ObstacleLibrary) => void;
  onClose: () => void;
  fullScreen?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState('');
  const [editingItem, setEditingItem] = useState<ObstacleLibraryItem | null>(null);
  const [editingModelItem, setEditingModelItem] = useState<ObstacleLibraryItem | null>(null);
  const [newObstaclePrompt, setNewObstaclePrompt] = useState(false);
  const [fo3BrowserOpen, setFo3BrowserOpen] = useState(false);
  const fo3Active = useFo3Assets();
  const { openBuildingWorkshop } = useBuildingWorkshop();
  const hidden = new Set(props.library.removedPresetIds);
  const hiddenCustom = new Set(props.library.removedItemIds ?? []);
  const presetIds = new Set<string>(DEFAULT_OBSTACLE_PRESETS.map(preset => preset.id));
  const libraryBytes = props.library.items.reduce((total, item) => total + obstacleLibraryItemAssetBytes(item), 0);
  const usedItemIds = props.referencedItemIds;

  const saveLibraryItem = (updatedItem: ObstacleLibraryItem): string | undefined => {
    const savedItem = withPremadeObstacleDefaults(updatedItem);
    const existingItem = props.library.items.find(item => item.id === savedItem.id);
    if (!existingItem && props.library.items.length >= MAX_OBSTACLE_LIBRARY_ITEMS) {
      return `The obstacle library holds up to ${MAX_OBSTACLE_LIBRARY_ITEMS} items.`;
    }
    const nextBytes = libraryBytes - (existingItem ? obstacleLibraryItemAssetBytes(existingItem) : 0)
      + obstacleLibraryItemAssetBytes(savedItem);
    if (nextBytes > MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS) {
      return `The obstacle image budget (${(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB total) would be exceeded.`;
    }
    props.updateLibrary(current => ({
      ...current,
      items: current.items.some(item => item.id === updatedItem.id)
        ? current.items.map(item => item.id === savedItem.id ? savedItem : item)
        : [...current.items, savedItem],
    }));
    setMessage('');
    return undefined;
  };

  const newObstacleDefaults = (name: string): ObstacleLibraryItem => ({
    id: `obslib-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: name.slice(0, 60) || translateText('Obstacle'),
    width: 2,
    length: 2,
    defaultHeight: DEFAULT_OBSTACLE_HEIGHT_METERS,
    defaultExtrusionHeight: DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    displayMode: 'flat',
    defaultThickness: DEFAULT_OBSTACLE_THICKNESS_METERS,
    customSupportHeight: false,
    blocksMovement: false,
    blocksSight: false,
    providesCover: false,
    difficultTerrain: false,
  });

  const newBuildingDefaults = (): ObstacleLibraryItem => ({
    ...newObstacleDefaults('New building'),
    width: 4,
    length: 3,
    displayMode: 'building',
    defaultHeight: 2.75,
    defaultExtrusionHeight: 2.75,
    blocksMovement: true,
    blocksSight: true,
    building: createBuildingDefinition(),
  });

  const uploadImage = async (item?: ObstacleLibraryItem, preset?: ObstaclePreset) => {
    try {
      if (!item && !preset && props.library.items.length >= MAX_OBSTACLE_LIBRARY_ITEMS) {
        setMessage(`The obstacle library holds up to ${MAX_OBSTACLE_LIBRARY_ITEMS} items.`);
        return;
      }
      const result = await pickBoardImage(createTacticalBoard(), 0, 1, {
        maxLength: MAX_OBSTACLE_IMAGE_LENGTH,
        totalLimit: null,
        imageValidator: isObstacleImage,
      });
      if (!result) return;
      if ('error' in result) { setMessage(result.error); return; }
      const baseItem = item ?? (preset ? await materializeObstaclePreset(preset) : newObstacleDefaults(result.name));
      const updatedItem = { ...baseItem, imageDataUri: result.uri, modelPreviewDataUri: undefined };
      const error = saveLibraryItem(updatedItem);
      if (error) setMessage(error);
      else if (!item && !preset) setEditingItem(updatedItem);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload this obstacle image.');
    }
  };

  const createObstacleFromModel = async () => {
    try {
      const result = await pickBoardModel(['glb', 'stl']);
      if (!result) return;
      if ('error' in result) { setMessage(result.error); return; }
      if (props.library.items.length >= MAX_OBSTACLE_LIBRARY_ITEMS) {
        setMessage(`The obstacle library holds up to ${MAX_OBSTACLE_LIBRARY_ITEMS} items.`);
        return;
      }
      const draftItem: ObstacleLibraryItem = {
        ...newObstacleDefaults(result.model.name),
        modelDataUri: result.model.uri,
        modelFormat: result.model.format,
        modelName: result.model.name,
      };
      setEditingModelItem(draftItem);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add this STL model.');
    }
  };

  const rename = (id: string, name: string) => {
    try {
      props.updateLibrary(current => ({
        ...current,
        items: current.items.map(item => item.id === id ? { ...item, name: name.slice(0, 60) } : item),
      }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update the obstacle name.');
    }
  };

  const closeLibrary = () => {
    setEditingItem(null);
    setEditingModelItem(null);
    props.onClose();
  };

  const openDefaults = async (item: ObstacleLibraryItem | undefined, preset?: ObstaclePreset) => {
    try {
      const source = item ?? (preset ? await materializeObstaclePreset(preset) : undefined);
      const resolved = source ? withPremadeObstacleDefaults(source) : undefined;
      if (!resolved) {
        setMessage('Could not load this obstacle preview.');
        return;
      }
      if (resolved.displayMode === 'building') {
        openBuildingWorkshop({
          item: resolved,
          availableProps: props.library.items,
          onSave: saveLibraryItem,
          onReturn: closeLibrary,
        });
      } else setEditingItem(resolved);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load this obstacle preview.');
    }
  };

  const openModelEditor = async (item: ObstacleLibraryItem | undefined, preset?: ObstaclePreset) => {
    try {
      const source = item ?? (preset ? await materializeObstaclePreset(preset) : undefined);
      const resolved = source ? withPremadeObstacleDefaults(source) : undefined;
      if (!resolved) {
        setMessage('Could not load this obstacle model editor.');
        return;
      }
      setEditingModelItem(resolved);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load this obstacle model editor.');
    }
  };

  const saveDefaults = (updatedItem: ObstacleLibraryItem) => {
    const error = saveLibraryItem(updatedItem);
    if (!error) setEditingItem(null);
    return error;
  };

  const copyObstacle = async (item: ObstacleLibraryItem | undefined, preset?: ObstaclePreset) => {
    try {
      const rawSource = item ?? (preset ? await materializeObstaclePreset(preset) : undefined);
      const source = rawSource ? withPremadeObstacleDefaults(rawSource) : undefined;
      if (!source) {
        setMessage('Could not load this obstacle to copy.');
        return;
      }
      if (props.library.items.length >= MAX_OBSTACLE_LIBRARY_ITEMS) {
        setMessage(`The obstacle library holds up to ${MAX_OBSTACLE_LIBRARY_ITEMS} items.`);
        return;
      }
      if (libraryBytes + obstacleLibraryItemAssetBytes(source) > MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS) {
        setMessage(`Copying this obstacle would exceed the ${(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB image budget.`);
        return;
      }
      const names = new Set(props.library.items.map(existing => existing.name.toLowerCase()));
      const root = `Copy of ${source.name}`;
      let name = root.slice(0, 60);
      let suffix = 2;
      while (names.has(name.toLowerCase())) {
        const ending = ` ${suffix++}`;
        name = `${root.slice(0, 60 - ending.length)}${ending}`;
      }
      const copy: ObstacleLibraryItem = {
        ...source,
        id: `obslib-copy-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        name,
        ...(source.occupiedCells ? { occupiedCells: source.occupiedCells.map(cell => ({ ...cell })) } : {}),
      };
      props.updateLibrary(current => ({ ...current, items: [...current.items, copy] }));
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not copy this obstacle.');
    }
  };

  const removeCustom = (id: string) => {
    const referenced = usedItemIds.has(id);
    props.updateLibrary(current => ({
      ...current,
      items: referenced ? current.items : current.items.filter(item => item.id !== id),
      removedItemIds: referenced
        ? [...new Set([...(current.removedItemIds ?? []), id])]
        : (current.removedItemIds ?? []).filter(itemId => itemId !== id),
    }));
  };

  const restoreCustom = (id: string) => props.updateLibrary(current => ({
    ...current,
    removedItemIds: (current.removedItemIds ?? []).filter(itemId => itemId !== id),
  }));

  const removePreset = (id: string) => {
    props.updateLibrary(current => ({
      ...current,
      removedPresetIds: current.removedPresetIds.includes(id) ? current.removedPresetIds : [...current.removedPresetIds, id],
    }));
  };

  const saveModelItem = (updatedItem: ObstacleLibraryItem) => {
    const error = saveLibraryItem(updatedItem);
    if (!error) setEditingModelItem(null);
    return error;
  };

  const obstacleActions = (
    item: ObstacleLibraryItem | undefined,
    preset: ObstaclePreset | undefined,
    isHidden: boolean,
    onDelete: () => void,
    onRestore: () => void,
  ) => (
    <View style={{ gap: 6 }}>
      <Row>
        {item?.displayMode === 'building' || (preset && 'displayMode' in preset && preset.displayMode === 'building') ? (
          <Btn compact icon="edit-3" label="BUILDING DESIGN"
            testID={`obstacle-building-${item?.id ?? preset?.id}`}
            onPress={() => void openDefaults(item, preset)} />
        ) : (
          <Btn compact icon={item?.imageDataUri || preset ? 'image' : 'upload'}
            label={item?.imageDataUri || preset ? 'EDIT IMAGE' : 'ADD IMAGE'}
            testID={`obstacle-image-${item?.id ?? preset?.id}`}
            onPress={() => void uploadImage(item, preset)} />
        )}
        <Btn compact icon="box"
          label={item?.modelDataUri ? 'EDIT 3D OBJECT' : 'ADD 3D OBJECT'}
          testID={`obstacle-model-${item?.id ?? preset?.id}`}
          onPress={() => void openModelEditor(item, preset)} />
      </Row>
      <Row>
        <Btn compact icon="settings" label="SETTINGS" testID={`obstacle-defaults-${item?.id ?? preset?.id}`}
          onPress={() => void openDefaults(item, preset)} />
        <Btn compact icon="copy" label="COPY" testID={`obstacle-copy-${item?.id ?? preset?.id}`}
          onPress={() => void copyObstacle(item, preset)} />
        <Btn compact icon={isHidden ? 'rotate-ccw' : 'trash-2'} danger={!isHidden}
          label={isHidden ? 'RESTORE' : 'DELETE'}
          onPress={isHidden ? onRestore : onDelete} />
      </Row>
    </View>
  );

  return (
    <>
      <Modal visible={props.visible && !editingItem && !editingModelItem && !newObstaclePrompt}
      transparent={!props.fullScreen} presentationStyle={props.fullScreen ? 'fullScreen' : 'overFullScreen'}
      animationType={props.fullScreen ? 'slide' : 'fade'} onRequestClose={closeLibrary}>
      <View style={{
        flex: 1,
        justifyContent: props.fullScreen ? 'flex-start' : 'center',
        alignItems: props.fullScreen ? 'stretch' : 'center',
        padding: props.fullScreen ? 0 : 16,
        paddingTop: props.fullScreen ? insets.top : 16,
        paddingBottom: props.fullScreen ? insets.bottom : 16,
        backgroundColor: props.fullScreen ? colors.background : 'rgba(0,0,0,0.72)',
      }}>
        <View style={{
          width: '100%',
          maxWidth: props.fullScreen ? undefined : 520,
          maxHeight: props.fullScreen ? undefined : '88%',
          flex: props.fullScreen ? 1 : undefined,
          borderWidth: props.fullScreen ? 0 : 1,
          borderColor: colors.border,
          borderRadius: props.fullScreen ? 0 : 14,
          backgroundColor: colors.card,
          overflow: 'hidden',
        }}>
          <View style={{ paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ flex: 1, color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1.2 }}>
              {props.fullScreen ? 'PROPS / BUILDINGS LIBRARY' : 'BUILDINGS / PROPS / OBSTACLES'}
            </Text>
            <Btn compact icon="x" label="CLOSE" onPress={closeLibrary} />
          </View>
          <ScrollView style={props.fullScreen ? { flex: 1 } : undefined}
            contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: props.fullScreen ? 24 : 12 }}>
            <Note>Buildings, textures, and 3D models are shared across this campaign’s maps. Hiding a used item keeps it available to existing placements.</Note>
            <Row>
              <Btn icon="plus" label="NEW OBSTACLE" testID="obstacle-library-new"
                onPress={() => { setMessage(''); setNewObstaclePrompt(true); }} />
              <Btn icon="home" label="NEW BUILDING" testID="building-library-new"
                onPress={() => {
                  setMessage('');
                  openBuildingWorkshop({
                    item: newBuildingDefaults(),
                    availableProps: props.library.items,
                    onSave: saveLibraryItem,
                    onReturn: closeLibrary,
                  });
                }} />
              {fo3Active ? (
                <Btn icon="download" label="IMPORT GAME BUILDING / OBJECT" testID="fo3-object-import"
                  onPress={() => { setMessage(''); setFo3BrowserOpen(true); }} />
              ) : null}
              {props.library.removedPresetIds.length ? (
                <Btn compact icon="rotate-ccw" label="RESTORE PREMADE" onPress={() => {
                  props.updateLibrary(current => ({ ...current, removedPresetIds: [] }));
                  setMessage('');
                }} />
              ) : null}
            </Row>
            <Note>
              Obstacle image budget: {(libraryBytes / 1e6).toFixed(1)} / {(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB
              · {(Math.max(0, MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS - libraryBytes) / 1e6).toFixed(1)} MB remaining
            </Note>
            {libraryBytes >= MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS * 0.8 ? (
              <Note tone="warn">Obstacle media is nearing its campaign limit. Large campaign files can take longer to download and load.</Note>
            ) : null}

            {props.library.items.filter(item => !presetIds.has(item.id)).map(item => (
              <View key={item.id} style={{ gap: 6, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 9 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                  {item.imageDataUri || item.building?.walls.south.textureDataUri || item.modelPreviewDataUri ? (
                    <Image source={{ uri: item.imageDataUri ?? item.building?.walls.south.textureDataUri ?? item.modelPreviewDataUri }} resizeMode="contain"
                      style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background }} />
                  ) : (
                    <View style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background,
                      alignItems: 'center', justifyContent: 'center' }}>
                      <Feather name={item.modelDataUri ? 'box' : 'image'} size={21} color={colors.primary} />
                    </View>
                  )}
                  <TextInput
                    value={item.name}
                    onChangeText={name => rename(item.id, name)}
                    accessibilityLabel={`Obstacle library name ${item.name}`}
                    style={{ flex: 1, minWidth: 0, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 7, padding: 7, backgroundColor: colors.background }}
                  />
                </View>
                {hiddenCustom.has(item.id) && usedItemIds.has(item.id)
                  ? <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Still used on a map</Text>
                  : null}
                {obstacleActions(item, undefined, hiddenCustom.has(item.id),
                  () => removeCustom(item.id), () => restoreCustom(item.id))}
              </View>
            ))}

            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>PREMADE OBSTACLES</Text>
            {DEFAULT_OBSTACLE_PRESETS.map(preset => {
              const item = props.library.items.find(entry => entry.id === preset.id);
              const thumbnail = item?.imageDataUri ?? item?.modelPreviewDataUri;
              return (
                <View key={preset.id} style={{ gap: 6, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 9, opacity: hidden.has(preset.id) ? 0.55 : 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <Image source={thumbnail ? { uri: thumbnail } : preset.image} resizeMode="contain"
                      style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background }} />
                    <Text style={{ flex: 1, color: colors.text, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{preset.name}</Text>
                  </View>
                  {obstacleActions(item, preset, hidden.has(preset.id),
                    () => removePreset(preset.id),
                    () => props.updateLibrary(current => ({
                      ...current, removedPresetIds: current.removedPresetIds.filter(id => id !== preset.id),
                    })))}
                </View>
              );
            })}
            {message ? <Note tone="error">{message}</Note> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
    {editingItem ? (
      <ObstacleLibraryItemEditor
        item={editingItem}
        grid={props.grid}
        metersPerCell={props.metersPerCell}
        onClose={() => setEditingItem(null)}
        onSave={saveDefaults}
        fullScreen={props.fullScreen}
        onOpenBuildingEditor={draft => {
          setEditingItem(null);
          openBuildingWorkshop({
            item: draft,
            availableProps: props.library.items,
            onSave: saveLibraryItem,
            onReturn: closeLibrary,
          });
        }}
      />
    ) : null}
    {editingModelItem ? (
      <ObstacleLibraryModelEditor
        item={editingModelItem}
        grid={props.grid}
        metersPerCell={props.metersPerCell}
        onClose={() => setEditingModelItem(null)}
        onSave={saveModelItem}
        fullScreen={props.fullScreen}
      />
    ) : null}
    <Modal
      visible={props.visible && newObstaclePrompt}
      transparent
      animationType="fade"
      onRequestClose={() => setNewObstaclePrompt(false)}
    >
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.72)' }}>
        <View style={{ width: '100%', maxWidth: 420, padding: 14, gap: 10, borderWidth: 1,
          borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card }}>
          <Text style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1.2 }}>
            NEW OBSTACLE
          </Text>
          <Note>Start with an image or an STL 3D object. You can add the other asset later.</Note>
          <Btn icon="image" label="UPLOAD IMAGE" testID="obstacle-new-image"
            onPress={() => { setNewObstaclePrompt(false); void uploadImage(); }} />
          <Btn icon="box" label="UPLOAD 3D FILE (GLB / STL)" testID="obstacle-new-model"
            onPress={() => { setNewObstaclePrompt(false); void createObstacleFromModel(); }} />
          <Btn label="CANCEL" onPress={() => setNewObstaclePrompt(false)} />
        </View>
      </View>
    </Modal>
    <Fo3ObjectBrowser
      visible={fo3BrowserOpen}
      metersPerCell={props.metersPerCell}
      onImport={item => {
        const imported = { ...item, id: `obslib-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
        const error = saveLibraryItem(imported);
        if (!error) setEditingItem(imported);
        return error;
      }}
      onClose={() => setFo3BrowserOpen(false)}
    />
    </>
  );
}
