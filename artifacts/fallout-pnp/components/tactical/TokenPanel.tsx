import React, { useState } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { Character } from '@/context/types';
import type { BoardToken, TacticalBoard } from '@/data/tacticalBoard';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import ModelManagerModal from './ModelManagerModal';
import BoardArtworkManagerModal from './BoardArtworkManagerModal';
import FacingDial from './FacingDial';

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
            onPreview={facing => props.onFacingPreview(token.characterId, facing)}
            testID="token-facing-dial" />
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
