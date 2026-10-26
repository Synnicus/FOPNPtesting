import React, { useState } from 'react';
import { View } from 'react-native';
import { Asset } from 'expo-asset';
import { LocalizedText as Text, LocalizedTextInput as TextInput } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import {
  MAX_BOARD_ASSET_LENGTH, MAX_BOARD_TOTAL_ASSETS, isBoardImage, obstacleOccupiedCells,
  type BoardObstacle, type TacticalBoard,
} from '@/data/tacticalBoard';
import { translateText } from '@/data/localization';
import { Btn, Label, Note, NumInput, Row, Section, Stepper } from './ui';
import { boardAssetTotal, pickBoardImage, readBoardAssetBase64 } from './boardAssets';
import { tr } from './i18n';

const SAMPLE_OBSTACLES = [
  { name: 'Cracked boulder', image: require('../../assets/images/obstacle-rock-boulder.png'), width: 2, length: 2 },
  { name: 'Rock formation', image: require('../../assets/images/obstacle-rock-formation.png'), width: 3, length: 2 },
  { name: 'Junk pile', image: require('../../assets/images/obstacle-junk-pile.png'), width: 2, length: 2 },
  { name: 'Junk fence', image: require('../../assets/images/obstacle-junk-fence.png'), width: 4, length: 1 },
];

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
  const [cellQ, setCellQ] = useState(0);
  const [cellR, setCellR] = useState(0);
  const obstacle = board.obstacles.find(item => item.id === props.obstacleId);
  const patchObstacle = (patch: Partial<BoardObstacle>) => props.update(current => ({
    ...current,
    obstacles: current.obstacles.map(item => item.id === props.obstacleId ? { ...item, ...patch } : item),
  }));

  const addObstacle = (name: string, imageDataUri: string, width = 2, length = 2) => {
    if (board.obstacles.length >= 100) { setMessage('The board holds at most 100 obstacles.'); return; }
    if (!isBoardImage(imageDataUri) || imageDataUri.length > MAX_BOARD_ASSET_LENGTH
      || boardAssetTotal(board) + imageDataUri.length > MAX_BOARD_TOTAL_ASSETS) {
      setMessage('This image exceeds the board image budget or is not a valid board image. Remove an image or choose a smaller PNG.');
      return;
    }
    const id = `obs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setMessage('');
    props.update(current => ({
      ...current,
      obstacles: [...current.obstacles, {
        id, name, imageDataUri, ...props.centerCell, width, length, facing: 0,
        height: 2, elevation: 0,
        blocksMovement: false, blocksSight: false, providesCover: false,
      }],
    }));
    props.onObstacle(id);
  };

  const uploadObstacle = async () => {
    try {
      const result = await pickBoardImage(board);
      if (!result) return;
      if ('error' in result) { setMessage(result.error); return; }
      addObstacle(result.name || translateText('Obstacle'), result.uri);
    } catch {
      setMessage('Could not open the image picker. Try again or choose a PNG, JPEG, WEBP, or GIF.');
    }
  };

  const addSample = async (sample: typeof SAMPLE_OBSTACLES[number]) => {
    try {
      const asset = Asset.fromModule(sample.image);
      await asset.downloadAsync();
      const uri = asset.localUri ?? asset.uri;
      const base64 = await readBoardAssetBase64(uri);
      addObstacle(sample.name, `data:image/png;base64,${base64}`, sample.width, sample.length);
    } catch {
      setMessage('Could not load that sample image. Try uploading a PNG instead.');
    }
  };

  const addGeometryCell = () => {
    if (!obstacle) return;
    if (![cellQ, cellR].every(value => Number.isInteger(value) && value >= -20 && value <= 20)) {
      setMessage('Occupied-cell offsets must be whole numbers from −20 to 20.');
      return;
    }
    const cells = obstacle.occupiedCells ?? [{ q: 0, r: 0 }];
    if (cells.some(cell => cell.q === cellQ && cell.r === cellR)) return;
    if (cells.length >= 100) { setMessage('An obstacle can occupy at most 100 cells.'); return; }
    setMessage('');
    patchObstacle({ occupiedCells: [...cells, { q: cellQ, r: cellR }] });
  };

  return (
    <Section title="OBSTACLES">
      <Note>Images stay decorative unless you enable a rule below. Movement and sight blocks are enforced; marked cover is advisory and uses the existing calculator control.</Note>
      <Row>
        <Btn icon="plus" label="UPLOAD IMAGE" onPress={() => void uploadObstacle()} />
        {board.obstacles.map(item => (
          <Btn key={item.id} compact label={item.name} active={item.id === props.obstacleId} onPress={() => props.onObstacle(item.id)} />
        ))}
      </Row>
      <Label>ADD GEMINI SAMPLE ART</Label>
      <Row>
        {SAMPLE_OBSTACLES.map(sample => (
          <Btn key={sample.name} compact icon="image" label={sample.name} onPress={() => void addSample(sample)} />
        ))}
      </Row>
      {obstacle ? (
        <View style={{ gap: 8 }}>
          <TextInput value={obstacle.name} onChangeText={name => patchObstacle({ name })} accessibilityLabel="Obstacle name"
            style={{ color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 7, padding: 8, backgroundColor: colors.background }} />
          <Row>
            <Btn compact icon={obstacle.blocksMovement ? 'check-square' : 'square'} label="BLOCK MOVEMENT" active={obstacle.blocksMovement === true}
              onPress={() => patchObstacle({ blocksMovement: !obstacle.blocksMovement })} />
            <Btn compact icon={obstacle.blocksSight ? 'check-square' : 'square'} label="BLOCK SIGHT" active={obstacle.blocksSight === true}
              onPress={() => patchObstacle({ blocksSight: !obstacle.blocksSight })} />
            <Btn compact icon={obstacle.providesCover ? 'check-square' : 'square'} label="MARK AS COVER" active={obstacle.providesCover === true}
              onPress={() => patchObstacle({ providesCover: !obstacle.providesCover })} />
          </Row>
          {obstacle.providesCover ? <Note>When a clear line crosses this obstacle, adjust the calculator’s existing cover penalty if appropriate. It is not applied automatically.</Note> : null}
          <Row>
            <Stepper label="WIDTH" value={obstacle.width} min={1} max={20} onChange={width => patchObstacle({ width })} />
            <Stepper label="LENGTH" value={obstacle.length} min={1} max={20} onChange={length => patchObstacle({ length })} />
            <Stepper label="ROTATE" value={obstacle.facing} min={-3600} max={3600} step={15} onChange={facing => patchObstacle({ facing })} />
          </Row>
          <Row>
            <Stepper label="HEIGHT (M)" value={obstacle.height ?? 2} min={0} max={100} step={0.25} onChange={height => patchObstacle({ height })} />
            <Stepper label="ELEVATION (M)" value={obstacle.elevation ?? 0} min={-100} max={100} step={0.25} onChange={elevation => patchObstacle({ elevation })} />
          </Row>
          <Note>{tr('Sight checks use a 1.5 m eye height. Obstacle height is measured upward from its elevation; artwork does not set either value.')}</Note>
          <Row>
            <Btn compact icon={obstacle.occupiedCells ? 'grid' : 'square'} label={obstacle.occupiedCells ? 'USE RECTANGLE' : 'EDIT OCCUPIED CELLS'}
              active={!!obstacle.occupiedCells}
              onPress={() => patchObstacle({ occupiedCells: obstacle.occupiedCells ? undefined : [{ q: 0, r: 0 }] })} />
            {obstacle.occupiedCells ? <Note>Custom offsets are relative to the obstacle anchor and rotate with it.</Note> : null}
          </Row>
          {obstacle.occupiedCells ? (
            <View style={{ gap: 6 }}>
              <Row>
                <NumInput label="CELL Q OFFSET" value={cellQ} onChange={setCellQ} width={90} />
                <NumInput label="CELL R OFFSET" value={cellR} onChange={setCellR} width={90} />
                <Btn compact icon="plus" label="ADD CELL" onPress={addGeometryCell} />
              </Row>
              <Row>
                {obstacle.occupiedCells.map(cell => (
                  <Btn key={`${cell.q}:${cell.r}`} compact label={`${cell.q}, ${cell.r}`} icon="x"
                    disabled={obstacle.occupiedCells?.length === 1}
                    onPress={() => patchObstacle({ occupiedCells: obstacle.occupiedCells?.filter(other => other.q !== cell.q || other.r !== cell.r) })} />
                ))}
              </Row>
            </View>
          ) : null}
          <Note>Occupied cells on this grid: {obstacleOccupiedCells(obstacle, board.grid).map(cell => `${cell.q},${cell.r}`).join(' · ')}</Note>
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
