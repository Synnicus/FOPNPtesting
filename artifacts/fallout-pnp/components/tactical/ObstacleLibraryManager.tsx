import React, { useState } from 'react';
import { Image, Modal, ScrollView, View } from 'react-native';
import { Asset } from 'expo-asset';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  createTacticalBoard, MAX_OBSTACLE_IMAGE_LENGTH, MAX_OBSTACLE_LIBRARY_ITEMS, MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS,
  isObstacleImage,
  type ObstacleLibrary, type ObstacleLibraryItem,
} from '@/data/tacticalBoard';
import { translateText } from '@/data/localization';
import { Btn, Note, Row } from './ui';
import { pickBoardImage, readBoardAssetBase64 } from './boardAssets';
import { pickBoardModel } from './modelAssetPicker';

export const DEFAULT_OBSTACLE_PRESETS = [
  { id: 'preset-cracked-boulder', name: 'Cracked boulder', image: require('../../assets/images/obstacle-rock-boulder.png'), width: 2, length: 2 },
  { id: 'preset-rock-formation', name: 'Rock formation', image: require('../../assets/images/obstacle-rock-formation.png'), width: 3, length: 2 },
  { id: 'preset-junk-pile', name: 'Junk pile', image: require('../../assets/images/obstacle-junk-pile.png'), width: 2, length: 2 },
  { id: 'preset-junk-fence', name: 'Junk fence', image: require('../../assets/images/obstacle-junk-fence.png'), width: 4, length: 1 },
] as const;

export type ObstaclePreset = typeof DEFAULT_OBSTACLE_PRESETS[number];

export async function materializeObstaclePreset(preset: ObstaclePreset): Promise<ObstacleLibraryItem> {
  const asset = Asset.fromModule(preset.image);
  await asset.downloadAsync();
  const base64 = await readBoardAssetBase64(asset.localUri ?? asset.uri);
  return {
    id: preset.id,
    name: preset.name,
    imageDataUri: `data:image/png;base64,${base64}`,
    width: preset.width,
    length: preset.length,
  };
}

export function ObstacleLibraryManager(props: {
  visible: boolean;
  library: ObstacleLibrary;
  referencedItemIds: ReadonlySet<string>;
  updateLibrary: (update: (library: ObstacleLibrary) => ObstacleLibrary) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [message, setMessage] = useState('');
  const hidden = new Set(props.library.removedPresetIds);
  const hiddenCustom = new Set(props.library.removedItemIds ?? []);
  const presetIds = new Set<string>(DEFAULT_OBSTACLE_PRESETS.map(preset => preset.id));
  const libraryBytes = props.library.items.reduce((total, item) =>
    total + item.imageDataUri.length + (item.modelDataUri?.length ?? 0), 0);
  const usedItemIds = props.referencedItemIds;

  const upload = async () => {
    try {
      if (props.library.items.length >= MAX_OBSTACLE_LIBRARY_ITEMS) {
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
      const item: ObstacleLibraryItem = {
        id: `obslib-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: (result.name || translateText('Obstacle')).slice(0, 60),
        imageDataUri: result.uri,
        width: 2,
        length: 2,
      };
      if (libraryBytes + item.imageDataUri.length > MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS) {
        setMessage(`The obstacle media budget (${(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB total) would be exceeded. Remove an unused item or choose a smaller file.`);
        return;
      }
      props.updateLibrary(current => ({ ...current, items: [...current.items, item] }));
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload this obstacle image.');
    }
  };

  const uploadModel = async (item: ObstacleLibraryItem | undefined, preset?: ObstaclePreset) => {
    try {
      const result = await pickBoardModel(['stl']);
      if (!result) return;
      if ('error' in result) { setMessage(result.error); return; }
      const baseItem = item ?? (preset ? await materializeObstaclePreset(preset) : undefined);
      if (!baseItem) { setMessage('Could not load the obstacle library item.'); return; }
      const nextTotal = libraryBytes - (item?.modelDataUri?.length ?? 0)
        + (item ? 0 : baseItem.imageDataUri.length) + result.model.uri.length;
      if (!item && props.library.items.length >= MAX_OBSTACLE_LIBRARY_ITEMS) {
        setMessage(`The obstacle library holds up to ${MAX_OBSTACLE_LIBRARY_ITEMS} items.`);
        return;
      }
      if (nextTotal > MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS) {
        setMessage(`The obstacle media budget (${(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB total) would be exceeded. Remove an unused item or choose a smaller file.`);
        return;
      }
      const updatedItem: ObstacleLibraryItem = {
        ...baseItem,
        modelDataUri: result.model.uri,
        modelFormat: 'stl',
        modelName: result.model.name,
      };
      props.updateLibrary(current => ({
        ...current,
        items: current.items.some(existing => existing.id === updatedItem.id)
          ? current.items.map(existing => existing.id === updatedItem.id ? updatedItem : existing)
          : [...current.items, updatedItem],
      }));
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add this STL model.');
    }
  };

  const removeModel = (id: string) => {
    props.updateLibrary(current => ({
      ...current,
      items: current.items.map(item => {
        if (item.id !== id) return item;
        const { modelDataUri: _modelDataUri, modelFormat: _modelFormat, modelName: _modelName, ...withoutModel } = item;
        return withoutModel;
      }),
    }));
    setMessage('');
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

  const modelControls = (item: ObstacleLibraryItem | undefined, preset?: ObstaclePreset) => (
    <Row>
      <Btn compact icon="box"
        label={item?.modelName ? 'REPLACE STL' : 'ADD STL'}
        onPress={() => void uploadModel(item, preset)} />
      {item?.modelDataUri ? (
        <Btn compact icon="trash-2" danger label="REMOVE STL" onPress={() => removeModel(item.id)} />
      ) : null}
    </Row>
  );

  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onClose}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.72)' }}>
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '88%', borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.card, overflow: 'hidden' }}>
          <View style={{ paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ flex: 1, color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1.2 }}>OBSTACLE LIBRARY</Text>
            <Btn compact icon="x" label="CLOSE" onPress={props.onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }}>
            <Note>Obstacle artwork and STL models are shared across this campaign’s maps. Hiding a used item keeps it available to existing placements.</Note>
            <Row>
              <Btn icon="plus" label="UPLOAD IMAGE" onPress={() => void upload()} />
              {props.library.removedPresetIds.length ? (
                <Btn compact icon="rotate-ccw" label="RESTORE PREMADE" onPress={() => {
                  props.updateLibrary(current => ({ ...current, removedPresetIds: [] }));
                  setMessage('');
                }} />
              ) : null}
            </Row>
            <Note>
              Obstacle media: {(libraryBytes / 1e6).toFixed(1)} / {(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB
              · {(Math.max(0, MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS - libraryBytes) / 1e6).toFixed(1)} MB remaining
            </Note>
            {libraryBytes >= MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS * 0.8 ? (
              <Note tone="warn">Obstacle media is nearing its campaign limit. Portable campaign files still have a 96 MiB total size limit.</Note>
            ) : null}

            {props.library.items.filter(item => !presetIds.has(item.id)).map(item => (
              <View key={item.id} style={{ gap: 6, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 9 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                  <Image source={{ uri: item.imageDataUri }} resizeMode="contain" style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background }} />
                  <TextInput
                    value={item.name}
                    onChangeText={name => rename(item.id, name)}
                    accessibilityLabel={`Obstacle library name ${item.name}`}
                    style={{ flex: 1, minWidth: 0, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 7, padding: 7, backgroundColor: colors.background }}
                  />
                  {hiddenCustom.has(item.id)
                    ? <Btn compact icon="rotate-ccw" label="RESTORE" onPress={() => restoreCustom(item.id)} />
                    : <Btn compact icon="trash-2" danger label={usedItemIds.has(item.id) ? 'HIDE' : 'DELETE'} onPress={() => removeCustom(item.id)} />}
                </View>
                {hiddenCustom.has(item.id) && usedItemIds.has(item.id)
                  ? <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Still used on a map</Text>
                  : null}
                {modelControls(item)}
              </View>
            ))}

            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>PREMADE OBSTACLES</Text>
            {DEFAULT_OBSTACLE_PRESETS.map(preset => {
              const item = props.library.items.find(entry => entry.id === preset.id);
              return (
                <View key={preset.id} style={{ gap: 6, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 9, opacity: hidden.has(preset.id) ? 0.55 : 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <Image source={preset.image} resizeMode="contain" style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background }} />
                    <Text style={{ flex: 1, color: colors.text, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{preset.name}</Text>
                    {hidden.has(preset.id)
                      ? <Btn compact icon="rotate-ccw" label="RESTORE" onPress={() => props.updateLibrary(current => ({
                        ...current, removedPresetIds: current.removedPresetIds.filter(id => id !== preset.id),
                      }))} />
                      : <Btn compact icon="trash-2" danger label="REMOVE" onPress={() => removePreset(preset.id)} />}
                  </View>
                  {modelControls(item, preset)}
                </View>
              );
            })}
            {message ? <Note tone="error">{message}</Note> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
