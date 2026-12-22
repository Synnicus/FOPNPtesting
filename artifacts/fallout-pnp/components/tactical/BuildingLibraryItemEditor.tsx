import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, ScrollView, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createTacticalBoard,
  MAX_OBSTACLE_IMAGE_LENGTH,
  isBoardModel,
  isObstacleImage,
  type BoardCell,
  type BuildingDefinition,
  type BuildingGridLayout,
  type BuildingGridWall,
  type BuildingGridPart,
  type BuildingWallKind,
  type BuildingPartKind,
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
import { BUILDING_MATERIAL_CHOICES, buildingMaterialUri } from '@/data/buildingMaterials';

const SIDES: BuildingWallSide[] = ['north', 'east', 'south', 'west'];
const SIDE_LABELS: Record<BuildingWallSide, string> = {
  north: 'NORTH',
  east: 'EAST',
  south: 'SOUTH',
  west: 'WEST',
};
const ROOFS: BuildingRoofStyle[] = ['none', 'flat', 'gable', 'pyramid', 'corrugated', 'ruined'];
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
  const gridLayout = existing?.gridLayout ?? makeDefaultGridLayout(item.width, item.length);
  return {
    walls,
    gridLayout: {
      ...gridLayout,
      walls: gridLayout.walls.map(wall => ({ ...wall })),
      floors: gridLayout.floors.map(floor => ({ ...floor })),
      parts: gridLayout.parts.map(part => ({ ...part })),
      materials: gridLayout.materials.map(material => ({ ...material })),
    },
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

function makeDefaultGridLayout(width: number, length: number): BuildingGridLayout {
  const safeWidth = clamp(Math.round(width || 1), 1, 20);
  const safeLength = clamp(Math.round(length || 1), 1, 20);
  const walls: BuildingGridWall[] = [];
  const floors = [];
  for (let x = 0; x < safeWidth; x += 1) {
    for (let z = 0; z < safeLength; z += 1) {
      floors.push({ x, z, level: 0, materialId: 'wasteland-wood' });
      if (z === 0) walls.push({ x, z, level: 0, side: 'north', kind: 'wall', materialId: 'wasteland-wood' });
      if (z === safeLength - 1) walls.push({ x, z, level: 0, side: 'south', kind: 'wall', materialId: 'wasteland-wood' });
      if (x === 0) walls.push({ x, z, level: 0, side: 'west', kind: 'wall', materialId: 'wasteland-wood' });
      if (x === safeWidth - 1) walls.push({ x, z, level: 0, side: 'east', kind: 'wall', materialId: 'wasteland-wood' });
    }
  }
  return {
    width: safeWidth,
    depth: safeLength,
    levels: 1,
    levelHeight: 2.6,
    walls,
    floors,
    parts: [],
    materials: BUILDING_MATERIAL_CHOICES.map(choice => ({
      id: choice.id, name: choice.name, builtinId: choice.id,
    })),
  };
}

export default function BuildingLibraryItemEditor({
  item,
  onClose,
  onSave,
  fullScreen = false,
}: {
  item: ObstacleLibraryItem;
  onClose: () => void;
  onSave: (item: ObstacleLibraryItem) => string | undefined;
  fullScreen?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [width, setWidth] = useState(clamp(Math.round(item.width || 1), 1, 20));
  const [length, setLength] = useState(clamp(Math.round(item.length || 1), 1, 20));
  const [wallHeight, setWallHeight] = useState(clamp(
    item.building?.gridLayout?.levelHeight ?? item.defaultHeight ?? 2.5, 0.1, 10,
  ));
  const [blocksMovement, setBlocksMovement] = useState(item.blocksMovement ?? false);
  const [blocksSight, setBlocksSight] = useState(item.blocksSight ?? false);
  const [climbable, setClimbable] = useState(item.climbable ?? false);
  const [building, setBuilding] = useState<BuildingDefinition>(() => initialBuilding(item));
  const [selectedSide, setSelectedSide] = useState<BuildingWallSide>('north');
  const [activeFloor, setActiveFloor] = useState(0);
  const [activeGridTool, setActiveGridTool] = useState<
    'wall' | 'door' | 'window' | 'stairs' | 'railing' | 'overhang' | 'bridge' | 'floor' | 'erase'
  >('wall');
  const [selectedMaterialId, setSelectedMaterialId] = useState('wasteland-wood');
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
    height: wallHeight * (building.gridLayout?.levels ?? 1),
    extrusionHeight: wallHeight * (building.gridLayout?.levels ?? 1),
  }), [item.name, width, length, wallHeight, building.gridLayout?.levels]);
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
  const wallMaterial = building.gridLayout?.materials.find(material => material.id === activeWall.materialId);
  const activeWallTextureUri = activeWall.textureDataUri
    ?? wallMaterial?.textureDataUri
    ?? (wallMaterial?.builtinId ? buildingMaterialUri(wallMaterial.builtinId) : undefined);
  const roofMaterial = building.gridLayout?.materials.find(material => material.id === building.roofMaterialId);
  const roofTextureUri = building.roofTextureDataUri
    ?? roofMaterial?.textureDataUri
    ?? (roofMaterial?.builtinId ? buildingMaterialUri(roofMaterial.builtinId) : undefined);
  const setWall = (patch: Partial<BuildingWallTexture>) => {
    setBuilding(current => ({
      ...current,
      walls: { ...current.walls, [selectedSide]: { ...current.walls[selectedSide], ...patch } },
    }));
  };
  const setRoof = (patch: Partial<BuildingDefinition>) => {
    setBuilding(current => ({ ...current, ...patch }));
  };
  const updateGrid = (update: (layout: BuildingGridLayout) => BuildingGridLayout) => {
    setBuilding(current => current.gridLayout
      ? { ...current, gridLayout: update(current.gridLayout) }
      : current);
  };
  const chooseMaterial = (materialId: string) => {
    setSelectedMaterialId(materialId);
    if (BUILDING_MATERIAL_CHOICES.some(material => material.id === materialId)) {
      const builtIn = BUILDING_MATERIAL_CHOICES.find(material => material.id === materialId)!;
      updateGrid(layout => ({
        ...layout,
        materials: layout.materials.some(material => material.id === materialId)
          ? layout.materials
          : [...layout.materials, { id: builtIn.id, name: builtIn.name, builtinId: builtIn.id }],
      }));
    }
  };
  const editGridCell = (x: number, z: number) => {
    updateGrid(layout => {
      const key = `${activeFloor}:${x}:${z}`;
      if (activeGridTool === 'erase') {
        return {
          ...layout,
          floors: layout.floors.filter(floor => `${floor.level}:${floor.x}:${floor.z}` !== key),
          walls: layout.walls.filter(wall =>
            !(wall.level === activeFloor && wall.x === x && wall.z === z && wall.side === selectedSide)),
          parts: layout.parts.filter(part => !(part.level === activeFloor && part.x === x && part.z === z)),
        };
      }
      if (activeGridTool === 'floor') {
        const exists = layout.floors.some(floor => `${floor.level}:${floor.x}:${floor.z}` === key);
        return {
          ...layout,
          floors: exists
            ? layout.floors.map(floor => `${floor.level}:${floor.x}:${floor.z}` === key
              ? { ...floor, materialId: selectedMaterialId } : floor)
            : [...layout.floors, { x, z, level: activeFloor, materialId: selectedMaterialId }],
        };
      }
      if (['wall', 'door', 'window', 'railing'].includes(activeGridTool)) {
        const kind = activeGridTool as BuildingWallKind;
        const index = layout.walls.findIndex(wall =>
          wall.level === activeFloor && wall.x === x && wall.z === z && wall.side === selectedSide);
        if (index >= 0 && layout.walls[index].kind === kind) {
          return { ...layout, walls: layout.walls.filter((_, position) => position !== index) };
        }
        const nextWall: BuildingGridWall = {
          x, z, level: activeFloor, side: selectedSide, kind, materialId: selectedMaterialId,
        };
        return {
          ...layout,
          walls: [...layout.walls.filter(wall =>
            !(wall.level === activeFloor && wall.x === x && wall.z === z && wall.side === selectedSide)), nextWall],
        };
      }
      const kind = activeGridTool as BuildingPartKind;
      const existing = layout.parts.find(part =>
        part.level === activeFloor && part.x === x && part.z === z && part.kind === kind);
      return {
        ...layout,
        parts: existing
          ? layout.parts.filter(part => part.id !== existing.id)
          : [...layout.parts, {
            id: `building-part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind, x, z, level: activeFloor, rotation: 0, materialId: selectedMaterialId,
          } as BuildingGridPart],
      };
    });
  };
  const addBuildingFloor = () => {
    const layout = building.gridLayout;
    if (!layout || layout.levels >= 8) return;
    const level = layout.levels;
    updateGrid(current => ({
      ...current,
      levels: level + 1,
      floors: [...current.floors, ...Array.from({ length: width * length }, (_, index) => ({
        x: index % width, z: Math.floor(index / width), level, materialId: selectedMaterialId,
      }))],
    }));
    setActiveFloor(level);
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
       const materialId = `custom-wall-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
       updateGrid(layout => ({
         ...layout,
         materials: [...layout.materials, { id: materialId, name: result.name, textureDataUri: result.uri }],
         walls: layout.walls.map(wall => wall.side === selectedSide ? { ...wall, materialId } : wall),
       }));
       setWall({ textureDataUri: undefined, materialId });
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
      setRoof({ roofTextureDataUri: result.uri, roofMaterialId: undefined });
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload the roof texture.');
    }
  };

  const uploadGridMaterial = async () => {
    try {
      const result = await pickBoardImage(createTacticalBoard(), 0, 1, {
        maxLength: MAX_OBSTACLE_IMAGE_LENGTH,
        totalLimit: null,
        imageValidator: isBuildingTexture,
      });
      if (!result) return;
      if ('error' in result) { setMessage(result.error); return; }
      const materialId = `custom-material-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      updateGrid(layout => ({
        ...layout,
        materials: [...layout.materials, { id: materialId, name: result.name, textureDataUri: result.uri }],
      }));
      setSelectedMaterialId(materialId);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload this surface texture.');
    }
  };

  const resizeGrid = (nextWidth: number, nextLength: number) => {
    const safeWidth = clamp(Math.round(nextWidth), 1, 20);
    const safeLength = clamp(Math.round(nextLength), 1, 20);
    setWidth(safeWidth);
    setLength(safeLength);
    updateGrid(layout => ({
      ...layout,
      width: safeWidth,
      depth: safeLength,
      walls: layout.walls.filter(wall => wall.x < safeWidth && wall.z < safeLength),
      floors: layout.floors.filter(floor => floor.x < safeWidth && floor.z < safeLength),
      parts: layout.parts.filter(part => part.x < safeWidth && part.z < safeLength),
    }));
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
    const gridLayout = building.gridLayout;
    if (!gridLayout || gridLayout.levels < 1 || gridLayout.levels > 8
      || gridLayout.width !== width || gridLayout.depth !== length
      || gridLayout.walls.length > 3200 || gridLayout.floors.length > 3200
      || gridLayout.parts.length > 1600
      || gridLayout.walls.some(wall => wall.x >= width || wall.z >= length || wall.level >= gridLayout.levels)
      || gridLayout.floors.some(floor => floor.x >= width || floor.z >= length || floor.level >= gridLayout.levels)
      || gridLayout.parts.some(part => part.x >= width || part.z >= length || part.level >= gridLayout.levels)) {
      setMessage('The grid layout has invalid cells or exceeds the supported size.');
      return;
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
      defaultHeight: wallHeight * gridLayout.levels,
      displayMode: 'building',
      blocksMovement,
      blocksSight,
      climbable,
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
        roofMaterialId: building.roofMaterialId,
        gridLayout: {
          ...gridLayout,
          walls: gridLayout.walls.map(wall => ({ ...wall })),
          floors: gridLayout.floors.map(floor => ({ ...floor })),
          parts: gridLayout.parts.map(part => ({ ...part })),
          materials: gridLayout.materials.map(material => ({ ...material })),
          levelHeight: wallHeight,
        },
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
    <Modal
      visible
      transparent={!fullScreen}
      presentationStyle={fullScreen ? 'fullScreen' : 'overFullScreen'}
      animationType={fullScreen ? 'slide' : 'fade'}
      onRequestClose={onClose}
    >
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
          testID="building-library-item-editor"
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
            style={fullScreen ? { flex: 1 } : { maxHeight: Math.min(screenHeight * 0.82, 760) }}
            contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: fullScreen ? 24 : 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <Section title="LIVE BUILDING PREVIEW">
              <View testID="building-workshop-3d-preview" style={{
                height: Math.min(300, Math.max(170, screenHeight * (fullScreen ? 0.3 : 0.24))),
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
              <Note>Drag to orbit the structure. Use the grid below to draw walls and place snapped architectural parts.</Note>
            </Section>

            <Section title="FOOTPRINT & WALL HEIGHT">
              <Note>Set the shack’s footprint in grid cells and its wall height in meters.</Note>
              <Row>
                <Stepper label="WIDTH (CELLS)" value={width} min={1} max={20}
                  testIDPrefix="building-width" onChange={value => resizeGrid(value, length)} />
                <Stepper label="DEPTH (CELLS)" value={length} min={1} max={20}
                  testIDPrefix="building-depth" onChange={value => resizeGrid(width, value)} />
                <Stepper label="WALL HEIGHT (M)" value={wallHeight} min={0.1} max={10} step={0.1}
                  fmt={value => `${Number(value.toFixed(1))} m`}
                  testIDPrefix="building-wall-height" onChange={setWallHeight} />
              </Row>
            </Section>

            <Section title="GRID ARCHITECTURE">
              <Note>Draw multi-room walls on a selected edge, paint floor cells, and snap doors, windows, stairs, railings, overhangs, or bridges to the grid.</Note>
              <Row>
                {(building.gridLayout ? Array.from({ length: building.gridLayout.levels }, (_, index) => index) : [0]).map(level => (
                  <Btn key={level} compact
                    icon={activeFloor === level ? 'check-circle' : 'layers'}
                    label={`FLOOR ${level + 1}`}
                    active={activeFloor === level}
                    testID={`building-floor-switch-${level}`}
                    onPress={() => setActiveFloor(level)} />
                ))}
                <Btn compact icon="plus" label="ADD FLOOR" testID="building-floor-add"
                  disabled={(building.gridLayout?.levels ?? 0) >= 8}
                  onPress={addBuildingFloor} />
              </Row>
              <Row>
                {([
                  ['wall', 'WALL'], ['door', 'DOOR'], ['window', 'WINDOW'], ['floor', 'FLOOR PAINT'],
                  ['stairs', 'STAIRS'], ['railing', 'RAILING'], ['overhang', 'OVERHANG'], ['bridge', 'BRIDGE'], ['erase', 'ERASE'],
                ] as const).map(([tool, label]) => (
                  <Btn key={tool} compact
                    icon={activeGridTool === tool ? 'check-circle' : 'square'}
                    label={label} active={activeGridTool === tool}
                    testID={`building-grid-tool-${tool}`}
                    onPress={() => setActiveGridTool(tool)} />
                ))}
              </Row>
              {['wall', 'door', 'window', 'railing'].includes(activeGridTool) ? (
                <Row>
                  {SIDES.map(side => (
                    <Btn key={side} compact
                      icon={selectedSide === side ? 'check-circle' : 'circle'}
                      label={SIDE_LABELS[side]} active={selectedSide === side}
                      testID={`building-grid-side-${side}`}
                      onPress={() => setSelectedSide(side)} />
                  ))}
                </Row>
              ) : null}
              <Row>
                {BUILDING_MATERIAL_CHOICES.map(material => (
                  <Btn key={material.id} compact
                    icon={selectedMaterialId === material.id ? 'check-circle' : 'square'}
                    label={material.id === 'wasteland-wood' ? 'WEATHERED WOOD' : 'CORRUGATED METAL'}
                    active={selectedMaterialId === material.id}
                    testID={`building-material-${material.id}`}
                    onPress={() => chooseMaterial(material.id)} />
                ))}
                <Btn compact icon="upload" label="UPLOAD TEXTURE"
                  testID="building-grid-material-upload" onPress={() => void uploadGridMaterial()} />
                <Btn compact icon={building.roofMaterialId === selectedMaterialId ? 'check-circle' : 'circle'}
                  label="PAINT ROOF" active={building.roofMaterialId === selectedMaterialId}
                  testID="building-grid-paint-roof"
                  onPress={() => setRoof({ roofMaterialId: selectedMaterialId })} />
              </Row>
              <View
                testID="building-grid-editor"
                accessibilityLabel={`Building floor ${activeFloor + 1} grid editor`}
                style={{
                  alignSelf: 'center',
                  width: Math.min(400, width * Math.min(30, 360 / width)),
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  borderLeftWidth: 1,
                  borderTopWidth: 1,
                  borderColor: colors.border,
                }}
              >
                {Array.from({ length: width * length }, (_, index) => {
                  const x = index % width;
                  const z = Math.floor(index / width);
                  const layout = building.gridLayout!;
                  const floor = layout.floors.find(tile => tile.x === x && tile.z === z && tile.level === activeFloor);
                  const part = layout.parts.find(tile => tile.x === x && tile.z === z && tile.level === activeFloor);
                  const wall = layout.walls.find(tile =>
                    tile.x === x && tile.z === z && tile.level === activeFloor && tile.side === selectedSide);
                  const sideStyle = selectedSide === 'north'
                    ? { borderTopColor: wall ? colors.primary : colors.border, borderTopWidth: wall ? 3 : 1 }
                    : selectedSide === 'south'
                      ? { borderBottomColor: wall ? colors.primary : colors.border, borderBottomWidth: wall ? 3 : 1 }
                      : selectedSide === 'east'
                        ? { borderRightColor: wall ? colors.primary : colors.border, borderRightWidth: wall ? 3 : 1 }
                        : { borderLeftColor: wall ? colors.primary : colors.border, borderLeftWidth: wall ? 3 : 1 };
                  const partLabel = part?.kind === 'stairs' ? '↗'
                    : part?.kind === 'railing' ? 'R'
                      : part?.kind === 'bridge' ? 'B'
                        : part?.kind === 'overhang' ? 'O' : '';
                  return (
                    <Touch
                      key={`${activeFloor}:${x}:${z}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit floor ${activeFloor + 1}, cell ${x + 1}, ${z + 1}`}
                      testID={`building-grid-cell-${activeFloor}-${x}-${z}`}
                      onPress={() => editGridCell(x, z)}
                      style={{
                        width: Math.min(30, 360 / width),
                        height: Math.min(30, 360 / width),
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: floor ? colors.secondary : colors.background,
                        borderRightWidth: 1,
                        borderBottomWidth: 1,
                        borderColor: colors.border,
                        ...sideStyle,
                      }}
                    >
                      <Text style={{ color: wall ? colors.primary : colors.mutedForeground, fontSize: 9, fontWeight: '900' }}>
                        {wall?.kind === 'door' ? 'D' : wall?.kind === 'window' ? 'W' : wall?.kind === 'railing' ? 'R' : partLabel}
                      </Text>
                    </Touch>
                  );
                })}
              </View>
              <Note>Selected edge: {SIDE_LABELS[selectedSide]} · floor {activeFloor + 1} of {building.gridLayout?.levels ?? 1}. Each saved segment and floor can use its own texture.</Note>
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
              {activeWallTextureUri ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Image
                    source={{ uri: activeWallTextureUri }}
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
                <Btn compact icon="image" label={activeWallTextureUri ? 'REPLACE TEXTURE' : 'UPLOAD TEXTURE'}
                  testID={`building-wall-texture-${selectedSide}`} onPress={() => void uploadWallTexture()} />
                {activeWallTextureUri ? (
                  <Btn compact icon="trash-2" label="REMOVE TEXTURE" danger
                    onPress={() => setWall({ textureDataUri: undefined, materialId: undefined })} />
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
              <Btn compact
                icon={climbable ? 'check-square' : 'square'}
                label="CLIMBABLE · TOKENS CAN SCALE"
                active={climbable}
                testID="building-climbable"
                onPress={() => setClimbable(current => !current)} />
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
                  {roofTextureUri ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Image source={{ uri: roofTextureUri }} resizeMode="cover"
                        style={{ width: 68, height: 48, borderRadius: 6, backgroundColor: colors.background }} />
                      <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 10 }}>
                        Roof texture assigned
                      </Text>
                    </View>
                  ) : <Note>No roof texture assigned.</Note>}
                  <Row>
                    <Btn compact icon="image"
                      label={roofTextureUri ? 'REPLACE TEXTURE' : 'UPLOAD TEXTURE'}
                      testID="building-roof-texture-upload" onPress={() => void uploadRoofTexture()} />
                    {roofTextureUri ? (
                      <Btn compact icon="trash-2" label="REMOVE TEXTURE" danger
                        onPress={() => setRoof({ roofTextureDataUri: undefined, roofMaterialId: undefined })} />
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
