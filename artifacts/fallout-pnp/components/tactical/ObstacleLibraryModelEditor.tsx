import React, { useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, useWindowDimensions, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createTacticalBoard,
  DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  type BoardCell,
  type BoardObstacle,
  type ObstacleLibrary,
  type ObstacleLibraryItem,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import Board3DCanvas from './Board3DCanvas';
import { Btn, Note, Row, Section } from './ui';
import { pickBoardModel } from './modelAssetPicker';

const PREVIEW_CENTER: BoardCell = { q: 3, r: 6 };

export default function ObstacleLibraryModelEditor({
  item,
  grid,
  metersPerCell,
  onClose,
  onSave,
  fullScreen = false,
}: {
  item: ObstacleLibraryItem;
  grid: TacticalBoard['grid'];
  metersPerCell: number;
  onClose: () => void;
  onSave: (item: ObstacleLibraryItem) => string | undefined;
  fullScreen?: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [modelDataUri, setModelDataUri] = useState(item.modelDataUri);
  const [modelFormat, setModelFormat] = useState<'glb' | 'stl'>(item.modelFormat ?? 'stl');
  const [modelName, setModelName] = useState(item.modelName);
  const [previewImageDataUri, setPreviewImageDataUri] = useState(item.modelPreviewDataUri);
  const [message, setMessage] = useState('');
  const [previewError, setPreviewError] = useState('');
  const previewCenter = useRef<BoardCell>(PREVIEW_CENTER);
  const previewHeight = Math.min(340, Math.max(200, height * 0.36));

  const previewItem = useMemo<ObstacleLibraryItem>(() => ({
    ...item,
    modelDataUri,
    modelFormat: modelDataUri ? modelFormat : undefined,
    modelName: modelDataUri ? modelName : undefined,
    modelPreviewDataUri: modelDataUri ? previewImageDataUri : undefined,
  }), [item, modelDataUri, modelFormat, modelName, previewImageDataUri]);
  const obstacle = useMemo<BoardObstacle>(() => ({
    id: 'obstacle-model-preview',
    name: item.name,
    libraryItemId: item.id,
    q: PREVIEW_CENTER.q,
    r: PREVIEW_CENTER.r,
    width: item.width,
    length: item.length,
    facing: 0,
    height: item.defaultHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    extrusionHeight: item.defaultExtrusionHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    occupiedCells: item.occupiedCells ?? [{ q: 0, r: 0 }],
  }), [item]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    grid,
    metersPerCell,
    columns: 13,
    rows: 13,
    backgroundDataUri: undefined,
    backgroundScale: 1,
    tokens: [],
    obstacles: [obstacle],
  }), [grid, metersPerCell, obstacle]);
  const previewLibrary = useMemo<ObstacleLibrary>(() => ({
    items: [previewItem],
    removedPresetIds: [],
  }), [previewItem]);
  const waitingForThumbnail = !item.imageDataUri && !!modelDataUri && !previewImageDataUri && !previewError;

  const chooseModel = async () => {
    const result = await pickBoardModel(['glb', 'stl']);
    if (!result) return;
    if ('error' in result) {
      setMessage(result.error);
      return;
    }
    setModelDataUri(result.model.uri);
    setModelFormat(result.model.format);
    setModelName(result.model.name);
    setPreviewImageDataUri(undefined);
    setPreviewError('');
    setMessage('');
  };

  const save = () => {
    if (!modelDataUri && !item.imageDataUri) {
      setMessage('Add an image or 3D object before saving this obstacle.');
      return;
    }
    const error = onSave({
      ...item,
      modelDataUri,
      modelFormat: modelDataUri ? modelFormat : undefined,
      modelName: modelDataUri ? modelName : undefined,
      modelPreviewDataUri: modelDataUri ? previewImageDataUri : undefined,
    });
    if (error) {
      setMessage(error);
      return;
    }
    onClose();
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
        <View style={{
          width: '100%',
          maxWidth: fullScreen ? undefined : 580,
          flex: fullScreen ? 1 : undefined,
          maxHeight: fullScreen ? undefined : '95%',
          borderWidth: fullScreen ? 0 : 1,
          borderColor: colors.border,
          borderRadius: fullScreen ? 0 : 12,
          backgroundColor: colors.background,
          overflow: 'hidden',
        }}>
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
                3D OBSTACLE OBJECT
              </Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 11, marginTop: 3 }}>
                {item.name}
              </Text>
            </View>
            <Btn compact icon="x" a11y="Close 3D obstacle editor" testID="obstacle-model-editor-close"
              label="" onPress={onClose} />
          </View>
          <ScrollView
            style={fullScreen ? { flex: 1 } : { maxHeight: Math.min(height * 0.82, 760) }}
            contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: fullScreen ? 24 : 12 }}
            keyboardShouldPersistTaps="handled"
          >
            <Section title="MODEL PREVIEW">
              <View style={{
                height: previewHeight,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.border,
                overflow: 'hidden',
              }}>
                <Board3DCanvas
                  key={modelDataUri ?? 'obstacle-model-empty'}
                  board={previewBoard}
                  characters={[]}
                  obstacleLibrary={previewLibrary}
                  selectedId={null}
                  attackerId={null}
                  defenderId={null}
                  activeId={null}
                  initialFocusCell={obstacle}
                  centerRef={previewCenter}
                  panMode={false}
                  cameraControlsEnabled
                  initialCameraDistance={6.5}
                  dragEnabled={false}
                  onTap={() => undefined}
                  onDrop={() => undefined}
                  onFallback={setPreviewError}
                  onPreviewSnapshot={modelDataUri && !item.imageDataUri ? setPreviewImageDataUri : undefined}
                  onPreviewSnapshotError={modelDataUri && !item.imageDataUri ? setPreviewError : undefined}
                />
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
              <Note>{modelName ? `${modelName} (${modelFormat.toUpperCase()})` : 'Choose a GLB or STL file to preview the 3D obstacle.'}</Note>
              {modelDataUri && !item.imageDataUri ? (
                <Note>
                  {previewImageDataUri
                    ? 'A still preview is saved for the obstacle library and 2D map.'
                    : 'The library still picture is being prepared from this preview.'}
                </Note>
              ) : null}
              {previewError ? <Note tone="warn">{previewError}</Note> : null}
              <Row>
                <Btn icon="upload" label={modelDataUri ? 'REPLACE 3D MODEL' : 'ADD GLB / STL MODEL'}
                  testID="obstacle-model-upload" onPress={() => void chooseModel()} />
                {modelDataUri ? (
                  <Btn icon="trash-2" danger label="REMOVE 3D OBJECT"
                    testID="obstacle-model-remove"
                    disabled={!item.imageDataUri}
                    onPress={() => {
                      setModelDataUri(undefined);
                      setModelName(undefined);
                      setPreviewImageDataUri(undefined);
                      setPreviewError('');
                      setMessage('');
                    }} />
                ) : null}
              </Row>
              {modelDataUri && !item.imageDataUri ? (
                <Note>To remove the only object, add an image first so the obstacle still has artwork.</Note>
              ) : null}
            </Section>
            {message ? <Note tone="error">{message}</Note> : null}
            <Row>
              <Btn label="CANCEL" onPress={onClose} />
              <Btn active label="SAVE 3D OBJECT" testID="obstacle-model-save"
                disabled={(!modelDataUri && !item.imageDataUri) || waitingForThumbnail} onPress={save} />
            </Row>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
