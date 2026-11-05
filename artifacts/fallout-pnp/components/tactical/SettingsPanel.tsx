import React, { useState } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  DEFAULT_TACTICAL_GRID_LINE_WIDTH, MAX_BOARD_TOTAL_ASSETS, MAX_TACTICAL_GRID_LINE_WIDTH,
  MIN_TACTICAL_GRID_LINE_WIDTH, type TacticalBoard,
} from '@/data/tacticalBoard';
import { Btn, Label, Note, NumInput, Row, Section, Stepper } from './ui';
import { tr } from './i18n';
import { boardImageAssetTotal, pickBoardImage } from './boardAssets';

const GRID_LINE_COLORS = ['#F2E6C9', '#A7CD8A', '#8DC3D6', '#D7A750', '#D97869', '#AB8FD0'];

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
        <Stepper
          label={tr('GRID LINE WIDTH')}
          value={board.gridLineWidth ?? DEFAULT_TACTICAL_GRID_LINE_WIDTH}
          min={MIN_TACTICAL_GRID_LINE_WIDTH}
          max={MAX_TACTICAL_GRID_LINE_WIDTH}
          step={0.1}
          fmt={n => n.toFixed(1)}
          onChange={n => set({ gridLineWidth: n })}
        />
        <View style={{ gap: 5 }}>
          <Label>{tr('GRID LINE COLOR')}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            <Touch
              testID="combat-map-grid-color-default"
              accessibilityRole="radio"
              accessibilityLabel={tr('Grid line color {0}', tr('Default'))}
              accessibilityState={{ selected: !board.gridLineColor }}
              onPress={() => set({ gridLineColor: undefined })}
              style={{ minWidth: 48, minHeight: 36, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 5, borderWidth: 1, borderColor: !board.gridLineColor ? c.primary : c.border, borderRadius: 7, backgroundColor: c.background }}
            >
              <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: c.text, borderWidth: 1, borderColor: c.border }} />
              <Text style={{ color: c.mutedForeground, fontSize: 8, fontWeight: '700' }}>{tr('Default')}</Text>
            </Touch>
            {GRID_LINE_COLORS.map(color => {
              const selected = board.gridLineColor?.toLowerCase() === color.toLowerCase();
              return (
                <Touch
                  key={color}
                  testID={`combat-map-grid-color-${color.slice(1).toLowerCase()}`}
                  accessibilityRole="radio"
                  accessibilityLabel={tr('Grid line color {0}', color)}
                  accessibilityState={{ selected }}
                  onPress={() => set({ gridLineColor: color })}
                  style={{ minWidth: 38, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: selected ? c.primary : c.border, borderRadius: 7, backgroundColor: c.background }}
                >
                  <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: color, borderWidth: selected ? 2 : 1, borderColor: selected ? c.primary : c.border }} />
                </Touch>
              );
            })}
          </View>
        </View>
        <Label>DIFFICULT TERRAIN (AP MULTIPLIER)</Label>
        <Row>{([1, 2, 3] as const).map(t => <Btn key={t} compact label={`x${t}`} active={board.movementTerrain === t} onPress={() => set({ movementTerrain: t })} />)}</Row>
        <Note>{board.grid === 'square' ? 'Square grids count diagonal steps as one cell (Chebyshev distance).' : 'Hex distance counts cells center to center; range uses the nearest footprint cells.'}</Note>
      </Section>
      <Section title="TERRAIN IMAGE">
        <Row>
          <Btn icon="image" label="UPLOAD TERRAIN" onPress={() => void upBg()} />
          {board.backgroundDataUri ? <Btn icon="rotate-ccw" label="USE DEFAULT DESERT" onPress={() => set({ backgroundDataUri: undefined })} /> : null}
        </Row>
        <Stepper label="TERRAIN SCALE" value={board.backgroundScale} min={0.1} max={10} step={0.1} onChange={n => set({ backgroundScale: n })} />
        <Label>{tr('Image budget {0} / {1} MB', (boardImageAssetTotal(board) / 1e6).toFixed(1), (MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0))}</Label>
        {msg ? <Note tone="error">{msg}</Note> : null}
      </Section>
      <Section title="CINEMATIC CAMERA">
        <Btn
          compact
          icon="video"
          label={tr('CINEMATIC CAMERA')}
          a11y={tr(board.cinematicCameraEnabled ? 'Disable cinematic camera' : 'Enable cinematic camera')}
          active={!!board.cinematicCameraEnabled}
          testID="combat-map-cinematic-camera-toggle"
          onPress={() => set({ cinematicCameraEnabled: !board.cinematicCameraEnabled })}
        />
        <Note>{tr('In 3D, attacks focus on the attacker, follow the first projectile in slow motion, then hold an isometric view of the defender. The camera is inactive in 2D.')}</Note>
      </Section>
    </View>
  );
}
