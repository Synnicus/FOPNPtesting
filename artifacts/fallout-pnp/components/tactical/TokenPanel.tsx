import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useStaticArtworkUri } from '@/components/useStaticArtworkUri';
import type { Character } from '@/context/types';
import type { BoardToken, TacticalBoard } from '@/data/tacticalBoard';
import { defaultRaceStandee } from '@/data/raceStandees';
import { getCharacterRaceTagIds } from '@/data/races';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { pickBoardImage } from './boardAssets';
import ModelManagerModal from './ModelManagerModal';
import {
  DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MIN_VEHICLE_EXTRUSION_HEIGHT_METERS,
} from '@/data/vehicleArtworkConstants';
import { inspectVehicleArtworkTransparency } from '@/data/vehicleArtworkExtrusion';

export default function TokenPanel(props: {
  board: TacticalBoard; characters: readonly Character[]; token: BoardToken | undefined;
  patch: (id: string, p: Partial<BoardToken>) => void;
}) {
  const c = useColors();
  const { token, board } = props;
  const [msg, setMsg] = useState('');
  const [portraitEditorOpen, setPortraitEditorOpen] = useState(false);
  const [modelManagerOpen, setModelManagerOpen] = useState(false);
  const ch = token ? props.characters.find(x => x.id === token.characterId) : undefined;
  const veh = !!ch?.vehicle;
  const portraitSource = token && !veh
    ? token.imageDataUri ?? ch?.portrait ?? (ch ? defaultRaceStandee(ch.race, getCharacterRaceTagIds(ch)) : undefined)
    : undefined;
  const staticPortrait = useStaticArtworkUri(portraitSource);
  const artworkTransparency = useMemo(
    () => {
      const sourceUri = veh ? token?.mapIconDataUri ?? token?.imageDataUri : undefined;
      return sourceUri ? inspectVehicleArtworkTransparency(sourceUri) : null;
    },
    [veh, token?.mapIconDataUri, token?.imageDataUri],
  );
  if (!token) return <Section title="TOKEN SETTINGS"><Note>Select a combatant and open its settings from the bottom portrait.</Note></Section>;
  const pickSkin = async () => {
    const r = await pickBoardImage(board, token.imageDataUri?.length ?? 0);
    if (!r) return;
    if ('error' in r) setMsg(r.error); else { setMsg(''); props.patch(token.characterId, { imageDataUri: r.uri }); }
  };
  const resizeArtwork = (size: number) => {
    const delta = size - Math.max(token.width, token.length);
    props.patch(token.characterId, {
      width: Math.max(1, Math.min(20, token.width + delta)),
      length: Math.max(1, Math.min(20, token.length + delta)),
    });
  };
  return (
    <View style={{ gap: 8 }}>
      <Section title="TOKEN SETTINGS">
        <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }}>{ch?.name ?? token.characterId}</Text>
        <Row>
          <Stepper
            label={tr('DISPLAY SIZE')}
            value={Math.max(token.width, token.length)}
            min={1}
            max={20}
            fmt={() => token.width === token.length ? String(token.width) : `${token.width} × ${token.length}`}
            onChange={resizeArtwork}
          />
          <Stepper label={tr('ELEVATION (M)')} value={token.elevation ?? 0} min={-100} max={100} step={0.25}
            onChange={elevation => props.patch(token.characterId, { elevation })} />
        </Row>
        {veh ? (
          <Stepper label={tr('DISPLAY HEIGHT (M)')} value={token.extrusionHeight ?? DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS}
            min={MIN_VEHICLE_EXTRUSION_HEIGHT_METERS} max={MAX_VEHICLE_EXTRUSION_HEIGHT_METERS} step={0.1}
            fmt={n => n.toFixed(1)} onChange={extrusionHeight => props.patch(token.characterId, { extrusionHeight })} />
        ) : null}
        {veh ? <Note>{tr('Vehicle artwork height is visual only; it does not change elevation, cover, or occupied cells.')}</Note> : null}
        <Row>
          <FacingDial value={token.facing}
            onChange={facing => props.patch(token.characterId, { facing })} />
        </Row>
        <Row>
          {veh ? (
            <Btn icon="image" label={tr('UPLOAD SKIN (PNG/GIF)')} onPress={() => void pickSkin()} />
          ) : (
            <Btn
              icon="image"
              label={tr('BOARD PORTRAIT')}
              testID="board-portrait-editor-open"
              onPress={() => setPortraitEditorOpen(true)}
            />
          )}
          {veh && token.imageDataUri ? <Btn icon="trash-2" danger label={tr('CLEAR')}
            onPress={() => props.patch(token.characterId, { imageDataUri: undefined })} /> : null}
        </Row>
        {veh && artworkTransparency ? (
          <Note tone={artworkTransparency === 'opaque' || artworkTransparency === 'unsupported' || artworkTransparency === 'unusable' ? 'warn' : undefined}>
            {artworkTransparency === 'transparent'
              ? tr('Transparent pixels detected: artwork-based 3D vehicle shape follows the image.')
              : artworkTransparency === 'opaque'
                ? tr('No transparent pixels detected: artwork-based 3D vehicle appears as a solid rectangular block. Use transparent PNG/GIF for a shape-matched outline.')
                : tr('Transparency could not be confirmed: artwork-based 3D uses a side-silhouette and flat-art fallback, not a shape-matched extrusion. Use transparent PNG/GIF.')}
          </Note>
        ) : null}
        <Row>
          <Btn
            icon="box"
            label={tr('3D MODEL')}
            testID="board-model-manager-open"
            onPress={() => setModelManagerOpen(true)}
          />
        </Row>
        {token.modelDataUri ? (
          <Note>{tr('{0} is active on the 3D board. Open 3D Model to preview and adjust it; the 2D board keeps the character standee.', token.modelName ?? token.modelFormat?.toUpperCase() ?? '3D model')}</Note>
        ) : veh ? (
          <Note>{tr('Skins live only on the board. Transparent PNG and GIF are supported.')}</Note>
        ) : null}
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
      {!veh ? (
        <Modal
          visible={portraitEditorOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setPortraitEditorOpen(false)}
        >
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.68)' }}>
            <View
              testID="board-portrait-editor"
              style={{
                width: '100%',
                maxWidth: 520,
                maxHeight: '90%',
                overflow: 'hidden',
                borderRadius: c.radius,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: c.background,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                    {tr('BOARD PORTRAIT')}
                  </Text>
                  <Text style={{ color: c.text, fontSize: 10, marginTop: 3 }}>
                    {ch?.name ?? token.characterId}
                  </Text>
                </View>
                <TouchableOpacity
                  testID="board-portrait-editor-close"
                  accessibilityRole="button"
                  accessibilityLabel={tr('Close board portrait editor')}
                  onPress={() => setPortraitEditorOpen(false)}
                  style={{ padding: 5 }}
                >
                  <Feather name="x" size={20} color={c.text} />
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={{ padding: 12, gap: 9 }} keyboardShouldPersistTaps="handled">
                <Section title={tr('BOARD ARTWORK')}>
                  <View
                    testID="board-portrait-crop-preview"
                    accessibilityLabel={tr('Board portrait crop preview')}
                    style={{
                      width: 128,
                      height: 128,
                      alignSelf: 'center',
                      overflow: 'hidden',
                      borderRadius: 64,
                      borderWidth: 2,
                      borderColor: c.primary,
                      backgroundColor: c.card,
                      marginBottom: 9,
                    }}
                  >
                    {staticPortrait !== null ? (
                      <Image
                        source={typeof staticPortrait === 'number' ? staticPortrait : { uri: staticPortrait }}
                        resizeMode={token.imageDataUri || ch?.portrait ? 'cover' : 'contain'}
                        style={{
                          position: 'absolute',
                          width: `${(token.imageScale ?? 1) * 100}%`,
                          height: `${(token.imageScale ?? 1) * 100}%`,
                          left: `${50 - (token.imageScale ?? 1) * 50 + (token.imageOffsetX ?? 0) * 50}%`,
                          top: `${50 - (token.imageScale ?? 1) * 50 + (token.imageOffsetY ?? 0) * 50}%`,
                        }}
                      />
                    ) : (
                      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                        <Feather name="user" size={34} color={c.text} />
                      </View>
                    )}
                  </View>
                  <Note>
                    {token.imageDataUri
                      ? tr('This artwork is used only on the combat board. Zoom and crop position change how it fits the token.')
                      : tr('The board currently uses the character portrait or race fallback. Upload artwork to override it on the board only.')}
                  </Note>
                  <Row>
                    <Btn
                      icon="image"
                      label={tr(token.imageDataUri ? 'REPLACE BOARD ARTWORK' : 'UPLOAD BOARD ARTWORK')}
                      testID="board-portrait-upload"
                      onPress={() => void pickSkin()}
                    />
                    {token.imageDataUri ? (
                      <Btn
                        icon="trash-2"
                        danger
                        label={tr('CLEAR ARTWORK')}
                        testID="board-portrait-clear"
                        onPress={() => {
                          props.patch(token.characterId, { imageDataUri: undefined });
                          setMsg('');
                        }}
                      />
                    ) : null}
                  </Row>
                  <Note>{tr('Adjust the crop for the board portrait. These controls do not change the character-sheet portrait.')}</Note>
                  <Row>
                    <Stepper
                      label={tr('PORTRAIT ZOOM')}
                      value={token.imageScale ?? 1}
                      min={0.25}
                      max={4}
                      step={0.25}
                      onChange={imageScale => props.patch(token.characterId, { imageScale })}
                    />
                  </Row>
                  <Row>
                    <Stepper
                      label={tr('CROP X')}
                      value={token.imageOffsetX ?? 0}
                      min={-1}
                      max={1}
                      step={0.1}
                      onChange={imageOffsetX => props.patch(token.characterId, { imageOffsetX })}
                    />
                    <Stepper
                      label={tr('CROP Y')}
                      value={token.imageOffsetY ?? 0}
                      min={-1}
                      max={1}
                      step={0.1}
                      onChange={imageOffsetY => props.patch(token.characterId, { imageOffsetY })}
                    />
                  </Row>
                  {msg ? <Note tone="error">{msg}</Note> : null}
                </Section>
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
      {modelManagerOpen && ch ? (
        <ModelManagerModal
          board={board}
          character={ch}
          token={token}
          onClose={() => setModelManagerOpen(false)}
          onSave={patch => {
            props.patch(token.characterId, patch);
            setMsg('');
          }}
        />
      ) : null}
    </View>
  );
}

function normalizeFacing(value: number) {
  return ((Math.round(value) % 360) + 360) % 360;
}

function FacingDial({ value, onChange }: { value: number; onChange: (facing: number) => void }) {
  const c = useColors();
  const size = 92;
  const center = size / 2;
  const [facing, setFacing] = useState(() => normalizeFacing(value));
  const facingRef = useRef(facing);
  const draggingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (draggingRef.current) return;
    const next = normalizeFacing(value);
    facingRef.current = next;
    setFacing(next);
  }, [value]);

  const updateFromPoint = (x?: number, y?: number) => {
    if (x === undefined || y === undefined) return;
    const dx = x - center;
    const dy = y - center;
    if (Math.hypot(dx, dy) < 8) return;
    const next = normalizeFacing(Math.atan2(dx, -dy) * 180 / Math.PI);
    if (next === facingRef.current) return;
    facingRef.current = next;
    setFacing(next);
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => {
      draggingRef.current = true;
      updateFromPoint(event.nativeEvent.locationX, event.nativeEvent.locationY);
    },
    onPanResponderMove: event => updateFromPoint(event.nativeEvent.locationX, event.nativeEvent.locationY),
    onPanResponderRelease: () => {
      draggingRef.current = false;
      onChangeRef.current(facingRef.current);
    },
    onPanResponderTerminate: () => {
      draggingRef.current = false;
      onChangeRef.current(facingRef.current);
    },
  })).current;

  const adjustAccessible = (change: number) => {
    const next = normalizeFacing(facingRef.current + change);
    facingRef.current = next;
    setFacing(next);
    onChangeRef.current(next);
  };

  return (
    <View style={{ alignItems: 'center', gap: 3 }}>
      <Text style={{ color: c.primary, fontSize: 9, fontWeight: '800', letterSpacing: 0.8 }}>
        {tr('FACING')} · {facing}°
      </Text>
      <View
        testID="token-facing-dial"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={tr('FACING')}
        accessibilityValue={{ min: 0, max: 359, now: facing, text: `${facing}°` }}
        accessibilityActions={[{ name: 'increment', label: tr('FACING') }, { name: 'decrement', label: tr('FACING') }]}
        onAccessibilityAction={event => adjustAccessible(event.nativeEvent.actionName === 'increment' ? 15 : -15)}
        {...responder.panHandlers}
        style={{
          width: size,
          height: size,
          borderRadius: center,
          borderWidth: 2,
          borderColor: c.border,
          backgroundColor: c.background,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <View pointerEvents="none" style={{ position: 'absolute', width: 1, height: 68, backgroundColor: c.border }} />
        <View pointerEvents="none" style={{ position: 'absolute', width: 68, height: 1, backgroundColor: c.border }} />
        <Text pointerEvents="none" style={{ position: 'absolute', top: 3, color: c.primary, fontSize: 8, fontWeight: '900' }}>N</Text>
        <Text pointerEvents="none" style={{ position: 'absolute', right: 4, color: c.mutedForeground, fontSize: 8 }}>E</Text>
        <Text pointerEvents="none" style={{ position: 'absolute', bottom: 3, color: c.mutedForeground, fontSize: 8 }}>S</Text>
        <Text pointerEvents="none" style={{ position: 'absolute', left: 4, color: c.mutedForeground, fontSize: 8 }}>W</Text>
        <Feather
          name="navigation"
          size={24}
          color={c.primary}
          style={{ transform: [{ rotate: `${facing}deg` }] }}
        />
      </View>
    </View>
  );
}
