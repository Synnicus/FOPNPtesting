import React, { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import CombatVisualizerModal from '@/components/CombatVisualizerModal';
import { useApp } from '@/context/AppContext';
import { createTacticalBoard, type ObstacleLibraryItem } from '@/data/tacticalBoard';

const obstacleItem: ObstacleLibraryItem = {
  id: 'browser-gesture-obstacle',
  name: 'Browser Gesture Obstacle',
  imageDataUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH5sAAAAASUVORK5CYII=',
  width: 1,
  length: 1,
};

type CameraPose = { theta: number; phi: number; distance: number; x: number; z: number };

export default function ObstacleGesturesTestScreen() {
  const app = useApp();
  const seeded = useRef(false);
  const [cameraPose, setCameraPose] = useState<CameraPose | null>(null);

  useEffect(() => {
    if (!app.loaded || seeded.current) return;
    seeded.current = true;
    app.updateObstacleLibrary(current => ({
      ...current,
      items: [...current.items.filter(item => item.id !== obstacleItem.id), obstacleItem],
    }));
    app.updateTacticalBoard(() => ({
      ...createTacticalBoard(),
      obstacles: [{
        id: 'browser-gesture-existing-obstacle',
        name: 'Existing Browser Obstacle',
        libraryItemId: obstacleItem.id,
        q: 40,
        r: 20,
        width: 1,
        length: 1,
        facing: 0,
        blocksMovement: false,
        blocksSight: false,
        providesCover: false,
        difficultTerrain: false,
      }],
    }));
  }, [app.loaded]);

  if (!__DEV__ || Platform.OS !== 'web') return null;

  return (
    <View style={{ flex: 1 }}>
      <Text testID="obstacle-gestures-camera-pose" style={{ display: 'none' }}>
        {cameraPose ? JSON.stringify(cameraPose) : 'Waiting for camera'}
      </Text>
      <Text testID="obstacle-gestures-board-state" style={{ display: 'none' }}>
        {JSON.stringify(app.tacticalBoard)}
      </Text>
      <Text testID="obstacle-gestures-map-state" style={{ display: 'none' }}>
        {JSON.stringify(app.tacticalMaps.find(map => map.id === app.activeTacticalMapId)?.board ?? null)}
      </Text>
      <CombatVisualizerModal
        visible
        onClose={() => {}}
        attackerId={null}
        defenderId={null}
        onAttackerChange={() => {}}
        onDefenderChange={() => {}}
        combatPanel={null}
        isBurst={false}
        burstRangeCells={0}
        combatHudWeapons={[]}
        selectedAttackWeaponId={null}
        selectedFireMode="S"
        onAttackWeaponSelect={() => {}}
        onToggleWeapon={() => {}}
        onReloadSelectedWeapon={() => {}}
        onFireModeSelect={() => {}}
        actionsPopup={null}
        attackPopup={null}
        onAreaAttack={() => {}}
        areaProfiles={[]}
        initiativeTrackerContent={null}
        onOpenInitiativeTracker={() => {}}
        onCloseInitiativeTracker={() => {}}
        onCameraPoseChange={setCameraPose}
      />
    </View>
  );
}
