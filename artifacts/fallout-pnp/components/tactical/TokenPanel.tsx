import React, { useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character } from '@/context/types';
import type { BoardToken, TacticalBoard } from '@/data/tacticalBoard';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import BoardArtworkManagerModal from './BoardArtworkManagerModal';
import FacingDial from './FacingDial';

export default function TokenPanel(props: {
  board: TacticalBoard; characters: readonly Character[]; token: BoardToken | undefined;
  patch: (id: string, p: Partial<BoardToken>) => void;
  onFacingPreview: (characterId: string, facing: number | null) => void;
  onClose: () => void;
}) {
  const c = useColors();
  const { token, board } = props;
  const [msg, setMsg] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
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
      <Section
        title="TOKEN SETTINGS"
        action={(
          <TouchableOpacity
            testID="token-settings-close"
            accessibilityRole="button"
            accessibilityLabel={tr('Close token settings')}
            onPress={props.onClose}
            style={{ minWidth: 32, minHeight: 32, padding: 5, alignItems: 'center', justifyContent: 'center' }}
          >
            <Feather name="x" size={18} color={c.text} />
          </TouchableOpacity>
        )}
      >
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
            onPreview={facing => props.onFacingPreview(token.characterId, facing)}
            testID="token-facing-dial" />
        </Row>
        <Row>
          <Btn
            icon="sliders"
            label={tr('ADVANCED')}
            testID="board-advanced-manager-open"
            onPress={() => setAdvancedOpen(true)}
          />
        </Row>
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
      {advancedOpen && ch ? (
        <BoardArtworkManagerModal
          board={board}
          character={ch}
          token={token}
          onClose={() => setAdvancedOpen(false)}
          onSave={patch => {
            props.patch(token.characterId, patch);
            setMsg('');
          }}
        />
      ) : null}
    </View>
  );
}
