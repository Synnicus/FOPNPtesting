import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Image, Modal, ScrollView, useWindowDimensions, View } from 'react-native';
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
import { decodeVehicleArtworkDataUri, dominantVisibleArtworkColor, inspectVehicleArtworkTransparency } from '@/data/vehicleArtworkExtrusion';
import { MODEL_COLOR_SWATCHES } from '@/data/modelColorPalette';
import { defaultRaceStandee } from '@/data/raceStandees';
import { getCharacterRaceTagIds } from '@/data/races';
import { useColors } from '@/hooks/useColors';
import { useStaticArtworkUri } from '@/components/useStaticArtworkUri';
import Board3DCanvas from './Board3DCanvas';
import { ColorControl, ModelTransformSlider } from './ModelManagerModal';
import FacingDial from './FacingDial';
import { Btn, Label, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { pickBoardImage } from './boardAssets';

const EMPTY_LIBRARY: ObstacleLibrary = { items: [], removedPresetIds: [] };

export default function BoardArtworkManagerModal({
  board,
  character,
  token,
  onClose,
  onSave,
}: {
  board: TacticalBoard;
  character: Character;
  token: BoardToken;
  onClose: () => void;
  onSave: (patch: Partial<BoardToken>) => void;
}) {
  const colors = useColors();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const vehicle = !!character.vehicle;
  const [draftArtworkUri, setDraftArtworkUri] = useState<string | undefined>(
    () => vehicle ? token.mapIconDataUri ?? token.imageDataUri : token.imageDataUri,
  );
  const [artworkCleared, setArtworkCleared] = useState(false);
  const [imageScale, setImageScale] = useState(token.imageScale ?? 1);
  const [imageOffsetX, setImageOffsetX] = useState(token.imageOffsetX ?? 0);
  const [imageOffsetY, setImageOffsetY] = useState(token.imageOffsetY ?? 0);
  const [facing, setFacing] = useState(token.facing);
  const [modelOffsets, setModelOffsets] = useState({
    modelOffsetX: token.modelOffsetX ?? 0,
    modelOffsetY: token.modelOffsetY ?? 0,
    modelOffsetZ: token.modelOffsetZ ?? 0,
  });
  const [extrusionHeight, setExtrusionHeight] = useState(
    token.extrusionHeight ?? DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  );
  const [artworkModelColor, setArtworkModelColor] = useState<string | undefined>(token.artworkModelColor);
  const [notice, setNotice] = useState('');
  const [previewError, setPreviewError] = useState('');
  const previewCenter = useRef<BoardCell>({ q: 10, r: 10 });

  const fallbackArtwork = vehicle
    ? token.mapIconDataUri ?? token.imageDataUri
    : token.imageDataUri ?? character.portrait ?? defaultRaceStandee(character.race, getCharacterRaceTagIds(character));
  const previewArtworkUri = artworkCleared ? undefined : draftArtworkUri ?? fallbackArtwork;
  const previewDataUri = typeof previewArtworkUri === 'string' ? previewArtworkUri : undefined;
  const staticArtwork = useStaticArtworkUri(previewArtworkUri);
  const sampledColor = useMemo(() => {
    if (!vehicle || !previewDataUri) return undefined;
    const artwork = decodeVehicleArtworkDataUri(previewDataUri);
    const color = artwork ? dominantVisibleArtworkColor(artwork) : null;
    return color === null || color === undefined ? undefined : `#${color.toString(16).padStart(6, '0')}`;
  }, [previewDataUri, vehicle]);
  const displayedModelColor = artworkModelColor ?? sampledColor ?? colors.primary;
  const transparency = useMemo(
    () => vehicle && previewDataUri ? inspectVehicleArtworkTransparency(previewDataUri) : null,
    [previewDataUri, vehicle],
  );

  const previewToken = useMemo<BoardToken>(() => ({
    ...token,
    q: 10,
    r: 10,
    facing,
    imageDataUri: previewDataUri,
    mapIconDataUri: undefined,
    imageScale,
    imageOffsetX,
    imageOffsetY,
    ...modelOffsets,
    extrusionHeight: vehicle ? extrusionHeight : token.extrusionHeight,
    artworkModelColor: vehicle ? artworkModelColor : token.artworkModelColor,
    modelDataUri: undefined,
    modelFormat: undefined,
    modelName: undefined,
  }), [
    artworkModelColor,
    extrusionHeight,
    facing,
    imageOffsetX,
    imageOffsetY,
    imageScale,
    previewDataUri,
    modelOffsets,
    token,
    vehicle,
  ]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    grid: board.grid,
    metersPerCell: board.metersPerCell,
    columns: 20,
    rows: 20,
    backgroundDataUri: undefined,
    backgroundScale: 1,
    tokens: [previewToken],
    obstacles: [],
  }), [board.grid, board.metersPerCell, previewToken]);
  const onPreviewFallback = useCallback((reason: string) => setPreviewError(reason), []);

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
    setNotice('');
    setPreviewError('');
  };

  const save = () => {
    const patch: Partial<BoardToken> = {
      imageDataUri: artworkCleared ? undefined : draftArtworkUri,
      imageScale,
      imageOffsetX,
      imageOffsetY,
    };
    if (vehicle) {
      patch.facing = facing;
      patch.mapIconDataUri = undefined;
      patch.extrusionHeight = extrusionHeight;
      patch.artworkModelColor = artworkModelColor;
      patch.modelOffsetX = modelOffsets.modelOffsetX;
      patch.modelOffsetY = modelOffsets.modelOffsetY;
      patch.modelOffsetZ = modelOffsets.modelOffsetZ;
    }
    onSave(patch);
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
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12, backgroundColor: 'rgba(0,0,0,0.72)' }}>
        <View
          testID="board-artwork-manager"
          style={{
            width: '100%',
            maxWidth: 1040,
            height: '96%',
            maxHeight: 900,
            overflow: 'hidden',
            borderRadius: colors.radius,
            borderWidth: 1,
            borderColor: colors.border,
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
                previewOnlyFacingIndicator={vehicle}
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
              <Section title="BOARD ARTWORK">
                <View
                  testID="board-artwork-preview-controls"
                  style={{
                    flexDirection: vehicle ? 'row' : 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: vehicle ? 12 : 0,
                    marginBottom: 8,
                  }}
                >
                  <View
                    testID="board-artwork-preview"
                    accessibilityLabel={tr('Board artwork preview')}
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
                        resizeMode={vehicle ? 'contain' : (draftArtworkUri || character.portrait ? 'cover' : 'contain')}
                        style={{
                          position: vehicle ? 'relative' : 'absolute',
                          width: vehicle ? '92%' : `${imageScale * 100}%`,
                          height: vehicle ? '92%' : `${imageScale * 100}%`,
                          left: vehicle ? undefined : `${50 - imageScale * 50 + imageOffsetX * 50}%`,
                          top: vehicle ? undefined : `${50 - imageScale * 50 + imageOffsetY * 50}%`,
                          transform: vehicle
                            ? [{ rotate: `${facing}deg` }]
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
                        transform: [{ rotate: `${facing}deg` }],
                      }}>
                        <Feather name="triangle" size={17} color={colors.primary} />
                      </View>
                    ) : null}
                  </View>
                  {vehicle ? (
                    <FacingDial
                      value={facing}
                      onChange={setFacing}
                      onPreview={nextFacing => {
                        if (nextFacing !== null) setFacing(nextFacing);
                      }}
                      testID="board-artwork-facing-dial"
                    />
                  ) : null}
                </View>
                <Note>
                  {vehicle
                    ? tr('The 3D preview uses this artwork and points toward the vehicle’s facing direction.')
                    : tr('This artwork is used only on the combat board. Zoom and crop position change how it fits the token.')}
                </Note>
                <Row>
                  <Btn
                    icon="image"
                    label={tr(isCustomArtwork ? 'REPLACE BOARD ARTWORK' : 'UPLOAD BOARD ARTWORK')}
                    testID="board-artwork-upload"
                    onPress={() => void chooseArtwork()}
                  />
                  {!artworkCleared && (draftArtworkUri || isCustomArtwork) ? (
                    <Btn
                      icon="trash-2"
                      danger
                      label={tr('CLEAR ARTWORK')}
                      testID="board-artwork-clear"
                      onPress={clearArtwork}
                    />
                  ) : null}
                </Row>
                {notice ? <Note tone="error">{notice}</Note> : null}
              </Section>

              {!vehicle ? (
                <Section title="BOARD PORTRAIT">
                  <Note>{tr('Adjust the crop for the board portrait. These controls do not change the character-sheet portrait.')}</Note>
                  <Row>
                    <Stepper
                      label={tr('PORTRAIT ZOOM')}
                      value={imageScale}
                      min={0.25}
                      max={4}
                      step={0.25}
                      onChange={setImageScale}
                    />
                  </Row>
                  <Row>
                    <Stepper label={tr('CROP X')} value={imageOffsetX} min={-1} max={1} step={0.1} onChange={setImageOffsetX} />
                    <Stepper label={tr('CROP Y')} value={imageOffsetY} min={-1} max={1} step={0.1} onChange={setImageOffsetY} />
                  </Row>
                </Section>
              ) : (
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
                  <Label>{tr('POSITION (HEX UNITS)')}</Label>
                  <View style={{ gap: 8 }}>
                    {(['X', 'Y', 'Z'] as const).map(axis => {
                      const key = `modelOffset${axis}` as keyof typeof modelOffsets;
                      return (
                        <ModelTransformSlider
                          key={axis}
                          label={`${axis} ${tr('OFFSET')}`}
                          value={modelOffsets[key]}
                          min={-5}
                          max={5}
                          step={0.05}
                          formatValue={value => value.toFixed(2)}
                          testID={`board-artwork-model-offset-${axis.toLowerCase()}`}
                          onChange={value => setModelOffsets(current => ({ ...current, [key]: value }))}
                        />
                      );
                    })}
                  </View>
                  <Note>{tr('Vehicle artwork height is visual only; it does not change elevation, cover, or occupied cells.')}</Note>
                  <ColorControl
                    title={tr('MODEL COLOR')}
                    value={displayedModelColor}
                    palette={MODEL_COLOR_SWATCHES}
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
              )}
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
