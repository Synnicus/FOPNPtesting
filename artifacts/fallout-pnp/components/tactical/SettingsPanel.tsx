import React, { useState } from 'react';
import { View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { MAX_BOARD_TOTAL_ASSETS, type TacticalBoard } from '@/data/tacticalBoard';
import { Btn, Label, Note, NumInput, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { boardAssetTotal, pickBoardImage } from './boardAssets';

export default function SettingsPanel(props: {
  board: TacticalBoard; update: (fn: (b: TacticalBoard) => TacticalBoard) => void;
}) {
  const c = useColors();
  const { board } = props;
  const [msg, setMsg] = useState('');
  const set = (p: Partial<TacticalBoard>) => props.update(b => ({ ...b, ...p }));
  const upBg = async () => {
    const r = await pickBoardImage(board, board.backgroundDataUri?.length ?? 0, 0.8);
    if (!r) return; if ('error' in r) setMsg(r.error); else { setMsg(''); set({ backgroundDataUri: r.uri }); }
  };
  return (
    <View style={{ gap: 8 }}>
      <Section title="GRID">
        <Row>
          <Btn label="HEX" active={board.grid === 'hex'} onPress={() => set({ grid: 'hex' })} />
          <Btn label="SQUARE" active={board.grid === 'square'} onPress={() => set({ grid: 'square' })} />
        </Row>
        <Row>
          <NumInput label="METERS PER CELL" value={board.metersPerCell} onChange={n => n >= 0.25 && n <= 100 && set({ metersPerCell: n })} width={90} />
          <NumInput label="COLUMNS" value={board.columns} onChange={n => Number.isInteger(n) && n >= 10 && n <= 200 && set({ columns: n })} />
          <NumInput label="ROWS" value={board.rows} onChange={n => Number.isInteger(n) && n >= 10 && n <= 200 && set({ rows: n })} />
        </Row>
        <Label>MOVEMENT TERRAIN (AP MULTIPLIER)</Label>
        <Row>{([1, 2, 3] as const).map(t => <Btn key={t} compact label={`x${t}`} active={board.movementTerrain === t} onPress={() => set({ movementTerrain: t })} />)}</Row>
        <Note>{board.grid === 'square' ? 'Square grids count diagonal steps as one cell (Chebyshev distance).' : 'Hex distance counts cells center to center; range uses the nearest footprint cells.'}</Note>
      </Section>
      <Section title="TERRAIN IMAGE">
        <Row>
          <Btn icon="image" label="UPLOAD TERRAIN" onPress={() => void upBg()} />
          {board.backgroundDataUri ? <Btn icon="rotate-ccw" label="USE DEFAULT DESERT" onPress={() => set({ backgroundDataUri: undefined })} /> : null}
        </Row>
        <Stepper label="TERRAIN SCALE" value={board.backgroundScale} min={0.1} max={10} step={0.1} onChange={n => set({ backgroundScale: n })} />
        <Label>{tr('Image budget {0} / {1} MB', (boardAssetTotal(board) / 1e6).toFixed(1), (MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0))}</Label>
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
    </View>
  );
}
