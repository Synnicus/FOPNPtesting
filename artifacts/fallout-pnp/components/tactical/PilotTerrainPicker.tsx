import React, { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { DEFAULT_PILOT_TERRAIN_ID, PILOT_TERRAINS, type PilotTerrainId } from '@/data/vehicles';
import { translateText } from '@/data/localization';
import { useColors } from '@/hooks/useColors';
import { tr } from './i18n';
import { Btn, Label } from './ui';

export default function PilotTerrainPicker({
  value,
  onChange,
  testID,
  label = 'DRIVING TERRAIN',
}: {
  value: PilotTerrainId;
  onChange: (id: PilotTerrainId) => void;
  testID: string;
  label?: string;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const selected = PILOT_TERRAINS.find(terrain => terrain.id === value)
    ?? PILOT_TERRAINS.find(terrain => terrain.id === DEFAULT_PILOT_TERRAIN_ID)!;
  const modifier = `${selected.modifier >= 0 ? '+' : ''}${selected.modifier}`;
  return (
    <View style={{ gap: 4 }}>
      <Label>{tr(label)}</Label>
      <Btn
        compact
        icon="map"
        label={`${translateText(selected.label)} (${modifier})`}
        active={open}
        testID={`${testID}-button`}
        a11y={tr('Select vehicle terrain. Current terrain: {0}, modifier {1}.', translateText(selected.label), modifier)}
        onPress={() => setOpen(true)}
      />
      <Modal transparent animationType="fade" visible={open} onRequestClose={() => setOpen(false)}>
        <View
          testID={`${testID}-popup-overlay`}
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 12,
            backgroundColor: 'rgba(0,0,0,0.52)',
          }}
        >
          <View
            testID={`${testID}-popup`}
            style={{
              width: '100%',
              maxWidth: 440,
              maxHeight: '65%',
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 10,
              backgroundColor: colors.card,
            }}
          >
            <View style={{
              minHeight: 40,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingLeft: 12,
              paddingRight: 6,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              backgroundColor: colors.background,
            }}>
              <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 0.9 }}>
                {tr('SELECT VEHICLE TERRAIN')}
              </Text>
              <Touch
                testID={`${testID}-close`}
                accessibilityRole="button"
                accessibilityLabel={tr('Close vehicle terrain selection')}
                onPress={() => setOpen(false)}
                style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
              >
                <Feather name="x" size={17} color={colors.text} />
              </Touch>
            </View>
            <ScrollView
              nestedScrollEnabled
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 8 }}
            >
              {PILOT_TERRAINS.map(terrain => {
                const active = terrain.id === value;
                const terrainModifier = `${terrain.modifier >= 0 ? '+' : ''}${terrain.modifier}`;
                return (
                  <Touch
                    key={terrain.id}
                    testID={`${testID}-option-${terrain.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={tr('{0}, Pilot modifier {1}', translateText(terrain.label), terrainModifier)}
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      onChange(terrain.id);
                      setOpen(false);
                    }}
                    style={{
                      width: '48%',
                      flexGrow: 1,
                      minWidth: 128,
                      minHeight: 40,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 5,
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.border,
                      borderRadius: 7,
                      backgroundColor: active ? colors.primary : colors.background,
                    }}
                  >
                    <Text numberOfLines={2} style={{
                      flex: 1,
                      color: active ? colors.primaryForeground : colors.text,
                      fontSize: 9,
                      fontWeight: active ? '800' : '600',
                    }}>
                      {translateText(terrain.label)}
                    </Text>
                    <Text style={{
                      color: active ? colors.primaryForeground : colors.primary,
                      fontSize: 9,
                      fontWeight: '900',
                      fontVariant: ['tabular-nums'],
                    }}>
                      {terrainModifier}
                    </Text>
                  </Touch>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
