import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Character, VehicleSystem } from '@/context/types';
import { resolveVehiclePerformance, vehicleSystemEffectDescription, vehicleSystemStatus } from '@/data/vehicles';
import { useColors } from '@/hooks/useColors';
import { tr } from './i18n';
import { Label, Note, Section } from './ui';

function HealthReadout({
  currentHp,
  maxHp,
  status,
  testID,
}: {
  currentHp: number;
  maxHp: number;
  status?: ReturnType<typeof vehicleSystemStatus>;
  testID: string;
}) {
  const colors = useColors();
  const percent = Math.max(0, Math.min(100, Math.round((currentHp / Math.max(1, maxHp)) * 100)));
  const statusColor = status && status !== 'operational' ? colors.destructive : colors.primary;
  return (
    <View testID={testID} accessibilityLabel={tr('{0} of {1} HP', currentHp, maxHp)} style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 10, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
          {tr('{0}/{1} HP', currentHp, maxHp)}
        </Text>
        {status ? (
          <Text style={{ color: statusColor, fontSize: 9, fontWeight: '900', letterSpacing: 0.5 }}>
            {tr(status.toUpperCase())}
          </Text>
        ) : null}
      </View>
      <View style={{ height: 5, overflow: 'hidden', borderRadius: 3, backgroundColor: colors.border }}>
        <View style={{ width: `${percent}%`, height: '100%', backgroundColor: statusColor }} />
      </View>
    </View>
  );
}

function SystemReadout({ system }: { system: VehicleSystem }) {
  const colors = useColors();
  const status = vehicleSystemStatus(system);
  const effect = vehicleSystemEffectDescription(system);
  return (
    <View
      testID={`combat-visualizer-vehicle-system-${system.id}`}
      style={{
        gap: 5,
        padding: 8,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 6,
        backgroundColor: colors.card,
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: 10, fontWeight: '800' }}>
        {tr(system.name)}
      </Text>
      <HealthReadout
        currentHp={system.currentHp}
        maxHp={system.maxHp}
        status={status}
        testID={`combat-visualizer-vehicle-system-health-${system.id}`}
      />
      {effect ? (
        <Text style={{ color: colors.destructive, fontSize: 9, lineHeight: 13 }}>
          {tr(effect)}
        </Text>
      ) : null}
    </View>
  );
}

export default function VehicleStatusPanel({ vehicle, onClose }: { vehicle: Character; onClose: () => void }) {
  const colors = useColors();
  const profile = vehicle.vehicle;
  if (!profile) return null;

  const systems = resolveVehiclePerformance(profile).systems;
  const structure = systems.find(system => system.kind === 'structure');
  const subsystemRows = systems.filter(system => system.kind !== 'structure');
  const currentHp = structure?.currentHp ?? vehicle.currentHp;
  const maxHp = structure?.maxHp ?? vehicle.maxHp;
  const structureStatus = structure ? vehicleSystemStatus(structure) : undefined;

  return (
    <View testID="combat-visualizer-vehicle-status-panel" style={{ gap: 8 }}>
      <Section
        title={tr('VEHICLE STATUS — {0}', vehicle.name.toUpperCase())}
        action={(
          <TouchableOpacity
            testID="combat-visualizer-close-vehicle-status"
            accessibilityRole="button"
            accessibilityLabel={tr('Close vehicle status')}
            onPress={onClose}
            style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 5 }}
          >
            <Feather name="x" size={16} color={colors.primary} />
          </TouchableOpacity>
        )}
      >
        <Label>{tr('OVERALL HEALTH')}</Label>
        <HealthReadout
          currentHp={currentHp}
          maxHp={maxHp}
          status={structureStatus}
          testID="combat-visualizer-vehicle-overall-health"
        />
      </Section>

      <Section title={tr('SYSTEM HEALTH')}>
        {subsystemRows.length ? (
          <View style={{ gap: 6 }}>
            {subsystemRows.map(system => <SystemReadout key={system.id} system={system} />)}
          </View>
        ) : (
          <Note>{tr('No individual vehicle systems are tracked.')}</Note>
        )}
      </Section>
    </View>
  );
}
