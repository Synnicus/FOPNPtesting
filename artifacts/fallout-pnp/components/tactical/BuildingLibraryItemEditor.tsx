import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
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
import { Btn, Note, Row, Stepper } from './ui';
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
      props: gridLayout.props?.map(prop => ({ ...prop })) ?? [],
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
    props: [],
  };
}

export default function BuildingLibraryItemEditor({
  item,
  availableProps = [],
  onClose,
  onSave,
  fullScreen = false,
}: {
  item: ObstacleLibraryItem;
  availableProps?: ObstacleLibraryItem[];
  onClose: () => void;
  onSave: (item: ObstacleLibraryItem) => string | undefined;
  fullScreen?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height: screenHeight, width: screenWidth } = useWindowDimensions();
  const isPortrait = screenWidth < 700;
  const [buildingName, setBuildingName] = useState(item.name);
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
    'wall' | 'door' | 'window' | 'stairs' | 'railing' | 'overhang' | 'bridge' | 'floor' | 'prop' | 'erase'
  >('wall');
  const [selectedMaterialId, setSelectedMaterialId] = useState('wasteland-wood');
  const [selectedPropItemId, setSelectedPropItemId] = useState('');
  const [propSearch, setPropSearch] = useState('');
  const [propRotation, setPropRotation] = useState(0);
  const [propScale, setPropScale] = useState(1);
  const [cameraPan, setCameraPan] = useState(false);
  const [activePanel, setActivePanel] = useState<'grid' | 'walls' | 'roof' | 'rules' | 'props'>('grid');
  const [message, setMessage] = useState('');
  const paintedCell = useRef<string | null>(null);
  const previewCenter = useRef<BoardCell>({ q: 6, r: 6 });
  const previewObstacle = useMemo<BoardObstacle>(() => ({
    id: 'building-workshop-preview',
    name: buildingName,
    libraryItemId: 'building-workshop-preview',
    q: 6,
    r: 6,
    width,
    length,
    facing: 0,
    displayMode: 'building',
    height: wallHeight * (building.gridLayout?.levels ?? 1),
    extrusionHeight: wallHeight * (building.gridLayout?.levels ?? 1),
  }), [buildingName, width, length, wallHeight, building.gridLayout?.levels]);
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
    name: buildingName,
    id: 'building-workshop-preview',
    width,
    length,
    defaultHeight: wallHeight,
    displayMode: 'building',
    building: buildingPreview,
  }), [item, buildingName, width, length, wallHeight, buildingPreview]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    columns: 13,
    rows: 13,
    tokens: [],
    obstacles: [previewObstacle],
  }), [previewObstacle]);
  const previewLibrary = useMemo<ObstacleLibrary>(() => ({
    items: [previewItem, ...availableProps.filter(candidate => candidate.id !== previewItem.id)],
    removedPresetIds: [],
  }), [previewItem, availableProps]);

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
    if (activeGridTool === 'prop' && !selectedPropItemId) {
      setMessage('Choose a library prop or game mesh before placing it.');
      return;
    }
    setMessage('');
    updateGrid(layout => {
      const key = `${activeFloor}:${x}:${z}`;
      if (activeGridTool === 'erase') {
        return {
          ...layout,
          floors: layout.floors.filter(floor => `${floor.level}:${floor.x}:${floor.z}` !== key),
          walls: layout.walls.filter(wall =>
            !(wall.level === activeFloor && wall.x === x && wall.z === z && wall.side === selectedSide)),
          parts: layout.parts.filter(part => !(part.level === activeFloor && part.x === x && part.z === z)),
          props: (layout.props ?? []).filter(prop =>
            !(prop.level === activeFloor && prop.x === x && prop.z === z)),
        };
      }
      if (activeGridTool === 'prop') {
        const props = layout.props ?? [];
        const existing = props.find(prop => prop.level === activeFloor && prop.x === x && prop.z === z);
        return {
          ...layout,
          props: existing
            ? props.filter(prop => prop.id !== existing.id)
            : [...props, {
              id: `building-prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              libraryItemId: selectedPropItemId,
              x,
              z,
              level: activeFloor,
              rotation: propRotation,
              scale: propScale,
            }],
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
      props: (layout.props ?? []).filter(prop => prop.x >= -1 && prop.x <= safeWidth
        && prop.z >= -1 && prop.z <= safeLength),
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
      || (gridLayout.props?.length ?? 0) > 256
      || gridLayout.walls.some(wall => wall.x >= width || wall.z >= length || wall.level >= gridLayout.levels)
      || gridLayout.floors.some(floor => floor.x >= width || floor.z >= length || floor.level >= gridLayout.levels)
      || gridLayout.parts.some(part => part.x >= width || part.z >= length || part.level >= gridLayout.levels)
      || (gridLayout.props ?? []).some(prop => prop.x < -1 || prop.x > width || prop.z < -1 || prop.z > length
        || prop.level >= gridLayout.levels
        || !availableProps.some(candidate => candidate.id === prop.libraryItemId))) {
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
      name: buildingName.trim() || item.name,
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
          props: (gridLayout.props ?? []).map(prop => ({ ...prop })),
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

  const paintAtPoint = (x: number, y: number, cellSize: number) => {
    const cellX = Math.floor(x / cellSize) - 1;
    const cellZ = Math.floor(y / cellSize) - 1;
    const outsidePerimeter = activeGridTool === 'prop' || activeGridTool === 'erase';
    if (cellX < (outsidePerimeter ? -1 : 0) || cellX > (outsidePerimeter ? width : width - 1)
      || cellZ < (outsidePerimeter ? -1 : 0) || cellZ > (outsidePerimeter ? length : length - 1)) return;
    const key = `${activeFloor}:${cellX}:${cellZ}`;
    if (paintedCell.current === key) return;
    paintedCell.current = key;
    editGridCell(cellX, cellZ);
  };
  const activeTools = [
    ['grid', 'grid', 'LAYOUT'],
    ['walls', 'layers', 'FACES'],
    ['roof', 'home', 'ROOF'],
    ['props', 'box', 'PROPS'],
    ['rules', 'shield', 'RULES'],
  ] as const;
  const propChoices = availableProps.filter(candidate => candidate.displayMode !== 'building'
    && (candidate.modelDataUri || candidate.fo3ModelPath || candidate.imageDataUri)
    && candidate.name.toLocaleLowerCase().includes(propSearch.trim().toLocaleLowerCase()));
  const levelCount = building.gridLayout?.levels ?? 1;
  const gridCellSize = Math.max(13, Math.min(25, 300 / Math.max(width + 2, length + 2)));
  const transform = building.roofTransform!;
  const wallPanel = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {SIDES.map(side => (
          <Btn key={side} compact label={SIDE_LABELS[side]} active={selectedSide === side}
            testID={`building-grid-side-${side}`} onPress={() => setSelectedSide(side)} />
        ))}
        <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>{SIDE_LABELS[selectedSide]} face</Text>
      </View>
      {activeWallTextureUri ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Image source={{ uri: activeWallTextureUri }} resizeMode="cover"
            style={{ width: 50, height: 34, borderRadius: 4, backgroundColor: colors.background }} />
          <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Custom face texture assigned</Text>
        </View>
      ) : null}
      <Row>
        {BUILDING_MATERIAL_CHOICES.map(material => (
          <Btn key={material.id} compact label={material.id === 'wasteland-wood' ? 'WEATHERED WOOD' : 'CORRUGATED METAL'}
            active={activeWall.materialId === material.id || (!activeWall.materialId && selectedMaterialId === material.id)}
            testID={`building-wall-material-${material.id}`}
            onPress={() => { chooseMaterial(material.id); setWall({ textureDataUri: undefined, materialId: material.id }); }} />
        ))}
        <Btn compact icon="upload" label={activeWallTextureUri ? 'REPLACE TEXTURE' : 'UPLOAD TEXTURE'}
          testID={`building-wall-texture-${selectedSide}`} onPress={() => void uploadWallTexture()} />
        {activeWallTextureUri ? <Btn compact icon="trash-2" label="REMOVE"
          testID={`building-wall-texture-remove-${selectedSide}`}
          onPress={() => setWall({ textureDataUri: undefined, materialId: undefined })} /> : null}
      </Row>
      <Row>
        <Stepper label="REPEAT X" value={activeWall.repeatX} min={1} max={32}
          testIDPrefix={`building-wall-${selectedSide}-repeat-x`}
          onChange={value => setWall({ repeatX: Math.round(value) })} />
        <Stepper label="REPEAT Y" value={activeWall.repeatY} min={1} max={32}
          testIDPrefix={`building-wall-${selectedSide}-repeat-y`}
          onChange={value => setWall({ repeatY: Math.round(value) })} />
        <Btn compact label={activeWall.repeatAtEnds ? 'REPEAT EDGES' : 'STRETCH EDGES'}
          active={activeWall.repeatAtEnds} testID={`building-wall-${selectedSide}-repeat-edges`}
          onPress={() => setWall({ repeatAtEnds: !activeWall.repeatAtEnds })} />
      </Row>
      <Row>
        <Btn compact icon={building.cornerBeams === false ? 'square' : 'check-square'} label="CORNER BEAMS"
          active={building.cornerBeams !== false} testID="building-corner-beams-toggle"
          onPress={() => setRoof({ cornerBeams: building.cornerBeams === false })} />
        <ColorControl title="BEAM COLOR" value={building.cornerBeamColor ?? sampledBeamColor ?? colors.primary}
          testID="building-corner-beam-color" onChange={cornerBeamColor => setRoof({ cornerBeamColor })} />
        {building.cornerBeamColor ? <Btn compact icon="rotate-ccw" label="USE SAMPLED"
          testID="building-corner-beam-use-sampled" onPress={() => setRoof({ cornerBeamColor: undefined })} /> : null}
      </Row>
    </>
  );
  const roofPanel = (
    <>
      <Row>
        {ROOFS.map(style => (
          <Btn key={style} compact label={style === 'none' ? 'NO ROOF' : style.toUpperCase()}
            active={building.roofStyle === style} testID={`building-roof-${style}`}
            onPress={() => setRoof({ roofStyle: style })} />
        ))}
      </Row>
      <Row>
        {BUILDING_MATERIAL_CHOICES.map(material => (
          <Btn key={material.id} compact label={material.id === 'wasteland-wood' ? 'WOOD' : 'METAL'}
            active={building.roofMaterialId === material.id}
            testID={`building-roof-material-${material.id}`}
            onPress={() => setRoof({ roofMaterialId: material.id, roofTextureDataUri: undefined })} />
        ))}
        <Btn compact icon="upload" label={roofTextureUri ? 'REPLACE TEXTURE' : 'UPLOAD TEXTURE'}
          testID="building-roof-texture-upload" onPress={() => void uploadRoofTexture()} />
        {roofTextureUri ? <Btn compact icon="trash-2" label="REMOVE TEXTURE"
          testID="building-roof-texture-remove"
          onPress={() => setRoof({ roofTextureDataUri: undefined, roofMaterialId: undefined })} /> : null}
        <Btn compact icon="box" label={building.roofModelDataUri ? 'REPLACE ROOF MODEL' : 'ADD GLB / STL'}
          testID="building-roof-model-upload" onPress={() => void uploadRoofModel()} />
        {building.roofModelDataUri ? <Btn compact icon="trash-2" label="REMOVE MODEL"
          testID="building-roof-model-remove" onPress={() => setRoof({
            roofModelDataUri: undefined, roofModelFormat: undefined, roofModelName: undefined,
          })} /> : null}
      </Row>
      <Row>
        <Stepper label="REPEAT X" value={building.roofRepeatX} min={1} max={32}
          testIDPrefix="building-roof-repeat-x" onChange={value => setRoof({ roofRepeatX: Math.round(value) })} />
        <Stepper label="REPEAT Y" value={building.roofRepeatY} min={1} max={32}
          testIDPrefix="building-roof-repeat-y" onChange={value => setRoof({ roofRepeatY: Math.round(value) })} />
        {building.roofModelDataUri ? <>
          <Stepper label="OFFSET X" value={transform.offsetX} min={-10} max={10} step={0.1}
            testIDPrefix="building-roof-offset-x" onChange={value => setTransform('offsetX', value)} />
          <Stepper label="OFFSET Y" value={transform.offsetY} min={-10} max={10} step={0.1}
            testIDPrefix="building-roof-offset-y" onChange={value => setTransform('offsetY', value)} />
          <Stepper label="OFFSET Z" value={transform.offsetZ} min={-10} max={10} step={0.1}
            testIDPrefix="building-roof-offset-z" onChange={value => setTransform('offsetZ', value)} />
        </> : null}
      </Row>
      {building.roofModelDataUri ? <Row>
        <Stepper label="ROT X" value={transform.rotationX} min={-3600} max={3600} step={15}
          testIDPrefix="building-roof-rotation-x" onChange={value => setTransform('rotationX', value)} />
        <Stepper label="ROT Y" value={transform.rotationY} min={-3600} max={3600} step={15}
          testIDPrefix="building-roof-rotation-y" onChange={value => setTransform('rotationY', value)} />
        <Stepper label="ROT Z" value={transform.rotationZ} min={-3600} max={3600} step={15}
          testIDPrefix="building-roof-rotation-z" onChange={value => setTransform('rotationZ', value)} />
        <Stepper label="SCALE" value={transform.scale} min={0.1} max={10} step={0.1}
          testIDPrefix="building-roof-scale" onChange={value => setTransform('scale', value)} />
      </Row> : null}
      {building.roofModelName ? <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
        Model loaded · {building.roofModelName} · {building.roofModelFormat?.toUpperCase()}
      </Text> : null}
    </>
  );
  const rulesPanel = (
    <>
      <Row>
        <Btn compact icon={blocksMovement ? 'check-square' : 'square'} label="BLOCKS MOVEMENT"
          active={blocksMovement} testID="building-walls-block-movement"
          onPress={() => setBlocksMovement(current => !current)} />
        <Btn compact icon={blocksSight ? 'check-square' : 'square'} label="BLOCKS SIGHT"
          active={blocksSight} testID="building-walls-block-sight"
          onPress={() => setBlocksSight(current => !current)} />
        <Btn compact icon={climbable ? 'check-square' : 'square'} label="CLIMBABLE"
          active={climbable} testID="building-climbable"
          onPress={() => setClimbable(current => !current)} />
      </Row>
      <Row>
        <Btn compact icon={building.doorwaySide ? 'check-square' : 'square'}
          label={building.doorwaySide ? `DOORWAY · ${SIDE_LABELS[building.doorwaySide]}` : 'ADD DOORWAY'}
          active={!!building.doorwaySide} testID="building-doorway-toggle"
          onPress={() => setRoof({ doorwaySide: building.doorwaySide ? undefined : selectedSide })} />
        {building.doorwaySide ? SIDES.map(side => (
          <Btn key={side} compact label={SIDE_LABELS[side]} active={building.doorwaySide === side}
            testID={`building-doorway-side-${side}`} onPress={() => setRoof({ doorwaySide: side })} />
        )) : null}
      </Row>
      {building.doorwaySide ? <>
        <Row>
          <Stepper label="WIDTH M" value={building.doorwayWidth ?? 1} min={0.25} max={10} step={0.25}
            testIDPrefix="building-doorway-width" onChange={value => setRoof({ doorwayWidth: value })} />
          <Stepper label="HEIGHT M" value={building.doorwayHeight ?? 2} min={0.25} max={10} step={0.25}
            testIDPrefix="building-doorway-height" onChange={value => setRoof({ doorwayHeight: value })} />
          <Stepper label="OFFSET M" value={building.doorwayOffset ?? 0} min={0} max={20} step={0.25}
            testIDPrefix="building-doorway-offset" onChange={value => setRoof({ doorwayOffset: value })} />
        </Row>
        <Row>
          <Btn compact icon={building.doorwayBlocksMovement ? 'check-square' : 'square'} label="DOOR BLOCKS MOVEMENT"
            active={building.doorwayBlocksMovement === true} testID="building-doorway-blocks-movement"
            onPress={() => setRoof({ doorwayBlocksMovement: !building.doorwayBlocksMovement })} />
          <Btn compact icon={building.doorwayBlocksSight ? 'check-square' : 'square'} label="DOOR BLOCKS SIGHT"
            active={building.doorwayBlocksSight === true} testID="building-doorway-blocks-sight"
            onPress={() => setRoof({ doorwayBlocksSight: !building.doorwayBlocksSight })} />
        </Row>
      </> : null}
    </>
  );
  const propsPanel = (
    <>
      <TextInput value={propSearch} onChangeText={setPropSearch}
        placeholder="Search saved props and game meshes"
        accessibilityLabel="Search saved props and game meshes"
        testID="building-prop-search"
        style={{
          color: colors.text, backgroundColor: colors.background, borderWidth: 1,
          borderColor: colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 7,
          fontSize: 11,
        }} />
      {propChoices.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
          {propChoices.map(candidate => (
            <Btn key={candidate.id} compact label={candidate.name.toUpperCase().slice(0, 24)}
              active={selectedPropItemId === candidate.id}
              testID={`building-prop-choice-${candidate.id}`}
              onPress={() => {
                setSelectedPropItemId(candidate.id);
                setActiveGridTool('prop');
                setMessage('');
              }} />
          ))}
        </ScrollView>
      ) : (
        <Note>Add a GLB, STL, image prop, or FO3/FNV game mesh to the obstacle library first.</Note>
      )}
      <Row>
        <Stepper label="ROTATION" value={propRotation} min={-3600} max={3600} step={15}
          fmt={value => `${Math.round(value)}°`} testIDPrefix="building-prop-rotation"
          onChange={setPropRotation} />
        <Stepper label="SCALE" value={propScale} min={0.1} max={10} step={0.1}
          fmt={value => Number(value.toFixed(1)).toString()} testIDPrefix="building-prop-scale"
          onChange={setPropScale} />
        <Btn compact icon="trash-2" label="CLEAR FLOOR PROPS" testID="building-props-clear-floor"
          onPress={() => updateGrid(layout => ({
            ...layout, props: (layout.props ?? []).filter(prop => prop.level !== activeFloor),
          }))} />
      </Row>
      <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
        Select an asset, then tap or drag across cells to place it on this story. Select ERASE to remove props.
      </Text>
      {(building.gridLayout?.props ?? []).filter(prop => prop.level === activeFloor).length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
          {(building.gridLayout?.props ?? []).filter(prop => prop.level === activeFloor).map(prop => (
            <Btn key={prop.id} compact icon="x" label={
              `${availableProps.find(candidate => candidate.id === prop.libraryItemId)?.name ?? 'MISSING ASSET'} · ${prop.x + 1},${prop.z + 1}`
            } testID={`building-prop-remove-${prop.id}`}
            onPress={() => updateGrid(layout => ({
              ...layout, props: (layout.props ?? []).filter(candidate => candidate.id !== prop.id),
            }))} />
          ))}
        </ScrollView>
      ) : null}
    </>
  );

  return (
    <Modal visible transparent={!fullScreen} presentationStyle={fullScreen ? 'fullScreen' : 'overFullScreen'}
      animationType={fullScreen ? 'slide' : 'fade'} onRequestClose={onClose}>
      <View testID="building-library-item-editor" style={{
        flex: 1,
        margin: fullScreen ? 0 : 12,
        maxHeight: fullScreen ? undefined : '95%',
        borderWidth: fullScreen ? 0 : 1,
        borderColor: colors.border,
        borderRadius: fullScreen ? 0 : 12,
        overflow: 'hidden',
        backgroundColor: colors.background,
      }}>
        <View testID="building-workshop-3d-preview" style={{ ...StyleSheet.absoluteFillObject }}>
          <Board3DCanvas board={previewBoard} characters={[]} obstacleLibrary={previewLibrary}
            selectedId={null} attackerId={null} defenderId={null} activeId={null}
            initialFocusCell={previewObstacle} initialCameraDistance={7} centerRef={previewCenter}
            panMode={cameraPan} cameraControlsEnabled dragEnabled={false}
            onTap={() => undefined} onDrop={() => undefined} onFallback={reason => setMessage(reason)} />
        </View>

        <View style={{
          zIndex: 2, paddingTop: fullScreen ? insets.top : 8, paddingHorizontal: 10, paddingBottom: 8,
          borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card,
          flexDirection: isPortrait ? 'column' : 'row', alignItems: isPortrait ? 'stretch' : 'center', gap: 8,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
            <Feather name="radio" size={18} color={colors.primary} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1.4 }}>
                ATOMIC WORKBENCH / BUILD MODE
              </Text>
              <TextInput value={buildingName} onChangeText={value => setBuildingName(value.slice(0, 60))}
                accessibilityLabel="Building name" testID="building-name-input" maxLength={60}
                style={{ color: colors.text, fontSize: 15, fontWeight: '800', paddingVertical: 2, maxWidth: 340 }} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
            <Text style={{ color: colors.mutedForeground, fontSize: 9, fontWeight: '800' }}>STORY</Text>
            {(building.gridLayout ? Array.from({ length: levelCount }, (_, index) => index) : [0]).map(level => (
              <Btn key={level} compact label={`${level + 1}`} active={activeFloor === level}
                testID={`building-floor-switch-${level}`} onPress={() => setActiveFloor(level)} />
            ))}
            <Btn compact icon="plus" label="ADD STORY" testID="building-floor-add"
              disabled={levelCount >= 8} onPress={addBuildingFloor} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Btn compact icon={cameraPan ? 'move' : 'compass'} label={cameraPan ? 'PAN' : 'ORBIT'}
              active={cameraPan} testID="building-camera-mode"
              onPress={() => setCameraPan(current => !current)} />
            <Btn compact icon={blocksMovement ? 'check-square' : 'square'} label="COLLISION"
              active={blocksMovement} testID="building-header-collision"
              onPress={() => setBlocksMovement(current => !current)} />
            <Btn compact icon={blocksSight ? 'eye' : 'eye-off'} label="SIGHT"
              active={blocksSight} testID="building-header-sight"
              onPress={() => setBlocksSight(current => !current)} />
            <Btn compact icon={climbable ? 'trending-up' : 'slash'} label="CLIMB"
              active={climbable} testID="building-header-climb"
              onPress={() => setClimbable(current => !current)} />
            <Btn compact active icon="save" label="SAVE & RETURN" testID="building-library-save" onPress={save} />
            <Btn compact icon="x" label="CLOSE" testID="building-workshop-close" onPress={onClose} />
          </View>
        </View>

        <View pointerEvents="box-none" style={{
          position: 'absolute', zIndex: 3, left: isPortrait ? 8 : 10,
          top: isPortrait ? (fullScreen ? insets.top + 100 : 104) : (fullScreen ? insets.top + 90 : 96),
          flexDirection: isPortrait ? 'row' : 'column', gap: 6,
        }}>
          {activeTools.map(([panel, icon, label]) => (
            <Touch key={panel} testID={`building-panel-${panel}`} accessibilityRole="button"
              accessibilityLabel={label} onPress={() => {
                setActivePanel(panel);
                if (panel === 'props') setActiveGridTool('prop');
              }}
              style={{
                width: isPortrait ? 42 : 48, height: isPortrait ? 42 : 48,
                alignItems: 'center', justifyContent: 'center', gap: 3,
                borderWidth: 1, borderColor: activePanel === panel ? colors.primary : colors.border,
                borderRadius: 7, backgroundColor: colors.card, opacity: 0.96,
              }}>
              <Feather name={icon} size={17} color={activePanel === panel ? colors.primary : colors.mutedForeground} />
              <Text style={{ color: activePanel === panel ? colors.primary : colors.mutedForeground, fontSize: 7, fontWeight: '900' }}>
                {label}
              </Text>
            </Touch>
          ))}
        </View>

        <View pointerEvents="none" style={{
          position: 'absolute', zIndex: 1, right: 12, top: fullScreen ? insets.top + 88 : 94,
          paddingHorizontal: 8, paddingVertical: 5, borderRadius: 5, backgroundColor: colors.card, opacity: 0.78,
        }}>
          <Text style={{ color: colors.text, fontSize: 9, fontWeight: '800', letterSpacing: 0.8 }}>
            LIVE 3D · {cameraPan ? 'DRAG PAN' : 'DRAG ORBIT'} · PINCH ZOOM
          </Text>
        </View>

        <View style={{
          zIndex: 2, marginTop: 'auto', maxHeight: isPortrait ? Math.min(330, screenHeight * 0.43) : Math.min(300, screenHeight * 0.39),
          paddingTop: 7, paddingHorizontal: 9, paddingBottom: fullScreen ? Math.max(insets.bottom, 8) : 8,
          borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card, opacity: 0.98,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text style={{ color: colors.primary, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 }}>
              {activePanel === 'grid' ? 'PLAN / CELL EDITOR' : activePanel === 'walls' ? 'WALL FACE / MATERIAL'
                : activePanel === 'roof' ? 'ROOF / MODEL' : activePanel === 'props' ? 'PROPS / GAME MESHES' : 'PHYSICS / OPENINGS'}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              {width} × {length} · {wallHeight.toFixed(1)} m walls · {activeFloor + 1}/{levelCount} stories
            </Text>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator
            contentContainerStyle={{ gap: 7, paddingBottom: 2 }}>
            {activePanel === 'grid' ? <>
              <Row>
                <Stepper label="WIDTH" value={width} min={1} max={20} testIDPrefix="building-width"
                  onChange={value => resizeGrid(value, length)} />
                <Stepper label="DEPTH" value={length} min={1} max={20} testIDPrefix="building-depth"
                  onChange={value => resizeGrid(width, value)} />
                <Stepper label="WALL HEIGHT" value={wallHeight} min={0.1} max={10} step={0.1}
                  fmt={value => `${Number(value.toFixed(1))} m`} testIDPrefix="building-wall-height"
                  onChange={setWallHeight} />
              </Row>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                {([
                  ['wall', 'WALL'], ['door', 'DOOR'], ['window', 'WINDOW'], ['floor', 'FLOOR'],
                  ['stairs', 'STAIRS'], ['railing', 'RAIL'], ['overhang', 'OVERHANG'], ['bridge', 'BRIDGE'],
                  ['prop', 'PROP'], ['erase', 'ERASE'],
                ] as const).map(([tool, label]) => (
                  <Btn key={tool} compact label={label} active={activeGridTool === tool}
                    testID={`building-grid-tool-${tool}`} onPress={() => setActiveGridTool(tool)} />
                ))}
              </ScrollView>
              <Row>
                {BUILDING_MATERIAL_CHOICES.map(material => (
                  <Btn key={material.id} compact label={material.id === 'wasteland-wood' ? 'WEATHERED WOOD' : 'CORRUGATED METAL'}
                    active={selectedMaterialId === material.id} testID={`building-material-${material.id}`}
                    onPress={() => chooseMaterial(material.id)} />
                ))}
                <Btn compact icon="upload" label="UPLOAD MATERIAL" testID="building-grid-material-upload"
                  onPress={() => void uploadGridMaterial()} />
                <Btn compact label="PAINT ROOF" active={building.roofMaterialId === selectedMaterialId}
                  testID="building-grid-paint-roof" onPress={() => setRoof({ roofMaterialId: selectedMaterialId })} />
              </Row>
              {['wall', 'door', 'window', 'railing'].includes(activeGridTool) ? (
                <Row>{SIDES.map(side => <Btn key={side} compact label={SIDE_LABELS[side]} active={selectedSide === side}
                  testID={`building-grid-side-${side}`} onPress={() => setSelectedSide(side)} />)}</Row>
              ) : null}
              <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ alignSelf: 'center' }}>
                <View testID="building-grid-editor" accessibilityLabel={`Building floor ${activeFloor + 1} grid editor`}
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderGrant={event => paintAtPoint(event.nativeEvent.locationX, event.nativeEvent.locationY, gridCellSize)}
                  onResponderMove={event => paintAtPoint(event.nativeEvent.locationX, event.nativeEvent.locationY, gridCellSize)}
                  onResponderRelease={() => { paintedCell.current = null; }}
                  onResponderTerminate={() => { paintedCell.current = null; }}
                  style={{
                    width: (width + 2) * gridCellSize, height: (length + 2) * gridCellSize,
                    flexDirection: 'row', flexWrap: 'wrap', borderLeftWidth: 1, borderTopWidth: 1,
                    borderColor: colors.border, alignSelf: 'center',
                  }}>
                  {Array.from({ length: (width + 2) * (length + 2) }, (_, index) => {
                    const x = index % (width + 2) - 1;
                    const z = Math.floor(index / (width + 2)) - 1;
                    const layout = building.gridLayout!;
                    const floor = layout.floors.find(tile => tile.x === x && tile.z === z && tile.level === activeFloor);
                    const part = layout.parts.find(tile => tile.x === x && tile.z === z && tile.level === activeFloor);
                    const prop = (layout.props ?? []).find(tile => tile.x === x && tile.z === z && tile.level === activeFloor);
                    const wall = layout.walls.find(tile => tile.x === x && tile.z === z && tile.level === activeFloor && tile.side === selectedSide);
                    const marker = prop ? 'P' : part?.kind === 'stairs' ? 'S' : part?.kind === 'railing' ? 'R'
                      : part?.kind === 'bridge' ? 'B' : part?.kind === 'overhang' ? 'O'
                        : wall?.kind === 'door' ? 'D' : wall?.kind === 'window' ? 'W' : wall?.kind === 'railing' ? 'R' : '';
                    const edge = { borderColor: colors.border, borderWidth: 1 };
                    return <View key={`${activeFloor}:${x}:${z}`} testID={`building-grid-cell-${activeFloor}-${x}-${z}`}
                      accessibilityLabel={`Cell ${x + 1}, ${z + 1}${marker ? `, ${marker}` : ''}`}
                      style={{
                        width: gridCellSize, height: gridCellSize, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: floor ? colors.secondary
                          : x < 0 || x >= width || z < 0 || z >= length ? colors.card : colors.background,
                        borderRightWidth: edge.borderWidth, borderBottomWidth: edge.borderWidth, borderColor: edge.borderColor,
                        ...(selectedSide === 'north' ? { borderTopColor: wall ? colors.primary : colors.border, borderTopWidth: wall ? 3 : 1 } : {}),
                        ...(selectedSide === 'south' ? { borderBottomColor: wall ? colors.primary : colors.border, borderBottomWidth: wall ? 3 : 1 } : {}),
                        ...(selectedSide === 'east' ? { borderRightColor: wall ? colors.primary : colors.border, borderRightWidth: wall ? 3 : 1 } : {}),
                        ...(selectedSide === 'west' ? { borderLeftColor: wall ? colors.primary : colors.border, borderLeftWidth: wall ? 3 : 1 } : {}),
                      }}>
                      {marker ? <Text style={{ color: colors.primary, fontSize: 9, fontWeight: '900' }}>{marker}</Text> : null}
                    </View>;
                  })}
                </View>
              </ScrollView>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                Drag to paint the plan or erase; PROP can use the one-cell perimeter. {SIDE_LABELS[selectedSide]} wall edge is selected.
              </Text>
            </> : activePanel === 'walls' ? wallPanel : activePanel === 'roof' ? roofPanel
              : activePanel === 'props' ? propsPanel : rulesPanel}
            {message ? <Note tone="error">{message}</Note> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
