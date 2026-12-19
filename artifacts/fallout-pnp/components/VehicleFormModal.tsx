import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, Platform, ScrollView, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useAudioPlayer } from 'expo-audio';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedAlert as Alert,
  localizedConfirm,
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { Character, VehicleCategory, VehicleProfile, VehicleSystem, VehicleSystemKind, Weapon } from '@/context/types';
import { DEFAULT_VEHICLE_BOARD_FOOTPRINTS, createUniqueVehicleWeaponSlotId, ensureUniqueVehicleWeaponSlotIds, getUnavailableVehicleWeaponSlots, mountedVehicleWeaponNames, vehicleBoardFootprint, vehicleWeaponSlotsFromNames, VEHICLE_CATEGORIES, VEHICLE_ENHANCEMENTS } from '@/data/vehicles';
import { BUILT_IN_VEHICLE_WEAPONS } from '@/data/vehicleWeapons';
import { vehicleAvailablePassengerSeatCount, vehicleMountedWeaponSeatCount } from '@/data/vehicleSeats';
import { VEHICLE_COMBAT_SOUND_PROFILES, getVehicleCombatSoundProfileId } from '@/data/vehicleCombatSoundProfiles';
import { getVehicleCombatSoundAssets } from '@/data/vehicleCombatSoundAssets';
import { requestVehicleWeaponSlotRemovalConfirmation } from '@/data/vehicleMountRemovalConfirmation';

const DAMAGE_TYPES = [
  { id: 'normal', label: 'Normal' },
  { id: 'laser', label: 'Laser' },
  { id: 'fire', label: 'Fire' },
  { id: 'plasma', label: 'Plasma' },
  { id: 'explosion', label: 'Explosion' },
] as const;

const SYSTEM_KINDS: VehicleSystemKind[] = ['structure', 'engine', 'controls', 'drive', 'tire', 'tread', 'weapon', 'other'];

const textInputStyle = (colors: ReturnType<typeof useColors>) => ({
  color: colors.foreground,
  backgroundColor: colors.secondary,
  borderColor: colors.border,
  borderWidth: 1,
  borderRadius: 7,
  paddingHorizontal: 10,
  paddingVertical: 9,
  fontSize: 13,
  fontFamily: 'Inter_400Regular' as const,
});

function numberText(value: number | null): string {
  return value === null ? '' : String(value);
}

export function VehicleFormModal({ visible, initial, onClose, onSave, title = 'VEHICLE DETAILS', weaponOptions, crewCandidates, initialCrew }: {
  visible: boolean;
  initial: VehicleProfile | null;
  onClose: () => void;
  onSave: (vehicle: VehicleProfile, crew?: Character['vehicleCrew']) => void;
  title?: string;
  weaponOptions?: Weapon[];
  crewCandidates?: Character[];
  initialCrew?: Character['vehicleCrew'];
}) {
  const colors = useColors();
  const allVehicleWeapons = useMemo(() => Array.from(new Map(
    [...(weaponOptions ?? []), ...BUILT_IN_VEHICLE_WEAPONS].map(weapon => [weapon.id, weapon]),
  ).values()), [weaponOptions]);
  const allVehicleWeaponsRef = useRef(allVehicleWeapons);
  allVehicleWeaponsRef.current = allVehicleWeapons;
  const [draft, setDraft] = useState<VehicleProfile | null>(null);
  const [explicitlyClearedMountIds, setExplicitlyClearedMountIds] = useState<Set<string>>(() => new Set());
  const unavailableWeaponSlotIds = useMemo(() => new Set(
    draft ? getUnavailableVehicleWeaponSlots(draft, allVehicleWeapons).map(slot => slot.id) : [],
  ), [draft, allVehicleWeapons]);
  const [numeric, setNumeric] = useState<Record<string, string>>({});
  const [passengers, setPassengers] = useState('');
  const [cargo, setCargo] = useState('');
  const mountedWeaponSeatCount = vehicleMountedWeaponSeatCount(draft?.weaponSlots);
  const availablePassengerSeatCount = vehicleAvailablePassengerSeatCount(passengers, mountedWeaponSeatCount);
  const [pilotCharacterId, setPilotCharacterId] = useState('');
  const [gunnerCharacterId, setGunnerCharacterId] = useState('');
  const [weaponPickerSlotId, setWeaponPickerSlotId] = useState<string | null>(null);
  const [weaponPickerSearch, setWeaponPickerSearch] = useState('');
  const [enhancementsText, setEnhancementsText] = useState('');
  const [notesText, setNotesText] = useState('');
  const [showVehicleSoundProfiles, setShowVehicleSoundProfiles] = useState(false);
  const [idlePreviewPlaying, setIdlePreviewPlaying] = useState(false);
  const soundPreviewIdlePlayer = useAudioPlayer(null);
  const soundPreviewRevPlayer = useAudioPlayer(null);

  useEffect(() => {
    if (visible) return;
    soundPreviewIdlePlayer.pause();
    soundPreviewRevPlayer.pause();
    setIdlePreviewPlaying(false);
    setShowVehicleSoundProfiles(false);
  }, [visible, soundPreviewIdlePlayer, soundPreviewRevPlayer]);

  useEffect(() => {
    if (!visible || !initial) {
      setDraft(null);
      setExplicitlyClearedMountIds(new Set());
      return;
    }
    const copy: VehicleProfile = {
      ...initial,
      ...vehicleBoardFootprint(initial),
      damageResistance: { ...initial.damageResistance },
      systems: initial.systems.map(system => ({ ...system })),
      mountedWeapons: [...initial.mountedWeapons],
      weaponSlots: ensureUniqueVehicleWeaponSlotIds(initial.weaponSlots ?? vehicleWeaponSlotsFromNames(initial.mountedWeapons)).map(slot => {
        if (slot.weaponId) return { ...slot };
        const matched = allVehicleWeaponsRef.current.find(weapon => weapon.name.toLowerCase() === slot.name.toLowerCase());
        return { ...slot, ...(matched ? { weaponId: matched.id } : {}) };
      }),
      enhancements: [...initial.enhancements],
      notes: [...initial.notes],
    };
    setDraft(copy);
    setNumeric({
      topSpeedKph: numberText(copy.topSpeedKph),
      accelerationKphPerRound: numberText(copy.accelerationKphPerRound),
      brakingKphPerRound: numberText(copy.brakingKphPerRound),
      turningRadiusMeters: numberText(copy.turningRadiusMeters),
      rangeKm: numberText(copy.rangeKm),
      fuelCharges: numberText(copy.fuelCharges),
      armorClass: String(copy.armorClass),
      terrainPilotModifier: String(copy.terrainPilotModifier),
      boardHexWidth: String(copy.boardHexWidth),
      boardHexLength: String(copy.boardHexLength),
      ...Object.fromEntries(DAMAGE_TYPES.map(type => [`dr_${type.id}`, String(copy.damageResistance[type.id])])),
    });
    setPassengers(copy.passengers);
    setCargo(copy.carryingWeightLb);
    setPilotCharacterId(initialCrew?.pilotCharacterId ?? '');
    setGunnerCharacterId(initialCrew?.gunnerCharacterId ?? '');
    setEnhancementsText(copy.enhancements.join('\n'));
    setNotesText(copy.notes.join('\n'));
    setWeaponPickerSlotId(null);
    setWeaponPickerSearch('');
    setExplicitlyClearedMountIds(new Set());
  }, [visible, initial, initialCrew]);

  const updateNumber = (key: string, value: string) => setNumeric(current => ({ ...current, [key]: value }));
  const numericValue = (key: string, nullable = false): number | null => {
    const raw = numeric[key]?.trim() ?? '';
    if (nullable && raw.length === 0) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const choosePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== 'granted') return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setDraft(current => current ? { ...current, portrait: result.assets[0].uri } : current);
    }
  };
  const patchSystem = (id: string, patch: Partial<VehicleSystem>) => setDraft(current => current ? ({
    ...current,
    systems: current.systems.map(system => system.id === id ? {
      ...system,
      ...patch,
      ...(patch.maxHp !== undefined ? {
        maxHp: Math.max(1, Math.floor(patch.maxHp)),
        currentHp: Math.min(system.currentHp, Math.max(1, Math.floor(patch.maxHp))),
      } : {}),
      ...(patch.currentHp !== undefined ? {
        currentHp: Math.max(0, Math.min(system.maxHp, Math.floor(patch.currentHp))),
      } : {}),
    } : system),
  }) : current);
  const addSystem = () => setDraft(current => current ? {
    ...current,
    systems: [...current.systems, {
      id: `system-${Date.now()}`,
      name: 'New system',
      kind: 'other',
      currentHp: 10,
      maxHp: 10,
    }],
  } : current);
  const removeSystem = (id: string) => setDraft(current => current
    ? { ...current, systems: current.systems.length > 1 ? current.systems.filter(system => system.id !== id) : current.systems }
    : current);
  const patchWeaponSlot = (id: string, patch: Partial<NonNullable<VehicleProfile['weaponSlots']>[number]>) =>
    setDraft(current => current ? {
      ...current,
      weaponSlots: (current.weaponSlots ?? []).map(slot => slot.id === id ? { ...slot, ...patch } : slot),
    } : current);
  const clearWeaponAssignment = (id: string) => {
    patchWeaponSlot(id, { weaponId: undefined });
    setExplicitlyClearedMountIds(current => new Set(current).add(id));
  };
  const addWeaponSlot = () => setDraft(current => current ? {
    ...current,
    weaponSlots: [...(current.weaponSlots ?? []), {
      id: createUniqueVehicleWeaponSlotId((current.weaponSlots ?? []).map(slot => slot.id)),
      name: 'New mount',
      quantity: 1,
    }],
  } : current);
  const removeWeaponSlot = (id: string) => setDraft(current => current ? {
    ...current,
    weaponSlots: (current.weaponSlots ?? []).filter(slot => slot.id !== id),
  } : current);
  const confirmRemoveWeaponSlot = (slot: NonNullable<VehicleProfile['weaponSlots']>[number]) => {
    const assignedWeapon = allVehicleWeapons.find(weapon => weapon.id === slot.weaponId);
    requestVehicleWeaponSlotRemovalConfirmation({
      platform: Platform.OS === 'web' ? 'web' : 'native',
      slot,
      weaponName: assignedWeapon?.name,
      confirmWeb: localizedConfirm,
      showNativeAlert: (alertTitle, message, buttons) => Alert.alert(alertTitle, message, buttons),
      onConfirm: () => removeWeaponSlot(slot.id),
    });
  };

  const previewVehicleIdle = () => {
    if (idlePreviewPlaying) {
      soundPreviewIdlePlayer.pause();
      setIdlePreviewPlaying(false);
      return;
    }
    if (!draft) return;
    soundPreviewIdlePlayer.loop = true;
    soundPreviewIdlePlayer.volume = 0.45;
    soundPreviewIdlePlayer.replace(getVehicleCombatSoundAssets(getVehicleCombatSoundProfileId(draft)).idle);
    soundPreviewIdlePlayer.play();
    setIdlePreviewPlaying(true);
  };
  const previewVehicleRev = () => {
    if (!draft) return;
    soundPreviewRevPlayer.loop = false;
    soundPreviewRevPlayer.volume = 0.55;
    soundPreviewRevPlayer.replace(getVehicleCombatSoundAssets(getVehicleCombatSoundProfileId(draft)).rev);
    soundPreviewRevPlayer.play();
  };

  const save = () => {
    if (!draft || !draft.name.trim() || draft.systems.length === 0) return;
    const weaponSlots = ensureUniqueVehicleWeaponSlotIds(draft.weaponSlots ?? []);
    const dr = Object.fromEntries(DAMAGE_TYPES.map(type => [
      type.id,
      Math.max(0, Math.min(100, numericValue(`dr_${type.id}`) ?? 0)),
    ])) as VehicleProfile['damageResistance'];
    const optionalNumber = (key: string) => numericValue(key, true);
    const output: VehicleProfile = {
      ...draft,
      repairHistory: (initial?.repairHistory ?? draft.repairHistory ?? []).map(record => ({
        ...record,
        repairDice: [...record.repairDice],
      })),
      name: draft.name.trim(),
      topSpeedKph: optionalNumber('topSpeedKph'),
      accelerationKphPerRound: optionalNumber('accelerationKphPerRound'),
      brakingKphPerRound: optionalNumber('brakingKphPerRound'),
      turningRadiusMeters: optionalNumber('turningRadiusMeters'),
      rangeKm: optionalNumber('rangeKm'),
      fuelCharges: optionalNumber('fuelCharges'),
      armorClass: Math.max(0, numericValue('armorClass') ?? 0),
      terrainPilotModifier: numericValue('terrainPilotModifier') ?? 0,
      boardHexWidth: Math.max(1, Math.min(12, Math.floor(numericValue('boardHexWidth') ?? 1))),
      boardHexLength: Math.max(1, Math.min(12, Math.floor(numericValue('boardHexLength') ?? 1))),
      passengers: passengers.trim(),
      carryingWeightLb: cargo.trim(),
      damageResistance: dr,
      systems: draft.systems.map(system => ({
        ...system,
        name: system.name.trim() || 'System',
        maxHp: Math.max(1, Math.floor(system.maxHp)),
        currentHp: Math.max(0, Math.min(system.maxHp, Math.floor(system.currentHp))),
      })),
      weaponSlots: weaponSlots.map(slot => ({
        ...slot,
        name: slot.name.trim() || 'Weapon mount',
        quantity: Math.max(1, Math.min(99, Math.floor(slot.quantity) || 1)),
      })),
      mountedWeapons: mountedVehicleWeaponNames(weaponSlots, allVehicleWeapons, explicitlyClearedMountIds),
      enhancements: enhancementsText.split('\n').map(value => value.trim()).filter(Boolean),
      notes: notesText.split('\n').map(value => value.trim()).filter(Boolean),
    };
    onSave(output, crewCandidates ? {
      ...(initialCrew?.passengerCharacterIds ? { passengerCharacterIds: { ...initialCrew.passengerCharacterIds } } : {}),
      ...(pilotCharacterId ? { pilotCharacterId } : {}),
      ...(gunnerCharacterId ? { gunnerCharacterId } : {}),
    } : undefined);
  };
  const sectionTitle = (label: string) => (
    <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1.5, marginTop: 5 }}>
      {label}
    </Text>
  );
  const label = (text: string) => (
    <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{text}</Text>
  );
  const numberField = (key: string, titleText: string, nullable = false) => (
    <View key={key} style={{ flex: 1, minWidth: '28%', gap: 4 }}>
      {label(titleText)}
      <TextInput
        value={numeric[key] ?? ''}
        onChangeText={value => updateNumber(key, value.replace(/[^0-9.-]/g, ''))}
        keyboardType="numeric"
        placeholder={nullable ? 'N/A' : '0'}
        placeholderTextColor={colors.mutedForeground}
        style={textInputStyle(colors)}
      />
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.82)' }}>
        <View style={{ maxHeight: '94%', backgroundColor: colors.background, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>{title}</Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close vehicle form">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          {draft && (
            <>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 24 }}>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  {draft.portrait ? (
                    <Image source={{ uri: draft.portrait }} style={{ width: 92, height: 68, borderRadius: 8, backgroundColor: colors.secondary }} />
                  ) : (
                    <View style={{ width: 92, height: 68, borderRadius: 8, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                      <Feather name="truck" size={28} color={colors.mutedForeground} />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 7 }}>
                    <TouchableOpacity onPress={choosePhoto} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                      <Feather name="image" size={14} color={colors.primary} />
                      <Text style={{ fontSize: 11, color: colors.primary, fontFamily: 'Inter_700Bold' }}>ADD / CHANGE PICTURE</Text>
                    </TouchableOpacity>
                    {!!draft.portrait && <TouchableOpacity onPress={() => setDraft(current => current ? { ...current, portrait: undefined } : current)}><Text style={{ fontSize: 10, color: colors.destructive }}>Remove picture</Text></TouchableOpacity>}
                  </View>
                </View>

                {sectionTitle('IDENTITY')}
                <TextInput testID="vehicle-name-input" value={draft.name} onChangeText={value => setDraft(current => current ? { ...current, name: value } : current)} placeholder="Vehicle name" placeholderTextColor={colors.mutedForeground} style={textInputStyle(colors)} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(Object.keys(VEHICLE_CATEGORIES) as VehicleCategory[]).map(category => (
                    <TouchableOpacity key={category} onPress={() => {
                      const footprint = DEFAULT_VEHICLE_BOARD_FOOTPRINTS[category];
                      setDraft(current => current ? {
                        ...current,
                        category,
                        combatSoundProfileId: undefined,
                        boardHexWidth: footprint.width,
                        boardHexLength: footprint.length,
                      } : current);
                      setNumeric(current => ({ ...current, boardHexWidth: String(footprint.width), boardHexLength: String(footprint.length) }));
                    }} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, backgroundColor: draft.category === category ? colors.primary : colors.secondary, borderWidth: 1, borderColor: draft.category === category ? colors.primary : colors.border }}>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: draft.category === category ? colors.primaryForeground : colors.mutedForeground }}>{VEHICLE_CATEGORIES[category]}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {sectionTitle('COMBAT SOUND PROFILE')}
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}>
                  {`Default: ${VEHICLE_CATEGORIES[draft.category]}. Choose a different engine profile or preview its idle and rev sounds.`}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <TouchableOpacity
                    testID="vehicle-sound-preview-idle"
                    accessibilityRole="button"
                    accessibilityLabel={idlePreviewPlaying ? 'Stop vehicle idle preview' : 'Preview vehicle idle sound'}
                    onPress={previewVehicleIdle}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.secondary }}
                  >
                    <Feather name={idlePreviewPlaying ? 'square' : 'play'} size={13} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>{idlePreviewPlaying ? 'STOP IDLE' : 'PREVIEW IDLE'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="vehicle-sound-preview-rev"
                    accessibilityRole="button"
                    accessibilityLabel="Preview vehicle acceleration sound"
                    onPress={previewVehicleRev}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.secondary }}
                  >
                    <Feather name="play" size={13} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>PREVIEW REV</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="vehicle-sound-profile-toggle"
                    accessibilityRole="button"
                    accessibilityLabel="Choose vehicle sound profile"
                    accessibilityState={{ expanded: showVehicleSoundProfiles }}
                    onPress={() => setShowVehicleSoundProfiles(open => !open)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}
                  >
                    <Feather name="volume-2" size={13} color={colors.primary} />
                    <Text style={{ color: colors.foreground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>
                      {VEHICLE_COMBAT_SOUND_PROFILES.find(profile => profile.id === getVehicleCombatSoundProfileId(draft))?.label ?? 'SOUND PROFILE'}
                    </Text>
                    <Feather name={showVehicleSoundProfiles ? 'chevron-up' : 'chevron-down'} size={13} color={colors.mutedForeground} />
                  </TouchableOpacity>
                </View>
                {showVehicleSoundProfiles ? (
                  <View style={{ gap: 5, padding: 8, borderRadius: 7, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                    <TouchableOpacity
                      testID="vehicle-sound-profile-auto"
                      accessibilityRole="radio"
                      accessibilityState={{ selected: !draft.combatSoundProfileId }}
                      onPress={() => {
                        soundPreviewIdlePlayer.pause();
                        setIdlePreviewPlaying(false);
                        setDraft(current => current ? { ...current, combatSoundProfileId: undefined } : current);
                      }}
                      style={{ padding: 8, borderRadius: 5, borderWidth: 1, borderColor: !draft.combatSoundProfileId ? colors.primary : colors.border }}
                    >
                      <Text style={{ color: !draft.combatSoundProfileId ? colors.primary : colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>
                        {`AUTO · ${VEHICLE_CATEGORIES[draft.category]}`}
                      </Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>Use the default profile for this vehicle class.</Text>
                    </TouchableOpacity>
                    {VEHICLE_COMBAT_SOUND_PROFILES.map(profile => {
                      const selected = draft.combatSoundProfileId === profile.id;
                      return (
                        <TouchableOpacity
                          key={profile.id}
                          testID={`vehicle-sound-profile-${profile.id}`}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => {
                            soundPreviewIdlePlayer.pause();
                            setIdlePreviewPlaying(false);
                            setDraft(current => current ? { ...current, combatSoundProfileId: profile.id } : current);
                          }}
                          style={{ padding: 8, borderRadius: 5, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                        >
                          <Text style={{ color: selected ? colors.primary : colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>{profile.label}</Text>
                          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{profile.description}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                {sectionTitle('TACTICAL FOOTPRINT · HEXES')}
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}>
                  Set how many hexes the vehicle occupies on the combat map.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {numberField('boardHexWidth', 'Width · hexes')}
                  {numberField('boardHexLength', 'Length · hexes')}
                </View>
                <TextInput
                  value={draft.description}
                  onChangeText={value => setDraft(current => current ? { ...current, description: value } : current)}
                  multiline
                  placeholder="Description"
                  placeholderTextColor={colors.mutedForeground}
                  style={[textInputStyle(colors), { minHeight: 62, textAlignVertical: 'top' }]}
                />

                {sectionTitle('MOVEMENT & CAPACITY')}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {numberField('topSpeedKph', 'Top speed · KPH', true)}
                  {numberField('accelerationKphPerRound', 'Acceleration · KPH/round', true)}
                  {numberField('brakingKphPerRound', 'Braking · KPH/round', true)}
                  {numberField('turningRadiusMeters', 'Turn radius · m', true)}
                  {numberField('rangeKm', 'Range · km', true)}
                  {numberField('fuelCharges', 'Fuel charges', true)}
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1, gap: 4 }}>{label('PASSENGERS')}<TextInput value={passengers} onChangeText={setPassengers} style={textInputStyle(colors)} /></View>
                  <View style={{ flex: 1, gap: 4 }}>{label('CARRYING WEIGHT · LB')}<TextInput value={cargo} onChangeText={setCargo} style={textInputStyle(colors)} /></View>
                </View>
                <Text testID="vehicle-available-passenger-seat-count" style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}>
                  {availablePassengerSeatCount} passenger seats available after reserving {mountedWeaponSeatCount} mounted weapon {mountedWeaponSeatCount === 1 ? 'seat' : 'seats'}.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {numberField('armorClass', 'Armor class')}
                  {numberField('terrainPilotModifier', 'Terrain Pilot modifier · %')}
                </View>

                {sectionTitle('DAMAGE RESISTANCE · NO DT')}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {DAMAGE_TYPES.map(type => numberField(`dr_${type.id}`, `${type.label} DR · %`))}
                </View>

                {sectionTitle('SYSTEM CONDITION')}
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}>
                  Each tire or tread is a separate system. A system is disabled after it loses more than 66% of its HP. A disabled Weapon system prevents all mounted weapons from firing.
                </Text>
                {draft.systems.map(system => (
                  <View key={system.id} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', padding: 7, borderRadius: 7, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                    <TextInput value={system.name} onChangeText={value => patchSystem(system.id, { name: value })} style={[textInputStyle(colors), { flex: 1 }]} />
                    <View style={{ width: 72, gap: 2 }}>{label('KIND')}
                      <TouchableOpacity
                        testID={`vehicle-system-kind-${system.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`System type ${system.kind}; tap to change`}
                        onPress={() => {
                          const index = SYSTEM_KINDS.indexOf(system.kind);
                          patchSystem(system.id, { kind: SYSTEM_KINDS[(index + 1) % SYSTEM_KINDS.length] });
                        }}
                        style={[textInputStyle(colors), { justifyContent: 'center', minHeight: 38 }]}
                      >
                        <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{system.kind}</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={{ width: 60, gap: 2 }}>{label('CURRENT')}
                      <TextInput testID={`vehicle-system-current-${system.id}`} value={String(system.currentHp)} onChangeText={value => patchSystem(system.id, { currentHp: Number(value) || 0 })} keyboardType="numeric" style={textInputStyle(colors)} />
                    </View>
                    <View style={{ width: 60, gap: 2 }}>{label('MAX')}
                      <TextInput testID={`vehicle-system-max-${system.id}`} value={String(system.maxHp)} onChangeText={value => patchSystem(system.id, { maxHp: Number(value) || 1 })} keyboardType="numeric" style={textInputStyle(colors)} />
                    </View>
                    <TouchableOpacity onPress={() => removeSystem(system.id)} accessibilityLabel={`Remove ${system.name}`}>
                      <Feather name="x" size={17} color={colors.destructive} />
                    </TouchableOpacity>
                  </View>
                ))}
                <TouchableOpacity onPress={addSystem} style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary }}>
                  <Text style={{ fontSize: 10, color: colors.primary, fontFamily: 'Inter_700Bold' }}>+ ADD SYSTEM</Text>
                </TouchableOpacity>

                {sectionTitle('WEAPON MOUNTS')}
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}>
                  Each configured mount reserves one passenger seat. Assign a combat weapon to each mount; the vehicle gunner uses their own skill and AP.
                </Text>
                {(draft.weaponSlots ?? []).map(slot => {
                  const assignedWeapon = allVehicleWeapons.find(weapon => weapon.id === slot.weaponId);
                  const weaponUnavailable = unavailableWeaponSlotIds.has(slot.id);
                  const choices = allVehicleWeapons.filter(weapon =>
                    weapon.name.toLowerCase().includes(weaponPickerSearch.toLowerCase().trim()));
                  return (
                    <View key={slot.id} style={{ padding: 9, borderRadius: 7, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, gap: 7 }}>
                      <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
                        <TextInput
                          value={slot.name}
                          onChangeText={value => patchWeaponSlot(slot.id, { name: value })}
                          placeholder="Mount name"
                          placeholderTextColor={colors.mutedForeground}
                          style={[textInputStyle(colors), { flex: 1 }]}
                        />
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Choose weapon for ${slot.name}`}
                          onPress={() => {
                            setWeaponPickerSearch('');
                            setWeaponPickerSlotId(weaponPickerSlotId === slot.id ? null : slot.id);
                          }}
                          style={{ flex: 1, minHeight: 38, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.secondary }}
                        >
                          <Text numberOfLines={1} style={{ fontSize: 10, color: colors.primary, fontFamily: 'Inter_700Bold' }}>
                            {assignedWeapon?.name ?? 'CHOOSE WEAPON'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => confirmRemoveWeaponSlot(slot)} accessibilityLabel={`Remove ${slot.name}`}>
                          <Feather name="x" size={17} color={colors.destructive} />
                        </TouchableOpacity>
                      </View>
                      {weaponUnavailable && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <Text style={{ flex: 1, color: colors.destructive, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>
                            Assigned weapon is no longer available.
                          </Text>
                          <TouchableOpacity
                            testID={`vehicle-mount-clear-missing-${slot.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Clear unavailable weapon from ${slot.name}`}
                            onPress={() => clearWeaponAssignment(slot.id)}
                          >
                            <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CLEAR</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>MOUNTED WEAPONS</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove one mounted weapon" onPress={() => patchWeaponSlot(slot.id, { quantity: Math.max(1, slot.quantity - 1) })}>
                            <Feather name="minus-circle" size={18} color={colors.primary} />
                          </TouchableOpacity>
                          <Text style={{ minWidth: 18, textAlign: 'center', color: colors.foreground, fontFamily: 'Inter_700Bold' }}>{slot.quantity}</Text>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add one mounted weapon" onPress={() => patchWeaponSlot(slot.id, { quantity: Math.min(99, slot.quantity + 1) })}>
                            <Feather name="plus-circle" size={18} color={colors.primary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                      {weaponPickerSlotId === slot.id && (
                        <View style={{ padding: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary, gap: 6 }}>
                          <TextInput
                            value={weaponPickerSearch}
                            onChangeText={setWeaponPickerSearch}
                            placeholder="Search weapons"
                            placeholderTextColor={colors.mutedForeground}
                            style={textInputStyle(colors)}
                          />
                          <ScrollView nestedScrollEnabled style={{ maxHeight: 180 }} keyboardShouldPersistTaps="handled">
                            <TouchableOpacity
                              onPress={() => {
                                clearWeaponAssignment(slot.id);
                                setWeaponPickerSlotId(null);
                              }}
                              style={{ paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}
                            >
                              <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>No weapon assigned</Text>
                            </TouchableOpacity>
                            {choices.map(weapon => (
                              <TouchableOpacity
                                key={weapon.id}
                                onPress={() => {
                                  patchWeaponSlot(slot.id, { weaponId: weapon.id });
                                  setExplicitlyClearedMountIds(current => {
                                    const next = new Set(current);
                                    next.delete(slot.id);
                                    return next;
                                  });
                                  setWeaponPickerSlotId(null);
                                }}
                                style={{ paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}
                              >
                                <Text style={{ color: colors.foreground, fontSize: 11 }}>{weapon.name}</Text>
                                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                                  {weapon.skill} · {weapon.damageDieCount}d{weapon.damageDie}{weapon.damageBonus ? `+${weapon.damageBonus}` : ''} · AP {weapon.apSingle ?? 5}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </ScrollView>
                        </View>
                      )}
                    </View>
                  );
                })}
                <TouchableOpacity onPress={addWeaponSlot} style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary }}>
                  <Text style={{ fontSize: 10, color: colors.primary, fontFamily: 'Inter_700Bold' }}>+ ADD WEAPON MOUNT</Text>
                </TouchableOpacity>

                {crewCandidates && (
                  <>
                    {sectionTitle('VEHICLE CREW')}
                    <View style={{ gap: 6 }}>
                      <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>PILOT</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {[{ id: '', name: 'Unassigned' }, ...crewCandidates.map(character => ({ id: character.id, name: character.name }))].map(candidate => (
                          <TouchableOpacity
                            key={`pilot-${candidate.id || 'none'}`}
                            testID={`vehicle-crew-pilot-${candidate.name}`}
                            onPress={() => setPilotCharacterId(candidate.id)}
                            style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: pilotCharacterId === candidate.id ? colors.primary : colors.border, backgroundColor: pilotCharacterId === candidate.id ? colors.primary : colors.secondary }}
                          >
                            <Text style={{ fontSize: 10, color: pilotCharacterId === candidate.id ? colors.primaryForeground : colors.foreground }}>{candidate.name}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    {(draft.weaponSlots ?? []).some(slot => !!slot.weaponId) && (
                      <View style={{ gap: 6 }}>
                        <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>GUNNER</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {[{ id: '', name: 'Unassigned' }, ...crewCandidates.map(character => ({ id: character.id, name: character.name }))].map(candidate => (
                            <TouchableOpacity
                              key={`gunner-${candidate.id || 'none'}`}
                              onPress={() => setGunnerCharacterId(candidate.id)}
                              style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: gunnerCharacterId === candidate.id ? colors.primary : colors.border, backgroundColor: gunnerCharacterId === candidate.id ? colors.primary : colors.secondary }}
                            >
                              <Text style={{ fontSize: 10, color: gunnerCharacterId === candidate.id ? colors.primaryForeground : colors.foreground }}>{candidate.name}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}
                  </>
                )}

                {sectionTitle('UPGRADES & NOTES')}
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}>
                  Tap a manual enhancement to add or remove it from this vehicle.
                </Text>
                {VEHICLE_ENHANCEMENTS.map(enhancement => {
                  const selected = enhancementsText.split('\n').includes(enhancement.name);
                  const available = enhancement.id !== 'slicks' || draft.category === 'car' || draft.category === 'motorcycle';
                  return (
                    <TouchableOpacity
                      testID={`vehicle-enhancement-${enhancement.id}`}
                      key={enhancement.id}
                      disabled={!available && !selected}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        if (!available && !selected) return;
                        const lines = enhancementsText.split('\n').map(line => line.trim()).filter(Boolean);
                        setEnhancementsText(selected
                          ? lines.filter(line => line !== enhancement.name).join('\n')
                          : [...lines, enhancement.name].join('\n'));
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: 6, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '18' : colors.secondary, opacity: available || selected ? 1 : 0.5 }}
                    >
                      <Feather name={selected ? 'check-square' : 'square'} size={15} color={selected ? colors.primary : colors.mutedForeground} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>{enhancement.name} · {enhancement.cost.toLocaleString()} caps</Text>
                        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9 }}>
                          {enhancement.description}{!available ? ' Not applicable to this vehicle type.' : ''}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {enhancementsText.split('\n').some(value => value.trim().toLowerCase() === 'noz booster' || value.trim().toLowerCase() === 'noz_booster') && (
                  <TouchableOpacity
                    testID="vehicle-nitrous-tanks-available"
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: draft.nitrousTanksAvailable === true }}
                    accessibilityLabel="Nitrous tanks installed and available"
                    onPress={() => setDraft(current => current
                      ? { ...current, nitrousTanksAvailable: current.nitrousTanksAvailable !== true }
                      : current)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: 6, borderWidth: 1, borderColor: draft.nitrousTanksAvailable === true ? colors.primary : colors.border, backgroundColor: draft.nitrousTanksAvailable === true ? colors.primary + '18' : colors.secondary }}
                  >
                    <Feather name={draft.nitrousTanksAvailable === true ? 'check-square' : 'square'} size={15} color={draft.nitrousTanksAvailable === true ? colors.primary : colors.mutedForeground} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>NITROUS TANKS INSTALLED AND AVAILABLE</Text>
                      <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9 }}>
                        Required to use the NOz Booster.
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}
                <TextInput testID="vehicle-enhancements-input" value={enhancementsText} onChangeText={setEnhancementsText} multiline placeholder="Installed enhancements — one per line" placeholderTextColor={colors.mutedForeground} style={[textInputStyle(colors), { minHeight: 54, textAlignVertical: 'top' }]} />
                <TextInput value={notesText} onChangeText={setNotesText} multiline placeholder="Manual notes — one per line" placeholderTextColor={colors.mutedForeground} style={[textInputStyle(colors), { minHeight: 64, textAlignVertical: 'top' }]} />
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: 1, borderColor: colors.border }}>
                <TouchableOpacity onPress={onClose} style={{ flex: 1, alignItems: 'center', padding: 12, borderRadius: 7, backgroundColor: colors.secondary }}>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>CANCEL</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="vehicle-form-save" onPress={save} disabled={!draft.name.trim() || !draft.systems.length} style={{ flex: 1, alignItems: 'center', padding: 12, borderRadius: 7, backgroundColor: colors.primary, opacity: draft.name.trim() && draft.systems.length ? 1 : 0.5 }}>
                  <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>SAVE VEHICLE</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
