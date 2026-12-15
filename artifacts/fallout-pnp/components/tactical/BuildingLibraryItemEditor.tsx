import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, ScrollView, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  createTacticalBoard,
  MAX_OBSTACLE_IMAGE_LENGTH,
  isBoardModel,
  isObstacleImage,
  type BoardCell,
  type BuildingDefinition,
  type BuildingRoofStyle,
  type BuildingWallSide,
  type BuildingWallTexture,
  type BoardObstacle,
  type ObstacleLibrary,
  type ObstacleLibraryItem,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { pickBoardImage } from './boardAssets';
import { pickBoardModel } from './modelAssetPicker';
import Board3DCanvas from './Board3DCanvas';
import { ColorControl } from './ModelColorPicker';
import { sampleBuildingCornerBeamColor, sampleBuildingCornerBeamColorAsync } from '@/data/buildingGeometry';

const SIDES: BuildingWallSide[] = ['north', 'east', 'south', 'west'];
const SIDE_LABELS: Record<BuildingWallSide, string> = {
  north: 'NORTH',
  east: 'EAST',
  south: 'SOUTH',
  west: 'WEST',
};
const ROOFS: BuildingRoofStyle[] = ['none', 'flat', 'gable', 'pyramid'];
const DEFAULT_WALL: BuildingWallTexture = { repeatX: 1, repeatY: 1, repeatAtEnds: false };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const validDimension = (value: number) => Number.isInteger(value) && value >= 1 && value <= 20;
const finiteIn = (value: number, min: number, max: number) =>
  Number.isFinite(value) && value >= min && value <= max;
const isBuildingTexture = (uri: string) =>
  isObstacleImage(uri) && /^data:image\/(png|jpeg|webp);base64,/i.test(uri);

function initialBuilding(item: ObstacleLibraryItem): BuildingDefinition {
  const existing = item.building;
  const walls = {} as BuildingDefinition['walls'];
  for (const side of SIDES) {
    const wall = existing?.walls?.[side];
    walls[side] = {
      textureDataUri: wall?.textureDataUri,
      repeatX: clamp(Math.round(wall?.repeatX ?? 1), 1, 32),
      repeatY: clamp(Math.round(wall?.repeatY ?? 1), 1, 32),
      repeatAtEnds: wall?.repeatAtEnds ?? DEFAULT_WALL.repeatAtEnds,
    };
  }
  return {
    walls,
    roofStyle: existing?.roofStyle ?? 'none',
    cornerBeams: existing?.cornerBeams ?? true,
    cornerBeamColor: existing?.cornerBeamColor,
    roofTextureDataUri: existing?.roofTextureDataUri,
    roofRepeatX: clamp(Math.round(existing?.roofRepeatX ?? 1), 1, 32),
    roofRepeatY: clamp(Math.round(existing?.roofRepeatY ?? 1), 1, 32),
    roofModelDataUri: existing?.roofModelDataUri,
    roofModelFormat: existing?.roofModelFormat,
    roofModelName: existing?.roofModelName,
    roofTransform: {
      offsetX: clamp(existing?.roofTransform?.offsetX ?? 0, -10, 10),
      offsetY: clamp(existing?.roofTransform?.offsetY ?? 0, -10, 10),
      offsetZ: clamp(existing?.roofTransform?.offsetZ ?? 0, -10, 10),
      rotationX: clamp(existing?.roofTransform?.rotationX ?? 0, -3600, 3600),
      rotationY: clamp(existing?.roofTransform?.rotationY ?? 0, -3600, 3600),
      rotationZ: clamp(existing?.roofTransform?.rotationZ ?? 0, -3600, 3600),
      scale: clamp(existing?.roofTransform?.scale ?? 1, 0.1, 10),
    },
    doorwaySide: existing?.doorwaySide,
    doorwayWidth: clamp(existing?.doorwayWidth ?? 1, 0.25, 10),
    doorwayHeight: clamp(existing?.doorwayHeight ?? 2, 0.25, 10),
    doorwayOffset: clamp(existing?.doorwayOffset ?? 0, 0, 20),
    doorwayBlocksMovement: existing?.doorwayBlocksMovement ?? false,
    doorwayBlocksSight: existing?.doorwayBlocksSight ?? false,
  };
}

export default function BuildingLibraryItemEditor({
  item,
  onClose,
  onSave,
}: {
  item: ObstacleLibraryItem;
  onClose: () => void;
  onSave: (item: ObstacleLibraryItem) => string | undefined;
}) {
  const colors = useColors();
  const { height: screenHeight } = useWindowDimensions();
  const [width, setWidth] = useState(clamp(Math.round(item.width || 1), 1, 20));
  const [length, setLength] = useState(clamp(Math.round(item.length || 1), 1, 20));
  const [wallHeight, setWallHeight] = useState(clamp(item.defaultHeight ?? 2.5, 0.1, 10));
  const [blocksMovement, setBlocksMovement] = useState(item.blocksMovement ?? false);
  const [blocksSight, setBlocksSight] = useState(item.blocksSight ?? false);
  const [building, setBuilding] = useState<BuildingDefinition>(() => initialBuilding(item));
  const [selectedSide, setSelectedSide] = useState<BuildingWallSide>('north');
  const [message, setMessage] = useState('');
  const previewCenter = useRef<BoardCell>({ q: 6, r: 6 });
  const previewObstacle = useMemo<BoardObstacle>(() => ({
    id: 'building-workshop-preview',
    name: item.name,
    libraryItemId: 'building-workshop-preview',
    q: 6,
    r: 6,
    width,
    length,
    facing: 0,
    displayMode: 'building',
    height: wallHeight,
    extrusionHeight: wallHeight,
  }), [item.name, width, length, wallHeight]);
  const [sampledBeamColor, setSampledBeamColor] = useState<string | undefined>(
    () => sampleBuildingCornerBeamColor(building),
  );
  useEffect(() => {
    let active = true;
    setSampledBeamColor(sampleBuildingCornerBeamColor(building));
    void sampleBuildingCornerBeamColorAsync(building).then(color => {
      if (active) setSampledBeamColor(color);
    });
    return () => {
      active = false;
    };
  }, [building.walls]);
  const buildingPreview = useMemo<BuildingDefinition>(() => ({
    ...building,
    cornerBeamColor: building.cornerBeamColor ?? sampledBeamColor ?? colors.primary,
  }), [building, sampledBeamColor, colors.primary]);
  const previewItem = useMemo<ObstacleLibraryItem>(() => ({
    ...item,
    id: 'building-workshop-preview',
    width,
    length,
    defaultHeight: wallHeight,
    displayMode: 'building',
    building: buildingPreview,
  }), [item, width, length, wallHeight, buildingPreview]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    columns: 13,
    rows: 13,
    tokens: [],
    obstacles: [previewObstacle],
  }), [previewObstacle]);
  const previewLibrary = useMemo<ObstacleLibrary>(() => ({
    items: [previewItem],
    removedPresetIds: [],
  }), [previewItem]);

  const activeWall = building.walls[selectedSide];
  const setWall = (patch: Partial<BuildingWallTexture>) => {
    setBuilding(current => ({
      ...current,
      walls: { ...current.walls, [selectedSide]: { ...current.walls[selectedSide], ...patch } },
    }));
  };
  const setRoof = (patch: Partial<BuildingDefinition>) => {
    setBuilding(current => ({ ...current, ...patch }));
  };
  const setTransform = (
    key: keyof NonNullable<BuildingDefinition['roofTransform']>,
    value: number,
  ) => {
    setBuilding(current => ({
      ...current,
      roofTransform: { ...current.roofTransform!, [key]: value },
    }));
  };

  const uploadWallTexture = async () => {
    try {
      const result = await pickBoardImage(createTacticalBoard(), 0, 1, {
        maxLength: MAX_OBSTACLE_IMAGE_LENGTH,
        totalLimit: null,
        imageValidator: isBuildingTexture,
      });
      if (!result) return;
      if ('error' in result) {
        setMessage(result.error);
        return;
      }
      setWall({ textureDataUri: result.uri });
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload this wall texture.');
    }
  };

  const uploadRoofTexture = async () => {
    try {
      const result = await pickBoardImage(createTacticalBoard(), 0, 1, {
        maxLength: MAX_OBSTACLE_IMAGE_LENGTH,
        totalLimit: null,
        imageValidator: isBuildingTexture,
      });
      if (!result) return;
      if ('error' in result) {
        setMessage(result.error);
        return;
      }
      setRoof({ roofTextureDataUri: result.uri });
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload the roof texture.');
    }
  };

  const uploadRoofModel = async () => {
    try {
      const result = await pickBoardModel(['glb', 'stl']);
      if (!result) return;
      if ('error' in result) {
        setMessage(result.error);
        return;
      }
      setRoof({
        roofModelDataUri: result.model.uri,
        roofModelFormat: result.model.format,
        roofModelName: result.model.name,
      });
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload the roof model.');
    }
  };

  const save = () => {
    if (!validDimension(width) || !validDimension(length)) {
      setMessage('Structure width and depth must be whole cell counts from 1 to 20.');
      return;
    }
    if (!finiteIn(wallHeight, 0.1, 10)) {
      setMessage('Wall height must be between 0.1 and 10 meters.');
      return;
    }
    const repeatCountsValid = SIDES.every(side => {
      const wall = building.walls[side];
      return Number.isInteger(wall.repeatX) && wall.repeatX >= 1 && wall.repeatX <= 32
        && Number.isInteger(wall.repeatY) && wall.repeatY >= 1 && wall.repeatY <= 32;
    });
    if (!repeatCountsValid
      || !Number.isInteger(building.roofRepeatX) || building.roofRepeatX < 1 || building.roofRepeatX > 32
      || !Number.isInteger(building.roofRepeatY) || building.roofRepeatY < 1 || building.roofRepeatY > 32) {
      setMessage('Texture repeat counts must be whole numbers from 1 to 32.');
      return;
    }
    if (SIDES.some(side => building.walls[side].textureDataUri !== undefined
      && !isBuildingTexture(building.walls[side].textureDataUri!))
      || (building.roofTextureDataUri !== undefined && !isBuildingTexture(building.roofTextureDataUri))) {
      setMessage('A wall or roof texture is invalid. Upload a valid PNG, JPEG, or WebP image.');
      return;
    }
    if (building.roofModelDataUri !== undefined
      && !isBoardModel(building.roofModelDataUri, building.roofModelFormat)) {
      setMessage('The roof model is invalid. Upload a supported GLB or STL file.');
      return;
    }
    if (building.doorwaySide) {
      if (!finiteIn(building.doorwayWidth ?? 0, 0.25, 10)
        || !finiteIn(building.doorwayHeight ?? 0, 0.25, 10)
        || !finiteIn(building.doorwayOffset ?? -1, 0, 20)) {
        setMessage('Doorway dimensions must be between 0.25 and 10 meters, with an offset from 0 to 20 meters.');
        return;
      }
    }
    const transform = building.roofTransform;
    if (transform && (!finiteIn(transform.offsetX, -10, 10)
      || !finiteIn(transform.offsetY, -10, 10)
      || !finiteIn(transform.offsetZ, -10, 10)
      || !finiteIn(transform.rotationX, -3600, 3600)
      || !finiteIn(transform.rotationY, -3600, 3600)
      || !finiteIn(transform.rotationZ, -3600, 3600)
      || !finiteIn(transform.scale, 0.1, 10))) {
      setMessage('Roof model transforms are outside the allowed range.');
      return;
    }

    const error = onSave({
      ...item,
      width: Math.round(width),
      length: Math.round(length),
      defaultHeight: wallHeight,
      displayMode: 'building',
      blocksMovement,
      blocksSight,
      building: {
        walls: {
          north: { ...building.walls.north },
          east: { ...building.walls.east },
          south: { ...building.walls.south },
          west: { ...building.walls.west },
        },
        roofStyle: building.roofStyle,
        cornerBeams: building.cornerBeams,
        cornerBeamColor: building.cornerBeamColor,
        roofTextureDataUri: building.roofTextureDataUri,
        roofRepeatX: building.roofRepeatX,
        roofRepeatY: building.roofRepeatY,
        roofModelDataUri: building.roofModelDataUri,
        roofModelFormat: building.roofModelFormat,
        roofModelName: building.roofModelName,
        roofTransform: building.roofTransform ? { ...building.roofTransform } : undefined,
        doorwaySide: building.doorwaySide,
        doorwayWidth: building.doorwaySide ? building.doorwayWidth : undefined,
        doorwayHeight: building.doorwaySide ? building.doorwayHeight : undefined,
        doorwayOffset: building.doorwaySide ? building.doorwayOffset : undefined,
        doorwayBlocksMovement: building.doorwaySide ? building.doorwayBlocksMovement : undefined,
        doorwayBlocksSight: building.doorwaySide ? building.doorwayBlocksSight : undefined,
      },
    });
    if (error) {
      setMessage(error);
      return;
    }
    onClose();
  };

  const sideButton = (side: BuildingWallSide, style: ViewStyle) => (
    <Touch
      key={side}
      onPress={() => setSelectedSide(side)}
      accessibilityRole="button"
      accessibilityLabel={`Select ${SIDE_LABELS[side].toLowerCase()} wall`}
      style={[
        {
          position: 'absolute',
          borderWidth: 1,
          borderColor: selectedSide === side ? colors.primary : colors.border,
          backgroundColor: selectedSide === side ? colors.primary : colors.background,
          borderRadius: 6,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Text style={{
        color: selectedSide === side ? colors.primaryForeground : colors.text,
        fontSize: 9,
        fontWeight: '800',
        paddingHorizontal: 7,
        paddingVertical: 5,
      }}>
        {SIDE_LABELS[side]}
      </Text>
    </Touch>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 12,
        backgroundColor: 'rgba(0,0,0,0.72)',
      }}>
        <View
          testID="building-library-item-editor"
          style={{
            width: '100%',
            maxWidth: 580,
            maxHeight: '95%',
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 12,
            backgroundColor: colors.background,
            overflow: 'hidden',
          }}
        >
          <View style={{
            paddingHorizontal: 14,
            paddingVertical: 11,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                BUILDING WORKSHOP
              </Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11, marginTop: 3 }}>
                {item.name}
              </Text>
            </View>
            <Btn compact icon="x" label="CLOSE" onPress={onClose} />
          </View>
          <ScrollView
            style={{ maxHeight: Math.min(screenHeight * 0.82, 760) }}
            contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <Section title="LIVE BUILDING PREVIEW">
              <View testID="building-workshop-3d-preview" style={{
                height: Math.min(240, Math.max(170, screenHeight * 0.24)),
                overflow: 'hidden',
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 8,
              }}>
                <Board3DCanvas
                  board={previewBoard}
                  characters={[]}
                  obstacleLibrary={previewLibrary}
                  selectedId={null}
                  attackerId={null}
                  defenderId={null}
                  activeId={null}
                  initialFocusCell={previewObstacle}
                  initialCameraDistance={7}
                  centerRef={previewCenter}
                  panMode={false}
                  cameraControlsEnabled
                  dragEnabled={false}
                  onTap={() => undefined}
                  onDrop={() => undefined}
                  onFallback={reason => setMessage(reason)}
                />
              </View>
              <Note>Drag to orbit the structure. Select a wall face below to change its texture and repeat settings.</Note>
            </Section>

            <Section title="FOOTPRINT & WALL HEIGHT">
              <Note>Set the shack’s footprint in grid cells and its wall height in meters.</Note>
              <Row>
                <Stepper label="WIDTH (CELLS)" value={width} min={1} max={20}
                  testIDPrefix="building-width" onChange={setWidth} />
                <Stepper label="DEPTH (CELLS)" value={length} min={1} max={20}
                  testIDPrefix="building-depth" onChange={setLength} />
                <Stepper label="WALL HEIGHT (M)" value={wallHeight} min={0.1} max={10} step={0.1}
                  fmt={value => `${Number(value.toFixed(1))} m`}
                  testIDPrefix="building-wall-height" onChange={setWallHeight} />
              </Row>
            </Section>

            <Section title="WALL FACES">
              <Note>Tap a face to edit it independently. Texture transparency is visual only; door openings are set explicitly below.</Note>
              <View style={{
                height: 132,
                marginHorizontal: 12,
                marginTop: 4,
                marginBottom: 2,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <View pointerEvents="none" style={{
                  width: '52%',
                  height: '48%',
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '700' }}>
                    {width} × {length} CELLS
                  </Text>
                </View>
                {sideButton('north', { top: 4, left: '24%', right: '24%', height: 30 })}
                {sideButton('south', { bottom: 4, left: '24%', right: '24%', height: 30 })}
                {sideButton('west', { left: 0, top: '36%', bottom: '36%', width: '24%' })}
                {sideButton('east', { right: 0, top: '36%', bottom: '36%', width: '24%' })}
              </View>
              <Text style={{ color: colors.text, fontSize: 11, fontWeight: '800' }}>
                {SIDE_LABELS[selectedSide]} WALL
              </Text>
              {activeWall.textureDataUri ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Image
                    source={{ uri: activeWall.textureDataUri }}
                    resizeMode="cover"
                    style={{ width: 68, height: 48, borderRadius: 6, backgroundColor: colors.background }}
                  />
                  <Text numberOfLines={2} style={{ flex: 1, color: colors.mutedForeground, fontSize: 10 }}>
                    Texture assigned to this face
                  </Text>
                </View>
              ) : (
                <Note>No texture assigned to this face yet.</Note>
              )}
              <Row>
                <Btn compact icon="image" label={activeWall.textureDataUri ? 'REPLACE TEXTURE' : 'UPLOAD TEXTURE'}
                  testID={`building-wall-texture-${selectedSide}`} onPress={() => void uploadWallTexture()} />
                {activeWall.textureDataUri ? (
                  <Btn compact icon="trash-2" label="REMOVE TEXTURE" danger
                    onPress={() => setWall({ textureDataUri: undefined })} />
                ) : null}
              </Row>
              <Row>
                <Stepper label="REPEAT X" value={activeWall.repeatX} min={1} max={32}
                  testIDPrefix={`building-wall-${selectedSide}-repeat-x`}
                  onChange={value => setWall({ repeatX: Math.round(value) })} />
                <Stepper label="REPEAT Y" value={activeWall.repeatY} min={1} max={32}
                  testIDPrefix={`building-wall-${selectedSide}-repeat-y`}
                  onChange={value => setWall({ repeatY: Math.round(value) })} />
              </Row>
              <Row>
                <Btn compact icon={!activeWall.repeatAtEnds ? 'check-circle' : 'circle'}
                  label="STRETCH AT EDGES" active={!activeWall.repeatAtEnds}
                  testID={`building-wall-${selectedSide}-stretch`}
                  onPress={() => setWall({ repeatAtEnds: false })} />
                <Btn compact icon={activeWall.repeatAtEnds ? 'check-circle' : 'circle'}
                  label="REPEAT AT EDGES" active={activeWall.repeatAtEnds}
                  testID={`building-wall-${selectedSide}-repeat-edges`}
                  onPress={() => setWall({ repeatAtEnds: true })} />
              </Row>
            </Section>

            <Section title="WALL RULES">
              <Note>These rules apply to the building perimeter in both combat board views. Transparent texture pixels never create openings.</Note>
              <Btn compact
                icon={blocksMovement ? 'check-square' : 'square'}
                label="WALLS BLOCK MOVEMENT"
                active={blocksMovement}
                testID="building-walls-block-movement"
                onPress={() => setBlocksMovement(current => !current)} />
              <Btn compact
                icon={blocksSight ? 'check-square' : 'square'}
                label="WALLS BLOCK LINE OF SIGHT"
                active={blocksSight}
                testID="building-walls-block-sight"
                onPress={() => setBlocksSight(current => !current)} />
            </Section>

            <Section title="ROOF">
              <Row>
                {ROOFS.map(style => (
                  <Btn
                    key={style}
                    compact
                    icon={building.roofStyle === style ? 'check-circle' : 'circle'}
                    label={style === 'none'
                      ? 'NO ROOF'
                      : style === 'gable'
                        ? 'GABLED'
                        : style.toUpperCase()}
                    active={building.roofStyle === style}
                    testID={`building-roof-${style}`}
                    onPress={() => setRoof({ roofStyle: style })}
                  />
                ))}
              </Row>
              <>
                  {building.roofStyle === 'none' ? (
                    <Note>Roof assets can be prepared here; they remain inactive until a roof style is selected.</Note>
                  ) : null}
                  {building.roofTextureDataUri ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Image source={{ uri: building.roofTextureDataUri }} resizeMode="cover"
                        style={{ width: 68, height: 48, borderRadius: 6, backgroundColor: colors.background }} />
                      <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 10 }}>
                        Roof texture assigned
                      </Text>
                    </View>
                  ) : <Note>No roof texture assigned.</Note>}
                  <Row>
                    <Btn compact icon="image"
                      label={building.roofTextureDataUri ? 'REPLACE TEXTURE' : 'UPLOAD TEXTURE'}
                      testID="building-roof-texture-upload" onPress={() => void uploadRoofTexture()} />
                    {building.roofTextureDataUri ? (
                      <Btn compact icon="trash-2" label="REMOVE TEXTURE" danger
                        onPress={() => setRoof({ roofTextureDataUri: undefined })} />
                    ) : null}
                  </Row>
                  <Row>
                    <Stepper label="ROOF REPEAT X" value={building.roofRepeatX} min={1} max={32}
                      testIDPrefix="building-roof-repeat-x"
                      onChange={value => setRoof({ roofRepeatX: Math.round(value) })} />
                    <Stepper label="ROOF REPEAT Y" value={building.roofRepeatY} min={1} max={32}
                      testIDPrefix="building-roof-repeat-y"
                      onChange={value => setRoof({ roofRepeatY: Math.round(value) })} />
                  </Row>
                  <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 7 }}>
                    <Text style={{ color: colors.text, fontSize: 11, fontWeight: '800' }}>ROOF MODEL · OPTIONAL</Text>
                    {building.roofModelDataUri ? (
                      <Note>{building.roofModelName ?? 'Roof model'} · {building.roofModelFormat?.toUpperCase()}</Note>
                    ) : <Note>No 3D roof model assigned.</Note>}
                    <Row>
                      <Btn compact icon="box"
                        label={building.roofModelDataUri ? 'REPLACE MODEL' : 'UPLOAD GLB / STL'}
                        testID="building-roof-model-upload" onPress={() => void uploadRoofModel()} />
                      {building.roofModelDataUri ? (
                        <Btn compact icon="trash-2" label="REMOVE MODEL" danger
                          onPress={() => setRoof({
                            roofModelDataUri: undefined,
                            roofModelFormat: undefined,
                            roofModelName: undefined,
                          })} />
                      ) : null}
                    </Row>
                    {building.roofModelDataUri ? (
                      <>
                        <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 }}>
                          POSITION OFFSETS (M)
                        </Text>
                        <Row>
                          <Stepper label="X" value={building.roofTransform!.offsetX} min={-10} max={10} step={0.1}
                            fmt={value => value.toFixed(1)} testIDPrefix="building-roof-offset-x"
                            onChange={value => setTransform('offsetX', value)} />
                          <Stepper label="Y" value={building.roofTransform!.offsetY} min={-10} max={10} step={0.1}
                            fmt={value => value.toFixed(1)} testIDPrefix="building-roof-offset-y"
                            onChange={value => setTransform('offsetY', value)} />
                          <Stepper label="Z" value={building.roofTransform!.offsetZ} min={-10} max={10} step={0.1}
                            fmt={value => value.toFixed(1)} testIDPrefix="building-roof-offset-z"
                            onChange={value => setTransform('offsetZ', value)} />
                        </Row>
                        <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 }}>
                          ROTATION (DEGREES)
                        </Text>
                        <Row>
                          <Stepper label="X" value={building.roofTransform!.rotationX} min={-3600} max={3600} step={15}
                            fmt={value => `${value}°`} testIDPrefix="building-roof-rotation-x"
                            onChange={value => setTransform('rotationX', value)} />
                          <Stepper label="Y" value={building.roofTransform!.rotationY} min={-3600} max={3600} step={15}
                            fmt={value => `${value}°`} testIDPrefix="building-roof-rotation-y"
                            onChange={value => setTransform('rotationY', value)} />
                          <Stepper label="Z" value={building.roofTransform!.rotationZ} min={-3600} max={3600} step={15}
                            fmt={value => `${value}°`} testIDPrefix="building-roof-rotation-z"
                            onChange={value => setTransform('rotationZ', value)} />
                          <Stepper label="SCALE" value={building.roofTransform!.scale} min={0.1} max={10} step={0.1}
                            fmt={value => Number(value.toFixed(1)).toString()}
                            testIDPrefix="building-roof-scale"
                            onChange={value => setTransform('scale', value)} />
                        </Row>
                      </>
                    ) : null}
                  </View>
              </>
            </Section>

            <Section title="CORNER BEAMS">
              <Note>Vertical beams cover the four wall seams. Their default color uses the most common visible wall-texture color.</Note>
              <Btn
                compact
                icon={building.cornerBeams === false ? 'circle' : 'check-circle'}
                label="CORNER BEAMS"
                active={building.cornerBeams !== false}
                testID="building-corner-beams-toggle"
                onPress={() => setRoof({ cornerBeams: building.cornerBeams === false })}
              />
              <ColorControl
                title="BEAM COLOR"
                value={building.cornerBeamColor ?? sampledBeamColor ?? colors.primary}
                testID="building-corner-beam-color"
                onChange={cornerBeamColor => setRoof({ cornerBeamColor })}
              />
              {building.cornerBeamColor ? (
                <Btn
                  compact
                  icon="rotate-ccw"
                  label={sampledBeamColor ? 'USE SAMPLED COLOR' : 'USE DEFAULT COLOR'}
                  testID="building-corner-beam-use-sampled"
                  onPress={() => setRoof({ cornerBeamColor: undefined })}
                />
              ) : null}
              <Note>
                {sampledBeamColor
                  ? `Current wall-texture sample: ${sampledBeamColor}`
                  : 'No supported wall texture is available to sample yet; the current theme color is used.'}
              </Note>
            </Section>

            <Section title="DOORWAY">
              <Note>Doorways are explicit visual geometry. Transparent wall pixels do not change collision behavior.</Note>
              <Btn compact
                icon={building.doorwaySide ? 'check-square' : 'square'}
                label={building.doorwaySide ? 'REMOVE DOORWAY' : 'ADD DOORWAY'}
                active={!!building.doorwaySide}
                testID="building-doorway-toggle"
                onPress={() => setRoof({
                  doorwaySide: building.doorwaySide ? undefined : selectedSide,
                })} />
              {building.doorwaySide ? (
                <>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 }}>
                    DOORWAY WALL
                  </Text>
                  <Row>
                    {SIDES.map(side => (
                      <Btn key={side} compact
                        icon={building.doorwaySide === side ? 'check-circle' : 'circle'}
                        label={SIDE_LABELS[side]}
                        active={building.doorwaySide === side}
                        testID={`building-doorway-side-${side}`}
                        onPress={() => setRoof({ doorwaySide: side })} />
                    ))}
                  </Row>
                  <Row>
                    <Stepper label="WIDTH (M)" value={building.doorwayWidth ?? 1} min={0.25} max={10} step={0.25}
                      fmt={value => `${Number(value.toFixed(2))}`}
                      testIDPrefix="building-doorway-width"
                      onChange={value => setRoof({ doorwayWidth: value })} />
                    <Stepper label="HEIGHT (M)" value={building.doorwayHeight ?? 2} min={0.25} max={10} step={0.25}
                      fmt={value => `${Number(value.toFixed(2))}`}
                      testIDPrefix="building-doorway-height"
                      onChange={value => setRoof({ doorwayHeight: value })} />
                    <Stepper label="OFFSET (M)" value={building.doorwayOffset ?? 0} min={0} max={20} step={0.25}
                      fmt={value => `${Number(value.toFixed(2))}`}
                      testIDPrefix="building-doorway-offset"
                      onChange={value => setRoof({ doorwayOffset: value })} />
                  </Row>
                  <Btn compact
                    icon={building.doorwayBlocksMovement ? 'check-square' : 'square'}
                    label="DOORWAY BLOCKS MOVEMENT"
                    active={building.doorwayBlocksMovement === true}
                    testID="building-doorway-blocks-movement"
                    onPress={() => setRoof({ doorwayBlocksMovement: !building.doorwayBlocksMovement })} />
                  <Btn compact
                    icon={building.doorwayBlocksSight ? 'check-square' : 'square'}
                    label="DOORWAY BLOCKS LINE OF SIGHT"
                    active={building.doorwayBlocksSight === true}
                    testID="building-doorway-blocks-sight"
                    onPress={() => setRoof({ doorwayBlocksSight: !building.doorwayBlocksSight })} />
                </>
              ) : null}
            </Section>

            {message ? <Note tone="error">{message}</Note> : null}
            <Row>
              <Btn label="CANCEL" onPress={onClose} />
              <Btn active icon="save" label="SAVE BUILDING" testID="building-library-save" onPress={save} />
            </Row>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
