import React from 'react';
import { Modal, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useColors } from '@/hooks/useColors';
import type { AmmoType, AmmoWeightProfile } from '@/data/ammo';

interface Props {
  visible: boolean;
  onClose: () => void;
  ammo: readonly AmmoType[];
  ammoWeightProfiles: Readonly<Record<string, AmmoWeightProfile>>;
  setAmmoWeightProfile: (ammoId: string, profile: AmmoWeightProfile) => void;
}

export default function CampaignAmmoWeightsPanel({
  visible,
  onClose,
  ammo,
  ammoWeightProfiles,
  setAmmoWeightProfile,
}: Props) {
  const colors = useColors();

  const updateProfile = (ammoId: string, patch: Partial<AmmoWeightProfile>) => {
    setAmmoWeightProfile(ammoId, {
      ...(ammoWeightProfiles[ammoId] ?? { mode: 'box' }),
      ...patch,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 14, backgroundColor: 'rgba(0,0,0,0.8)' }}>
        <View style={{
          width: '100%',
          maxWidth: 680,
          maxHeight: '90%',
          alignSelf: 'center',
          overflow: 'hidden',
          backgroundColor: colors.card,
          borderRadius: colors.radius,
          borderWidth: 1,
          borderColor: colors.border,
        }}>
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingHorizontal: 16,
            paddingVertical: 14,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.primary, fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>
                AMMUNITION WEIGHTS
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                Campaign-wide profiles; reserve rounds are not changed.
              </Text>
            </View>
            <TouchableOpacity
              testID="campaign-ammo-weights-close"
              accessibilityRole="button"
              accessibilityLabel="Close ammunition weights"
              onPress={onClose}
              style={{ padding: 4 }}
            >
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          <KeyboardAwareScrollViewCompat
            contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            bottomOffset={20}
          >
            {ammo.map(item => {
              const profile = ammoWeightProfiles[item.id] ?? { mode: 'box' as const };
              const details = profile.mode === 'round'
                ? profile.weightPerRound === undefined
                  ? 'Per-round weight not set'
                  : `${Number(profile.weightPerRound.toFixed(4))} lb per round`
                : profile.weightPerBox === undefined || profile.roundsPerBox === undefined
                  ? 'Box weight not fully set'
                  : `${Number(profile.weightPerBox.toFixed(2))} lb per ${profile.roundsPerBox} rounds`;
              return (
                <View
                  key={item.id}
                  testID={`campaign-ammo-weight-profile-${item.id}`}
                  style={{
                    padding: 11,
                    gap: 9,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.secondary,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ flex: 1, color: colors.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                      {item.name}{item.isCustom ? ' · CUSTOM' : ''}
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{details}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['round', 'box'] as const).map(mode => {
                      const selected = profile.mode === mode;
                      return (
                        <TouchableOpacity
                          key={mode}
                          testID={`campaign-ammo-weight-mode-${item.id}-${mode}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => updateProfile(item.id, { mode })}
                          style={{
                            flex: 1,
                            alignItems: 'center',
                            paddingHorizontal: 8,
                            paddingVertical: 7,
                            borderRadius: 5,
                            borderWidth: 1,
                            borderColor: selected ? colors.primary : colors.border,
                          }}
                        >
                          <Text style={{
                            color: selected ? colors.primary : colors.mutedForeground,
                            fontSize: 9,
                            fontFamily: 'Inter_700Bold',
                            textAlign: 'center',
                          }}>
                            {mode === 'round' ? 'PER ROUND' : 'PER BOX'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {profile.mode === 'round' ? (
                    <TextInput
                      testID={`campaign-ammo-weight-round-${item.id}`}
                      accessibilityLabel={`${item.name} weight per round`}
                      value={profile.weightPerRound === undefined ? '' : String(profile.weightPerRound)}
                      onChangeText={value => updateProfile(item.id, { weightPerRound: parseNonNegative(value) })}
                      placeholder="Pounds per round"
                      keyboardType="decimal-pad"
                      placeholderTextColor={colors.mutedForeground}
                      style={inputStyle(colors)}
                    />
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 7 }}>
                      <TextInput
                        testID={`campaign-ammo-weight-box-${item.id}`}
                        accessibilityLabel={`${item.name} weight per box`}
                        value={profile.weightPerBox === undefined ? '' : String(profile.weightPerBox)}
                        onChangeText={value => updateProfile(item.id, { weightPerBox: parseNonNegative(value) })}
                        placeholder="Pounds per box"
                        keyboardType="decimal-pad"
                        placeholderTextColor={colors.mutedForeground}
                        style={[inputStyle(colors), { flex: 1 }]}
                      />
                      <TextInput
                        testID={`campaign-ammo-rounds-box-${item.id}`}
                        accessibilityLabel={`${item.name} rounds per box`}
                        value={profile.roundsPerBox === undefined ? '' : String(profile.roundsPerBox)}
                        onChangeText={value => updateProfile(item.id, { roundsPerBox: parsePositiveInteger(value) })}
                        placeholder="Rounds per box"
                        keyboardType="number-pad"
                        placeholderTextColor={colors.mutedForeground}
                        style={[inputStyle(colors), { flex: 1 }]}
                      />
                    </View>
                  )}
                </View>
              );
            })}
            {ammo.length === 0 && (
              <Text style={{ padding: 12, color: colors.mutedForeground }}>No ammunition profiles available.</Text>
            )}
          </KeyboardAwareScrollViewCompat>
        </View>
      </View>
    </Modal>
  );
}

function inputStyle(colors: ReturnType<typeof useColors>) {
  return {
    minWidth: 0,
    padding: 9,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.foreground,
  };
}

function parseNonNegative(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function parsePositiveInteger(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
