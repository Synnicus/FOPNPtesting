import React, { useState } from 'react';
import { View } from 'react-native';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import type { CharacterSkills, CustomPerkDefinition, SPECIALStats } from '@/context/types';
import { useColors } from '@/hooks/useColors';
import {
  PERK_TEMPLATES,
  PERK_TRIGGER_OPTIONS,
  readableSkillName,
  updatePerkSkillMinimum,
  type PerkTemplate,
  type PerkTrigger,
} from '@/data/customPerkBuilder';

type Requirements = NonNullable<CustomPerkDefinition['requirements']>;

const STAT_KEYS: (keyof SPECIALStats)[] = [
  'strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck',
];

function Chip({ label, selected, onPress, testID }: {
  label: string; selected: boolean; onPress: () => void; testID?: string;
}) {
  const colors = useColors();
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        borderWidth: 1, borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? `${colors.primary}22` : 'transparent',
        paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, marginRight: 6, marginBottom: 6,
      }}
    >
      <Text style={{ color: selected ? colors.primary : colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

/** Numbered, bordered section used for Requirements / Trigger / Effects. */
export function PerkSection({ step, title, subtitle, children, testID }: {
  step: number; title: string; subtitle: string; children: React.ReactNode; testID?: string;
}) {
  const colors = useColors();
  return (
    <View
      testID={testID}
      style={{
        borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
        padding: 10, marginTop: 10, marginBottom: 4, backgroundColor: `${colors.primary}06`,
      }}
    >
      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>
        {step} · {title}
      </Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 2, marginBottom: 10, lineHeight: 14 }}>
        {subtitle}
      </Text>
      {children}
    </View>
  );
}

/** Terminal-styled live read-out of the perk as currently configured. */
export function PerkSummaryCard({ name, summary }: { name: string; summary: string }) {
  const colors = useColors();
  return (
    <View
      testID="custom-perk-summary"
      style={{
        borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius,
        backgroundColor: `${colors.primary}12`, padding: 10, marginBottom: 6,
      }}
    >
      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.5 }}>
        ATOMIC TERMINAL SUMMARY{name.trim() ? ` · ${name.trim().toUpperCase()}` : ''}
      </Text>
      <Text testID="custom-perk-summary-text" style={{ color: colors.foreground, fontSize: 12, lineHeight: 18, marginTop: 5 }}>
        {summary}
      </Text>
    </View>
  );
}

export function PerkTemplateChips({ onSelect }: { onSelect: (template: PerkTemplate) => void }) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 5 }}>
        QUICK START — TAP A PRESET, THEN TWEAK IT
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {PERK_TEMPLATES.map(template => (
          <TouchableOpacity
            key={template.id}
            testID={`custom-perk-quickstart-${template.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Start from ${template.label} preset`}
            onPress={() => onSelect(template)}
            style={{
              borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
              paddingHorizontal: 9, paddingVertical: 7, marginRight: 6, marginBottom: 6, maxWidth: 190,
            }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>{template.label}</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 2 }}>{template.blurb}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

export function PerkTriggerSelector({ trigger, onChange }: {
  trigger: PerkTrigger; onChange: (trigger: PerkTrigger) => void;
}) {
  const colors = useColors();
  const active = PERK_TRIGGER_OPTIONS.find(option => option.id === trigger);
  return (
    <View style={{ marginBottom: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {PERK_TRIGGER_OPTIONS.map(option => (
          <Chip
            key={option.id}
            testID={`custom-perk-trigger-${option.id}`}
            label={option.label}
            selected={trigger === option.id}
            onPress={() => onChange(option.id)}
          />
        ))}
      </View>
      {!!active && (
        <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 14 }}>{active.hint}</Text>
      )}
    </View>
  );
}

/** Two explicit cards used when more than one trigger group is selected. */
export function PerkMatchModeCards({ mode, onChange, groupCount }: {
  mode: 'all' | 'any'; onChange: (mode: 'all' | 'any') => void; groupCount: number;
}) {
  const colors = useColors();
  const cards: { id: 'all' | 'any'; title: string; body: string }[] = [
    { id: 'all', title: 'MATCH ALL CONDITIONS', body: `All ${groupCount} selected condition groups must be true at the same time.` },
    { id: 'any', title: 'MATCH ANY CONDITION', body: `The perk applies when at least one of the ${groupCount} selected groups is true.` },
  ];
  return (
    <View testID="custom-perk-match-mode" style={{ marginBottom: 8 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 5 }}>
        HOW SHOULD THE SELECTED CONDITIONS COMBINE?
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {cards.map(card => {
          const selected = mode === card.id;
          return (
            <TouchableOpacity
              key={card.id}
              testID={`custom-perk-match-${card.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(card.id)}
              style={{
                flex: 1, borderWidth: 1, borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? `${colors.primary}22` : 'transparent',
                borderRadius: colors.radius, padding: 8,
              }}
            >
              <Text style={{ color: selected ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                {card.title}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3, lineHeight: 13 }}>{card.body}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 4 }}>
        Inside one group, any picked value is enough (e.g. Pistol or Rifle).
      </Text>
    </View>
  );
}

/** SPECIAL and skill minimums for acquiring the perk. */
export function PerkRequirementsEditor({ requirements, onChange, skills }: {
  requirements: CustomPerkDefinition['requirements'];
  onChange: (next: CustomPerkDefinition['requirements']) => void;
  skills: readonly (keyof CharacterSkills)[];
}) {
  const colors = useColors();
  const [skill, setSkill] = useState<keyof CharacterSkills>(skills[0]);
  const [skillValue, setSkillValue] = useState('50');
  const stats = requirements?.stats ?? {};
  const skillMins = requirements?.skills ?? {};

  const commit = (nextStats: Requirements['stats'], nextSkills: Requirements['skills']) => {
    const cleanStats = Object.fromEntries(
      Object.entries(nextStats ?? {}).filter(([, value]) => typeof value === 'number'));
    const cleanSkills = Object.fromEntries(
      Object.entries(nextSkills ?? {}).filter(([, value]) => typeof value === 'number'
        && Number.isFinite(value) && value > 0));
    onChange(Object.keys(cleanStats).length || Object.keys(cleanSkills).length
      ? { stats: cleanStats as Requirements['stats'], skills: cleanSkills as Requirements['skills'] }
      : undefined);
  };
  const setStat = (key: keyof SPECIALStats, text: string) => {
    const next = { ...stats };
    const parsed = Math.floor(Number(text));
    if (text.trim() === '' || !Number.isFinite(parsed) || parsed < 1) delete next[key];
    else next[key] = Math.min(10, parsed);
    commit(next, skillMins);
  };

  return (
    <View testID="custom-perk-requirements-editor" style={{ marginBottom: 6 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 5 }}>
        S.P.E.C.I.A.L. MINIMUMS (BLANK = NONE)
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 }}>
        {STAT_KEYS.map(key => (
          <View key={key} style={{ width: '25%', paddingRight: 6, marginBottom: 6 }}>
            <Text style={{ color: colors.foreground, fontSize: 9, marginBottom: 2 }}>
              {key.slice(0, 3).toUpperCase()}
            </Text>
            <TextInput
              testID={`custom-perk-req-stat-${key}`}
              value={stats[key] === undefined ? '' : String(stats[key])}
              onChangeText={text => setStat(key, text)}
              keyboardType="number-pad"
              placeholder="–"
              placeholderTextColor={colors.mutedForeground}
              style={{
                borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
                paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground,
                backgroundColor: colors.background,
              }}
            />
          </View>
        ))}
      </View>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 5 }}>
        SKILL MINIMUMS
      </Text>
      {Object.entries(skillMins).map(([key, value]) => (
        <View key={key} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 3 }}>
          <Text style={{ color: colors.foreground, fontSize: 11, flex: 1 }}>
            {readableSkillName(key)} {value as number}%+
          </Text>
          <TouchableOpacity
            testID={`custom-perk-req-skill-remove-${key}`}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${readableSkillName(key)} requirement`}
            onPress={() => {
              const next = { ...skillMins } as Record<string, number | undefined>;
              delete next[key];
              commit(stats, next as Requirements['skills']);
            }}
          >
            <Text style={{ color: colors.destructive, fontSize: 16, paddingHorizontal: 8 }}>×</Text>
          </TouchableOpacity>
        </View>
      ))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
        {skills.map(item => (
          <Chip key={item} label={readableSkillName(item)} selected={skill === item} onPress={() => setSkill(item)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextInput
          testID="custom-perk-req-skill-value"
          value={skillValue}
          onChangeText={setSkillValue}
          keyboardType="number-pad"
          placeholderTextColor={colors.mutedForeground}
          style={{
            width: 70, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
            paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground,
            backgroundColor: colors.background, marginRight: 8,
          }}
        />
        <TouchableOpacity
          testID="custom-perk-req-skill-add"
          accessibilityRole="button"
          onPress={() => {
            const next = updatePerkSkillMinimum(skillMins, skill, skillValue);
            if (!next) return;
            commit(stats, next);
          }}
          style={{
            borderWidth: 1, borderColor: colors.primary, borderRadius: 6,
            paddingHorizontal: 10, paddingVertical: 7, backgroundColor: `${colors.primary}16`,
          }}
        >
          <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold' }}>
            + REQUIRE {readableSkillName(skill).toUpperCase()}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Weapon-type shortcuts that toggle the matching weapon tag. */
export const ATTACK_TYPE_SHORTCUTS: { label: string; tag: string }[] = [
  { label: 'RANGED', tag: 'ranged' },
  { label: 'MELEE', tag: 'melee-weapons' },
  { label: 'UNARMED', tag: 'unarmed' },
  { label: 'EXPLOSIVE', tag: 'explosive' },
];

export function AttackTypeChips({ selectedTags, onToggle }: {
  selectedTags: readonly string[]; onToggle: (tag: string) => void;
}) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 6 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 5 }}>
        ATTACK TYPE (ANY PICKED)
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {ATTACK_TYPE_SHORTCUTS.map(item => (
          <Chip
            key={item.tag}
            testID={`custom-perk-attack-type-${item.tag}`}
            label={item.label}
            selected={selectedTags.includes(item.tag)}
            onPress={() => onToggle(item.tag)}
          />
        ))}
      </View>
    </View>
  );
}
