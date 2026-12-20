import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LocalizedAlert as Alert,
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import { SelectableTagMenu } from '@/components/SelectableTagMenu';
import type {
  CampaignChemTag,
  CampaignRuleTag,
  CampaignStatusDefinition,
  Character,
  CustomPerkCategory,
  CustomPerkDefinition,
  CustomRuleCondition,
  CustomRuleEffect,
  CustomRuleEffectKind,
  CustomWeaponMod,
  DamageType,
  RuleAttackMode,
  SkillType,
} from '@/context/types';
import { PERKS, type Perk } from '@/data/perks';
import { getChemProfileChoices } from '@/data/chems';
import { findBuiltInConditionNameConflict } from '@/data/conditions';
import { getBuiltInRaceTagId, getSelectableRaceTags } from '@/data/races';
import { TRAITS } from '@/data/traits';
import {
  BUILT_IN_RULE_TAGS,
  getSelectableArmorTags,
  getSelectableChemTags,
  getSelectablePerkStatuses,
  getSelectableWeaponTags,
  getCampaignRuleTagDisplayLabel,
  getCampaignRuleTagUsageItems,
  getUniqueCampaignRuleTagId,
  customPerkHasConditionGroup,
  archiveCustomPerkDefinition,
  restoreCustomPerkDefinition,
  normalizeRuleTag,
  snapshotSelectedRuleTagLabels,
  convertBuiltInPerkCombatEffects,
  getCampaignStatusReferencingPerks,
  type CustomPerkConditionGroup,
} from '@/data/customRules';
import { useColors } from '@/hooks/useColors';
import { translateText } from '@/data/localization';
import {
  AttackTypeChips,
  PerkMatchModeCards,
  PerkRequirementsEditor,
  PerkSection,
  PerkSummaryCard,
  PerkTemplateChips,
  PerkTriggerSelector,
} from '@/components/CustomPerkBuilder';
import {
  countConditionGroups,
  describeCustomRuleEffect,
  detectPerkTrigger,
  effectUnit,
  scopeConditionsToTrigger,
  summarizeCustomPerk,
  type PerkTemplate,
  type PerkTrigger,
} from '@/data/customPerkBuilder';

type Section = 'mods' | 'perks' | 'statuses' | 'tags' | 'chems' | 'campaign-tags';

const MOD_EFFECTS: { kind: CustomRuleEffectKind; label: string }[] = [
  { kind: 'toHit', label: 'To-hit' },
  { kind: 'damage', label: 'Typed damage' },
  { kind: 'radiationExposure', label: 'Radiation damage' },
  { kind: 'range', label: 'Range (squares)' },
  { kind: 'attackApDiscount', label: 'Attack AP discount' },
  { kind: 'reloadAp', label: 'Reload AP cost' },
  { kind: 'magazineMultiplier', label: 'Magazine multiplier' },
  { kind: 'ignoreDT', label: 'Ignore DT' },
];
const PERK_EFFECTS: { kind: CustomRuleEffectKind; label: string }[] = [
  ...MOD_EFFECTS.slice(0, 5),
  { kind: 'criticalChance', label: 'Critical chance bonus (%)' },
  { kind: 'criticalDamageMultiplier', label: 'Critical damage multiplier' },
  { kind: 'criticalOnLuckRoll', label: 'Critical on successful Luck roll' },
  { kind: 'automaticCritical', label: 'Always critical on a qualifying hit' },
  { kind: 'skillBonus', label: 'Skill bonus' },
  { kind: 'armorClass', label: 'Armor class' },
  { kind: 'damageResistance', label: 'Damage resistance' },
  { kind: 'radiationResistance', label: 'Radiation resistance' },
  { kind: 'poisonResistance', label: 'Poison resistance' },
  { kind: 'ignoreDT', label: 'Ignore DT' },
  { kind: 'specialBonus', label: 'SPECIAL bonus' },
  { kind: 'maxAP', label: 'Max Action Points' },
  { kind: 'maxHP', label: 'Max HP' },
];
const DAMAGE_TYPES: DamageType[] = ['normal', 'laser', 'fire', 'plasma', 'explosion'];
const ATTACK_MODES: RuleAttackMode[] = ['single', 'targeted', 'burst'];
const SKILLS: SkillType[] = [
  'smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed', 'throwing',
  'firstAid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair',
  'speech', 'barter', 'gambling', 'outdoorsman', 'pilot',
];
const SPECIALS = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'] as const;
const PERK_CATEGORIES: CustomPerkCategory[] = ['combat', 'defense', 'utility', 'social', 'survival', 'racial'];
const PERK_CONDITION_FILTERS: { id: CustomPerkConditionGroup; label: string }[] = [
  { id: 'all', label: 'All conditions' },
  { id: 'eligibility', label: 'Race eligibility' },
  { id: 'weapon', label: 'Attacker weapon' },
  { id: 'armor', label: 'Attacker armor' },
  { id: 'attacker-race', label: 'Attacker race' },
  { id: 'attacker-trait', label: 'Attacker trait' },
  { id: 'attacker-status', label: 'Attacker status' },
  { id: 'hp', label: 'HP threshold' },
  { id: 'attack-mode', label: 'Attack mode' },
  { id: 'defender-race', label: 'Defender race' },
  { id: 'defender-trait', label: 'Defender trait' },
  { id: 'defender-weapon', label: 'Defender weapon' },
  { id: 'defender-armor', label: 'Defender armor' },
  { id: 'defender-status', label: 'Defender status' },
  { id: 'defender-chem', label: 'Defender chem tags' },
];
const id = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const csv = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);

function Field({ label, value, onChangeText, placeholder, multiline = false, keyboardType, testID }: {
  label: string; value: string; onChangeText: (value: string) => void; placeholder?: string;
  multiline?: boolean; keyboardType?: 'default' | 'number-pad' | 'decimal-pad'; testID?: string;
}) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 4 }}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        multiline={multiline}
        keyboardType={keyboardType}
        style={{
          borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
          paddingHorizontal: 10, paddingVertical: 9, color: colors.foreground,
          backgroundColor: colors.background, minHeight: multiline ? 62 : 38,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
    </View>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        borderWidth: 1, borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? `${colors.primary}22` : 'transparent',
        paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, marginRight: 6, marginBottom: 6,
      }}
    >
      <Text style={{ color: selected ? colors.primary : colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{label}</Text>
    </TouchableOpacity>
  );
}

function SelectableConditionMenu({
  title, buttonLabel, testID, options, selectedIds, onToggle,
}: {
  title: string;
  buttonLabel: string;
  testID: string;
  options: readonly { id: string; label: string }[];
  selectedIds: readonly string[];
  onToggle: (id: string) => void;
}) {
  const colors = useColors();
  const [expanded, setExpanded] = useState(false);
  const selected = new Set(selectedIds);
  const visibleOptions = [
    ...options,
    ...selectedIds
      .filter(id => !options.some(option => option.id === id))
      .map(id => ({ id, label: id })),
  ];

  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 4 }}>{title}</Text>
      <TouchableOpacity
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}
        style={{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
          borderWidth: 1, borderColor: expanded ? colors.primary : colors.border,
          borderRadius: colors.radius, paddingHorizontal: 10, paddingVertical: 9,
          backgroundColor: colors.background,
        }}
      >
        <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5 }}>{buttonLabel}</Text>
        <Text style={{ color: colors.primary, marginLeft: 8 }}>{expanded ? '−' : '+'}</Text>
      </TouchableOpacity>
      {selectedIds.length > 0 && (
        <View
          testID={`${testID}-selected`}
          style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}
        >
          {selectedIds.map((selectedId, index) => (
            <React.Fragment key={selectedId}>
              {index > 0 && <Text style={{ color: colors.mutedForeground, fontSize: 10 }}> · </Text>}
              <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                {visibleOptions.find(option => option.id === selectedId)?.label ?? selectedId}
              </Text>
            </React.Fragment>
          ))}
        </View>
      )}
      {expanded && (
        <View style={{ marginTop: 7, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
          <ScrollView nestedScrollEnabled style={{ maxHeight: 190 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {visibleOptions.map(option => {
                const isSelected = selected.has(option.id);
                return (
                  <TouchableOpacity
                    key={option.id}
                    testID={`${testID}-option-${option.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => onToggle(option.id)}
                    style={{
                      borderWidth: 1, borderColor: isSelected ? colors.primary : colors.border,
                      backgroundColor: isSelected ? `${colors.primary}22` : 'transparent',
                      paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6,
                      marginRight: 6, marginBottom: 6,
                    }}
                  >
                    <Text style={{ color: isSelected ? colors.primary : colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function PanelButton({ label, onPress, destructive = false, testID }: {
  label: string; onPress: () => void; destructive?: boolean; testID?: string;
}) {
  const colors = useColors();
  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      style={{
        paddingHorizontal: 11, paddingVertical: 8, borderRadius: 6,
        borderWidth: 1, borderColor: destructive ? colors.destructive : colors.primary,
        backgroundColor: destructive ? `${colors.destructive}18` : `${colors.primary}16`,
        marginRight: 8, marginBottom: 8, alignSelf: 'flex-start',
      }}
    >
      <Text style={{ color: destructive ? colors.destructive : colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function EffectEditor({ available, effects, setEffects, scaleByRank = false, maxRanks = 1 }: {
  available: { kind: CustomRuleEffectKind; label: string }[];
  effects: CustomRuleEffect[];
  setEffects: (effects: CustomRuleEffect[]) => void;
  scaleByRank?: boolean;
  maxRanks?: number;
}) {
  const colors = useColors();
  const [operation, setOperation] = useState<'add' | 'subtract'>('add');
  const [kind, setKind] = useState<CustomRuleEffectKind>(available[0]?.kind ?? 'damage');
  const [value, setValue] = useState('1');
  const [diceCount, setDiceCount] = useState('0');
  const [dieSides, setDieSides] = useState('6');
  const [damageType, setDamageType] = useState<DamageType>('normal');
  const [skill, setSkill] = useState<SkillType>('smallGuns');
  const [special, setSpecial] = useState<(typeof SPECIALS)[number]>('strength');
  const [perRank, setPerRank] = useState(true);
  const [application, setApplication] = useState<'ongoing' | 'oneTime'>('ongoing');
  const supportsOneTime = kind === 'skillBonus' || kind === 'specialBonus';
  const isToggleEffect = kind === 'criticalOnLuckRoll' || kind === 'automaticCritical';
  const needsDamageType = kind === 'damage' || kind === 'damageResistance';
  const needsDice = kind === 'damage' || kind === 'radiationExposure';

  const addEffect = () => {
    const typed = Number(value);
    if (!Number.isFinite(typed)) return;
    const numericValue = isToggleEffect || kind === 'magazineMultiplier' || kind === 'criticalDamageMultiplier'
      ? typed
      : operation === 'subtract' ? -Math.abs(typed) : typed;
    setEffects([...effects, {
      id: id('effect'),
      kind,
      value: numericValue,
      ...(needsDamageType ? { damageType } : {}),
      ...(needsDice ? {
        diceCount: Math.max(0, Number(diceCount) || 0),
        dieSides: Math.max(0, Number(dieSides) || 0),
      } : {}),
      ...(kind === 'skillBonus' ? { skill } : {}),
      ...(kind === 'specialBonus' ? { special } : {}),
      ...(scaleByRank ? { perRank } : {}),
      ...(scaleByRank && supportsOneTime ? { application } : {}),
    }]);
    setValue('1');
    setDiceCount('0');
    setApplication('ongoing');
  };

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 4 }}>
      <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1, marginBottom: 7 }}>AUTOMATIC EFFECTS</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 8 }}>
        {scaleByRank ? 'Effects are multiplied by rank unless you turn rank scaling off.' : 'These are direct adjustments; leave this empty for a description-only mod.'}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {available.map(option => <Choice key={option.kind} label={option.label} selected={kind === option.kind} onPress={() => setKind(option.kind)} />)}
      </View>
      {needsDamageType && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {DAMAGE_TYPES.map(type => <Choice key={type} label={type.toUpperCase()} selected={damageType === type} onPress={() => setDamageType(type)} />)}
        </View>
      )}
      {kind === 'skillBonus' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {SKILLS.map(item => <Choice key={item} label={item} selected={skill === item} onPress={() => setSkill(item)} />)}
        </View>
      )}
      {kind === 'specialBonus' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {SPECIALS.map(item => <Choice key={item} label={item.toUpperCase()} selected={special === item} onPress={() => setSpecial(item)} />)}
        </View>
      )}
      {!isToggleEffect && kind !== 'magazineMultiplier' && kind !== 'criticalDamageMultiplier' && (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginRight: 8, marginBottom: 6 }}>CHANGE</Text>
          <Choice label="+ ADD" selected={operation === 'add'} onPress={() => setOperation('add')} />
          <Choice label="− SUBTRACT" selected={operation === 'subtract'} onPress={() => setOperation('subtract')} />
        </View>
      )}
      {(kind === 'magazineMultiplier' || kind === 'criticalDamageMultiplier') && (
        <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 6 }}>× MULTIPLY: the value multiplies the existing number (1.5 = +50%).</Text>
      )}
      {isToggleEffect ? (
        <Choice
          label={`ENABLED: ${Number(value) > 0 ? 'YES' : 'NO'}`}
          selected={Number(value) > 0}
          onPress={() => setValue(Number(value) > 0 ? '0' : '1')}
        />
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field
              label={kind === 'attackApDiscount' ? 'AP DISCOUNT'
                : kind === 'reloadAp' ? 'RELOAD AP COST'
                  : kind === 'magazineMultiplier' ? 'CAPACITY MULTIPLIER (E.G. 1.5)'
                    : kind === 'criticalChance' ? 'CRITICAL CHANCE BONUS (%)'
                      : kind === 'criticalDamageMultiplier' ? 'DAMAGE MULTIPLIER (E.G. 1.5)'
                        : `VALUE (${effectUnit(kind).toUpperCase()})`}
              value={value}
              onChangeText={setValue}
              placeholder="0"
            />
          </View>
          {needsDice && <>
          <View style={{ flex: 1 }}><Field label="BONUS DICE" value={diceCount} onChangeText={setDiceCount} placeholder="0" /></View>
          <View style={{ flex: 1 }}><Field label="DIE SIDES" value={dieSides} onChangeText={setDieSides} placeholder="6" /></View>
          </>}
        </View>
      )}
      {scaleByRank && <Choice label={`SCALE BY RANK: ${perRank ? 'ON' : 'OFF'}`} selected={perRank} onPress={() => setPerRank(!perRank)} />}
      {scaleByRank && supportsOneTime && (
        <>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 5 }}>
            Ongoing modifiers apply while owned. One-time grants are added to the character and undone when the perk is removed.
          </Text>
          <Choice
            label={`APPLICATION: ${application === 'oneTime' ? 'ONE-TIME GRANT' : 'ONGOING MODIFIER'}`}
            selected={application === 'oneTime'}
            onPress={() => setApplication(application === 'oneTime' ? 'ongoing' : 'oneTime')}
          />
        </>
      )}
      <PanelButton label="ADD EFFECT" onPress={addEffect} />
      {effects.map(effect => (
        <View key={effect.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 5, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Text testID={`custom-perk-effect-row-${effect.id}`} style={{ color: colors.foreground, fontSize: 11, flex: 1 }}>
            {describeCustomRuleEffect(effect, scaleByRank ? maxRanks : 1)}
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{`  ·  ${available.find(option => option.kind === effect.kind)?.label ?? effect.kind}${effect.perRank === false ? ' · fixed' : ''}${(effect.kind === 'skillBonus' || effect.kind === 'specialBonus') && scaleByRank ? (effect.application === 'oneTime' ? ' · one-time grant' : ' · ongoing') : ''}`}</Text>
          </Text>
          <TouchableOpacity onPress={() => setEffects(effects.filter(item => item.id !== effect.id))}>
            <Text style={{ color: colors.destructive, paddingHorizontal: 8, fontSize: 16 }}>×</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}

function PerkTemplatePicker({
  visible, onClose, onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  onSelect: (perk: Perk) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const filteredPerks = PERKS
    .filter(perk => `${perk.name} ${perk.description} ${perk.category}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: colors.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}>
          <TouchableOpacity
            testID="custom-perk-template-picker-close"
            accessibilityRole="button"
            accessibilityLabel="Close perk templates"
            onPress={onClose}
            style={{ padding: 4, marginRight: 10 }}
          >
            <Feather name="x" size={22} color={colors.mutedForeground} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.5 }}>
              PERK TEMPLATES
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
              Select an existing perk to prefill a custom definition.
            </Text>
          </View>
          <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>{filteredPerks.length}</Text>
        </View>

        <View style={{ flex: 1, padding: 14, gap: 10 }}>
          <TextInput
            testID="custom-perk-template-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search existing perks"
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Search existing perks"
            style={{
              borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
              paddingHorizontal: 11, paddingVertical: 10, color: colors.foreground,
              backgroundColor: colors.card,
            }}
          />
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
            {filteredPerks.map(perk => (
              <TouchableOpacity
                key={perk.id}
                testID={`custom-perk-template-${perk.id}`}
                accessibilityRole="button"
                onPress={() => onSelect(perk)}
                style={{
                  borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
                  backgroundColor: colors.card, padding: 11, marginBottom: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ flex: 1, color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
                    {perk.name}
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 9, letterSpacing: 0.5 }}>
                    {perk.category.toUpperCase()}
                  </Text>
                </View>
                <Text style={{ color: colors.foreground, fontSize: 10, marginTop: 5, lineHeight: 15 }}>
                  {perk.description}
                </Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 5 }}>
                  LEVEL {perk.minLevel} · {perk.maxRanks} RANK(S)
                </Text>
              </TouchableOpacity>
            ))}
            {filteredPerks.length === 0 && (
              <Text style={{ color: colors.mutedForeground, fontSize: 11, textAlign: 'center', padding: 24 }}>
                No perks match this search.
              </Text>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export default function CustomRulesPanel({
  section, visible = false, onClose, onCustomPerkDeleted, draftCharacter,
}: {
  section: Section;
  visible?: boolean;
  onClose?: () => void;
  onCustomPerkDeleted?: (perkId: string, perkName: string) => void;
  draftCharacter?: Character | null;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    customWeapons, customArmor, customWeaponMods, customPerks, deletedCustomPerks,
    campaignRuleTags, campaignRuleTagUsage, saveCustomRules,
    customConsumables,
    customRaces, campaignRaceTags, characters, saveCampaignRaceTags,
    updateCharacter,
    campaignStatuses, campaignStatusUsage, saveCampaignStatuses, campaignChemTags, saveCampaignChemTags,
  } = useApp();
  const [campaignTagManagerTab, setCampaignTagManagerTab] = useState<'tags' | 'chems' | 'perks'>('tags');
  const [statusManagerPanelOverride, setStatusManagerPanelOverride] = useState<'perks' | null>(null);
  const tab = section === 'campaign-tags'
    ? campaignTagManagerTab
    : statusManagerPanelOverride ?? section;
  useEffect(() => {
    if (!visible) setStatusManagerPanelOverride(null);
  }, [visible]);
  const [editingModId, setEditingModId] = useState<string | null>(null);
  const [modName, setModName] = useState('');
  const [modDescription, setModDescription] = useState('');
  const [modAppliesToTags, setModAppliesToTags] = useState<string[]>([]);
  const [modAppliesToTagLabels, setModAppliesToTagLabels] = useState<Record<string, string>>({});
  const [modProgrammatic, setModProgrammatic] = useState(false);
  const [modEffects, setModEffects] = useState<CustomRuleEffect[]>([]);
  const [editingPerkId, setEditingPerkId] = useState<string | null>(null);
  const [perkName, setPerkName] = useState('');
  const [perkDescription, setPerkDescription] = useState('');
  const [perkCategory, setPerkCategory] = useState<CustomPerkCategory>('combat');
  const [perkLevel, setPerkLevel] = useState('1');
  const [perkMaxRanks, setPerkMaxRanks] = useState('1');
  const [perkProgrammatic, setPerkProgrammatic] = useState(true);
  const [perkWeaponTags, setPerkWeaponTags] = useState<string[]>([]);
  const [perkWeaponTagLabels, setPerkWeaponTagLabels] = useState<Record<string, string>>({});
  const [perkArmorTags, setPerkArmorTags] = useState<string[]>([]);
  const [perkArmorTagLabels, setPerkArmorTagLabels] = useState<Record<string, string>>({});
  const [perkRaceTags, setPerkRaceTags] = useState<string[]>([]);
  const [perkRequiredRaceTags, setPerkRequiredRaceTags] = useState<string[]>([]);
  const [perkExcludedRaceTags, setPerkExcludedRaceTags] = useState<string[]>([]);
  const [perkRequirements, setPerkRequirements] = useState<CustomPerkDefinition['requirements']>();
  const [perkTraits, setPerkTraits] = useState<string[]>([]);
  const [perkStatuses, setPerkStatuses] = useState<string[]>([]);
  const [perkHpBelowPercent, setPerkHpBelowPercent] = useState('');
  const [perkTrigger, setPerkTrigger] = useState<PerkTrigger>('always');
  const [perkMatchMode, setPerkMatchMode] = useState<'all' | 'any'>('all');
  const [perkModes, setPerkModes] = useState<RuleAttackMode[]>([]);
  const [perkDefenderRaceTags, setPerkDefenderRaceTags] = useState<string[]>([]);
  const [perkDefenderTraits, setPerkDefenderTraits] = useState<string[]>([]);
  const [perkDefenderWeaponTags, setPerkDefenderWeaponTags] = useState<string[]>([]);
  const [perkDefenderWeaponTagLabels, setPerkDefenderWeaponTagLabels] = useState<Record<string, string>>({});
  const [perkDefenderArmorTags, setPerkDefenderArmorTags] = useState<string[]>([]);
  const [perkDefenderArmorTagLabels, setPerkDefenderArmorTagLabels] = useState<Record<string, string>>({});
  const [perkDefenderStatuses, setPerkDefenderStatuses] = useState<string[]>([]);
  const [perkDefenderChemTags, setPerkDefenderChemTags] = useState<string[]>([]);
  const [perkDefenderChemTagLabels, setPerkDefenderChemTagLabels] = useState<Record<string, string>>({});
  const [savedPerkSearch, setSavedPerkSearch] = useState('');
  const [savedPerkConditionFilter, setSavedPerkConditionFilter] = useState<CustomPerkConditionGroup>('all');
  const [savedPerkFiltersExpanded, setSavedPerkFiltersExpanded] = useState(false);
  const [perkEffects, setPerkEffects] = useState<CustomRuleEffect[]>([]);
  const [perkTemplateUnsupportedEffects, setPerkTemplateUnsupportedEffects] = useState<string[]>([]);
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [statusName, setStatusName] = useState('');
  const [statusDescription, setStatusDescription] = useState('');
  const [editingChemTagId, setEditingChemTagId] = useState<string | null>(null);
  const [chemTagName, setChemTagName] = useState('');
  const [chemTagChemIds, setChemTagChemIds] = useState<string[]>([]);
  const [chemTagChemLabels, setChemTagChemLabels] = useState<Record<string, string>>({});
  const [chemTagError, setChemTagError] = useState('');
  const [editingRuleTagId, setEditingRuleTagId] = useState<string | null>(null);
  const [ruleTagLabel, setRuleTagLabel] = useState('');
  const [ruleTagError, setRuleTagError] = useState('');
  const [expandedRuleTagUsage, setExpandedRuleTagUsage] = useState<{
    tagId: string;
    category: 'weapons' | 'armor' | 'weaponMods' | 'perkConditions';
  } | null>(null);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const changeRules = (changes: Partial<{
    customWeaponMods: CustomWeaponMod[];
    customPerks: CustomPerkDefinition[];
    deletedCustomPerks: CustomPerkDefinition[];
    campaignRuleTags: CampaignRuleTag[];
  }>) => saveCustomRules({
    customWeaponMods: changes.customWeaponMods ?? customWeaponMods,
    customPerks: changes.customPerks ?? customPerks,
    deletedCustomPerks: changes.deletedCustomPerks ?? deletedCustomPerks,
    campaignRuleTags: changes.campaignRuleTags ?? campaignRuleTags,
  });

  const deleteCustomPerk = (perk: CustomPerkDefinition) => {
    const charactersById = new Map(characters.map(character => [character.id, character]));
    if (draftCharacter) charactersById.set(draftCharacter.id, draftCharacter);
    const owners = [...charactersById.values()]
      .filter(character => character.perks.some(owned => owned.perkId === perk.id));
    const removeDefinition = () => {
      owners.forEach(character => {
        const savedCharacter = characters.find(candidate => candidate.id === character.id);
        if (!savedCharacter) return;
        if (savedCharacter.perks.some(owned => owned.perkId === perk.id
          && !owned.customPerkNameSnapshot)) {
          updateCharacter({
            ...savedCharacter,
            perks: savedCharacter.perks.map(owned => owned.perkId === perk.id && !owned.customPerkNameSnapshot
              ? { ...owned, customPerkNameSnapshot: perk.name }
              : owned),
          });
        }
      });
      onCustomPerkDeleted?.(perk.id, perk.name);
      const archived = archiveCustomPerkDefinition(customPerks, deletedCustomPerks, perk.id);
      changeRules({
        customPerks: archived.definitions,
        deletedCustomPerks: archived.archivedDefinitions,
      });
    };
    if (owners.length === 0) {
      removeDefinition();
      return;
    }

    const characterList = owners.map(character => character.name).join(', ');
    const message = `${owners.length} character${owners.length === 1 ? '' : 's'} (${characterList}) currently own ${perk.name}. Deleting the definition removes it from future selection and stops its ongoing effects. Existing ranks and recorded one-time grants stay on those characters, and can still be refunded later. Continue?`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      void pipBoyDialog.confirm(translateText('Delete custom perk?'), translateText(message), { destructive: true }).then(confirmed => { if (confirmed) removeDefinition(); });
      return;
    }
    Alert.alert('Delete custom perk?', message, [
      { text: 'CANCEL', style: 'cancel' },
      { text: 'DELETE', style: 'destructive', onPress: removeDefinition },
    ]);
  };
  const restoreCustomPerk = (perk: CustomPerkDefinition) => {
    const restored = restoreCustomPerkDefinition(customPerks, deletedCustomPerks, perk.id);
    changeRules({
      customPerks: restored.definitions,
      deletedCustomPerks: restored.archivedDefinitions,
    });
  };

  const visibleModWeaponTags = getSelectableWeaponTags(campaignRuleTags, modAppliesToTags, modAppliesToTagLabels);
  const visiblePerkWeaponTags = getSelectableWeaponTags(campaignRuleTags, perkWeaponTags, perkWeaponTagLabels);
  const visiblePerkArmorTags = getSelectableArmorTags(campaignRuleTags, perkArmorTags, perkArmorTagLabels);
  const visiblePerkStatuses = getSelectablePerkStatuses(perkStatuses, campaignStatuses);
  const visibleDefenderStatuses = getSelectablePerkStatuses(perkDefenderStatuses, campaignStatuses);
  const conflictingBuiltInStatusName = findBuiltInConditionNameConflict(statusName);
  const displayCampaignStatus = (statusId: string) =>
    campaignStatuses.find(status => status.id === statusId)?.name ?? statusId;
  const getCampaignStatusUsage = (statusId: string) => campaignStatusUsage[statusId] ?? {
    characters: 0, perkConditions: 0,
  };
  const permanentlyDeleteCampaignStatus = (status: CampaignStatusDefinition) => {
    const usage = getCampaignStatusUsage(status.id);
    if (usage.characters || usage.perkConditions) return;
    const message = `Permanently delete ${status.name}? This cannot be undone.`;
    const deleteStatus = () => saveCampaignStatuses(campaignStatuses.filter(item => item.id !== status.id));
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      void pipBoyDialog.confirm(translateText('Delete campaign status?'), translateText(message), { destructive: true }).then(confirmed => { if (confirmed) deleteStatus(); });
      return;
    }
    Alert.alert('Delete campaign status?', message, [
      { text: 'CANCEL', style: 'cancel' },
      { text: 'DELETE', style: 'destructive', onPress: deleteStatus },
    ]);
  };
  const chemProfileChoices = getChemProfileChoices(customConsumables);
  const visibleDefenderChemTags = getSelectableChemTags(
    perkDefenderChemTags, campaignChemTags, customConsumables, perkDefenderChemTagLabels,
  );
  const filteredSavedPerks = customPerks.filter(perk =>
    perk.name.toLocaleLowerCase().includes(savedPerkSearch.trim().toLocaleLowerCase())
      && customPerkHasConditionGroup(perk, savedPerkConditionFilter));
  const visibleDefenderWeaponTags = getSelectableWeaponTags(
    campaignRuleTags, perkDefenderWeaponTags, perkDefenderWeaponTagLabels,
  );
  const visibleDefenderArmorTags = getSelectableArmorTags(
    campaignRuleTags, perkDefenderArmorTags, perkDefenderArmorTagLabels,
  );
  const visibleRaceTags = getSelectableRaceTags(
    customRaces, campaignRaceTags, characters,
    [...perkRaceTags, ...perkRequiredRaceTags, ...perkExcludedRaceTags],
  ).map(tag => ({ ...tag, appliesTo: 'both' as const }));
  const displayRuleTag = (tagId: string, labels: Readonly<Record<string, string>> = {}) =>
    getCampaignRuleTagDisplayLabel(tagId, campaignRuleTags, labels);
  const getRuleTagUsage = (tagId: string) => campaignRuleTagUsage[tagId] ?? {
    weapons: 0, armor: 0, weaponMods: 0, perkConditions: 0,
  };
  const getRuleTagUsageItems = (tagId: string) => getCampaignRuleTagUsageItems(
    tagId, customWeapons, customArmor, customWeaponMods, customPerks,
  );
  const retireCampaignRuleTag = (tag: CampaignRuleTag) => {
    const usage = getRuleTagUsage(tag.id);
    const retire = () => changeRules({
      campaignRuleTags: campaignRuleTags.map(item =>
        item.id === tag.id ? { ...item, retired: true } : item),
    });

    if (!usage.weapons && !usage.armor && !usage.weaponMods && !usage.perkConditions) {
      retire();
      return;
    }

    const message = `Retiring "${tag.label}" hides it from new selections. Existing references will remain unchanged.\n\nCurrent references:\nWeapons: ${usage.weapons}\nArmor: ${usage.armor}\nMods: ${usage.weaponMods}\nPerk conditions: ${usage.perkConditions}\n\nContinue?`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      void pipBoyDialog.confirm(translateText('Retire campaign equipment tag?'), translateText(message), { destructive: true }).then(confirmed => { if (confirmed) retire(); });
      return;
    }
    Alert.alert('Retire campaign equipment tag?', message, [
      { text: 'CANCEL', style: 'cancel' },
      { text: 'RETIRE', style: 'destructive', onPress: retire },
    ]);
  };

  const toggleModWeaponTag = (tagId: string) => {
    setModAppliesToTags(current => current.includes(tagId)
      ? current.filter(id => id !== tagId)
      : [...current, tagId]);
  };

  const registerCampaignTag = (
    value: string,
    appliesTo: 'weapon' | 'armor',
    setSelected: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    const label = value.trim();
    const baseTagId = normalizeRuleTag(label);
    if (!baseTagId) return;

    const builtIn = BUILT_IN_RULE_TAGS.find(tag => tag.id === baseTagId);
    if (builtIn) {
      if (builtIn.appliesTo === appliesTo || builtIn.appliesTo === 'both')
        setSelected(current => current.includes(baseTagId) ? current : [...current, baseTagId]);
      return;
    }

    const existing = campaignRuleTags.find(tag =>
      tag.id === baseTagId || normalizeRuleTag(tag.label) === baseTagId);
    const referencedTagIds = new Set([
      ...customWeaponMods.flatMap(mod => mod.appliesToTags ?? []),
      ...customPerks.flatMap(perk => [
        ...(perk.conditions?.weaponTags ?? []),
        ...(perk.conditions?.armorTags ?? []),
        ...(perk.conditions?.defenderWeaponTags ?? []),
        ...(perk.conditions?.defenderArmorTags ?? []),
      ]),
      ...modAppliesToTags, ...perkWeaponTags, ...perkArmorTags,
      ...perkDefenderWeaponTags, ...perkDefenderArmorTags,
    ]);
    const tagId = existing?.id ?? getUniqueCampaignRuleTagId(baseTagId, campaignRuleTags, referencedTagIds);
    const nextTags = existing
      ? campaignRuleTags.map(tag => tag.id !== existing.id ? tag : ({
        ...tag,
        retired: false,
        appliesTo: tag.appliesTo === appliesTo || tag.appliesTo === 'both'
          ? tag.appliesTo
          : 'both',
      }))
      : [...campaignRuleTags, { id: tagId, label, appliesTo }];
    changeRules({ campaignRuleTags: nextTags });
    const selectedId = existing?.id ?? tagId;
    setSelected(current => current.includes(selectedId) ? current : [...current, selectedId]);
  };

  const addCustomModWeaponTag = (label: string) => registerCampaignTag(label, 'weapon', setModAppliesToTags);
  const addCustomPerkWeaponTag = (label: string) => registerCampaignTag(label, 'weapon', setPerkWeaponTags);
  const addCustomPerkArmorTag = (label: string) => registerCampaignTag(label, 'armor', setPerkArmorTags);
  const addCustomRaceTag = (label: string, setSelected: React.Dispatch<React.SetStateAction<string[]>>) => {
    const cleanLabel = label.trim().slice(0, 80);
    const slug = normalizeRuleTag(cleanLabel);
    if (!slug) return;
    const tagId = `race-custom-${slug}`;
    if (!campaignRaceTags.some(tag => tag.id === tagId)) {
      saveCampaignRaceTags([...campaignRaceTags, { id: tagId, label: cleanLabel }]);
    }
    setSelected(current => current.includes(tagId) ? current : [...current, tagId]);
  };

  const resetMod = () => {
    setEditingModId(null); setModName(''); setModDescription(''); setModAppliesToTags([]);
    setModAppliesToTagLabels({});
    setModProgrammatic(false); setModEffects([]);
  };
  const editMod = (mod: CustomWeaponMod) => {
    setEditingModId(mod.id); setModName(mod.name); setModDescription(mod.description);
    setModAppliesToTags([...(mod.appliesToTags ?? [])]);
    setModAppliesToTagLabels({ ...(mod.appliesToTagLabels ?? {}) });
    setModProgrammatic(mod.programmatic);
    setModEffects(mod.effects);
  };
  const saveMod = () => {
    if (!modName.trim()) return;
    const next: CustomWeaponMod = {
      id: editingModId ?? id('custom-mod'),
      name: modName.trim(),
      description: modDescription.trim(),
      programmatic: modProgrammatic,
      appliesToTags: modAppliesToTags,
      appliesToTagLabels: snapshotSelectedRuleTagLabels(
        modAppliesToTags, modAppliesToTagLabels, campaignRuleTags,
      ),
      effects: modProgrammatic ? modEffects : [],
    };
    changeRules({ customWeaponMods: editingModId
      ? customWeaponMods.map(mod => mod.id === editingModId ? next : mod)
      : [...customWeaponMods, next] });
    resetMod();
  };
  const resetPerk = () => {
    setEditingPerkId(null); setPerkName(''); setPerkDescription(''); setPerkCategory('combat');
    setPerkLevel('1'); setPerkMaxRanks('1'); setPerkProgrammatic(true);
    setPerkWeaponTags([]); setPerkArmorTags([]); setPerkRaceTags([]);
    setPerkWeaponTagLabels({}); setPerkArmorTagLabels({});
    setPerkRequiredRaceTags([]); setPerkExcludedRaceTags([]); setPerkTraits([]);
    setPerkRequirements(undefined); setPerkStatuses([]); setPerkHpBelowPercent(''); setPerkModes([]); setPerkEffects([]);
    setPerkTemplateUnsupportedEffects([]);
    setPerkTrigger('always'); setPerkMatchMode('all');
    setPerkDefenderRaceTags([]); setPerkDefenderWeaponTags([]); setPerkDefenderArmorTags([]);
    setPerkDefenderTraits([]);
    setPerkDefenderWeaponTagLabels({}); setPerkDefenderArmorTagLabels({});
    setPerkDefenderStatuses([]); setPerkDefenderChemTags([]);
    setPerkDefenderChemTagLabels({});
  };
  const editPerk = (perk: CustomPerkDefinition) => {
    setEditingPerkId(perk.id); setPerkName(perk.name); setPerkDescription(perk.description);
    setPerkCategory(perk.category); setPerkLevel(String(perk.minLevel)); setPerkMaxRanks(String(perk.maxRanks));
    setPerkProgrammatic(perk.programmatic);
    setPerkRequirements(perk.requirements ? {
      ...(perk.requirements.stats ? { stats: { ...perk.requirements.stats } } : {}),
      ...(perk.requirements.skills ? { skills: { ...perk.requirements.skills } } : {}),
    } : undefined);
    setPerkWeaponTags([...(perk.conditions?.weaponTags ?? [])]);
    setPerkWeaponTagLabels({ ...(perk.conditions?.weaponTagLabels ?? {}) });
    setPerkArmorTags([...(perk.conditions?.armorTags ?? [])]);
    setPerkArmorTagLabels({ ...(perk.conditions?.armorTagLabels ?? {}) });
    const legacyConditionRaceTags = (perk.conditions?.attackerRaces ?? [])
      .map(getBuiltInRaceTagId).filter((tagId): tagId is string => !!tagId);
    const legacyRequiredRaceTags = (perk.requiresRace ?? [])
      .map(getBuiltInRaceTagId).filter((tagId): tagId is string => !!tagId);
    const legacyExcludedRaceTags = (perk.excludedRaces ?? [])
      .map(getBuiltInRaceTagId).filter((tagId): tagId is string => !!tagId);
    setPerkRaceTags([...new Set([...(perk.conditions?.attackerRaceTags ?? []), ...legacyConditionRaceTags])]);
    setPerkRequiredRaceTags([...new Set([...(perk.requiresRaceTags ?? []), ...legacyRequiredRaceTags])]);
    setPerkExcludedRaceTags([...new Set([...(perk.excludedRaceTags ?? []), ...legacyExcludedRaceTags])]);
    setPerkTraits([...(perk.conditions?.attackerTraits ?? [])]);
    setPerkStatuses([...(perk.conditions?.statuses ?? [])]);
    setPerkHpBelowPercent(perk.conditions?.hpBelowPercent === undefined
      ? ''
      : String(perk.conditions.hpBelowPercent));
    setPerkModes(perk.conditions?.attackModes ?? []);
    setPerkDefenderRaceTags([...(perk.conditions?.defenderRaceTags ?? [])]);
    setPerkDefenderTraits([...(perk.conditions?.defenderTraits ?? [])]);
    setPerkDefenderWeaponTags([...(perk.conditions?.defenderWeaponTags ?? [])]);
    setPerkDefenderWeaponTagLabels({ ...(perk.conditions?.defenderWeaponTagLabels ?? {}) });
    setPerkDefenderArmorTags([...(perk.conditions?.defenderArmorTags ?? [])]);
    setPerkDefenderArmorTagLabels({ ...(perk.conditions?.defenderArmorTagLabels ?? {}) });
    setPerkDefenderStatuses([...(perk.conditions?.defenderStatuses ?? [])]);
    setPerkDefenderChemTags([...(perk.conditions?.defenderChemTags ?? [])]);
    setPerkDefenderChemTagLabels({ ...(perk.conditions?.defenderChemTagLabels ?? {}) });
    setPerkEffects(perk.effects);
    setPerkTemplateUnsupportedEffects([...(perk.templateUnsupportedEffects ?? [])]);
    setPerkMatchMode(perk.conditions?.matchMode === 'any' ? 'any' : 'all');
    setPerkTrigger(detectPerkTrigger(perk.conditions, perk.programmatic));
  };
  const duplicatePerk = (perk: CustomPerkDefinition) => {
    editPerk(perk);
    setEditingPerkId(null);
    setPerkName(`${perk.name} (copy)`);
  };
  const changePerkTrigger = (trigger: PerkTrigger) => {
    setPerkTrigger(trigger);
    if (trigger === 'manual') setPerkProgrammatic(false);
    else if (perkTrigger === 'manual') setPerkProgrammatic(true);
  };
  const applyQuickStart = (template: PerkTemplate) => {
    resetPerk();
    setPerkName(template.name);
    setPerkDescription(template.description);
    setPerkCategory(template.category);
    setPerkLevel(String(template.minLevel));
    setPerkMaxRanks(String(template.maxRanks));
    setPerkProgrammatic(template.programmatic);
    setPerkRequirements(template.requirements
      ? {
        ...(template.requirements.stats ? { stats: { ...template.requirements.stats } } : {}),
        ...(template.requirements.skills ? { skills: { ...template.requirements.skills } } : {}),
      }
      : undefined);
    setPerkEffects(template.effects.map(effect => ({ ...effect, id: id('effect') })));
    const tags = template.conditions?.weaponTags ?? [];
    setPerkWeaponTags([...tags]);
    setPerkWeaponTagLabels(snapshotSelectedRuleTagLabels(tags, {}, BUILT_IN_RULE_TAGS));
    setPerkHpBelowPercent(template.conditions?.hpBelowPercent === undefined
      ? '' : String(template.conditions.hpBelowPercent));
    setPerkTrigger(detectPerkTrigger(template.conditions, template.programmatic));
  };
  const usePerkTemplate = (template: Perk) => {
    setEditingPerkId(null);
    setPerkName(template.name);
    setPerkDescription(template.description);
    setPerkCategory(template.category);
    setPerkLevel(String(template.minLevel));
    setPerkMaxRanks(String(template.maxRanks));
    const convertedEffects = convertBuiltInPerkCombatEffects(template);
    setPerkProgrammatic(convertedEffects.effects.length > 0);
    setPerkEffects(convertedEffects.effects);
    setPerkTemplateUnsupportedEffects(convertedEffects.unsupported);
    setPerkHpBelowPercent(convertedEffects.conditions?.hpBelowPercent === undefined
      ? ''
      : String(convertedEffects.conditions.hpBelowPercent));

    const stats: NonNullable<CustomPerkDefinition['requirements']>['stats'] = {
      ...(template.requirements?.stats ?? {}),
    };
    const legacyStats = [
      ['strength', template.minSTR],
      ['perception', template.minPER],
      ['endurance', template.minEND],
      ['charisma', template.minCHA],
      ['agility', template.minAGI],
      ['intelligence', template.minINT],
      ['luck', template.minLCK],
    ] as const;
    for (const [stat, value] of legacyStats) {
      if (typeof value === 'number' && stats[stat] === undefined) stats[stat] = value;
    }

    const skills: NonNullable<CustomPerkDefinition['requirements']>['skills'] = {
      ...(template.requirements?.skills ?? {}),
    };
    if (template.minSkill && SKILLS.includes(template.minSkill.skill as SkillType)) {
      const skill = template.minSkill.skill as SkillType;
      if (skills[skill] === undefined) skills[skill] = template.minSkill.value;
    }
    setPerkRequirements(
      Object.keys(stats).length || Object.keys(skills).length ? { stats, skills } : undefined,
    );

    setPerkRequiredRaceTags([...new Set([
      ...(template.requiresRace ?? []).map(getBuiltInRaceTagId).filter((tag): tag is string => !!tag),
      ...(template.requiresRaceTags ?? []),
    ])]);
    setPerkExcludedRaceTags([...new Set([
      ...(template.excludedRaces ?? []).map(getBuiltInRaceTagId).filter((tag): tag is string => !!tag),
      ...(template.excludedRaceTags ?? []),
    ])]);
    setPerkWeaponTags([...(template.weaponTags ?? [])]);
    setPerkArmorTags([]);
    setPerkWeaponTagLabels(snapshotSelectedRuleTagLabels(
      template.weaponTags ?? [], {}, BUILT_IN_RULE_TAGS,
    ));
    setPerkArmorTagLabels({});
    setPerkRaceTags([]);
    setPerkTraits([]);
    setPerkStatuses([]);
    setPerkModes([]);
    setPerkDefenderRaceTags([]);
    setPerkDefenderTraits([]);
    setPerkDefenderWeaponTags([]);
    setPerkDefenderArmorTags([]);
    setPerkDefenderWeaponTagLabels({});
    setPerkDefenderArmorTagLabels({});
    setPerkDefenderStatuses([]);
    setPerkDefenderChemTags([]);
    setPerkMatchMode('all');
    setPerkTrigger(detectPerkTrigger(
      { ...(convertedEffects.conditions ?? {}), weaponTags: template.weaponTags ?? [] },
      convertedEffects.effects.length > 0,
    ));
    setShowTemplatePicker(false);
  };
  const buildPerkConditions = (hpBelowPercent: number | undefined): CustomRuleCondition | undefined => {
    const weaponTags = perkWeaponTags;
    const armorTags = perkArmorTags;
    const statuses = perkStatuses;
    const raw: CustomRuleCondition | undefined = weaponTags.length || armorTags.length || perkRaceTags.length || perkTraits.length || statuses.length || perkModes.length
      || perkDefenderRaceTags.length || perkDefenderWeaponTags.length || perkDefenderArmorTags.length
      || perkDefenderTraits.length || perkDefenderStatuses.length || perkDefenderChemTags.length || hpBelowPercent !== undefined
      ? {
        weaponTags,
        weaponTagLabels: snapshotSelectedRuleTagLabels(
          weaponTags, perkWeaponTagLabels, campaignRuleTags,
        ),
        armorTags,
        armorTagLabels: snapshotSelectedRuleTagLabels(
          armorTags, perkArmorTagLabels, campaignRuleTags,
        ),
        attackerRaceTags: perkRaceTags, attackerTraits: perkTraits,
        statuses, attackModes: perkModes,
        ...(hpBelowPercent !== undefined ? { hpBelowPercent } : {}),
        defenderRaceTags: perkDefenderRaceTags,
        defenderTraits: perkDefenderTraits,
        defenderWeaponTags: perkDefenderWeaponTags,
        defenderWeaponTagLabels: snapshotSelectedRuleTagLabels(
          perkDefenderWeaponTags, perkDefenderWeaponTagLabels, campaignRuleTags,
        ),
        defenderArmorTags: perkDefenderArmorTags,
        defenderArmorTagLabels: snapshotSelectedRuleTagLabels(
          perkDefenderArmorTags, perkDefenderArmorTagLabels, campaignRuleTags,
        ),
        defenderStatuses: perkDefenderStatuses,
        defenderChemTags: perkDefenderChemTags,
        defenderChemTagLabels: perkDefenderChemTagLabels,
      }
      : undefined;
    if (!raw) return undefined;
    const scoped = scopeConditionsToTrigger(raw, perkTrigger);
    const groups = countConditionGroups(scoped);
    const withMode: CustomRuleCondition = perkMatchMode === 'any' && groups > 1
      ? { ...scoped, matchMode: 'any' }
      : scoped;
    return groups > 0 ? withMode : undefined;
  };
  const savePerk = () => {
    if (!perkName.trim()) return;
    const hpBelowPercent = perkHpBelowPercent.trim() === ''
      ? undefined
      : Number(perkHpBelowPercent);
    if (hpBelowPercent !== undefined
      && (!Number.isInteger(hpBelowPercent) || hpBelowPercent < 1 || hpBelowPercent > 100)) return;
    const conditions = buildPerkConditions(hpBelowPercent);
    const next: CustomPerkDefinition = {
      id: editingPerkId ?? id('custom-perk'),
      name: perkName.trim(),
      description: perkDescription.trim(),
      category: perkCategory,
      minLevel: Math.max(1, Number(perkLevel) || 1),
      maxRanks: Math.max(1, Math.floor(Number(perkMaxRanks) || 1)),
      ...(perkRequirements ? { requirements: perkRequirements } : {}),
      requiresRaceTags: perkRequiredRaceTags,
      excludedRaceTags: perkExcludedRaceTags,
      programmatic: perkProgrammatic,
      effects: perkProgrammatic ? perkEffects : [],
      ...(perkTemplateUnsupportedEffects.length
        ? { templateUnsupportedEffects: perkTemplateUnsupportedEffects }
        : {}),
      ...(conditions ? { conditions } : {}),
    };
    changeRules({ customPerks: editingPerkId
      ? customPerks.map(perk => perk.id === editingPerkId ? next : perk)
      : [...customPerks, next] });
    resetPerk();
  };
  const resetStatus = () => {
    setEditingStatusId(null);
    setStatusName('');
    setStatusDescription('');
  };
  const editStatus = (status: CampaignStatusDefinition) => {
    setEditingStatusId(status.id);
    setStatusName(status.name);
    setStatusDescription(status.description);
  };
  const saveStatus = () => {
    const name = statusName.trim().slice(0, 80);
    if (!name) return;
    if (findBuiltInConditionNameConflict(name)) return;
    const duplicate = campaignStatuses.some(status =>
      status.id !== editingStatusId && status.name.trim().toLowerCase() === name.toLowerCase());
    if (duplicate) return;
    const status: CampaignStatusDefinition = {
      id: editingStatusId ?? id('custom-status'),
      name,
      description: statusDescription.trim().slice(0, 240),
    };
    saveCampaignStatuses(editingStatusId
      ? campaignStatuses.map(existing => existing.id === editingStatusId ? status : existing)
      : [...campaignStatuses, status]);
    resetStatus();
  };
  const resetChemTag = () => {
    setEditingChemTagId(null);
    setChemTagName('');
    setChemTagChemIds([]);
    setChemTagChemLabels({});
    setChemTagError('');
  };
  const editChemTag = (tag: CampaignChemTag) => {
    setEditingChemTagId(tag.id);
    setChemTagName(tag.label);
    setChemTagChemIds([...tag.chemIds]);
    setChemTagChemLabels({ ...(tag.chemLabels ?? {}) });
    setChemTagError('');
  };
  const saveChemTag = () => {
    const label = chemTagName.trim().slice(0, 80);
    if (!label) {
      setChemTagError('Enter a tag name.');
      return;
    }
    if (!chemTagChemIds.length && !editingChemTagId) {
      setChemTagError('Select at least one chem profile.');
      return;
    }
    const duplicate = campaignChemTags.some(tag =>
      tag.id !== editingChemTagId && tag.label.trim().toLowerCase() === label.toLowerCase());
    if (duplicate) {
      setChemTagError('That tag name is already in use.');
      return;
    }
    const nextTag: CampaignChemTag = {
      id: editingChemTagId ?? id('campaign-chem-tag'),
      label,
      chemIds: [...new Set(chemTagChemIds)],
      chemLabels: Object.fromEntries([...new Set(chemTagChemIds)].flatMap(chemId => {
        const currentName = chemProfileChoices.find(chem => chem.id === chemId)?.name;
        const label = currentName ?? chemTagChemLabels[chemId];
        return label ? [[chemId, label]] : [];
      })),
      ...(campaignChemTags.find(tag => tag.id === editingChemTagId)?.retired ? { retired: true } : {}),
    };
    saveCampaignChemTags(editingChemTagId
      ? campaignChemTags.map(tag => tag.id === editingChemTagId ? nextTag : tag)
      : [...campaignChemTags, nextTag]);
    resetChemTag();
  };
  const saveRuleTagLabel = () => {
    if (!editingRuleTagId) return;
    const label = ruleTagLabel.trim().slice(0, 80);
    if (!label) {
      setRuleTagError('Enter a tag label.');
      return;
    }
    const labelId = normalizeRuleTag(label);
    if (!labelId) {
      setRuleTagError('Use at least one letter or number.');
      return;
    }
    const duplicate = [
      ...BUILT_IN_RULE_TAGS,
      ...campaignRuleTags.filter(tag => tag.id !== editingRuleTagId),
    ].some(tag => normalizeRuleTag(tag.label) === labelId);
    if (duplicate) {
      setRuleTagError('That label is already in use.');
      return;
    }
    changeRules({
      campaignRuleTags: campaignRuleTags.map(tag =>
        tag.id === editingRuleTagId ? { ...tag, label } : tag),
    });
    setEditingRuleTagId(null);
    setRuleTagLabel('');
    setRuleTagError('');
  };

  const draftHp = perkHpBelowPercent.trim() === '' ? undefined : Number(perkHpBelowPercent);
  const draftConditions = buildPerkConditions(
    draftHp !== undefined && Number.isInteger(draftHp) && draftHp >= 1 && draftHp <= 100 ? draftHp : undefined,
  );
  const selectedTriggerGroupCount = countConditionGroups(scopeConditionsToTrigger({
    weaponTags: perkWeaponTags, armorTags: perkArmorTags, attackModes: perkModes,
    statuses: perkStatuses, attackerRaceTags: perkRaceTags, attackerTraits: perkTraits,
    defenderRaceTags: perkDefenderRaceTags, defenderTraits: perkDefenderTraits,
    defenderWeaponTags: perkDefenderWeaponTags, defenderArmorTags: perkDefenderArmorTags,
    defenderStatuses: perkDefenderStatuses, defenderChemTags: perkDefenderChemTags,
    ...(draftHp !== undefined ? { hpBelowPercent: draftHp } : {}),
  }, perkTrigger));
  const perkSummary = summarizeCustomPerk({
    minLevel: Math.max(1, Number(perkLevel) || 1),
    maxRanks: Math.max(1, Math.floor(Number(perkMaxRanks) || 1)),
    programmatic: perkProgrammatic,
    effects: perkEffects,
    requirements: perkRequirements,
    requiresRaceTags: perkRequiredRaceTags,
    excludedRaceTags: perkExcludedRaceTags,
    conditions: draftConditions,
  });

  const sectionStyle = {
    backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1,
    borderColor: colors.border, padding: 14, marginBottom: 14,
    ...(section !== 'mods' ? { flex: 1, marginBottom: 0 } : {}),
  } as const;

  const panel = (
    <View style={sectionStyle}>
      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 2, marginBottom: 4 }}>
        {tab === 'mods' ? 'CUSTOM WEAPON MODS' : tab === 'perks' ? 'CUSTOM PERKS' : tab === 'statuses' ? 'CAMPAIGN STATUSES' : tab === 'chems' ? 'CAMPAIGN CHEM TAGS' : 'CAMPAIGN EQUIPMENT TAGS'}
      </Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 12 }}>
        {tab === 'mods'
          ? 'Create direct weapon adjustments or description-only modifications.'
          : tab === 'perks'
            ? 'Create perks with automatic effects or roleplay-only descriptions. Conditions are checked when the perk applies.'
          : tab === 'statuses'
            ? 'Define named campaign statuses for characters and custom perk conditions. Status definitions do not add automatic effects.'
            : tab === 'chems'
              ? 'Group chem profiles under reusable labels for defender perk conditions. Retired tags stay active in saved conditions and remain editable, but are hidden from new selections.'
              : 'Review weapon and armor tag definitions. Renaming keeps existing references intact; retiring hides a tag from new selections but keeps current selections editable.'}
      </Text>
      {tab === 'mods' && (
        <ScrollView nestedScrollEnabled style={{ maxHeight: 620 }} keyboardShouldPersistTaps="handled">
          <Field label="MOD NAME" value={modName} onChangeText={setModName} placeholder="Muzzle flash" testID="custom-mod-name" />
          <Field label="DESCRIPTION / TACTICAL NOTE" value={modDescription} onChangeText={setModDescription} placeholder="Bright flash may reveal the shooter's position in a dark room." multiline />
          <SelectableTagMenu
            title="ELIGIBLE WEAPON TAGS"
            buttonLabel="SELECT WEAPON TAGS"
            customTagButtonLabel="+ CUSTOM WEAPON TAG"
            testID="custom-mod-weapon-tag-menu-toggle"
            options={visibleModWeaponTags}
            selectedTagIds={modAppliesToTags}
            searchable
            onToggle={toggleModWeaponTag}
            onAddCustomTag={addCustomModWeaponTag}
          />
          <Choice label={`AUTOMATE EFFECTS: ${modProgrammatic ? 'ON' : 'OFF (DESCRIPTION ONLY)'}`} selected={modProgrammatic} onPress={() => setModProgrammatic(!modProgrammatic)} />
          {modProgrammatic && <EffectEditor available={MOD_EFFECTS} effects={modEffects} setEffects={setModEffects} />}
          <PanelButton label={editingModId ? 'SAVE MOD' : 'CREATE MOD'} onPress={saveMod} testID="custom-mod-save" />
          {editingModId && <PanelButton label="CANCEL EDIT" onPress={resetMod} />}
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, marginVertical: 8 }}>SAVED MODS</Text>
          {customWeaponMods.map(mod => (
            <View key={mod.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', flex: 1 }}>{mod.name}</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${mod.name}`} onPress={() => editMod(mod)}><Text style={{ color: colors.primary, paddingHorizontal: 8 }}>EDIT</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Delete ${mod.name}`} onPress={() => changeRules({ customWeaponMods: customWeaponMods.filter(item => item.id !== mod.id) })}><Text style={{ color: colors.destructive, paddingHorizontal: 5 }}>DELETE</Text></TouchableOpacity>
              </View>
              {!!mod.description && <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>{mod.description}</Text>}
              <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>
                {mod.programmatic && mod.effects.length ? 'AUTOMATIC EFFECTS' : 'Contextual description only'}
                {(mod.appliesToTags?.length ?? 0)
                  ? ` · Fits: ${mod.appliesToTags?.map(tagId => displayRuleTag(tagId, mod.appliesToTagLabels)).join(', ')}`
                  : ' · Compatible with any weapon'}
              </Text>
            </View>
          ))}
        </ScrollView>
      )}

      {tab === 'perks' && (
        <ScrollView nestedScrollEnabled style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <PerkSummaryCard name={perkName} summary={perkSummary} />
          <PerkTemplateChips onSelect={applyQuickStart} />
          <PanelButton label="START FROM EXISTING PERK TEMPLATE" onPress={() => setShowTemplatePicker(true)} />
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 10, lineHeight: 15 }}>
            Templates copy descriptive fields, requirements, race eligibility, weapon tags, and supported automatic effects.
          </Text>
          {perkTemplateUnsupportedEffects.length > 0 && (
            <View
              testID="custom-perk-template-unsupported-effects"
              style={{
                borderWidth: 1, borderColor: colors.destructive, borderRadius: colors.radius,
                backgroundColor: `${colors.destructive}12`, padding: 10, marginBottom: 10,
              }}
            >
              <Text style={{ color: colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                SOME TEMPLATE EFFECTS NEED MANUAL REVIEW
              </Text>
              <Text style={{ color: colors.foreground, fontSize: 10, marginTop: 4, lineHeight: 15 }}>
                These effects were not added automatically: {perkTemplateUnsupportedEffects.join(', ')}. They remain described above but will not run as custom-perk mechanics.
              </Text>
            </View>
          )}
          <Field label="PERK NAME" value={perkName} onChangeText={setPerkName} placeholder="Marksman" testID="custom-perk-name" />
          <Field label="DESCRIPTION" value={perkDescription} onChangeText={setPerkDescription} placeholder="Describe the perk and its rules." multiline />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {PERK_CATEGORIES.map(category => <Choice key={category} label={category.toUpperCase()} selected={perkCategory === category} onPress={() => setPerkCategory(category)} />)}
          </View>
          <PerkSection
            step={1}
            testID="custom-perk-section-requirements"
            title="REQUIREMENTS (MUST MEET ALL)"
            subtitle="A character can only take this perk when every requirement below is met."
          >
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Field label="MINIMUM LEVEL" value={perkLevel} onChangeText={setPerkLevel} placeholder="1" /></View>
            <View style={{ flex: 1 }}><Field label="MAX RANKS" value={perkMaxRanks} onChangeText={setPerkMaxRanks} placeholder="1" /></View>
          </View>
          <PerkRequirementsEditor
            requirements={perkRequirements}
            onChange={setPerkRequirements}
            skills={SKILLS}
          />
          <SelectableTagMenu
            title="REQUIRES RACE TAG (ANY MATCH)"
            buttonLabel="SELECT RACE TAGS"
            customTagButtonLabel="+ CUSTOM RACE TAG"
            testID="custom-perk-required-race-tags"
            options={visibleRaceTags}
            selectedTagIds={perkRequiredRaceTags}
            onToggle={tagId => setPerkRequiredRaceTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={label => addCustomRaceTag(label, setPerkRequiredRaceTags)}
          />
          <SelectableTagMenu
            title="EXCLUDES RACE TAG (ANY MATCH)"
            buttonLabel="SELECT EXCLUDED RACE TAGS"
            customTagButtonLabel="+ CUSTOM RACE TAG"
            testID="custom-perk-excluded-race-tags"
            options={visibleRaceTags}
            selectedTagIds={perkExcludedRaceTags}
            onToggle={tagId => setPerkExcludedRaceTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={label => addCustomRaceTag(label, setPerkExcludedRaceTags)}
          />
          </PerkSection>
          <PerkSection
            step={2}
            testID="custom-perk-section-trigger"
            title="WHEN DOES THIS APPLY? (TRIGGER)"
            subtitle="Pick when the effects switch on. Requirements above decide who can take the perk; the trigger decides when it works."
          >
            <PerkTriggerSelector trigger={perkTrigger} onChange={changePerkTrigger} />
            {perkTrigger !== 'manual' && perkTrigger !== 'always' && selectedTriggerGroupCount > 1 && (
              <PerkMatchModeCards mode={perkMatchMode} onChange={setPerkMatchMode} groupCount={selectedTriggerGroupCount} />
            )}
            {(perkTrigger === 'threshold' || perkTrigger === 'advanced') && (
              <>
          <Field
            label="ACTIVATE BELOW HP (% OF MAXIMUM)"
            testID="custom-perk-hp-threshold"
            value={perkHpBelowPercent}
            onChangeText={setPerkHpBelowPercent}
            placeholder="Leave blank for no HP threshold"
            keyboardType="number-pad"
          />
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 8, lineHeight: 14 }}>
            Applies to the character who owns the perk. The effect activates only when current HP is strictly below this percentage of maximum HP; exactly at the threshold it remains inactive. Enter a whole number from 1 to 100.
          </Text>
              </>
            )}
            {(perkTrigger === 'attacking' || perkTrigger === 'advanced') && (
              <>
                <AttackTypeChips
                  selectedTags={perkWeaponTags}
                  onToggle={tag => setPerkWeaponTags(current => current.includes(tag)
                    ? current.filter(item => item !== tag)
                    : [...current, tag])}
                />
          <SelectableTagMenu
            title="ATTACKER RACE TAG (ANY MATCH)"
            buttonLabel="SELECT ATTACKER RACE TAGS"
            customTagButtonLabel="+ CUSTOM RACE TAG"
            testID="custom-perk-attacker-race-tags"
            options={visibleRaceTags}
            selectedTagIds={perkRaceTags}
            onToggle={tagId => setPerkRaceTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={label => addCustomRaceTag(label, setPerkRaceTags)}
          />
          <SelectableConditionMenu
            title="REQUIRES SELECTED TRAIT (ANY MATCH)"
            buttonLabel="SELECT TRAITS"
            testID="custom-perk-trait-menu"
            options={TRAITS.map(trait => ({ id: trait.id, label: trait.name }))}
            selectedIds={perkTraits}
            onToggle={traitId => setPerkTraits(current => current.includes(traitId)
              ? current.filter(id => id !== traitId)
              : [...current, traitId])}
          />
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 6 }}>
            Weapon tags connect weapons to custom perk triggers and existing perk bonuses. Select all tags that apply.
          </Text>
          <SelectableTagMenu
            title="REQUIRES WIELDED WEAPON TAG (ANY MATCH)"
            buttonLabel="SELECT WEAPON TAGS"
            customTagButtonLabel="+ CUSTOM WEAPON TAG"
            testID="custom-perk-weapon-tag-menu"
            options={visiblePerkWeaponTags}
            selectedTagIds={perkWeaponTags}
            searchable
            onToggle={tagId => setPerkWeaponTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={addCustomPerkWeaponTag}
          />
          <SelectableTagMenu
            title="REQUIRES WORN ARMOR TAG (ANY MATCH)"
            buttonLabel="SELECT ARMOR TAGS"
            customTagButtonLabel="+ CUSTOM ARMOR TAG"
            testID="custom-perk-armor-tag-menu"
            options={visiblePerkArmorTags}
            selectedTagIds={perkArmorTags}
            searchable
            onToggle={tagId => setPerkArmorTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={addCustomPerkArmorTag}
          />
          <SelectableConditionMenu
            title="ATTACKER STATUS (ANY MATCH)"
            buttonLabel="SELECT STATUSES"
            testID="custom-perk-status-menu"
            options={visiblePerkStatuses}
            selectedIds={perkStatuses}
            onToggle={statusId => setPerkStatuses(current => current.includes(statusId)
              ? current.filter(id => id !== statusId)
              : [...current, statusId])}
          />
          <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 1, marginBottom: 5 }}>ATTACK STYLE (ANY PICKED) — TARGETED = AIMED SHOT</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {ATTACK_MODES.map(mode => <Choice key={mode} label={mode.toUpperCase()} selected={perkModes.includes(mode)} onPress={() => setPerkModes(perkModes.includes(mode) ? perkModes.filter(item => item !== mode) : [...perkModes, mode])} />)}
          </View>
              </>
            )}
            {(perkTrigger === 'defending' || perkTrigger === 'advanced') && (
              <>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1, marginTop: 8, marginBottom: 5 }}>
            DEFENDER IS
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 6 }}>
            These checks use the current target’s race, worn gear, position, active combat effects, and active chem profiles.
          </Text>
          <SelectableTagMenu
            title="DEFENDER RACE TAG (ANY MATCH)"
            buttonLabel="SELECT DEFENDER RACE TAGS"
            customTagButtonLabel="+ CUSTOM RACE TAG"
            testID="custom-perk-defender-race-tags"
            options={visibleRaceTags}
            selectedTagIds={perkDefenderRaceTags}
            onToggle={tagId => setPerkDefenderRaceTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={label => addCustomRaceTag(label, setPerkDefenderRaceTags)}
          />
          <SelectableConditionMenu
            title="DEFENDER TRAIT (ANY MATCH)"
            buttonLabel="SELECT DEFENDER TRAITS"
            testID="custom-perk-defender-trait-menu"
            options={TRAITS.map(trait => ({ id: trait.id, label: trait.name }))}
            selectedIds={perkDefenderTraits}
            onToggle={traitId => setPerkDefenderTraits(current => current.includes(traitId)
              ? current.filter(id => id !== traitId)
              : [...current, traitId])}
          />
          <SelectableTagMenu
            title="DEFENDER WEAPON TAG (ANY MATCH)"
            buttonLabel="SELECT DEFENDER WEAPON TAGS"
            customTagButtonLabel="+ CUSTOM WEAPON TAG"
            testID="custom-perk-defender-weapon-tags"
            options={visibleDefenderWeaponTags}
            selectedTagIds={perkDefenderWeaponTags}
            searchable
            onToggle={tagId => setPerkDefenderWeaponTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={label => registerCampaignTag(label, 'weapon', setPerkDefenderWeaponTags)}
          />
          <SelectableTagMenu
            title="DEFENDER ARMOR TAG (ANY MATCH)"
            buttonLabel="SELECT DEFENDER ARMOR TAGS"
            customTagButtonLabel="+ CUSTOM ARMOR TAG"
            testID="custom-perk-defender-armor-tags"
            options={visibleDefenderArmorTags}
            selectedTagIds={perkDefenderArmorTags}
            searchable
            onToggle={tagId => setPerkDefenderArmorTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
            onAddCustomTag={label => registerCampaignTag(label, 'armor', setPerkDefenderArmorTags)}
          />
          <SelectableConditionMenu
            title="DEFENDER STATUS (ANY MATCH)"
            buttonLabel="SELECT DEFENDER STATUSES"
            testID="custom-perk-defender-status-menu"
            options={visibleDefenderStatuses}
            selectedIds={perkDefenderStatuses}
            onToggle={statusId => setPerkDefenderStatuses(current => current.includes(statusId)
              ? current.filter(id => id !== statusId)
              : [...current, statusId])}
          />
          <SelectableConditionMenu
            title="DEFENDER CHEM TAG (ANY MATCH)"
            buttonLabel="SELECT DEFENDER CHEM TAGS"
            testID="custom-perk-defender-chem-menu"
            options={visibleDefenderChemTags}
            selectedIds={perkDefenderChemTags}
            onToggle={tagId => setPerkDefenderChemTags(current => current.includes(tagId)
              ? current.filter(id => id !== tagId)
              : [...current, tagId])}
          />
              </>
            )}
          </PerkSection>
          <PerkSection
            step={3}
            testID="custom-perk-section-effects"
            title="MECHANICAL EFFECTS (WHAT CHANGES)"
            subtitle="Add one row per change. Each row shows its target and unit, and the summary card above updates as you go."
          >
          <Choice label={`AUTOMATE EFFECTS: ${perkProgrammatic ? 'ON' : 'OFF (ROLEPLAY ONLY)'}`} selected={perkProgrammatic} onPress={() => setPerkProgrammatic(!perkProgrammatic)} />
          {perkProgrammatic
            ? <EffectEditor available={PERK_EFFECTS} effects={perkEffects} setEffects={setPerkEffects} scaleByRank maxRanks={Math.max(1, Math.floor(Number(perkMaxRanks) || 1))} />
            : <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Roleplay only: describe the perk in the description field. Turn automation on to add effects.</Text>}
          </PerkSection>
          <PanelButton
            label={editingPerkId ? 'SAVE PERK' : 'CREATE PERK'}
            onPress={savePerk}
            testID={editingPerkId ? 'custom-perk-save' : 'custom-perk-create'}
          />
          {editingPerkId && <PanelButton label="CANCEL EDIT" onPress={resetPerk} />}
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, marginVertical: 8 }}>SAVED CUSTOM PERKS</Text>
          <View style={{ marginBottom: 8 }}>
            <TextInput
              testID="custom-perk-search"
              accessibilityLabel="Search saved custom perks by name"
              value={savedPerkSearch}
              onChangeText={setSavedPerkSearch}
              placeholder="Search perk names"
              placeholderTextColor={colors.mutedForeground}
              returnKeyType="search"
              style={{
                borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
                paddingHorizontal: 10, paddingVertical: 9, color: colors.foreground,
                backgroundColor: colors.background, minHeight: 38, marginBottom: 7,
              }}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
              <TouchableOpacity
                testID="custom-perk-condition-filter-toggle"
                accessibilityRole="button"
                accessibilityState={{ expanded: savedPerkFiltersExpanded }}
                onPress={() => setSavedPerkFiltersExpanded(current => !current)}
                style={{
                  borderWidth: 1, borderColor: colors.border, borderRadius: 6,
                  paddingHorizontal: 9, paddingVertical: 7, marginRight: 7, marginBottom: 5,
                }}
              >
                <Text style={{ color: colors.foreground, fontSize: 10 }}>
                  Condition: {PERK_CONDITION_FILTERS.find(filter => filter.id === savedPerkConditionFilter)?.label ?? 'All conditions'}
                </Text>
              </TouchableOpacity>
              {(savedPerkSearch || savedPerkConditionFilter !== 'all') && (
                <TouchableOpacity
                  testID="custom-perk-clear-filters"
                  accessibilityRole="button"
                  onPress={() => {
                    setSavedPerkSearch('');
                    setSavedPerkConditionFilter('all');
                    setSavedPerkFiltersExpanded(false);
                  }}
                  style={{ paddingHorizontal: 8, paddingVertical: 7, marginBottom: 5 }}
                >
                  <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CLEAR FILTERS</Text>
                </TouchableOpacity>
              )}
            </View>
            {savedPerkFiltersExpanded && (
              <View
                testID="custom-perk-condition-filter-options"
                style={{
                  flexDirection: 'row', flexWrap: 'wrap', padding: 7,
                  borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius,
                  marginTop: 2, marginBottom: 5,
                }}
              >
                {PERK_CONDITION_FILTERS.map(filter => (
                  <TouchableOpacity
                    key={filter.id}
                    testID={`custom-perk-condition-filter-${filter.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: savedPerkConditionFilter === filter.id }}
                    onPress={() => {
                      setSavedPerkConditionFilter(filter.id);
                      setSavedPerkFiltersExpanded(false);
                    }}
                    style={{
                      borderWidth: 1,
                      borderColor: savedPerkConditionFilter === filter.id ? colors.primary : colors.border,
                      backgroundColor: savedPerkConditionFilter === filter.id ? `${colors.primary}22` : 'transparent',
                      paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, marginRight: 5, marginBottom: 5,
                    }}
                  >
                    <Text style={{
                      color: savedPerkConditionFilter === filter.id ? colors.primary : colors.foreground,
                      fontSize: 10, fontFamily: 'Inter_600SemiBold',
                    }}>
                      {filter.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
          {filteredSavedPerks.map(perk => (
            <View key={perk.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', flex: 1 }}>{perk.name} · {perk.category}</Text>
                <TouchableOpacity
                  testID={`custom-perk-duplicate-${perk.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Duplicate custom perk ${perk.name}`}
                  onPress={() => duplicatePerk(perk)}
                >
                  <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>COPY</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`custom-perk-edit-${perk.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit custom perk ${perk.name}`}
                  onPress={() => editPerk(perk)}
                >
                  <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>EDIT</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID={`custom-perk-delete-${perk.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete custom perk ${perk.name}`}
                  onPress={() => deleteCustomPerk(perk)}
                >
                  <Text style={{ color: colors.destructive, paddingHorizontal: 5 }}>DELETE</Text>
                </TouchableOpacity>
              </View>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>{perk.description}</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>
                Level {perk.minLevel} · {perk.maxRanks} rank(s) · {perk.programmatic ? `${perk.effects.length} effect(s)` : 'roleplay only'}
                {perk.requiresRaceTags?.length ? ` · for ${perk.requiresRaceTags.join('/')}` : ''}
                {perk.excludedRaceTags?.length ? ` · excludes ${perk.excludedRaceTags.join('/')}` : ''}
                {perk.conditions?.weaponTags?.length
                  ? ` · wield ${perk.conditions.weaponTags.map(tagId => displayRuleTag(tagId, perk.conditions?.weaponTagLabels)).join('/')}` : ''}
                {perk.conditions?.armorTags?.length
                  ? ` · wear ${perk.conditions.armorTags.map(tagId => displayRuleTag(tagId, perk.conditions?.armorTagLabels)).join('/')}` : ''}
                {perk.conditions?.attackerRaceTags?.length ? ` · race ${perk.conditions.attackerRaceTags.join('/')}` : ''}
                {perk.conditions?.attackerTraits?.length ? ` · trait ${perk.conditions.attackerTraits.join('/')}` : ''}
                {perk.conditions?.statuses?.length
                  ? ` · status ${perk.conditions.statuses.map(displayCampaignStatus).join('/')}`
                  : ''}
                {perk.conditions?.defenderRaceTags?.length ? ` · vs race ${perk.conditions.defenderRaceTags.join('/')}` : ''}
                {perk.conditions?.defenderTraits?.length
                  ? ` · vs trait ${perk.conditions.defenderTraits.map(traitId =>
                    TRAITS.find(trait => trait.id === traitId)?.name ?? traitId).join('/')}` : ''}
                {perk.conditions?.defenderWeaponTags?.length ? ` · vs weapon ${perk.conditions.defenderWeaponTags.join('/')}` : ''}
                {perk.conditions?.defenderArmorTags?.length ? ` · vs armor ${perk.conditions.defenderArmorTags.join('/')}` : ''}
                {perk.conditions?.defenderStatuses?.length
                  ? ` · vs status ${perk.conditions.defenderStatuses.map(displayCampaignStatus).join('/')}`
                  : ''}
                {perk.conditions?.defenderChemTags?.length
                  ? ` · vs chem ${perk.conditions.defenderChemTags.map(tagId =>
                     visibleDefenderChemTags.find(tag => tag.id === tagId)?.label
                       ?? perk.conditions?.defenderChemTagLabels?.[tagId]
                       ?? tagId).join('/')}`
                  : ''}
              </Text>
              {!!perk.templateUnsupportedEffects?.length && (
                <Text style={{ color: colors.destructive, fontSize: 9, marginTop: 4, lineHeight: 14 }}>
                  Not automated from template: {perk.templateUnsupportedEffects.join(', ')}
                </Text>
              )}
            </View>
          ))}
          {filteredSavedPerks.length === 0 && (
            <Text testID="custom-perk-no-results" style={{ color: colors.mutedForeground, fontSize: 11, marginBottom: 8 }}>
              {customPerks.length ? 'No saved custom perks match these filters.' : 'No saved custom perks yet.'}
            </Text>
          )}
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, marginVertical: 8 }}>
            REMOVED CUSTOM PERKS
          </Text>
          {!deletedCustomPerks.length && (
            <Text style={{ color: colors.mutedForeground, fontSize: 11, paddingVertical: 8 }}>
              No removed custom perks.
            </Text>
          )}
          {deletedCustomPerks.map(perk => (
            <View key={perk.id} testID={`deleted-custom-perk-${perk.id}`} style={{
              borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 8,
            }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', flex: 1 }}>
                  {perk.name} · {perk.category}
                </Text>
                <TouchableOpacity
                  testID={`custom-perk-restore-${perk.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Restore custom perk ${perk.name}`}
                  onPress={() => restoreCustomPerk(perk)}
                >
                  <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>RESTORE</Text>
                </TouchableOpacity>
              </View>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                Restoring makes this perk selectable again and reactivates its ongoing effects.
              </Text>
            </View>
          ))}
        </ScrollView>
      )}

      {tab === 'statuses' && (
        <ScrollView nestedScrollEnabled style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <Field label="STATUS NAME" value={statusName} onChangeText={setStatusName} placeholder="Marked by the Ash" />
          {conflictingBuiltInStatusName && (
            <Text
              testID="campaign-status-built-in-name-conflict"
              style={{ color: colors.destructive, fontSize: 10, marginTop: -6, marginBottom: 8 }}
            >
              This name conflicts with the built-in condition “{conflictingBuiltInStatusName}”.
            </Text>
          )}
          <Field label="DESCRIPTION (OPTIONAL)" value={statusDescription} onChangeText={setStatusDescription} placeholder="A short note for the GM and players." multiline />
          <PanelButton label={editingStatusId ? 'SAVE STATUS' : 'ADD STATUS'} onPress={saveStatus} />
          {editingStatusId && <PanelButton label="CANCEL EDIT" onPress={resetStatus} />}
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, marginVertical: 8 }}>SAVED CAMPAIGN STATUSES</Text>
          {campaignStatuses.map(status => (
            <View key={status.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ color: status.retired ? colors.mutedForeground : colors.primary, fontFamily: 'Inter_700Bold', flex: 1 }}>
                  {status.name}{status.retired ? ' · REMOVED' : ''}
                </Text>
                {status.retired ? (
                  <>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Restore ${status.name}`}
                      onPress={() => saveCampaignStatuses(campaignStatuses.map(item =>
                        item.id === status.id ? { ...item, retired: false } : item))}
                    >
                      <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>RESTORE</Text>
                    </TouchableOpacity>
                    {(() => {
                      const usage = getCampaignStatusUsage(status.id);
                      const inUse = usage.characters > 0 || usage.perkConditions > 0;
                      return !inUse ? (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Permanently delete ${status.name}`}
                          onPress={() => permanentlyDeleteCampaignStatus(status)}
                        >
                          <Text style={{ color: colors.destructive, paddingHorizontal: 5 }}>DELETE</Text>
                        </TouchableOpacity>
                      ) : null;
                    })()}
                  </>
                ) : (
                  <>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Rename ${status.name}`} onPress={() => editStatus(status)}>
                      <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>EDIT</Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove ${status.name}`} onPress={() => {
                      saveCampaignStatuses(campaignStatuses.map(item =>
                        item.id === status.id ? { ...item, retired: true } : item));
                      if (editingStatusId === status.id) resetStatus();
                    }}>
                      <Text style={{ color: colors.destructive, paddingHorizontal: 5 }}>REMOVE</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
              <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>
                {status.description || 'Campaign status · no automatic effects'}
              </Text>
              {status.retired && (() => {
                const usage = getCampaignStatusUsage(status.id);
                const inUse = usage.characters > 0 || usage.perkConditions > 0;
                const referencingPerks = getCampaignStatusReferencingPerks(status.id, customPerks);
                return (
                  <>
                    <Text
                      testID={`campaign-status-usage-${status.id}`}
                      style={{ color: inUse ? colors.mutedForeground : colors.primary, fontSize: 9, marginTop: 3 }}
                    >
                      {inUse
                        ? `Still referenced: ${usage.characters} character${usage.characters === 1 ? '' : 's'} · ${usage.perkConditions} custom perk condition${usage.perkConditions === 1 ? '' : 's'}.`
                        : 'No saved character or custom perk references. Safe to delete permanently.'}
                    </Text>
                    {referencingPerks.length ? (
                      <View testID={`campaign-status-perks-${status.id}`} style={{ marginTop: 6 }}>
                        <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 9, marginBottom: 3 }}>
                          REFERENCED BY {referencingPerks.length} SAVED PERK{referencingPerks.length === 1 ? '' : 'S'}
                        </Text>
                        {referencingPerks.map(perk => (
                          <TouchableOpacity
                            key={perk.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${perk.name}, which references removed status ${status.name}`}
                            testID={`campaign-status-perk-reference-${status.id}-${perk.id}`}
                            onPress={() => {
                              if (section === 'statuses') setStatusManagerPanelOverride('perks');
                              else setCampaignTagManagerTab('perks');
                              editPerk(perk);
                            }}
                            style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
                          >
                            <Text style={{ color: colors.primary, fontSize: 10, textDecorationLine: 'underline' }}>
                              {perk.name} · EDIT
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ) : (
                      <Text
                        testID={`campaign-status-perks-empty-${status.id}`}
                        style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 5 }}
                      >
                        No saved custom perks reference this status.
                      </Text>
                    )}
                  </>
                );
              })()}
            </View>
          ))}
        </ScrollView>
      )}

      {tab === 'chems' && (
        <ScrollView nestedScrollEnabled style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <Field label="CHEM TAG NAME" value={chemTagName} onChangeText={setChemTagName} placeholder="Combat stimulants" testID="campaign-chem-tag-name" />
          <SelectableConditionMenu
            title="CHEM PROFILES (ANY MATCH)"
            buttonLabel="SELECT CHEM PROFILES"
            testID="campaign-chem-tag-profiles"
            options={chemProfileChoices.map(chem => ({ id: chem.id, label: chem.name }))}
            selectedIds={chemTagChemIds.filter(chemId => chemProfileChoices.some(chem => chem.id === chemId))}
            onToggle={chemId => setChemTagChemIds(current => current.includes(chemId)
              ? current.filter(id => id !== chemId)
              : [...current, chemId])}
          />
          {chemTagChemIds.filter(chemId => !chemProfileChoices.some(chem => chem.id === chemId)).map(chemId => (
            <View
              key={chemId}
              testID={`campaign-chem-tag-missing-${chemId}`}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}
            >
              <Text style={{ color: colors.mutedForeground, fontSize: 10, flex: 1 }}>
                Missing profile: {chemTagChemLabels[chemId] ?? chemId}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Remove missing profile ${chemTagChemLabels[chemId] ?? chemId}`}
                testID={`campaign-chem-tag-missing-remove-${chemId}`}
                onPress={() => {
                  setChemTagChemIds(current => current.filter(id => id !== chemId));
                  setChemTagChemLabels(current => {
                    const { [chemId]: _removed, ...remaining } = current;
                    return remaining;
                  });
                }}
              >
                <Text style={{ color: colors.destructive, paddingHorizontal: 8 }}>REMOVE</Text>
              </TouchableOpacity>
            </View>
          ))}
          {!!chemTagError && (
            <Text testID="campaign-chem-tag-error" style={{ color: colors.destructive, fontSize: 10, marginBottom: 8 }}>
              {chemTagError}
            </Text>
          )}
          <PanelButton
            label={editingChemTagId ? 'SAVE CHEM TAG' : 'ADD CHEM TAG'}
            testID="campaign-chem-tag-save"
            onPress={saveChemTag}
          />
          {editingChemTagId && <PanelButton label="CANCEL EDIT" onPress={resetChemTag} />}
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, marginVertical: 8 }}>
            SAVED CAMPAIGN CHEM TAGS
          </Text>
          {!campaignChemTags.length && (
            <Text style={{ color: colors.mutedForeground, fontSize: 11, paddingVertical: 12 }}>
              No chem tags yet. Add a tag and select the chem profiles it should match.
            </Text>
          )}
          {campaignChemTags.map(tag => {
            const referencingPerks = tag.retired
              ? customPerks.filter(perk => perk.conditions?.defenderChemTags?.includes(tag.id))
              : [];
            return (
              <View key={tag.id} testID={`campaign-chem-tag-${tag.id}`} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 9 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold' }}>
                      {tag.label}{tag.retired ? ' · RETIRED' : ''}
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>
                      {tag.chemIds.map(chemId => {
                        const profile = chemProfileChoices.find(chem => chem.id === chemId);
                        return profile?.name ?? `Missing profile: ${tag.chemLabels?.[chemId] ?? chemId}`;
                      }).join(', ')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${tag.label}`}
                    testID={`campaign-chem-tag-edit-${tag.id}`}
                    onPress={() => editChemTag(tag)}
                  >
                    <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>EDIT</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`${tag.retired ? 'Restore' : 'Retire'} ${tag.label}`}
                    testID={`campaign-chem-tag-retire-${tag.id}`}
                    onPress={() => saveCampaignChemTags(campaignChemTags.map(item =>
                      item.id === tag.id ? { ...item, retired: !item.retired } : item))}
                  >
                    <Text style={{ color: tag.retired ? colors.primary : colors.destructive, paddingHorizontal: 5 }}>
                      {tag.retired ? 'RESTORE' : 'RETIRE'}
                    </Text>
                  </TouchableOpacity>
                </View>
                {tag.retired && (
                  <View style={{ marginTop: 4 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 14 }}>
                      Existing perk conditions still match this tag. Edit those perks to remove the condition, or restore this tag for new selections.
                    </Text>
                    {referencingPerks.length ? (
                      <View style={{ marginTop: 6 }}>
                        <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 9, marginBottom: 3 }}>
                          REFERENCED BY {referencingPerks.length} SAVED PERK{referencingPerks.length === 1 ? '' : 'S'}
                        </Text>
                        {referencingPerks.map(perk => (
                          <TouchableOpacity
                            key={perk.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${perk.name}, which references retired chem tag ${tag.label}`}
                            testID={`campaign-chem-tag-perk-reference-${tag.id}-${perk.id}`}
                            onPress={() => {
                              setCampaignTagManagerTab('perks');
                              editPerk(perk);
                            }}
                            style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
                          >
                            <Text style={{ color: colors.primary, fontSize: 10, textDecorationLine: 'underline' }}>
                              {perk.name} · EDIT
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ) : (
                      <Text
                        testID={`campaign-chem-tag-perk-reference-empty-${tag.id}`}
                        style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 5 }}
                      >
                        No saved perks reference this tag.
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}

      {tab === 'tags' && (
        <ScrollView nestedScrollEnabled style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 10, lineHeight: 15 }}>
            Retired tags are hidden from new selections. Existing equipment, mod, and perk references keep their stable IDs and can still be removed from those editors.
          </Text>
          {!campaignRuleTags.length && (
            <Text style={{ color: colors.mutedForeground, fontSize: 11, paddingVertical: 16 }}>
              No campaign-defined equipment tags yet. Add one from a weapon, armor, mod, or perk editor.
            </Text>
          )}
          {campaignRuleTags.map(tag => {
            const usage = getRuleTagUsage(tag.id);
            const usageItems = getRuleTagUsageItems(tag.id);
            const usageCategories = [
              { key: 'weapons' as const, label: 'Weapons', items: usageItems.weapons },
              { key: 'armor' as const, label: 'Armor', items: usageItems.armor },
              { key: 'weaponMods' as const, label: 'Mods', items: usageItems.weaponMods },
              { key: 'perkConditions' as const, label: 'Perk conditions', items: usageItems.perkConditions },
            ];
            const expandedCategory = expandedRuleTagUsage?.tagId === tag.id
              ? expandedRuleTagUsage.category
              : null;
            const expandedItems = expandedCategory ? usageItems[expandedCategory] : [];
            return (
              <View key={tag.id} testID={`campaign-rule-tag-${tag.id}`} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 9 }}>
                {editingRuleTagId === tag.id ? (
                  <>
                    <Field label="TAG LABEL" value={ruleTagLabel} onChangeText={setRuleTagLabel} placeholder="Tag name" />
                    {!!ruleTagError && (
                      <Text testID="campaign-rule-tag-error" style={{ color: colors.destructive, fontSize: 10, marginBottom: 8 }}>
                        {ruleTagError}
                      </Text>
                    )}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                      <PanelButton label="SAVE LABEL" onPress={saveRuleTagLabel} />
                      <PanelButton label="CANCEL" onPress={() => { setEditingRuleTagId(null); setRuleTagLabel(''); setRuleTagError(''); }} />
                    </View>
                  </>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: tag.retired ? colors.mutedForeground : colors.primary, fontFamily: 'Inter_700Bold' }}>
                        {tag.label}{tag.retired ? ' · RETIRED' : ''}
                      </Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>
                        {tag.appliesTo === 'both' ? 'Weapon and armor' : tag.appliesTo === 'weapon' ? 'Weapon' : 'Armor'} · ID {tag.id}
                      </Text>
                      <View
                        testID={`campaign-rule-tag-usage-${tag.id}`}
                        style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 5, gap: 5 }}
                      >
                        {usageCategories.map(category => {
                          const count = usage[category.key];
                          const available = count > 0;
                          const selected = expandedCategory === category.key;
                          return (
                            <TouchableOpacity
                              key={category.key}
                              accessibilityRole={available ? 'button' : undefined}
                              accessibilityLabel={available
                                ? `${category.label}, ${count} items using ${tag.label}`
                                : `${category.label}, no items using ${tag.label}`}
                              disabled={!available}
                              testID={`campaign-rule-tag-usage-category-${tag.id}-${category.key}`}
                              onPress={() => setExpandedRuleTagUsage(selected
                                ? null
                                : { tagId: tag.id, category: category.key })}
                              style={{
                                borderWidth: 1,
                                borderColor: selected ? colors.primary : colors.border,
                                borderRadius: 10,
                                paddingHorizontal: 7,
                                paddingVertical: 3,
                                opacity: available ? 1 : 0.55,
                              }}
                            >
                              <Text style={{ color: selected ? colors.primary : colors.mutedForeground, fontSize: 9 }}>
                                {category.label} {count}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      {expandedCategory && (
                        <View
                          testID={`campaign-rule-tag-usage-items-${tag.id}-${expandedCategory}`}
                          style={{
                            borderLeftWidth: 2,
                            borderLeftColor: colors.primary,
                            marginTop: 7,
                            paddingLeft: 8,
                          }}
                        >
                          <Text style={{ color: colors.mutedForeground, fontSize: 9, marginBottom: 3 }}>
                            {usageCategories.find(category => category.key === expandedCategory)?.label} using this tag
                          </Text>
                          {expandedItems.length
                            ? expandedItems.map(item => (
                              <Text
                                key={item.id}
                                testID={`campaign-rule-tag-usage-item-${tag.id}-${expandedCategory}-${item.id}`}
                                style={{ color: colors.foreground, fontSize: 10, paddingVertical: 2 }}
                              >
                                {item.name}
                              </Text>
                            ))
                            : (
                              <Text
                                testID={`campaign-rule-tag-usage-empty-${tag.id}-${expandedCategory}`}
                                style={{ color: colors.mutedForeground, fontSize: 9 }}
                              >
                                No items currently reference this tag.
                              </Text>
                            )}
                        </View>
                      )}
                    </View>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Rename ${tag.label}`}
                      testID={`campaign-rule-tag-rename-${tag.id}`}
                      onPress={() => { setEditingRuleTagId(tag.id); setRuleTagLabel(tag.label); setRuleTagError(''); }}
                    >
                      <Text style={{ color: colors.primary, paddingHorizontal: 8 }}>RENAME</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${tag.retired ? 'Restore' : 'Retire'} ${tag.label}`}
                      testID={`campaign-rule-tag-retire-${tag.id}`}
                      onPress={() => tag.retired
                        ? changeRules({
                          campaignRuleTags: campaignRuleTags.map(item =>
                            item.id === tag.id ? { ...item, retired: false } : item),
                        })
                        : retireCampaignRuleTag(tag)}
                    >
                      <Text style={{ color: tag.retired ? colors.primary : colors.destructive, paddingHorizontal: 5 }}>
                        {tag.retired ? 'RESTORE' : 'RETIRE'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  if (section === 'mods') return panel;

  return (
    <>
      <Modal
        visible={visible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={onClose}
      >
        <View style={{ flex: 1, paddingTop: Math.max(insets.top, Platform.OS === 'web' ? 12 : 36), paddingBottom: insets.bottom, backgroundColor: colors.background }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}>
            <TouchableOpacity
              testID={section === 'campaign-tags' ? 'campaign-tag-manager-close' : 'custom-perk-manager-close'}
              accessibilityRole="button"
              accessibilityLabel={section === 'campaign-tags' ? 'Close campaign tag manager' : 'Close custom rules manager'}
              onPress={onClose}
              style={{ padding: 4, marginRight: 10 }}
            >
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.5 }}>
                {section === 'campaign-tags' ? 'CAMPAIGN TAG MANAGER' : tab === 'perks' ? 'CUSTOM PERK MANAGER' : tab === 'statuses' ? 'CAMPAIGN STATUS MANAGER' : tab === 'chems' ? 'CAMPAIGN CHEM TAG MANAGER' : 'CAMPAIGN EQUIPMENT TAG MANAGER'}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                {section === 'campaign-tags'
                  ? 'Manage campaign equipment tags and chem condition tags.'
                  : tab === 'perks'
                  ? 'Create, edit, and manage campaign perks.'
                  : tab === 'statuses'
                    ? 'Add, rename, and remove campaign-specific statuses.'
                    : tab === 'chems'
                      ? 'Group chem profiles under reusable condition tags.'
                      : 'Rename or retire campaign weapon and armor tags.'}
              </Text>
            </View>
          </View>
          <View style={{ flex: 1, padding: 12 }}>
            {section === 'statuses' && statusManagerPanelOverride === 'perks' && (
              <TouchableOpacity
                testID="campaign-status-perks-back"
                accessibilityRole="button"
                accessibilityLabel="Back to campaign statuses"
                onPress={() => setStatusManagerPanelOverride(null)}
                style={{ alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 4 }}
              >
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                  BACK TO STATUSES
                </Text>
              </TouchableOpacity>
            )}
            {section === 'campaign-tags' && (
              <View testID="campaign-tag-manager-tabs" style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {([
                  { id: 'tags', label: 'EQUIPMENT TAGS', testID: 'campaign-tag-manager-equipment-tab' },
                  { id: 'chems', label: 'CHEM TAGS', testID: 'campaign-tag-manager-chem-tab' },
                  { id: 'perks', label: 'CUSTOM PERKS', testID: 'campaign-tag-manager-perks-tab' },
                ] as const).map(item => {
                  const selected = tab === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      testID={item.testID}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setCampaignTagManagerTab(item.id)}
                      style={{
                        flex: 1, alignItems: 'center', justifyContent: 'center',
                        paddingVertical: 10, borderRadius: colors.radius, borderWidth: 1,
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? `${colors.primary}22` : colors.card,
                      }}
                    >
                      <Text style={{ color: selected ? colors.primary : colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            {panel}
          </View>
        </View>
      </Modal>
      {section === 'perks' && (
        <PerkTemplatePicker
          visible={showTemplatePicker}
          onClose={() => setShowTemplatePicker(false)}
          onSelect={usePerkTemplate}
        />
      )}
    </>
  );
}
