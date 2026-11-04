import React, { useEffect, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character } from '@/context/types';
import type { BoardToken, TacticalBoard } from '@/data/tacticalBoard';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import ModelManagerModal from './ModelManagerModal';
import BoardArtworkManagerModal from './BoardArtworkManagerModal';

export default function TokenPanel(props: {
  board: TacticalBoard; characters: readonly Character[]; token: BoardToken | undefined;
  patch: (id: string, p: Partial<BoardToken>) => void;
  onFacingPreview: (characterId: string, facing: number | null) => void;
}) {
  const c = useColors();
  const { token, board } = props;
  const [msg, setMsg] = useState('');
  const [artworkManagerOpen, setArtworkManagerOpen] = useState(false);
  const [modelManagerOpen, setModelManagerOpen] = useState(false);
  const ch = token ? props.characters.find(x => x.id === token.characterId) : undefined;
  const veh = !!ch?.vehicle;
  if (!token) return <Section title="TOKEN SETTINGS"><Note>Select a combatant and open its settings from the bottom portrait.</Note></Section>;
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
        <Row>
          <FacingDial value={token.facing}
            onChange={facing => props.patch(token.characterId, { facing })}
            onPreview={facing => props.onFacingPreview(token.characterId, facing)} />
        </Row>
        <Row>
          <Btn
            icon="image"
            label={tr(veh ? 'BOARD ARTWORK' : 'BOARD PORTRAIT')}
            testID="board-artwork-manager-open"
            onPress={() => setArtworkManagerOpen(true)}
          />
        </Row>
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
        ) : null}
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
      {artworkManagerOpen && ch ? (
        <BoardArtworkManagerModal
          board={board}
          character={ch}
          token={token}
          onClose={() => setArtworkManagerOpen(false)}
          onSave={patch => {
            props.patch(token.characterId, patch);
            setMsg('');
          }}
        />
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

function FacingDial({
  value,
  onChange,
  onPreview,
}: {
  value: number;
  onChange: (facing: number) => void;
  onPreview: (facing: number | null) => void;
}) {
  const c = useColors();
  const size = 92;
  const center = size / 2;
  const [facing, setFacing] = useState(() => normalizeFacing(value));
  const facingRef = useRef(facing);
  const draggingRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onPreviewRef = useRef(onPreview);
  onChangeRef.current = onChange;
  onPreviewRef.current = onPreview;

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
    onPreviewRef.current(next);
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
      onPreviewRef.current(null);
    },
    onPanResponderTerminate: () => {
      draggingRef.current = false;
      onChangeRef.current(facingRef.current);
      onPreviewRef.current(null);
    },
  })).current;

  useEffect(() => () => {
    if (draggingRef.current) onPreviewRef.current(null);
  }, []);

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
