import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import type { Armor, Character, Injury, Weapon } from '@/context/types';
import type { VehicleCrashExitMode } from '@/data/campaignOptions';
import type { TacticalBoard } from '@/data/tacticalBoard';
import { makeBoardToken, vehicleCrashExitPlacements } from '@/data/tacticalBoard';
import { createCombatInjury } from '@/data/injuries';
import { rollVehicleCrashOccupant } from '@/data/vehicleCrashRules';
import {
  vehicleCrashDamageDice,
  type VehicleCrashLimbLocation,
  type VehicleCrashOccupantRoll,
  type VehicleTreadCrashEvent,
  type VehicleTreadCrashResolution,
} from '@/data/vehicles';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type SinkingGearCandidate = {
  key: string;
  characterId: string;
  itemId: string;
  kind: 'firearm' | 'supply' | 'armor';
  label: string;
  defaultSinks: boolean;
};

type Props = {
  inline?: boolean;
  exitMode: VehicleCrashExitMode;
  event: VehicleTreadCrashEvent | null;
  characters: Character[];
  weapons: Weapon[];
  armor: Armor[];
  supplyNames: Record<string, string>;
  applyDamage: (characterId: string, damage: number) => void;
  updateCharacter: (character: Character) => void;
  addInjury: (characterId: string, injury: Injury) => void;
  setKnockedOut: (characterId: string, rounds: number) => void;
  updateTacticalBoard: (update: (board: TacticalBoard) => TacticalBoard) => void;
  onComplete: (eventId: string) => void;
  onDismiss: (eventId: string) => void;
  updateResolution: (eventId: string, resolution: Partial<VehicleTreadCrashResolution>) => void;
};

const LIMBS: { value: VehicleCrashLimbLocation; label: string }[] = [
  { value: 'leftArm', label: 'LEFT ARM' },
  { value: 'rightArm', label: 'RIGHT ARM' },
  { value: 'leftLeg', label: 'LEFT LEG' },
  { value: 'rightLeg', label: 'RIGHT LEG' },
];

function rollDie(sides: number) {
  return 1 + Math.floor(Math.random() * sides);
}

function generatedInjuryId() {
  return `vehicle-crash-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function VehicleCrashResolutionModal(props: Props) {
  return <VehicleCrashResolutionModalForEvent key={props.event?.id ?? 'no-event'} {...props} />;
}

function VehicleCrashResolutionModalForEvent(props: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [speedText, setSpeedText] = useState('');
  const [occupantIds, setOccupantIds] = useState<string[]>([]);
  const [restrainedIds, setRestrainedIds] = useState<string[]>([]);
  const [crashRolls, setCrashRolls] = useState<Record<string, VehicleCrashOccupantRoll> | null>(null);
  const [frameRolls, setFrameRolls] = useState<number[] | null>(null);
  const [limbLocations, setLimbLocations] = useState<Record<string, VehicleCrashLimbLocation>>({});
  const [sinkingGearIds, setSinkingGearIds] = useState<string[]>([]);
  const [promptExitChoice, setPromptExitChoice] = useState<boolean | null>(null);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);

  const event = props.event;
  const vehicleCharacter = event
    ? props.characters.find(character => character.id === event.vehicleCharacterId)
    : undefined;
  const crewedElsewhere = new Set(props.characters.flatMap(character =>
    character.vehicle && character.id !== event?.vehicleCharacterId
      ? [
        character.vehicleCrew?.pilotCharacterId,
        character.vehicleCrew?.gunnerCharacterId,
        ...Object.values(character.vehicleCrew?.passengerCharacterIds ?? {}),
      ].filter((id): id is string => !!id)
      : [],
  ));
  const eligibleOccupants = props.characters.filter(character =>
    !character.vehicle && !character.inStorage && !character.combatDevice && !crewedElsewhere.has(character.id));
  const assignedIds = [
    vehicleCharacter?.vehicleCrew?.pilotCharacterId,
    vehicleCharacter?.vehicleCrew?.gunnerCharacterId,
    ...Object.values(vehicleCharacter?.vehicleCrew?.passengerCharacterIds ?? {}),
  ].filter((id): id is string => !!id);
  const occupants = eligibleOccupants.filter(character => occupantIds.includes(character.id));
  const seaOccupants = eligibleOccupants.filter(character =>
    assignedIds.includes(character.id) || occupantIds.includes(character.id),
  );
  const speed = /^\d+$/.test(speedText) ? Number(speedText) : null;
  const validSpeed = speed !== null && Number.isInteger(speed) && speed <= 2000;
  const dicePerOccupant = validSpeed ? vehicleCrashDamageDice(speed) : null;
  const boat = event?.category === 'boat';

  const gearCandidates = (() => {
    const candidates = new Map<string, SinkingGearCandidate>();
    const weaponById = new Map(props.weapons.map(weapon => [weapon.id, weapon]));
    const armorById = new Map(props.armor.map(item => [item.id, item]));
    const isFirearm = (weapon: Weapon | undefined) => !!weapon
      && ['smallGuns', 'bigGuns', 'energyWeapons'].includes(weapon.category);
    const addArmor = (character: Character, itemId: string) => {
      const item = armorById.get(itemId);
      const name = item?.name ?? props.supplyNames[itemId] ?? itemId;
      const key = `${character.id}:armor:${itemId}`;
      if (!candidates.has(key)) candidates.set(key, {
        key, characterId: character.id, itemId, kind: 'armor',
        label: `${character.name} · ${name}`,
        defaultSinks: /(metal|power|heavy)/i.test(name),
      });
    };
    for (const character of seaOccupants) {
      const carriedWeapons = new Set([
        ...(character.inventoryWeaponIds ?? []),
        character.equippedWeaponId,
        character.leftHandWeaponId,
        character.rightHandWeaponId,
      ].filter((id): id is string => !!id));
      for (const weaponId of carriedWeapons) {
        const weapon = weaponById.get(weaponId);
        if (!isFirearm(weapon)) continue;
        const key = `${character.id}:firearm:${weaponId}`;
        candidates.set(key, {
          key, characterId: character.id, itemId: weaponId, kind: 'firearm',
          label: `${character.name} · ${weapon?.name ?? weaponId}`,
          defaultSinks: true,
        });
      }
      for (const item of character.inventoryItems ?? []) {
        if (item.category === 'armor') {
          addArmor(character, item.itemId);
        } else {
          const key = `${character.id}:supply:${item.itemId}`;
          candidates.set(key, {
            key, characterId: character.id, itemId: item.itemId, kind: 'supply',
            label: `${character.name} · ${props.supplyNames[item.itemId] ?? item.itemId} ×${item.quantity}`,
            defaultSinks: true,
          });
        }
      }
      if (character.equippedBodyArmorId) addArmor(character, character.equippedBodyArmorId);
      if (character.equippedHelmetId) addArmor(character, character.equippedHelmetId);
    }
    return [...candidates.values()];
  })();
  useEffect(() => {
    if (!event) return;
    const eligibleIds = new Set(eligibleOccupants.map(character => character.id));
    const savedResolution = event.resolution;
    const preselected = savedResolution
      ? savedResolution.occupantIds.filter(id => eligibleIds.has(id))
      : [...new Set(assignedIds.filter(id => eligibleIds.has(id)))];
    const selected = new Set(preselected);
    const availableGearIds = new Set(gearCandidates.map(item => item.key));
    const defaultSinkingGear = gearCandidates.filter(item => item.defaultSinks).map(item => item.key);
    const initialSpeedText = savedResolution?.speedText ?? (event.speedKph === null ? '' : String(event.speedKph));
    const initialRestrainedIds = savedResolution
      ? savedResolution.restrainedIds.filter(id => selected.has(id))
      : (vehicleCharacter?.vehicleCrew?.restrainedCharacterIds ?? []).filter(id => selected.has(id));
    const initialSinkingGearIds = savedResolution
      ? savedResolution.sinkingGearIds.filter(id => availableGearIds.has(id))
      : defaultSinkingGear;
    setSpeedText(initialSpeedText);
    setOccupantIds(preselected);
    setRestrainedIds(initialRestrainedIds);
    setCrashRolls(savedResolution?.crashRolls ?? null);
    setFrameRolls(savedResolution?.frameRolls ?? null);
    setLimbLocations(savedResolution?.limbLocations ?? {});
    setSinkingGearIds(initialSinkingGearIds);
    setPromptExitChoice(props.exitMode === 'prompt' ? null : props.exitMode === 'automatic');
    applyingRef.current = false;
    setApplying(false);
    if (!savedResolution) {
      props.updateResolution(event.id, {
        speedText: initialSpeedText,
        occupantIds: preselected,
        restrainedIds: initialRestrainedIds,
        crashRolls: null,
        frameRolls: null,
        limbLocations: {},
        sinkingGearIds: initialSinkingGearIds,
      });
    }
  }, [event?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateResolution = (changes: Partial<VehicleTreadCrashResolution>) => {
    if (event) props.updateResolution(event.id, changes);
  };

  const updateSelection = (
    values: string[],
    id: string,
    update: (next: string[]) => void,
    field: 'occupantIds' | 'restrainedIds',
  ) => {
    const next = values.includes(id) ? values.filter(value => value !== id) : [...values, id];
    update(next);
    const nextRestrainedIds = field === 'occupantIds'
      ? restrainedIds.filter(value => next.includes(value))
      : next;
    if (field === 'occupantIds') setRestrainedIds(nextRestrainedIds);
    setCrashRolls(null);
    setFrameRolls(null);
    setLimbLocations({});
    updateResolution({
      [field]: next,
      ...(field === 'occupantIds' ? { restrainedIds: nextRestrainedIds } : {}),
      crashRolls: null,
      frameRolls: null,
      limbLocations: {},
    });
  };

  const rollCrashResults = () => {
    if (!validSpeed || dicePerOccupant === null) return;
    const results: Record<string, VehicleCrashOccupantRoll> = {};
    for (const occupant of occupants) {
      results[occupant.id] = rollVehicleCrashOccupant(
        speed!,
        restrainedIds.includes(occupant.id),
        rollDie,
      );
    }
    setCrashRolls(results);
    const nextFrameRolls = Array.from({ length: dicePerOccupant }, () => rollDie(10));
    setFrameRolls(nextFrameRolls);
    setLimbLocations({});
    updateResolution({ crashRolls: results, frameRolls: nextFrameRolls, limbLocations: {} });
  };

  const applyGroundCrash = () => {
    if (!event || !vehicleCharacter || !crashRolls || !frameRolls || applyingRef.current) return;
    const forceExit = props.exitMode === 'automatic'
      || (props.exitMode === 'prompt' && promptExitChoice === true);
    if (props.exitMode === 'prompt' && promptExitChoice === null) return;
    applyingRef.current = true;
    setApplying(true);
    const frameDamage = frameRolls.reduce((sum, roll) => sum + roll, 0);
    for (const occupant of occupants) {
      const result = crashRolls[occupant.id];
      if (!result) continue;
      const damage = result.damageDice.reduce((sum, roll) => sum + roll, 0);
      const hpAfterDamage = Math.max(0, occupant.currentHp - damage);
      const headWoundHp = result.headWound ? Math.min(10, hpAfterDamage) : hpAfterDamage;
      const escapeRounds = result.brokenLimb ? 3 : 1;
      const knockoutRounds = Math.max(0, 15 - occupant.special.endurance);
      props.updateCharacter({
        ...occupant,
        currentHp: headWoundHp,
        wreckageEscape: forceExit ? {
          vehicleCharacterId: event.vehicleCharacterId,
          roundsRemaining: escapeRounds,
          brokenLimb: result.brokenLimb,
        } : undefined,
        ...(result.headWound ? {
          isKnockedOut: true,
          knockOutRoundsLeft: knockoutRounds,
          currentAP: 0,
          position: 'prone',
        } : {}),
      });
      if (result.headWound) props.setKnockedOut(occupant.id, knockoutRounds);
      if (result.brokenLimb) {
        const location = limbLocations[occupant.id];
        if (location) {
          props.addInjury(occupant.id, createCombatInjury(
            generatedInjuryId(),
            { location, description: 'Broken limb from vehicle crash' },
            event.vehicleName,
            'Vehicle crash',
          ));
        }
      }
    }
    props.updateCharacter({
      ...vehicleCharacter,
      vehicle: { ...vehicleCharacter.vehicle!, inMotion: false },
      vehicleCrew: {
        ...vehicleCharacter.vehicleCrew,
        restrainedCharacterIds: restrainedIds,
      },
    });
    if (frameDamage > 0) props.applyDamage(event.vehicleCharacterId, frameDamage);
    props.updateTacticalBoard(board => {
      const occupantIds = occupants.map(occupant => occupant.id);
      const placements = forceExit
        ? vehicleCrashExitPlacements(
          board,
          event.vehicleCharacterId,
          occupantIds,
          vehicleCharacter.vehicleCrew?.pilotCharacterId,
        )
        : {};
      const occupantIdSet = new Set(occupantIds);
      const tokens = board.tokens
        .filter(token => !forceExit || !occupantIdSet.has(token.characterId))
        .map(token => token.characterId === event.vehicleCharacterId ? { ...token, speedKph: 0 } : token);
      if (forceExit) {
        for (const occupantId of occupantIds) {
          const cell = placements[occupantId];
          if (cell) tokens.push(makeBoardToken(occupantId, cell));
        }
      }
      return { ...board, tokens };
    });
    props.onComplete(event.id);
  };

  const applyCapsize = () => {
    if (!event || !vehicleCharacter?.vehicle || applyingRef.current) return;
    const capsizeSummary = event.resolution?.capsizeSummary ?? {
      crewNames: seaOccupants.map(character => character.name),
      sunkGearLabels: gearCandidates
        .filter(item => sinkingGearIds.includes(item.key))
        .map(item => item.label),
    };
    updateResolution({ capsizeSummary });
    if (vehicleCharacter.vehicle.capsized) {
      props.onComplete(event.id);
      return;
    }
    applyingRef.current = true;
    setApplying(true);
    const peopleOverboard = seaOccupants;
    const sunkByOwner = new Map<string, SinkingGearCandidate[]>();
    for (const item of gearCandidates) {
      if (!sinkingGearIds.includes(item.key)) continue;
      sunkByOwner.set(item.characterId, [...(sunkByOwner.get(item.characterId) ?? []), item]);
    }
    for (const occupant of peopleOverboard) {
      const sunk = sunkByOwner.get(occupant.id) ?? [];
      const sunkWeapons = new Set(sunk.filter(item => item.kind === 'firearm').map(item => item.itemId));
      const sunkSupplies = new Set(sunk.filter(item => item.kind === 'supply' || item.kind === 'armor').map(item => item.itemId));
      const sunkArmor = new Set(sunk.filter(item => item.kind === 'armor').map(item => item.itemId));
      const nextCounts = { ...(occupant.inventoryWeaponCounts ?? {}) };
      sunkWeapons.forEach(id => { delete nextCounts[id]; });
      props.updateCharacter({
        ...occupant,
        isSwimming: true,
        wreckageEscape: undefined,
        inventoryWeaponIds: occupant.inventoryWeaponIds?.filter(id => !sunkWeapons.has(id)),
        inventoryWeaponCounts: Object.keys(nextCounts).length ? nextCounts : undefined,
        equippedWeaponId: occupant.equippedWeaponId && sunkWeapons.has(occupant.equippedWeaponId) ? undefined : occupant.equippedWeaponId,
        leftHandWeaponId: occupant.leftHandWeaponId && sunkWeapons.has(occupant.leftHandWeaponId) ? undefined : occupant.leftHandWeaponId,
        rightHandWeaponId: occupant.rightHandWeaponId && sunkWeapons.has(occupant.rightHandWeaponId) ? undefined : occupant.rightHandWeaponId,
        equippedBodyArmorId: occupant.equippedBodyArmorId && sunkArmor.has(occupant.equippedBodyArmorId) ? undefined : occupant.equippedBodyArmorId,
        equippedHelmetId: occupant.equippedHelmetId && sunkArmor.has(occupant.equippedHelmetId) ? undefined : occupant.equippedHelmetId,
        inventoryItems: occupant.inventoryItems?.filter(item => !sunkSupplies.has(item.itemId)),
        weaponAmmoStates: occupant.weaponAmmoStates.filter(state => !sunkWeapons.has(state.weaponId)),
        npcAmmoProvisionedWeaponIds: occupant.npcAmmoProvisionedWeaponIds?.filter(id => !sunkWeapons.has(id)),
        armorConditionStates: occupant.armorConditionStates?.filter(state => !sunkArmor.has(state.armorId)),
      });
    }
    props.updateCharacter({
      ...vehicleCharacter,
      vehicle: { ...vehicleCharacter.vehicle, capsized: true, inMotion: false },
      vehicleCrew: {
        ...vehicleCharacter.vehicleCrew,
        pilotCharacterId: undefined,
        gunnerCharacterId: undefined,
        passengerCharacterIds: undefined,
        restrainedCharacterIds: undefined,
      },
    });
    props.updateTacticalBoard(board => {
      const vehicleToken = board.tokens.find(token => token.characterId === event.vehicleCharacterId);
      const passengerIds = new Set(peopleOverboard.map(character => character.id));
      let tokens = board.tokens.filter(token => !passengerIds.has(token.characterId));
      if (vehicleToken) {
        tokens = [
          ...tokens,
          ...peopleOverboard.map(character => makeBoardToken(character.id, { q: vehicleToken.q, r: vehicleToken.r })),
        ];
      }
      return {
        ...board,
        tokens: tokens.map(token => token.characterId === event.vehicleCharacterId
          ? { ...token, speedKph: 0 }
          : token),
      };
    });
    props.onComplete(event.id);
  };

  const dismiss = () => {
    if (event && !applying) props.onDismiss(event.id);
  };
  const canApplyGround = !!crashRolls && !!frameRolls
    && (props.exitMode !== 'prompt' || promptExitChoice !== null)
    && occupants.every(occupant => !crashRolls[occupant.id]?.brokenLimb || !!limbLocations[occupant.id]);
  const headWoundRounds = (occupant: Character) => Math.max(0, 15 - occupant.special.endurance);

  const crashContent = (
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.78)' }}>
        <View style={{
          maxHeight: '92%',
          backgroundColor: colors.card,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          borderWidth: 1,
          borderColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 12),
        }}>
          <View style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: 15,
            borderBottomWidth: 1,
            borderColor: colors.border,
          }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.1 }}>
                {boat ? 'SEA VEHICLE CAPSIZE' : event?.cause === 'pilot-failure'
                  ? 'FAILED PILOT CHECK · CRASH'
                  : event?.cause === 'nudge' ? 'NUDGE COLLISION · CRASH' : 'TREAD FAILURE · CRASH'}
              </Text>
              {event ? <Text testID="tread-crash-vehicle-name" style={{ color: colors.mutedForeground, fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 3 }}>
                {event.vehicleName} · {event.wasMoving ? 'Moving before failure' : 'Stopped before failure'}
              </Text> : null}
            </View>
            <Touch
              testID="tread-crash-close"
              accessibilityRole="button"
              accessibilityLabel="Close crash resolution"
              onPress={dismiss}
              style={{ padding: 6 }}
            >
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </Touch>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 18 }}>
            {boat ? (
              <>
                <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_500Medium' }}>
                  A failed Pilot check capsizes the vessel immediately. Occupants are thrown into the water; ordinary impact damage and broken-limb rolls do not apply. Swimming movement costs 3× normal AP.
                </Text>
                <View style={{ gap: 6 }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CREW THROWN OVERBOARD</Text>
                  {seaOccupants.map(character => (
                    <Text key={character.id} style={{ color: colors.foreground, fontSize: 12 }}>{character.name}</Text>
                  ))}
                </View>
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                  Loose firearms, ammunition, tools, consumables, and heavy metallic armor sink. Unchecked gear below is treated as unsecured; toggle gear that was strapped down. For custom armor, mark only the heavy metallic pieces.
                </Text>
                <View style={{ gap: 5 }}>
                  {gearCandidates.map(item => {
                    const sinks = sinkingGearIds.includes(item.key);
                    return (
                      <Touch
                        key={item.key}
                        testID={`capsize-gear-${item.key}`}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: sinks }}
                        onPress={() => {
                          const next = sinkingGearIds.includes(item.key)
                            ? sinkingGearIds.filter(id => id !== item.key)
                            : [...sinkingGearIds, item.key];
                          setSinkingGearIds(next);
                          updateResolution({ sinkingGearIds: next });
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          padding: 9,
                          borderRadius: colors.radius,
                          borderWidth: 1,
                          borderColor: sinks ? colors.destructive : colors.border,
                          backgroundColor: colors.background,
                        }}
                      >
                        <Feather name={sinks ? 'check-square' : 'square'} size={15} color={sinks ? colors.destructive : colors.mutedForeground} />
                        <Text style={{ color: colors.foreground, flex: 1, fontSize: 11 }}>{item.label}</Text>
                        <Text style={{ color: sinks ? colors.destructive : colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>{sinks ? 'SINKS' : 'SAVED'}</Text>
                      </Touch>
                    );
                  })}
                  {!gearCandidates.length ? <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>No listed carried gear can sink.</Text> : null}
                </View>
                <Touch
                  testID="tread-crash-capsize"
                  accessibilityRole="button"
                  disabled={applying}
                  onPress={applyCapsize}
                  style={{ alignItems: 'center', padding: 12, borderRadius: colors.radius, backgroundColor: colors.primary }}
                >
                  <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
                    {vehicleCharacter?.vehicle?.capsized
                      ? 'COMPLETE CAPSIZE RESOLUTION'
                      : 'CAPSIZE · THROW CREW OVERBOARD'}
                  </Text>
                </Touch>
              </>
            ) : (
              <>
                <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_500Medium' }}>
                  Apply the crash from the vehicle’s actual speed. Each occupant and the vehicle frame take one d10 per full 10 KPH. The head-wound and broken-limb rolls are automatic; select a limb only when a break is rolled.
                </Text>
                <View style={{ gap: 5 }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>SPEED BEFORE CRASH (KPH)</Text>
                  {event?.speedKph === null ? (
                    <TextInput
                      testID="tread-crash-speed"
                      value={speedText}
                      onChangeText={value => {
                        setSpeedText(value);
                        setCrashRolls(null);
                        setFrameRolls(null);
                        setLimbLocations({});
                        updateResolution({ speedText: value, crashRolls: null, frameRolls: null, limbLocations: {} });
                      }}
                      keyboardType="number-pad"
                      placeholder="Enter current speed"
                      placeholderTextColor={colors.mutedForeground}
                      style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.foreground, borderRadius: colors.radius, padding: 10, fontFamily: 'Inter_500Medium', fontSize: 14 }}
                    />
                  ) : (
                    <Text testID="tread-crash-speed" style={{ color: colors.foreground, fontSize: 14, fontFamily: 'Inter_700Bold' }}>{speed} KPH</Text>
                  )}
                  {!validSpeed ? <Text style={{ color: colors.destructive, fontSize: 10 }}>Enter the known speed at the moment of failure; do not substitute top speed.</Text> : (
                    <Text testID="tread-crash-dice-count" style={{ color: colors.mutedForeground, fontSize: 10 }}>{dicePerOccupant}d10 to each occupant and the vehicle frame.</Text>
                  )}
                </View>
                <View style={{ gap: 6 }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>OCCUPANTS</Text>
                  {eligibleOccupants.map(character => {
                    const selected = occupantIds.includes(character.id);
                    const restrained = restrainedIds.includes(character.id);
                    return (
                      <View key={character.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Touch
                          testID={`tread-crash-occupant-${character.id}`}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          onPress={() => updateSelection(occupantIds, character.id, setOccupantIds, 'occupantIds')}
                          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: colors.radius, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '18' : colors.background }}
                        >
                          <Feather name={selected ? 'check-square' : 'square'} size={16} color={selected ? colors.primary : colors.mutedForeground} />
                          <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{character.name}</Text>
                        </Touch>
                        {selected ? (
                          <Touch
                            testID={`tread-crash-restraint-${character.id}`}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: restrained }}
                            accessibilityLabel={`${character.name} restraint`}
                            onPress={() => updateSelection(restrainedIds, character.id, setRestrainedIds, 'restrainedIds')}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 8, borderRadius: colors.radius, borderWidth: 1, borderColor: restrained ? colors.primary : colors.border, backgroundColor: colors.background }}
                          >
                            <Feather name={restrained ? 'check-square' : 'square'} size={14} color={restrained ? colors.primary : colors.mutedForeground} />
                            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>RESTRAINED</Text>
                          </Touch>
                        ) : null}
                      </View>
                    );
                  })}
                  {!eligibleOccupants.length ? <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>No eligible characters are available to select.</Text> : null}
                </View>
                {crashRolls ? occupants.map(occupant => {
                  const result = crashRolls[occupant.id];
                  const damage = result.damageDice.reduce((sum, roll) => sum + roll, 0);
                  const chance = result.brokenLimbChance;
                  return (
                    <View key={`crash-result-${occupant.id}`} testID={`tread-crash-result-${occupant.id}`} style={{ padding: 10, gap: 5, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                      <Text testID={`tread-crash-result-name-${occupant.id}`} style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
                        {occupant.name} · {result.damageDice.join(' + ') || '0'} = {damage} damage
                      </Text>
                      <Text testID={`tread-crash-result-details-${occupant.id}`} style={{ color: colors.mutedForeground, fontSize: 10 }}>
                        Head-wound roll {result.limbCheck}: {result.headWound ? `head wound · HP to 10 · unconscious for ${headWoundRounds(occupant)} rounds` : 'no head wound'}.
                        {' '}Broken-limb roll {result.brokenLimbRoll}: {result.brokenLimb ? 'broken limb' : 'no break'} · chance {chance}%{restrainedIds.includes(occupant.id) && !result.headWound ? ' restrained' : ''}.
                      </Text>
                      {result.brokenLimb ? (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                          {LIMBS.map(limb => (
                            <Touch
                              key={limb.value}
                              testID={`crash-limb-${occupant.id}-${limb.value}`}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: limbLocations[occupant.id] === limb.value }}
                              onPress={() => {
                                const next = { ...limbLocations, [occupant.id]: limb.value };
                                setLimbLocations(next);
                                updateResolution({ limbLocations: next });
                              }}
                              style={{ padding: 7, borderWidth: 1, borderRadius: colors.radius, borderColor: limbLocations[occupant.id] === limb.value ? colors.primary : colors.border }}
                            >
                              <Text style={{ color: colors.foreground, fontSize: 9 }}>{limb.label}</Text>
                            </Touch>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  );
                }) : null}
                {frameRolls ? (
                  <Text testID="tread-crash-frame-rolls" style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold' }}>
                    Vehicle frame: {frameRolls.join(' + ') || '0'} = {frameRolls.reduce((sum, roll) => sum + roll, 0)} structure damage
                  </Text>
                ) : null}
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                  Head wound: HP is reduced to 10 and the character is unconscious for 15 − Endurance rounds. If a limb breaks, select its location. Uninjured occupants spend 1 full round getting out; those with a broken limb spend 3, unless an uninjured ally helps.
                </Text>
                <Touch
                  testID="tread-crash-roll-damage"
                  accessibilityRole="button"
                  disabled={!validSpeed}
                  onPress={rollCrashResults}
                  style={{ alignItems: 'center', padding: 12, borderRadius: colors.radius, backgroundColor: validSpeed ? colors.primary : colors.border, opacity: validSpeed ? 1 : 0.55 }}
                >
                  <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>ROLL CRASH RESULTS</Text>
                </Touch>
                {props.exitMode === 'prompt' ? (
                  <View
                    testID="vehicle-crash-exit-prompt"
                    style={{ gap: 7, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}
                  >
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
                      FORCE VEHICLE EXIT?
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                      Choose whether occupants must escape this wreck after crash damage is applied.
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 7 }}>
                      {([
                        { value: true, label: 'FORCE EXIT' },
                        { value: false, label: 'KEEP INSIDE' },
                      ] as const).map(option => {
                        const selected = promptExitChoice === option.value;
                        return (
                          <Touch
                            key={option.label}
                            testID={`vehicle-crash-exit-choice-${option.value ? 'exit' : 'inside'}`}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: selected }}
                            onPress={() => setPromptExitChoice(option.value)}
                            style={{
                              flex: 1,
                              alignItems: 'center',
                              padding: 9,
                              borderWidth: 1,
                              borderColor: selected ? colors.primary : colors.border,
                              borderRadius: colors.radius,
                              backgroundColor: selected ? colors.primary : colors.card,
                            }}
                          >
                            <Text style={{ color: selected ? colors.primaryForeground : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                              {option.label}
                            </Text>
                          </Touch>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
                <Touch
                  testID="tread-crash-apply-results"
                  accessibilityRole="button"
                  disabled={!canApplyGround || applying}
                  onPress={applyGroundCrash}
                  style={{ alignItems: 'center', padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: canApplyGround ? colors.primary : colors.background, opacity: canApplyGround ? 1 : 0.5 }}
                >
                  <Text style={{ color: canApplyGround ? colors.primaryForeground : colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>APPLY DAMAGE AND INJURIES</Text>
                </Touch>
              </>
            )}
            <Touch
              testID="tread-crash-dismiss"
              accessibilityRole="button"
              onPress={dismiss}
              style={{ alignItems: 'center', padding: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
            >
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>CLOSE WITHOUT APPLYING</Text>
            </Touch>
          </ScrollView>
        </View>
      </View>
  );
  if (props.inline) {
    if (!event) return null;
    return (
      <View
        testID="combat-visualizer-vehicle-crash-overlay"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 120, elevation: 80 }}
      >
        {crashContent}
      </View>
    );
  }
  return (
    <Modal visible={!!event} transparent animationType="slide" onRequestClose={dismiss}>
      {crashContent}
    </Modal>
  );
}
