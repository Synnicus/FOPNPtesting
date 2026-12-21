import React, { useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character } from '@/context/types';
import type { BoardToken, TacticalBoard } from '@/data/tacticalBoard';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { getCompassHeading, stepCompassHeading } from './compassHeading';
import BoardArtworkManagerModal from './BoardArtworkManagerModal';
import FacingDial from './FacingDial';
import Fo3CharacterCreatorModal from './Fo3CharacterCreatorModal';
import { useApp } from '@/context/AppContext';
import { useFo3Assets } from '@/hooks/useFo3Assets';

export default function TokenPanel(props: {
  board: TacticalBoard; characters: readonly Character[]; token: BoardToken | undefined;
  patch: (id: string, p: Partial<BoardToken>) => void;
  onFacingPreview: (characterId: string, facing: number | null) => void;
  onClose: () => void;
}) {
  const c = useColors();
  const { updateCharacter } = useApp();
  const fo3Active = useFo3Assets();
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
  const compassHeading = getCompassHeading(token.facing);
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <FacingDial value={token.facing}
            onChange={facing => props.patch(token.characterId, { facing })}
            onPreview={facing => props.onFacingPreview(token.characterId, facing)}
            precision={1}
            testID="token-facing-dial" />
          <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
            <Stepper
              label={tr('DISPLAY SIZE')}
              value={Math.max(token.width, token.length)}
              min={1}
              max={20}
              fmt={() => token.width === token.length ? String(token.width) : `${token.width} × ${token.length}`}
              testIDPrefix="token-display-size"
              onChange={resizeArtwork}
            />
            <Stepper label={tr('ELEVATION (M)')} value={token.elevation ?? 0} min={-100} max={100} step={0.25}
              testIDPrefix="token-elevation"
              onChange={elevation => props.patch(token.characterId, { elevation })} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Btn compact square icon="minus" label="" a11y={tr('Previous compass direction')} testID="token-facing-step-minus"
                onPress={() => props.patch(token.characterId, { facing: stepCompassHeading(token.facing, -1) })} />
              <Text
                testID="token-facing-compass-value"
                numberOfLines={1}
                style={{ flex: 1, minWidth: 0, color: c.text, fontSize: 10, fontWeight: '800', textAlign: 'center' }}
              >
                {compassHeading.direction}
              </Text>
              <Btn compact square icon="plus" label="" a11y={tr('Next compass direction')} testID="token-facing-step-plus"
                onPress={() => props.patch(token.characterId, { facing: stepCompassHeading(token.facing, 1) })} />
            </View>
          </View>
        </View>
        <Row>
          <Btn
            label={tr('Advanced Visual Settings')}
            testID="board-advanced-manager-open"
            onPress={() => setAdvancedOpen(true)}
          />
        </Row>
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
      {advancedOpen && ch && fo3Active ? (
        <Fo3CharacterCreatorModal
          board={board}
          character={ch}
          token={token}
          onClose={() => setAdvancedOpen(false)}
          onSave={appearance => updateCharacter({ ...ch, fo3Appearance: appearance })}
          onStyleOverrideChange={styleOverride => updateCharacter({
            ...ch,
            boardAppearance: { ...ch.boardAppearance, styleOverride },
          })}
        />
      ) : null}
      {advancedOpen && ch && !fo3Active ? (
        <BoardArtworkManagerModal
          board={board}
          character={ch}
          token={token}
          onClose={() => setAdvancedOpen(false)}
          onStyleOverrideChange={styleOverride => updateCharacter({
            ...ch,
            boardAppearance: { ...ch.boardAppearance, styleOverride },
          })}
          onSave={patch => {
            props.patch(token.characterId, patch);
            setMsg('');
          }}
        />
      ) : null}
    </View>
  );
}
