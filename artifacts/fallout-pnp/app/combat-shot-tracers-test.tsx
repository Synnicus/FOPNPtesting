import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View, Text } from 'react-native';
import CombatVisualizerModal from '@/components/CombatVisualizerModal';
import { useApp } from '@/context/AppContext';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { createTacticalBoard, makeBoardToken } from '@/data/tacticalBoard';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';
import {
  createBoardShotAnimations,
  type BoardShotRenderFrame,
  type ProjectileKind,
} from '@/data/combatShotVisuals';

type AttackCase = {
  id: string;
  kind: ProjectileKind;
  hits: boolean[];
  startedAt: number;
  boardMode: '2D' | '3D';
};

type TestWindow = Window & {
  __combatShotFrames?: readonly BoardShotRenderFrame[];
  __combatShotCameraPose?: { theta: number; phi: number; distance: number; x: number; z: number };
};

export default function CombatShotTracersTestScreen() {
  const app = useApp();
  const seeded = useRef(false);
  const runId = useRef(`browser-shot-${Date.now()}`).current;
  const attackerId = `${runId}-attacker`;
  const defenderId = `${runId}-defender`;
  const vehicleId = `${runId}-vehicle`;
  const [activeDefenderId, setActiveDefenderId] = useState(defenderId);
  const [attackCase, setAttackCase] = useState<AttackCase | null>(null);
  const [shotAnimations, setShotAnimations] = useState<ReturnType<typeof createBoardShotAnimations>>([]);
  const [shotNow, setShotNow] = useState(Date.now());
  const onShotFrame = useCallback((frames: readonly BoardShotRenderFrame[]) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      (window as TestWindow).__combatShotFrames = frames;
    }
  }, []);
  const onCameraPoseChange = useCallback((pose: {
    theta: number;
    phi: number;
    distance: number;
    x: number;
    z: number;
  }) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      (window as TestWindow).__combatShotCameraPose = { ...pose };
    }
  }, []);

  useEffect(() => {
    if (!app.loaded || seeded.current) return;
    seeded.current = true;
    const premade = PREMADE_CHARACTERS[0];
    if (!premade) throw new Error('The tracer browser test requires a premade character.');
    app.addCharacter({
      ...createCharacterFromPremade(premade, attackerId),
      name: 'Browser Tracer Attacker',
    });
    app.addCharacter({
      ...createCharacterFromPremade(premade, defenderId),
      name: 'Browser Tracer Defender',
    });
    const vehicleProfile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
    if (!vehicleProfile) throw new Error('The tracer browser test requires a built-in vehicle.');
    app.addCharacter({
      ...spawnVehicleCharacter(vehicleProfile, vehicleId),
      name: 'Browser Tracer Vehicle',
    });
    app.updateTacticalBoard(() => ({
      ...createTacticalBoard(),
      columns: 10,
      rows: 10,
      tokens: [
        makeBoardToken(attackerId, { q: 1, r: 3 }),
        makeBoardToken(defenderId, { q: 5, r: 3 }),
        makeBoardToken(vehicleId, { q: 5, r: 6 }, true),
      ],
    }));
  }, [app.loaded]);

  useEffect(() => {
    if (!__DEV__ || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleScenario = (event: Event) => {
      const detail = (event as CustomEvent<{
        kind: ProjectileKind;
        hits: boolean[];
        id: string;
        boardMode: '2D' | '3D';
        targetVehicle?: boolean;
        now: number;
        reducedMotion?: boolean;
        inFlight?: boolean;
      }>).detail;
      if (!detail || !['ballistic', 'laser', 'plasma'].includes(detail.kind)
        || !Array.isArray(detail.hits) || detail.hits.length === 0 || !detail.id
        || !['2D', '3D'].includes(detail.boardMode) || !Number.isFinite(detail.now)) {
        throw new Error('The tracer browser test received an invalid attack case.');
      }
      const startedAt = detail.now;
      const targetId = detail.targetVehicle ? vehicleId : defenderId;
      const targetCell = detail.targetVehicle ? { q: 5, r: 6 } : { q: 5, r: 3 };
      setActiveDefenderId(targetId);
      setShotNow(detail.now);
      const weapon = {
        category: 'smallGuns' as const,
        damageType: detail.kind === 'ballistic' ? 'normal' as const : detail.kind,
      };
      setAttackCase({ ...detail, startedAt });
      const animations = createBoardShotAnimations({
        id: detail.id,
        attackerId,
        defenderId: targetId,
        from: { q: 1, r: 3 },
        to: targetCell,
        weapon,
        hits: detail.hits,
        startedAt,
      }).map(shot => ({
        ...shot,
        // Put hits in the defender-flash window and misses just before their
        // overshoot endpoint so both outcomes can be asserted deterministically.
        startedAt: detail.reducedMotion
          ? detail.now - shot.delayMs
          : detail.inFlight
            ? detail.now - shot.delayMs - shot.travelMs * 0.4
          : detail.now - (shot.hit ? shot.travelMs + 50 : shot.travelMs + 10) - shot.delayMs,
      }));
      setShotAnimations(animations);
    };
    const handleClear = () => {
      setAttackCase(null);
      setShotAnimations([]);
      setShotNow(Date.now());
    };
    const handleAdvance = (event: Event) => {
      const now = (event as CustomEvent<{ now: number }>).detail?.now;
      if (Number.isFinite(now)) setShotNow(now);
    };
    window.addEventListener('combat-shot-tracers-test-scenario', handleScenario);
    window.addEventListener('combat-shot-tracers-test-clear', handleClear);
    window.addEventListener('combat-shot-tracers-test-advance', handleAdvance);
    return () => {
      window.removeEventListener('combat-shot-tracers-test-scenario', handleScenario);
      window.removeEventListener('combat-shot-tracers-test-clear', handleClear);
      window.removeEventListener('combat-shot-tracers-test-advance', handleAdvance);
    };
  }, [attackerId, defenderId, vehicleId]);

  if (!__DEV__ || Platform.OS !== 'web') return null;

  return (
    <View style={{ flex: 1 }}>
      <Text testID="combat-shot-test-attacker-id" style={{ display: 'none' }}>{attackerId}</Text>
      <Text testID="combat-shot-test-defender-id" style={{ display: 'none' }}>{activeDefenderId}</Text>
      <Text testID="combat-shot-test-vehicle-id" style={{ display: 'none' }}>{vehicleId}</Text>
      <Text testID="combat-shot-test-defender-is-vehicle" style={{ display: 'none' }}>
        {activeDefenderId === vehicleId ? 'true' : 'false'}
      </Text>
      <Text testID="combat-shot-test-case" style={{ display: 'none' }}>
        {attackCase ? JSON.stringify(attackCase) : ''}
      </Text>
      <CombatVisualizerModal
        visible
        onClose={() => {}}
        attackerId={attackerId}
        defenderId={activeDefenderId}
        initialSelectedId={attackerId}
        onAttackerChange={() => {}}
        onDefenderChange={() => {}}
        combatPanel={null}
        isBurst={shotAnimations.length > 1}
        burstRangeCells={8}
        shotAnimations={shotAnimations}
        shotNow={shotNow}
        onShotFrame={onShotFrame}
        onCameraPoseChange={onCameraPoseChange}
        combatHudWeapons={[]}
        selectedAttackWeaponId={null}
        targetedAttackOptions={[]}
        onTargetedAttackSelect={() => {}}
        selectedFireMode={shotAnimations.length > 1 ? 'B' : 'S'}
        onAttackWeaponSelect={() => {}}
        onToggleWeapon={() => {}}
        onReloadSelectedWeapon={() => {}}
        onFireModeSelect={() => {}}
        actionsPopup={null}
        attackPopup={(
          <View testID="combat-shot-test-attack-popup" style={{ gap: 6 }}>
            <Text style={{ color: '#fff' }}>Browser tracer attack results</Text>
            {(attackCase?.hits ?? []).map((hit, index) => (
              <Text key={index} testID={`combat-shot-test-outcome-${index + 1}`} style={{ color: '#fff' }}>
                Shot {index + 1}: {hit ? 'HIT' : 'MISS'}
              </Text>
            ))}
          </View>
        )}
        onAreaAttack={() => {}}
        areaProfiles={[]}
        initiativeTrackerContent={null}
        onOpenInitiativeTracker={() => {}}
        onCloseInitiativeTracker={() => {}}
      />
    </View>
  );
}
