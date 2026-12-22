import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, useWindowDimensions, View } from 'react-native';
import Svg, { Image as SvgImage, Path, Polygon } from 'react-native-svg';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as Touch,
} from '@/components/LocalizedText';
import {
  createTacticalBoard,
  createBuildingDefinition,
  DEFAULT_OBSTACLE_THICKNESS_METERS,
  DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  effectiveObstacleSupportHeight,
  MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  MAX_OBSTACLE_THICKNESS_METERS,
  MIN_OBSTACLE_THICKNESS_METERS,
  type BoardCell,
  type BoardGrid,
  type ObstacleLibrary,
  type ObstacleLibraryItem,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import { translateText } from '@/data/localization';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, Note, Row, Section, Stepper } from './ui';
import Board3DCanvas from './Board3DCanvas';

const PREVIEW_HEX_RADIUS = 6;
const MAX_DEFAULT_CELLS = 100;
const HEX_PREVIEW_ANCHOR: BoardCell = { q: 3, r: PREVIEW_HEX_RADIUS };
const SQUARE_PREVIEW_ANCHOR: BoardCell = { q: PREVIEW_HEX_RADIUS, r: PREVIEW_HEX_RADIUS };
function previewCells(grid: BoardGrid): BoardCell[] {
  const cells: BoardCell[] = [];
  for (let r = -PREVIEW_HEX_RADIUS; r <= PREVIEW_HEX_RADIUS; r++) {
    for (let q = -PREVIEW_HEX_RADIUS; q <= PREVIEW_HEX_RADIUS; q++) {
      if (grid === 'square' || Math.abs(q + r) <= PREVIEW_HEX_RADIUS) cells.push({ q, r });
    }
  }
  return cells;
}

function hexPolygon(cx: number, cy: number, radius: number): string {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (30 + 60 * index) * Math.PI / 180;
    return `${cx + radius * Math.cos(angle)},${cy + radius * Math.sin(angle)}`;
  }).join(' ');
}

function squarePolygon(cx: number, cy: number, size: number): string {
  const half = size / 2;
  return `${cx - half},${cy - half} ${cx + half},${cy - half} ${cx + half},${cy + half} ${cx - half},${cy + half}`;
}

export default function ObstacleLibraryItemEditor({
  item,
  grid,
  metersPerCell,
  onClose,
  onSave,
  onOpenBuildingEditor,
  fullScreen = false,
}: {
  item: ObstacleLibraryItem;
  grid: BoardGrid;
  metersPerCell: number;
  onClose: () => void;
  onSave: (item: ObstacleLibraryItem) => string | undefined;
  onOpenBuildingEditor?: (item: ObstacleLibraryItem) => void;
  fullScreen?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const previewAnchor = grid === 'hex' ? HEX_PREVIEW_ANCHOR : SQUARE_PREVIEW_ANCHOR;
  const [name, setName] = useState(item.name);
  const [displayMode, setDisplayMode] = useState<'flat' | 'vertical'>(item.displayMode === 'vertical' ? 'vertical' : 'flat');
  const [width, setWidth] = useState(item.width);
  const [length, setLength] = useState(item.length);
  const [thickness, setThickness] = useState(item.defaultThickness ?? DEFAULT_OBSTACLE_THICKNESS_METERS);
  const [visualHeight, setVisualHeight] = useState(
    item.defaultExtrusionHeight ?? item.defaultHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  );
  const [customSupportHeight, setCustomSupportHeight] = useState(item.customSupportHeight ?? false);
  const [supportHeight, setSupportHeight] = useState(
    item.defaultHeight ?? item.defaultExtrusionHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  );
  const [blocksMovement, setBlocksMovement] = useState(item.blocksMovement ?? false);
  const [blocksSight, setBlocksSight] = useState(item.blocksSight ?? false);
  const [climbable, setClimbable] = useState(item.climbable ?? false);
  const [providesCover, setProvidesCover] = useState(item.providesCover ?? false);
  const [difficultTerrain, setDifficultTerrain] = useState(item.difficultTerrain ?? false);
  const [occupiedCells, setOccupiedCells] = useState<BoardCell[]>(
    () => (item.occupiedCells ?? [{ q: 0, r: 0 }]).map(cell => ({ ...cell })),
  );
  const [message, setMessage] = useState('');
  const [previewError, setPreviewError] = useState('');
  const previewCenter = useRef<BoardCell>(previewAnchor);
  const cellsInPreview = useMemo(() => previewCells(grid), [grid]);
  const previewSize = Math.min(340, Math.max(250, screenWidth - 36));
  const maxDimension = Math.max(width, length, PREVIEW_HEX_RADIUS * 2 + 1);
  const cellSize = previewSize / maxDimension;
  const hexRadius = cellSize / Math.sqrt(3);
  const center = previewSize / 2;
  const supportHeightForPreview = effectiveObstacleSupportHeight(visualHeight, customSupportHeight, supportHeight);
  const previewObstacle = useMemo(() => ({
    id: 'obstacle-default-preview',
    name,
    libraryItemId: item.id,
    q: previewAnchor.q,
    r: previewAnchor.r,
    width,
    length,
    displayMode,
    thickness,
    wallEdge: 0,
    facing: 0,
    elevation: 0,
    height: supportHeightForPreview,
    extrusionHeight: visualHeight,
    occupiedCells: occupiedCells.map(cell => ({ ...cell })),
    blocksMovement,
    blocksSight,
    climbable,
    providesCover,
    difficultTerrain,
  }), [
    item.id,
    name,
    width,
    length,
    displayMode,
    thickness,
    supportHeightForPreview,
    visualHeight,
    occupiedCells,
    previewAnchor,
    blocksMovement,
    blocksSight,
    climbable,
    providesCover,
    difficultTerrain,
  ]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    grid,
    metersPerCell,
    columns: PREVIEW_HEX_RADIUS * 2 + 1,
    rows: PREVIEW_HEX_RADIUS * 2 + 1,
    backgroundDataUri: undefined,
    backgroundScale: 1,
    tokens: [],
    obstacles: [previewObstacle],
  }), [grid, metersPerCell, previewObstacle]);
  const previewLibrary = useMemo<ObstacleLibrary>(() => ({
    items: [item],
    removedPresetIds: [],
  }), [item]);
  const previewHeight = Math.min(270, Math.max(170, screenHeight * 0.3));
  const onPreviewFallback = useCallback((reason: string) => setPreviewError(reason), []);

  const toggleCell = (cell: BoardCell) => {
    const exists = occupiedCells.some(entry => entry.q === cell.q && entry.r === cell.r);
    if (exists) {
      if (occupiedCells.length === 1) {
        setMessage(grid === 'hex'
          ? 'At least one affected hex is required.'
          : 'At least one affected cell is required.');
        return;
      }
      setOccupiedCells(current => current.filter(entry => entry.q !== cell.q || entry.r !== cell.r));
    } else {
      if (occupiedCells.length >= MAX_DEFAULT_CELLS) {
        setMessage(grid === 'hex'
          ? `An obstacle can affect up to ${MAX_DEFAULT_CELLS} hexes.`
          : `An obstacle can affect up to ${MAX_DEFAULT_CELLS} cells.`);
        return;
      }
      setOccupiedCells(current => [...current, cell]);
    }
    setMessage('');
  };
  const save = () => {
    const error = onSave({
      ...item,
      name: name.trim().slice(0, 60) || item.name,
      width,
      length,
      displayMode,
      defaultThickness: thickness,
      defaultHeight: supportHeightForPreview,
      defaultExtrusionHeight: visualHeight,
      customSupportHeight,
      occupiedCells: occupiedCells.map(cell => ({ ...cell })),
      blocksMovement,
      blocksSight,
      climbable,
      providesCover,
      difficultTerrain,
    });
    if (error) {
      setMessage(error);
      return;
    }
    onClose();
  };
  const openBuildingEditor = () => {
    onOpenBuildingEditor?.({
      ...item,
      name: name.trim().slice(0, 60) || item.name,
      width,
      length,
      displayMode: 'building',
      defaultHeight: supportHeightForPreview,
      defaultExtrusionHeight: visualHeight,
      building: item.building ?? createBuildingDefinition(),
    });
  };

  return (
    <Modal visible transparent={!fullScreen}
      presentationStyle={fullScreen ? 'fullScreen' : 'overFullScreen'}
      animationType={fullScreen ? 'slide' : 'fade'} onRequestClose={onClose}>
      <View style={{
        flex: 1,
        alignItems: fullScreen ? 'stretch' : 'center',
        justifyContent: fullScreen ? 'flex-start' : 'center',
        padding: fullScreen ? 0 : 12,
        paddingTop: fullScreen ? insets.top : 12,
        paddingBottom: fullScreen ? insets.bottom : 12,
        backgroundColor: fullScreen ? colors.background : 'rgba(0,0,0,0.72)',
      }}>
        <View
          testID="obstacle-library-item-editor"
          style={{
            width: '100%',
            maxWidth: fullScreen ? undefined : 580,
            flex: fullScreen ? 1 : undefined,
            maxHeight: fullScreen ? undefined : '95%',
            borderWidth: fullScreen ? 0 : 1,
            borderColor: colors.border,
            borderRadius: fullScreen ? 0 : 12,
            backgroundColor: colors.background,
            overflow: 'hidden',
          }}
        >
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 14,
            paddingVertical: 11,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                OBSTACLE PREVIEW & DEFAULTS
              </Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11, marginTop: 3 }}>
                {item.name}
              </Text>
            </View>
            <Touch
              testID="obstacle-library-editor-close"
              accessibilityRole="button"
              accessibilityLabel="Close obstacle preview"
              onPress={onClose}
              style={{ padding: 6 }}
            >
              <Text style={{ color: colors.text, fontSize: 19 }}>×</Text>
            </Touch>
          </View>
          <ScrollView
            style={fullScreen ? { flex: 1 } : { maxHeight: Math.min(screenHeight * 0.82, 760) }}
            contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: fullScreen ? 24 : 12 }}
            keyboardShouldPersistTaps="handled"
          >
            <Section title="PLACEMENT PREVIEW">
              <View
                testID="obstacle-library-3d-preview"
                style={{
                  height: previewHeight,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  overflow: 'hidden',
                }}
              >
                <Board3DCanvas
                  board={previewBoard}
                  characters={[]}
                  obstacleLibrary={previewLibrary}
                  selectedId={null}
                  attackerId={null}
                  defenderId={null}
                  activeId={null}
                  selectedObstacleId={previewObstacle.id}
                  editingObstacleFootprint
                  initialFocusCell={previewObstacle}
                  centerRef={previewCenter}
                  panMode={false}
                  cameraControlsEnabled
                  initialCameraDistance={6.5}
                  dragEnabled={false}
                  onTap={() => undefined}
                  onDrop={() => undefined}
                  onFallback={onPreviewFallback}
                />
                {previewError ? (
                  <View style={{
                    position: 'absolute',
                    left: 8,
                    right: 8,
                    bottom: 8,
                    padding: 7,
                    borderRadius: 6,
                    backgroundColor: colors.background,
                  }}>
                    <Text style={{ color: colors.destructive, fontSize: 10 }}>{previewError}</Text>
                  </View>
                ) : null}
                <View pointerEvents="none" style={{
                  position: 'absolute',
                  left: 8,
                  top: 8,
                  padding: 6,
                  borderRadius: 6,
                  backgroundColor: colors.background,
                }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                    Drag to orbit · pinch or scroll to zoom
                  </Text>
                </View>
              </View>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, textAlign: 'center' }}>
                {displayMode === 'vertical'
                  ? 'Each placement sits on the nearest tapped edge; its neighboring cells stay open.'
                  : 'Tap cells below to change the default affected area. The gold outline marks the placement anchor.'}
              </Text>
              <Text style={{ color: colors.primary, fontSize: 9, fontWeight: '800', letterSpacing: 1 }}>
                {displayMode === 'vertical' ? 'WALL EDGE PREVIEW' : grid === 'hex' ? 'AFFECTED HEXES' : 'AFFECTED CELLS'}
              </Text>
              <Svg
                testID="obstacle-default-footprint-preview"
                width={previewSize}
                height={previewSize}
                style={{ alignSelf: 'center', backgroundColor: colors.card, borderRadius: 8 }}
              >
                {displayMode === 'flat' ? (
                  <SvgImage
                    href={item.imageDataUri ?? item.modelPreviewDataUri}
                    x={center - width * cellSize / 2}
                    y={center - length * cellSize / 2}
                    width={width * cellSize}
                    height={length * cellSize}
                    opacity={0.72}
                    preserveAspectRatio="xMidYMid meet"
                  />
                ) : null}
                {cellsInPreview.map(cell => {
                  const x = grid === 'hex'
                    ? center + (cell.q + cell.r / 2) * cellSize
                    : center + cell.q * cellSize;
                  const y = grid === 'hex'
                    ? center + cell.r * Math.sqrt(3) / 2 * cellSize
                    : center + cell.r * cellSize;
                  const affected = occupiedCells.some(entry => entry.q === cell.q && entry.r === cell.r);
                  const anchor = cell.q === 0 && cell.r === 0;
                  return (
                    <Polygon
                      key={`${cell.q}:${cell.r}`}
                      testID={`obstacle-default-cell-${cell.q}-${cell.r}`}
                      accessibilityLabel={translateText(
                        `${grid === 'hex' ? 'Hex' : 'Cell'} ${cell.q}, ${cell.r}${affected ? ', affected' : ''}`,
                      )}
                      points={grid === 'hex'
                        ? hexPolygon(x, y, hexRadius)
                        : squarePolygon(x, y, cellSize)}
                      fill={affected ? colors.primary : colors.card}
                      fillOpacity={affected ? 0.4 : 0.1}
                      stroke={anchor ? colors.primary : affected ? colors.primary : colors.border}
                      strokeWidth={anchor ? 2.5 : 1}
                      onPress={displayMode === 'flat' ? () => toggleCell(cell) : undefined}
                    />
                  );
                })}
                {displayMode === 'vertical' ? (
                  <Path
                    d={grid === 'hex'
                      ? `M${center + cellSize / 2} ${center - hexRadius / 2}L${center + cellSize / 2} ${center + hexRadius / 2}`
                      : `M${center - cellSize / 2} ${center - cellSize / 2}L${center + cellSize / 2} ${center - cellSize / 2}`}
                    stroke={colors.primary}
                    strokeWidth={Math.max(4, cellSize * 0.08)}
                    strokeLinecap="round"
                  />
                ) : null}
              </Svg>
              <View style={{ gap: 6 }}>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  maxLength={60}
                  accessibilityLabel="Obstacle name"
                  style={{
                    color: colors.text,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 7,
                    padding: 8,
                    backgroundColor: colors.card,
                  }}
                />
                <Row>
                  <Btn compact
                    icon={blocksMovement ? 'check-square' : 'square'}
                    label="BLOCK MOVEMENT"
                    active={blocksMovement}
                    testID="obstacle-default-blocks-movement"
                    onPress={() => setBlocksMovement(current => !current)}
                  />
                  <Btn compact
                    icon={blocksSight ? 'check-square' : 'square'}
                    label="BLOCK LINE OF SIGHT"
                    active={blocksSight}
                    testID="obstacle-default-blocks-sight"
                    onPress={() => setBlocksSight(current => !current)}
                  />
                  <Btn compact
                    icon={climbable ? 'check-square' : 'square'}
                    label="CLIMBABLE · TOKENS CAN SCALE"
                    active={climbable}
                    testID="obstacle-climbable"
                    onPress={() => setClimbable(current => !current)}
                  />
                </Row>
                <Row>
                  <Btn compact
                    icon={providesCover ? 'check-square' : 'square'}
                    label="COUNTS AS COVER"
                    active={providesCover}
                    testID="obstacle-default-provides-cover"
                    onPress={() => setProvidesCover(current => !current)}
                  />
                  <Btn compact
                    icon={difficultTerrain ? 'check-square' : 'square'}
                    label="DIFFICULT TERRAIN"
                    active={difficultTerrain}
                    testID="obstacle-default-difficult-terrain"
                    onPress={() => setDifficultTerrain(current => !current)}
                  />
                </Row>
                {providesCover ? (
                  <Note>Marked cover is reported to the calculator; adjust the existing cover penalty there when appropriate.</Note>
                ) : null}
                <Note>These rule defaults apply to new placements only; existing obstacles keep their current settings.</Note>
                <Row>
                  <Btn compact icon={displayMode === 'flat' ? 'check-circle' : 'circle'} label="FLAT"
                    active={displayMode === 'flat'} testID="obstacle-display-mode-flat"
                    onPress={() => setDisplayMode('flat')} />
                  <Btn compact icon={displayMode === 'vertical' ? 'check-circle' : 'circle'} label="VERTICAL"
                    active={displayMode === 'vertical'} testID="obstacle-display-mode-vertical"
                    disabled={!item.imageDataUri}
                    onPress={() => setDisplayMode('vertical')} />
                  <Btn compact icon="home" label="BUILDING"
                    testID="obstacle-display-mode-building"
                    onPress={openBuildingEditor} />
                </Row>
                <Note>
                  {displayMode === 'vertical'
                    ? 'Vertical walls sit on one grid edge. Wall height follows the image proportions; either neighboring cell remains open.'
                    : 'Flat obstacles keep their artwork on the ground and use the 3D display height below.'}
                </Note>
                {displayMode === 'flat' ? (
                  <Row>
                      <Stepper label="DEFAULT WIDTH" value={width} min={1} max={20}
                        testIDPrefix="obstacle-library-width" onChange={setWidth} />
                      <Stepper label="DEFAULT LENGTH" value={length} min={1} max={20}
                        testIDPrefix="obstacle-library-length" onChange={setLength} />
                  </Row>
                ) : null}
                {displayMode === 'vertical' ? (
                  <Stepper
                    label="DEFAULT THICKNESS (M)"
                    value={thickness}
                    min={MIN_OBSTACLE_THICKNESS_METERS}
                    max={MAX_OBSTACLE_THICKNESS_METERS}
                    step={0.025}
                    fmt={value => `${Number(value.toFixed(3))}`}
                    testIDPrefix="obstacle-library-thickness"
                    onChange={setThickness}
                  />
                ) : (
                  <>
                    <Stepper
                      label="3D VISUAL HEIGHT (M)"
                      value={visualHeight}
                      min={MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS}
                      max={MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS}
                      step={0.125}
                      fmt={value => `${Number(value.toFixed(3))}`}
                      testIDPrefix="obstacle-library-visual-height"
                      onChange={setVisualHeight}
                    />
                    <Btn
                      compact
                      icon={customSupportHeight ? 'check-square' : 'square'}
                      label="USE CUSTOM SUPPORT HEIGHT"
                      active={customSupportHeight}
                      testID="obstacle-library-custom-support-toggle"
                      onPress={() => {
                        setSupportHeight(visualHeight);
                        setCustomSupportHeight(current => !current);
                      }}
                    />
                    <Stepper
                      label="SUPPORT HEIGHT (M)"
                      value={supportHeightForPreview}
                      min={0}
                      max={100}
                      step={0.25}
                      fmt={value => `${Number(value.toFixed(3))}`}
                      testIDPrefix="obstacle-library-support-height"
                      disabled={!customSupportHeight}
                      onChange={setSupportHeight}
                    />
                    <Note>Support height matches the 3D visual height unless custom support height is enabled. These defaults apply to new placements.</Note>
                  </>
                )}
                <Note>
                  {displayMode === 'vertical'
                    ? `One edge segment · ${Number(thickness.toFixed(3))} m thick`
                    : `${occupiedCells.length} affected ${grid === 'hex'
                      ? occupiedCells.length === 1 ? 'hex' : 'hexes'
                      : occupiedCells.length === 1 ? 'cell' : 'cells'} · ${width} × ${length} artwork size`}
                </Note>
                <Row>
                  <Btn compact icon="rotate-ccw" label={grid === 'hex' ? 'ANCHOR HEX ONLY' : 'ANCHOR CELL ONLY'}
                    testID="obstacle-default-cell-reset"
                    onPress={() => {
                      setOccupiedCells([{ q: 0, r: 0 }]);
                      setMessage('');
                    }} />
                </Row>
                {message ? <Note tone="warn">{message}</Note> : null}
              </View>
            </Section>
            <Row>
              <Btn label="CANCEL" onPress={onClose} />
              <Btn active label="SAVE DEFAULTS" testID="obstacle-library-defaults-save" onPress={save} />
            </Row>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
