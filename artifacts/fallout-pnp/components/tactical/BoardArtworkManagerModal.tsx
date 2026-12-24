import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Image, Modal, PanResponder, Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import type { Character } from '@/context/types';
import {
  createTacticalBoard,
  type BoardCell,
  type BoardToken,
  type ObstacleLibrary,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import {
  DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MIN_VEHICLE_EXTRUSION_HEIGHT_METERS,
} from '@/data/vehicleArtworkConstants';
import {
  decodeVehicleArtworkDataUriAsync,
  dominantVisibleArtworkColor,
  inspectDecodedVehicleArtworkTransparency,
  type VehicleArtworkTransparency,
} from '@/data/vehicleArtworkExtrusion';
import { defaultRaceStandee, defaultRaceStandeeOffsetY } from '@/data/raceStandees';
import { defaultTrapIconId, trapIconAsset } from '@/data/trapArtwork';
import { getCharacterRaceTagIds } from '@/data/races';
import { useColors } from '@/hooks/useColors';
import { useStaticArtworkUri } from '@/components/useStaticArtworkUri';
import Board3DCanvas from './Board3DCanvas';
import { ModelTransformSlider } from './ModelManagerModal';
import { ColorControl } from './ModelColorPicker';
import { pickBoardModel } from './modelAssetPicker';
import { decodeModelDataUri, inspectGlbTexturesAsync } from './modelFormat';
import FacingDial from './FacingDial';
import StyleOverrideSwitch from './StyleOverrideSwitch';
import { Btn, Label, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { pickBoardImage } from './boardAssets';

const EMPTY_LIBRARY: ObstacleLibrary = { items: [], removedPresetIds: [] };

type ModelDraft = {
  modelDataUri?: string;
  modelFormat?: 'glb' | 'stl';
  modelName?: string;
  modelScale: number;
  modelOffsetX: number;
  modelOffsetY: number;
  modelOffsetZ: number;
  modelRotationX: number;
  modelRotationY: number;
  modelRotationZ: number;
  modelColor: string;
  baseColor: string;
};

export default function BoardArtworkManagerModal({
  board,
  character,
  token,
  onClose,
  onSave,
  onStyleOverrideChange,
}: {
  board: TacticalBoard;
  character: Character;
  token: BoardToken;
  onClose: () => void;
  onSave: (patch: Partial<BoardToken>, artworkCleared?: boolean) => void;
  onStyleOverrideChange?: (enabled: boolean) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const vehicle = !!character.vehicle;
  const [draftArtworkUri, setDraftArtworkUri] = useState<string | undefined>(
    () => vehicle ? token.mapIconDataUri ?? token.imageDataUri : token.imageDataUri,
  );
  const [artworkCleared, setArtworkCleared] = useState(false);
  const [boardArtworkSource, setBoardArtworkSource] = useState<'boardArtwork' | 'characterPortrait'>(
    () => token.boardArtworkSource === 'characterPortrait'
      ? character.portrait ? 'characterPortrait' : 'boardArtwork'
      : token.boardArtworkSource ?? (token.imageDataUri || !character.portrait ? 'boardArtwork' : 'characterPortrait'),
  );
  const [imageScale, setImageScale] = useState(token.imageScale ?? 1);
  const [iconZoom, setIconZoom] = useState(token.iconZoom ?? token.imageScale ?? 1);
  const [imageOffsetX, setImageOffsetX] = useState(token.imageOffsetX ?? 0);
  const [imageOffsetY, setImageOffsetY] = useState(token.imageOffsetY ?? 0);
  const [standeeScaleX, setStandeeScaleX] = useState(token.standeeScaleX ?? 1);
  const [standeeScaleY, setStandeeScaleY] = useState(token.standeeScaleY ?? 1);
  const [standeeDirectional, setStandeeDirectional] = useState(token.standeeDirectional ?? false);
  const [standeeBillboard, setStandeeBillboard] = useState(token.standeeBillboard ?? true);
  const [standeeRotationY, setStandeeRotationY] = useState(token.standeeRotationY ?? 0);
  const [standeeDirectionPreview, setStandeeDirectionPreview] = useState<{
    characterId: string;
    rotation: number;
  } | null>(null);
  const previewFrameSize = useRef({ width: 118, height: 118 });
  const cropDragOrigin = useRef({ x: 0, y: 0 });
  const cropOffsets = useRef({ x: imageOffsetX, y: imageOffsetY });
  cropOffsets.current = { x: imageOffsetX, y: imageOffsetY };
  const cropPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !vehicle,
    onMoveShouldSetPanResponder: () => !vehicle,
    onPanResponderGrant: () => {
      cropDragOrigin.current = cropOffsets.current;
    },
    onPanResponderMove: (_event, gesture) => {
      const { width: frameWidth, height: frameHeight } = previewFrameSize.current;
      setImageOffsetX(Math.max(-1, Math.min(1, cropDragOrigin.current.x + gesture.dx * 2 / Math.max(1, frameWidth))));
      setImageOffsetY(Math.max(-1, Math.min(1, cropDragOrigin.current.y + gesture.dy * 2 / Math.max(1, frameHeight))));
    },
    onPanResponderTerminationRequest: () => false,
  }), [vehicle]);
  const [artworkRotationY, setArtworkRotationY] = useState(token.artworkRotationY ?? 0);
  const [modelDraft, setModelDraft] = useState<ModelDraft>(() => ({
    modelDataUri: token.modelDataUri,
    modelFormat: token.modelFormat,
    modelName: token.modelName,
    modelScale: token.modelScale ?? 1,
    modelOffsetX: token.modelOffsetX ?? 0,
    modelOffsetY: token.modelOffsetY ?? (character.vehicle ? 0 : defaultRaceStandeeOffsetY(character.race, getCharacterRaceTagIds(character), !!(token.imageDataUri || character.portrait || token.modelDataUri))),
    modelOffsetZ: token.modelOffsetZ ?? 0,
    modelRotationX: token.modelRotationX ?? 0,
    modelRotationY: token.modelRotationY ?? 0,
    modelRotationZ: token.modelRotationZ ?? 0,
    modelColor: token.modelColor ?? colors.primary,
    baseColor: token.baseColor ?? '#111111',
  }));
  const [extrusionHeight, setExtrusionHeight] = useState(
    token.extrusionHeight ?? DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  );
  const [artworkModelColor, setArtworkModelColor] = useState<string | undefined>(token.artworkModelColor);
  const [notice, setNotice] = useState('');
  const [modelNotice, setModelNotice] = useState('');
  const [previewError, setPreviewError] = useState('');
  const previewCenter = useRef<BoardCell>({ q: 10, r: 10 });

  const trapArtwork = character.combatDevice
    ? board.trapArtworkOverrides?.[character.combatDevice.weaponId]
    : undefined;
  const defaultCharacterArtwork = character.combatDevice
    ? trapArtwork?.imageDataUri ?? trapIconAsset(trapArtwork?.iconId ?? defaultTrapIconId(character.combatDevice.weaponId))
    : character.portrait ?? defaultRaceStandee(character.race, getCharacterRaceTagIds(character));
  const fallbackArtwork = vehicle
    ? token.mapIconDataUri ?? token.imageDataUri
    : token.imageDataUri ?? defaultCharacterArtwork;
  const clearedArtworkFallback = vehicle
    ? undefined
    : defaultCharacterArtwork;
  const boardArtworkPreviewUri = artworkCleared
    ? clearedArtworkFallback
    : draftArtworkUri ?? fallbackArtwork;
  const previewArtworkUri = !vehicle && boardArtworkSource === 'characterPortrait'
    ? character.portrait ?? boardArtworkPreviewUri
    : boardArtworkPreviewUri;
  const previewDataUri = typeof previewArtworkUri === 'string' ? previewArtworkUri : undefined;
  const previewUsesBoardArtwork = !vehicle
    && (boardArtworkSource === 'boardArtwork' || !character.portrait);
  const previewStandeeDataUri = vehicle
    ? previewDataUri
    : artworkCleared ? undefined : draftArtworkUri ?? token.imageDataUri;
  const staticArtwork = useStaticArtworkUri(previewArtworkUri);
  const [sampledColor, setSampledColor] = useState<string>();
  const [transparency, setTransparency] = useState<VehicleArtworkTransparency | null>(null);
  useEffect(() => {
    let cancelled = false;
    setSampledColor(undefined);
    setTransparency(null);
    if (!vehicle || !previewDataUri) return () => { cancelled = true; };
    void decodeVehicleArtworkDataUriAsync(previewDataUri).then(artwork => {
      if (cancelled) return;
      const color = artwork ? dominantVisibleArtworkColor(artwork) : null;
      setSampledColor(color === null || color === undefined ? undefined : `#${color.toString(16).padStart(6, '0')}`);
      setTransparency(inspectDecodedVehicleArtworkTransparency(artwork));
    });
    return () => { cancelled = true; };
  }, [previewDataUri, vehicle]);
  const displayedModelColor = artworkModelColor ?? sampledColor ?? colors.primary;

  const previewToken = useMemo<BoardToken>(() => ({
    ...token,
    q: 10,
    r: 10,
    facing: token.facing,
    artworkRotationY,
    imageDataUri: previewStandeeDataUri,
    boardArtworkSource,
    mapIconDataUri: undefined,
    imageScale,
    iconZoom,
    imageOffsetX: undefined,
    imageOffsetY: undefined,
    standeeScaleX,
    standeeScaleY,
    standeeDirectional,
    standeeBillboard,
    standeeRotationY,
    ...modelDraft,
    extrusionHeight: vehicle ? extrusionHeight : token.extrusionHeight,
    artworkModelColor: vehicle ? artworkModelColor : token.artworkModelColor,
  }), [
    artworkModelColor,
    boardArtworkSource,
    extrusionHeight,
    artworkRotationY,
    imageScale,
    iconZoom,
    modelDraft,
    previewStandeeDataUri,
    standeeScaleX,
    standeeScaleY,
    standeeDirectional,
    standeeBillboard,
    standeeRotationY,
    token,
    vehicle,
  ]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    grid: board.grid,
    metersPerCell: board.metersPerCell,
    trapArtworkOverrides: board.trapArtworkOverrides,
    columns: 20,
    rows: 20,
    backgroundDataUri: undefined,
    backgroundScale: 1,
    removeBases: board.removeBases,
    animateStandeeGifs: board.animateStandeeGifs,
    tokens: [previewToken],
    obstacles: [],
  }), [board.animateStandeeGifs, board.grid, board.metersPerCell, board.removeBases, previewToken]);
  const onPreviewFallback = useCallback((reason: string) => setPreviewError(reason), []);
  const updateModel = (patch: Partial<ModelDraft>) => setModelDraft(current => ({ ...current, ...patch }));

  const chooseArtwork = async () => {
    const oldArtwork = vehicle ? token.mapIconDataUri ?? token.imageDataUri : token.imageDataUri;
    const result = await pickBoardImage(board, oldArtwork?.length ?? 0);
    if (!result) return;
    if ('error' in result) {
      setNotice(result.error);
      return;
    }
    setDraftArtworkUri(result.uri);
    setArtworkCleared(false);
    if (!vehicle) setBoardArtworkSource('boardArtwork');
    setNotice('');
    setPreviewError('');
  };

  const chooseModel = async () => {
    const result = await pickBoardModel();
    if (!result) return;
    if ('error' in result) {
      setModelNotice(result.error);
      return;
    }
    setModelNotice('');
    setPreviewError('');
    updateModel({
      modelDataUri: result.model.uri,
      modelFormat: result.model.format,
      modelName: result.model.name,
    });
  };

  const removeModel = () => {
    setModelNotice('');
    updateModel({
      modelDataUri: undefined,
      modelFormat: undefined,
      modelName: undefined,
      modelScale: 1,
      modelRotationX: 0,
      modelRotationY: 0,
      modelRotationZ: 0,
      modelColor: colors.primary,
    });
  };

  const [textureNotice, setTextureNotice] = useState('');
  useEffect(() => {
    let active = true;
    if (!modelDraft.modelDataUri || modelDraft.modelFormat !== 'glb') {
      setTextureNotice('');
      return () => { active = false; };
    }
    try {
      const bytes = decodeModelDataUri(modelDraft.modelDataUri);
      void inspectGlbTexturesAsync(bytes).then(report => {
        if (!active) return;
        setTextureNotice(report.omittedTextureCount
          ? tr('This model has {0} embedded texture(s) with an unsupported format or invalid image data; they were omitted from 3D. The 2D standee fallback remains available.', report.omittedTextureCount)
          : '');
      }).catch(() => { if (active) setTextureNotice(''); });
    } catch {
      setTextureNotice('');
    }
    return () => { active = false; };
  }, [modelDraft.modelDataUri, modelDraft.modelFormat]);

  const save = () => {
    const patch: Partial<BoardToken> = {
      imageDataUri: artworkCleared ? undefined : draftArtworkUri,
      imageScale,
      iconZoom,
      imageOffsetX,
      imageOffsetY,
      standeeScaleX,
      standeeScaleY,
      standeeDirectional,
      standeeBillboard,
      standeeRotationY,
      modelDataUri: modelDraft.modelDataUri,
      modelFormat: modelDraft.modelDataUri ? modelDraft.modelFormat : undefined,
      modelName: modelDraft.modelDataUri ? modelDraft.modelName : undefined,
      modelScale: modelDraft.modelDataUri ? modelDraft.modelScale : undefined,
      modelOffsetX: modelDraft.modelOffsetX,
      modelOffsetY: modelDraft.modelOffsetY,
      modelOffsetZ: modelDraft.modelOffsetZ,
      modelRotationX: modelDraft.modelDataUri ? modelDraft.modelRotationX : undefined,
      modelRotationY: modelDraft.modelDataUri ? modelDraft.modelRotationY : undefined,
      modelRotationZ: modelDraft.modelDataUri ? modelDraft.modelRotationZ : undefined,
      modelColor: modelDraft.modelDataUri && modelDraft.modelFormat === 'stl' ? modelDraft.modelColor : undefined,
      baseColor: !vehicle ? modelDraft.baseColor : undefined,
    };
    if (vehicle) {
      patch.artworkRotationY = artworkRotationY;
      patch.mapIconDataUri = undefined;
      patch.extrusionHeight = extrusionHeight;
      patch.artworkModelColor = artworkModelColor;
    } else {
      patch.boardArtworkSource = boardArtworkSource;
    }
    onSave(patch, artworkCleared);
    onClose();
  };

  const clearArtwork = () => {
    setDraftArtworkUri(undefined);
    setArtworkCleared(true);
    setNotice('');
    setPreviewError('');
  };

  const isCustomArtwork = vehicle
    ? !!(token.mapIconDataUri ?? token.imageDataUri)
    : !!token.imageDataUri;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{
        flex: 1,
        paddingTop: Platform.OS === 'web' ? 67 : insets.top,
        paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom,
        backgroundColor: colors.background,
      }}>
        <View
          testID="board-artwork-manager"
          style={{
            flex: 1,
            width: '100%',
            overflow: 'hidden',
            backgroundColor: colors.background,
          }}
        >
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                {tr('BOARD ARTWORK')}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 10, marginTop: 3 }}>
                {character.name}
              </Text>
            </View>
            <TouchableOpacity
              testID="board-artwork-manager-close"
              accessibilityRole="button"
              accessibilityLabel={tr('Close board artwork editor')}
              onPress={onClose}
              style={{ padding: 5 }}
            >
              <Feather name="x" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={{ flex: 1, flexDirection: landscape ? 'row' : 'column', minHeight: 0 }}>
            <View style={{
              flex: landscape ? 1.05 : undefined,
              height: landscape ? '100%' : Math.min(270, Math.max(190, height * 0.3)),
              minWidth: 0,
              borderRightWidth: landscape ? 1 : 0,
              borderBottomWidth: landscape ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
            }}>
              <Board3DCanvas
                board={previewBoard}
                characters={[character]}
                obstacleLibrary={EMPTY_LIBRARY}
                selectedId={null}
                attackerId={null}
                defenderId={null}
                activeId={null}
                centerRef={previewCenter}
                panMode={false}
                cameraControlsEnabled
                initialCameraDistance={6.5}
                dragEnabled={false}
                previewOnlyFacingIndicator={vehicle || standeeDirectional}
                standeeDirectionPreview={standeeDirectionPreview}
                onTap={() => undefined}
                onDrop={() => undefined}
                onFallback={onPreviewFallback}
              />
              {previewError ? (
                <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8, padding: 8, borderRadius: 7, backgroundColor: colors.background }}>
                  <Text style={{ color: colors.destructive, fontSize: 10 }}>{previewError}</Text>
                </View>
              ) : null}
              {vehicle ? (
                <View pointerEvents="none" style={{
                  position: 'absolute',
                  left: 8,
                  top: 8,
                  padding: 6,
                  borderRadius: 6,
                  backgroundColor: colors.background,
                }}>
                  <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '800' }}>
                    {tr('VEHICLE FACING')}
                  </Text>
                </View>
              ) : null}
            </View>

            <ScrollView
              style={{ flex: 1, minHeight: 0 }}
              contentContainerStyle={{ padding: 12, gap: 10 }}
              keyboardShouldPersistTaps="handled"
            >
              {!vehicle ? (
                <StyleOverrideSwitch
                  value={character.boardAppearance?.styleOverride === true}
                  onValueChange={enabled => onStyleOverrideChange?.(enabled)}
                />
              ) : null}
              <Section title="ICON VISUAL SETTINGS">
                <View
                  testID="board-artwork-preview-controls"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  {!vehicle ? (
                    <Btn
                      compact
                      icon="minus"
                      label=""
                      a11y="Zoom out round icon"
                      testID="board-icon-zoom-out"
                      disabled={iconZoom <= 0.25}
                      onPress={() => setIconZoom(value => Math.max(0.25, Number((value - 0.25).toFixed(2))))}
                    />
                  ) : null}
                  <View
                    testID="board-artwork-preview"
                    accessibilityLabel={tr('Board artwork preview')}
                    accessibilityHint={!vehicle ? 'Hold and drag to adjust the crop.' : undefined}
                    {...(!vehicle ? cropPanResponder.panHandlers : {})}
                    onLayout={event => {
                      previewFrameSize.current = {
                        width: event.nativeEvent.layout.width,
                        height: event.nativeEvent.layout.height,
                      };
                    }}
                    style={{
                      width: vehicle ? 150 : 118,
                      height: vehicle ? 94 : 118,
                      alignSelf: 'center',
                      overflow: 'hidden',
                      borderRadius: vehicle ? 8 : 64,
                      borderWidth: 2,
                      borderColor: colors.primary,
                      backgroundColor: colors.card,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {staticArtwork !== null ? (
                      <Image
                        source={typeof staticArtwork === 'number' ? staticArtwork : { uri: staticArtwork }}
                        resizeMode={vehicle || previewUsesBoardArtwork ? 'contain' : 'cover'}
                        style={{
                          position: vehicle ? 'relative' : 'absolute',
                          width: vehicle ? '92%' : `${iconZoom * 100}%`,
                          height: vehicle ? '92%' : `${iconZoom * 100}%`,
                          left: vehicle ? undefined : `${50 - iconZoom * 50 + imageOffsetX * 50}%`,
                          top: vehicle ? undefined : `${50 - iconZoom * 50 + imageOffsetY * 50}%`,
                          tintColor: character.combatDevice && !previewDataUri ? colors.primary : undefined,
                          transform: vehicle
                            ? [{ rotate: `${artworkRotationY}deg` }]
                            : undefined,
                        }}
                      />
                    ) : (
                      <Feather name={vehicle ? 'truck' : 'user'} size={34} color={colors.text} />
                    )}
                    {vehicle ? (
                      <View pointerEvents="none" style={{
                        position: 'absolute',
                        top: -1,
                        alignSelf: 'center',
                      }}>
                        <Feather name="triangle" size={17} color={colors.primary} />
                      </View>
                    ) : null}
                  </View>
                  {!vehicle ? (
                    <Btn
                      compact
                      icon="plus"
                      label=""
                      a11y="Zoom in round icon"
                      testID="board-icon-zoom-in"
                      disabled={iconZoom >= 4}
                      onPress={() => setIconZoom(value => Math.min(4, Number((value + 0.25).toFixed(2))))}
                    />
                  ) : (
                    <FacingDial
                      value={artworkRotationY}
                      onChange={setArtworkRotationY}
                      onPreview={nextFacing => {
                        if (nextFacing !== null) setArtworkRotationY(nextFacing);
                      }}
                      label={`${tr('BOARD ARTWORK')} ${tr('FACING')}`}
                      testID="board-artwork-facing-dial"
                    />
                  )}
                </View>
                {!vehicle ? (
                  <View style={{ gap: 6, marginBottom: 8 }}>
                    <Label centered>2D ICON SOURCE:</Label>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {([
                        ['boardArtwork', 'BOARD ARTWORK', true],
                        ['characterPortrait', 'CHARACTER PORTRAIT', !!character.portrait],
                      ] as const).map(([source, label, available]) => {
                        const selected = boardArtworkSource === source;
                        return (
                          <TouchableOpacity
                            key={source}
                            testID={`board-artwork-source-${source}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Use ${label.toLowerCase()}`}
                            accessibilityState={{ selected, disabled: !available }}
                            disabled={!available}
                            onPress={() => setBoardArtworkSource(source)}
                            style={{
                              flex: 1,
                              minHeight: 38,
                              justifyContent: 'center',
                              paddingHorizontal: 8,
                              borderRadius: 8,
                              borderWidth: 1.5,
                              borderColor: selected ? colors.primary : colors.border,
                              backgroundColor: selected ? colors.primary : colors.card,
                              opacity: available ? 1 : 0.45,
                            }}
                          >
                            <Text style={{
                              color: selected ? colors.background : colors.text,
                              fontSize: 10,
                              fontWeight: '900',
                              textAlign: 'center',
                            }}>{label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                      Character Portrait changes only the 2D icon; uploaded Board Artwork becomes the 3D standee.
                    </Text>
                  </View>
                ) : null}
                {!vehicle ? (
                  <Note>{tr('This artwork is used only on the combat board. Icon crop changes only the 2D icon; standee fit and position are adjusted separately.')}</Note>
                ) : null}
                <Row>
                  <Btn
                    icon="image"
                    compact
                    label={tr(isCustomArtwork ? 'REPLACE ARTWORK' : 'UPLOAD BOARD ARTWORK')}
                    testID="board-artwork-upload"
                    onPress={() => void chooseArtwork()}
                  />
                  <Btn
                    icon="box"
                    compact
                    label={tr(modelDraft.modelDataUri ? 'REPLACE MODEL' : 'UPLOAD 3D MODEL')}
                    testID="board-model-upload"
                    onPress={() => void chooseModel()}
                  />
                </Row>
                <Row>
                  {!artworkCleared && (draftArtworkUri || isCustomArtwork) ? (
                    <Btn
                      icon="trash-2"
                      danger
                      label={tr('CLEAR ARTWORK')}
                      testID="board-artwork-clear"
                      onPress={clearArtwork}
                    />
                  ) : null}
                  {modelDraft.modelDataUri ? (
                    <Btn
                      icon="trash-2"
                      danger
                      compact
                      label={tr('REMOVE MODEL')}
                      testID="board-model-remove"
                      onPress={removeModel}
                    />
                  ) : null}
                </Row>
                {notice ? <Note tone="error">{notice}</Note> : null}
                {modelNotice ? <Note tone="error">{modelNotice}</Note> : null}
              </Section>

              {modelDraft.modelDataUri ? (
                <>
                  <Section title="MODEL TRANSFORM">
                    <Note>
                      {tr(
                        '{0} is a board-only model. It is included in campaign JSON; the 2D fallback displays the image standee.',
                        modelDraft.modelName ?? modelDraft.modelFormat?.toUpperCase() ?? '3D model',
                      )}
                    </Note>
                    <ModelTransformSlider
                      label={tr('MODEL SCALE')}
                      value={modelDraft.modelScale}
                      min={0.2}
                      max={3}
                      step={0.1}
                      testID="board-model-scale"
                      formatValue={value => `${value.toFixed(1)}×`}
                      onChange={modelScale => updateModel({ modelScale })}
                    />
                    <Label>{tr('POSITION (HEX UNITS)')}</Label>
                    <View style={{ gap: 8 }}>
                      {(['X', 'Y', 'Z'] as const).map(axis => {
                        const key = `modelOffset${axis}` as const;
                        return (
                          <ModelTransformSlider
                            key={axis}
                            label={`${axis} ${tr('OFFSET')}`}
                            value={modelDraft[key]}
                            min={-5}
                            max={5}
                            step={0.05}
                            formatValue={value => value.toFixed(2)}
                            testID={`board-model-offset-${axis.toLowerCase()}`}
                            onChange={value => updateModel({ [key]: value })}
                          />
                        );
                      })}
                    </View>
                    <Label>{tr('ROTATION (DEGREES)')}</Label>
                    <View style={{ gap: 8 }}>
                      {(['X', 'Y', 'Z'] as const).map(axis => {
                        const key = `modelRotation${axis}` as const;
                        return (
                          <ModelTransformSlider
                            key={axis}
                            label={`${axis} ${tr('ROTATION')}`}
                            value={modelDraft[key]}
                            min={-180}
                            max={180}
                            step={5}
                            formatValue={value => `${value}°`}
                            testID={`board-model-rotation-${axis.toLowerCase()}`}
                            onChange={value => updateModel({ [key]: value })}
                          />
                        );
                      })}
                    </View>
                    <Row>
                      <Btn
                        icon="rotate-ccw"
                        label={tr('RESET ORIENTATION')}
                        testID="board-model-reset"
                        onPress={() => updateModel({ modelRotationX: 0, modelRotationY: 0, modelRotationZ: 0 })}
                      />
                    </Row>
                    <Note>{tr('Position offsets use board-world units. Rotate and orbit the model on each axis, then review the preview before saving.')}</Note>
                    {modelDraft.modelFormat === 'stl' ? (
                      <ColorControl
                        title={tr('MODEL COLOR')}
                        value={modelDraft.modelColor}
                        testID="board-model-color"
                        onChange={modelColor => updateModel({ modelColor })}
                      />
                    ) : (
                      <>
                        <Note>{tr('Embedded PNG, JPEG, WebP, and decodable KTX2/Basis textures are shown in 3D; unsupported, external, and invalid images are omitted.')}</Note>
                        <Note>{tr('GLB materials keep their original colors. Model color controls apply to STL files.')}</Note>
                      </>
                    )}
                    {!vehicle ? (
                      <ColorControl
                        title={tr('BASE COLOR')}
                        value={modelDraft.baseColor}
                        testID="board-model-base-color"
                        onChange={baseColor => updateModel({ baseColor })}
                      />
                    ) : null}
                    {textureNotice ? <Note tone="warn">{textureNotice}</Note> : null}
                  </Section>
                </>
              ) : null}

              {!vehicle && !modelDraft.modelDataUri ? (
                <Section title="STANDEE VISUAL SETTINGS">
                  <Note>{tr('Width and height adjust only the 3D standee bounds. X and Z move it across the base; Y raises or sinks it. The round 2D icon is unchanged.')}</Note>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 7 }}>
                    <Btn
                      compact
                      icon="compass"
                      label={tr('SET DIRECTION')}
                      active={standeeDirectional}
                      testID="board-standee-direction-toggle"
                      a11y={tr('Set standee direction')}
                      onPress={() => {
                        setStandeeDirectional(value => !value);
                        setStandeeDirectionPreview(null);
                      }}
                    />
                    {standeeDirectional ? (
                      <Btn
                        compact
                        icon="repeat"
                        label={tr('2.5 D')}
                        active={standeeBillboard}
                        testID="board-standee-2-5d-toggle"
                        a11y={tr('Make the standee face the camera and mirror behind its direction')}
                        onPress={() => setStandeeBillboard(value => !value)}
                      />
                    ) : (
                      <View style={{ flex: 1, minWidth: 140 }}>
                        <Note>{tr('Set Direction makes your sprite stay facing the same direction from different camera angles.')}</Note>
                      </View>
                    )}
                  </View>
                  {standeeDirectional ? (
                    <>
                      <View style={{ alignItems: 'center', marginTop: 8 }}>
                        <FacingDial
                          value={standeeRotationY}
                          label={tr('STANDEE DIRECTION')}
                          showReadout={false}
                          testID="board-standee-direction-dial"
                          onChange={setStandeeRotationY}
                          onPreview={rotation => setStandeeDirectionPreview(
                            rotation === null ? null : { characterId: character.id, rotation },
                          )}
                        />
                      </View>
                    </>
                  ) : null}
                  <Stepper
                    label={tr('STANDEE ZOOM')}
                    value={imageScale}
                    min={0.25}
                    max={4}
                    step={0.25}
                    fmt={value => `${value.toFixed(2)}×`}
                    testIDPrefix="board-standee-zoom"
                    onChange={setImageScale}
                  />
                  <Row>
                    <Stepper
                      label={tr('STANDEE WIDTH')}
                      value={standeeScaleX}
                      min={0.25}
                      max={4}
                      step={0.25}
                      fmt={value => `${value.toFixed(2)}×`}
                      onChange={setStandeeScaleX}
                    />
                    <Stepper
                      label={tr('STANDEE HEIGHT')}
                      value={standeeScaleY}
                      min={0.25}
                      max={4}
                      step={0.25}
                      fmt={value => `${value.toFixed(2)}×`}
                      onChange={setStandeeScaleY}
                    />
                  </Row>
                  <Label>{tr('POSITION OFFSET')}</Label>
                  <View style={{ gap: 8 }}>
                    {(['X', 'Y', 'Z'] as const).map(axis => {
                      const key = `modelOffset${axis}` as const;
                      return (
                        <ModelTransformSlider
                          key={axis}
                          label={`${axis} ${tr('OFFSET')}`}
                          value={modelDraft[key]}
                          min={-2}
                          max={2}
                          step={0.05}
                          formatValue={value => value.toFixed(2)}
                          testID={`board-standee-offset-${axis.toLowerCase()}`}
                          onChange={value => updateModel({ [key]: value })}
                        />
                      );
                    })}
                  </View>
                </Section>
              ) : vehicle ? (
                <Section title="GENERATED VEHICLE MODEL">
                  <Stepper
                    label={tr('DISPLAY HEIGHT (M)')}
                    value={extrusionHeight}
                    min={MIN_VEHICLE_EXTRUSION_HEIGHT_METERS}
                    max={MAX_VEHICLE_EXTRUSION_HEIGHT_METERS}
                    step={0.1}
                    fmt={value => value.toFixed(1)}
                    onChange={setExtrusionHeight}
                  />
                  {!modelDraft.modelDataUri ? (
                    <>
                      <Label>{tr('POSITION (HEX UNITS)')}</Label>
                      <View style={{ gap: 8 }}>
                        {(['X', 'Y', 'Z'] as const).map(axis => {
                          const key = `modelOffset${axis}` as const;
                          return (
                            <ModelTransformSlider
                              key={axis}
                              label={`${axis} ${tr('OFFSET')}`}
                              value={modelDraft[key]}
                              min={-5}
                              max={5}
                              step={0.05}
                              formatValue={value => value.toFixed(2)}
                              testID={`board-artwork-model-offset-${axis.toLowerCase()}`}
                              onChange={value => updateModel({ [key]: value })}
                            />
                          );
                        })}
                      </View>
                    </>
                  ) : null}
                  <Note>{tr('Vehicle artwork height is visual only; it does not change elevation, cover, or occupied cells.')}</Note>
                  <ColorControl
                    title={tr('MODEL COLOR')}
                    value={displayedModelColor}
                    testID="board-artwork-model-color"
                    onChange={setArtworkModelColor}
                  />
                  <Note>
                    {sampledColor
                      ? tr('The default side color is sampled from visible artwork pixels: {0}', sampledColor)
                      : tr('The default side color uses the current theme when artwork pixels cannot be sampled.')}
                  </Note>
                  {artworkModelColor ? (
                    <Btn
                      icon="rotate-ccw"
                      label={tr('USE SAMPLED COLOR')}
                      testID="board-artwork-use-sampled-color"
                      onPress={() => setArtworkModelColor(undefined)}
                    />
                  ) : null}
                  {transparency ? (
                    <Note tone={transparency === 'opaque' || transparency === 'unsupported' || transparency === 'unusable' ? 'warn' : undefined}>
                      {transparency === 'transparent'
                        ? tr('Transparent pixels detected: artwork-based 3D vehicle shape follows the image.')
                        : transparency === 'opaque'
                          ? tr('No transparent pixels detected: artwork-based 3D vehicle appears as a solid rectangular block. Use transparent PNG/GIF for a shape-matched outline.')
                          : tr('Transparency could not be confirmed: artwork-based 3D uses a side-silhouette and flat-art fallback, not a shape-matched extrusion. Use transparent PNG/GIF.')}
                    </Note>
                  ) : null}
                </Section>
              ) : null}
            </ScrollView>
          </View>

          <View style={{ paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: colors.border }}>
            <Row>
              <Btn icon="x" label={tr('CANCEL')} onPress={onClose} />
              <Btn icon="check" label={tr('SAVE')} testID="board-artwork-save" onPress={save} />
            </Row>
          </View>
        </View>
      </View>
    </Modal>
  );
}
