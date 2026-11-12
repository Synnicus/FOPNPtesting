import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character } from '@/context/types';
import {
  createTacticalBoard,
  type BoardCell,
  type BoardToken,
  type ObstacleLibrary,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import Board3DCanvas from './Board3DCanvas';
import { ColorControl } from './ModelColorPicker';
import { Btn, Label, Note, Row, Section } from './ui';
import { tr } from './i18n';
import { pickBoardModel } from './modelAssetPicker';
import { decodeModelDataUri, inspectGlbTexturesAsync } from './modelFormat';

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

const EMPTY_LIBRARY: ObstacleLibrary = { items: [], removedPresetIds: [] };

export function ModelTransformSlider({
  label,
  value,
  min,
  max,
  step,
  testID,
  formatValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  testID: string;
  formatValue: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const colors = useColors();
  const trackWidth = useRef(1);
  const touchGesture = useRef<{
    x: number;
    y: number;
    startLocalX: number;
    hasLocalStart: boolean;
    axis: 'pending' | 'horizontal' | 'vertical';
  } | null>(null);
  const mousePointerId = useRef<number | null>(null);
  const percent = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const precision = Math.max(
    step.toString().split('.')[1]?.length ?? 0,
    min.toString().split('.')[1]?.length ?? 0,
  );
  const updateFromPosition = (x: number) => {
    const ratio = Math.max(0, Math.min(1, x / trackWidth.current));
    const raw = min + ratio * (max - min);
    const rounded = min + Math.round((raw - min) / step) * step;
    onChange(Number(Math.max(min, Math.min(max, rounded)).toFixed(precision)));
  };
  const adjustByStep = (direction: -1 | 1) => {
    onChange(Number(Math.max(min, Math.min(max, value + step * direction)).toFixed(precision)));
  };
  const readTouchPoint = (input: unknown) => {
    const wrapper = input as {
      nativeEvent?: {
        pageX?: number;
        pageY?: number;
        clientX?: number;
        clientY?: number;
        locationX?: number;
        locationY?: number;
        offsetX?: number;
        offsetY?: number;
        touches?: Array<{ pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number; offsetX?: number; offsetY?: number }>;
        changedTouches?: Array<{ pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number; offsetX?: number; offsetY?: number }>;
      };
      currentTarget?: { getBoundingClientRect?: () => { left: number } };
    };
    const event = wrapper.nativeEvent ?? input as {
      pageX?: number;
      pageY?: number;
      clientX?: number;
      clientY?: number;
      locationX?: number;
      locationY?: number;
      offsetX?: number;
      offsetY?: number;
      touches?: Array<{ pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number; offsetX?: number; offsetY?: number }>;
      changedTouches?: Array<{ pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number; offsetX?: number; offsetY?: number }>;
    };
    const point = event.changedTouches?.[0] ?? event.touches?.[0] ?? event;
    const clientX = point.clientX ?? event.clientX;
    const clientY = point.clientY ?? event.clientY;
    let locationX = point.locationX ?? event.locationX ?? point.offsetX ?? event.offsetX;
    if (locationX === undefined && clientX !== undefined) {
      const left = wrapper.currentTarget?.getBoundingClientRect?.().left;
      if (left !== undefined) locationX = clientX - left;
    }
    return {
      x: point.pageX ?? event.pageX ?? clientX ?? locationX ?? 0,
      y: point.pageY ?? event.pageY ?? clientY ?? point.locationY ?? event.locationY ?? point.offsetY ?? event.offsetY ?? 0,
      locationX: locationX !== undefined && Number.isFinite(locationX) ? locationX : undefined,
    };
  };
  const handleTouchMove = (input: unknown) => {
    const gesture = touchGesture.current;
    if (!gesture) return;
    const point = readTouchPoint(input);
    const dx = point.x - gesture.x;
    const dy = point.y - gesture.y;
    if (gesture.axis === 'pending') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        gesture.axis = 'vertical';
        return;
      }
      if (Math.abs(dx) > Math.abs(dy) * 1.15) gesture.axis = 'horizontal';
      else return;
    }
    if (gesture.axis === 'horizontal') updateFromPosition(gesture.startLocalX + dx);
  };
  const finishTouch = (input: unknown) => {
    const gesture = touchGesture.current;
    const point = readTouchPoint(input);
    const dx = point.x - (gesture?.x ?? point.x);
    const dy = point.y - (gesture?.y ?? point.y);
    if (gesture?.axis === 'pending'
      && Math.abs(dx) < 7
      && Math.abs(dy) < 7
      && gesture.hasLocalStart) {
      updateFromPosition(gesture.startLocalX);
    } else if (gesture?.axis === 'horizontal') {
      updateFromPosition(gesture.startLocalX + dx);
    }
    touchGesture.current = null;
  };
  const handlePointerDown = (input: unknown) => {
    const wrapper = input as {
      nativeEvent?: { pointerType?: string; pointerId?: number; button?: number };
      currentTarget?: { setPointerCapture?: (pointerId: number) => void };
    };
    const event = wrapper.nativeEvent ?? {};
    if (event.pointerType !== 'mouse' || (event.button !== undefined && event.button !== 0)) return;
    const point = readTouchPoint(input);
    if (point.locationX === undefined) return;
    const pointerId = event.pointerId ?? 1;
    mousePointerId.current = pointerId;
    touchGesture.current = {
      x: point.x,
      y: point.y,
      startLocalX: point.locationX,
      hasLocalStart: true,
      axis: 'pending',
    };
    if (event.pointerId !== undefined) wrapper.currentTarget?.setPointerCapture?.(event.pointerId);
  };
  const handlePointerMove = (input: unknown) => {
    const event = (input as { nativeEvent?: { pointerType?: string; pointerId?: number } }).nativeEvent ?? {};
    if (event.pointerType !== 'mouse' || mousePointerId.current === null) return;
    if ((event.pointerId ?? 1) !== mousePointerId.current) return;
    handleTouchMove(input);
  };
  const handlePointerFinish = (input: unknown) => {
    const wrapper = input as {
      nativeEvent?: { pointerType?: string; pointerId?: number };
      currentTarget?: { releasePointerCapture?: (pointerId: number) => void };
    };
    const event = wrapper.nativeEvent ?? {};
    if (mousePointerId.current === null) return;
    if (event.pointerId !== undefined && event.pointerId !== mousePointerId.current) return;
    const pointerId = mousePointerId.current;
    finishTouch(input);
    mousePointerId.current = null;
    try {
      wrapper.currentTarget?.releasePointerCapture?.(pointerId);
    } catch {
      // Pointer capture may already have been released by the browser.
    }
  };

  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 9, fontWeight: '800' }}>{label}</Text>
        <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '900', fontVariant: ['tabular-nums'] }}>
          {formatValue(value)}
        </Text>
      </View>
      <View
        testID={testID}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: formatValue(value) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event => adjustByStep(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onLayout={event => { trackWidth.current = Math.max(1, event.nativeEvent.layout.width); }}
        onTouchStart={event => {
          const point = readTouchPoint(event);
          const hasLocalStart = point.locationX !== undefined;
          touchGesture.current = {
            x: point.x,
            y: point.y,
            startLocalX: point.locationX ?? percent * trackWidth.current,
            hasLocalStart,
            axis: 'pending',
          };
        }}
        onTouchMove={event => handleTouchMove(event)}
        onTouchEnd={event => finishTouch(event)}
        onTouchCancel={() => { touchGesture.current = null; }}
        onPointerDown={handlePointerDown as never}
        onPointerMove={handlePointerMove as never}
        onPointerUp={handlePointerFinish as never}
        onPointerCancel={handlePointerFinish as never}
        style={[
          { height: 34, justifyContent: 'center', marginHorizontal: 8 },
          Platform.OS === 'web' ? { touchAction: 'pan-y' } as ViewStyle : null,
        ]}
      >
        <View pointerEvents="none" style={{
          height: 6,
          borderRadius: 3,
          backgroundColor: colors.border,
          overflow: 'hidden',
        }}>
          <View style={{ width: `${percent * 100}%`, height: '100%', backgroundColor: colors.primary }} />
        </View>
        <View pointerEvents="none" style={{
          position: 'absolute',
          left: `${percent * 100}%`,
          width: 18,
          height: 18,
          marginLeft: -9,
          borderRadius: 9,
          borderWidth: 2,
          borderColor: colors.primary,
          backgroundColor: colors.card,
        }} />
      </View>
    </View>
  );
}

export default function ModelManagerModal({
  board,
  character,
  token,
  onClose,
  onSave,
  onVisualBaseContact,
  onVisualTexturePixelSample,
}: {
  board: TacticalBoard;
  character: Character;
  token: BoardToken;
  onClose: () => void;
  onSave: (patch: Partial<BoardToken>) => void;
  onVisualBaseContact?: (contact: {
    characterId: string;
    kind: 'fallback' | 'portrait' | 'glb' | 'stl';
    visibleBottom: number;
    baseTop: number;
    visibleBounds?: {
      min: [number, number, number];
      max: [number, number, number];
    };
    modelScale?: number;
    modelOffsetX?: number;
    modelOffsetY?: number;
    modelOffsetZ?: number;
    modelRotationX?: number;
    modelRotationY?: number;
    modelRotationZ?: number;
    modelColor?: string;
    materialColors?: string[];
    mappedMaterialCount?: number;
    loadedTextureMapCount?: number;
  }) => void;
  onVisualTexturePixelSample?: (sample: {
    characterId: string;
    red: number;
    green: number;
    blue: number;
    matchesExpectedTexture: boolean;
  }) => void;
}) {
  const colors = useColors();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [draft, setDraft] = useState<ModelDraft>(() => ({
    modelDataUri: token.modelDataUri,
    modelFormat: token.modelFormat,
    modelName: token.modelName,
    modelScale: token.modelScale ?? 1,
    modelOffsetX: token.modelOffsetX ?? 0,
    modelOffsetY: token.modelOffsetY ?? 0,
    modelOffsetZ: token.modelOffsetZ ?? 0,
    modelRotationX: token.modelRotationX ?? 0,
    modelRotationY: token.modelRotationY ?? 0,
    modelRotationZ: token.modelRotationZ ?? 0,
    modelColor: token.modelColor ?? colors.primary,
    baseColor: token.baseColor ?? '#111111',
  }));
  const [error, setError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const previewCenter = useRef<BoardCell>({ q: 10, r: 10 });

  const previewToken = useMemo<BoardToken>(() => ({
    ...token,
    ...draft,
    q: 10,
    r: 10,
    facing: 0,
    elevation: 0,
  }), [token, draft]);
  const previewBoard = useMemo<TacticalBoard>(() => ({
    ...createTacticalBoard(),
    grid: board.grid,
    metersPerCell: board.metersPerCell,
    columns: 20,
    rows: 20,
    backgroundDataUri: undefined,
    backgroundScale: 1,
    removeBases: board.removeBases,
    animateStandeeGifs: board.animateStandeeGifs,
    tokens: [previewToken],
    obstacles: [],
  }), [board.animateStandeeGifs, board.grid, board.metersPerCell, board.removeBases, previewToken]);
  const [textureNotice, setTextureNotice] = useState('');
  useEffect(() => {
    let active = true;
    if (!draft.modelDataUri || draft.modelFormat !== 'glb') {
      setTextureNotice('');
      return () => { active = false; };
    }
    try {
      const bytes = decodeModelDataUri(draft.modelDataUri);
      void inspectGlbTexturesAsync(bytes).then(report => {
        if (!active) return;
        setTextureNotice(report.omittedTextureCount
          ? `${tr('This model has {0} embedded texture(s) with an unsupported format or invalid image data; they were omitted from 3D. The 2D standee fallback remains available.', report.omittedTextureCount)} (${report.unsupportedTextureFormats.join(', ') || tr('unknown image format or invalid image data')})`
          : '');
      }).catch(() => { if (active) setTextureNotice(''); });
    } catch {
      setTextureNotice('');
    }
    return () => { active = false; };
  }, [draft.modelDataUri, draft.modelFormat]);
  const onPreviewFallback = useCallback((reason: string) => setPreviewError(reason), []);
  const update = (patch: Partial<ModelDraft>) => setDraft(current => ({ ...current, ...patch }));
  const chooseModel = async () => {
    const result = await pickBoardModel();
    if (!result) return;
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError('');
    setPreviewError('');
    update({
      modelDataUri: result.model.uri,
      modelFormat: result.model.format,
      modelName: result.model.name,
    });
  };
  const save = () => {
    const hasModel = !!draft.modelDataUri && !!draft.modelFormat;
    onSave({
      modelDataUri: hasModel ? draft.modelDataUri : undefined,
      modelFormat: hasModel ? draft.modelFormat : undefined,
      modelName: hasModel ? draft.modelName : undefined,
      modelScale: hasModel ? draft.modelScale : undefined,
      modelOffsetX: hasModel ? draft.modelOffsetX : undefined,
      modelOffsetY: hasModel ? draft.modelOffsetY : undefined,
      modelOffsetZ: hasModel ? draft.modelOffsetZ : undefined,
      modelRotationX: hasModel ? draft.modelRotationX : undefined,
      modelRotationY: hasModel ? draft.modelRotationY : undefined,
      modelRotationZ: hasModel ? draft.modelRotationZ : undefined,
      modelColor: hasModel && draft.modelFormat === 'stl' ? draft.modelColor : undefined,
      baseColor: !character.vehicle ? draft.baseColor : undefined,
    });
    onClose();
  };
  const resetOrientation = () => update({
    modelRotationX: 0,
    modelRotationY: 0,
    modelRotationZ: 0,
  });
  const removeModel = () => update({
    modelDataUri: undefined,
    modelFormat: undefined,
    modelName: undefined,
    modelScale: 1,
    modelOffsetX: 0,
    modelOffsetY: 0,
    modelOffsetZ: 0,
    modelRotationX: 0,
    modelRotationY: 0,
    modelRotationZ: 0,
    modelColor: colors.primary,
  });
  const previewLibrary = EMPTY_LIBRARY;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12, backgroundColor: 'rgba(0,0,0,0.72)' }}>
        <View
          testID="board-model-manager"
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
                {tr('3D MODEL')}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 10, marginTop: 3 }}>
                {character.name}{draft.modelName ? ` · ${draft.modelName}` : ''}
              </Text>
            </View>
            <TouchableOpacity
              testID="board-model-manager-close"
              accessibilityRole="button"
              accessibilityLabel={tr('Close 3D model manager')}
              onPress={onClose}
              style={{ padding: 5 }}
            >
              <Feather name="x" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={{ flex: 1, flexDirection: landscape ? 'row' : 'column', minHeight: 0 }}>
            <View style={{
              flex: landscape ? 1.05 : undefined,
              height: landscape ? '100%' : Math.min(260, Math.max(170, height * 0.28)),
              minWidth: 0,
              borderRightWidth: landscape ? 1 : 0,
              borderBottomWidth: landscape ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
            }}>
              <Board3DCanvas
                board={previewBoard}
                characters={[character]}
                obstacleLibrary={previewLibrary}
                selectedId={null}
                attackerId={null}
                defenderId={null}
                activeId={null}
                centerRef={previewCenter}
                panMode={false}
                cameraControlsEnabled
                initialCameraDistance={6.5}
                dragEnabled={false}
                previewOnlyFacingIndicator
                onVisualBaseContact={onVisualBaseContact}
                onVisualTexturePixelSample={onVisualTexturePixelSample}
                onTap={() => undefined}
                onDrop={() => undefined}
                onFallback={onPreviewFallback}
              />
              {previewError ? (
                <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8, padding: 8, borderRadius: 7, backgroundColor: colors.background }}>
                  <Text style={{ color: colors.destructive, fontSize: 10 }}>{previewError}</Text>
                </View>
              ) : null}
              <View pointerEvents="none" style={{ position: 'absolute', left: 8, top: 8, padding: 6, borderRadius: 6, backgroundColor: colors.background }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{tr('Drag the preview to orbit. Pinch or scroll to zoom.')}</Text>
              </View>
            </View>

            <ScrollView
              style={{ flex: landscape ? 0.95 : 1, minHeight: 0 }}
              contentContainerStyle={{ padding: 10, gap: 9 }}
              keyboardShouldPersistTaps="handled"
            >
              <Section title="MODEL FILE">
                <Note>{draft.modelName
                  ? `${draft.modelName} (${draft.modelFormat?.toUpperCase()})`
                  : tr('No 3D model selected. Choose a GLB or STL file to preview it here.')}</Note>
                {draft.modelDataUri ? (
                  <Note>{tr('{0} is a board-only model. It is included in campaign JSON; the 2D fallback displays the image standee.', draft.modelName ?? draft.modelFormat?.toUpperCase() ?? '3D model')}</Note>
                ) : null}
                <Row>
                  <Btn
                    icon="upload"
                    label={tr(draft.modelDataUri ? 'REPLACE 3D MODEL' : 'UPLOAD 3D MODEL (GLB / STL)')}
                    testID="board-model-upload"
                    onPress={() => void chooseModel()}
                  />
                  {draft.modelDataUri ? (
                    <Btn
                      icon="trash-2"
                      danger
                      label={tr('REMOVE MODEL')}
                      testID="board-model-remove"
                      onPress={removeModel}
                    />
                  ) : null}
                </Row>
              </Section>

              {draft.modelDataUri ? (
                <>
                  <Section title="MODEL TRANSFORM">
                    <ModelTransformSlider
                      label={tr('MODEL SCALE')}
                      value={draft.modelScale}
                      min={0.2}
                      max={3}
                      step={0.1}
                      testID="board-model-scale"
                      formatValue={value => `${value.toFixed(1)}×`}
                      onChange={modelScale => update({ modelScale })}
                    />
                    <Label>{tr('POSITION (HEX UNITS)')}</Label>
                    <View style={{ gap: 8 }}>
                      {(['X', 'Y', 'Z'] as const).map(axis => {
                        const key = `modelOffset${axis}` as const;
                        return (
                          <ModelTransformSlider
                            key={axis}
                            label={`${axis} ${tr('OFFSET')}`}
                            value={draft[key]}
                            min={-5}
                            max={5}
                            step={0.05}
                            formatValue={value => value.toFixed(2)}
                            testID={`board-model-offset-${axis.toLowerCase()}`}
                            onChange={value => update({ [key]: value })}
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
                            value={draft[key]}
                            min={-180}
                            max={180}
                            step={5}
                            formatValue={value => `${value}°`}
                            testID={`board-model-rotation-${axis.toLowerCase()}`}
                            onChange={value => update({ [key]: value })}
                          />
                        );
                      })}
                    </View>
                    <Row>
                      <Btn icon="rotate-ccw" label={tr('RESET ORIENTATION')} testID="board-model-reset"
                        onPress={resetOrientation} />
                    </Row>
                    <Note>{tr('Position offsets use board-world units. Rotate and orbit the model on each axis, then review the preview before saving.')}</Note>
                  </Section>

                  {draft.modelFormat === 'stl' ? (
                    <Section title="STL MODEL COLOR">
                      <ColorControl
                        title={tr('MODEL COLOR')}
                        value={draft.modelColor}
                        testID="board-model-color"
                        onChange={modelColor => update({ modelColor })}
                      />
                    </Section>
                  ) : (
                    <>
                    <Note>{tr('Embedded PNG, JPEG, WebP, and decodable KTX2/Basis textures are shown in 3D; unsupported, external, and invalid images are omitted.')}</Note>
                    <Note>{tr('GLB materials keep their original colors. Model color controls apply to STL files.')}</Note>
                    </>
                  )}
                  {!character.vehicle ? (
                    <Section title="MINIATURE BASE COLOR">
                      <ColorControl
                        title={tr('BASE COLOR')}
                        value={draft.baseColor}
                        testID="board-model-base-color"
                        onChange={baseColor => update({ baseColor })}
                      />
                    </Section>
                  ) : null}
                  {textureNotice ? <Note tone="warn">{textureNotice}</Note> : null}
                </>
              ) : (
                <Note>{tr('Upload a model to adjust its orientation, position, size, and colors.')}</Note>
              )}
              {error ? <Note tone="error">{error}</Note> : null}
              <Row>
                <Btn label={tr('CANCEL')} onPress={onClose} />
                <Btn
                  label={tr('SAVE MODEL SETTINGS')}
                  active
                  disabled={!draft.modelDataUri && !token.modelDataUri}
                  testID="board-model-save"
                  onPress={save}
                />
              </Row>
            </ScrollView>
          </View>
        </View>
      </View>
    </Modal>
  );
}
