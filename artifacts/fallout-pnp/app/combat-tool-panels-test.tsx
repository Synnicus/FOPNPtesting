import React, { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import CombatVisualizerModal from '@/components/CombatVisualizerModal';
import InitiativeSetupPanel from '@/components/InitiativeSetupPanel';
import { useApp } from '@/context/AppContext';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { BUILT_IN_VEHICLES } from '@/data/vehicles';
import { makeBoardToken } from '@/data/tacticalBoard';

const TEST_VEHICLE_ID = 'browser-panel-vehicle';

type CameraPose = { theta: number; phi: number; distance: number; x: number; z: number };

export default function CombatToolPanelsTestScreen() {
  const app = useApp();
  const seeded = useRef(false);
  const [cameraPose, setCameraPose] = useState<CameraPose | null>(null);
  const [testAttackerId, setTestAttackerId] = useState(TEST_VEHICLE_ID);
  const [testDefenderId, setTestDefenderId] = useState<string | null>(null);

  useEffect(() => {
    if (!app.loaded || seeded.current) return;
    seeded.current = true;
    const sample = PREMADE_CHARACTERS[0];
    if (!sample) throw new Error('The browser combat-panel test requires a premade character.');
    const testCharacters = Array.from({ length: 48 }, (_, index) => ({
      ...createCharacterFromPremade(sample, `browser-panel-character-${index}`),
      name: `Browser Test Combatant ${String(index + 1).padStart(2, '0')}`,
    }));
    testCharacters.forEach(character => app.addCharacter(character));
    const testVehicle = BUILT_IN_VEHICLES[0];
    if (!testVehicle) throw new Error('The browser combat-panel test requires a built-in vehicle.');
    app.addCharacter({
      ...createCharacterFromPremade(sample, TEST_VEHICLE_ID),
      name: 'Browser Test Vehicle',
      vehicle: testVehicle,
    });
    app.updateTacticalBoard(board => ({
      ...board,
      tokens: [...board.tokens, makeBoardToken(TEST_VEHICLE_ID, { q: 2, r: 2 }, true)],
    }));
  }, [app.loaded]);

  useEffect(() => {
    const startCombatForSelectionTest = () => {
      const combatants = [0, 1, 2].map(index =>
        app.characters.find(character => character.id === `browser-panel-character-${index}`),
      );
      if (combatants.some(character => !character)) return;
      app.startCombat(combatants.map((character, index) => ({
        id: `browser-panel-initiative-${index}`,
        characterId: character!.id,
        name: character!.name,
        initiative: 30 - index * 10,
        sequence: character!.sequence,
        currentAP: character!.maxAP,
        maxAP: character!.maxAP,
        currentHp: character!.currentHp,
        maxHp: character!.maxHp,
        armorClass: 0,
        tempAC: 0,
        position: character!.position,
        hasActed: false,
        isActive: index === 0,
      })));
    };
    if (!__DEV__ || Platform.OS !== 'web' || typeof window === 'undefined') return;
    window.addEventListener('combat-tool-panels-start-combat', startCombatForSelectionTest);
    return () => window.removeEventListener('combat-tool-panels-start-combat', startCombatForSelectionTest);
  }, [app.characters, app.startCombat]);

  if (!__DEV__ || Platform.OS !== 'web') return null;

  return (
    <View style={{ flex: 1 }}>
      <Text testID="combat-tool-panels-camera-pose" style={{ display: 'none' }}>
        {cameraPose ? JSON.stringify(cameraPose) : 'Waiting for camera'}
      </Text>
      <Text testID="combat-tool-panels-attacker-id" style={{ display: 'none' }}>{testAttackerId}</Text>
      <Text testID="combat-tool-panels-defender-id" style={{ display: 'none' }}>{testDefenderId ?? ''}</Text>
      <Text testID="combat-tool-panels-active-id" style={{ display: 'none' }}>
        {app.initiativeEntries.find(entry => entry.isActive)?.characterId ?? ''}
      </Text>
      <Text testID="combat-tool-panels-active-ap" style={{ display: 'none' }}>
        {app.initiativeEntries.find(entry => entry.isActive)?.currentAP ?? ''}
      </Text>
      <CombatVisualizerModal
        visible
        onClose={() => {}}
        attackerId={testAttackerId}
        defenderId={testDefenderId}
        onAttackerChange={setTestAttackerId}
        onDefenderChange={setTestDefenderId}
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
        initiativeTrackerContent={
          <InitiativeSetupPanel
            characters={[{
              id: 'browser-initiative-character',
              name: 'Browser Test Combatant',
              portrait: null,
              currentHp: 30,
              maxHp: 30,
              sequence: 8,
              maxAP: 9,
            }]}
            vehicles={[{
              id: 'browser-initiative-vehicle',
              name: 'Browser Test Vehicle',
              portrait: null,
              driverName: 'Browser Test Combatant',
              driverInSetup: true,
              driverInitiative: 14,
            }]}
            rolls={{ 'browser-initiative-character': 14 }}
            hasLivingCombatants
            onRollAll={() => {}}
            onAdjustRoll={() => {}}
            onRemove={() => {}}
            onCancel={() => {}}
            onBeginCombat={() => {}}
          />
        }
        onOpenInitiativeTracker={() => {}}
        onCloseInitiativeTracker={() => {}}
        onCameraPoseChange={setCameraPose}
      />
    </View>
  );
}
