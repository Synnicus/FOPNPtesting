import React, { useState } from 'react';
import { View } from 'react-native';
import {
  obstacleLocalOffsetAtCell, obstacleOccupiedCells,
  type BoardObstacle, type ObstacleLibrary, type ObstacleLibraryItem, type TacticalBoard,
} from '@/data/tacticalBoard';
import { Btn, Label, Note, Row, Section, Stepper } from './ui';
import { DEFAULT_OBSTACLE_PRESETS, materializeObstaclePreset, ObstacleLibraryManager } from './ObstacleLibraryManager';
import { tr } from './i18n';

export default function ObstaclePanel(props: {
  board: TacticalBoard;
  update: (fn: (board: TacticalBoard) => TacticalBoard) => void;
  obstacleId: string | null;
  onObstacle: (id: string | null) => void;
  library: ObstacleLibrary;
  updateLibrary: (update: (library: ObstacleLibrary) => ObstacleLibrary) => void;
  pendingPlacement: ObstacleLibraryItem | null;
  onBeginPlacement: (item: ObstacleLibraryItem) => void;
  onCancelPlacement: () => void;
  editorEnabled: boolean;
  onToggleEditor: () => void;
  editingFootprint: boolean;
  onFootprintEditChange: (enabled: boolean) => void;
}) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [message, setMessage] = useState('');
  const { board } = props;
  const obstacle = board.obstacles.find(item => item.id === props.obstacleId);
  const availablePresets = DEFAULT_OBSTACLE_PRESETS.filter(item => !props.library.removedPresetIds.includes(item.id));
  const patchObstacle = (patch: Partial<BoardObstacle>) => props.update(current => ({
    ...current,
    obstacles: current.obstacles.map(item => item.id === props.obstacleId ? { ...item, ...patch } : item),
  }));

  const choosePreset = async (preset: typeof DEFAULT_OBSTACLE_PRESETS[number]) => {
    try {
      const item = await materializeObstaclePreset(preset);
      props.onBeginPlacement(item);
      setMessage('');
    } catch {
      setMessage('Could not load this premade obstacle image.');
    }
  };

  const editCells = () => {
    if (!obstacle) return;
    if (props.editingFootprint) {
      props.onFootprintEditChange(false);
      return;
    }
    if (!obstacle.occupiedCells) {
      const localCells = obstacleOccupiedCells(obstacle, board.grid)
        .map(cell => obstacleLocalOffsetAtCell(obstacle, cell, board.grid));
      const uniqueCells = localCells.filter((cell, index) =>
        localCells.findIndex(other => other.q === cell.q && other.r === cell.r) === index);
      patchObstacle({ occupiedCells: uniqueCells.length ? uniqueCells : [{ q: 0, r: 0 }] });
    }
    props.onFootprintEditChange(true);
  };

  return (
    <>
      <Section title="OBSTACLES">
        <Note>Choose an obstacle below, then tap a hex on the map to place it. Placed obstacles and edits save with the current map.</Note>
        <Row>
          <Btn icon="book-open" label="OBSTACLE LIBRARY" testID="obstacle-library-open" onPress={() => setLibraryOpen(true)} />
          <Btn icon="edit-3" label="OBSTACLE EDITOR" active={props.editorEnabled}
            testID="obstacle-editor-toggle" onPress={props.onToggleEditor} />
        </Row>

        <Label>AVAILABLE OBSTACLES</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {availablePresets.map(preset => (
            <Btn key={preset.id} compact icon="image" label={preset.name}
              active={props.pendingPlacement?.id === preset.id}
              testID={`obstacle-place-${preset.id}`}
              onPress={() => void choosePreset(preset)} />
          ))}
          {props.library.items.map(item => (
            <Btn key={item.id} compact icon="image" label={item.name}
              active={props.pendingPlacement?.id === item.id}
              testID={`obstacle-place-${item.id}`}
              onPress={() => { props.onBeginPlacement(item); setMessage(''); }} />
          ))}
        </View>
        {props.pendingPlacement ? (
          <View style={{ gap: 6 }}>
            <Note>Tap a map hex to place {props.pendingPlacement.name}. Drag on the map to pan; placement happens on a tap.</Note>
            <Btn compact icon="x" label="CANCEL PLACEMENT" onPress={props.onCancelPlacement} />
          </View>
        ) : null}
        {!availablePresets.length && !props.library.items.length
          ? <Note>No obstacle artwork is available. Open the library to restore premade art or upload an image.</Note>
          : null}

        {props.editorEnabled ? (
          <Note tone="warn">
            {props.editingFootprint
              ? 'Footprint editing is on: tap map hexes to add or remove affected cells.'
              : obstacle
                ? 'Drag the selected obstacle on the map to move it. Use the controls below to edit it.'
                : 'Tap an obstacle on the map to select it. Drag it to move it.'}
          </Note>
        ) : null}

        {obstacle && props.editorEnabled ? (
          <Section title={`EDIT ${obstacle.name.toUpperCase()}`}>
            <Row>
              <Btn compact icon={obstacle.blocksMovement ? 'check-square' : 'square'} label="BLOCK MOVEMENT"
                active={obstacle.blocksMovement === true}
                onPress={() => patchObstacle({ blocksMovement: !obstacle.blocksMovement })} />
              <Btn compact icon={obstacle.blocksSight ? 'check-square' : 'square'} label="BLOCK LINE OF SIGHT"
                active={obstacle.blocksSight === true}
                onPress={() => patchObstacle({ blocksSight: !obstacle.blocksSight })} />
            </Row>
            <Row>
              <Btn compact icon={obstacle.providesCover ? 'check-square' : 'square'} label="COUNTS AS COVER"
                active={obstacle.providesCover === true}
                onPress={() => patchObstacle({ providesCover: !obstacle.providesCover })} />
              <Btn compact icon={obstacle.difficultTerrain ? 'check-square' : 'square'} label="DIFFICULT TERRAIN"
                active={obstacle.difficultTerrain === true}
                onPress={() => patchObstacle({ difficultTerrain: !obstacle.difficultTerrain })} />
            </Row>
            {obstacle.providesCover ? <Note>Marked cover is reported to the calculator; adjust the existing cover penalty there when appropriate.</Note> : null}
            <Row>
              <Stepper label="WIDTH" value={obstacle.width} min={1} max={20} onChange={width => patchObstacle({ width })} />
              <Stepper label="LENGTH" value={obstacle.length} min={1} max={20} onChange={length => patchObstacle({ length })} />
              <Stepper label="ROTATE" value={obstacle.facing} min={-3600} max={3600} step={15} onChange={facing => patchObstacle({ facing })} />
            </Row>
            <Row>
              <Stepper label="HEIGHT (M)" value={obstacle.height ?? 2} min={0} max={100} step={0.25} onChange={height => patchObstacle({ height })} />
              <Stepper label="ELEVATION (M)" value={obstacle.elevation ?? 0} min={-100} max={100} step={0.25} onChange={elevation => patchObstacle({ elevation })} />
            </Row>
            <Note>{tr('Sight checks use a 1.5 m eye height. Obstacle height is measured upward from its elevation; artwork does not set either value.')}</Note>
            <Row>
              <Btn compact icon={props.editingFootprint ? 'check' : 'grid'}
                label={props.editingFootprint ? 'DONE EDITING HEXES' : 'EDIT AFFECTED HEXES'}
                active={props.editingFootprint} testID="obstacle-footprint-edit-toggle" onPress={editCells} />
            </Row>
            {obstacle.occupiedCells ? (
              <Note>
                Affected hexes: {obstacleOccupiedCells(obstacle, board.grid).map(cell => `${cell.q},${cell.r}`).join(' · ')}
                {obstacle.occupiedCells.length === 1 ? ' — keep at least one hex affected.' : ''}
              </Note>
            ) : null}
            <Row>
              <Btn compact icon="trash-2" danger label={tr('DELETE')} testID="obstacle-delete-instance" onPress={() => {
                props.update(current => ({ ...current, obstacles: current.obstacles.filter(item => item.id !== obstacle.id) }));
                props.onObstacle(null);
                props.onFootprintEditChange(false);
              }} />
            </Row>
          </Section>
        ) : null}
        {message ? <Note tone="error">{message}</Note> : null}
      </Section>

      <ObstacleLibraryManager
        visible={libraryOpen}
        library={props.library}
        updateLibrary={props.updateLibrary}
        onClose={() => setLibraryOpen(false)}
      />
    </>
  );
}
