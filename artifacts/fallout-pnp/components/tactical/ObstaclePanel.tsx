import React, { useState } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text, LocalizedTextInput as TextInput } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { MAX_BOARD_TOTAL_ASSETS, type BoardObstacle, type TacticalBoard } from '@/data/tacticalBoard';
import { translateText } from '@/data/localization';
import { Btn, Note, Row, Section, Stepper } from './ui';
import { boardAssetTotal, pickBoardImage } from './boardAssets';
import { tr } from './i18n';

export default function ObstaclePanel(props: {
  board: TacticalBoard;
  update: (fn: (board: TacticalBoard) => TacticalBoard) => void;
  obstacleId: string | null;
  onObstacle: (id: string | null) => void;
  centerCell: { q: number; r: number };
}) {
  const colors = useColors();
  const { board } = props;
  const [message, setMessage] = useState('');
  const obstacle = board.obstacles.find(item => item.id === props.obstacleId);
  const patchObstacle = (patch: Partial<BoardObstacle>) => props.update(current => ({
    ...current,
    obstacles: current.obstacles.map(item => item.id === props.obstacleId ? { ...item, ...patch } : item),
  }));

  const uploadObstacle = async () => {
    const result = await pickBoardImage(board);
    if (!result) return;
    if ('error' in result) { setMessage(result.error); return; }
    if (board.obstacles.length >= 100) { setMessage('The board holds at most 100 obstacles.'); return; }
    const id = `obs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setMessage('');
    props.update(current => ({
      ...current,
      obstacles: [...current.obstacles, {
        id,
        name: result.name || translateText('Obstacle'),
        imageDataUri: result.uri,
        ...props.centerCell,
        width: 2,
        length: 2,
        facing: 0,
      }],
    }));
    props.onObstacle(id);
  };

  return (
    <Section title="OBSTACLE STICKERS">
      <Note tone="warn">Visual only. Obstacles do not block movement or sight, grant cover, or trigger collisions.</Note>
      <Row>
        <Btn icon="plus" label="UPLOAD OBSTACLE" onPress={() => void uploadObstacle()} />
        {board.obstacles.map(item => (
          <Btn key={item.id} compact label={item.name} active={item.id === props.obstacleId} onPress={() => props.onObstacle(item.id)} />
        ))}
      </Row>
      {obstacle ? (
        <View style={{ gap: 8 }}>
          <TextInput value={obstacle.name} onChangeText={name => patchObstacle({ name })} accessibilityLabel="Obstacle name"
            style={{ color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 7, padding: 8, backgroundColor: colors.background }} />
          <Row>
            <Stepper label="WIDTH" value={obstacle.width} min={1} max={20} onChange={width => patchObstacle({ width })} />
            <Stepper label="LENGTH" value={obstacle.length} min={1} max={20} onChange={length => patchObstacle({ length })} />
            <Stepper label="ROTATE" value={obstacle.facing} min={-3600} max={3600} step={15} onChange={facing => patchObstacle({ facing })} />
          </Row>
          <Row>
            <Btn compact icon="arrow-left" label="" onPress={() => patchObstacle({ q: obstacle.q - 1 })} />
            <Btn compact icon="arrow-right" label="" onPress={() => patchObstacle({ q: obstacle.q + 1 })} />
            <Btn compact icon="arrow-up" label="" onPress={() => patchObstacle({ r: obstacle.r - 1 })} />
            <Btn compact icon="arrow-down" label="" onPress={() => patchObstacle({ r: obstacle.r + 1 })} />
            <Btn compact icon="trash-2" danger label={tr('DELETE')} onPress={() => {
              props.update(current => ({ ...current, obstacles: current.obstacles.filter(item => item.id !== obstacle.id) }));
              props.onObstacle(null);
            }} />
          </Row>
        </View>
      ) : null}
      {message ? <Note tone="error">{message}</Note> : null}
      <Note>{tr('Image budget {0} / {1} MB', (boardAssetTotal(board) / 1e6).toFixed(1), (MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0))}</Note>
    </Section>
  );
}
