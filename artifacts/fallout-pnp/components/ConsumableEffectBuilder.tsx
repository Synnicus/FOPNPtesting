import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import type {
  ConsumableDuration,
  ConsumableMechanics,
  ConsumableModTarget,
  ConsumableStage,
  ConsumableStatModifier,
  ConsumableCategory,
} from '@/context/types';
import {
  CONSUMABLE_TEMPLATES,
  DURATION_UNITS,
  allConsumableTargets,
  consumableTargetLabel,
  describeConsumableMechanics,
} from '@/data/customConsumableEffects';

type Colors = ReturnType<typeof useColors>;

const emptyStage = (label: string): ConsumableStage => ({ label, modifiers: [], duration: { amount: 1, unit: 'hours' } });
const parseInt0 = (text: string) => { const n = Number.parseInt(text, 10); return Number.isFinite(n) ? n : 0; };

function Label({ children, colors }: { children: string; colors: Colors }) {
  return <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{children}</Text>;
}
function Chip({ label, active, onPress, colors, testID }: { label: string; active: boolean; onPress: () => void; colors: Colors; testID?: string }) {
  return (
    <TouchableOpacity testID={testID} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: active ? colors.primary : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}>
      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: active ? colors.primaryForeground : colors.mutedForeground }}>{label}</Text>
    </TouchableOpacity>
  );
}
function NumberField({ value, onChange, colors, testID, width = 64 }: { value: number; onChange: (v: number) => void; colors: Colors; testID?: string; width?: number }) {
  return (
    <TextInput testID={testID} keyboardType="numbers-and-punctuation" value={String(value)} onChangeText={text => onChange(text === '-' ? 0 : parseInt0(text))}
      style={{ width, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 8, color: colors.foreground, textAlign: 'center' }} />
  );
}
function Card({ title, colors, children }: { title: string; colors: Colors; children: React.ReactNode }) {
  return (
    <View style={{ gap: 9, padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.2 }}>{title}</Text>
      {children}
    </View>
  );
}

function DurationEditor({ duration, onChange, colors, testID }: { duration: ConsumableDuration; onChange: (d: ConsumableDuration) => void; colors: Colors; testID: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <NumberField testID={`${testID}-amount`} value={duration.amount} colors={colors} onChange={amount => onChange({ ...duration, amount: Math.max(0, amount) })} />
      {DURATION_UNITS.map(unit => (
        <Chip key={unit} testID={`${testID}-${unit}`} label={unit.toUpperCase()} active={duration.unit === unit} colors={colors} onPress={() => onChange({ ...duration, unit })} />
      ))}
    </View>
  );
}

function TargetPicker({ value, onChange, colors }: { value: ConsumableModTarget; onChange: (t: ConsumableModTarget) => void; colors: Colors }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 120 }}>
      <TouchableOpacity accessibilityRole="button" onPress={() => setOpen(v => !v)}
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 9 }}>
        <Text style={{ color: colors.foreground, fontSize: 12 }}>{consumableTargetLabel(value)}</Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.mutedForeground} />
      </TouchableOpacity>
      {open && (
        <ScrollView nestedScrollEnabled style={{ maxHeight: 180, marginTop: 4, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.card }}>
          {allConsumableTargets().map(target => (
            <TouchableOpacity key={target} onPress={() => { onChange(target); setOpen(false); }} style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
              <Text style={{ fontSize: 12, color: target === value ? colors.primary : colors.foreground }}>{consumableTargetLabel(target)}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function ModifierRows({ rows, onChange, colors, testID, addLabel }: { rows: ConsumableStatModifier[]; onChange: (rows: ConsumableStatModifier[]) => void; colors: Colors; testID: string; addLabel: string }) {
  return (
    <View style={{ gap: 7 }}>
      {rows.map((row, index) => (
        <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
          <TargetPicker value={row.target} colors={colors} onChange={target => onChange(rows.map((r, i) => i === index ? { ...r, target } : r))} />
          <NumberField testID={`${testID}-value-${index}`} value={row.value} colors={colors} onChange={value => onChange(rows.map((r, i) => i === index ? { ...r, value } : r))} />
          <TouchableOpacity accessibilityLabel="Remove modifier" onPress={() => onChange(rows.filter((_, i) => i !== index))} style={{ padding: 9 }}>
            <Feather name="x" size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>
      ))}
      <TouchableOpacity testID={`${testID}-add`} accessibilityRole="button" onPress={() => onChange([...rows, { target: 'strength', value: 1 }])}
        style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '88' }}>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>{addLabel}</Text>
      </TouchableOpacity>
    </View>
  );
}

function StageEditor({ title, stage, onChange, colors, testID }: { title: string; stage: ConsumableStage | undefined; onChange: (s: ConsumableStage | undefined) => void; colors: Colors; testID: string }) {
  return (
    <Card title={title} colors={colors}>
      {!stage ? (
        <Chip testID={`${testID}-enable`} label="ENABLE STAGE" active={false} colors={colors} onPress={() => onChange(emptyStage(title.startsWith('STAGE 1') ? 'Peak' : 'Crash'))} />
      ) : (
        <>
          <Label colors={colors}>LABEL</Label>
          <TextInput value={stage.label ?? ''} maxLength={60} onChangeText={label => onChange({ ...stage, label })}
            style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 9, color: colors.foreground }} />
          <Label colors={colors}>DURATION</Label>
          <DurationEditor testID={`${testID}-duration`} duration={stage.duration} colors={colors} onChange={duration => onChange({ ...stage, duration })} />
          <Label colors={colors}>STAT MODIFIERS</Label>
          <ModifierRows testID={`${testID}-mod`} addLabel="+ ADD STAT MODIFIER" rows={stage.modifiers} colors={colors} onChange={modifiers => onChange({ ...stage, modifiers })} />
          <TouchableOpacity onPress={() => onChange(undefined)} style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive }}>REMOVE STAGE</Text>
          </TouchableOpacity>
        </>
      )}
    </Card>
  );
}

export function ConsumableEffectBuilder({ mechanics, onChange, onTemplate, colors }: {
  mechanics: ConsumableMechanics;
  onChange: (next: ConsumableMechanics) => void;
  onTemplate: (category: ConsumableCategory, mechanics: ConsumableMechanics) => void;
  colors: Colors;
}) {
  const instant = mechanics.instant ?? {};
  const setInstant = (patch: Partial<NonNullable<ConsumableMechanics['instant']>>) => onChange({ ...mechanics, instant: { ...instant, ...patch } });
  const dice = instant.hpDice;
  const addiction = mechanics.addiction ?? { addictive: false, chance: 0, recovery: { amount: 24, unit: 'hours' as const }, withdrawal: [] };
  const setAddiction = (patch: Partial<typeof addiction>) => onChange({ ...mechanics, addiction: { ...addiction, ...patch } });
  const summary = describeConsumableMechanics(mechanics);

  return (
    <View style={{ gap: 12 }}>
      <Card title="STARTER TEMPLATES" colors={colors}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          {CONSUMABLE_TEMPLATES.map(template => (
            <Chip key={template.id} testID={`custom-consumable-template-${template.id}`} label={template.label.toUpperCase()} active={false} colors={colors}
              onPress={() => onTemplate(template.category, JSON.parse(JSON.stringify(template.mechanics)) as ConsumableMechanics)} />
          ))}
        </View>
      </Card>

      <Card title="INSTANT EFFECTS" colors={colors}>
        <Label colors={colors}>HP RESTORED (DICE)</Label>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <NumberField testID="custom-consumable-hp-dice-count" value={dice?.count ?? 0} colors={colors} width={52}
            onChange={count => setInstant({ hpDice: count > 0 ? { count: Math.min(20, count), sides: dice?.sides ?? 10, bonus: dice?.bonus } : undefined })} />
          <Text style={{ color: colors.mutedForeground }}>d</Text>
          <NumberField testID="custom-consumable-hp-dice-sides" value={dice?.sides ?? 10} colors={colors} width={52}
            onChange={sides => dice && setInstant({ hpDice: { ...dice, sides: Math.max(2, Math.min(100, sides)) } })} />
          <Text style={{ color: colors.mutedForeground }}>+</Text>
          <NumberField testID="custom-consumable-hp-dice-bonus" value={dice?.bonus ?? 0} colors={colors} width={52}
            onChange={bonus => dice && setInstant({ hpDice: { ...dice, bonus } })} />
        </View>
        {([
          ['hpFlat', 'HP (FLAT, NEGATIVE HARMS)'],
          ['radiation', 'RADIATION (+ ADD / − REMOVE)'],
          ['poison', 'POISON (+ INFLICT / − CURE)'],
          ['ap', 'ACTION POINTS'],
        ] as const).map(([key, label]) => (
          <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Label colors={colors}>{label}</Label>
            <NumberField testID={`custom-consumable-instant-${key}`} value={instant[key] ?? 0} colors={colors} onChange={value => setInstant({ [key]: value || undefined })} />
          </View>
        ))}
      </Card>

      <StageEditor testID="custom-consumable-peak" title="STAGE 1 · PEAK" stage={mechanics.peak} colors={colors} onChange={peak => onChange({ ...mechanics, peak })} />
      <StageEditor testID="custom-consumable-crash" title="STAGE 2 · CRASH / HANGOVER" stage={mechanics.crash} colors={colors} onChange={crash => onChange({ ...mechanics, crash })} />

      <Card title="ALCOHOL / DRUNKENNESS" colors={colors}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          <Chip testID="custom-consumable-drunk" label={mechanics.drunk ? 'APPLIES DRUNK: ON' : 'APPLIES DRUNK: OFF'} active={!!mechanics.drunk} colors={colors} onPress={() => onChange({ ...mechanics, drunk: !mechanics.drunk })} />
          <Chip testID="custom-consumable-drunk-preset" label="PRESET: PER −1, CHA +1, AGI −1" active={false} colors={colors}
            onPress={() => onChange({
              ...mechanics, drunk: true,
              peak: { label: 'Drunk', duration: mechanics.peak?.duration ?? { amount: 1, unit: 'hours' },
                modifiers: [{ target: 'perception', value: -1 }, { target: 'charisma', value: 1 }, { target: 'agility', value: -1 }] },
            })} />
        </View>
      </Card>

      <Card title="ADDICTION" colors={colors}>
        <Chip testID="custom-consumable-addictive" label={addiction.addictive ? 'ADDICTIVE: ON' : 'ADDICTIVE: OFF'} active={addiction.addictive} colors={colors}
          onPress={() => setAddiction({ addictive: !addiction.addictive, chance: addiction.addictive ? addiction.chance : Math.max(addiction.chance, 20) })} />
        {addiction.addictive && (
          <>
            <Label colors={colors}>ADDICTION CHANCE (%)</Label>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {[-10, -5].map(step => <Chip key={step} label={String(step)} active={false} colors={colors} onPress={() => setAddiction({ chance: Math.max(0, addiction.chance + step) })} />)}
              <NumberField testID="custom-consumable-addiction-chance" value={addiction.chance} colors={colors} onChange={chance => setAddiction({ chance: Math.max(0, Math.min(100, chance)) })} />
              {[5, 10].map(step => <Chip key={step} label={`+${step}`} active={false} colors={colors} onPress={() => setAddiction({ chance: Math.min(100, addiction.chance + step) })} />)}
            </View>
            <Label colors={colors}>RECOVERY TIME (TO CURE ADDICTION)</Label>
            <DurationEditor testID="custom-consumable-recovery" duration={addiction.recovery} colors={colors} onChange={recovery => setAddiction({ recovery })} />
            <Label colors={colors}>WITHDRAWAL PENALTIES</Label>
            <ModifierRows testID="custom-consumable-withdrawal" addLabel="+ ADD WITHDRAWAL PENALTY" rows={addiction.withdrawal} colors={colors} onChange={withdrawal => setAddiction({ withdrawal })} />
            <Text style={{ fontSize: 10, lineHeight: 14, color: colors.mutedForeground }}>
              SPECIAL penalties apply automatically during withdrawal. Other targets are recorded in the combat log for the GM to track.
            </Text>
          </>
        )}
      </Card>

      <Card title="WHAT THIS DOES" colors={colors}>
        <View testID="custom-consumable-summary" style={{ gap: 4 }}>
          {summary.length ? summary.map((line, i) => <Text key={i} style={{ fontSize: 12, color: colors.foreground }}>• {line}</Text>)
            : <Text style={{ fontSize: 12, color: colors.mutedForeground }}>No automated effects. Use the notes field for GM-adjudicated text.</Text>}
        </View>
      </Card>
    </View>
  );
}
