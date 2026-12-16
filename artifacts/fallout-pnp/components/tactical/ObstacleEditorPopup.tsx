import React from 'react';
import { ScrollView, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import {
  DEFAULT_OBSTACLE_THICKNESS_METERS,
  DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  DEFAULT_OBSTACLE_HEIGHT_METERS,
  MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  MAX_OBSTACLE_THICKNESS_METERS,
  MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  MIN_OBSTACLE_THICKNESS_METERS,
  obstacleLocalOffsetAtCell,
  obstacleWallEdgeCount,
  obstacleOccupiedCells,
  resizeObstacleArtwork,
  type BoardObstacle,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import { useColors } from '@/hooks/useColors';
import { Btn, Note, Row, Stepper } from './ui';

export default function ObstacleEditorPopup(props: {
  visible: boolean;
  narrow: boolean;
  landscape: boolean;
  topOffset: number;
  rightOffset: number;
  bottomOffset: number;
  board: TacticalBoard;
  obstacle: BoardObstacle | null;
  update: (update: (board: TacticalBoard) => TacticalBoard) => void;
  onClose: () => void;
  moving: boolean;
  onMoveStart: () => void;
  onMoveCancel: () => void;
  editingFootprint: boolean;
  onFootprintEditChange: (editing: boolean) => void;
}) {
  const colors = useColors();
  const obstacle = props.obstacle;
  if (!props.visible || !obstacle) return null;

  const patchObstacle = (patch: Partial<BoardObstacle>) => props.update(current => ({
    ...current,
    obstacles: current.obstacles.map(item => item.id === obstacle.id ? { ...item, ...patch } : item),
  }));
  const resizeArtwork = (dimension: 'width' | 'length', value: number) => props.update(current => ({
    ...current,
    obstacles: current.obstacles.map(item => item.id === obstacle.id
      ? resizeObstacleArtwork(item, {
        width: dimension === 'width' ? value : item.width,
        length: dimension === 'length' ? value : item.length,
      })
      : item),
  }));

  const toggleFootprintEdit = () => {
    if (props.editingFootprint) {
      props.onFootprintEditChange(false);
      return;
    }
    if (!obstacle.occupiedCells) {
      const localCells = obstacleOccupiedCells(obstacle, props.board.grid)
        .map(cell => obstacleLocalOffsetAtCell(obstacle, cell, props.board.grid));
      const uniqueCells = localCells.filter((cell, index) =>
        localCells.findIndex(other => other.q === cell.q && other.r === cell.r) === index);
      patchObstacle({ occupiedCells: uniqueCells.length ? uniqueCells : [{ q: 0, r: 0 }] });
    }
    props.onFootprintEditChange(true);
    props.onMoveCancel();
  };

  return (
    <View
      pointerEvents="box-none"
      testID="obstacle-editor-overlay"
      style={{
        position: 'absolute',
        top: props.topOffset,
        left: 8,
        right: props.rightOffset,
        bottom: props.bottomOffset,
        alignItems: 'center',
        justifyContent: 'flex-end',
        zIndex: 55,
        elevation: 30,
      }}
    >
      <View
        pointerEvents="auto"
        testID="obstacle-editor-popup"
        style={{
          width: props.narrow ? '100%' : props.landscape ? 340 : 360,
          maxWidth: '100%',
          maxHeight: '100%',
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 10,
          backgroundColor: colors.background,
          overflow: 'hidden',
          elevation: 8,
        }}
      >
        <ScrollView
          testID="obstacle-editor-scroll"
          style={{ flexShrink: 1 }}
          contentContainerStyle={{
            padding: props.landscape ? 7 : 10,
            gap: props.landscape ? 5 : 8,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text numberOfLines={1} testID="obstacle-editor-title"
              style={{ color: colors.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1, flex: 1 }}>
              EDIT {obstacle.name.toUpperCase()}
            </Text>
            <Btn compact icon="x" a11y="Close obstacle editor" testID="obstacle-editor-close" label=""
              onPress={props.onClose} />
          </View>

          {props.moving ? (
            <View style={{ gap: 6 }}>
              <Note tone="warn">Tap a hex to move this obstacle. Drag or pinch the map to pan or zoom without moving it.</Note>
              <Btn compact icon="x" label="CANCEL MOVE" testID="obstacle-move-cancel" onPress={props.onMoveCancel} />
            </View>
          ) : (
            <Btn compact icon="move" label="MOVE ON MAP" testID="obstacle-move-start" onPress={props.onMoveStart} />
          )}

          {obstacle.collisionEnabled !== undefined ? (
            <Row>
              <Btn compact icon={obstacle.collisionEnabled ? 'check-square' : 'square'} label="COLLISION"
                testID="obstacle-collision-enabled"
                active={obstacle.collisionEnabled === true}
                onPress={() => {
                  const enabled = !obstacle.collisionEnabled;
                  patchObstacle({ collisionEnabled: enabled, blocksMovement: enabled, blocksSight: enabled });
                }} />
            </Row>
          ) : null}
          <Row>
            <Btn compact icon={obstacle.blocksMovement ? 'check-square' : 'square'} label="BLOCK MOVEMENT"
              testID="obstacle-rule-blocks-movement"
              active={obstacle.blocksMovement === true}
              onPress={() => patchObstacle({ blocksMovement: !obstacle.blocksMovement })} />
            <Btn compact icon={obstacle.blocksSight ? 'check-square' : 'square'} label="BLOCK LINE OF SIGHT"
              testID="obstacle-rule-blocks-sight"
              active={obstacle.blocksSight === true}
              onPress={() => patchObstacle({ blocksSight: !obstacle.blocksSight })} />
          </Row>
          <Row>
            <Btn compact icon={obstacle.providesCover ? 'check-square' : 'square'} label="COUNTS AS COVER"
              testID="obstacle-rule-provides-cover"
              active={obstacle.providesCover === true}
              onPress={() => patchObstacle({ providesCover: !obstacle.providesCover })} />
            <Btn compact icon={obstacle.difficultTerrain ? 'check-square' : 'square'} label="DIFFICULT TERRAIN"
              testID="obstacle-rule-difficult-terrain"
              active={obstacle.difficultTerrain === true}
              onPress={() => patchObstacle({ difficultTerrain: !obstacle.difficultTerrain })} />
          </Row>
          {obstacle.providesCover
            ? <Note>Marked cover is reported to the calculator; adjust the existing cover penalty there when appropriate.</Note>
            : null}

          {obstacle.displayMode === 'vertical' ? (
            <>
              <Row>
                <Stepper label="WALL EDGE" value={obstacle.wallEdge ?? 0} min={0}
                  max={obstacleWallEdgeCount(props.board.grid) - 1} step={1}
                  fmt={value => `Edge ${Math.round(value) + 1}`}
                  testIDPrefix="obstacle-wall-edge"
                  onChange={wallEdge => patchObstacle({ wallEdge })} />
                <Stepper label="3D THICKNESS (M)" value={obstacle.thickness ?? DEFAULT_OBSTACLE_THICKNESS_METERS}
                  min={MIN_OBSTACLE_THICKNESS_METERS} max={MAX_OBSTACLE_THICKNESS_METERS} step={0.025}
                  testIDPrefix="obstacle-wall-thickness" fmt={value => `${Number(value.toFixed(3))}`}
                  onChange={thickness => patchObstacle({ thickness })} />
              </Row>
              <Note>One wall segment sits on the selected edge. Its height follows the artwork proportions; either neighboring cell remains open.</Note>
            </>
          ) : (
            <>
              <Row>
                <Stepper label="WIDTH" value={obstacle.width} min={1} max={20}
                  testIDPrefix="obstacle-width" onChange={width => resizeArtwork('width', width)} />
                <Stepper label="LENGTH" value={obstacle.length} min={1} max={20}
                  testIDPrefix="obstacle-length" onChange={length => resizeArtwork('length', length)} />
                <Stepper label="ROTATE" value={obstacle.facing} min={-3600} max={3600} step={15}
                  onChange={facing => patchObstacle({ facing })} />
              </Row>
              <Note>Width and length change the artwork only. Use “Edit Affected Hexes” to change which hexes the obstacle affects.</Note>
            </>
          )}
          <Row>
            {obstacle.displayMode === 'vertical' ? null : (
              <Stepper label="HEIGHT (M)" value={obstacle.height ?? DEFAULT_OBSTACLE_HEIGHT_METERS} min={0} max={100} step={0.25}
                onChange={height => patchObstacle({ height })} />
            )}
            <Stepper label="ELEVATION (M)" value={obstacle.elevation ?? 0} min={-100} max={100} step={0.25}
              onChange={elevation => patchObstacle({ elevation })} />
          </Row>
          {obstacle.displayMode === 'vertical' ? null : (
            <>
              <Row>
                <Stepper label="3D DISPLAY HEIGHT (M)" value={obstacle.extrusionHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS}
                  min={MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS} max={MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS} step={0.1}
                  testIDPrefix="obstacle-display-height" fmt={value => `${Number(value.toFixed(3))}`}
                  onChange={extrusionHeight => patchObstacle({ extrusionHeight, height: extrusionHeight })} />
              </Row>
              <Note>Sight checks use a 1.5 m eye height. Changing 3D display height also updates support height; you can still fine-tune support separately.</Note>
            </>
          )}

          {obstacle.displayMode === 'vertical' ? (
            <Note>Movement is blocked only when a path crosses this edge; adjacent cells remain occupiable.</Note>
          ) : (
            <>
              <Row>
                <Btn compact icon={props.editingFootprint ? 'check' : 'grid'}
                  label={props.editingFootprint ? 'DONE EDITING HEXES' : 'EDIT AFFECTED HEXES'}
                  active={props.editingFootprint} testID="obstacle-footprint-edit-toggle" onPress={toggleFootprintEdit} />
              </Row>
              {props.editingFootprint ? <Note tone="warn">Tap map hexes to add or remove affected cells. The camera still pans and zooms with gestures.</Note> : null}
            </>
          )}
          {obstacle.displayMode !== 'vertical' && obstacle.occupiedCells ? (
            <Note>
              Affected hexes: {obstacleOccupiedCells(obstacle, props.board.grid).map(cell => `${cell.q},${cell.r}`).join(' · ')}
              {obstacle.occupiedCells.length === 1 ? ' — keep at least one hex affected.' : ''}
            </Note>
          ) : null}
          <Btn compact icon="trash-2" danger label="DELETE" testID="obstacle-delete-instance" onPress={() => {
            props.update(current => ({ ...current, obstacles: current.obstacles.filter(item => item.id !== obstacle.id) }));
            props.onMoveCancel();
            props.onFootprintEditChange(false);
            props.onClose();
          }} />
        </ScrollView>
      </View>
    </View>
  );
}
