import React, { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  Image, Modal, Platform, ScrollView, View, useWindowDimensions,
} from 'react-native';
import { LocalizedAlert as Alert, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity, localizedConfirm } from '@/components/LocalizedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { useApp } from '@/context/AppContext';
import { useAppTour } from '@/context/AppTourContext';
import { AppTourTarget } from '@/components/AppTourTarget';
import { AppTourGuideLayer } from '@/components/AppTourOverlay';
import { ScrollableTabStrip } from '@/components/ScrollableTabStrip';
import { BestiaryTemplate, BestiaryCategory, CampaignRaceTag, CharacterSkills, SPECIALStats, DEFAULT_SKILLS, NaturalProtection, EMPTY_NATURAL_PROTECTION, Armor, DamageType, DAMAGE_TYPE_NAMES, CombatVoiceProfileId, CatalogPortraitSelection } from '@/context/types';
import { applyBestiaryCatalogPortraits, bestiaryColumnCount, BUILT_IN_BESTIARY, BESTIARY_CATEGORIES, filterBestiaryTemplates, resolveBestiaryTemplates, spawnBestiaryTemplate } from '@/data/bestiary';
import { getBestiaryCombatSoundProfileId } from '@/data/combatSoundProfiles';
import { getCombatVoiceProfile } from '@/data/combatSoundProfiles';
import { CombatVoiceProfileModal } from '@/components/CombatVoiceProfileModal';
import { calcMaxHP, calcMaxAP, calcBaseAC, calcSequence, calcBaseSkills } from '@/data/derived';
import { BUILT_IN_RACE_TAGS, getSelectableRaceTags, RACES, getRaceById } from '@/data/races';
import { BUILT_IN_ENEMY_LOOT_TABLE_IDS } from '@/data/campaignLoot';
import { computeCombinedProtection } from '@/data/armor';
import { defaultRaceCardBackground, defaultRaceCardBackgroundOffset, defaultRacePortrait, defaultRaceCardPortraitFraming } from '@/data/raceStandees';
import { CatalogImageEditor } from '@/components/CatalogImageEditor';
import { MouseDraggableFlatList } from '@/components/MouseDraggableFlatList';
import { PortraitCardBackground } from '@/components/PortraitCardBackground';
import { RacePortraitCardArt } from '@/components/RacePortraitCardArt';

const genId = () => Date.now().toString() + Math.random().toString(36).substr(2, 9);

// ─── Helpers ─────────────────────────────────────────────────────────────────
const SKILL_SHORTHAND: (keyof CharacterSkills)[] = ['smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed'];
const SKILL_SHORT_LABELS: Partial<Record<keyof CharacterSkills, string>> = {
  smallGuns: 'SG', bigGuns: 'BG', energyWeapons: 'EW', meleeWeapons: 'MW', unarmed: 'UN',
};

const DEFAULT_SPECIAL: SPECIALStats = { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 };

// 5 damage types keyed to NaturalProtection / Armor fields
const NP_TYPES: { type: DamageType; dtKey: keyof NaturalProtection; drKey: keyof NaturalProtection }[] = [
  { type: 'normal', dtKey: 'dtNormal', drKey: 'drNormal' },
  { type: 'laser', dtKey: 'dtLaser', drKey: 'drLaser' },
  { type: 'fire', dtKey: 'dtFire', drKey: 'drFire' },
  { type: 'plasma', dtKey: 'dtPlasma', drKey: 'drPlasma' },
  { type: 'explosion', dtKey: 'dtExplosion', drKey: 'drExplosion' },
];

// Combined DT/DR for a damage type from natural protection + body + helmet
function combinedProtectionFor(
  np: NaturalProtection | undefined,
  body: Armor | undefined,
  helmet: Armor | undefined,
  t: { type: DamageType; dtKey: keyof NaturalProtection; drKey: keyof NaturalProtection },
): { dt: number; dr: number } {
  const armor = computeCombinedProtection(body, helmet, t.type);
  const npDt = np ? (np[t.dtKey] as number) : 0;
  const npDr = np ? (np[t.drKey] as number) : 0;
  return { dt: armor.dt + npDt, dr: armor.dr + npDr };
}

// ─── Bestiary detail page ────────────────────────────────────────────────────
function BestiaryDetailModal({ template, visible, onClose, onSpawn, onSetPortrait, onEdit, onDelete, allWeapons, allArmor }: {
  template: BestiaryTemplate | null; visible: boolean;
  onClose: () => void; onSpawn: (name: string) => void;
  onSetPortrait: (selection: import('@/context/types').CatalogPortraitSelection) => void;
  onEdit?: () => void; onDelete?: () => void;
  allWeapons: import('@/context/types').Weapon[];
  allArmor: Armor[];
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const mobileWebLandscape = useMobileWebLandscape();
  const [customName, setCustomName] = useState('');
  const [cropDragging, setCropDragging] = useState(false);
  useEffect(() => {
    setCustomName('');
  }, [template?.id, visible]);
  if (!template) return null;
  const spawnName = customName.trim() || template.name;
  const attacks = (template.naturalAttacks ?? []).map(attack => ({
    ...attack,
    weapon: allWeapons.find(w => w.id === attack.weaponId),
  })).filter(attack => !!attack.weapon);
  const spawnBody = allArmor.find(a => a.id === template.equippedBodyArmorId);
  const spawnHelmet = allArmor.find(a => a.id === template.equippedHelmetId);
  const carriedWeapons = (template.inventoryWeaponIds ?? [])
    .map(id => allWeapons.find(weapon => weapon.id === id))
    .filter((weapon): weapon is NonNullable<typeof weapon> => !!weapon);
  const equippedWeapon = template.equippedWeaponId
    ? allWeapons.find(weapon => weapon.id === template.equippedWeaponId)
    : undefined;
  const skills = Object.entries(template.skills)
    .filter(([, value]) => Number(value) > 0)
    .sort(([a], [b]) => a.localeCompare(b));

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: mobileWebLandscape ? 6 : insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: mobileWebLandscape ? 10 : 16, paddingVertical: mobileWebLandscape ? 5 : 12, borderBottomWidth: 1, borderColor: colors.border }}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to Bestiary" onPress={onClose} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="arrow-left" size={21} color={colors.primary} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>BESTIARY ENTRY</Text>
            <Text style={{ fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.primary }} numberOfLines={1}>{template.name}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close Bestiary entry" onPress={onClose} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="x" size={21} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>

        <ScrollView
          scrollEnabled={!cropDragging}
          contentContainerStyle={{ padding: mobileWebLandscape ? 10 : 16, paddingBottom: 24, gap: mobileWebLandscape ? 10 : 14 }}
        >
          <CatalogImageEditor
            uri={template.portrait}
            name={template.name}
            portraitFit={template.portraitFit}
            portraitOffset={template.portraitOffset}
            onChange={onSetPortrait}
            onDragStateChange={setCropDragging}
            testID={`bestiary-photo-${template.id}`}
          />
          {template.description && (
            <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
              {template.description}
            </Text>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[
              ['HP', template.maxHp], ['AC', template.armorClass], ['AP', template.maxAP],
              ['SEQ', template.sequence], ['XP', template.xpValue ?? '—'],
              ['CC', template.criticalChance === undefined ? '—' : `${template.criticalChance}%`],
            ].map(([l, v]) => (
              <View key={l} style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>{l}</Text>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary }}>{v}</Text>
              </View>
            ))}
          </View>

          <View style={{ padding: 12, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>RESISTANCES</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Text style={{ fontSize: 12, color: colors.foreground }}>Poison {template.poisonResistance ?? 0}%</Text>
              <Text style={{ fontSize: 12, color: colors.foreground }}>Radiation {template.radiationResistance}%</Text>
              <Text style={{ fontSize: 12, color: colors.foreground }}>Gas {template.gasResistance}/{template.gasResistanceSecondary ?? 0}</Text>
              <Text style={{ fontSize: 12, color: colors.foreground }}>Electricity {template.electricityResistance}%</Text>
            </View>
          </View>

          <View style={{ padding: 12, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>DAMAGE PROTECTION</Text>
            {NP_TYPES.map(t => {
              const c = combinedProtectionFor(template.naturalProtection, spawnBody, spawnHelmet, t);
              return (
                <View key={t.type} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 1, borderColor: colors.border }}>
                  <Text style={{ fontSize: 12, color: colors.foreground }}>{DAMAGE_TYPE_NAMES[t.type]}</Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>DT {c.dt} · DR {c.dr}%</Text>
                </View>
              );
            })}
          </View>

          <View style={{ padding: 12, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>SKILLS</Text>
            {skills.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {skills.map(([skill, value]) => {
                  const name = skill.replace(/([A-Z])/g, ' $1').replace(/^./, first => first.toUpperCase());
                  return (
                    <View key={skill} style={{ paddingHorizontal: 8, paddingVertical: 5, backgroundColor: colors.secondary, borderRadius: 5 }}>
                      <Text style={{ fontSize: 10, color: colors.mutedForeground }}>{name}</Text>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{value}%</Text>
                    </View>
                  );
                })}
              </View>
            ) : <Text style={{ fontSize: 12, color: colors.mutedForeground }}>No listed skills.</Text>}
          </View>

          <View style={{ padding: 12, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>EQUIPMENT & ATTACKS</Text>
            {spawnBody && <Text style={{ fontSize: 12, color: colors.foreground }}>Body armor: {spawnBody.name}</Text>}
            {spawnHelmet && <Text style={{ fontSize: 12, color: colors.foreground }}>Helmet: {spawnHelmet.name}</Text>}
            {attacks.map(({ weapon, hitChance, notes }) => weapon && (
              <Text key={weapon.id} style={{ fontSize: 12, lineHeight: 18, color: colors.foreground }}>
                {weapon.name}: {hitChance}% · {weapon.apSingle} AP · {weapon.damageDieCount}d{weapon.damageDie} {DAMAGE_TYPE_NAMES[weapon.damageType]}{notes ? ` · ${notes}` : ''}
              </Text>
            ))}
            {!attacks.length && equippedWeapon && (
              <Text style={{ fontSize: 12, color: colors.foreground }}>
                Equipped weapon: {equippedWeapon.name} · {equippedWeapon.damageDieCount}d{equippedWeapon.damageDie} {DAMAGE_TYPE_NAMES[equippedWeapon.damageType]}
              </Text>
            )}
            {carriedWeapons.length > 0 && (
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Carried: {carriedWeapons.map(weapon => weapon.name).join(', ')}
              </Text>
            )}
            {!spawnBody && !spawnHelmet && !attacks.length && !equippedWeapon && carriedWeapons.length === 0 && (
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>No equipment or attacks listed.</Text>
            )}
          </View>
        </ScrollView>

        <View style={{ paddingHorizontal: mobileWebLandscape ? 10 : 16, paddingTop: mobileWebLandscape ? 6 : 10, paddingBottom: Math.max(insets.bottom, mobileWebLandscape ? 6 : 12), gap: mobileWebLandscape ? 6 : 10, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
          <TextInput
            style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 14, paddingVertical: mobileWebLandscape ? 6 : 10, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}
            placeholder={`Custom name (default: ${template.name})`}
            placeholderTextColor={colors.mutedForeground}
            value={customName}
            onChangeText={setCustomName}
          />

          {(onEdit || onDelete) && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {onEdit && (
                <TouchableOpacity
                  accessibilityRole="button"
                  testID={`bestiary-edit-${template.id}`}
                  onPress={onEdit}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}
                >
                  <Feather name="edit-2" size={14} color={colors.primary} />
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.7 }}>EDIT ENTRY</Text>
                </TouchableOpacity>
              )}
              {onDelete && (
                <TouchableOpacity
                  accessibilityRole="button"
                  testID={`bestiary-remove-${template.id}`}
                  onPress={onDelete}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, backgroundColor: colors.destructive + '12' }}
                >
                  <Feather name="trash-2" size={14} color={colors.destructive} />
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 0.7 }}>REMOVE ENTRY</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <AppTourTarget id="bestiary.spawn">
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: mobileWebLandscape ? 9 : 14, borderRadius: colors.radius, backgroundColor: colors.primary }}
              onPress={() => { onSpawn(spawnName); setCustomName(''); onClose(); }}
            >
              <Feather name="plus-circle" size={16} color={colors.primaryForeground} />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primaryForeground }}>SPAWN TO CHARACTERS</Text>
            </TouchableOpacity>
          </AppTourTarget>
        </View>
      </View>
      <AppTourGuideLayer layer="bestiary-spawn-modal" visible={visible} onTourDismiss={onClose} />
    </Modal>
  );
}

// ─── Custom NPC Form Modal ─────────────────────────────────────────────────────
function CustomNPCModal({ visible, onClose, onSave, editTemplate, allWeapons, allArmor, customVoiceProfiles, onSaveVoiceProfiles, campaignRaceTags }: {
  visible: boolean; onClose: () => void;
  onSave: (t: BestiaryTemplate) => void;
  editTemplate?: BestiaryTemplate | null;
  allWeapons: import('@/context/types').Weapon[];
  allArmor: Armor[];
  customVoiceProfiles: import('@/context/types').CustomCombatVoiceProfile[];
  onSaveVoiceProfiles: (profiles: import('@/context/types').CustomCombatVoiceProfile[]) => void;
  campaignRaceTags: CampaignRaceTag[];
}) {
  const colors = useColors();
  const mobileWebLandscape = useMobileWebLandscape();
  const [name, setName] = useState(editTemplate?.name ?? '');
  const [category, setCategory] = useState<BestiaryCategory>(editTemplate?.category ?? 'custom');
  const [description, setDescription] = useState(editTemplate?.description ?? '');
  const [portraitSelection, setPortraitSelection] = useState<CatalogPortraitSelection>({
    portrait: editTemplate?.portrait,
    portraitFit: editTemplate?.portraitFit ?? 'cover',
    portraitOffset: editTemplate?.portraitOffset ?? { x: 0.5, y: 0.5 },
  });
  const [portraitCropDragging, setPortraitCropDragging] = useState(false);
  const [special, setSpecial] = useState<SPECIALStats>(editTemplate?.special ?? { ...DEFAULT_SPECIAL });
  const [skills, setSkills] = useState<CharacterSkills>(editTemplate?.skills ?? { ...DEFAULT_SKILLS });
  const [maxHp, setMaxHp] = useState(editTemplate?.maxHp ?? 30);
  const [maxAP, setMaxAP] = useState(editTemplate?.maxAP ?? 8);
  const [sequence, setSequence] = useState(editTemplate?.sequence ?? calcSequence(editTemplate?.special ?? DEFAULT_SPECIAL));
  const [radRes, setRadRes] = useState(editTemplate?.radiationResistance ?? 0);
  const [weaponId, setWeaponId] = useState(editTemplate?.equippedWeaponId ?? '');
  const [bodyArmorId, setBodyArmorId] = useState(editTemplate?.equippedBodyArmorId ?? '');
  const [helmetId, setHelmetId] = useState(editTemplate?.equippedHelmetId ?? '');
  const [naturalProtection, setNaturalProtection] = useState<NaturalProtection>(editTemplate?.naturalProtection ?? { ...EMPTY_NATURAL_PROTECTION });
  const [usesDerivedArmorClass, setUsesDerivedArmorClass] = useState(editTemplate?.usesDerivedArmorClass !== false);
  const [useComputed, setUseComputed] = useState(false);
  const [tab, setTab] = useState<'basics' | 'tags' | 'special' | 'skills' | 'protect'>('basics');
  const [raceTags, setRaceTags] = useState<string[]>(editTemplate?.raceTags ?? []);
  const [showPreset, setShowPreset] = useState(false);
  const [showWeaponPicker, setShowWeaponPicker] = useState(false);
  const [showBodyPicker, setShowBodyPicker] = useState(false);
  const [showHelmetPicker, setShowHelmetPicker] = useState(false);
  const [selectedSoundProfileId, setSelectedSoundProfileId] = useState<CombatVoiceProfileId | null>(editTemplate?.combatSoundProfileId ?? null);
  const [showVoiceProfileModal, setShowVoiceProfileModal] = useState(false);

  const applyTemplateFields = (t: BestiaryTemplate, nameOverride?: string) => {
    setName(nameOverride ?? t.name);
    setCategory(t.category);
    setDescription(t.description ?? '');
    setPortraitSelection({
      portrait: t.portrait,
      portraitFit: t.portraitFit ?? 'cover',
      portraitOffset: t.portraitOffset ?? { x: 0.5, y: 0.5 },
    });
    setRaceTags([...new Set(t.raceTags ?? [])]);
    setSpecial({ ...t.special });
    setSkills({ ...t.skills });
    setMaxHp(t.maxHp);
    setMaxAP(t.maxAP);
    setSequence(t.sequence);
    setRadRes(t.radiationResistance);
    setWeaponId(t.equippedWeaponId ?? '');
    setBodyArmorId(t.equippedBodyArmorId ?? '');
    setHelmetId(t.equippedHelmetId ?? '');
    setNaturalProtection(t.naturalProtection ? { ...t.naturalProtection } : { ...EMPTY_NATURAL_PROTECTION });
    setUsesDerivedArmorClass(t.usesDerivedArmorClass !== false);
    setSelectedSoundProfileId(t.combatSoundProfileId ?? null);
  };

  React.useEffect(() => {
    if (!visible) return;
    setUseComputed(false);
    setTab('basics');
    setShowPreset(false);
    setShowWeaponPicker(false);
    setShowBodyPicker(false);
    setShowHelmetPicker(false);
    if (editTemplate) {
      applyTemplateFields(editTemplate);
    } else {
      setName('');
      setCategory('custom');
      setDescription('');
      setPortraitSelection({
        portrait: undefined,
        portraitFit: 'cover',
        portraitOffset: { x: 0.5, y: 0.5 },
      });
      setRaceTags([]);
      setSpecial({ ...DEFAULT_SPECIAL });
      setSkills({ ...DEFAULT_SKILLS });
      setMaxHp(30);
      setMaxAP(8);
      setSequence(calcSequence(DEFAULT_SPECIAL));
      setRadRes(0);
      setWeaponId('');
      setBodyArmorId('');
      setHelmetId('');
      setNaturalProtection({ ...EMPTY_NATURAL_PROTECTION });
      setUsesDerivedArmorClass(true);
      setSelectedSoundProfileId(null);
    }
  }, [visible]);

  // Auto-compute derived stats when useComputed is on
  React.useEffect(() => {
    if (useComputed) {
      setMaxHp(calcMaxHP(special, 1));
      setMaxAP(calcMaxAP(special));
      setSequence(calcSequence(special));
      setSkills(calcBaseSkills(special));
    }
  }, [special, useComputed]);

  const bodyArmor = allArmor.find(a => a.id === bodyArmorId);
  const helmet = allArmor.find(a => a.id === helmetId);
  const bodyArmorList = allArmor.filter(a => a.slot === 'body');
  const helmetList = allArmor.filter(a => a.slot === 'helmet');

  // Natural AC is a separate contribution, included once in the preview total.
  const naturalAC = naturalProtection.armorClass ?? 0;
  const derivedAC = special.agility + naturalAC + (bodyArmor?.acBonus ?? 0) + (helmet?.acBonus ?? 0);

  const setNP = (dtKey: keyof NaturalProtection, drKey: keyof NaturalProtection, field: 'dt' | 'dr', delta: number) => {
    setNaturalProtection(np => {
      const key = field === 'dt' ? dtKey : drKey;
      const max = field === 'dt' ? 50 : 90;
      return { ...np, [key]: Math.max(0, Math.min(max, (np[key] as number) + delta)) };
    });
  };

  const SPECIAL_KEYS = Object.keys(special) as (keyof SPECIALStats)[];
  const COMBAT_SKILLS: (keyof CharacterSkills)[] = ['smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed', 'throwing'];
  const SUPPORT_SKILLS: (keyof CharacterSkills)[] = ['firstAid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair', 'speech', 'barter', 'gambling', 'outdoorsman', 'pilot'];
  const SKILL_LABELS: Record<keyof CharacterSkills, string> = {
    smallGuns: 'Small Guns', bigGuns: 'Big Guns', energyWeapons: 'Energy Weapons',
    meleeWeapons: 'Melee Weapons', unarmed: 'Unarmed', throwing: 'Throwing',
    firstAid: 'First Aid', doctor: 'Doctor', sneak: 'Sneak', lockpick: 'Lockpick',
    steal: 'Steal', traps: 'Traps', science: 'Science', repair: 'Repair',
    speech: 'Speech', barter: 'Barter', gambling: 'Gambling', outdoorsman: 'Outdoorsman',
    pilot: 'Pilot',
  };

  const hasNaturalProtection = naturalAC > 0 || NP_TYPES.some(t => (naturalProtection[t.dtKey] as number) > 0 || (naturalProtection[t.drKey] as number) > 0);

  const handleSave = () => {
    if (!name.trim()) { Alert.alert('Name required'); return; }
    const t: BestiaryTemplate = {
      ...(editTemplate ?? {}),
      id: editTemplate?.id ?? genId(),
      name: name.trim(), category, description,
      special, maxHp, armorClass: derivedAC, usesDerivedArmorClass, maxAP, sequence, skills,
      equippedWeaponId: weaponId || undefined,
      equippedBodyArmorId: bodyArmorId || undefined,
      equippedHelmetId: helmetId || undefined,
      naturalProtection: hasNaturalProtection ? naturalProtection : undefined,
      combatSoundProfileId: selectedSoundProfileId ?? undefined,
      ...portraitSelection,
      radiationResistance: radRes, gasResistance: 0, electricityResistance: 0,
      raceTags: raceTags.length ? [...new Set(raceTags)] : undefined,
      isCustom: editTemplate?.isCustom ?? true,
    };
    onSave(t);
  };

  return (
    <>
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: mobileWebLandscape ? 'center' : 'flex-end', padding: mobileWebLandscape ? 8 : 0 }}>
        <View style={{ maxHeight: mobileWebLandscape ? '98%' : '95%', width: mobileWebLandscape ? '96%' : undefined, alignSelf: mobileWebLandscape ? 'center' : 'stretch', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: mobileWebLandscape ? 8 : 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>
              {editTemplate ? (editTemplate.isCustom ? 'EDIT CUSTOM NPC' : 'EDIT PRE-MADE NPC') : 'CREATE CUSTOM NPC'}
            </Text>
            <TouchableOpacity testID="custom-npc-close" accessibilityRole="button" accessibilityLabel="Close custom NPC editor" onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>

          {/* Copy from template */}
          <View style={{ paddingHorizontal: mobileWebLandscape ? 10 : 16, paddingTop: mobileWebLandscape ? 6 : 12, gap: 8 }}>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}
              onPress={() => setShowPreset(v => !v)}
            >
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>COPY FROM TEMPLATE</Text>
              <Feather name={showPreset ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            {showPreset && (
              <View style={{ maxHeight: 180, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                <ScrollView>
                  {BUILT_IN_BESTIARY.map(t => (
                    <TouchableOpacity key={t.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => { applyTemplateFields(t); setShowPreset(false); }}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{t.name}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{BESTIARY_CATEGORIES.find(c => c.id === t.category)?.label} · HP {t.maxHp} · AP {t.maxAP}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}
          </View>

          {/* Tab bar */}
          <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border }}>
            {(['basics', 'tags', 'special', 'skills', 'protect'] as const).map(t => (
              <TouchableOpacity key={t} style={{ flex: 1, paddingVertical: 12, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: tab === t ? colors.primary : 'transparent' }} onPress={() => setTab(t)}>
                <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: tab === t ? colors.primary : colors.mutedForeground, letterSpacing: 0.5 }}>{t === 'protect' ? 'DT/DR' : t.toUpperCase()}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView
            testID="custom-npc-scroll"
            scrollEnabled={!portraitCropDragging}
            style={mobileWebLandscape ? { flex: 1, minHeight: 0 } : { flexShrink: 1 }}
            contentContainerStyle={{ padding: mobileWebLandscape ? 10 : 16, gap: 12, paddingBottom: 100 }}
            keyboardShouldPersistTaps="handled"
          >
            {tab === 'basics' && (
              <>
                <TextInput
                  style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 12, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 16 }}
                  placeholder="NPC Name*" placeholderTextColor={colors.mutedForeground}
                  testID="custom-npc-name"
                  value={name} onChangeText={setName}
                />
                <TextInput
                  style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 12, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, minHeight: 60, textAlignVertical: 'top' }}
                  placeholder="Description (optional)" placeholderTextColor={colors.mutedForeground}
                  value={description} onChangeText={setDescription} multiline
                />
                <CatalogImageEditor
                  uri={portraitSelection.portrait}
                  name={name || 'NPC'}
                  portraitFit={portraitSelection.portraitFit}
                  portraitOffset={portraitSelection.portraitOffset}
                  onChange={setPortraitSelection}
                  onDragStateChange={setPortraitCropDragging}
                  testID="custom-npc-portrait"
                />
                <View style={{ gap: 7 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>COMBAT SOUND PROFILE</Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    testID="bestiary-choose-sound-profile"
                    onPress={() => setShowVoiceProfileModal(true)}
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>
                        {selectedSoundProfileId
                          ? getCombatVoiceProfile(selectedSoundProfileId, customVoiceProfiles).label
                          : `Automatic · ${getCombatVoiceProfile(getBestiaryCombatSoundProfileId({ name, category }), customVoiceProfiles).label}`}
                      </Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Default assignment stays automatic unless you choose an override.</Text>
                    </View>
                    <Feather name="volume-2" size={16} color={colors.primary} />
                  </TouchableOpacity>
                </View>
                {/* Category */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CATEGORY</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {BESTIARY_CATEGORIES.map(c => (
                    <TouchableOpacity key={c.id} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: category === c.id ? colors.primary : colors.secondary, borderWidth: 1, borderColor: category === c.id ? colors.primary : colors.border }} onPress={() => setCategory(c.id)}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: category === c.id ? colors.primaryForeground : colors.foreground }}>{c.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Derived stats */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>AUTO-COMPUTE FROM SPECIAL</Text>
                  <TouchableOpacity
                    style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4, backgroundColor: useComputed ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}
                    onPress={() => setUseComputed(v => !v)}
                  >
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: useComputed ? colors.primaryForeground : colors.mutedForeground }}>{useComputed ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>

                {[
                  { label: 'Max HP', val: maxHp, set: setMaxHp, min: 1, max: 999 },
                  { label: 'Max AP', val: maxAP, set: setMaxAP, min: 1, max: 20 },
                  { label: 'Sequence', val: sequence, set: setSequence, min: 0, max: 30 },
                  { label: 'Radiation Resistance %', val: radRes, set: setRadRes, min: 0, max: 100 },
                ].map(({ label, val, set, min, max }) => (
                  <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground }}>{label}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => set(v => Math.max(min, v - 1))}><Feather name="minus" size={14} color={colors.foreground} /></TouchableOpacity>
                      <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 40, textAlign: 'center' }}>{val}</Text>
                      <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => set(v => Math.min(max, v + 1))}><Feather name="plus" size={14} color={colors.foreground} /></TouchableOpacity>
                    </View>
                  </View>
                ))}

                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>ARMOR CLASS POLICY</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[
                    { derived: true, label: 'Derived', detail: 'Recalculates from Agility, natural AC, and armor.' },
                    { derived: false, label: 'Fixed', detail: 'Keeps this template AC policy for new NPCs.' },
                  ].map(option => (
                    <TouchableOpacity
                      key={option.label}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: usesDerivedArmorClass === option.derived }}
                      accessibilityLabel={`${option.label} armor class`}
                      testID={`custom-npc-ac-${option.label.toLowerCase()}`}
                      style={{ flex: 1, padding: 10, borderRadius: colors.radius, backgroundColor: usesDerivedArmorClass === option.derived ? colors.primary + '22' : colors.secondary, borderWidth: 1, borderColor: usesDerivedArmorClass === option.derived ? colors.primary : colors.border }}
                      onPress={() => setUsesDerivedArmorClass(option.derived)}
                    >
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: usesDerivedArmorClass === option.derived ? colors.primary : colors.foreground }}>{option.label}</Text>
                      <Text style={{ marginTop: 4, fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{option.detail}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* AC preview (agility + natural + armor acBonus) */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                  <View>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground }}>Armor Class preview</Text>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>AGI {special.agility} + natural {naturalAC} + armor {(bodyArmor?.acBonus ?? 0) + (helmet?.acBonus ?? 0)}</Text>
                  </View>
                  <Text style={{ fontSize: 20, fontFamily: 'Inter_700Bold', color: colors.primary }}>{derivedAC}</Text>
                </View>

                {/* Weapon dropdown */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 4 }}>EQUIPPED WEAPON</Text>
                <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => setShowWeaponPicker(v => !v)}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: weaponId ? colors.foreground : colors.mutedForeground }}>{allWeapons.find(w => w.id === weaponId)?.name ?? 'None'}</Text>
                  <Feather name={showWeaponPicker ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
                {showWeaponPicker && (
                  <View style={{ maxHeight: 200, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                    <ScrollView>
                      <TouchableOpacity style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => { setWeaponId(''); setShowWeaponPicker(false); }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>None</Text>
                      </TouchableOpacity>
                      {allWeapons.map(w => (
                        <TouchableOpacity key={w.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: weaponId === w.id ? colors.primary + '22' : 'transparent' }} onPress={() => { setWeaponId(w.id); setShowWeaponPicker(false); }}>
                          <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: weaponId === w.id ? colors.primary : colors.foreground }}>{w.name}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {/* Body armor dropdown */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 4 }}>BODY ARMOR</Text>
                <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => setShowBodyPicker(v => !v)}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: bodyArmorId ? colors.foreground : colors.mutedForeground }}>{bodyArmor?.name ?? 'None'}</Text>
                  <Feather name={showBodyPicker ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
                {showBodyPicker && (
                  <View style={{ maxHeight: 200, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                    <ScrollView>
                      <TouchableOpacity style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => { setBodyArmorId(''); setShowBodyPicker(false); }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>None</Text>
                      </TouchableOpacity>
                      {bodyArmorList.map(a => (
                        <TouchableOpacity key={a.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: bodyArmorId === a.id ? colors.primary + '22' : 'transparent' }} onPress={() => { setBodyArmorId(a.id); setShowBodyPicker(false); }}>
                          <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: bodyArmorId === a.id ? colors.primary : colors.foreground }}>{a.name}</Text>
                          <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>AC+{a.acBonus}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {/* Helmet dropdown */}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 4 }}>HELMET</Text>
                <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => setShowHelmetPicker(v => !v)}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: helmetId ? colors.foreground : colors.mutedForeground }}>{helmet?.name ?? 'None'}</Text>
                  <Feather name={showHelmetPicker ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
                {showHelmetPicker && (
                  <View style={{ maxHeight: 200, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                    <ScrollView>
                      <TouchableOpacity style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => { setHelmetId(''); setShowHelmetPicker(false); }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>None</Text>
                      </TouchableOpacity>
                      {helmetList.map(a => (
                        <TouchableOpacity key={a.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: helmetId === a.id ? colors.primary + '22' : 'transparent' }} onPress={() => { setHelmetId(a.id); setShowHelmetPicker(false); }}>
                          <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: helmetId === a.id ? colors.primary : colors.foreground }}>{a.name}</Text>
                          <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>AC+{a.acBonus}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </>
            )}

            {tab === 'tags' && (() => {
              const builtInIds = new Set(BUILT_IN_RACE_TAGS.map(tag => tag.id));
              const campaignIds = new Set(campaignRaceTags.map(tag => tag.id));
              const tagOptions = getSelectableRaceTags([], campaignRaceTags, [], raceTags);
              const sections = [
                { title: 'BUILT-IN RACE & SUBTYPE TAGS', options: tagOptions.filter(tag => builtInIds.has(tag.id)) },
                { title: 'CAMPAIGN TAGS', options: tagOptions.filter(tag => campaignIds.has(tag.id)) },
                { title: 'OTHER SAVED TAGS', options: tagOptions.filter(tag => !builtInIds.has(tag.id) && !campaignIds.has(tag.id)) },
              ].filter(section => section.options.length > 0);
              return (
                <>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    Select identity tags for perk conditions and race-based artwork. The NPC’s category tag is added automatically.
                  </Text>
                  {sections.map(section => (
                    <View key={section.title} style={{ gap: 7 }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.7 }}>{section.title}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                        {section.options.map(option => {
                          const selected = raceTags.includes(option.id);
                          return (
                            <TouchableOpacity
                              key={option.id}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: selected }}
                              accessibilityLabel={`${option.label} race tag`}
                              testID={`custom-npc-race-tag-${option.id}`}
                              onPress={() => setRaceTags(current => selected
                                ? current.filter(id => id !== option.id)
                                : [...current, option.id])}
                              style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: selected ? colors.primary + '22' : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                            >
                              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: selected ? colors.primary : colors.foreground }}>{option.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                </>
              );
            })()}

            {tab === 'special' && (
              <>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>SPECIAL STATS</Text>
                {SPECIAL_KEYS.map(k => (
                  <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground, width: 120, textTransform: 'capitalize' }}>{k}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setSpecial(s => ({ ...s, [k]: Math.max(1, s[k] - 1) }))}><Feather name="minus" size={14} color={colors.foreground} /></TouchableOpacity>
                      <Text style={{ fontSize: 20, fontFamily: 'Inter_700Bold', color: colors.primary, width: 36, textAlign: 'center' }}>{special[k]}</Text>
                      <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setSpecial(s => ({ ...s, [k]: Math.min(14, s[k] + 1) }))}><Feather name="plus" size={14} color={colors.foreground} /></TouchableOpacity>
                    </View>
                  </View>
                ))}
              </>
            )}

            {tab === 'skills' && (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>COMBAT SKILLS</Text>
                  {useComputed && <Text style={{ fontSize: 11, color: colors.primary }}>Auto from SPECIAL</Text>}
                </View>
                {([...COMBAT_SKILLS, ...SUPPORT_SKILLS] as (keyof CharacterSkills)[]).map(sk => (
                  <View key={sk} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.foreground, flex: 1 }}>{SKILL_LABELS[sk]}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TouchableOpacity style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setSkills(s => ({ ...s, [sk]: Math.max(0, s[sk] - 1) }))}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>
                      <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: skills[sk] > 50 ? colors.primary : colors.foreground, minWidth: 38, textAlign: 'center' }}>{skills[sk]}%</Text>
                      <TouchableOpacity style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setSkills(s => ({ ...s, [sk]: Math.min(200, s[sk] + 1) }))}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>
                    </View>
                  </View>
                ))}
              </>
            )}

            {tab === 'protect' && (
              <>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>NATURAL PROTECTION (AC/DT/DR)</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  Built-in armor for creatures like Deathclaws/Radscorpions. AC = Armor Class bonus, DT = flat reduction, DR = % resist. Stacks with equipped armor.
                </Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground, flex: 1 }}>Natural AC bonus</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Decrease natural AC bonus"
                      accessibilityState={{ disabled: naturalAC === 0 }}
                      disabled={naturalAC === 0}
                      style={{ width: 44, height: 44, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => setNaturalProtection(np => ({ ...np, armorClass: Math.max(0, (np.armorClass ?? 0) - 1) }))}
                    ><Feather name="minus" size={14} color={colors.foreground} /></TouchableOpacity>
                    <Text accessibilityLabel={`Natural AC bonus: ${naturalAC}`} style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 32, textAlign: 'center' }}>{naturalAC}</Text>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Increase natural AC bonus"
                      style={{ width: 44, height: 44, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => setNaturalProtection(np => ({ ...np, armorClass: (np.armorClass ?? 0) + 1 }))}
                    ><Feather name="plus" size={14} color={colors.foreground} /></TouchableOpacity>
                  </View>
                </View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  Total AC: {derivedAC} (AGI {special.agility} + natural {naturalAC} + armor {(bodyArmor?.acBonus ?? 0) + (helmet?.acBonus ?? 0)})
                </Text>
                {NP_TYPES.map(t => {
                  const dtVal = naturalProtection[t.dtKey] as number;
                  const drVal = naturalProtection[t.drKey] as number;
                  const combined = combinedProtectionFor(naturalProtection, bodyArmor, helmet, t);
                  return (
                    <View key={t.type} style={{ padding: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, gap: 6 }}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primary }}>{DAMAGE_TYPE_NAMES[t.type]}</Text>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.foreground }}>DT (flat)</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <TouchableOpacity style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setNP(t.dtKey, t.drKey, 'dt', -1)}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>
                          <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.foreground, minWidth: 32, textAlign: 'center' }}>{dtVal}</Text>
                          <TouchableOpacity style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setNP(t.dtKey, t.drKey, 'dt', 1)}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.foreground }}>DR (%)</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <TouchableOpacity style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setNP(t.dtKey, t.drKey, 'dr', -5)}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>
                          <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.foreground, minWidth: 40, textAlign: 'center' }}>{drVal}%</Text>
                          <TouchableOpacity style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setNP(t.dtKey, t.drKey, 'dr', 5)}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>
                        </View>
                      </View>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                        Total (with armor): DT {combined.dt} · DR {combined.dr}%
                      </Text>
                    </View>
                  );
                })}
              </>
            )}
          </ScrollView>

          <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity
              testID="custom-npc-save"
              style={{ paddingVertical: 14, borderRadius: colors.radius, backgroundColor: name.trim() ? colors.primary : colors.secondary, alignItems: 'center' }}
              onPress={handleSave} disabled={!name.trim()}
            >
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: name.trim() ? colors.primaryForeground : colors.mutedForeground }}>SAVE NPC</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
    <CombatVoiceProfileModal
      visible={showVoiceProfileModal}
      selectedId={selectedSoundProfileId ?? getBestiaryCombatSoundProfileId({ name, category })}
      customProfiles={customVoiceProfiles}
      onSelect={setSelectedSoundProfileId}
      onSaveProfiles={onSaveVoiceProfiles}
      onClose={() => setShowVoiceProfileModal(false)}
    />
    </>
  );
}

// ─── Bestiary Card ───────────────────────────────────────────────────────────
function BestiaryCard({ template, onPress, onEdit, onDelete, allWeapons }: {
  template: BestiaryTemplate;
  onPress: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  allWeapons: import('@/context/types').Weapon[];
}) {
  const colors = useColors();
  const viewportWidth = useWindowDimensions().width;
  const portraitFraming = defaultRaceCardPortraitFraming(
    template.race,
    template.raceTags ?? [],
    viewportWidth,
    { fit: template.portraitFit, offset: template.portraitOffset },
  );
  const cat = BESTIARY_CATEGORIES.find(c => c.id === template.category);
  const defaultLootName = template.defaultLootTableId === BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders ? 'Raiders'
    : template.defaultLootTableId === BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants ? 'Super Mutants'
      : template.defaultLootTableId === BUILT_IN_ENEMY_LOOT_TABLE_IDS.ghouls ? 'Ghouls'
        : undefined;
  const attacks = (template.naturalAttacks ?? []).map(attack => ({
    ...attack,
    weapon: allWeapons.find(w => w.id === attack.weaponId),
  })).filter(attack => !!attack.weapon);

  return (
    <View style={{ position: 'relative' }}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Open ${template.name} details`}
        testID={`bestiary-entry-${template.id}`}
        onPress={onPress}
        activeOpacity={0.86}
        style={{ position: 'relative', overflow: 'hidden', backgroundColor: template.portrait ? 'transparent' : colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: template.isCustom ? colors.primary + '66' : colors.border, padding: 12, paddingTop: 12, gap: 8 }}
      >
        <PortraitCardBackground
          uri={template.portrait}
          source={template.portrait ? undefined : defaultRaceCardBackground(template.race, template.raceTags ?? [])}
          fit={template.portraitFit ?? 'cover'}
          offset={template.portraitOffset ?? defaultRaceCardBackgroundOffset(template.race, template.raceTags ?? [])}
          scrimColor={colors.card}
        />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <RacePortraitCardArt
            uri={template.portrait}
            source={defaultRacePortrait(template.race, template.raceTags ?? [])}
            framing={portraitFraming}
            testID={`bestiary-portrait-${template.id}`}
          />
          <View style={{ flex: 1, paddingRight: onEdit || onDelete ? 48 : 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {template.isCustom && <View style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.primary + '33', borderRadius: 4 }}><Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>CUSTOM</Text></View>}
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.foreground, flexShrink: 1 }}>{template.name}</Text>
            </View>
            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, marginTop: 3, letterSpacing: 0.6 }}>{cat?.label.toUpperCase() ?? 'NPC'}</Text>
            {template.description && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 3 }} numberOfLines={2}>{template.description}</Text>}
            {defaultLootName ? (
              <Text testID={`bestiary-default-loot-${template.id}`} style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold', marginTop: 5 }}>
                <Text>DEFAULT LOOT TABLE</Text>: <Text>{defaultLootName}</Text>
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {[
            ['HP', template.maxHp], ['AC', template.armorClass], ['AP', template.maxAP],
            ['SEQ', template.sequence], ['XP', template.xpValue ?? '—'],
          ].map(([label, value]) => (
            <View key={label} style={{ paddingHorizontal: 8, paddingVertical: 3, backgroundColor: colors.secondary, borderRadius: 4, minWidth: 40, alignItems: 'center' }}>
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>{label}</Text>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>{value}</Text>
            </View>
          ))}
        </View>

        {attacks.map(({ weapon, hitChance, notes }) => weapon && (
          <Text key={weapon.id} style={{ fontSize: 10, lineHeight: 14, fontFamily: 'Inter_400Regular', color: colors.foreground }} numberOfLines={2}>
            {weapon.name}: {hitChance}% · {weapon.apSingle} AP · {weapon.damageDieCount}d{weapon.damageDie}{notes ? ` · ${notes}` : ''}
          </Text>
        ))}
        {!attacks.length && template.equippedWeaponId && (
          <Text style={{ fontSize: 11, color: colors.foreground }} numberOfLines={2}>
            Equipped: {allWeapons.find(w => w.id === template.equippedWeaponId)?.name ?? template.equippedWeaponId}
          </Text>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingTop: 2 }}>
          <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.6 }}>VIEW DETAILS</Text>
          <Feather name="arrow-up-right" size={12} color={colors.primary} />
        </View>
      </TouchableOpacity>
      {(onEdit || onDelete) && (
        <View style={{ position: 'absolute', top: 7, right: 7, flexDirection: 'row', gap: 3 }}>
          {onEdit && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${template.name}`} onPress={event => { event.stopPropagation?.(); onEdit(); }} style={{ padding: 5, backgroundColor: colors.card, borderRadius: 5 }}>
              <Feather name="edit-2" size={14} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
          {onDelete && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Delete ${template.name}`} onPress={event => { event.stopPropagation?.(); onDelete(); }} style={{ padding: 5, backgroundColor: colors.card, borderRadius: 5 }}>
              <Feather name="trash-2" size={14} color={colors.destructive} />
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

// ─── Main Bestiary Screen ─────────────────────────────────────────────────────
export default function BestiaryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const mobileWebLandscape = useMobileWebLandscape();
  const columns = bestiaryColumnCount(viewportWidth, viewportHeight);
  const {
    addCharacter, customBestiaryTemplates, builtInBestiaryOverrides,
    removedBuiltInBestiaryTemplateIds, bestiaryPortraits, bestiaryPortraitSettings, setBestiaryPortrait,
    addCustomBestiaryTemplate, removeCustomBestiaryTemplate,
    saveBuiltInBestiaryOverride, removeBuiltInBestiaryTemplate,
    allWeapons, allArmor, customCombatVoiceProfiles, saveCustomCombatVoiceProfiles, campaignRaceTags,
  } = useApp();

  const [activeCategory, setActiveCategory] = useState<BestiaryCategory>('beast');
  const [detailTarget, setDetailTarget] = useState<BestiaryTemplate | null>(null);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<BestiaryTemplate | null>(null);
  const [search, setSearch] = useState('');
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [selectedRaceTagIds, setSelectedRaceTagIds] = useState<string[]>([]);
  const [showRaceTagFilters, setShowRaceTagFilters] = useState(false);
  const [raceTagFilterSearch, setRaceTagFilterSearch] = useState('');
  const manualFiltersApplied = useRef(false);
  const { manualSearch, manualAll } = useLocalSearchParams<{
    manualSearch?: string;
    manualAll?: string;
  }>();
  const { completeAction } = useAppTour();

  useFocusEffect(useCallback(() => () => {
    if (!manualFiltersApplied.current) return;

    manualFiltersApplied.current = false;
    setSearch('');
    setShowAllCategories(false);
  }, []));

  useEffect(() => {
    if (!manualSearch && manualAll !== 'true') return;

    manualFiltersApplied.current = true;
    const nextSearch = typeof manualSearch === 'string' ? manualSearch : '';
    setSearch(nextSearch);
    setShowAllCategories(!nextSearch && manualAll === 'true');
    router.setParams({ manualSearch: '', manualAll: '' });
  }, [manualAll, manualSearch]);

  // Combine built-in + custom templates
  const allTemplates = applyBestiaryCatalogPortraits(
    resolveBestiaryTemplates(
      BUILT_IN_BESTIARY,
      builtInBestiaryOverrides,
      removedBuiltInBestiaryTemplateIds,
      customBestiaryTemplates,
    ),
    bestiaryPortraits,
    bestiaryPortraitSettings,
  );
  const currentDetailTemplate = detailTarget
    ? allTemplates.find(template => template.id === detailTarget.id) ?? detailTarget
    : null;
  const searchQuery = search.trim().toLowerCase();
  const searchingAllCategories = searchQuery.length > 0;
  const filteringAllCategories = searchingAllCategories || selectedRaceTagIds.length > 0;
  const raceTagFilterOptions = getSelectableRaceTags([], campaignRaceTags, [], selectedRaceTagIds);
  const raceTagFilterSearchQuery = raceTagFilterSearch.trim().toLocaleLowerCase();
  const visibleRaceTagFilterOptions = raceTagFilterSearchQuery
    ? raceTagFilterOptions.filter(option => option.label.toLocaleLowerCase().includes(raceTagFilterSearchQuery))
    : raceTagFilterOptions;
  const filteredTemplates = filterBestiaryTemplates(allTemplates, {
    category: activeCategory,
    search,
    showAllCategories,
    raceTagIds: selectedRaceTagIds,
  });

  const handleSpawn = (template: BestiaryTemplate, spawnName: string) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const char = {
      ...spawnBestiaryTemplate(template, allWeapons, spawnName, genId()),
      combatSoundProfileId: getBestiaryCombatSoundProfileId(template, customCombatVoiceProfiles),
    };
    addCharacter(char);
    completeAction('npc-spawned');
    Alert.alert('Spawned!', `${spawnName} added to Characters.`);
  };

  const handleSaveCustom = (t: BestiaryTemplate) => {
    const editingBuiltIn = !!editingTemplate
      && BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === editingTemplate.id);
    const { portrait, portraitFit, portraitOffset, ...templateWithoutPortrait } = t;
    if (editingBuiltIn) {
      saveBuiltInBestiaryOverride(templateWithoutPortrait);
    } else if (editingTemplate) {
      removeCustomBestiaryTemplate(editingTemplate.id);
      addCustomBestiaryTemplate(templateWithoutPortrait);
    } else {
      addCustomBestiaryTemplate(templateWithoutPortrait);
    }
    setBestiaryPortrait(t.id, {
      portrait,
      portraitFit: portraitFit ?? 'cover',
      portraitOffset: portraitOffset ?? { x: 0.5, y: 0.5 },
    });
    setShowCustomForm(false);
    setEditingTemplate(null);
    setDetailTarget(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const confirmAction = (
    title: string,
    message: string,
    confirmLabel: string,
    onConfirm: () => void,
    destructive = false,
  ) => {
    if (Platform.OS === 'web') {
      void localizedConfirm(title, message).then(confirmed => { if (confirmed) onConfirm(); });
      return;
    }
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
    ]);
  };

  const handleEdit = (template: BestiaryTemplate) => {
    const isBuiltIn = BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === template.id);
    if (!isBuiltIn) {
      setEditingTemplate(template);
      setShowCustomForm(true);
      setDetailTarget(null);
      return;
    }
    confirmAction(
      'Edit built-in NPC?',
      'Editing this built-in NPC will override its default data. You can restore the default roster in Campaign Options.',
      'Continue',
      () => {
        setEditingTemplate(template);
        setShowCustomForm(true);
        setDetailTarget(null);
      },
    );
  };

  const handleDelete = (t: BestiaryTemplate) => {
    const isBuiltIn = BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === t.id);
    if (isBuiltIn) {
      confirmAction(
        'Remove built-in NPC?',
        'This hides the NPC from the Bestiary. You can restore the default roster in Campaign Options.',
        'Remove',
        () => {
          removeBuiltInBestiaryTemplate(t.id);
          setDetailTarget(null);
        },
        true,
      );
      return;
    }
    confirmAction(
      'Delete NPC',
      `Remove ${t.name} from the bestiary?`,
      'Delete',
      () => {
        removeCustomBestiaryTemplate(t.id);
        setBestiaryPortrait(t.id, {
          portrait: undefined,
          portraitFit: 'cover',
          portraitOffset: { x: 0.5, y: 0.5 },
        });
        setDetailTarget(null);
      },
      true,
    );
  };

  return (
    <View testID="landscape-screen-bestiary" style={{ flex: 1, backgroundColor: colors.background, paddingTop: Platform.OS === 'web' ? (mobileWebLandscape ? 8 : 67) : 0 }}>
      {/* Header */}
      <View style={{ padding: mobileWebLandscape ? 8 : 16, paddingBottom: mobileWebLandscape ? 4 : 8, gap: mobileWebLandscape ? 6 : 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: mobileWebLandscape ? 18 : 22, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>BESTIARY</Text>
          <TouchableOpacity
            testID="open-custom-npc"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.primary, borderRadius: colors.radius }}
            onPress={() => { setEditingTemplate(null); setShowCustomForm(true); }}
          >
            <Feather name="plus" size={14} color={colors.primaryForeground} />
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 1 }}>CUSTOM NPC</Text>
          </TouchableOpacity>
        </View>

        {/* Search */}
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, gap: 8 }}>
          <Feather name="search" size={16} color={colors.mutedForeground} />
          <TextInput
            testID="bestiary-name-search"
            style={{ flex: 1, paddingVertical: mobileWebLandscape ? 5 : 8, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}
            placeholder="Search…" placeholderTextColor={colors.mutedForeground}
            value={search} onChangeText={setSearch}
          />
          {search ? <TouchableOpacity onPress={() => setSearch('')}><Feather name="x" size={16} color={colors.mutedForeground} /></TouchableOpacity> : null}
        </View>

        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              testID="bestiary-race-tag-filter-toggle"
              accessibilityRole="button"
              accessibilityState={{ expanded: showRaceTagFilters }}
              onPress={() => setShowRaceTagFilters(value => !value)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: colors.radius, borderWidth: 1, borderColor: selectedRaceTagIds.length ? colors.primary : colors.border, backgroundColor: selectedRaceTagIds.length ? `${colors.primary}18` : colors.secondary }}
            >
              <Feather name="filter" size={13} color={selectedRaceTagIds.length ? colors.primary : colors.mutedForeground} />
              <Text style={{ color: selectedRaceTagIds.length ? colors.primary : colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>
                FILTER BY RACE OR SUBTYPE{selectedRaceTagIds.length ? ` · ${selectedRaceTagIds.length}` : ''}
              </Text>
            </TouchableOpacity>
            {selectedRaceTagIds.length > 0 && (
              <TouchableOpacity
                testID="bestiary-race-tag-filter-clear"
                accessibilityRole="button"
                onPress={() => setSelectedRaceTagIds([])}
                style={{ paddingHorizontal: 8, paddingVertical: 7 }}
              >
                <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CLEAR</Text>
              </TouchableOpacity>
            )}
          </View>
          {showRaceTagFilters && (
            <View style={{ marginTop: 6, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.secondary }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Feather name="search" size={14} color={colors.mutedForeground} />
                <TextInput
                  testID="bestiary-race-tag-filter-search"
                  accessibilityLabel="Search race and subtype options"
                  style={{ flex: 1, paddingVertical: 8, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}
                  placeholder="Search race or subtype…"
                  placeholderTextColor={colors.mutedForeground}
                  value={raceTagFilterSearch}
                  onChangeText={setRaceTagFilterSearch}
                />
                {raceTagFilterSearch ? (
                  <TouchableOpacity
                    testID="bestiary-race-tag-filter-search-clear"
                    accessibilityRole="button"
                    accessibilityLabel="Clear race and subtype search"
                    onPress={() => setRaceTagFilterSearch('')}
                    hitSlop={8}
                  >
                    <Feather name="x" size={15} color={colors.mutedForeground} />
                  </TouchableOpacity>
                ) : null}
              </View>
              <ScrollView
                testID="bestiary-race-tag-filter-options"
                nestedScrollEnabled
                style={{ maxHeight: 112 }}
                contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 6 }}
              >
                {visibleRaceTagFilterOptions.map(option => {
                  const selected = selectedRaceTagIds.includes(option.id);
                  return (
                    <TouchableOpacity
                      key={option.id}
                      testID={`bestiary-race-tag-filter-${option.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Filter Bestiary by ${option.label}`}
                      onPress={() => setSelectedRaceTagIds(current => current.includes(option.id)
                        ? current.filter(tagId => tagId !== option.id)
                        : [...current, option.id])}
                      style={{ marginRight: 5, marginBottom: 5, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? `${colors.primary}22` : 'transparent' }}
                    >
                      <Text style={{ color: selected ? colors.primary : colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{option.label}</Text>
                    </TouchableOpacity>
                  );
                })}
                {visibleRaceTagFilterOptions.length === 0 && (
                  <Text style={{ padding: 8, color: colors.mutedForeground, fontSize: 12, fontFamily: 'Inter_400Regular' }}>
                    No race or subtype options match.
                  </Text>
                )}
              </ScrollView>
            </View>
          )}
        </View>

        {/* Category tabs */}
        <ScrollableTabStrip
          accessibilityLabel="Bestiary categories"
          colors={colors}
          contentContainerStyle={{ flexDirection: 'row', gap: 6 }}
        >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: showAllCategories && !filteringAllCategories }}
              testID="bestiary-category-all"
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: showAllCategories && !filteringAllCategories ? colors.primary : colors.secondary, borderWidth: 1, borderColor: showAllCategories && !filteringAllCategories ? colors.primary : colors.border }}
              onPress={() => { setSearch(''); setShowAllCategories(true); }}
            >
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: showAllCategories && !filteringAllCategories ? colors.primaryForeground : colors.mutedForeground }}>ALL</Text>
            </TouchableOpacity>
            {BESTIARY_CATEGORIES.map(cat => {
              const count = allTemplates.filter(t => t.category === cat.id).length;
              const isSelected = !filteringAllCategories && !showAllCategories && activeCategory === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  testID={`bestiary-category-${cat.id}`}
                  accessibilityState={{ selected: isSelected }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: isSelected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: isSelected ? colors.primary : colors.border }}
                  onPress={() => { setActiveCategory(cat.id); setShowAllCategories(false); }}
                >
                  <Feather name={cat.icon as any} size={12} color={isSelected ? colors.primaryForeground : colors.mutedForeground} />
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: isSelected ? colors.primaryForeground : colors.mutedForeground }}>{cat.label}</Text>
                  <View style={{ paddingHorizontal: 5, paddingVertical: 1, backgroundColor: isSelected ? 'rgba(0,0,0,0.3)' : colors.border + '88', borderRadius: 8 }}>
                    <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: isSelected ? colors.primaryForeground : colors.mutedForeground }}>{count}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
        </ScrollableTabStrip>
      </View>

      {/* Template list */}
      {filteredTemplates.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 40 }}>
          <Feather name={selectedRaceTagIds.length ? 'filter' : searchingAllCategories ? 'search' : activeCategory === 'custom' ? 'plus-circle' : 'book-open'} size={48} color={colors.mutedForeground} />
          <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, textAlign: 'center' }}>
            {selectedRaceTagIds.length
              ? 'No Bestiary entries match the selected race or subtype tags.'
              : searchingAllCategories
              ? 'No Bestiary entries match your search.'
              : activeCategory === 'custom' ? 'No custom NPCs yet.' : `No ${BESTIARY_CATEGORIES.find(c => c.id === activeCategory)?.label ?? ''} templates.`}
          </Text>
          {!filteringAllCategories && activeCategory === 'custom' && (
            <TouchableOpacity style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.primary, borderRadius: colors.radius }} onPress={() => { setEditingTemplate(null); setShowCustomForm(true); }}>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>Create Custom NPC</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <MouseDraggableFlatList
          key={columns === 1 ? 'bestiary-single-column' : 'bestiary-two-columns'}
          data={filteredTemplates}
          keyExtractor={t => t.id}
          numColumns={columns}
          contentContainerStyle={{ padding: 8, paddingBottom: insets.bottom + 80 }}
          columnWrapperStyle={columns === 2 ? { gap: 8 } : undefined}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          renderItem={({ item }) => (
            <View style={{ flex: 1 }}>
              <BestiaryCard
                template={item}
                allWeapons={allWeapons}
                onPress={() => {
                  setDetailTarget(item);
                  completeAction('bestiary-detail-opened');
                }}
                onEdit={item.isCustom || BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === item.id)
                  ? () => handleEdit(item)
                  : undefined}
                onDelete={item.isCustom || BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === item.id)
                  ? () => handleDelete(item)
                  : undefined}
              />
            </View>
          )}
        />
      )}

      <BestiaryDetailModal
        template={currentDetailTemplate}
        visible={!!detailTarget}
        onClose={() => setDetailTarget(null)}
        onSpawn={name => currentDetailTemplate && handleSpawn(currentDetailTemplate, name)}
        onSetPortrait={selection => {
          if (currentDetailTemplate) setBestiaryPortrait(currentDetailTemplate.id, selection);
        }}
        onEdit={currentDetailTemplate
          && BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === currentDetailTemplate.id)
          ? () => handleEdit(currentDetailTemplate)
          : undefined}
        onDelete={currentDetailTemplate
          && BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === currentDetailTemplate.id)
          ? () => handleDelete(currentDetailTemplate)
          : undefined}
        allWeapons={allWeapons}
        allArmor={allArmor}
      />

      <CustomNPCModal
        visible={showCustomForm}
        onClose={() => { setShowCustomForm(false); setEditingTemplate(null); }}
        onSave={handleSaveCustom}
        editTemplate={editingTemplate}
        allWeapons={allWeapons}
        allArmor={allArmor}
        customVoiceProfiles={customCombatVoiceProfiles}
        onSaveVoiceProfiles={saveCustomCombatVoiceProfiles}
        campaignRaceTags={campaignRaceTags}
      />
    </View>
  );
}
