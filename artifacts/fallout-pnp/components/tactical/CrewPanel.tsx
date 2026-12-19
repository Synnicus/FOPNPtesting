import React, { useState } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Character } from '@/context/types';
import { vehicleWeaponSlotsFromNames } from '@/data/vehicles';
import {
  vehicleAvailablePassengerSeatCount,
  vehicleMountedWeaponSeatCount,
  vehiclePassengerSeatCount,
} from '@/data/vehicleSeats';
import type { TacticalBoard } from '@/data/tacticalBoard';
import { useColors } from '@/hooks/useColors';
import { tr } from './i18n';
import { assignVehicleSeatExclusive, type VehicleCrewSeat } from './crew';
import { Btn, Label, Note, Row, Section } from './ui';

type CrewSeatRow = { key: string; label: string; seat: VehicleCrewSeat; characterId?: string };

export default function CrewPanel(props: {
  vehicle: Character;
  characters: readonly Character[];
  updateCharacter: (character: Character) => void;
  updateBoard: (fn: (board: TacticalBoard) => TacticalBoard) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [openSeat, setOpenSeat] = useState<string | null>(null);
  const vehicle = props.vehicle;
  const profile = vehicle.vehicle;
  const vehicleWeaponSlots = profile
    ? profile.weaponSlots ?? vehicleWeaponSlotsFromNames(profile.mountedWeapons)
    : [];
  const gunnerWeaponSlots = vehicleWeaponSlots.filter(slot => !!slot.weaponId);
  const allGunnerWeaponSlotIds = gunnerWeaponSlots.map(slot => slot.id);
  const selectedGunnerWeaponSlotIds = new Set(
    vehicle.vehicleCrew?.gunnerWeaponSlotIds ?? allGunnerWeaponSlotIds,
  );
  const passengerIds = vehicle.vehicleCrew?.passengerCharacterIds ?? {};
  const printedPassengerCount = vehiclePassengerSeatCount(profile?.passengers);
  const mountedWeaponSeatCount = vehicleMountedWeaponSeatCount(vehicleWeaponSlots);
  const availablePassengerCount = vehicleAvailablePassengerSeatCount(profile?.passengers, mountedWeaponSeatCount);
  const assignedPassengerNumbers = Object.keys(passengerIds)
    .map(Number)
    .filter(number => Number.isInteger(number) && number > 0 && number <= 100);
  const passengerCount = Math.max(availablePassengerCount, ...assignedPassengerNumbers, 0);
  const candidates = props.characters.filter(character =>
    !character.vehicle && !character.inStorage && !character.combatDevice);
  const seats: CrewSeatRow[] = [
    {
      key: 'pilot',
      label: tr('PILOT'),
      seat: { kind: 'pilot' },
      characterId: vehicle.vehicleCrew?.pilotCharacterId,
    },
    {
      key: 'gunner',
      label: tr('GUNNER'),
      seat: { kind: 'gunner' },
      characterId: vehicle.vehicleCrew?.gunnerCharacterId,
    },
    ...Array.from({ length: passengerCount }, (_, index) => {
      const number = index + 1;
      return {
        key: `passenger-${number}`,
        label: tr('PASSENGER {0}', number),
        seat: { kind: 'passenger', seatNumber: number } as const,
        characterId: passengerIds[String(number)],
      };
    }),
  ];

  const assign = (seat: CrewSeatRow, crewId: string | undefined) => {
    assignVehicleSeatExclusive({
      characters: props.characters,
      vehicleId: vehicle.id,
      seat: seat.seat,
      crewId,
      updateCharacter: props.updateCharacter,
      updateBoard: props.updateBoard,
    });
    setOpenSeat(null);
  };

  const toggleGunnerWeapon = (slotId: string) => {
    const current = vehicle.vehicleCrew?.gunnerWeaponSlotIds ?? allGunnerWeaponSlotIds;
    const next = current.includes(slotId)
      ? current.filter(id => id !== slotId)
      : [...current, slotId];
    props.updateCharacter({
      ...vehicle,
      vehicleCrew: { ...vehicle.vehicleCrew, gunnerWeaponSlotIds: next },
    });
  };

  return (
    <View style={{ gap: 8 }}>
      <Section
        title={tr('VEHICLE CREW — {0}', vehicle.name.toUpperCase())}
        action={(
          <TouchableOpacity
            testID="combat-visualizer-close-vehicle-crew"
            accessibilityRole="button"
            accessibilityLabel={tr('Close vehicle crew')}
            onPress={props.onClose}
            style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 5 }}
          >
            <Feather name="x" size={16} color={colors.primary} />
          </TouchableOpacity>
        )}
      >
        <Note>
          {tr('Passenger seats use the printed capacity; ranges use their maximum. Each configured weapon mount uses one passenger seat. Pilot and gunner are separate roles. Assigning a character moves them from any other vehicle seat.')}
        </Note>
        <Label>{tr('{0} PASSENGER SEATS AVAILABLE', availablePassengerCount)}</Label>
        {mountedWeaponSeatCount > 0 ? (
          <Note>
            {tr('{0} mounted weapon seats reduce passenger capacity from {1} to {2}.', mountedWeaponSeatCount, printedPassengerCount, availablePassengerCount)}
          </Note>
        ) : null}
        {passengerCount > availablePassengerCount ? (
          <Note tone="warn">
            {tr('Existing assignments exceed the available passenger capacity after mounted weapon seats are counted. They remain visible so they can be reassigned or cleared.')}
          </Note>
        ) : null}
      </Section>

      {seats.map(seat => {
        const assigned = seat.characterId
          ? props.characters.find(character => character.id === seat.characterId)
          : undefined;
        const isOpen = openSeat === seat.key;
        return (
          <View
            key={seat.key}
            style={{
              gap: 6,
              padding: 8,
              borderWidth: 1,
              borderColor: isOpen ? colors.primary : colors.border,
              borderRadius: 8,
              backgroundColor: colors.card,
            }}
          >
            <Label>{seat.label.toUpperCase()}</Label>
            <Row>
              <Btn
                compact
                portrait={assigned}
                icon={assigned ? undefined : 'user'}
                label={assigned?.name ?? tr('UNASSIGNED')}
                active={!!assigned}
                onPress={() => setOpenSeat(isOpen ? null : seat.key)}
              />
              <Btn
                compact
                icon={isOpen ? 'chevron-up' : 'edit-2'}
                label={tr(isOpen ? 'CLOSE' : 'ASSIGN')}
                active={isOpen}
                onPress={() => setOpenSeat(isOpen ? null : seat.key)}
              />
              <Btn
                compact
                icon="x"
                label={tr('CLEAR')}
                disabled={!seat.characterId}
                onPress={() => assign(seat, undefined)}
              />
            </Row>
            {isOpen ? (
              candidates.length ? (
                <View style={{ gap: 5, paddingTop: 3 }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>{tr('Choose a character for this seat.')}</Text>
                  <Row>
                    <Btn
                      compact
                      icon="user"
                      label={tr('UNASSIGNED')}
                      active={!seat.characterId}
                      onPress={() => assign(seat, undefined)}
                    />
                    {candidates.map(character => (
                      <Btn
                        key={character.id}
                        compact
                        portrait={character}
                        label={character.name}
                        active={character.id === seat.characterId}
                        onPress={() => assign(seat, character.id)}
                      />
                    ))}
                  </Row>
                </View>
              ) : (
                <Note>{tr('No active characters are available for this seat.')}</Note>
              )
            ) : null}
          </View>
        );
      })}
      <View style={{
        gap: 7,
        padding: 10,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        backgroundColor: colors.background,
      }}>
        <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 0.8 }}>
          {tr('GUNNER WEAPONS')}
        </Text>
        {gunnerWeaponSlots.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {gunnerWeaponSlots.map(slot => {
              const selected = selectedGunnerWeaponSlotIds.has(slot.id);
              return (
                <TouchableOpacity
                  key={slot.id}
                  accessibilityRole="checkbox"
                  accessibilityLabel={tr('Assign {0} to gunner', slot.name)}
                  accessibilityState={{ checked: selected }}
                  testID={`vehicle-gunner-weapon-${slot.id}`}
                  onPress={() => toggleGunnerWeapon(slot.id)}
                  style={{
                    minHeight: 34,
                    paddingHorizontal: 10,
                    justifyContent: 'center',
                    borderWidth: 1,
                    borderColor: selected ? colors.primary : colors.border,
                    borderRadius: 6,
                    backgroundColor: selected ? colors.primary : colors.card,
                  }}
                >
                  <Text style={{
                    color: selected ? colors.primaryForeground : colors.foreground,
                    fontSize: 10,
                    fontFamily: 'Inter_700Bold',
                  }}>
                    {slot.name}{slot.quantity > 1 ? ` ×${slot.quantity}` : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : (
          <Note>{tr('This vehicle has no assigned mounted weapons.')}</Note>
        )}
      </View>
    </View>
  );
}
