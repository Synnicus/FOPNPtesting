import React, { useMemo, useState } from 'react';
import { Image, Modal, ScrollView, View } from 'react-native';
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
import { boardAssetTotal } from './boardAssets';
import { pickBoardModel } from './modelAssetPicker';
import { MAX_BOARD_TOTAL_ASSETS } from '@/data/tacticalBoard';
import { decodeModelDataUri, inspectGlbTextures } from './modelFormat';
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
  const ch = token ? props.characters.find(x => x.id === token.characterId) : undefined;
  const veh = !!ch?.vehicle;
  const portraitSource = token && !veh
    ? token.imageDataUri ?? ch?.portrait ?? (ch ? defaultRaceStandee(ch.race, getCharacterRaceTagIds(ch)) : undefined)
    : undefined;
  const staticPortrait = useStaticArtworkUri(portraitSource);
  const textureNotice = useMemo(() => {
    if (!token?.modelDataUri || token.modelFormat !== 'glb') return '';
    try {
      const report = inspectGlbTextures(decodeModelDataUri(token.modelDataUri));
      return report.omittedTextureCount
        ? tr('This model has {0} unsupported or oversized texture(s). They were omitted from 3D; the 2D image standee fallback remains available.', report.omittedTextureCount)
        : '';
    } catch {
      return '';
    }
  }, [token?.modelDataUri, token?.modelFormat]);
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
  const pickModel = async () => {
    const result = await pickBoardModel();
    if (!result) return;
    if ('error' in result) { setMsg(result.error); return; }
    if (boardAssetTotal(board) - (token.modelDataUri?.length ?? 0) + result.model.uri.length > MAX_BOARD_TOTAL_ASSETS) {
      setMsg(tr('The board asset budget ({0} MB total) would be exceeded. Remove an asset first.', (MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0)));
      return;
    }
    setMsg('');
    props.patch(token.characterId, {
      modelDataUri: result.model.uri,
      modelFormat: result.model.format,
      modelName: result.model.name,
      modelScale: token.modelScale ?? 1,
    });
  };
  return (
    <View style={{ gap: 8 }}>
      <Section title="TOKEN SETTINGS">
        <Text style={{ color: c.text, fontSize: 15, fontWeight: '800' }}>{ch?.name ?? token.characterId}</Text>
        <Note>{tr('Size changes only the artwork; every combatant occupies one cell.')}</Note>
        <Row>
          <Stepper label={tr('DISPLAY WIDTH')} value={token.width} min={1} max={20} onChange={n => props.patch(token.characterId, { width: n })} />
          <Stepper label={tr('DISPLAY LENGTH')} value={token.length} min={1} max={20} onChange={n => props.patch(token.characterId, { length: n })} />
          {veh ? <Stepper label={tr('DISPLAY HEIGHT (M)')} value={token.extrusionHeight ?? DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS}
            min={MIN_VEHICLE_EXTRUSION_HEIGHT_METERS} max={MAX_VEHICLE_EXTRUSION_HEIGHT_METERS} step={0.1}
            fmt={n => n.toFixed(1)} onChange={extrusionHeight => props.patch(token.characterId, { extrusionHeight })} /> : null}
        </Row>
        {veh ? <Note>{tr('Vehicle artwork height is visual only; it does not change elevation, cover, or occupied cells.')}</Note> : null}
        <Row>
          <Stepper label={tr('ELEVATION (M)')} value={token.elevation ?? 0} min={-100} max={100} step={0.25}
            onChange={elevation => props.patch(token.characterId, { elevation })} />
          <Stepper label={tr('FACING')} value={token.facing} min={-3600} max={3600} step={15} fmt={n => `${n}`}
            onChange={n => props.patch(token.characterId, { facing: n })} />
        </Row>
        <Row>
          <Btn compact label="-90" onPress={() => props.patch(token.characterId, { facing: token.facing - 90 })} />
          <Btn compact label="+90" onPress={() => props.patch(token.characterId, { facing: token.facing + 90 })} />
          <Btn compact label="NORTH" onPress={() => props.patch(token.characterId, { facing: 0 })} />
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
          <Btn icon="box" label={tr(token.modelName ? 'REPLACE 3D MODEL' : 'UPLOAD 3D MODEL (GLB / STL)')} onPress={() => void pickModel()} />
          {token.modelDataUri ? <Btn icon="trash-2" danger label={tr('REMOVE MODEL')}
            onPress={() => props.patch(token.characterId, { modelDataUri: undefined, modelFormat: undefined, modelName: undefined, modelScale: 1 })} /> : null}
        </Row>
        {token.modelDataUri ? <Row>
          <Stepper label={tr('MODEL SCALE')} value={token.modelScale ?? 1} min={0.2} max={3} step={0.1}
            onChange={n => props.patch(token.characterId, { modelScale: n })} />
        </Row> : null}
        <Note>{token.modelDataUri
          ? tr('{0} is a board-only model. It is included in campaign JSON; the 2D fallback displays the image standee.', token.modelName ?? token.modelFormat?.toUpperCase() ?? '3D model')
          : veh
            ? tr('Skins live only on the board. Transparent PNG and GIF are supported.')
            : tr('Board framing never changes the character-sheet portrait.')}</Note>
        {token.modelDataUri ? <Note>{tr('GLB models retain up to four embedded PNG/JPEG textures (512 KB each, 1024 px maximum per side). Unsupported textures are omitted; the 2D image standee fallback remains available.')}</Note> : null}
        {textureNotice ? <Note tone="warn">{textureNotice}</Note> : null}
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
    </View>
  );
}
