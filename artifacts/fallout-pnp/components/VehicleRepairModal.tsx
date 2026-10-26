import React, { useEffect, useMemo, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type { CharacterInventoryItem, CustomToolProfile, SkillType, VehicleProfile, VehicleRepairRecord } from '@/context/types';
import {
  resolveVehiclePerformance,
  resolveVehicleRepairAttempt,
  VEHICLE_REPAIR_HOURS,
} from '@/data/vehicles';

export interface VehicleRepairMechanic {
  id: string;
  name: string;
  repairSkill: number;
  inventoryItems?: CharacterInventoryItem[];
}

interface VehicleRepairModalProps {
  visible: boolean;
  vehicle: VehicleProfile | null;
  mechanics: VehicleRepairMechanic[];
  customTools: readonly CustomToolProfile[];
  onClose: () => void;
  onApply: (vehicle: VehicleProfile, record: VehicleRepairRecord) => void;
  onUseAutomaticSuccessTool: (characterId: string, toolId: string, skill: SkillType) => boolean;
}

function rollD10(): number {
  return Math.floor(Math.random() * 10) + 1;
}

function parseBoundedInteger(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

export function VehicleRepairModal({
  visible, vehicle, mechanics, customTools, onClose, onApply, onUseAutomaticSuccessTool,
}: VehicleRepairModalProps) {
  const colors = useColors();
  const [selectedMechanicId, setSelectedMechanicId] = useState('');
  const [selectedSystemId, setSelectedSystemId] = useState('');
  const [latestAttempt, setLatestAttempt] = useState<VehicleRepairRecord | null>(null);
  const [rollMode, setRollMode] = useState<'automatic' | 'manual'>('automatic');
  const [manualCheckRoll, setManualCheckRoll] = useState('');
  const [manualRepairDice, setManualRepairDice] = useState<[string, string, string]>(['', '', '']);
  const systems = useMemo(
    () => vehicle ? resolveVehiclePerformance(vehicle).systems : [],
    [vehicle],
  );
  const selectedMechanic = mechanics.find(mechanic => mechanic.id === selectedMechanicId) ?? null;
  const selectedSystem = systems.find(system => system.id === selectedSystemId) ?? null;
  const parsedManualCheckRoll = parseBoundedInteger(manualCheckRoll, 1, 100);
  const parsedManualRepairDice = manualRepairDice.map(value => parseBoundedInteger(value, 1, 10));
  const manualRollIsValid = parsedManualCheckRoll !== null
    && parsedManualRepairDice.every((value): value is number => value !== null);
  const availableRepairTools = selectedMechanic
    ? customTools.filter(tool => tool.behavior.kind === 'automaticSuccess'
      && tool.behavior.skill === 'repair'
      && selectedMechanic.inventoryItems?.some(item =>
        item.category === 'tool' && item.itemId === tool.id && item.quantity > 0))
    : [];
  const systemCanBeRepaired = (system: typeof systems[number]) =>
    system.currentHp > 0 && system.currentHp < system.maxHp;

  useEffect(() => {
    if (!visible) return;
    setSelectedMechanicId(mechanics[0]?.id ?? '');
    setSelectedSystemId(systems.find(systemCanBeRepaired)?.id ?? '');
    setLatestAttempt(null);
    setRollMode('automatic');
    setManualCheckRoll('');
    setManualRepairDice(['', '', '']);
  // Reset only when this modal opens or a different vehicle is selected.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, vehicle?.id]);

  const handleRepair = (automaticTool?: CustomToolProfile) => {
    if (!vehicle || !selectedMechanic || !selectedSystem || !systemCanBeRepaired(selectedSystem)) return;
    if (!automaticTool && rollMode === 'manual' && !manualRollIsValid) return;
    const repairSkill = Math.max(0, Math.min(100, Math.floor(selectedMechanic.repairSkill)));
    const automaticSuccess = automaticTool?.behavior.kind === 'automaticSuccess'
      && automaticTool.behavior.skill === 'repair';
    const manualRoll = !automaticTool && rollMode === 'manual';
    const checkRoll = automaticSuccess
      ? 0
      : manualRoll
        ? parsedManualCheckRoll!
        : Math.floor(Math.random() * 100) + 1;
    const succeeded = automaticSuccess || checkRoll <= repairSkill;
    const repairDice = succeeded
      ? manualRoll
        ? parsedManualRepairDice as [number, number, number]
        : [rollD10(), rollD10(), rollD10()]
      : [];
    const result = resolveVehicleRepairAttempt(vehicle, {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      systemId: selectedSystem.id,
      mechanicCharacterId: selectedMechanic.id,
      mechanicName: selectedMechanic.name,
      repairSkill,
      checkRoll,
      ...(automaticSuccess ? {
        automaticSuccess: true,
        automaticSuccessToolName: automaticTool.name,
      } : {}),
      repairDice,
      createdAt: new Date().toISOString(),
    });
    if (!result) return;
    if (automaticSuccess
      && !onUseAutomaticSuccessTool(selectedMechanic.id, automaticTool.id, 'repair')) return;
    setLatestAttempt(result.record);
    onApply(result.vehicle, result.record);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.82)', padding: 16 }}>
        <View style={{ maxHeight: '88%', overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Feather name="tool" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>REPAIR VEHICLE</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{vehicle?.name ?? ''}</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close vehicle repair">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
            <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 16 }}>
              {VEHICLE_REPAIR_HOURS} hours · Repair check · success restores 3d10 HP to one section.
            </Text>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>REPAIR ROLL</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {([
                  { value: 'automatic', label: 'AUTO ROLL' },
                  { value: 'manual', label: 'ENTER TABLE ROLL' },
                ] as const).map(option => {
                  const active = rollMode === option.value;
                  return (
                    <TouchableOpacity
                      key={option.value}
                      testID={`vehicle-repair-mode-${option.value}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      onPress={() => setRollMode(option.value)}
                      style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 8, alignItems: 'center', borderRadius: 6, borderWidth: 1, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '22' : colors.secondary }}
                    >
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: active ? colors.primary : colors.foreground }}>{option.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {rollMode === 'manual' && (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Enter the d100 check and all three d10 results from the table.</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ width: 72, gap: 4 }}>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>d100</Text>
                      <TextInput
                        testID="vehicle-repair-manual-check-roll"
                        accessibilityLabel="Manual Repair d100 result"
                        value={manualCheckRoll}
                        onChangeText={setManualCheckRoll}
                        keyboardType="number-pad"
                        maxLength={3}
                        placeholder="1–100"
                        placeholderTextColor={colors.mutedForeground}
                        style={{ color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 6, padding: 8, textAlign: 'center' }}
                      />
                    </View>
                    {manualRepairDice.map((die, index) => (
                      <View key={index} style={{ width: 58, gap: 4 }}>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>d10 #{index + 1}</Text>
                        <TextInput
                          testID={`vehicle-repair-manual-d10-${index + 1}`}
                          accessibilityLabel={`Manual Repair d10 result ${index + 1}`}
                          value={die}
                          onChangeText={value => setManualRepairDice(current => current.map((currentDie, currentIndex) =>
                            currentIndex === index ? value : currentDie) as [string, string, string])}
                          keyboardType="number-pad"
                          maxLength={2}
                          placeholder="1–10"
                          placeholderTextColor={colors.mutedForeground}
                          style={{ color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 6, padding: 8, textAlign: 'center' }}
                        />
                      </View>
                    ))}
                  </View>
                  {!manualRollIsValid && (
                    <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Use a whole-number d100 from 1–100 and three whole-number d10 results from 1–10.</Text>
                  )}
                </View>
              )}
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>MECHANIC</Text>
              {mechanics.length === 0 ? (
                <Text style={{ fontSize: 11, color: colors.destructive }}>No active characters are available to make a Repair check.</Text>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {mechanics.map(mechanic => {
                    const active = mechanic.id === selectedMechanicId;
                    return (
                      <TouchableOpacity
                        key={mechanic.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        onPress={() => setSelectedMechanicId(mechanic.id)}
                        style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary : colors.secondary }}
                      >
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: active ? colors.primaryForeground : colors.foreground }}>
                          {mechanic.name} · {Math.max(0, Math.min(100, Math.floor(mechanic.repairSkill)))}%
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>VEHICLE SECTION</Text>
              <View style={{ gap: 6 }}>
                {systems.map(system => {
                  const repairable = systemCanBeRepaired(system);
                  const active = system.id === selectedSystemId;
                  const status = system.currentHp <= 0
                    ? 'DESTROYED · REPLACEMENT REQUIRED'
                    : repairable ? 'DAMAGED' : 'FULL HP';
                  return (
                    <TouchableOpacity
                      key={system.id}
                        testID={`vehicle-repair-system-${system.id}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active, disabled: !repairable }}
                      disabled={!repairable}
                      onPress={() => setSelectedSystemId(system.id)}
                      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 9, borderRadius: 6, borderWidth: 1, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '22' : colors.secondary, opacity: repairable ? 1 : 0.65 }}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{system.name}</Text>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: system.currentHp <= 0 ? colors.destructive : colors.mutedForeground }}>{status}</Text>
                      </View>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{system.currentHp}/{system.maxHp} HP</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {systems.length > 0 && !systems.some(systemCanBeRepaired) && (
              <Text style={{ fontSize: 10, color: colors.mutedForeground }}>No repairable sections remain. Destroyed sections must be replaced.</Text>
            )}

            <TouchableOpacity
              testID="vehicle-repair-roll"
              accessibilityRole="button"
              disabled={!selectedMechanic || !selectedSystem || !systemCanBeRepaired(selectedSystem) || (rollMode === 'manual' && !manualRollIsValid)}
              onPress={() => handleRepair()}
              style={{ paddingVertical: 11, alignItems: 'center', borderRadius: 7, backgroundColor: colors.primary, opacity: selectedMechanic && selectedSystem && systemCanBeRepaired(selectedSystem) && (rollMode !== 'manual' || manualRollIsValid) ? 1 : 0.45 }}
            >
              <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 1 }}>
                {rollMode === 'manual' ? 'SAVE TABLE ROLL' : 'ROLL REPAIR'}
              </Text>
            </TouchableOpacity>
            {availableRepairTools.length > 0 && (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.8 }}>
                  CARRIED TOOLS · AUTOMATIC REPAIR SUCCESS
                </Text>
                {availableRepairTools.map(tool => {
                  const carried = selectedMechanic?.inventoryItems?.find(item => item.category === 'tool' && item.itemId === tool.id);
                  const usesPerItem = tool.behavior.kind === 'automaticSuccess' ? tool.behavior.usesPerItem : null;
                  const remaining = usesPerItem === null
                    ? null
                    : carried?.toolUsesRemaining ?? (carried?.quantity ?? 0) * usesPerItem;
                  return (
                    <TouchableOpacity
                      key={tool.id}
                      testID={`vehicle-repair-use-tool-${tool.id}`}
                      accessibilityRole="button"
                      onPress={() => handleRepair(tool)}
                      style={{ paddingVertical: 9, paddingHorizontal: 10, borderRadius: 7, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '12' }}
                    >
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                        USE {tool.name.toUpperCase()} · AUTO SUCCESS{remaining === null ? '' : ` · ${remaining} USES`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {latestAttempt && (
              <View testID="vehicle-repair-result" style={{ padding: 10, borderRadius: 7, borderWidth: 1, borderColor: latestAttempt.succeeded ? colors.primary : colors.destructive, backgroundColor: colors.secondary, gap: 3 }}>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: latestAttempt.succeeded ? colors.primary : colors.destructive }}>
                  {latestAttempt.succeeded ? 'SUCCESS' : 'FAILED'} · {latestAttempt.systemName}
                </Text>
                <Text style={{ fontSize: 11, color: colors.foreground }}>
                  {latestAttempt.automaticSuccess
                    ? `Automatic success${latestAttempt.automaticSuccessToolName ? ` via ${latestAttempt.automaticSuccessToolName}` : ''}`
                    : `Repair check: ${latestAttempt.checkRoll} vs ${latestAttempt.repairSkill}%`}
                </Text>
                {latestAttempt.succeeded ? (
                  <Text style={{ fontSize: 11, color: colors.foreground }}>
                    <Text>3d10:</Text> {latestAttempt.repairDice.join(' + ')} = {latestAttempt.rolledRepairHp} · <Text>HP restored:</Text> {latestAttempt.restoredHp}
                  </Text>
                ) : (
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>No HP restored.</Text>
                )}
              </View>
            )}

            {(vehicle?.repairHistory?.length ?? 0) > 0 && (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>REPAIR HISTORY</Text>
                {[...(vehicle?.repairHistory ?? [])].reverse().slice(0, 8).map(record => (
                  <View key={record.id} testID={`vehicle-repair-history-${record.id}`} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.secondary }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: record.succeeded ? colors.primary : colors.destructive }}>
                      {record.succeeded ? 'SUCCESS' : 'FAILED'} · {record.systemName} · {record.mechanicName}
                    </Text>
                    <Text style={{ fontSize: 10, color: colors.foreground }}>
                      {record.automaticSuccess
                        ? `Automatic success${record.automaticSuccessToolName ? ` via ${record.automaticSuccessToolName}` : ''}`
                        : `Repair check: ${record.checkRoll} vs ${record.repairSkill}%`}
                    </Text>
                    {record.succeeded ? (
                      <Text style={{ fontSize: 10, color: colors.foreground }}>
                        <Text>3d10:</Text> {record.repairDice.join(' + ')} = {record.rolledRepairHp} · <Text>HP restored:</Text> {record.restoredHp}
                      </Text>
                    ) : (
                      <Text style={{ fontSize: 10, color: colors.mutedForeground }}>No HP restored.</Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </ScrollView>

          <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity onPress={onClose} style={{ alignItems: 'center', paddingVertical: 8, borderRadius: 6, backgroundColor: colors.secondary }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>CLOSE</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
