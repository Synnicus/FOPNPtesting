import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import CharacterAvatar from '@/components/CharacterAvatar';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { tr } from './tactical/i18n';

export interface InitiativeSetupCharacterRow {
  id: string;
  name: string;
  portrait?: string | null;
  currentHp: number;
  maxHp: number;
  sequence: number;
  maxAP: number;
}

export interface InitiativeSetupVehicleRow {
  id: string;
  name: string;
  portrait?: string | null;
  driverName: string | null;
  driverInSetup: boolean;
  driverInitiative: number | null;
}

interface InitiativeSetupPanelProps {
  characters: InitiativeSetupCharacterRow[];
  vehicles: InitiativeSetupVehicleRow[];
  rolls: Record<string, number>;
  hasLivingCombatants: boolean;
  onRollAll: () => void;
  onAdjustRoll: (characterId: string, delta: number) => void;
  onRemove: (characterId: string) => void;
  onCancel: () => void;
  onBeginCombat: () => void;
}

export default function InitiativeSetupPanel({
  characters,
  vehicles,
  rolls,
  hasLivingCombatants,
  onRollAll,
  onAdjustRoll,
  onRemove,
  onCancel,
  onBeginCombat,
}: InitiativeSetupPanelProps) {
  const colors = useColors();
  const mobileWebLandscape = useMobileWebLandscape();
  const count = characters.length + vehicles.length;

  return (
    <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: mobileWebLandscape ? 8 : 12, gap: mobileWebLandscape ? 7 : 10 }}>
      <Text style={{ fontSize: mobileWebLandscape ? 10 : 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, textAlign: 'center' }}>
        {tr('SET INITIATIVE ROLLS')}
      </Text>
      <Text style={{ fontSize: mobileWebLandscape ? 9 : 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>
        {tr('Sequence = PER×2.\nRoll 1d10 and add Sequence for initiative.')}
      </Text>
      {vehicles.length > 0 ? (
        <Text style={{ fontSize: mobileWebLandscape ? 9 : 10, fontFamily: 'Inter_700Bold', color: colors.primary, textAlign: 'center' }}>
          {tr('VEHICLES TAKE TURNS AFTER CHARACTERS, ORDERED BY DRIVER INITIATIVE.')}
        </Text>
      ) : null}
      <TouchableOpacity
        testID="initiative-setup-roll-all"
        accessibilityRole="button"
        accessibilityLabel={tr('Roll initiative for all characters')}
        disabled={characters.length === 0}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: mobileWebLandscape ? 6 : 9, borderRadius: colors.radius, backgroundColor: characters.length > 0 ? colors.primary : colors.border, opacity: characters.length > 0 ? 1 : 0.5 }}
        onPress={onRollAll}
      >
        <Feather name="refresh-cw" size={14} color={colors.primaryForeground} />
        <Text style={{ fontSize: mobileWebLandscape ? 10 : 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primaryForeground }}>
          {tr('ROLL ALL (1d10 + SEQ)')}
        </Text>
      </TouchableOpacity>
      {characters.map(character => (
        <View key={character.id} style={{ flexDirection: 'row', alignItems: 'center', gap: mobileWebLandscape ? 5 : 8 }}>
          <CharacterAvatar portrait={character.portrait ?? null} name={character.name} size={mobileWebLandscape ? 24 : 32} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: mobileWebLandscape ? 11 : 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
              {character.name}
            </Text>
            <Text style={{ fontSize: mobileWebLandscape ? 8 : 10, color: colors.mutedForeground }}>
              {tr('SEQ {0} · HP {1}/{2} · AP {3}', character.sequence, character.currentHp, character.maxHp, character.maxAP)}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: mobileWebLandscape ? 4 : 6 }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={tr('Lower {0} initiative', character.name)}
              testID={`initiative-setup-roll-${character.id}-minus`}
              style={{ width: mobileWebLandscape ? 23 : 26, height: mobileWebLandscape ? 23 : 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => onAdjustRoll(character.id, -1)}
            >
              <Feather name="minus" size={12} color={colors.foreground} />
            </TouchableOpacity>
            <Text accessibilityLabel={tr('Initiative {0}', rolls[character.id] ?? 10)} style={{ fontSize: mobileWebLandscape ? 13 : 15, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: mobileWebLandscape ? 30 : 36, textAlign: 'center' }}>
              {rolls[character.id] ?? 10}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={tr('Raise {0} initiative', character.name)}
              testID={`initiative-setup-roll-${character.id}-plus`}
              style={{ width: mobileWebLandscape ? 23 : 26, height: mobileWebLandscape ? 23 : 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => onAdjustRoll(character.id, 1)}
            >
              <Feather name="plus" size={12} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            testID={`remove-initiative-${character.id}`}
            accessibilityRole="button"
            accessibilityLabel={tr('Remove {0} from initiative setup', character.name)}
            style={{ width: mobileWebLandscape ? 26 : 30, height: mobileWebLandscape ? 26 : 30, borderRadius: 4, borderWidth: 1, borderColor: colors.destructive, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => onRemove(character.id)}
          >
            <Feather name="x" size={15} color={colors.destructive} />
          </TouchableOpacity>
        </View>
      ))}
      {vehicles.map(vehicle => (
        <View key={vehicle.id} style={{ flexDirection: 'row', alignItems: 'center', gap: mobileWebLandscape ? 5 : 8, paddingVertical: mobileWebLandscape ? 3 : 6, paddingHorizontal: mobileWebLandscape ? 5 : 8, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.primary + '0a' }}>
          <CharacterAvatar portrait={vehicle.portrait ?? null} name={vehicle.name} size={mobileWebLandscape ? 24 : 32} animated />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: mobileWebLandscape ? 11 : 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
              {vehicle.name}
            </Text>
            <Text numberOfLines={1} style={{ fontSize: mobileWebLandscape ? 8 : 10, color: colors.mutedForeground }}>
              {tr('VEHICLE TURN · DRIVER {0}', vehicle.driverName ?? tr('UNASSIGNED'))}
              {vehicle.driverInSetup && vehicle.driverInitiative !== null
                ? ` · ${tr('INIT {0}', vehicle.driverInitiative)}`
                : ` · ${tr('NO DRIVER INITIATIVE')}`}
            </Text>
          </View>
          <TouchableOpacity
            testID={`remove-initiative-${vehicle.id}`}
            accessibilityRole="button"
            accessibilityLabel={tr('Remove {0} from initiative setup', vehicle.name)}
            style={{ width: mobileWebLandscape ? 26 : 30, height: mobileWebLandscape ? 26 : 30, borderRadius: 4, borderWidth: 1, borderColor: colors.destructive, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => onRemove(vehicle.id)}
          >
            <Feather name="x" size={15} color={colors.destructive} />
          </TouchableOpacity>
        </View>
      ))}
      {count === 0 ? (
        <Text style={{ fontSize: mobileWebLandscape ? 9 : 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>
          {hasLivingCombatants
            ? tr('All living combatants were removed. Cancel and reopen setup to restore them.')
            : tr('No living characters or vehicles are available for initiative.')}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: mobileWebLandscape ? 6 : 8 }}>
        <TouchableOpacity
          testID="initiative-setup-cancel"
          accessibilityRole="button"
          style={{ flex: 1, paddingVertical: mobileWebLandscape ? 7 : 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border }}
          onPress={onCancel}
        >
          <Text style={{ fontSize: mobileWebLandscape ? 10 : 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>{tr('CANCEL')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="initiative-setup-begin"
          accessibilityRole="button"
          accessibilityLabel={tr('Begin combat')}
          disabled={count === 0}
          style={{ flex: 2, paddingVertical: mobileWebLandscape ? 7 : 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: count > 0 ? colors.primary : colors.border, flexDirection: 'row', justifyContent: 'center', gap: 6 }}
          onPress={onBeginCombat}
        >
          <Feather name="play" size={14} color={count > 0 ? colors.primaryForeground : colors.mutedForeground} />
          <Text style={{ fontSize: mobileWebLandscape ? 11 : 13, fontFamily: 'Inter_700Bold', color: count > 0 ? colors.primaryForeground : colors.mutedForeground }}>
            {tr('BEGIN COMBAT')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
