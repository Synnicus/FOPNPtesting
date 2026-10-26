import React, { useState } from 'react';
import { Image, Modal, ScrollView, View } from 'react-native';
import { Asset } from 'expo-asset';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  createTacticalBoard, MAX_BOARD_TOTAL_ASSETS,
  type ObstacleLibrary, type ObstacleLibraryItem,
} from '@/data/tacticalBoard';
import { translateText } from '@/data/localization';
import { Btn, Note, Row } from './ui';
import { pickBoardImage, readBoardAssetBase64 } from './boardAssets';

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
  updateLibrary: (update: (library: ObstacleLibrary) => ObstacleLibrary) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [message, setMessage] = useState('');
  const hidden = new Set(props.library.removedPresetIds);
  const libraryBytes = props.library.items.reduce((total, item) => total + item.imageDataUri.length, 0);

  const upload = async () => {
    try {
      const result = await pickBoardImage(createTacticalBoard());
      if (!result) return;
      if ('error' in result) { setMessage(result.error); return; }
      const item: ObstacleLibraryItem = {
        id: `obslib-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: (result.name || translateText('Obstacle')).slice(0, 60),
        imageDataUri: result.uri,
        width: 2,
        length: 2,
      };
      if (libraryBytes + item.imageDataUri.length > MAX_BOARD_TOTAL_ASSETS) {
        setMessage('The obstacle library image budget would be exceeded. Delete an uploaded image or choose a smaller file.');
        return;
      }
      props.updateLibrary(current => ({ ...current, items: [...current.items, item] }));
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload this obstacle image.');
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

  const removeCustom = (id: string) => {
    props.updateLibrary(current => ({ ...current, items: current.items.filter(item => item.id !== id) }));
  };

  const removePreset = (id: string) => {
    props.updateLibrary(current => ({
      ...current,
      removedPresetIds: current.removedPresetIds.includes(id) ? current.removedPresetIds : [...current.removedPresetIds, id],
    }));
  };

  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onClose}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.72)' }}>
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '88%', borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.card, overflow: 'hidden' }}>
          <View style={{ paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ flex: 1, color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1.2 }}>OBSTACLE LIBRARY</Text>
            <Btn compact icon="x" label="CLOSE" onPress={props.onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }}>
            <Note>Obstacle artwork is shared across this campaign’s maps. Removing a library item does not remove obstacles already placed on a map.</Note>
            <Row>
              <Btn icon="plus" label="UPLOAD IMAGE" onPress={() => void upload()} />
              {props.library.removedPresetIds.length ? (
                <Btn compact icon="rotate-ccw" label="RESTORE PREMADE" onPress={() => {
                  props.updateLibrary(current => ({ ...current, removedPresetIds: [] }));
                  setMessage('');
                }} />
              ) : null}
            </Row>
            <Note>Uploaded artwork: {(libraryBytes / 1e6).toFixed(1)} / {(MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0)} MB</Note>

            {props.library.items.map(item => (
              <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 9 }}>
                <Image source={{ uri: item.imageDataUri }} resizeMode="contain" style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background }} />
                <TextInput
                  value={item.name}
                  onChangeText={name => rename(item.id, name)}
                  accessibilityLabel={`Obstacle library name ${item.name}`}
                  style={{ flex: 1, minWidth: 0, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 7, padding: 7, backgroundColor: colors.background }}
                />
                <Btn compact icon="trash-2" danger label="DELETE" onPress={() => removeCustom(item.id)} />
              </View>
            ))}

            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>PREMADE OBSTACLES</Text>
            {DEFAULT_OBSTACLE_PRESETS.map(preset => (
              <View key={preset.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 9, opacity: hidden.has(preset.id) ? 0.55 : 1 }}>
                <Image source={preset.image} resizeMode="contain" style={{ width: 56, height: 42, borderRadius: 5, backgroundColor: colors.background }} />
                <Text style={{ flex: 1, color: colors.text, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{preset.name}</Text>
                {hidden.has(preset.id)
                  ? <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Removed</Text>
                  : <Btn compact icon="trash-2" danger label="REMOVE" onPress={() => removePreset(preset.id)} />}
              </View>
            ))}
            {message ? <Note tone="error">{message}</Note> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
