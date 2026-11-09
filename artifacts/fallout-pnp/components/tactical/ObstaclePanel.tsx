import React, { useState } from 'react';
import { View } from 'react-native';
import { type ObstacleLibrary, type ObstacleLibraryItem, type TacticalBoard } from '@/data/tacticalBoard';
import { Btn, Label, Note, Row, Section } from './ui';
import {
  DEFAULT_OBSTACLE_PRESETS,
  materializeObstaclePreset,
  ObstacleLibraryManager,
  withPremadeObstacleDefaults,
} from './ObstacleLibraryManager';
import { tr } from './i18n';

export default function ObstaclePanel(props: {
  board: TacticalBoard;
  update: (fn: (board: TacticalBoard) => TacticalBoard) => void;
  library: ObstacleLibrary;
  referencedItemIds: ReadonlySet<string>;
  updateLibrary: (update: (library: ObstacleLibrary) => ObstacleLibrary) => void;
  pendingPlacement: ObstacleLibraryItem | null;
  onBeginPlacement: (item: ObstacleLibraryItem) => void;
  onCancelPlacement: () => void;
  menuVisible: boolean;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [message, setMessage] = useState('');
  const { board } = props;
  const removedItems = new Set(props.library.removedItemIds ?? []);
  const availablePresets = DEFAULT_OBSTACLE_PRESETS.filter(item => !props.library.removedPresetIds.includes(item.id));
  const availableItems = props.library.items.filter(item =>
    !removedItems.has(item.id) && !DEFAULT_OBSTACLE_PRESETS.some(preset => preset.id === item.id));
  const choosePreset = async (preset: typeof DEFAULT_OBSTACLE_PRESETS[number]) => {
    try {
      const existingItem = props.library.items.find(candidate => candidate.id === preset.id);
      const rawItem = existingItem ?? await materializeObstaclePreset(preset);
      const item = withPremadeObstacleDefaults(rawItem);
      if (item !== existingItem) {
        props.updateLibrary(current => ({
          ...current,
          items: current.items.some(candidate => candidate.id === item.id)
            ? current.items.map(candidate => candidate.id === item.id ? item : candidate)
            : [...current.items, item],
        }));
      }
      props.onBeginPlacement(item);
      setMessage('');
    } catch {
      setMessage('Could not load this premade obstacle image.');
    }
  };

  return (
    <>
      {props.menuVisible ? <Section title="BUILDINGS / PROPS / OBSTACLES">
        <Note>Choose a building, prop, or obstacle, then tap the map to place it. For vertical walls, tap near the edge they should follow.</Note>
        <Btn icon="book-open" label="BUILDING & OBSTACLE LIBRARY" testID="obstacle-library-open" onPress={() => setLibraryOpen(true)} />

        <Label>AVAILABLE OBSTACLES</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {availablePresets.map(preset => (
            <Btn key={preset.id} compact icon={'displayMode' in preset && preset.displayMode === 'building' ? 'home' : 'image'} label={preset.name}
              active={props.pendingPlacement?.id === preset.id}
              testID={`obstacle-place-${preset.id}`}
              onPress={() => void choosePreset(preset)} />
          ))}
          {availableItems.map(item => (
            <Btn key={item.id} compact icon={item.displayMode === 'building' ? 'home' : item.imageDataUri ? 'image' : 'box'} label={item.name}
              active={props.pendingPlacement?.id === item.id}
              testID={`obstacle-place-${item.id}`}
              onPress={() => { props.onBeginPlacement(item); setMessage(''); }} />
          ))}
        </View>
        {props.pendingPlacement ? (
          <View style={{ gap: 6 }}>
            <Note>Tap the map to place {props.pendingPlacement.name}. Placement stays active until canceled; drag the map to pan.</Note>
            <Btn compact icon="x" label="CANCEL PLACEMENT" onPress={props.onCancelPlacement} />
          </View>
        ) : null}
        {!availablePresets.length && !props.library.items.length
          ? <Note>No map objects are available. Open the library to restore premade items or create a building, obstacle, image prop, or 3D model.</Note>
          : null}

        {message ? <Note tone="error">{message}</Note> : null}
      </Section> : null}

      <ObstacleLibraryManager
        visible={libraryOpen}
        library={props.library}
        grid={board.grid}
        metersPerCell={board.metersPerCell}
        referencedItemIds={props.referencedItemIds}
        updateLibrary={props.updateLibrary}
        onClose={() => setLibraryOpen(false)}
      />
    </>
  );
}
