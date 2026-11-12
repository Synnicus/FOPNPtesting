import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import CombatVisualizerModal from '@/components/CombatVisualizerModal';
import { useApp } from '@/context/AppContext';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { createTacticalBoard, type ObstacleLibraryItem } from '@/data/tacticalBoard';

const TEST_CHARACTER_ID = 'browser-obstacle-placement-character';
const obstacleItem: ObstacleLibraryItem = {
  id: 'browser-gesture-obstacle',
  name: 'Browser Gesture Obstacle',
  imageDataUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABQAAAAKCAYAAAC0VX7mAAAAHUlEQVR4nGM4E6HMQE0MY/ynEh41cNRASgykGgYAaceO+KU431wAAAAASUVORK5CYII=',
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
    const requestedGrid = typeof window !== 'undefined'
      && new URLSearchParams(window.location.search).get('grid') === 'square'
      ? 'square'
      : 'hex';
    const sample = PREMADE_CHARACTERS[0];
    if (!sample) throw new Error('The browser obstacle-placement test requires a premade character.');
    if (!app.characters.some(character => character.id === TEST_CHARACTER_ID)) {
      app.addCharacter({
        ...createCharacterFromPremade(sample, TEST_CHARACTER_ID),
        name: 'Browser Obstacle Placement Character',
      });
    }
    const fixtureObstacleExists = app.tacticalMaps.some(map => map.board.obstacles.some(
      obstacle => obstacle.id === 'browser-gesture-existing-obstacle',
    ));
    if (!app.obstacleLibrary.items.some(item => item.id === obstacleItem.id)) {
      app.updateObstacleLibrary(current => ({
        ...current,
        items: [...current.items, obstacleItem],
      }));
    }
    if (!fixtureObstacleExists) {
      app.updateTacticalBoard(() => ({
        ...createTacticalBoard(),
        grid: requestedGrid,
        obstacles: [{
          id: 'browser-gesture-existing-obstacle',
          name: 'Existing Browser Obstacle',
          libraryItemId: obstacleItem.id,
          q: 40,
          r: 20,
          width: 2,
          length: 1,
          facing: 30,
          height: 2,
          extrusionHeight: 2,
          elevation: 0,
          blocksMovement: false,
          blocksSight: false,
          providesCover: false,
          difficultTerrain: false,
        }],
      }));
    } else if (app.tacticalBoard.grid !== requestedGrid) {
      app.updateTacticalBoard(current => ({ ...current, grid: requestedGrid }));
    }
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
      <Text testID="obstacle-gestures-library-state" style={{ display: 'none' }}>
        {JSON.stringify(app.obstacleLibrary)}
      </Text>
      <Text testID="obstacle-gestures-map-state" style={{ display: 'none' }}>
        {JSON.stringify(app.tacticalMaps.find(map => map.id === app.activeTacticalMapId)?.board ?? null)}
      </Text>
      <Text testID="obstacle-gestures-campaign-state" style={{ display: 'none' }}>
        {JSON.stringify({
          activeTacticalMapId: app.activeTacticalMapId,
          tacticalMaps: app.tacticalMaps,
        })}
      </Text>
      <Text testID="obstacle-gestures-save-state" style={{ display: 'none' }}>
        {String(app.campaignSaveSuccessId)}
      </Text>
      <Pressable
        testID="obstacle-gestures-cleanup-character"
        accessibilityRole="button"
        accessibilityLabel="Clean up browser test character"
        onPress={() => app.deleteCharacter(TEST_CHARACTER_ID)}
        style={{ display: 'none' }}
      />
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
        targetedAttackOptions={[]}
        onTargetedAttackSelect={() => {}}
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
