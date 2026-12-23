import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Character } from '@/context/types';
import { useColors } from '@/hooks/useColors';
import {
  calculateDrivingSpeedStep,
  drivingPilotCheck,
  movementObstacleOnPath,
  planDriving,
  type BoardCell,
  type BoardPath,
  type BoardToken,
  type DrivingInput,
  type TacticalBoard,
} from '@/data/tacticalBoard';
import {
  DEFAULT_PILOT_TERRAIN_ID,
  PILOT_TERRAINS,
  resolveVehiclePerformance,
  vehicleSystemStatus,
} from '@/data/vehicles';
import { tr } from './i18n';
import { translateText } from '@/data/localization';
import { Btn, Label, Note, NumInput, Row, Section } from './ui';

type SharedProps = {
  board: TacticalBoard;
  characters: readonly Character[];
  token: BoardToken | undefined;
  round: number;
  update: (fn: (board: TacticalBoard) => TacticalBoard) => void;
  effectivePilot: (character: Character) => number;
};

function Stat({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={{
      flexGrow: 1,
      minWidth: 95,
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 6,
      backgroundColor: colors.background,
    }}>
      <Label>{label}</Label>
      <Text style={{ color: colors.text, fontSize: 13, fontWeight: '800' }}>{value}</Text>
    </View>
  );
}

export default function DrivingPanel(props: SharedProps & {
  onPreview: (cells: BoardCell[] | null, blocked?: boolean) => void;
  combatActive: boolean;
  activeActorId: string | null;
  gm: boolean;
}) {
  const { token, board, round } = props;
  const colors = useColors();
  const vehicleCharacter = token
    ? props.characters.find(character => character.id === token.characterId)
    : undefined;
  const pilot = props.characters.find(character => character.id === vehicleCharacter?.vehicleCrew?.pilotCharacterId);
  const vehicle = vehicleCharacter?.vehicle;
  const performance = vehicle ? resolveVehiclePerformance(vehicle) : undefined;
  const controlsSystem = performance?.systems.find(system => system.kind === 'controls');
  const controlsOperational = !controlsSystem || vehicleSystemStatus(controlsSystem) === 'operational';
  const terrain = PILOT_TERRAINS.find(item => item.id === (board.pilotTerrainId ?? DEFAULT_PILOT_TERRAIN_ID))
    ?? PILOT_TERRAINS.find(item => item.id === DEFAULT_PILOT_TERRAIN_ID)!;
  const [desiredSpeed, setDesiredSpeed] = useState(token?.speedKph ?? 0);
  const [maneuver, setManeuver] = useState<BoardPath['maneuver']>('straight');
  const [sheetPilot, setSheetPilot] = useState(0);
  const [sheetError, setSheetError] = useState<string | null>(null);

  useEffect(() => {
    setDesiredSpeed(token?.path?.round === round
      ? token.path.desiredSpeedKph ?? token.path.speedKph
      : token?.speedKph ?? 0);
  }, [token?.characterId, token?.speedKph, token?.path?.round, token?.path?.desiredSpeedKph, round]);

  useEffect(() => {
    if (!pilot) {
      setSheetPilot(0);
      setSheetError(null);
      return;
    }
    try {
      setSheetPilot(props.effectivePilot(pilot));
      setSheetError(null);
    } catch (error) {
      setSheetError(error instanceof Error ? error.message : 'Pilot skill could not be resolved.');
    }
  }, [pilot?.id, props.effectivePilot]);

  const speedStep = useMemo(() => {
    if (!token || !performance) return { speedKph: 0, turnsToTarget: null };
    return calculateDrivingSpeedStep(
      token.speedKph,
      desiredSpeed,
      performance.accelerationKphPerRound,
      performance.brakingKphPerRound,
    );
  }, [token?.speedKph, desiredSpeed, performance?.accelerationKphPerRound, performance?.brakingKphPerRound]);

  const plan = useMemo(() => {
    if (!token || !vehicle || !performance || sheetError) return { path: null as BoardPath | null, error: sheetError };
    if (speedStep.turnsToTarget === null && desiredSpeed !== token.speedKph) {
      return { path: null as BoardPath | null, error: 'This vehicle has no usable acceleration or braking rate for that speed change.' };
    }
    try {
      const path = planDriving(token, vehicle, {
        speedKph: speedStep.speedKph,
        desiredSpeedKph: desiredSpeed,
        maneuver,
        pilotSkill: sheetPilot,
        terrainModifier: terrain.modifier,
        weatherModifier: 0,
        night: false,
        driverAttacked: token.driverAttackedRound === round,
        round,
      }, board);
      const obstruction = movementObstacleOnPath(token, path.cells, board, path.facing);
      return {
        path,
        error: obstruction ? `Vehicle path is blocked by ${obstruction.name}.` : null,
      };
    } catch (error) {
      return { path: null as BoardPath | null, error: error instanceof Error ? error.message : 'Invalid driving plan.' };
    }
  }, [token, vehicle, performance, sheetError, speedStep.speedKph, speedStep.turnsToTarget, desiredSpeed,
    maneuver, sheetPilot, terrain.modifier, round, board]);

  const queued = token?.path?.round === round ? token.path : undefined;
  const preview = queued ?? plan.path;
  const obstruction = preview && token ? movementObstacleOnPath(token, preview.cells, board, preview.facing) : null;
  useEffect(() => {
    props.onPreview(preview?.cells ?? null, !!obstruction || (!queued && !!plan.error));
  }, [preview?.cells, obstruction?.id, queued, plan.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => props.onPreview(null, false), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!token || !vehicleCharacter?.vehicle || !performance) {
    return <Section title="DRIVING PLAN"><Note>Select a vehicle token to plan its maneuver.</Note></Section>;
  }
  const vehicleProfile = vehicleCharacter.vehicle;
  const topSpeed = performance.topSpeedKph ?? vehicleProfile.topSpeedKph;
  const moved = token.lastMovedRound === round;
  const turnBlocked = props.combatActive && !props.gm && props.activeActorId !== pilot?.id;
  const queuePath = (path: BoardPath) => props.update(current => ({
    ...current,
    tokens: current.tokens.map(item => item.characterId === token.characterId
      && item.lastMovedRound !== round && item.path?.round !== round
      ? { ...item, path }
      : item),
  }));
  const cancelQueuedPath = () => props.update(current => ({
    ...current,
    tokens: current.tokens.map(item => item.characterId === token.characterId
      && item.path?.round === round && item.path.check === 'pending'
      ? { ...item, path: undefined }
      : item),
  }));
  const adjustDesiredSpeed = (amount: number) => {
    const upperLimit = topSpeed === null ? 2000 : topSpeed;
    setDesiredSpeed(current => Math.max(0, Math.min(upperLimit, current + amount)));
  };
  const turnsLabel = speedStep.turnsToTarget === null
    ? tr('Unavailable')
    : speedStep.turnsToTarget === 1
      ? tr('1 vehicle turn')
      : tr('{0} vehicle turns', speedStep.turnsToTarget);

  return (
    <View style={{ gap: 8 }}>
      <Section title={tr('DRIVE PLAN: {0}', vehicleCharacter.name)}>
        <Note>{tr('Choose straight or a maneuver, then set the desired speed. The queued vehicle turn uses only the speed allowed by its acceleration or braking rate.')}</Note>
        <View testID="driving-performance-readouts" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          <Stat label={tr('CURRENT SPEED')} value={`${token.speedKph} KPH`} />
          <Stat label={tr('TOP SPEED')} value={topSpeed === null ? '—' : `${topSpeed} KPH`} />
          <Stat label={tr('ACCELERATION')} value={performance.accelerationKphPerRound === null ? '—' : `${performance.accelerationKphPerRound} KPH/turn`} />
          <Stat label={tr('BRAKING')} value={performance.brakingKphPerRound === null ? '—' : `${performance.brakingKphPerRound} KPH/turn`} />
          <Stat label={tr('TURN RADIUS')} value={performance.turningRadiusMeters === null ? '—' : `${performance.turningRadiusMeters} M`} />
        </View>

        <Label>{tr('MANEUVER')}</Label>
        <Row>
          {(['straight', 'left', 'right'] as const).map(value => (
            <Btn
              key={value}
              compact
              label={translateText(value === 'straight' ? 'STRAIGHT' : value === 'left' ? 'LEFT MANEUVER' : 'RIGHT MANEUVER')}
              active={maneuver === value}
              testID={`driving-maneuver-${value}`}
              disabled={value !== 'straight' && !controlsOperational}
              icon={value === 'left' ? 'corner-up-left' : value === 'right' ? 'corner-up-right' : 'arrow-up'}
              onPress={() => setManeuver(value)}
            />
          ))}
        </Row>
        {!controlsOperational ? (
          <View testID="driving-controls-inoperative">
            <Note tone="error">
              {tr('Controls are inoperative: steering and voluntary speed changes are blocked.')}
            </Note>
          </View>
        ) : null}

        <Label>{tr('DESIRED SPEED')}</Label>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Btn
            compact
            icon="minus"
            label="5"
            testID="driving-speed-minus"
            disabled={!controlsOperational || desiredSpeed <= 0 || !!queued}
            onPress={() => adjustDesiredSpeed(-5)}
          />
          <View style={{ minWidth: 105, alignItems: 'center' }}>
            <Text style={{ color: colors.primary, fontSize: 17, fontWeight: '900' }}>{desiredSpeed} KPH</Text>
          </View>
          <Btn
            compact
            icon="plus"
            label="5"
            testID="driving-speed-plus"
            disabled={!controlsOperational || desiredSpeed >= (topSpeed ?? 2000) || !!queued}
            onPress={() => adjustDesiredSpeed(5)}
          />
          <Note>{tr('{0} until desired speed', turnsLabel)}</Note>
        </View>
        <Note>{tr('This vehicle turn: {0} KPH. Desired: {1} KPH.', speedStep.speedKph, desiredSpeed)}</Note>
        <Note>{tr('Map terrain: {0} ({1}).', translateText(terrain.label), terrain.modifier >= 0 ? `+${terrain.modifier}` : terrain.modifier)}</Note>
        {pilot ? <Note>{tr('Assigned pilot: {0}. Effective Pilot skill: {1}.', pilot.name, sheetPilot)}</Note> : <Note tone="warn">{tr('No pilot is assigned. The Pilot check will use 0 skill.')}</Note>}
        {sheetError ? <Note tone="error">{tr('Pilot skill could not be resolved: {0}', sheetError)}</Note> : null}
        {turnBlocked ? <Note tone="warn">{tr('Queue this path on the assigned pilot’s initiative. The GM can override turn order.')}</Note> : null}
        {moved ? <Note tone="warn">{tr('This vehicle already moved this round.')}</Note> : null}
        {queued ? (
          <View testID="driving-plan-preview" style={{ gap: 4 }}>
            <Label>{tr('QUEUED PATH')}</Label>
            <Note>{tr('{0} cells, {1} maneuver. Vehicle-turn speed: {2} KPH; desired speed: {3} KPH.', queued.cells.length, translateText(queued.maneuver.toUpperCase()), queued.speedKph, queued.desiredSpeedKph ?? queued.speedKph)}</Note>
          </View>
        ) : plan.error ? (
          <Note tone="error">{tr(plan.error)}</Note>
        ) : plan.path ? (
          <View testID="driving-plan-preview" style={{ gap: 4 }}>
            <Label>{tr('MANEUVER PREVIEW')}</Label>
            <Note>{tr('Preview: {0} cells, final facing {1} degrees.', plan.path.cells.length, plan.path.facing)}</Note>
          </View>
        ) : null}
        <Row>
          {!queued ? (
            <Btn
              icon="flag"
              label={tr('QUEUE PATH')}
              testID="driving-queue-path"
              disabled={!plan.path || !!plan.error || moved || turnBlocked || !!sheetError}
              onPress={() => plan.path && !plan.error && queuePath(plan.path)}
            />
          ) : queued.check === 'pending' ? (
            <Btn icon="trash-2" danger label={tr('CANCEL QUEUED PATH')} onPress={cancelQueuedPath} />
          ) : (
            <Note tone={queued.check === 'success' ? 'info' : 'error'}>{tr('Pilot result: {0}.', translateText(queued.check.toUpperCase()))}</Note>
          )}
        </Row>
      </Section>
    </View>
  );
}

const MODIFIER_LABELS: Record<string, string> = {
  'pilot-skill': 'PILOT SKILL',
  'gm-bonus': 'GM BONUS',
  terrain: 'MAP TERRAIN',
  'vehicle-terrain': 'VEHICLE TERRAIN',
  weather: 'WEATHER',
  motorcycle: 'MOTORCYCLE',
  ultralight: 'ULTRALIGHT',
  night: 'NIGHT',
  'over-half-top-speed': 'OVER HALF TOP SPEED',
  'over-double-current-speed': 'OVER DOUBLE CURRENT SPEED',
  'under-half-current-speed': 'UNDER HALF CURRENT SPEED',
  'turning-speed': 'TURNING SPEED',
  'driver-attacked': 'DRIVER ATTACKED',
};

export function PilotCheckPanel(props: SharedProps & {
  combatActive: boolean;
  activeActorId: string | null;
  gm: boolean;
  immediateMovement?: boolean;
  onPreview: (cells: BoardCell[] | null, blocked?: boolean) => void;
  onClose: () => void;
  onCrash: (vehicleCharacterId: string, speedKph: number) => void;
  onImmediateMovementResolved?: (vehicleCharacterId: string) => void;
}) {
  const colors = useColors();
  const { token, board, round } = props;
  const vehicleCharacter = token ? props.characters.find(character => character.id === token.characterId) : undefined;
  const vehicle = vehicleCharacter?.vehicle;
  const pilot = props.characters.find(character => character.id === vehicleCharacter?.vehicleCrew?.pilotCharacterId);
  const terrain = PILOT_TERRAINS.find(item => item.id === (board.pilotTerrainId ?? DEFAULT_PILOT_TERRAIN_ID))
    ?? PILOT_TERRAINS.find(item => item.id === DEFAULT_PILOT_TERRAIN_ID)!;
  const path = token?.path?.round === round ? token.path : undefined;
  const [pilotSkill, setPilotSkill] = useState(0);
  const [skillError, setSkillError] = useState<string | null>(null);
  const [weatherModifier, setWeatherModifier] = useState(path?.weatherModifier ?? 0);
  const [gmPilotBonus, setGmPilotBonus] = useState(path?.gmPilotBonus ?? 0);
  const [night, setNight] = useState(path?.night ?? false);
  const [manualRoll, setManualRoll] = useState(1);

  useEffect(() => {
    setWeatherModifier(path?.weatherModifier ?? 0);
    setGmPilotBonus(path?.gmPilotBonus ?? 0);
    setNight(path?.night ?? false);
  }, [path?.round, path?.weatherModifier, path?.gmPilotBonus, path?.night]);

  useEffect(() => {
    if (!pilot) {
      setPilotSkill(0);
      setSkillError(null);
      return;
    }
    try {
      setPilotSkill(props.effectivePilot(pilot));
      setSkillError(null);
    } catch (error) {
      setSkillError(error instanceof Error ? error.message : 'Pilot skill could not be resolved.');
    }
  }, [pilot?.id, props.effectivePilot]);

  const input: DrivingInput | undefined = token && path ? {
    speedKph: path.speedKph,
    desiredSpeedKph: path.desiredSpeedKph,
    maneuver: path.maneuver,
    pilotSkill,
    terrainModifier: terrain.modifier,
    weatherModifier,
    gmPilotBonus,
    night,
    driverAttacked: token.driverAttackedRound === round,
    round,
  } : undefined;
  const result = token && vehicle && input ? drivingPilotCheck(token, vehicle, input) : null;
  const obstruction = token && path ? movementObstacleOnPath(token, path.cells, board, path.facing) : null;
  useEffect(() => {
    props.onPreview(path?.cells ?? null, !!obstruction);
  }, [path?.cells, obstruction?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => props.onPreview(null, false), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!token || !vehicleCharacter?.vehicle || !path || !result) {
    return (
      <Section title={tr('PILOT CHECK')}>
        <Note tone="warn">{tr('There is no vehicle maneuver queued for this round. Select the pilot and queue a path first.')}</Note>
        <Btn icon="x" label={tr('CLOSE')} onPress={props.onClose} />
      </Section>
    );
  }

  const turnBlocked = props.combatActive && !props.gm
    && props.activeActorId !== (props.immediateMovement ? pilot?.id : token.characterId);
  const updatePath = (check: BoardPath['check'], roll?: number) => props.update(current => ({
    ...current,
    tokens: current.tokens.map(item => item.characterId === token.characterId && item.path?.round === round
      ? {
        ...item,
        path: {
          ...item.path,
          target: result.target,
          weatherModifier,
          gmPilotBonus,
          night,
          check,
          ...(roll === undefined ? {} : { roll }),
        },
      }
      : item),
  }));
  const resolveCheck = (check: 'success' | 'failure', roll?: number) => {
    updatePath(check, roll);
    if (check === 'failure') props.onCrash(token.characterId, path.speedKph);
    else if (props.immediateMovement) props.onImmediateMovementResolved?.(token.characterId);
    props.onClose();
  };
  const autoRoll = () => {
    const roll = 1 + Math.floor(Math.random() * 100);
    resolveCheck(roll <= result.target ? 'success' : 'failure', roll);
  };
  const modifierRows = result.modifiers.filter(modifier => modifier.value !== 0 || modifier.key === 'pilot-skill' || modifier.key === 'terrain');
  const statusLabel = path.check === 'pending'
    ? tr('PENDING')
    : path.roll === undefined
      ? tr(path.check.toUpperCase())
      : tr('{0} · roll {1}', translateText(path.check.toUpperCase()), path.roll);

  return (
    <View style={{ gap: 8 }}>
      <Section title={tr('PILOT CHECK: {0}', vehicleCharacter.name)}>
        <Note>{props.immediateMovement
          ? tr('This check resolves the path during the active driver’s turn. A successful check moves the vehicle immediately.')
          : tr('This check resolves the path queued on the pilot’s turn. The vehicle moves only on its own initiative after the check succeeds.')}</Note>
        {turnBlocked ? <Note tone="warn">{props.immediateMovement
          ? tr('Resolve this check on the assigned driver’s initiative. The GM can override turn order.')
          : tr('Resolve this check on the vehicle’s initiative. The GM can override turn order.')}</Note> : null}
        {skillError ? <Note tone="error">{tr('Pilot skill could not be resolved: {0}', skillError)}</Note> : null}
        {obstruction ? <Note tone="error">{tr('The queued route is blocked by {0}.', obstruction.name)}</Note> : null}
        <View testID="pilot-check-modifiers" style={{ gap: 4 }}>
          <Label>{tr('CUMULATIVE PILOT MODIFIERS')}</Label>
          {modifierRows.map(modifier => (
            <View key={modifier.key} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text, fontSize: 11 }}>{tr(MODIFIER_LABELS[modifier.key] ?? modifier.key)}</Text>
              <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '800' }}>{modifier.value > 0 ? `+${modifier.value}` : modifier.value}</Text>
            </View>
          ))}
        </View>
        <Row>
          <NumInput label={tr('WEATHER MOD')} value={weatherModifier} onChange={setWeatherModifier} />
          <NumInput label={tr('GM PILOT BONUS')} value={gmPilotBonus} onChange={setGmPilotBonus} />
          <Btn compact label={tr('NIGHT')} active={night} onPress={() => setNight(value => !value)} />
        </Row>
        <View testID="pilot-check-target" style={{ alignItems: 'center', gap: 2, paddingVertical: 8 }}>
          <Label>{tr('CHANCE TO PASS')}</Label>
          <Text style={{ color: colors.primary, fontSize: 25, fontWeight: '900' }}>{result.target}%</Text>
          <Note>{tr('Roll d100 at or below {0}. Path status: {1}.', result.target, statusLabel)}</Note>
        </View>
        {path.check === 'failure' ? (
          <Note tone="error">{props.immediateMovement
            ? tr('Pilot check failed at {0} KPH. Resolve the crash before ending the driver’s turn.', path.speedKph)
            : tr('Pilot check failed at {0} KPH. Crash resolution is required before this vehicle turn can end.', path.speedKph)}</Note>
        ) : path.check === 'success' ? (
          <Note tone="info">{props.immediateMovement
            ? tr('Pilot check passed. The vehicle moved during the driver’s turn.')
            : tr('Pilot check passed. The path will resolve on the vehicle’s initiative.')}</Note>
        ) : null}
        <Row>
          <Btn
            icon="shuffle"
            label={tr('AUTO-ROLL D100')}
            testID="pilot-check-auto-roll"
            disabled={turnBlocked || !!skillError || !!obstruction || path.check !== 'pending'}
            onPress={autoRoll}
          />
          <NumInput label={tr('PHYSICAL ROLL')} value={manualRoll} onChange={setManualRoll} width={80} />
          <Btn
            icon="check"
            label={tr('APPLY')}
            testID="pilot-check-apply-roll"
            disabled={turnBlocked || !!skillError || !!obstruction || path.check !== 'pending' || manualRoll < 1 || manualRoll > 100 || !Number.isInteger(manualRoll)}
            onPress={() => resolveCheck(manualRoll <= result.target ? 'success' : 'failure', manualRoll)}
          />
        </Row>
        <Row>
          <Btn icon="check" label={tr('CONFIRM SUCCESS')} disabled={turnBlocked || !!obstruction} onPress={() => resolveCheck('success')} />
          <Btn icon="x" danger label={tr('CONFIRM FAILURE')} disabled={turnBlocked} onPress={() => resolveCheck('failure')} />
        </Row>
      </Section>
    </View>
  );
}
