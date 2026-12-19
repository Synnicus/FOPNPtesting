import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, TouchableOpacity, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import CombatVisualizerModal from '@/components/CombatVisualizerModal';
import InitiativeSetupPanel from '@/components/InitiativeSetupPanel';
import type { CombatHudWeaponSlot } from '@/components/tactical/CombatHudDock';
import { useApp } from '@/context/AppContext';
import type { Character } from '@/context/types';
import { AreaAttackModal } from './(tabs)/index';
import type { AreaAttack, AreaDamageProfile } from '@/data/areaEffects';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '@/data/vehicles';
import { makeBoardToken, type BoardCell, type BoardToken } from '@/data/tacticalBoard';
import VehicleCrashResolutionModal from '@/components/tactical/VehicleCrashResolutionModal';

const TEST_VEHICLE_ID = 'browser-panel-vehicle';
const PILOT_CRASH_VEHICLE_ID = 'browser-pilot-crash-vehicle';
const PILOT_CRASH_PILOT_ID = 'browser-pilot-crash-pilot';
const VEHICLE_BLAST_TEST_ID = 'browser-blast-vehicle';
const VEHICLE_BLAST_PROFILE_ID = 'browser-vehicle-blast';
const VEHICLE_BLAST_PROFILE: AreaDamageProfile = {
  id: VEHICLE_BLAST_PROFILE_ID,
  name: 'Browser Test Blast',
  rangeUnit: 'hex',
  effects: [{
    id: 'blast',
    kind: 'explosion',
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 20,
    damageType: 'explosion',
    radius: 0,
  }],
};
const FIT_EDGE_OBSTACLE_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAQMAAACTPww9AAAAAXNSR0IB2cksfwAAAAZQTFRFAAAAkGo+BgefuQAAAAJ0Uk5TAP9bkSK1AAAADklEQVR4nGNgYEgAQgYAAwgAwZZ0khYAAAAASUVORK5CYII=';

type CameraPose = { theta: number; phi: number; distance: number; x: number; z: number };
type HudAmmoFixtureState = 'ready' | 'blocked' | 'without-magazine';

export default function CombatToolPanelsTestScreen() {
  const app = useApp();
  const seeded = useRef(false);
  const [cameraPose, setCameraPose] = useState<CameraPose | null>(null);
  const [visualizerVisible, setVisualizerVisible] = useState(true);
  const searchParams = Platform.OS === 'web' && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search)
    : null;
  const pilotCrashMode = searchParams?.get('pilotCrash');
  const pilotCrashFixture = pilotCrashMode === '1' || pilotCrashMode === 'boat';
  const boatCrashFixture = pilotCrashMode === 'boat';
  const weaponSelectionFixture = searchParams?.get('weaponSelection') === '1';
  const gunnerControlsFixture = searchParams?.get('gunnerControls') === '1';
  const initialSelectedId = pilotCrashFixture
    ? PILOT_CRASH_VEHICLE_ID
    : searchParams?.get('selectCharacter') === '1'
      ? 'browser-panel-character-0'
      : searchParams?.get('selectVehicle') === '1' ? TEST_VEHICLE_ID : null;
  const landscapeHudFixture = searchParams?.get('hudFit') === '1';
  const fitEdgesEnabled = searchParams?.get('fitEdges') === '1';
  const fitMapsFixture = searchParams?.get('fitMaps') === '1';
  const popupLayerFixture = searchParams?.get('popupLayer') === '1';
  const longHudLabelsFixture = searchParams?.get('hudLabels') === 'long';
  const trapPlacementFixture = searchParams?.get('trapPlacement') === '1';
  const vehicleBlastFixture = searchParams?.get('vehicleBlast') === '1';
  const vehicleBlastTestId = `${VEHICLE_BLAST_TEST_ID}-${searchParams?.get('vehicleBlastRun') ?? 'default'}`;
  const [showVehicleBlastSheet, setShowVehicleBlastSheet] = useState(vehicleBlastFixture);
  const [testAttackerId, setTestAttackerId] = useState<string | null>(weaponSelectionFixture
    ? null
    : pilotCrashFixture
      ? PILOT_CRASH_VEHICLE_ID
      : landscapeHudFixture ? 'browser-panel-character-0' : TEST_VEHICLE_ID);
  const [testDefenderId, setTestDefenderId] = useState<string | null>(null);
  const [testPreviewAttackWeaponIds, setTestPreviewAttackWeaponIds] = useState<Record<string, string>>({});
  const [testSelectedAttackWeaponId, setTestSelectedAttackWeaponId] = useState<string | null>(null);
  const [gunnerHudEvent, setGunnerHudEvent] = useState<{
    reload?: { weaponId: string; characterId: string | null };
    ammoPickerMountId?: string;
  }>({});
  const [vehicleBlastFixtureVehicle, setVehicleBlastFixtureVehicle] = useState<Character | null>(null);
  const [vehicleBlastApplyCount, setVehicleBlastApplyCount] = useState(0);
  const [hudAmmoFixtureState, setHudAmmoFixtureState] = useState<HudAmmoFixtureState>('ready');
  const [popupFixtureReady, setPopupFixtureReady] = useState(false);
  const [trapFixtureReady, setTrapFixtureReady] = useState(false);
  const [pilotCrashFixtureReady, setPilotCrashFixtureReady] = useState(false);
  const pilotCrashCombatStarted = useRef(false);
  const [pendingTrapCheck, setPendingTrapCheck] = useState<{ weaponId: string; cell: BoardCell } | null>(null);
  const [pendingTrapPlacement, setPendingTrapPlacement] = useState<{
    character: Character;
    initialCell: BoardCell;
    gmPlacement: boolean;
    actorId: string | null;
    actorName: string | null;
  } | null>(null);
  const nextTrapDeviceNumber = useRef(0);
  const previewWeaponSlots: CombatHudWeaponSlot[] = [
    {
      id: 'browser-preview-weapon-primary',
      hand: 'Left hand',
      name: 'Browser Preview Pistol',
      modes: [{ key: 'S', name: 'Single', ap: 5 }],
    },
    {
      id: 'browser-preview-weapon-secondary',
      hand: 'Right hand',
      name: 'Browser Preview Knife',
      modes: [{ key: 'S', name: 'Single', ap: 4 }],
    },
  ];
  const gunnerMountSlots: CombatHudWeaponSlot[] = [
    {
      id: 'browser-gunner-mount-mg3',
      hand: 'Mount 1',
      name: 'MG3 Side Mount',
      isMounted: true,
      modes: [{ key: 'B', name: 'Burst', ap: 6 }],
      currentAmmo: 12,
      magazineSize: 50,
      reloadApCost: 2,
      canReload: true,
    },
    {
      id: 'browser-gunner-mount-m2hb',
      hand: 'Mount 2',
      name: 'M2HB Roof Mount',
      isMounted: true,
      modes: [{ key: 'B', name: 'Burst', ap: 7 }],
      currentAmmo: 20,
      magazineSize: 100,
      reloadApCost: 2,
      canReload: true,
    },
  ];
  const selectedGunnerMountId = testAttackerId?.startsWith('browser-panel-character-')
    ? testSelectedAttackWeaponId ?? testPreviewAttackWeaponIds[testAttackerId] ?? gunnerMountSlots[0].id
    : testPreviewAttackWeaponIds['browser-panel-character-0'] ?? gunnerMountSlots[0].id;
  const combatHudWeapons: CombatHudWeaponSlot[] = weaponSelectionFixture
    ? testAttackerId?.startsWith('browser-panel-character-')
      ? gunnerControlsFixture ? gunnerMountSlots : previewWeaponSlots
      : []
    : testAttackerId === TEST_VEHICLE_ID ? [] : [{
    id: 'browser-test-ammo-weapon',
    hand: 'Both hands',
    name: longHudLabelsFixture
      ? 'Custom: A deliberately long weapon name for checking combat HUD truncation'
      : 'Browser Test Weapon',
    modes: landscapeHudFixture
      ? longHudLabelsFixture
        ? [
            { key: 'S', name: 'Single', ap: 125 },
            { key: 'A', name: 'Targeted', ap: 250 },
            { key: 'B', name: 'Burst', ap: 375 },
          ]
        : [
            { key: 'S', name: 'Single', ap: 5 },
            { key: 'A', name: 'Targeted', ap: 6 },
            { key: 'B', name: 'Burst', ap: 8 },
          ]
      : [{ key: 'S', name: 'Single', ap: 5 }],
    currentAmmo: hudAmmoFixtureState === 'without-magazine'
      ? undefined
      : hudAmmoFixtureState === 'blocked' ? 0 : 4,
    magazineSize: hudAmmoFixtureState === 'without-magazine' ? 0 : 10,
    reloadApCost: 2,
    canReload: hudAmmoFixtureState === 'ready',
  }];
  const selectedCombatantAp = app.initiativeEntries.find(entry => entry.characterId === testAttackerId)?.currentAP;
  const vehicleBlastTarget = vehicleBlastFixtureVehicle
    ? app.characters.find(character => character.id === vehicleBlastFixtureVehicle.id) ?? null
    : null;
  const vehicleBlastStructure = vehicleBlastFixtureVehicle?.vehicle?.systems.find(system => system.kind === 'structure');
  const vehicleBlastEngine = vehicleBlastFixtureVehicle?.vehicle?.systems.find(system => system.kind === 'engine');
  const vehicleBlastDrive = vehicleBlastFixtureVehicle?.vehicle?.systems.find(system => system.kind === 'drive');
  const vehicleBlastAttack: AreaAttack | undefined = useMemo(
    () => vehicleBlastFixtureVehicle && vehicleBlastStructure
      ? {
          kind: 'explosion',
          rawDamage: 20,
          damageType: 'explosion',
          profileId: VEHICLE_BLAST_PROFILE_ID,
          vehicleSystemTargets: { [vehicleBlastFixtureVehicle.id]: vehicleBlastStructure.id },
          directHitTargetId: vehicleBlastFixtureVehicle.id,
        }
      : undefined,
    [vehicleBlastFixtureVehicle, vehicleBlastStructure],
  );

  useEffect(() => {
    if (!app.loaded || seeded.current) return;
    seeded.current = true;
    if (pilotCrashFixture) {
      const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
      const vehicleModel = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === (boatCrashFixture ? 'canoe' : 'humvee'));
      if (!sample || !vehicleModel) throw new Error('The Pilot crash browser fixture requires Maverick and its test vehicle.');
      const pilot = {
        ...createCharacterFromPremade(sample, PILOT_CRASH_PILOT_ID),
        name: 'Browser Crash Pilot',
        ...(boatCrashFixture ? {
          inventoryWeaponIds: ['10mm_pistol'],
          inventoryWeaponCounts: { '10mm_pistol': 1 },
        } : {}),
      };
      const spawnedVehicle = spawnVehicleCharacter(vehicleModel, PILOT_CRASH_VEHICLE_ID);
      const vehicle = {
        ...spawnedVehicle,
        vehicleCrew: { pilotCharacterId: pilot.id },
        vehicle: { ...spawnedVehicle.vehicle!, inMotion: true },
      };
      app.addCharacter(pilot);
      app.addCharacter(vehicle);
      app.updateTacticalBoard(board => ({
        ...board,
        tokens: [
          ...board.tokens.filter(token =>
            token.characterId !== PILOT_CRASH_PILOT_ID && token.characterId !== PILOT_CRASH_VEHICLE_ID,
          ),
          {
            ...makeBoardToken(PILOT_CRASH_VEHICLE_ID, { q: 2, r: 2 }, true),
            speedKph: 10,
          },
        ],
      }));
      setPilotCrashFixtureReady(true);
      return;
    }
    if (popupLayerFixture) {
      const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
      if (!sample) throw new Error('The browser popup-layer test requires the Maverick premade character.');
      const character = {
        ...createCharacterFromPremade(sample, 'browser-popup-character'),
        name: 'Browser Popup Tester',
        weaponAmmoStates: [{
          weaponId: '10mm_pistol',
          currentAmmo: 4,
          conditionBoxes: 0,
          ammoTypeId: '10mm_jhp',
        }],
      };
      app.addCharacter(character);
      app.updateTacticalBoard(board => ({
        ...board,
        tokens: [
          ...board.tokens.filter(token => token.characterId !== character.id),
          makeBoardToken(character.id, { q: 2, r: 2 }),
        ],
      }));
      setPopupFixtureReady(true);
      return;
    }
    if (trapPlacementFixture) {
      app.updateTacticalBoard(board => ({ ...board, tokens: [], obstacles: [] }));
      setTrapFixtureReady(true);
      return;
    }
    if (vehicleBlastFixture) {
      const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
      if (!humvee) throw new Error('The vehicle blast browser fixture requires the Humvee vehicle.');
      const vehicle = spawnVehicleCharacter(humvee, vehicleBlastTestId);
      app.addCharacter(vehicle);
      app.updateTacticalBoard(board => ({
        ...board,
        tokens: [
          ...board.tokens.filter(token => token.characterId !== vehicle.id),
          makeBoardToken(vehicle.id, { q: 2, r: 2 }, true),
        ],
      }));
      setVehicleBlastFixtureVehicle(vehicle);
      return;
    }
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
    const fitEdgeObstacles = [
      { q: 3, r: 2 },
      { q: 76, r: 2 },
      { q: 3, r: 57 },
      { q: 76, r: 57 },
    ];
    app.updateTacticalBoard(board => ({
      ...board,
      tokens: [
        ...board.tokens.filter(token =>
          token.characterId !== TEST_VEHICLE_ID && token.characterId !== 'browser-panel-character-0'),
        makeBoardToken(TEST_VEHICLE_ID, { q: 2, r: 2 }, true),
        ...(searchParams?.get('selectCharacter') === '1'
          ? [makeBoardToken('browser-panel-character-0', { q: 3, r: 2 })]
          : []),
      ],
      obstacles: [
        ...board.obstacles.filter(obstacle => !obstacle.id.startsWith('browser-fit-edge-obstacle-')),
        ...(fitEdgesEnabled ? fitEdgeObstacles.map(({ q, r }, index) => ({
          id: `browser-fit-edge-obstacle-${index}`,
          name: `Fit Edge ${index + 1}`,
          imageDataUri: FIT_EDGE_OBSTACLE_IMAGE,
          q,
          r,
          width: 1,
          length: 1,
          facing: 0,
        })) : []),
      ],
    }));
    if (fitMapsFixture) {
      const wideMapId = app.activeTacticalMapId;
      app.renameTacticalMap(wideMapId, 'Camera Fit Wide');
      app.createTacticalMap('Camera Fit Compact');
      app.updateTacticalBoard(board => ({
        ...board,
        tokens: [
          makeBoardToken('browser-panel-character-0', { q: 24, r: 21 }),
          makeBoardToken('browser-panel-character-1', { q: 29, r: 25 }),
        ],
        obstacles: [],
      }));
      app.selectTacticalMap(wideMapId);
    }
  }, [app.loaded, boatCrashFixture, fitEdgesEnabled, fitMapsFixture, pilotCrashFixture, popupLayerFixture, trapPlacementFixture, vehicleBlastFixture, vehicleBlastTestId]);

  useEffect(() => {
    if (!pilotCrashFixtureReady || pilotCrashCombatStarted.current
      || !app.characters.some(character => character.id === PILOT_CRASH_PILOT_ID)
      || !app.characters.some(character => character.id === PILOT_CRASH_VEHICLE_ID)
      || !app.tacticalBoard.tokens.some(token => token.characterId === PILOT_CRASH_VEHICLE_ID)) return;
    pilotCrashCombatStarted.current = true;
    const pilot = app.characters.find(character => character.id === PILOT_CRASH_PILOT_ID)!;
    const vehicle = app.characters.find(character => character.id === PILOT_CRASH_VEHICLE_ID)!;
    app.startCombat([
      {
        id: 'browser-pilot-crash-pilot-entry',
        characterId: pilot.id,
        name: pilot.name,
        initiative: 20,
        sequence: pilot.sequence,
        currentAP: pilot.maxAP,
        maxAP: pilot.maxAP,
        currentHp: pilot.currentHp,
        maxHp: pilot.maxHp,
        armorClass: pilot.armorClass,
        tempAC: 0,
        position: pilot.position,
        hasActed: false,
        isActive: false,
      },
      {
        id: 'browser-pilot-crash-vehicle-entry',
        characterId: vehicle.id,
        turnKind: 'vehicle',
        driverInitiative: 20,
        hasAssignedDriver: true,
        name: vehicle.name,
        initiative: 20,
        sequence: pilot.sequence,
        currentAP: 0,
        maxAP: 0,
        currentHp: vehicle.currentHp,
        maxHp: vehicle.maxHp,
        armorClass: vehicle.armorClass,
        tempAC: 0,
        position: vehicle.position,
        hasActed: false,
        isActive: false,
      },
    ]);
    app.updateTacticalBoard(board => ({
      ...board,
      tokens: board.tokens.map(token => token.characterId === PILOT_CRASH_VEHICLE_ID
        ? {
          ...token,
          speedKph: 10,
          path: {
            round: 1,
            speedKph: 10,
            desiredSpeedKph: 10,
            maneuver: 'straight',
            cells: [{ q: 3, r: 2 }],
            facing: 0,
            check: 'pending',
            target: 0,
          },
        }
        : token),
    }));
    app.setActiveEntry('browser-pilot-crash-vehicle-entry');
  }, [app.characters, app.setActiveEntry, app.startCombat, app.tacticalBoard.tokens, pilotCrashFixtureReady]);

  const resolveTrapCheck = (succeeded: boolean) => {
    const pending = pendingTrapCheck;
    if (!pending) return;
    setPendingTrapCheck(null);
    if (!succeeded) return;
    const weapon = app.allWeapons.find(candidate => candidate.id === pending.weaponId);
    const sample = PREMADE_CHARACTERS[0];
    if (!weapon || !sample) throw new Error('The browser GM trap fixture could not resolve its selected trap.');
    const id = `browser-gm-trap-device-${++nextTrapDeviceNumber.current}`;
    const isMine = weapon.id.toLowerCase().includes('mine') || weapon.name.toLowerCase().includes('mine');
    const character: Character = {
      ...createCharacterFromPremade(sample, id),
      id,
      name: `${weapon.name} — armed`,
      type: 'npc',
      race: 'robot',
      equippedWeaponId: weapon.id,
      inventoryWeaponIds: [weapon.id],
      combatDevice: {
        kind: isMine ? 'mine' : 'trap',
        weaponId: weapon.id,
        ownerCharacterId: `gm-placement:${id}`,
        status: 'armed',
      },
    };
    setPendingTrapPlacement({
      character,
      initialCell: pending.cell,
      gmPlacement: true,
      actorId: null,
      actorName: null,
    });
  };

  const confirmTrapPlacement = (character: Character, token: BoardToken) => {
    app.addCharacter(character);
    app.updateTacticalBoard(current => ({
      ...current,
      tokens: [...current.tokens.filter(existing => existing.characterId !== character.id), token],
    }));
    setPendingTrapPlacement(null);
  };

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

  useEffect(() => {
    if (!longHudLabelsFixture || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const updateAmmoState = (event: Event) => {
      const state = (event as CustomEvent<HudAmmoFixtureState>).detail;
      if (state === 'ready' || state === 'blocked' || state === 'without-magazine') {
        setHudAmmoFixtureState(state);
      }
    };
    window.addEventListener('combat-hud-labels-set-ammo-state', updateAmmoState);
    return () => window.removeEventListener('combat-hud-labels-set-ammo-state', updateAmmoState);
  }, [longHudLabelsFixture]);

  if (!__DEV__ || Platform.OS !== 'web') return null;

  return (
    <View style={{ flex: 1 }}>
      <Text testID="combat-tool-panels-camera-pose" style={{ display: 'none' }}>
        {cameraPose ? JSON.stringify(cameraPose) : 'Waiting for camera'}
      </Text>
      {popupLayerFixture && popupFixtureReady ? (
        <Text testID="combat-popup-layer-fixture-ready" style={{ display: 'none' }}>
          browser-popup-character
        </Text>
      ) : null}
      <Text testID="combat-tool-panels-fit-board-state" style={{ display: 'none' }}>
        {JSON.stringify({
          grid: app.tacticalBoard.grid,
          tokens: app.tacticalBoard.tokens.map(({ characterId, q, r, width, length }) => ({
            characterId, q, r, width, length,
          })),
          obstacles: app.tacticalBoard.obstacles.map(({ q, r, width, length, facing, occupiedCells }) => ({
            q, r, width, length, facing, occupiedCells,
          })),
          visibleCharacterIds: app.characters.filter(character => !character.inStorage).map(({ id }) => id),
          activeMapId: app.activeTacticalMapId,
          maps: app.tacticalMaps.map(({ id, name }) => ({ id, name })),
        })}
      </Text>
      <Text testID="combat-tool-panels-attacker-id" style={{ display: 'none' }}>{testAttackerId}</Text>
      <Text testID="combat-tool-panels-defender-id" style={{ display: 'none' }}>{testDefenderId ?? ''}</Text>
      {weaponSelectionFixture ? (
        <>
          <Text testID="combat-tool-panels-preview-weapon-ids" style={{ display: 'none' }}>
            {JSON.stringify(testPreviewAttackWeaponIds)}
          </Text>
          <Text testID="combat-tool-panels-selected-attack-weapon-id" style={{ display: 'none' }}>
            {testSelectedAttackWeaponId ?? ''}
          </Text>
        </>
      ) : null}
      {gunnerControlsFixture ? (
        <Text testID="combat-tool-panels-gunner-state" style={{ display: 'none' }}>
          {JSON.stringify({
            reload: gunnerHudEvent.reload ?? null,
            ammoPickerMountId: gunnerHudEvent.ammoPickerMountId ?? null,
            selectedMountId: selectedGunnerMountId,
          })}
        </Text>
      ) : null}
      <Text testID="combat-tool-panels-active-id" style={{ display: 'none' }}>
        {app.initiativeEntries.find(entry => entry.isActive)?.characterId ?? ''}
      </Text>
      <Text testID="combat-tool-panels-active-ap" style={{ display: 'none' }}>
        {app.initiativeEntries.find(entry => entry.isActive)?.currentAP ?? ''}
      </Text>
      {pilotCrashFixture && pilotCrashFixtureReady ? (
        <Text testID="pilot-crash-browser-state" style={{ display: 'none' }}>
          {JSON.stringify({
            activeEntryId: app.activeEntryId,
            currentRound: app.currentRound,
            pendingCrashes: app.pendingVehicleTreadCrashes.map(({ cause, vehicleCharacterId }) => ({
              cause, vehicleCharacterId,
            })),
            pilotHp: app.characters.find(character => character.id === PILOT_CRASH_PILOT_ID)?.currentHp,
            pilotSwimming: app.characters.find(character => character.id === PILOT_CRASH_PILOT_ID)?.isSwimming ?? false,
            pilotWeaponIds: app.characters.find(character => character.id === PILOT_CRASH_PILOT_ID)?.inventoryWeaponIds ?? [],
            vehicleHp: app.characters.find(character => character.id === PILOT_CRASH_VEHICLE_ID)?.currentHp,
            vehicleCapsized: app.characters.find(character => character.id === PILOT_CRASH_VEHICLE_ID)?.vehicle?.capsized ?? false,
            crashResolved: app.tacticalBoard.tokens.find(token => token.characterId === PILOT_CRASH_VEHICLE_ID)
              ?.path?.crashResolved ?? false,
          })}
        </Text>
      ) : null}
      <Text testID="combat-tool-panels-ammo-ap" style={{ display: 'none' }}>
        {selectedCombatantAp ?? ''}
      </Text>
      {trapPlacementFixture && trapFixtureReady ? (
        <Text testID="combat-gm-trap-placement-state" style={{ display: 'none' }}>
          {JSON.stringify({
            grid: app.tacticalBoard.grid,
            pendingCheck: pendingTrapCheck,
            pendingPlacement: pendingTrapPlacement
              ? {
                characterId: pendingTrapPlacement.character.id,
                initialCell: pendingTrapPlacement.initialCell,
                gmPlacement: pendingTrapPlacement.gmPlacement,
              }
              : null,
            savedDevices: app.characters
              .filter(character => character.id.startsWith('browser-gm-trap-device-'))
              .map(character => ({
                characterId: character.id,
                tokenCount: app.tacticalBoard.tokens.filter(token => token.characterId === character.id).length,
                tokens: app.tacticalBoard.tokens
                  .filter(token => token.characterId === character.id)
                  .map(({ q, r }) => ({ q, r })),
              })),
          })}
        </Text>
      ) : null}
      {vehicleBlastFixture && vehicleBlastTarget && vehicleBlastStructure && vehicleBlastEngine && vehicleBlastDrive ? (
        <Text testID="vehicle-blast-browser-state" style={{ display: 'none' }}>
          {JSON.stringify({
            vehicleId: vehicleBlastTarget.id,
            preselectedSystemId: vehicleBlastStructure.id,
            engineSystemId: vehicleBlastEngine.id,
            initialStructureHp: vehicleBlastFixtureVehicle?.currentHp,
            initialEngineHp: vehicleBlastEngine.currentHp,
            initialDriveHp: vehicleBlastDrive.currentHp,
            currentStructureHp: vehicleBlastTarget.vehicle?.systems.find(system => system.id === vehicleBlastStructure.id)?.currentHp,
            currentEngineHp: vehicleBlastTarget.vehicle?.systems.find(system => system.id === vehicleBlastEngine.id)?.currentHp,
            currentDriveHp: vehicleBlastTarget.vehicle?.systems.find(system => system.id === vehicleBlastDrive.id)?.currentHp,
            currentVehicleHp: vehicleBlastTarget.currentHp,
            applyCount: vehicleBlastApplyCount,
            damage: app.areaAttackReceipt?.results.find(result => result.targetId === vehicleBlastTarget.id)?.damage ?? null,
          })}
        </Text>
      ) : null}
      <CombatVisualizerModal
          visible={visualizerVisible}
          onClose={() => setVisualizerVisible(false)}
          initialSelectedId={vehicleBlastFixture ? vehicleBlastTestId : initialSelectedId}
          attackerId={testAttackerId}
          defenderId={testDefenderId}
          onAttackerChange={id => {
            setTestAttackerId(id);
            if (weaponSelectionFixture) {
              setTestSelectedAttackWeaponId(testPreviewAttackWeaponIds[id] ?? null);
            }
          }}
          onDefenderChange={setTestDefenderId}
          combatPanel={null}
          isBurst={false}
          burstRangeCells={0}
          combatHudWeapons={combatHudWeapons}
          getCombatHudControlsForCharacter={characterId => {
            if (!weaponSelectionFixture || !characterId.startsWith('browser-panel-character-')) {
              return { weaponSlots: [], selectedWeaponId: null };
            }
            const availableSlots = gunnerControlsFixture ? gunnerMountSlots : previewWeaponSlots;
            return {
              weaponSlots: availableSlots,
              selectedWeaponId: testPreviewAttackWeaponIds[characterId] ?? availableSlots[0].id,
            };
          }}
          selectedAttackWeaponId={weaponSelectionFixture
            ? testSelectedAttackWeaponId
            : combatHudWeapons[0]?.id ?? null}
          selectedFireMode="S"
          targetedAttackOptions={[]}
          onTargetedAttackSelect={() => {}}
          onAttackWeaponSelect={(weaponId, characterId) => {
            if (!weaponSelectionFixture) return;
            if (characterId && characterId !== testAttackerId) {
              setTestPreviewAttackWeaponIds(current => ({ ...current, [characterId]: weaponId }));
            } else {
              setTestSelectedAttackWeaponId(weaponId);
            }
          }}
          onToggleWeapon={() => {}}
          onReloadSelectedWeapon={(weaponId, characterId) => {
            if (gunnerControlsFixture && weaponId) {
              setGunnerHudEvent(current => ({
                ...current,
                reload: { weaponId, characterId: characterId ?? null },
              }));
            }
          }}
          onFireModeSelect={() => {}}
          actionsPopup={gunnerControlsFixture ? (
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                testID="gunner-ammo-picker-open"
                onPress={() => setGunnerHudEvent(current => ({
                  ...current,
                  ammoPickerMountId: selectedGunnerMountId,
                }))}
                style={{ padding: 10, borderWidth: 1 }}
              >
                <Text>CHANGE AMMO · {gunnerMountSlots.find(slot => slot.id === selectedGunnerMountId)?.name}</Text>
              </TouchableOpacity>
              {gunnerHudEvent.ammoPickerMountId ? (
                <View testID="gunner-ammo-picker" style={{ padding: 10, borderWidth: 1 }}>
                  <Text>AMMO FOR {gunnerMountSlots.find(slot => slot.id === gunnerHudEvent.ammoPickerMountId)?.name}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          attackPopup={null}
          areaAttackPopup={vehicleBlastFixture
            && showVehicleBlastSheet
            && vehicleBlastTarget
            && vehicleBlastAttack ? (
              <AreaAttackModal
                visible
                inline
                combatants={[vehicleBlastTarget]}
                initialAttack={vehicleBlastAttack}
                initialDefenderId={vehicleBlastTarget.id}
                profiles={[VEHICLE_BLAST_PROFILE]}
                rangeOverrides={{}}
                onSaveRange={() => {}}
                onClose={() => setShowVehicleBlastSheet(false)}
                onApply={(attack, targetIds) => {
                  setVehicleBlastApplyCount(count => count + 1);
                  return app.applyAreaAttack(attack, targetIds);
                }}
                receipt={app.areaAttackReceipt}
              />
            ) : null}
          vehicleCrashPopup={pilotCrashFixture && app.pendingVehicleTreadCrashes.some(event => !event.dismissed) ? (
            <VehicleCrashResolutionModal
              inline
              event={app.pendingVehicleTreadCrashes.find(event => !event.dismissed) ?? null}
              exitMode={app.vehicleCrashExitMode}
              characters={app.characters}
              weapons={app.allWeapons}
              armor={app.allArmor}
              supplyNames={Object.fromEntries(
                [...app.allAmmo, ...app.customTools, ...app.customConsumables].map(item => [item.id, item.name]),
              )}
              applyDamage={app.applyDamage}
              updateCharacter={app.updateCharacter}
              addInjury={app.addInjury}
              setKnockedOut={app.setKnockedOut}
              updateTacticalBoard={app.updateTacticalBoard}
              onComplete={app.completePendingVehicleCrash}
              onDismiss={app.dismissPendingVehicleTreadCrash}
              updateResolution={app.updatePendingVehicleTreadCrash}
            />
          ) : null}
          onAreaAttack={() => {}}
          areaProfiles={[]}
          pendingTrapPlacement={trapPlacementFixture ? pendingTrapPlacement : null}
          onTrapPlacementRequest={trapPlacementFixture ? (weaponId, cell) => {
            setPendingTrapCheck({ weaponId, cell });
            return true;
          } : undefined}
          onConfirmTrapPlacement={trapPlacementFixture ? confirmTrapPlacement : undefined}
          onCancelTrapPlacement={trapPlacementFixture ? () => setPendingTrapPlacement(null) : undefined}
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
      {trapPlacementFixture && pendingTrapCheck ? (
        <View
          testID="combat-gm-trap-check-dialog"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            zIndex: 1000,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            backgroundColor: '#000b',
          }}
        >
          <View style={{ gap: 12, padding: 18, borderRadius: 10, backgroundColor: '#202020' }}>
            <Text style={{ color: 'white' }}>
              GM Traps check for {app.allWeapons.find(weapon => weapon.id === pendingTrapCheck.weaponId)?.name}
            </Text>
            <TouchableOpacity
              testID="place-device-success"
              accessibilityRole="button"
              onPress={() => resolveTrapCheck(true)}
              style={{ padding: 12, backgroundColor: '#387b42' }}
            >
              <Text style={{ color: 'white' }}>GM confirms successful Traps check</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="place-device-cancel"
              accessibilityRole="button"
              onPress={() => setPendingTrapCheck(null)}
              style={{ padding: 10 }}
            >
              <Text style={{ color: 'white' }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}
