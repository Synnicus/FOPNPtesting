import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as Touch,
} from '@/components/LocalizedText';
import type { Character, InjuryLocation } from '@/context/types';
import type { TacticalBoard, VehicleCollisionEvent } from '@/data/tacticalBoard';
import { boardTokenFor, facingToward } from '@/data/tacticalBoard';
import { vehicleCrashDamageDice } from '@/data/vehicles';
import { useColors } from '@/hooks/useColors';

type Outcome = {
  sourcePilotPassed?: boolean;
  targetPilotPassed?: boolean;
  pedestrianDodged?: boolean;
  pedestrianDamage?: number;
  pedestrianBrokenLimbLocation?: InjuryLocation;
};

type Props = {
  event: VehicleCollisionEvent | null;
  characters: Character[];
  board: TacticalBoard;
  blindsideMode: 'gm' | 'facing' | 'always';
  failedDodgeDamageMode: 'gmDamage' | 'crashDamage' | 'provideRule';
  onResolve: (outcome: Outcome) => void;
  onDismiss: (eventId: string) => void;
  onReopen: (eventId: string) => void;
};

function rollPercentile() {
  return 1 + Math.floor(Math.random() * 100);
}

function angleGap(a: number, b: number) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function CheckControls({
  testID,
  label,
  target,
  value,
  onChange,
  colors,
}: {
  testID: string;
  label: string;
  target: number;
  value: boolean | null;
  onChange: (passed: boolean) => void;
  colors: ReturnType<typeof useColors>;
}) {
  const roll = () => onChange(rollPercentile() <= target);
  return (
    <View style={{ gap: 7, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
      <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
        {label} · TARGET {target}%
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Touch
          testID={`${testID}-roll`}
          accessibilityRole="button"
          onPress={roll}
          style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6, backgroundColor: colors.primary }}
        >
          <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>ROLL D100</Text>
        </Touch>
        <Touch
          testID={`${testID}-pass`}
          accessibilityRole="button"
          accessibilityState={{ selected: value === true }}
          onPress={() => onChange(true)}
          style={{ paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: value === true ? colors.primary : colors.border, borderRadius: 6 }}
        >
          <Text style={{ color: value === true ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>CONFIRM SUCCESS</Text>
        </Touch>
        <Touch
          testID={`${testID}-fail`}
          accessibilityRole="button"
          accessibilityState={{ selected: value === false }}
          onPress={() => onChange(false)}
          style={{ paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: value === false ? colors.destructive : colors.border, borderRadius: 6 }}
        >
          <Text style={{ color: value === false ? colors.destructive : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>CONFIRM FAILURE</Text>
        </Touch>
      </View>
      {value !== null ? (
        <Text testID={`${testID}-result`} style={{ color: value ? colors.primary : colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
          {value ? 'SUCCESS' : 'FAILURE'}
        </Text>
      ) : null}
    </View>
  );
}

export default function VehicleCollisionResolutionModal(props: Props) {
  const colors = useColors();
  const [sourcePassed, setSourcePassed] = useState<boolean | null>(null);
  const [targetPassed, setTargetPassed] = useState<boolean | null>(null);
  const [pedestrianDodged, setPedestrianDodged] = useState<boolean | null>(null);
  const [gmBlindsided, setGmBlindsided] = useState(false);
  const [damageText, setDamageText] = useState('');
  const [rolledDamage, setRolledDamage] = useState<number | null>(null);
  const [checkBrokenLimb, setCheckBrokenLimb] = useState(false);
  const [brokenLimbRoll, setBrokenLimbRoll] = useState<number | null>(null);
  const [brokenLimbLocation, setBrokenLimbLocation] = useState<InjuryLocation | null>(null);
  const event = props.event;
  useEffect(() => {
    setSourcePassed(null);
    setTargetPassed(null);
    setPedestrianDodged(null);
    setGmBlindsided(false);
    setDamageText('');
    setRolledDamage(null);
    setCheckBrokenLimb(false);
    setBrokenLimbRoll(null);
    setBrokenLimbLocation(null);
  }, [event?.id]);
  const sourceVehicle = event
    ? props.characters.find(character => character.id === event.vehicleCharacterId)
    : undefined;
  const target = event
    ? props.characters.find(character => character.id === event.targetCharacterId)
    : undefined;
  const sourceDriver = sourceVehicle?.vehicleCrew?.pilotCharacterId
    ? props.characters.find(character => character.id === sourceVehicle.vehicleCrew?.pilotCharacterId)
    : undefined;
  const targetDriver = target?.vehicleCrew?.pilotCharacterId
    ? props.characters.find(character => character.id === target.vehicleCrew?.pilotCharacterId)
    : undefined;
  const sourceToken = event ? boardTokenFor(event.vehicleCharacterId, props.board, props.characters) : undefined;
  const targetToken = event ? boardTokenFor(event.targetCharacterId, props.board, props.characters) : undefined;
  const automaticallyBlindsided = useMemo(() => {
    if (!event || !targetToken || props.blindsideMode !== 'facing') return false;
    const attackerCell = sourceToken ?? { q: event.impactCell.q, r: event.impactCell.r };
    const approach = facingToward(targetToken, attackerCell, props.board.grid);
    return approach !== null && angleGap(targetToken.facing, approach) >= 135;
  }, [event, props.blindsideMode, props.board.grid, sourceToken, targetToken]);
  const blindsided = props.blindsideMode === 'gm'
    ? gmBlindsided
    : props.blindsideMode === 'facing'
      ? automaticallyBlindsided
      : false;
  const targetIsVehicle = !!target?.vehicle;
  const sourcePilotTarget = Math.max(0, Math.min(100,
    (sourceDriver ? 2 * (sourceDriver.special.agility + sourceDriver.special.perception) : 0)
      - 5 * Math.floor((event?.speedKph ?? 0) / 10),
  ));
  const targetPilotTarget = Math.max(0, Math.min(100,
    (targetDriver ? 2 * (targetDriver.special.agility + targetDriver.special.perception) : 0)
      - 5 * Math.floor((event?.targetSpeedKph ?? 0) / 10),
  ));
  const agilityTarget = Math.max(0, Math.min(100, (target?.special.agility ?? 0) * 10));
  const damageDiceCount = vehicleCrashDamageDice(event?.speedKph ?? 0);
  const pedestrianHit = blindsided || pedestrianDodged === false;
  const damageReady = props.failedDodgeDamageMode === 'crashDamage'
    ? rolledDamage !== null
    : damageText !== '' && Number.isFinite(Number(damageText)) && Number(damageText) >= 0;
  const brokenLimbReady = !checkBrokenLimb || brokenLimbRoll !== null;
  const canResolve = event && (targetIsVehicle
    ? sourcePassed !== null && targetPassed !== null
    : blindsided || pedestrianDodged !== null)
    && (targetIsVehicle || !pedestrianHit || damageReady)
    && (targetIsVehicle || !pedestrianHit || brokenLimbReady);

  if (!event) return null;
  if (event.dismissed) {
    return (
      <Touch
        testID="reopen-vehicle-collision"
        accessibilityRole="button"
        onPress={() => props.onReopen(event.id)}
        style={{ position: 'absolute', zIndex: 150, elevation: 100, left: 12, right: 12, bottom: 12, alignItems: 'center', padding: 12, borderWidth: 1, borderColor: colors.primary, borderRadius: 8, backgroundColor: colors.card }}
      >
        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11 }}>RESOLVE VEHICLE COLLISION</Text>
      </Touch>
    );
  }

  const confirm = () => {
    if (!event || !canResolve) return;
    const result: Outcome = targetIsVehicle
      ? { sourcePilotPassed: sourcePassed!, targetPilotPassed: targetPassed! }
      : {
        pedestrianDodged: blindsided ? false : pedestrianDodged!,
        pedestrianDamage: pedestrianDodged ? 0
          : props.failedDodgeDamageMode === 'crashDamage'
            ? rolledDamage ?? 0
            : Number(damageText) || 0,
        ...(brokenLimbLocation ? { pedestrianBrokenLimbLocation: brokenLimbLocation } : {}),
      };
    props.onResolve(result);
  };

  const rollRunOverDamage = () => {
    const rolls = Array.from({ length: damageDiceCount }, () => 1 + Math.floor(Math.random() * 10));
    const total = rolls.reduce((sum, roll) => sum + roll, 0);
    setRolledDamage(total);
    setPedestrianDodged(false);
  };
  const rollBrokenLimb = () => {
    const roll = rollPercentile();
    const chance = Math.max(0, Math.min(100, event.speedKph));
    setBrokenLimbRoll(roll);
    setBrokenLimbLocation(roll <= chance
      ? (['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const)[Math.floor(Math.random() * 4)]
      : null);
  };

  return (
    <View
      testID="vehicle-collision-overlay"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 150, elevation: 100, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.62)' }}
    >
      <View style={{ maxHeight: '78%', borderTopLeftRadius: 14, borderTopRightRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderColor: colors.border }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
              {targetIsVehicle ? 'VEHICLE NUDGE COLLISION' : 'RUNNING DOWN A PEDESTRIAN'}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
              {sourceVehicle?.name ?? 'Vehicle'} · {event.speedKph} KPH → {target?.name ?? 'Target'}
            </Text>
          </View>
          <Touch
            testID="close-vehicle-collision"
            accessibilityRole="button"
            accessibilityLabel="Close collision resolution"
            onPress={() => props.onDismiss(event.id)}
            style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 6 }}
          >
            <Feather name="x" size={17} color={colors.primary} />
          </Touch>
        </View>
        <ScrollView contentContainerStyle={{ padding: 12, gap: 9 }}>
          <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
            Impact at {event.impactCell.q}, {event.impactCell.r}. Speed penalties are −5% per 10 KPH.
          </Text>
          {targetIsVehicle ? (
            <>
              <CheckControls
                testID="collision-source-pilot"
                label={`${sourceDriver?.name ?? 'Unassigned pilot'} Pilot · ${event.speedKph} KPH`}
                target={sourcePilotTarget}
                value={sourcePassed}
                onChange={setSourcePassed}
                colors={colors}
              />
              <CheckControls
                testID="collision-target-pilot"
                label={`${targetDriver?.name ?? 'Unassigned pilot'} Pilot · ${event.targetSpeedKph} KPH`}
                target={targetPilotTarget}
                value={targetPassed}
                onChange={setTargetPassed}
                colors={colors}
              />
            </>
          ) : (
            <>
              {props.blindsideMode === 'gm' ? (
                <Touch
                  testID="collision-blindsided-toggle"
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: gmBlindsided }}
                  onPress={() => setGmBlindsided(value => !value)}
                  style={{ padding: 10, borderWidth: 1, borderColor: gmBlindsided ? colors.primary : colors.border, borderRadius: 7 }}
                >
                  <Text style={{ color: gmBlindsided ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                    {gmBlindsided ? 'COMPLETELY BLINDSIDED · NO AGILITY ROLL' : 'MARK TARGET COMPLETELY BLINDSIDED'}
                  </Text>
                </Touch>
              ) : null}
              {blindsided ? (
                <Text style={{ color: colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
                  Target is completely blindsided and cannot dodge.
                </Text>
              ) : (
                <CheckControls
                  testID="collision-pedestrian-agility"
                  label={`${target?.name ?? 'Pedestrian'} Agility`}
                  target={agilityTarget}
                  value={pedestrianDodged}
                  onChange={setPedestrianDodged}
                  colors={colors}
                />
              )}
              {(blindsided || pedestrianDodged === false) ? (
                <>
                {props.failedDodgeDamageMode === 'crashDamage' ? (
                  <View style={{ gap: 6, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.background }}>
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
                      RUN-OVER DAMAGE · {damageDiceCount}D10
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                      Round speed down to the nearest 10 KPH; armor DT and DR apply after the roll.
                    </Text>
                    <Touch
                      testID="collision-roll-run-over-damage"
                      accessibilityRole="button"
                      onPress={rollRunOverDamage}
                      style={{ alignSelf: 'flex-start', padding: 9, borderRadius: 6, backgroundColor: colors.primary }}
                    >
                      <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>ROLL DAMAGE</Text>
                    </Touch>
                    {rolledDamage !== null ? <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold' }}>{rolledDamage} damage</Text> : null}
                  </View>
                ) : (
                  <View style={{ gap: 6 }}>
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>GM-ADJUDICATED DAMAGE</Text>
                    <TextInput
                      testID="collision-run-over-damage"
                      value={damageText}
                      onChangeText={setDamageText}
                      keyboardType="number-pad"
                      placeholder="Enter damage"
                      placeholderTextColor={colors.mutedForeground}
                      style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.background, color: colors.foreground, padding: 9, fontSize: 12 }}
                    />
                  </View>
                )}
                <Touch
                  testID="collision-broken-limb-toggle"
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: checkBrokenLimb }}
                  onPress={() => {
                    setCheckBrokenLimb(value => !value);
                    setBrokenLimbRoll(null);
                    setBrokenLimbLocation(null);
                  }}
                  style={{ padding: 9, borderWidth: 1, borderColor: checkBrokenLimb ? colors.primary : colors.border, borderRadius: 7 }}
                >
                  <Text style={{ color: checkBrokenLimb ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                    {checkBrokenLimb ? 'OPTIONAL BROKEN-LIMB CHECK ENABLED' : 'OPTIONAL BROKEN-LIMB CHECK'}
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>Chance equals vehicle speed ({Math.min(100, event.speedKph)}%).</Text>
                </Touch>
                {checkBrokenLimb ? (
                  <View style={{ gap: 6 }}>
                    <Touch
                      testID="collision-roll-broken-limb"
                      accessibilityRole="button"
                      onPress={rollBrokenLimb}
                      style={{ alignSelf: 'flex-start', padding: 9, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}
                    >
                      <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>ROLL OPTIONAL D100 CHECK</Text>
                    </Touch>
                    {brokenLimbRoll !== null ? (
                      <Text style={{ color: brokenLimbLocation ? colors.destructive : colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                        Rolled {brokenLimbRoll} · {brokenLimbLocation ? `BROKEN ${brokenLimbLocation.toUpperCase()}` : 'NO BROKEN LIMB'}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                </>
              ) : null}
              {props.blindsideMode === 'facing' && automaticallyBlindsided ? (
                <Text style={{ color: colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 10 }}>Facing away from the vehicle: no Agility roll.</Text>
              ) : null}
            </>
          )}
          <Touch
            testID="confirm-vehicle-collision"
            accessibilityRole="button"
            disabled={!canResolve}
            onPress={confirm}
            style={{ alignItems: 'center', padding: 12, borderRadius: colors.radius, backgroundColor: canResolve ? colors.primary : colors.border, opacity: canResolve ? 1 : 0.55 }}
          >
            <Text style={{ color: canResolve ? colors.primaryForeground : colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
              CONFIRM COLLISION RESOLUTION
            </Text>
          </Touch>
        </ScrollView>
      </View>
    </View>
  );
}
