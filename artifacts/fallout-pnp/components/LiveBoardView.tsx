import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Image as SvgImage, Line, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useMultiplayer } from '@/context/MultiplayerContext';
import { boardPlaneDimensions, cellPoint, type BoardCell } from '@/data/tacticalBoard';
import type { SyncEvent } from '@/data/multiplayerSync';

const CELL = 32;
const MOVE_MS = 450;
const FLASH_MS = 700;
const FLOAT_MS = 1100;

interface Effect { id: number; at: number; event: SyncEvent }

const hexPoints = (cx: number, cy: number) => Array.from({ length: 6 }, (_, k) => {
  const a = (60 * k - 30) * Math.PI / 180;
  const r = CELL / Math.sqrt(3);
  return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

/**
 * Read-only 2D view of the GM's live board, fed by full-state sync, deltas and animation events.
 * It animates moves, attacks, damage, healing and stance changes as the GM plays them.
 */
export default function LiveBoardView() {
  const c = useColors();
  const m = useMultiplayer();
  const board = m.syncedBoard;
  const [effects, setEffects] = useState<Effect[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const nextId = useRef(1);

  useEffect(() => m.subscribeSyncEvents(events => {
    const at = Date.now();
    setEffects(current => [...current.filter(item => at - item.at < FLOAT_MS), ...events.map(event => ({ id: nextId.current++, at, event }))].slice(-60));
  }), [m]);

  const active = effects.some(effect => now - effect.at < FLOAT_MS);
  useEffect(() => {
    if (!active) return undefined;
    let frame = 0;
    const tick = () => { setNow(Date.now()); frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  const layout = useMemo(() => {
    if (!board) return null;
    const grid = board.board.grid;
    const extent = boardPlaneDimensions(board.board.columns, board.board.rows, grid, CELL);
    const pad = CELL;
    return { grid, x: -CELL / 2 - pad / 2, y: -CELL / 2 - pad / 2, width: extent.width + pad, height: extent.height + pad, extent };
  }, [board]);

  if (!board || !layout) {
    return <Text testID="live-board-waiting" style={{ color: c.mutedForeground, fontSize: 10 }}>Waiting for the GM's board…</Text>;
  }

  const { grid } = layout;
  const point = (cell: BoardCell) => cellPoint(cell, grid, CELL);
  const names = new Map((m.snapshot?.characters ?? []).map(character => [character.id, character]));
  const tokenPoint = (characterId: string, cell: BoardCell) => {
    const move = effects.find(effect => effect.event.kind === 'move' && effect.event.characterId === characterId && now - effect.at < MOVE_MS);
    if (move?.event.kind === 'move') {
      const t = Math.min(1, (now - move.at) / MOVE_MS);
      const from = point(move.event.from);
      const to = point(move.event.to);
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    }
    return point(cell);
  };
  const cellShape = (cell: BoardCell, key: string, fill: string, opacity: number, stroke: string) => {
    const p = point(cell);
    return grid === 'hex'
      ? <Polygon key={key} points={hexPoints(p.x, p.y)} fill={fill} fillOpacity={opacity} stroke={stroke} strokeWidth={0.6} />
      : <Rect key={key} x={p.x - CELL / 2} y={p.y - CELL / 2} width={CELL} height={CELL} fill={fill} fillOpacity={opacity} stroke={stroke} strokeWidth={0.6} />;
  };
  const gridCells: BoardCell[] = [];
  for (let r = 0; r < board.board.rows; r++) for (let q = 0; q < board.board.columns; q++) gridCells.push({ q, r });

  return (
    <View testID="live-board" style={{ gap: 4 }}>
      <Svg width="100%" height={300} viewBox={`${layout.x} ${layout.y} ${layout.width} ${layout.height}`} preserveAspectRatio="xMidYMid meet"
        style={{ backgroundColor: c.background, borderWidth: 1, borderColor: c.border }}>
        {board.board.backgroundDataUri ? (
          <SvgImage href={board.board.backgroundDataUri} x={-CELL / 2} y={-CELL / 2} width={layout.extent.width} height={layout.extent.height} preserveAspectRatio="xMidYMid slice" />
        ) : null}
        {gridCells.map(cell => cellShape(cell, `g${cell.q},${cell.r}`, 'transparent', 0, c.border))}
        {board.board.obstacles.flatMap(obstacle => {
          const cells = obstacle.occupiedCells
            ?? Array.from({ length: Math.max(1, obstacle.width) * Math.max(1, obstacle.length) }, (_, i) => ({
              q: obstacle.q + (i % Math.max(1, obstacle.width)), r: obstacle.r + Math.floor(i / Math.max(1, obstacle.width)),
            }));
          const color = obstacle.blocksMovement ? c.destructive : c.mutedForeground;
          return cells.map(cell => cellShape(cell, `o${obstacle.id}:${cell.q},${cell.r}`, color, 0.35, color));
        })}
        {board.board.tokens.map(token => {
          const info = names.get(token.characterId);
          const p = tokenPoint(token.characterId, token);
          const radius = CELL * 0.44 * Math.max(token.width, token.length);
          const down = !!info && info.currentHp <= 0;
          const color = info?.type === 'pc' ? c.primary : c.destructive;
          return (
            <React.Fragment key={token.characterId}>
              <Circle cx={p.x} cy={p.y} r={radius} fill={color} fillOpacity={down ? 0.15 : 0.55} stroke={color} strokeWidth={1.5} />
              {token.imageDataUri ? (
                <SvgImage href={token.imageDataUri} x={p.x - radius} y={p.y - radius} width={radius * 2} height={radius * 2} opacity={down ? 0.35 : 1} preserveAspectRatio="xMidYMid slice" />
              ) : null}
              <SvgText x={p.x} y={p.y + radius + 9} fontSize={8} fill={c.foreground} textAnchor="middle">
                {down ? `${info?.name ?? ''} ✕` : info?.name ?? ''}
              </SvgText>
            </React.Fragment>
          );
        })}
        {effects.map(effect => {
          const age = now - effect.at;
          const event = effect.event;
          const token = (id: string) => board.board.tokens.find(item => item.characterId === id);
          if (event.kind === 'attack' && age < FLASH_MS) {
            const a = token(event.attackerId);
            const d = event.defenderId ? token(event.defenderId) : undefined;
            if (!a || !d) return null;
            const from = point(a);
            const to = point(d);
            return <Line key={effect.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={c.destructive} strokeWidth={2} strokeOpacity={1 - age / FLASH_MS} />;
          }
          if ((event.kind === 'damage' || event.kind === 'heal' || event.kind === 'stance') && age < FLOAT_MS) {
            const t = token(event.characterId);
            if (!t) return null;
            const p = point(t);
            const label = event.kind === 'stance' ? event.stance.toUpperCase() : `${event.kind === 'damage' ? '-' : '+'}${event.amount}`;
            const color = event.kind === 'heal' ? c.primary : event.kind === 'damage' ? c.destructive : c.foreground;
            return (
              <SvgText key={effect.id} x={p.x} y={p.y - CELL * 0.5 - (age / FLOAT_MS) * 16} fontSize={11} fontWeight="bold" fill={color} fillOpacity={1 - age / FLOAT_MS} textAnchor="middle">
                {label}
              </SvgText>
            );
          }
          return null;
        })}
      </Svg>
      <Text testID="live-board-status" style={{ color: c.mutedForeground, fontSize: 9 }}>
        {board.mapName} · {board.board.tokens.length} tokens · {board.board.obstacles.length} objects
        {m.syncProgress.total > 0 ? ` · images ${m.syncProgress.have}/${m.syncProgress.total}` : ''}
      </Text>
    </View>
  );
}
