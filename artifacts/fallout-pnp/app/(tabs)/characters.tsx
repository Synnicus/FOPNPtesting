import { pipBoyDialog } from '@/data/pipBoyDialogService';
import PlayerNameplate from '@/components/PlayerNameplate';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, findNodeHandle, FlatList, Image, Modal, PanResponder, Platform, ScrollView, SectionList,
  Keyboard, View, useWindowDimensions,
} from 'react-native';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { useAudioPlayer } from 'expo-audio';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { useLocalization } from '@/context/LocalizationContext';
import HealedInjuryMarker from '@/components/HealedInjuryMarker';
import GhoulRadiationHealingProgress from '@/components/GhoulRadiationHealingProgress';
import CharacterSkillCheckModal, { type CharacterSkillCheckProfile } from '@/components/CharacterSkillCheckModal';
import { useApp } from '@/context/AppContext';
import { useMultiplayer } from '@/context/MultiplayerContext';
import LiveCharactersRoster from '@/components/LiveCharactersRoster';
import { useAppTour } from '@/context/AppTourContext';
import {
  Character, CharacterType, RaceType, CustomRaceDefinition,
  SkillType, SPECIALStats, Injury, NaturalProtection, DamageType, Weapon, Armor,
  COMBAT_SKILLS, SUPPORT_SKILLS, SKILL_LABELS,
  DAMAGE_TYPE_NAMES, EMPTY_NATURAL_PROTECTION, VehicleProfile,
} from '@/context/types';
import { ArmorConditionMeter, WeaponConditionMeter } from '@/components/EquipmentConditionPanel';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { VehicleFormModal } from '@/components/VehicleFormModal';
import { VehicleRepairModal } from '@/components/VehicleRepairModal';
import { CustomRaceEditorModal } from '@/components/CustomRaceEditorModal';
import { SelectableTagMenu } from '@/components/SelectableTagMenu';
import { ScrollableTabStrip } from '@/components/ScrollableTabStrip';
import KarmaTracker from '@/components/KarmaTracker';
import FactionReputationTracker from '@/components/FactionReputationTracker';
import CustomRulesPanel from '@/components/CustomRulesPanel';
import CharacterAvatar from '@/components/CharacterAvatar';
import { PortraitCardBackground } from '@/components/PortraitCardBackground';
import { RacePortraitCardArt } from '@/components/RacePortraitCardArt';
import { useStaticArtworkUri } from '@/components/useStaticArtworkUri';
import { defaultRaceCardBackground, defaultRaceCardBackgroundOffset, defaultRacePortrait, defaultRaceCardPortraitFraming } from '@/data/raceStandees';
import { AppTourTarget } from '@/components/AppTourTarget';
import { AppTourGuideLayer } from '@/components/AppTourOverlay';
import GasMaskIcon from '@/components/GasMaskIcon';
import { CharacterInventoryPanel } from '@/components/CharacterInventoryPanel';
import { CombatVoiceProfileModal } from '@/components/CombatVoiceProfileModal';
import BoardArtworkManagerModal from '@/components/tactical/BoardArtworkManagerModal';
import Fo3CharacterCreatorModal from '@/components/tactical/Fo3CharacterCreatorModal';
import { useFo3Assets } from '@/hooks/useFo3Assets';
import {
  boardAppearancePatchFromTokenPatch,
  createTacticalBoard,
  makeBoardToken,
  mergeCharacterBoardAppearance,
} from '@/data/tacticalBoard';
import {
  getCombatCharacterSoundProfileId,
  getCombatVoiceProfile,
} from '@/data/combatSoundProfiles';
import { getCombatVoiceSoundAssets } from '@/data/combatSoundAssets';
import HPBar from '@/components/HPBar';
import {
  calcMaxHP, calcNpcMaxHP, calcMaxAP, calcBaseAC, calcSequence, calcBaseSkills,
  xpForLevel, levelForXP,
  computePerkDerivedBonuses, brutishHulkExtraHP,
} from '@/data/derived';
import {
  RACES, PLAYABLE_RACES, getCharacterRaceDefinition, getCharacterRaceTagIds, getRaceTagsForSelection,
  getSelectableRaceTags,
} from '@/data/races';
import { translateText } from '@/data/localization';
import { PERKS, getPerkById, getPerksForRace, calcAvailablePerkPoints, calcUsedPerkPoints, canTakePerk } from '@/data/perks';
import {
  computeCustomPerkEffects,
  customPerkAsPerk,
  normalizeRuleTag,
  reverseCustomPerkOneTimeGrants,
  reverseCustomPerkOneTimeGrantsAboveRank,
  summarizeCustomCriticalEffects,
  syncCustomPerkOneTimeGrants,
} from '@/data/customRules';
import { breakTheRulesPendingAfterPurchase } from '@/data/breakTheRules';
import { TRAITS, MAX_TRAITS, getTraitById, canTakeTrait, computeTraitEffects } from '@/data/traits';
import { PREMADE_CHARACTERS, PremadeCharacter, createCharacterFromPremade } from '@/data/premades';
import { INJURY_LOCATION_INFO, computeInjuryEffects, computeInjurySkillPenalty, getEffectiveCripplingInjuries, getInjuryCauseText, updateInjuryCause } from '@/data/injuries';
import { clearTemporaryEffectsFromActiveCharacters } from '@/data/statusEffects';
import {
  createCharacterListSections,
  getCharacterListSectionMembers,
  type CharacterListSection,
} from '@/data/characterListSections';
import { ALCOHOL_CONSUMABLES, getAlcoholConsumable, getChem, getChemProfileChoices, resolveChemAddictionCheck } from '@/data/chems';
import { progressCustomEffect } from '@/data/customConsumableEffects';
import { makeChemEffect, makeCustomChemEffect, progressChemEffect, chemHasNextStage, computePerkStatBonuses } from '@/data/effects';
import { applySwiftLearnerXp } from '@/data/derived';
import {
  formatCampaignDuration,
  getCharacterCampaignTimers,
  removeOnePoisonDose,
  scheduleActiveEffect,
  schedulePoisonEffect,
  scheduleRadAway,
  startInjuryRestRecovery,
  startWithdrawalForAddiction,
} from '@/data/campaignTime';
import { poisonEffectName } from '@/data/poisonEffects';
import { applyImmediateTraitSpecial, calculateHealingRate, calculateSkillPointsPerLevel as calculateRuleSkillPointsPerLevel, calculateTotalSkillPointPool, calculateTagSkillRules, calculatePerkCadence } from '@/data/effectiveRules';
import { getWeaponHands, WEAPON_CATEGORY_ORDER, WEAPON_CATEGORY_LABELS } from '@/data/weapons';
import {
  calculateInventoryWeight,
  addArmorToCharacterInventory,
  equipCarriedArmor,
  getInventoryItemQuantity,
  normalizeCharacterInventory,
  unequipCarriedArmor,
} from '@/data/inventory';
import { applyCarriedToolSkillBonuses, BUILT_IN_TOOLS, getCarriedToolDefensiveBuffs, getCarriedToolSkillCheckModifier, getCarriedToolSkillBonuses } from '@/data/tools';
import { calculateSkillCheckTarget } from '@/data/skillChecks';
import { computeModEffects } from '@/data/mods';
import {
  applySkillPointOperation,
  canChangeSkillTag,
  rebaseSkillValue,
  reconcileUnspentSkillPoints,
} from '@/data/skillAdvancement';
import { refundPerk } from '@/data/perkRefund';
import { permanentIntelligence, recomputeCharacterDerived } from '@/data/recomputeDerived';
import { getCharacterPerkReminders } from '@/data/perkReminders';
import { hasUnsavedCharacterChanges, snapshotCharacterDraft } from '@/data/characterDraft';
import { createDefaultPlayerCharacter, diffPlayerCharacterEdit } from '@/data/playerCharacterEdit';
import { CONDITION_IDS, computeConditionModifiers, getAllConditionDefinitions, isAddictionStatusId, isHealingBlocked, resolveHpChange, setCharacterAddiction } from '@/data/conditions';
import { getLegacyPremadeRepairCandidateWeaponIds } from '@/data/condition';
import {
  resolveVehiclePerformance,
  vehiclePerformanceSummary,
  vehicleSystemStatus,
  vehicleSystemEffectDescription,
  vehicleUpgradePlayNotes,
} from '@/data/vehicles';
import {
  aggregateArmorEffects,
  hasGasMaskProtection,
  POWER_ARMOR_HELMET_ID,
  resolveArmorAwareSheet,
  resolveGasExposureResistances,
} from '@/data/armorEffects';
import { armorHits, wornArmor } from '@/data/armorCondition';
import { formatActiveEffectModifiers, formatArmorProtection } from '@/data/characterStatusSummary';
import { clearUnconsciousness, setUnconsciousness } from '@/data/unconsciousness';
import { QUICK_RULES } from '@/data/quickRules';
import {
  adjustRadiation,
  applyRadiationGain,
  ghoulRadiationHealingDivisor,
  hardcoreRadiationRule,
  formatHardcoreRadiationPenalties,
  isRadiationResistanceLocked,
  MAX_RADIATION,
  radiationSicknessEffect,
  radiationSicknessLabel,
  resolveRadiationAddition,
  type GhoulRadiationHealingOption,
} from '@/data/radiation';

// Glowing One is managed separately from the regular perk picker.
const HIDDEN_PERK_PICKER_IDS = new Set(['glowing_one']);

const DAMAGE_TYPES: DamageType[] = ['normal', 'laser', 'fire', 'plasma', 'explosion'];
const PREMADE_WEAPON_IDS = [...new Set(PREMADE_CHARACTERS.flatMap(p => [
  ...(p.inventoryWeaponIds ?? []),
  ...(p.weaponId ? [p.weaponId] : []),
]))];

const genId = () => Date.now().toString() + Math.random().toString(36).substr(2, 9);

const DEFAULT_SPECIAL: SPECIALStats = { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 };
const SPECIAL_KEYS: (keyof SPECIALStats)[] = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'];
const SPECIAL_SHORT: Record<keyof SPECIALStats, string> = { strength: 'STR', perception: 'PER', endurance: 'END', charisma: 'CHA', intelligence: 'INT', agility: 'AGI', luck: 'LCK' };
const ALL_SKILLS: SkillType[] = [...COMBAT_SKILLS, ...SUPPORT_SKILLS];

function makeDefaultCharacter(): Character {
  return createDefaultPlayerCharacter(genId());
}

// ─── Point Counter Badge ──────────────────────────────────────────────────────
function PointCounter({ label, remaining, total, warn, valueTestID }: { label: string; remaining: number; total: number; warn?: boolean; valueTestID?: string }) {
  const colors = useColors();
  const isOver = remaining < 0;
  const color = isOver ? colors.destructive : warn && remaining === 0 ? colors.warning : colors.success;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: isOver ? colors.destructive + '22' : color + '22', borderRadius: 8, borderWidth: 1, borderColor: isOver ? colors.destructive : color + '66' }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: color, letterSpacing: 1 }}>{label}</Text>
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{total - remaining} used / {total} total</Text>
      </View>
      <Text testID={valueTestID} style={{ fontSize: 28, fontFamily: 'Inter_700Bold', color, lineHeight: 34 }}>{remaining}</Text>
      <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color }}>left</Text>
    </View>
  );
}

// ─── HoldButton ──────────────────────────────────────────────────────────────
// A button that fires one operation on quick tap; after a 2-second hold it
// fires at 5 ops/sec until released. Timers are always cleaned up.
// disabled: renders at reduced opacity and ignores all interactions.
function HoldButton({
  onAction, disabled, active = true, style, children, testID,
}: {
  onAction: () => void;
  disabled?: boolean;
  active?: boolean;
  style?: any;
  children: React.ReactNode;
  testID?: string;
}) {
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const didHold = useRef(false);

  const clearTimers = () => {
    if (holdTimer.current !== null) { clearTimeout(holdTimer.current); holdTimer.current = null; }
    if (repeatInterval.current !== null) { clearInterval(repeatInterval.current); repeatInterval.current = null; }
  };

  useEffect(() => {
    if (!active) {
      clearTimers();
      didHold.current = false;
    }
    return () => clearTimers();
  }, [active]);

  const handlePressIn = () => {
    if (disabled || !active) return;
    didHold.current = false;
    holdTimer.current = setTimeout(() => {
      didHold.current = true;
      // Fire immediately at hold-start, then every 200ms (5/sec)
      onAction();
      repeatInterval.current = setInterval(() => {
        onAction();
      }, 200);
    }, 2000);
  };

  const handlePressOut = () => {
    clearTimers();
  };

  const handlePress = () => {
    // onPress fires after onPressOut. Only fire a single operation when it was
    // NOT a hold (didHold = false means the 2s threshold was not crossed).
    if (!disabled && active && !didHold.current) {
      onAction();
    }
    didHold.current = false;
  };

  return (
    <TouchableOpacity
      testID={testID}
      style={[style, { opacity: disabled ? 0.3 : 1 }]}
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled || !active}
      delayPressIn={0}
    >
      {children}
    </TouchableOpacity>
  );
}

// ─── SelectionModal ───────────────────────────────────────────────────────────
// Supports optional weapon-category grouping via the `groupBy` prop.
// When groupBy is provided, items are rendered under category headers in
// WEAPON_CATEGORY_ORDER order; items that match no category appear last.
type SelectionModalRow<T> = { type: 'item'; item: T } | { type: 'header'; label: string } | { type: 'none' };

function SelectionModal<T>({ visible, onClose, onSelect, items, keyFn, renderItem, title, groupBy, testID }: {
  visible: boolean; onClose: () => void; onSelect: (item: T | null) => void;
  items: T[]; keyFn: (i: T) => string; renderItem: (i: T) => React.ReactNode; title: string;
  testID?: string;
  /** Optional: function that returns a WeaponCategory string for each item.
   *  When provided, items are grouped under category headers. */
  groupBy?: (i: T) => string;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const desktopWeb = Platform.OS === 'web' && windowWidth >= 900;

  // Build flat row list, optionally with group headers
  const rows = useMemo((): SelectionModalRow<T>[] => {
    const result: SelectionModalRow<T>[] = [{ type: 'none' }];
    if (!groupBy) {
      items.forEach(item => result.push({ type: 'item', item }));
      return result;
    }
    // Group by category order
    const byCategory: Record<string, T[]> = {};
    const uncategorized: T[] = [];
    for (const item of items) {
      const cat = groupBy(item);
      if (cat) {
        if (!byCategory[cat]) byCategory[cat] = [];
        byCategory[cat].push(item);
      } else {
        uncategorized.push(item);
      }
    }
    for (const cat of WEAPON_CATEGORY_ORDER) {
      const catItems = byCategory[cat];
      if (catItems && catItems.length > 0) {
        result.push({ type: 'header', label: (WEAPON_CATEGORY_LABELS as Record<string, string>)[cat] ?? cat });
        catItems.forEach(item => result.push({ type: 'item', item }));
      }
    }
    // Append any items with unrecognised category keys
    if (uncategorized.length > 0) {
      result.push({ type: 'header', label: 'Other' });
      uncategorized.forEach(item => result.push({ type: 'item', item }));
    }
    return result;
  }, [items, groupBy]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: desktopWeb ? 'center' : 'flex-end', alignItems: 'center', padding: desktopWeb ? 24 : 0, backgroundColor: 'rgba(0,0,0,0.8)' }}>
        <View style={{ width: '100%', maxWidth: desktopWeb ? 760 : undefined, height: desktopWeb ? '86%' : '100%', paddingTop: desktopWeb ? 0 : insets.top, backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderRadius: desktopWeb ? 16 : 0, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>{title}</Text>
            <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <FlatList
            data={rows}
            keyExtractor={(row, idx) => {
              if (row.type === 'none') return '__none__';
              if (row.type === 'header') return `__header__${row.label}`;
              return keyFn(row.item);
            }}
            contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
            renderItem={({ item: row }) => {
              if (row.type === 'header') {
                return (
                  <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4, backgroundColor: colors.background }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>{row.label.toUpperCase()}</Text>
                  </View>
                );
              }
              return (
                <TouchableOpacity
                  testID={testID ? `${testID}-${row.type === 'none' ? 'none' : keyFn(row.item)}` : undefined}
                  style={{ padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}
                  onPress={() => { onSelect(row.type === 'none' ? null : row.item); onClose(); }}
                >
                  {row.type === 'none'
                    ? <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>None</Text>
                    : renderItem(row.item)
                  }
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

function ArmorEquipmentPicker({ visible, onClose, character, armorCatalog, slot, onEquip, onAdd, onUnequip }: {
  visible: boolean;
  onClose: () => void;
  character: Character;
  armorCatalog: Armor[];
  slot: 'body' | 'helmet';
  onEquip: (armor: Armor) => void;
  onAdd: (armor: Armor) => void;
  onUnequip: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [showCatalog, setShowCatalog] = useState(false);
  const desktopWeb = Platform.OS === 'web' && width >= 900;
  const slotLabel = slot === 'body' ? 'CARRIED ARMOR' : 'CARRIED HELMETS';
  const title = slot === 'body' ? 'SELECT BODY ARMOR' : 'SELECT HELMET';
  const addLabel = slot === 'body' ? '+ ADD ARMOR' : '+ ADD HELMET';
  const equippedId = slot === 'body' ? character.equippedBodyArmorId : character.equippedHelmetId;
  const normalizedCharacter = useMemo(() => normalizeCharacterInventory(character), [character]);
  const carriedArmor = useMemo(() => {
    const carriedIds = normalizedCharacter.inventoryItems
      ?.filter(item => item.category === 'armor')
      .map(item => item.itemId) ?? [];
    return carriedIds
      .map(id => armorCatalog.find(item => item.id === id))
      .filter((item): item is Armor => !!item && item.slot === slot);
  }, [armorCatalog, normalizedCharacter, slot]);
  const catalogArmor = armorCatalog.filter(item => item.slot === slot);
  const close = () => {
    setShowCatalog(false);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={{
        flex: 1,
        justifyContent: desktopWeb ? 'center' : 'flex-end',
        alignItems: 'center',
        padding: desktopWeb ? 24 : 0,
        backgroundColor: 'rgba(0,0,0,0.8)',
      }}>
        <View style={{
          width: '100%',
          maxWidth: desktopWeb ? 680 : undefined,
          maxHeight: desktopWeb ? '82%' : '94%',
          paddingTop: desktopWeb ? 0 : insets.top,
          backgroundColor: colors.card,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          borderRadius: desktopWeb ? 16 : 0,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
        }}>
          <View style={{
            minHeight: 54,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingHorizontal: 16,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}>
            <Text style={{ flex: 1, color: colors.primary, fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>
              {showCatalog ? 'ADD FROM CATALOG' : title}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 12, gap: 8, paddingBottom: insets.bottom + 16 }}>
            {showCatalog ? (
              <>
                <TouchableOpacity
                  testID={`character-armor-picker-back-${slot}`}
                  accessibilityRole="button"
                  onPress={() => setShowCatalog(false)}
                  style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 6 }}
                >
                  <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>{slotLabel}</Text>
                </TouchableOpacity>
                {catalogArmor.map(item => (
                  <View
                    key={item.id}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.secondary }}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{item.name}</Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{item.weight} lb</Text>
                    </View>
                    <TouchableOpacity
                      testID={`character-armor-add-${slot}-${item.id}`}
                      accessibilityRole="button"
                      accessibilityLabel="ADD"
                      onPress={() => {
                        onAdd(item);
                        setShowCatalog(false);
                      }}
                      style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: colors.primary, borderRadius: 5 }}
                    >
                      <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>ADD</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </>
            ) : (
              <>
                <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>
                  {slotLabel}
                </Text>
                {carriedArmor.map(item => {
                  const hits = armorHits(character.armorConditionStates, item.id);
                  const conditionPercent = Math.max(0, 100 - hits * 2);
                  const isEquipped = equippedId === item.id;
                  const quantity = getInventoryItemQuantity(normalizedCharacter.inventoryItems, 'armor', item.id);
                  return (
                    <View
                      key={item.id}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderWidth: 1, borderColor: isEquipped ? colors.primary : colors.border, borderRadius: 7, backgroundColor: colors.secondary }}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ color: isEquipped ? colors.primary : colors.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                          {item.name}{quantity > 1 ? ` × ${quantity}` : ''}
                        </Text>
                        <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                          <Text>CONDITION</Text>{` ${conditionPercent}% · ${hits}/50 `}
                          <Text>HITS</Text>
                        </Text>
                      </View>
                      <TouchableOpacity
                        testID={`character-armor-equip-${slot}-${item.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={isEquipped ? 'UNEQUIP' : 'EQUIP'}
                        onPress={() => {
                          if (isEquipped) onUnequip();
                          else onEquip(item);
                          close();
                        }}
                        style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: isEquipped ? colors.border : colors.primary, borderRadius: 5 }}
                      >
                        <Text style={{ color: isEquipped ? colors.mutedForeground : colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>
                          {isEquipped ? 'UNEQUIP' : 'EQUIP'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
                <TouchableOpacity
                  testID={`character-armor-open-catalog-${slot}`}
                  accessibilityRole="button"
                  onPress={() => setShowCatalog(true)}
                  style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: 6 }}
                >
                  <Feather name="plus" size={14} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>{addLabel}</Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Confirm Modal (cross-platform; Alert.alert buttons don't work on web) ────
function ConfirmModal({ visible, title, message, confirmLabel, cancelLabel, confirmColor, testIDPrefix, onCancel, onConfirm }: {
  visible: boolean; title: string; message: string; confirmLabel?: string; cancelLabel?: string;
  confirmColor?: string; testIDPrefix?: string; onCancel: () => void; onConfirm: () => void;
}) {
  const colors = useColors();
  const headingRef = useRef<View>(null);

  useEffect(() => {
    if (!visible || Platform.OS === 'web') return;
    const focusTimeout = setTimeout(() => {
      const headingNode = findNodeHandle(headingRef.current);
      if (headingNode !== null) AccessibilityInfo.setAccessibilityFocus(headingNode);
    }, 350);
    return () => clearTimeout(focusTimeout);
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View
        accessibilityViewIsModal
        importantForAccessibility="yes"
        style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.8)', padding: 24 }}
      >
        <View style={{ width: '100%', maxWidth: 380, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          <View style={{ padding: 20, gap: 8 }}>
            <View
              ref={headingRef}
              accessible
              accessibilityRole="header"
              accessibilityLabel={translateText(title)}
            >
              <Text accessible={false} style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>{title}</Text>
            </View>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 20 }}>{message}</Text>
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border }}>
            <TouchableOpacity testID={testIDPrefix ? `${testIDPrefix}-cancel` : undefined} accessibilityRole="button" accessibilityLabel={cancelLabel ?? 'CANCEL'} style={{ flex: 1, paddingVertical: 14, alignItems: 'center', borderRightWidth: 1, borderRightColor: colors.border }} onPress={onCancel}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{cancelLabel ?? 'CANCEL'}</Text>
            </TouchableOpacity>
            <TouchableOpacity testID={testIDPrefix ? `${testIDPrefix}-confirm` : undefined} accessibilityRole="button" accessibilityLabel={confirmLabel ?? 'DELETE'} style={{ flex: 1, paddingVertical: 14, alignItems: 'center' }} onPress={onConfirm}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: confirmColor ?? colors.destructive, letterSpacing: 1 }}>{confirmLabel ?? 'DELETE'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Character Form Modal ─────────────────────────────────────────────────────
function CharacterFormModal({ character, onSave, onClose, visible, playerEditMode = false, isPlayerCreate = false, onPlayerPortraitCleared, onPlayerBoardImageCleared }: {
  character: Character | null; onSave: (c: Character) => void; onClose: () => void; visible: boolean; playerEditMode?: boolean; isPlayerCreate?: boolean;
  onPlayerPortraitCleared?: () => void; onPlayerBoardImageCleared?: () => void;
}) {
  const { locale } = useLocalization();
  const colors = useColors();
  const mobileWebLandscape = useMobileWebLandscape();
  const { width: windowWidth } = useWindowDimensions();
  const { completeAction } = useAppTour();
  const multiplayer = useMultiplayer();
  const restrictedPlayer = multiplayer.playerControlsRestricted;
  const combatVoicePreviewPlayer = useAudioPlayer(null);
  const insets = useSafeAreaInsets();
  const modalTopInset = mobileWebLandscape ? 8 : Math.max(insets.top, Platform.OS === 'web' ? 67 : 56);
  const {
    characters, allWeapons, allArmor, allAmmo, ammoWeightProfiles, ammoWeightEnabled, campaignRuleTags,
    customConsumables, customTools, customPerks: campaignCustomPerks, hardcoreRadiationRules,
    mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    customRaces, campaignRaceTags, saveCustomRaces, saveCampaignRaceTags, campaignStatuses,
    customCombatVoiceProfiles, saveCustomCombatVoiceProfiles,
    addCombatLogEntry, campaignElapsedMinutes, customCurrencies, adjustCharacterCaps,
  } = useApp();
  const customPerks = playerEditMode
    ? multiplayer.assignedCharacter?.customPerks ?? campaignCustomPerks
    : campaignCustomPerks;
  const resolvePerkById = useCallback((perkId: string) => {
    const builtIn = getPerkById(perkId);
    if (builtIn) return builtIn;
    const custom = customPerks.find(perk => perk.id === perkId);
    return custom ? customPerkAsPerk(custom) : undefined;
  }, [customPerks]);
  const [char, setCharState] = useState<Character>(character ?? makeDefaultCharacter());
  const [advancedAppearanceOpen, setAdvancedAppearanceOpen] = useState(false);
  const [playerBoardArtworkOpen, setPlayerBoardArtworkOpen] = useState(false);
  const fo3Active = useFo3Assets();
  const advancedPreviewBoard = useMemo(() => createTacticalBoard(), []);
  const advancedPreviewToken = useMemo(
    () => ({ ...makeBoardToken(char.id, { q: 10, r: 10 }, !!char.vehicle), ...(char.boardAppearance ?? {}) }),
    [char.boardAppearance, char.id, char.vehicle],
  );
  const [unconsciousRoundsDraft, setUnconsciousRoundsDraft] = useState(1);
  useEffect(() => {
    setUnconsciousRoundsDraft(Math.max(1, character?.isKnockedOut ? character.knockOutRoundsLeft : 1));
  }, [character?.id, visible]);
  const staticPortrait = useStaticArtworkUri(char.portrait);
  const initialDraftRef = useRef<unknown>(snapshotCharacterDraft(char));
  const [showUnsavedChangesPrompt, setShowUnsavedChangesPrompt] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const setChar = useCallback<React.Dispatch<React.SetStateAction<Character>>>(action => {
    setCharState(previous => {
      const candidate = typeof action === 'function' ? action(previous) : action;
      return candidate;
    });
  }, []);
  const [specialPoolTotal, setSpecialPoolTotal] = useState(40);
  const [perkSearch, setPerkSearch] = useState('');
  const [showNaturalProt, setShowNaturalProt] = useState(false);
  const [showBioEditor, setShowBioEditor] = useState(false);
  const [customRaceEditorVisible, setCustomRaceEditorVisible] = useState(false);
  const [customRaceEditorId, setCustomRaceEditorId] = useState<string | null>(null);
  const [showVoiceProfileModal, setShowVoiceProfileModal] = useState(false);

  // Weapon/armor pickers
  const [showBodyPick, setShowBodyPick] = useState(false);
  const [showHelmetPick, setShowHelmetPick] = useState(false);
  const [handPick, setHandPick] = useState<null | 'left' | 'right'>(null);
  const [showInventoryPick, setShowInventoryPick] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState('');
  const [showChemPick, setShowChemPick] = useState(false);
  const [showAddictionChemPick, setShowAddictionChemPick] = useState(false);
  const [showAddictionStagePick, setShowAddictionStagePick] = useState(false);
  const [pendingAddictionStageId, setPendingAddictionStageId] = useState<string | null>(null);
  const [pendingAddictionLegacyStatusId, setPendingAddictionLegacyStatusId] = useState<string | null>(null);

  // Perks tab: only-show-available toggle
  const [onlyAvailablePerks, setOnlyAvailablePerks] = useState(false);
  const [showCustomPerkManager, setShowCustomPerkManager] = useState(false);
  const [showCustomStatusManager, setShowCustomStatusManager] = useState(false);
  const [perkRefundId, setPerkRefundId] = useState<string | null>(null);
  const [perkRefundMode, setPerkRefundMode] = useState<'one' | 'all'>('all');
  const [tagPerkPickerId, setTagPerkPickerId] = useState<string | null>(null);
  const [mutatePerkPickerId, setMutatePerkPickerId] = useState<string | null>(null);
  const [mutateOldTraitId, setMutateOldTraitId] = useState<string | null>(null);

  // Skill points GM adjustment input
  const [skillPointsInput, setSkillPointsInput] = useState('');
  useEffect(() => {
    if (!restrictedPlayer) return;
    setShowCustomPerkManager(false);
    setSkillPointsInput('');
  }, [restrictedPlayer]);
  const [radiationInput, setRadiationInput] = useState('');
  const [pendingRadiation, setPendingRadiation] = useState<number | null>(null);
  const [xpAwardInput, setXpAwardInput] = useState('');

  // Injury form
  const [addingInjury, setAddingInjury] = useState(false);
  const [injLocation, setInjLocation] = useState<Injury['location']>('torso');
  const [injDesc, setInjDesc] = useState('');
  const [editingInjuryCauseId, setEditingInjuryCauseId] = useState<string | null>(null);
  const [injuryCauseDraft, setInjuryCauseDraft] = useState('');

  useEffect(() => {
    if (!visible) {
      // Modal is closing — always restore scrollability in case a crop drag was
      // interrupted (e.g. modal dismissed by swipe while dragging).
      setCropDragging(false);
      setAdvancedAppearanceOpen(false);
      setPlayerBoardArtworkOpen(false);
      setShowUnsavedChangesPrompt(false);
      setCustomRaceEditorVisible(false);
      setShowCustomPerkManager(false);
      setShowCustomStatusManager(false);
      setEditingInjuryCauseId(null);
      setInjuryCauseDraft('');
      setPendingAddictionStageId(null);
      setPendingAddictionLegacyStatusId(null);
      setShowAddictionChemPick(false);
      setShowAddictionStagePick(false);
      return;
    }
    const c = character ?? makeDefaultCharacter();
    setCharState(c);
    setAdvancedAppearanceOpen(false);
    initialDraftRef.current = snapshotCharacterDraft(c);
    setShowUnsavedChangesPrompt(false);
    setActiveTab(0);
    setPerkSearch('');
    setShowCustomPerkManager(false);
    setShowCustomStatusManager(false);
    setEditingInjuryCauseId(null);
    setInjuryCauseDraft('');
    // Estimate pool from current SPECIAL sum
    const sum = Object.values(c.special).reduce((a, b) => a + b, 0);
    setSpecialPoolTotal(Math.max(40, sum));
  }, [visible]);

  // ─── Derived computations ────────────────────────────────────────────────────
  const race = getCharacterRaceDefinition(char) ?? RACES[0];
  const activeCharacterConditionIds = new Set(char.conditions ?? []);
  const conditionDefinitions = getAllConditionDefinitions(campaignStatuses).filter(condition => {
    const campaignStatus = campaignStatuses.find(status => status.id === condition.id);
    return !campaignStatus?.retired || activeCharacterConditionIds.has(condition.id);
  });
  for (const conditionId of char.conditions ?? []) {
    if (!conditionDefinitions.some(condition => condition.id === conditionId)) {
      conditionDefinitions.push({
        id: conditionId,
        name: conditionId,
        description: 'Saved status without a current campaign definition.',
        statMods: {},
        blocksHealing: false,
      });
    }
  }
  const alcoholActive = (char.conditions ?? []).includes(CONDITION_IDS.drunk);
  const addictionStatusOptions = conditionDefinitions.filter(condition => isAddictionStatusId(condition.id));
  const addictionChemChoices = [
    ...getChemProfileChoices(customConsumables),
    ...ALCOHOL_CONSUMABLES.map(({ id, name, description }) => ({ id, name, description })),
  ];
  const addictionChemName = (chemId: string, lastKnownChemName?: string) =>
    addictionChemChoices.find(chem => chem.id === chemId)?.name ?? lastKnownChemName ?? chemId;
  const openAddictionCausePicker = (stageId: string, legacyStatusId?: string) => {
    if (!isAddictionStatusId(stageId)) return;
    setPendingAddictionStageId(stageId);
    setPendingAddictionLegacyStatusId(legacyStatusId ?? null);
    setShowAddictionChemPick(true);
  };
  const legacyAddictionStatuses = [...new Set((char.conditions ?? []).filter(isAddictionStatusId))];
  const gasMaskProtectionActive = hasGasMaskProtection(char);
  const powerArmorHelmetAutoMask = char.equippedHelmetId === POWER_ARMOR_HELMET_ID;
  const positionQuickRule = QUICK_RULES.find(rule => rule.id === 'positions');
  const postureStatus = char.position === 'prone'
    ? { label: 'Prone', description: positionQuickRule?.details[1] }
    : char.position === 'crouching'
      ? { label: 'Crouching', description: positionQuickRule?.details[0] }
      : null;
  const combatVoiceProfileId = getCombatCharacterSoundProfileId(char, customCombatVoiceProfiles);
  const combatVoiceProfile = getCombatVoiceProfile(combatVoiceProfileId, customCombatVoiceProfiles);
  const combatVoiceAssets = getCombatVoiceSoundAssets(combatVoiceProfileId, customCombatVoiceProfiles);
  const raceTagOptions = useMemo(
    () => getSelectableRaceTags(customRaces, campaignRaceTags, [char], char.raceTags)
      .map(tag => ({ ...tag, appliesTo: 'both' as const })),
    [customRaces, campaignRaceTags, char, char.raceTags],
  );
  const baseSkills = useMemo(() => calcBaseSkills(char.special), [char.special]);
  // Purchases are stored against saved SPECIAL.  Rebase them for display only;
  // traits/perks must never be written back into char.skills.
  const permanentSpecial = useMemo(() => {
    const withTraits = applyImmediateTraitSpecial(char.special, char.traits);
    const perkStats = computePerkStatBonuses(char);
    for (const key of SPECIAL_KEYS) withTraits[key] += perkStats[key] ?? 0;
    const wornArmor = allArmor.filter(armor =>
      armor.id === char.equippedBodyArmorId || armor.id === char.equippedHelmetId);
    const customStats = computeCustomPerkEffects(char, customPerks, {
      weapon: allWeapons.find(weapon => weapon.id === char.equippedWeaponId),
      armor: wornArmor,
      mode: 'single',
    });
    for (const key of SPECIAL_KEYS) withTraits[key] += customStats.specialBonuses[key] ?? 0;
    return withTraits;
  }, [char, allArmor, allWeapons, customPerks]);
  const tagRules = useMemo(() => calculateTagSkillRules(char.traits, undefined, char.perks), [char.traits, char.perks]);
  const armorSheet = useMemo(() => resolveArmorAwareSheet({
    special: char.special, skills: char.skills,
    taggedSkills: [...char.taggedSkills, ...tagRules.freeTagSkills],
    traits: char.traits, perks: char.perks, conditions: char.conditions, addictions: char.addictions, effects: char.effects,
    raceBounds: { min: race.specialMin, max: race.specialMax },
    raceDefinition: race,
    racialNaturalArmorClass: race.naturalACBonus,
    naturalArmorClass: char.naturalProtection?.armorClass,
    manualDerivedStats: char.manualDerivedStats,
    usesDerivedArmorClass: char.usesDerivedArmorClass,
    nightPersonPeriod: char.nightPersonPeriod,
    tempAC: char.tempAC,
    radiationResistance: char.radiationResistance, gasResistance: char.gasResistance,
    wearingGasMask: gasMaskProtectionActive,
    poisonResistance: char.poisonResistance, electricityResistance: char.electricityResistance,
    carriedToolDefensiveBuffs: getCarriedToolDefensiveBuffs(char, customTools),
    accumulatedRadiation: char.accumulatedRadiation, hardcoreRadiationRules,
    raceId: char.race, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    equippedBodyArmorId: char.equippedBodyArmorId, equippedHelmetId: char.equippedHelmetId,
    armorConditionStates: char.armorConditionStates, allArmor,
  }), [
    char, allArmor, race, tagRules.freeTagSkills, customTools, hardcoreRadiationRules,
    mutantGhoulRadiationRules, ghoulRadiationHealingOption,
  ]);
  const customCriticalSummary = useMemo(
    () => summarizeCustomCriticalEffects(
      char,
      customPerks,
      [armorSheet.bodyArmor, armorSheet.helmet].filter((armor): armor is Armor => !!armor),
    ),
    [char, customPerks, armorSheet.bodyArmor, armorSheet.helmet],
  );
  const gasExposureResistances = resolveGasExposureResistances({
    gasResistance: (char.gasResistance ?? 0) + (armorSheet.carriedToolDefensiveBuffs.gasResistance ?? 0),
    gasResistanceInhaled: char.gasResistanceInhaled === undefined
      ? undefined : char.gasResistanceInhaled + (armorSheet.carriedToolDefensiveBuffs.gasResistance ?? 0),
    gasResistanceContact: char.gasResistanceContact === undefined
      ? undefined : char.gasResistanceContact + (armorSheet.carriedToolDefensiveBuffs.gasResistance ?? 0),
    wearingGasMask: gasMaskProtectionActive,
    bodyArmor: armorSheet.bodyArmor,
    helmet: armorSheet.helmet,
    helmetGasActive: armorSheet.helmet?.id !== 'environmental_helmet'
      || armorSheet.bodyArmor?.id === 'brotherhood_env_armor'
      || armorSheet.bodyArmor?.id === 'brotherhood_env_armor_mk2',
  });
  const effectiveSkills = useMemo(() => {
    const result = { ...armorSheet.effectiveSkills };
    const wornArmor = allArmor.filter(armor =>
      armor.id === char.equippedBodyArmorId || armor.id === char.equippedHelmetId);
    const customSkills = computeCustomPerkEffects(char, customPerks, {
      weapon: allWeapons.find(weapon => weapon.id === char.equippedWeaponId),
      armor: wornArmor,
      mode: 'single',
    }).skillBonuses;
    for (const [skill, bonus] of Object.entries(customSkills)) {
      const key = skill as keyof typeof result;
      result[key] += bonus ?? 0;
    }
    const carriedToolBonuses = getCarriedToolSkillBonuses(char, customTools);
    for (const [skill, bonus] of Object.entries(carriedToolBonuses)) {
      const key = skill as keyof typeof result;
      result[key] += bonus ?? 0;
    }
    return result;
  }, [armorSheet.effectiveSkills, char, allArmor, allWeapons, customPerks, customTools]);
  const radiationEffect = useMemo(
    () => radiationSicknessEffect(char.accumulatedRadiation ?? 0, armorSheet.radiationSicknessImmune),
    [char.accumulatedRadiation, armorSheet.radiationSicknessImmune],
  );
  const statusArmor = wornArmor(char, allArmor);
  const ghoulNaturalRadiationZero = armorSheet.ghoulRadiationHealingDivisor !== null;
  const radiationResistanceLocked = isRadiationResistanceLocked(char.race, {
    mutantGhoulRadiationRules,
    ghoulRadiationHealingOption,
  }) || ghoulNaturalRadiationZero;
  const lockedTagCount = useMemo(
    () => ALL_SKILLS.filter(sk => !canChangeSkillTag(char.skills[sk], baseSkills[sk])).length,
    [char.skills, baseSkills],
  );

  const recomputeDerived = recomputeCharacterDerived;

  const addCustomRaceTag = useCallback((value: string) => {
    const label = value.trim().slice(0, 80);
    const slug = normalizeRuleTag(label);
    if (!slug) return;
    const id = `race-custom-${slug}`;
    if (!campaignRaceTags.some(tag => tag.id === id)) {
      saveCampaignRaceTags([...campaignRaceTags, { id, label }]);
    }
    setChar(current => current.race === 'customRace'
      ? { ...current, raceTags: [...new Set([...(current.raceTags ?? []), id])] }
      : current);
  }, [campaignRaceTags, saveCampaignRaceTags]);

  const setSPECIAL = useCallback((key: keyof SPECIALStats, value: number) => {
    setChar(prev => {
      const raceRef = getCharacterRaceDefinition(prev) ?? RACES[0];
      const min = raceRef.specialMin[key];
      const max = raceRef.specialMax[key];
      const clamped = Math.max(min, Math.min(max, value));
      const newSpecial = { ...prev.special, [key]: clamped };
      // Recompute base skills but preserve manual offsets
      const oldBase = calcBaseSkills(prev.special);
      const newBase = calcBaseSkills(newSpecial);
      const skills = { ...prev.skills };
      for (const sk of ALL_SKILLS) {
        skills[sk] = rebaseSkillValue(prev.skills[sk], oldBase[sk], newBase[sk]);
      }
      const oldTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, prev.level, prev.perks);
      const newTotal = calculateTotalSkillPointPool(permanentIntelligence({ ...prev, special: newSpecial }), prev.traits, prev.level, prev.perks);
      const unspentSkillPoints = reconcileUnspentSkillPoints(prev.unspentSkillPoints, oldTotal, newTotal);
      return recomputeDerived({ ...prev, special: newSpecial, skills, unspentSkillPoints });
    });
  }, [recomputeDerived]);

  const setRace = useCallback((newRace: RaceType, customProfile?: CustomRaceDefinition) => {
    setChar(prev => {
      const selectedProfile = newRace === 'customRace'
        ? customProfile ?? (prev.race === 'customRace' ? prev.customRaceProfile : undefined)
        : undefined;
      const raceRef = selectedProfile ?? RACES.find(r => r.id === newRace) ?? RACES[0];
      const switchingProfile = !!selectedProfile && selectedProfile.id !== prev.customRaceId;
      const special = switchingProfile ? { ...selectedProfile.specialDefault } : { ...prev.special };
      for (const k of SPECIAL_KEYS) {
        special[k] = Math.max(raceRef.specialMin[k], Math.min(raceRef.specialMax[k], special[k]));
      }
      // Race bounds can move SPECIAL-derived skill bases. Preserve every
      // purchased offset so a race change cannot erase the tag-change lock or
      // revalue previously spent skill points.
      const oldBase = calcBaseSkills(prev.special);
      const newBase = calcBaseSkills(special);
      const skills = { ...prev.skills };
      for (const sk of ALL_SKILLS) {
        skills[sk] = rebaseSkillValue(prev.skills[sk], oldBase[sk], newBase[sk]);
      }
      const oldTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, prev.level, prev.perks);
      const newTotal = calculateTotalSkillPointPool(permanentIntelligence({ ...prev, special }), prev.traits, prev.level, prev.perks);
      const unspentSkillPoints = reconcileUnspentSkillPoints(prev.unspentSkillPoints, oldTotal, newTotal);
      // Reset elemental resistances to the new race's natural defaults
      const radiationResistance = raceRef.naturalDR;
      const gasResistance = raceRef.naturalGasDR;
      const electricityResistance = raceRef.naturalElecDR;
      // Reset natural protection to the new race's defaults (or undefined)
      const naturalProtection = raceRef.naturalProtection ? { ...raceRef.naturalProtection } : undefined;
      const previousRaceWeapons = new Set(prev.raceNaturalWeaponIds ?? []);
      const requestedRaceWeaponIds = selectedProfile
        ? [...new Set(selectedProfile.naturalWeaponIds.filter(id => allWeapons.some(weapon => weapon.id === id)))]
        : [];
      const inventoryWeaponCounts = { ...(prev.inventoryWeaponCounts ?? {}) };
      for (const id of previousRaceWeapons) {
        const remaining = Math.max(0, (inventoryWeaponCounts[id] ?? 1) - 1);
        if (remaining > 0) inventoryWeaponCounts[id] = remaining;
        else delete inventoryWeaponCounts[id];
      }
      const grantedRaceWeapons = requestedRaceWeaponIds.filter(id => !inventoryWeaponCounts[id]);
      for (const id of grantedRaceWeapons) inventoryWeaponCounts[id] = 1;
      const inventoryWeaponIds = [...new Set([
        ...(prev.inventoryWeaponIds ?? []).filter(id => !!inventoryWeaponCounts[id]),
        ...requestedRaceWeaponIds,
      ])];
      const raceWeaponRemoved = (id?: string) => !!id && previousRaceWeapons.has(id) && !requestedRaceWeaponIds.includes(id);
      return recomputeDerived({
        ...prev,
        race: newRace,
        combatSoundProfileId: newRace === 'human'
          ? 'humanMale'
          : newRace === 'ghoul'
            ? 'ghoulMale'
            : undefined,
        customRaceId: selectedProfile?.id,
        customRaceProfile: selectedProfile,
        raceTags: getRaceTagsForSelection(newRace, prev.race, prev.raceTags),
        raceNaturalWeaponIds: grantedRaceWeapons,
        inventoryWeaponIds,
        inventoryWeaponCounts,
        equippedWeaponId: raceWeaponRemoved(prev.equippedWeaponId)
          ? requestedRaceWeaponIds[0]
          : prev.equippedWeaponId ?? requestedRaceWeaponIds[0],
        rightHandWeaponId: raceWeaponRemoved(prev.rightHandWeaponId)
          ? requestedRaceWeaponIds[0]
          : prev.rightHandWeaponId ?? requestedRaceWeaponIds[0],
        leftHandWeaponId: raceWeaponRemoved(prev.leftHandWeaponId)
          ? requestedRaceWeaponIds[1]
          : prev.leftHandWeaponId ?? requestedRaceWeaponIds[1],
        special, skills, unspentSkillPoints,
        radiationResistance, gasResistance, electricityResistance, naturalProtection,
      });
    });
  }, [recomputeDerived, allWeapons]);

  const saveCustomRaceProfile = useCallback((profile: CustomRaceDefinition) => {
    const updated = customRaces.some(raceProfile => raceProfile.id === profile.id)
      ? customRaces.map(raceProfile => raceProfile.id === profile.id ? profile : raceProfile)
      : [...customRaces, profile];
    saveCustomRaces(updated);
    setCustomRaceEditorVisible(false);
    setCustomRaceEditorId(null);
    setRace('customRace', profile);
  }, [customRaces, saveCustomRaces, setRace]);

  // Apply a level change: sync XP, adjust unspent skill points, recompute derived
  const applyLevel = useCallback((newLevel: number) => {
    setChar(prev => {
      const clamped = Math.max(1, Math.min(99, newLevel));
      if (clamped === prev.level) return prev;
      const oldTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, prev.level, prev.perks);
      const newTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, clamped, prev.perks);
      const unspentSkillPoints = reconcileUnspentSkillPoints(prev.unspentSkillPoints, oldTotal, newTotal);
      return recomputeDerived({
        ...prev, level: clamped, xp: xpForLevel(clamped), unspentSkillPoints,
      });
    });
  }, [recomputeDerived]);

  // Apply an XP change: sync level (and cascade via applyLevel semantics)
  const applyXP = useCallback((newXP: number) => {
    setChar(prev => {
      const xp = Math.max(0, Math.min(999999999, Math.floor(newXP) || 0));
      const newLevel = levelForXP(xp);
      const oldTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, prev.level, prev.perks);
      const newTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, newLevel, prev.perks);
      const unspentSkillPoints = newLevel !== prev.level
        ? reconcileUnspentSkillPoints(prev.unspentSkillPoints, oldTotal, newTotal)
        : prev.unspentSkillPoints;
      return recomputeDerived({ ...prev, xp, level: newLevel, unspentSkillPoints });
    });
  }, [recomputeDerived]);
  const awardXP = () => {
    const baseAward = Math.max(0, Number.parseInt(xpAwardInput, 10) || 0);
    if (!baseAward) return;
    const awarded = applySwiftLearnerXp(baseAward, char.perks);
    applyXP(char.xp + awarded);
    addCombatLogEntry(
      `${char.name} earns ${awarded} XP${awarded !== baseAward ? ` (${baseAward} base + ${awarded - baseAward} Swift Learner)` : ''}.`,
      'action',
      char.id,
    );
    setXpAwardInput('');
  };

  // Natural protection editor helper
  const setNaturalProtectionField = useCallback((field: keyof NaturalProtection, value: number) => {
    setChar(prev => {
      const base = prev.naturalProtection ?? { ...EMPTY_NATURAL_PROTECTION };
      const isDR = field.startsWith('dr');
      const clamped = Math.max(0, isDR ? Math.min(100, value) : Math.min(999, value));
      const next: NaturalProtection = { ...base, [field]: clamped };
      return { ...prev, naturalProtection: next };
    });
  }, []);

  // SPECIAL point tracking
  const specialSum = Object.values(char.special).reduce((a, b) => a + b, 0);
  const specialRemaining = specialPoolTotal - specialSum;

  // Perk point tracking (race-specific cadence)
  const perkCadence = calculatePerkCadence(race.perksPerLevels ?? 3, char.traits);
  const perkPointsAvailable = Math.floor(char.level / perkCadence);
  const perkPointsUsed = calcUsedPerkPoints(char.perks);
  const perkPointsRemaining = perkPointsAvailable - perkPointsUsed;

  // Skill points: unspentSkillPoints from char
  const skillPointsTotal = calculateTotalSkillPointPool(permanentSpecial.intelligence, char.traits, char.level, char.perks);

  // Skill update: tagged skills cost 1 point for +2; untagged cost 1 point for +1.
  // Decrement is symmetric: tagged -2 refunds 1 point, untagged -1 refunds 1 point.
  // 'delta' is always +1 or -1 (one operation = one button press).
  const adjustSkill = useCallback((sk: SkillType, delta: 1 | -1) => {
    setChar(prev => {
      const base = calcBaseSkills(prev.special)[sk];
      const isTagged = prev.taggedSkills.includes(sk) || calculateTagSkillRules(prev.traits, undefined, prev.perks).freeTagSkills.includes(sk);
      const result = applySkillPointOperation({
        currentValue: prev.skills[sk],
        baseValue: base,
        unspentSkillPoints: prev.unspentSkillPoints,
        tagged: isTagged,
        direction: delta,
      });
      if (!result.changed) {
        if (delta > 0) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        return prev;
      }
      return {
        ...prev,
        skills: { ...prev.skills, [sk]: result.skillValue },
        unspentSkillPoints: result.unspentSkillPoints,
      };
    });
  }, []);

  const toggleTag = useCallback((sk: SkillType) => {
    setChar(prev => {
      const baseSkills = calcBaseSkills(prev.special);
      if (!canChangeSkillTag(prev.skills[sk], baseSkills[sk])) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        return prev;
      }
      const rules = calculateTagSkillRules(prev.traits, undefined, prev.perks);
      const freeTag = rules.freeTagSkills.includes(sk);
      const isTagged = prev.taggedSkills.includes(sk) || freeTag;
      if (freeTag) return prev;
      const selectableTags = prev.taggedSkills.filter(tag => !rules.freeTagSkills.includes(tag));
      if (!isTagged && selectableTags.length >= rules.selectableCapacity) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        return prev;
      }
      return {
        ...prev,
        taggedSkills: isTagged ? prev.taggedSkills.filter(t => t !== sk) : [...prev.taggedSkills, sk],
      };
    });
  }, []);

  const assignTagPerkSkill = useCallback((skill: SkillType) => {
    if (!tagPerkPickerId) return;
    setChar(prev => ({
      ...prev,
      perks: prev.perks.map(perk => perk.perkId === tagPerkPickerId
        ? { ...perk, bonusTaggedSkill: skill }
        : perk),
    }));
    setTagPerkPickerId(null);
  }, [tagPerkPickerId]);

  const beginMutateTraitSelection = useCallback((perkId: string) => {
    setMutatePerkPickerId(perkId);
    setMutateOldTraitId(null);
  }, []);

  const assignMutatedTrait = useCallback((addedTraitId: string) => {
    if (!mutatePerkPickerId || !mutateOldTraitId) return;
    setChar(prev => {
      const oldTrait = mutateOldTraitId;
      if (!(prev.traits ?? []).includes(oldTrait) || (prev.traits ?? []).includes(addedTraitId)) return prev;
      return recomputeDerived({
        ...prev,
        traits: (prev.traits ?? []).filter(traitId => traitId !== oldTrait).concat(addedTraitId),
        perks: prev.perks.map(perk => perk.perkId === mutatePerkPickerId
          ? { ...perk, replacedTrait: { removedTraitId: oldTrait, addedTraitId } }
          : perk),
      });
    });
    setMutatePerkPickerId(null);
    setMutateOldTraitId(null);
  }, [mutatePerkPickerId, mutateOldTraitId, recomputeDerived]);

  const togglePerk = useCallback((perkId: string) => {
    setChar(prev => {
      const existing = prev.perks.find(p => p.perkId === perkId);
      const perk = resolvePerkById(perkId);
      if (!perk) return prev;
      if (!existing || existing.rank < perk.maxRanks) {
        // Adding a new perk or increasing rank — verify eligibility + points.
        const currentRanks = existing?.rank ?? 0;
        const bodyArmor = allArmor.find(armor => armor.id === prev.equippedBodyArmorId && armor.slot === 'body');
        const helmet = allArmor.find(armor => armor.id === prev.equippedHelmetId && armor.slot === 'helmet');
        const { allowed } = canTakePerk(prev, perk, currentRanks, aggregateArmorEffects(bodyArmor, helmet));
        if (!allowed || perkPointsRemaining <= 0) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return prev;
        }
        const breakTheRulesPending = breakTheRulesPendingAfterPurchase(prev.breakTheRulesPending, perkId);
        const customDefinition = customPerks.find(custom => custom.id === perkId);
        const applyCustomGrants = (updated: Character, previousRank: number, targetRank: number): Character => {
          if (!customDefinition) return updated;
          const oldTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, prev.level, prev.perks);
          const withGrants = syncCustomPerkOneTimeGrants(updated, customDefinition, previousRank, targetRank);
          const newTotal = calculateTotalSkillPointPool(
            permanentIntelligence(withGrants),
            withGrants.traits,
            withGrants.level,
            withGrants.perks,
          );
          return {
            ...withGrants,
            unspentSkillPoints: reconcileUnspentSkillPoints(withGrants.unspentSkillPoints, oldTotal, newTotal),
          };
        };
        if (!existing) {
          const newPerk: Character['perks'][number] = {
            perkId,
            rank: 1,
            takenAtLevel: prev.level,
            ...(perkId === 'educated' ? { rankTakenAtLevels: [prev.level] } : {}),
          };
          let xpBonus = 0;
          if (perkId === 'here_and_now') {
            xpBonus = Math.max(0, xpForLevel(prev.level + 1) - prev.xp);
            newPerk.appliedXpBonus = xpBonus;
            newPerk.levelBeforeXpBonus = prev.level;
          }
          const updated = {
            ...prev,
            breakTheRulesPending,
            xp: prev.xp + xpBonus,
            level: levelForXP(prev.xp + xpBonus),
            perks: [...prev.perks, newPerk],
          };
          return recomputeDerived(applyCustomGrants(updated, 0, 1));
        }
        const targetRank = existing.rank + 1;
        const updated = {
          ...prev,
          breakTheRulesPending,
          perks: prev.perks.map(p => p.perkId === perkId ? {
            ...p,
            rank: targetRank,
            ...(perkId === 'educated' ? {
              rankTakenAtLevels: [
                ...(p.rankTakenAtLevels ?? Array.from({ length: p.rank }, () => p.takenAtLevel ?? prev.level)),
                prev.level,
              ],
            } : {}),
          } : p),
        };
        return recomputeDerived(applyCustomGrants(updated, existing.rank, targetRank));
      }
      return prev;
    });
  }, [perkPointsRemaining, recomputeDerived, allArmor, resolvePerkById, customPerks]);

  const confirmPerkRefund = useCallback(() => {
    if (!perkRefundId) return;
    setChar(prev => {
      const owned = prev.perks.find(perk => perk.perkId === perkRefundId);
      if (!owned) return prev;

      if (perkRefundMode === 'one' && owned.rank > 1) {
        const targetRank = owned.rank - 1;
        const updated = {
          ...prev,
          perks: prev.perks.map(perk => perk.perkId === perkRefundId
            ? {
                ...perk,
                rank: targetRank,
                ...(perkRefundId === 'educated'
                  ? { rankTakenAtLevels: (perk.rankTakenAtLevels
                    ?? Array.from({ length: perk.rank }, () => perk.takenAtLevel ?? prev.level)).slice(0, -1) }
                  : {}),
              }
            : perk),
        };
        const customDefinition = customPerks.find(perk => perk.id === perkRefundId);
        const withReversedGrants = customDefinition
          ? syncCustomPerkOneTimeGrants(updated, customDefinition, owned.rank, targetRank)
          : reverseCustomPerkOneTimeGrantsAboveRank(updated, perkRefundId, targetRank);
        const oldSkillPointTotal = calculateTotalSkillPointPool(
          permanentIntelligence(prev),
          prev.traits,
          prev.level,
          prev.perks,
        );
        const newSkillPointTotal = calculateTotalSkillPointPool(
          permanentIntelligence(withReversedGrants),
          withReversedGrants.traits,
          withReversedGrants.level,
          withReversedGrants.perks,
        );
        return recomputeDerived({
          ...withReversedGrants,
          unspentSkillPoints: reconcileUnspentSkillPoints(
            prev.unspentSkillPoints,
            oldSkillPointTotal,
            newSkillPointTotal,
          ),
        });
      }

      const refunded = refundPerk(prev.perks, perkRefundId);
      const withoutCustomGrants = reverseCustomPerkOneTimeGrants(prev, perkRefundId);
      let traits = prev.traits ?? [];
      if (owned?.replacedTrait) {
        traits = traits
          .filter(traitId => traitId !== owned.replacedTrait!.addedTraitId)
          .concat(owned.replacedTrait.removedTraitId);
      }
      const perkTrackers = { ...(prev.perkTrackers ?? {}) };
      delete perkTrackers[perkRefundId];
      const remainingXp = Math.max(0, prev.xp - (owned?.appliedXpBonus ?? 0));
      const updatedWithoutPerk = { ...withoutCustomGrants, perks: refunded.perks };
      const oldSkillPointTotal = calculateTotalSkillPointPool(permanentIntelligence(prev), prev.traits, prev.level, prev.perks);
      const newSkillPointTotal = calculateTotalSkillPointPool(
        permanentIntelligence(updatedWithoutPerk),
        updatedWithoutPerk.traits,
        updatedWithoutPerk.level,
        updatedWithoutPerk.perks,
      );
      return recomputeDerived({
        ...updatedWithoutPerk,
        xp: remainingXp,
        level: Math.max(owned?.levelBeforeXpBonus ?? 1, levelForXP(remainingXp)),
        traits,
        perkTrackers,
        unspentSkillPoints: reconcileUnspentSkillPoints(
          prev.unspentSkillPoints,
          oldSkillPointTotal,
          newSkillPointTotal,
        ),
        breakTheRulesPending: perkRefundId === 'break_the_rules' ? false : prev.breakTheRulesPending,
      });
    });
    setPerkRefundId(null);
    setPerkRefundMode('all');
  }, [perkRefundId, perkRefundMode, recomputeDerived, customPerks]);

  const pickPortrait = useCallback(async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 1,
      base64: true,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      const extension = asset.fileName?.split('.').pop()?.toLowerCase();
      const mimeType = asset.mimeType?.toLowerCase()
        ?? (extension === 'gif' ? 'image/gif' : undefined);
      const isGif = asset.base64?.replace(/\s+/g, '').startsWith('R0lGOD')
        || mimeType === 'image/gif'
        || extension === 'gif';
      const portrait = isGif && asset.base64
        ? `data:image/gif;base64,${asset.base64}`
        : asset.uri;
      setChar(c => ({ ...c, portrait }));
    }
  }, []);

  const toggleTrait = useCallback((traitId: string) => {
    setChar(prev => {
      const current = prev.traits ?? [];
      let traits: string[];
      if (current.includes(traitId)) {
        traits = current.filter(t => t !== traitId);
      } else {
        const trait = getTraitById(traitId);
        if (!trait) return prev;
        const { allowed } = canTakeTrait(prev, trait);
        if (!allowed) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return prev;
        }
        traits = [...current, traitId];
      }
      const oldTotal = calculateTotalSkillPointPool(
        permanentIntelligence(prev),
        current,
        prev.level,
        prev.perks,
      );
      const next = { ...prev, traits };
      const newTotal = calculateTotalSkillPointPool(
        permanentIntelligence(next),
        traits,
        prev.level,
        next.perks,
      );
      const unspentSkillPoints = reconcileUnspentSkillPoints(
        prev.unspentSkillPoints,
        oldTotal,
        newTotal,
      );
      return recomputeDerived({ ...next, unspentSkillPoints });
    });
  }, [recomputeDerived]);

  // ─── Effects (chems) helpers ──────────────────────────────────────────────
  const addChemEffect = useCallback((chemId: string) => {
    const chem = getChem(chemId);
    const customChem = customConsumables.find(item => item.id === chemId && item.category === 'chem');
    if (!chem && !customChem) return;
    const effect = chem ? makeChemEffect(chem, 0) : makeCustomChemEffect(customChem!);
    const alreadyDependent = !!chem && (char.addictions ?? []).some(addiction => addiction.chemId === chem.id);
    const addictionPreview = chem && !alreadyDependent
      ? resolveChemAddictionCheck(chem, char.traits, char.perks)
      : null;
    const addictionCheck = addictionPreview && addictionPreview.baseChance > 0 && !addictionPreview.immune
      ? resolveChemAddictionCheck(chem!, char.traits, char.perks, Math.floor(Math.random() * 100) + 1)
      : addictionPreview;
    setChar(prev => {
      if (effect.chemId === 'antidote') {
        return removeOnePoisonDose(prev);
      }
      if (effect.chemId === 'radaway') {
        const scheduled = scheduleRadAway(prev, effect, campaignElapsedMinutes);
        return {
          ...scheduled,
          ...(chem && addictionCheck?.addicted
            ? { addictions: setCharacterAddiction(scheduled.addictions, chem.id, 'dependent', chem.name) }
            : {}),
        };
      }
      const prepared = effect.poisonType
        ? schedulePoisonEffect(effect, campaignElapsedMinutes, prev)
        : scheduleActiveEffect(effect, campaignElapsedMinutes);
      const hp = resolveHpChange(prev, prepared.hpMod ?? 0, campaignStatuses);
      const effects = [...(prev.effects ?? []), {
        ...prepared,
        ...(prepared.chemId === 'ultraStimpack'
          ? { aftershockHealingAmount: Math.max(0, hp - prev.currentHp) }
          : {}),
      }];
      return {
        ...prev,
        effects,
        currentHp: hp,
        ...(prepared.poisonType === 'C' ? {
          isKnockedOut: true,
          knockOutRoundsLeft: 0,
          position: 'prone' as const,
          campaignTimeKnockedOutUntilMinute: campaignElapsedMinutes + 12 * 60,
        } : {}),
        ...(chem && addictionCheck?.addicted
          ? { addictions: setCharacterAddiction(prev.addictions, chem.id, 'dependent', chem.name) }
          : {}),
      };
    });
    if (chem) {
      const result = alreadyDependent
        ? 'already dependent; no new roll'
        : addictionCheck?.roll === null
          ? addictionCheck.immune ? 'immune to addiction' : 'not addictive'
          : `d100 ${addictionCheck?.roll} vs. ${addictionCheck?.adjustedChance}% — ${addictionCheck?.addicted ? 'dependency developed' : 'no dependency'}`;
      addCombatLogEntry(`${char.name} takes ${chem.name}. Addiction check: ${result}${addictionCheck?.notes.length ? ` (${addictionCheck.notes.join('; ')})` : ''}.`, 'action', char.id);
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [customConsumables, char, addCombatLogEntry, campaignElapsedMinutes, campaignStatuses]);

  const addAlcoholEffect = useCallback(() => {
    setChar(prev => {
      const conditions = prev.conditions ?? [];
      return conditions.includes(CONDITION_IDS.drunk)
        ? prev
        : { ...prev, conditions: [...conditions, CONDITION_IDS.drunk] };
    });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const removeEffect = useCallback((id: string) => {
    setChar(prev => ({ ...prev, effects: (prev.effects ?? []).filter(e => e.id !== id) }));
  }, []);

  const toggleEffectActive = useCallback((id: string) => {
    setChar(prev => ({ ...prev, effects: (prev.effects ?? []).map(e => e.id === id ? { ...e, isActive: !e.isActive } : e) }));
  }, []);

  const advanceEffect = useCallback((id: string) => {
    setChar(prev => {
      const effects = prev.effects ?? [];
      const effect = effects.find(e => e.id === id);
      if (!effect || !effect.chemId) return prev;
      const chem = getChem(effect.chemId);
      if (!chem) {
        if (!effect.nextStage) return prev;
        const advanced = progressCustomEffect(effect);
        return { ...prev, effects: effects.map(e => e.id === id ? advanced ?? e : e) };
      }
      const next = progressChemEffect(effect, chem);
      if (next === null) {
        return { ...prev, effects: effects.filter(e => e.id !== id) };
      }
      return { ...prev, effects: effects.map(e => e.id === id ? next : e) };
    });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  // ─── Hand slots + inventory helpers ────────────────────────────────────────
  // Which arms are crippled (from injuries list — crippled/broken arm).
  const armStatus = useMemo(() => {
    const crippling = getEffectiveCripplingInjuries(char);
    return {
      left: crippling.some(i => i.location === 'leftArm'),
      right: crippling.some(i => i.location === 'rightArm'),
    };
  }, [char.injuries, char.traits]);

  // Is a weapon legal for a given hand given crippled arms?
  const weaponLegalForHand = useCallback((w: Weapon, hand: 'left' | 'right'): boolean => {
    const bothCrippled = armStatus.left && armStatus.right;
    if (bothCrippled) return false; // both arms crippled → None only
    const thisArmCrippled = hand === 'left' ? armStatus.left : armStatus.right;
    const hands = getWeaponHands(w);
    if (!thisArmCrippled) return true;
    // This arm crippled → only a 2-handed weapon with a sling, and only when
    // exactly one arm is crippled.
    const oneCrippled = armStatus.left !== armStatus.right;
    if (oneCrippled && hands === 2 && (w.mods ?? []).includes('sling')) return true;
    return false;
  }, [armStatus]);

  // Sync equippedWeaponId to primary (right hand, else left).
  const syncPrimaryWeapon = useCallback((c: Character): Character => {
    const primary = c.rightHandWeaponId ?? c.leftHandWeaponId;
    // Ensure every equipped weapon is represented by at least one carried copy.
    const inv = new Set(c.inventoryWeaponIds ?? []);
    if (c.leftHandWeaponId) inv.add(c.leftHandWeaponId);
    if (c.rightHandWeaponId) inv.add(c.rightHandWeaponId);
    const inventoryWeaponIds = Array.from(inv);
    const inventoryWeaponCounts = { ...(c.inventoryWeaponCounts ?? {}) };
    for (const id of inventoryWeaponIds) inventoryWeaponCounts[id] = Math.max(1, inventoryWeaponCounts[id] ?? 1);
    return { ...c, equippedWeaponId: primary, inventoryWeaponIds, inventoryWeaponCounts };
  }, []);

  const equipHand = useCallback((hand: 'left' | 'right', weapon: Weapon | null) => {
    setChar(prev => {
      if (!weapon) {
        const next = { ...prev, [hand === 'left' ? 'leftHandWeaponId' : 'rightHandWeaponId']: undefined };
        return recomputeDerived(syncPrimaryWeapon(next));
      }
      const hands = getWeaponHands(weapon);
      let next: Character;
      if (hands === 2) {
        // 2-handed fills both slots.
        next = { ...prev, leftHandWeaponId: weapon.id, rightHandWeaponId: weapon.id };
      } else {
        // 1-handed: if the other hand holds a 2-handed weapon (same id in both),
        // clear it first.
        const otherKey = hand === 'left' ? 'rightHandWeaponId' : 'leftHandWeaponId';
        const thisKey = hand === 'left' ? 'leftHandWeaponId' : 'rightHandWeaponId';
        const otherId = prev[otherKey];
        const otherIsTwoHanded = otherId && prev.leftHandWeaponId === prev.rightHandWeaponId;
        next = {
          ...prev,
          [thisKey]: weapon.id,
          ...(otherIsTwoHanded ? { [otherKey]: undefined } : {}),
        } as Character;
      }
      return recomputeDerived(syncPrimaryWeapon(next));
    });
  }, [recomputeDerived, syncPrimaryWeapon]);

  const addToInventory = useCallback((weapon: Weapon | null) => {
    if (!weapon) return;
    const normalized = normalizeCharacterInventory(char);
    const capacity = armorSheet.carryWeight + computePerkDerivedBonuses(char.perks, char.level).carryWeight;
    const carried = calculateInventoryWeight(normalized, {
      weapons: allWeapons,
      armor: allArmor,
      ammo: allAmmo,
      ammoWeightProfiles,
      ammoWeightEnabled,
      tools: [...BUILT_IN_TOOLS, ...customTools],
      consumables: customConsumables,
    });
    if (carried.totalWeight + weapon.weight > capacity) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setInventoryNotice(`Cannot carry another ${weapon.name}; capacity is ${capacity} lb.`);
      return;
    }
    const count = normalized.inventoryWeaponCounts?.[weapon.id] ?? 0;
    setChar({
      ...normalized,
      inventoryWeaponIds: [...new Set([...(normalized.inventoryWeaponIds ?? []), weapon.id])],
      inventoryWeaponCounts: { ...(normalized.inventoryWeaponCounts ?? {}), [weapon.id]: count + 1 },
    });
    setInventoryNotice('');
  }, [char, armorSheet.carryWeight, allWeapons, allArmor, allAmmo, ammoWeightProfiles, ammoWeightEnabled, customConsumables, customTools]);

  const removeFromInventory = useCallback((id: string) => {
    setChar(prev => {
      const counts = { ...(prev.inventoryWeaponCounts ?? {}) };
      const currentCount = counts[id] ?? 1;
      if (currentCount > 1) {
        counts[id] = currentCount - 1;
        return { ...prev, inventoryWeaponCounts: counts };
      }
      delete counts[id];
      const next: Character = {
        ...prev,
        inventoryWeaponIds: (prev.inventoryWeaponIds ?? []).filter(w => w !== id),
        inventoryWeaponCounts: counts,
        leftHandWeaponId: prev.leftHandWeaponId === id ? undefined : prev.leftHandWeaponId,
        rightHandWeaponId: prev.rightHandWeaponId === id ? undefined : prev.rightHandWeaponId,
      };
      return syncPrimaryWeapon(next);
    });
  }, [syncPrimaryWeapon]);

  // ─── Portrait drag-crop (PanResponder, works with mouse on web) ─────────────
  // While dragging, we disable the outer editor ScrollView so the crop gesture
  // doesn't fight with vertical scroll. We restore it on release/termination.
  const bannerLayout = useRef({ width: 1, height: 260 });
  const dragMoved = useRef(false);
  const [cropDragging, setCropDragging] = useState(false);
  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => (char.portraitFit ?? 'cover') === 'cover' && !!char.portrait,
    onMoveShouldSetPanResponder: () => (char.portraitFit ?? 'cover') === 'cover' && !!char.portrait,
    onPanResponderGrant: () => {
      dragMoved.current = false;
      setCropDragging(true);
    },
    onPanResponderMove: (_e, g) => {
      if (Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3) dragMoved.current = true;
      const { width, height } = bannerLayout.current;
      setChar(c => {
        const cur = c.portraitOffset ?? { x: 0.5, y: 0.5 };
        const nx = Math.max(0, Math.min(1, cur.x - g.dx / Math.max(1, width)));
        const ny = Math.max(0, Math.min(1, cur.y - g.dy / Math.max(1, height)));
        return { ...c, portraitOffset: { x: nx, y: ny } };
      });
    },
    onPanResponderRelease: () => {
      setCropDragging(false);
      if (!dragMoved.current) pickPortrait();
    },
    onPanResponderTerminate: () => {
      setCropDragging(false);
    },
  }), [char.portraitFit, char.portrait, pickPortrait]);

  // All perks (search-filtered). Legacy trait-as-perk ids are hidden from the
  // browser (they are traits in the manual) but their saved data / effects are
  // preserved — we just don't display or allow adding them here.
  const perkList = useMemo(() =>
    [...PERKS, ...customPerks.map(customPerkAsPerk)].filter(p => {
      if (HIDDEN_PERK_PICKER_IDS.has(p.id)) return false;
      if (playerEditMode && p.id === 'here_and_now') return false;
      if (perkSearch && !p.name.toLowerCase().includes(perkSearch.toLowerCase()) && !p.description.toLowerCase().includes(perkSearch.toLowerCase())) return false;
      return true;
    }), [perkSearch, customPerks]);

  const isValid = char.name.trim().length > 0;
  const portraitFitMode = char.portraitFit ?? 'cover';
  const nextPortraitFitMode = portraitFitMode === 'cover' ? 'contain' : 'cover';

  const handleSave = () => {
    if (!isValid) return;
    setShowUnsavedChangesPrompt(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onSave(recomputeDerived(char));
    completeAction('character-saved');
  };

  const saveInjuryCause = (injuryId: string, cause: string) => {
    setChar(current => ({
      ...current,
      injuries: updateInjuryCause(current.injuries, injuryId, cause),
    }));
    setEditingInjuryCauseId(null);
    setInjuryCauseDraft('');
  };

  const renderInjuryCard = (inj: Injury) => {
    const info = INJURY_LOCATION_INFO.find(location => location.location === inj.location);
    const causeText = getInjuryCauseText(inj.source);
    return (
      <View key={inj.id} testID={`character-injury-${inj.id}`} style={{ flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: inj.isActive ? colors.destructive + '66' : colors.border, backgroundColor: colors.secondary, gap: 10 }}>
        <TouchableOpacity
          testID={`character-injury-toggle-${inj.id}`}
          accessibilityRole="checkbox"
          accessibilityLabel={`${inj.isActive ? 'Deactivate' : 'Activate'} ${inj.description}`}
          accessibilityState={{ checked: inj.isActive }}
          onPress={() => setChar(current => ({ ...current, injuries: current.injuries.map(item => item.id === inj.id ? { ...item, isActive: !item.isActive } : item) }))}
          style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: inj.isActive ? colors.destructive : colors.border, backgroundColor: inj.isActive ? colors.destructive + '33' : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}
        >
          {inj.isActive && <Feather name="check" size={12} color={colors.destructive} />}
        </TouchableOpacity>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: inj.isActive ? colors.destructive : colors.mutedForeground }}>{info?.label ?? inj.location} — {inj.severity}</Text>
            <HealedInjuryMarker injury={inj} locale={locale} colors={colors} />
          </View>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{inj.description}</Text>
          {causeText && (
            <Text testID={`character-injury-cause-${inj.id}`} style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
              {causeText}
            </Text>
          )}
          {editingInjuryCauseId === inj.id ? (
            <View style={{ gap: 7, marginTop: 5 }}>
              <TextInput
                testID={`character-injury-cause-input-${inj.id}`}
                accessibilityLabel="Injury cause"
                style={{ backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 9, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}
                placeholder="Attacker or weapon"
                placeholderTextColor={colors.mutedForeground}
                value={injuryCauseDraft}
                onChangeText={setInjuryCauseDraft}
                returnKeyType="done"
                onSubmitEditing={() => saveInjuryCause(inj.id, injuryCauseDraft)}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                <TouchableOpacity
                  testID={`character-injury-cause-save-${inj.id}`}
                  accessibilityRole="button"
                  accessibilityLabel="Save injury cause"
                  onPress={() => saveInjuryCause(inj.id, injuryCauseDraft)}
                  style={{ paddingVertical: 5, paddingHorizontal: 2 }}
                >
                  <Feather name="check" size={17} color={colors.success} />
                </TouchableOpacity>
                {causeText && (
                  <TouchableOpacity
                    testID={`character-injury-cause-clear-${inj.id}`}
                    accessibilityRole="button"
                    accessibilityLabel="Clear injury cause"
                    onPress={() => saveInjuryCause(inj.id, '')}
                    style={{ paddingVertical: 5, paddingHorizontal: 2 }}
                  >
                    <Feather name="trash-2" size={15} color={colors.destructive} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  testID={`character-injury-cause-cancel-${inj.id}`}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel injury cause edit"
                  onPress={() => { setEditingInjuryCauseId(null); setInjuryCauseDraft(''); }}
                  style={{ paddingVertical: 5, paddingHorizontal: 2 }}
                >
                  <Feather name="x" size={17} color={colors.mutedForeground} />
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              testID={`character-injury-cause-edit-${inj.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${causeText ? 'Edit' : 'Add'} injury cause`}
              onPress={() => { setInjuryCauseDraft(inj.source && inj.source !== 'manual' ? inj.source : ''); setEditingInjuryCauseId(inj.id); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingVertical: 4, paddingRight: 6, marginTop: 2 }}
            >
              <Feather name={causeText ? 'edit-2' : 'plus'} size={11} color={colors.primary} />
              <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>{causeText ? 'Edit cause' : 'Add cause'}</Text>
            </TouchableOpacity>
          )}
          {info && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 15 }}>{info.effectText}</Text>}
          {inj.isActive && inj.recoveryRestMinutesRemaining !== undefined && (
            <Text testID={`character-injury-timer-${inj.id}`} style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
              48H REST RECOVERY · {formatCampaignDuration(inj.recoveryRestMinutesRemaining)} remaining
            </Text>
          )}
          {inj.isActive && inj.recoveryRestMinutesRemaining === undefined && !playerEditMode && multiplayer.role !== 'player' && (
            <TouchableOpacity
              testID={`character-injury-start-recovery-${inj.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Mark ${inj.description} treated and begin 48-hour rest recovery`}
              onPress={() => setChar(current => ({
                ...current,
                isResting: true,
                injuries: current.injuries.map(item => item.id === inj.id
                  ? startInjuryRestRecovery(item)
                  : item),
              }))}
              style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.background }}
            >
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>DOCTOR TREATED · START 48H REST</Text>
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity accessibilityLabel="Remove injury" onPress={() => setChar(current => ({ ...current, injuries: current.injuries.filter(item => item.id !== inj.id) }))} style={{ padding: 4 }}>
          <Feather name="x" size={16} color={colors.mutedForeground} />
        </TouchableOpacity>
      </View>
    );
  };

  const hasUnsavedChanges = hasUnsavedCharacterChanges(initialDraftRef.current, char);
  const canManageCampaignTime = !playerEditMode && multiplayer.role !== 'player';
  const activeCampaignTimers = getCharacterCampaignTimers(char, campaignElapsedMinutes);
  const requestClose = () => {
    Keyboard.dismiss();
    if (hasUnsavedChanges) setShowUnsavedChangesPrompt(true);
    else onClose();
  };
  const handleSystemBack = () => {
    if (showUnsavedChangesPrompt) {
      setShowUnsavedChangesPrompt(false);
      return;
    }
    requestClose();
  };
  const discardChangesAndLeave = () => {
    setShowUnsavedChangesPrompt(false);
    onClose();
  };

  const TABS = ['Basics', 'SPECIAL', 'Skills', 'Perks', 'Traits', 'Equipment', 'Inventory', 'Effects', 'Karma & Reputation'];
  const visibleTabs = TABS.map((title, index) => ({ title, index }));
  const INJURY_LOCATIONS: Injury['location'][] = INJURY_LOCATION_INFO.map(info => info.location);

  return (
    <>
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleSystemBack}>
        <View style={{ flex: 1, paddingTop: modalTopInset, backgroundColor: colors.background }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: mobileWebLandscape ? 8 : 16, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}>
          <TouchableOpacity testID="character-editor-close" accessibilityRole="button" accessibilityLabel="Close character editor" onPress={requestClose}><Feather name="x" size={24} color={colors.mutedForeground} /></TouchableOpacity>
          <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>
            {isPlayerCreate ? 'CREATE CHARACTER' : character ? 'EDIT CHARACTER' : 'NEW CHARACTER'}
          </Text>
          <AppTourTarget id="character-editor.save">
            <TouchableOpacity testID="character-save" onPress={handleSave} disabled={!isValid}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: isValid ? colors.primary : colors.mutedForeground }}>SAVE</Text>
            </TouchableOpacity>
          </AppTourTarget>
        </View>

        {/* Tab bar */}
        {/* flexGrow: 0 — a horizontal ScrollView otherwise stretches to fill the
            modal's vertical flex space, leaving a huge blank gap under the tabs. */}
        <ScrollableTabStrip
          accessibilityLabel="Character editor tabs"
          colors={colors}
          style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}
          contentContainerStyle={{ paddingHorizontal: 8 }}
        >
          {visibleTabs.map(tab => (
            <TouchableOpacity key={tab.index} testID={tab.title === 'Effects' ? 'character-editor-tab-effects' : tab.title === 'SPECIAL' ? 'character-editor-tab-special' : tab.title === 'Perks' ? 'character-editor-tab-perks' : undefined} style={{ paddingHorizontal: mobileWebLandscape ? 10 : 14, paddingVertical: mobileWebLandscape ? 8 : 12, borderBottomWidth: 2, borderBottomColor: activeTab === tab.index ? colors.primary : 'transparent' }} onPress={() => { setCropDragging(false); setActiveTab(tab.index); }}>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: activeTab === tab.index ? colors.primary : colors.mutedForeground }}>{tab.title.toUpperCase()}</Text>
            </TouchableOpacity>
          ))}
        </ScrollableTabStrip>

        <KeyboardAwareScrollViewCompat
          testID="character-editor-scroll"
          style={{ flex: 1, ...(mobileWebLandscape ? { minHeight: 0 } : {}) }}
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 100, width: '100%', maxWidth: Platform.OS === 'web' && windowWidth >= 900 ? 1240 : 820, alignSelf: 'center' }}
          keyboardShouldPersistTaps="handled"
          scrollEnabled={!cropDragging}
        >

          {/* ── BASICS ── */}
          {activeTab === 0 && (
            <>
              {/* Portrait banner — large preview using the full uploaded photo.
                  When cropping (cover), drag to reposition the crop focus; a tap
                  (without drag) opens the picker. */}
              <View style={{ gap: 8 }}>
                {char.portrait ? (
                  (char.portraitFit ?? 'cover') === 'cover' ? (
                    <View
                      {...panResponder.panHandlers}
                      onLayout={e => { bannerLayout.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height }; }}
                      style={{ width: '100%', height: 260, borderRadius: 14, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.secondary, overflow: 'hidden' }}
                    >
                      {typeof staticPortrait === 'string' && (Platform.OS === 'web' ? (
                        <img
                          src={staticPortrait}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${Math.round((char.portraitOffset?.x ?? 0.5) * 100)}% ${Math.round((char.portraitOffset?.y ?? 0.5) * 100)}%` } as any}
                          draggable={false}
                        />
                      ) : (
                        <Image
                          source={{ uri: staticPortrait }}
                          resizeMode="cover"
                          style={{
                            width: bannerLayout.current.width * 1.6,
                            height: 260 * 1.6,
                            marginLeft: -(char.portraitOffset?.x ?? 0.5) * (bannerLayout.current.width * 0.6),
                            marginTop: -(char.portraitOffset?.y ?? 0.5) * (260 * 0.6),
                          }}
                        />
                      ))}
                      <View style={{ position: 'absolute', bottom: 8, left: 8, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 6 }} pointerEvents="none">
                        <Feather name="move" size={11} color="#fff" />
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: '#fff' }}>Drag to reposition · tap to change</Text>
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity activeOpacity={0.85} onPress={pickPortrait}>
                      <Image
                        source={{ uri: typeof staticPortrait === 'string' ? staticPortrait : '' }}
                        resizeMode="contain"
                        style={{ width: '100%', height: 260, borderRadius: 14, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.secondary }}
                      />
                    </TouchableOpacity>
                  )
                ) : (
                  <TouchableOpacity activeOpacity={0.85} onPress={pickPortrait}>
                    <View style={{ width: '100%', height: 260, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.border, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                      <Feather name="image" size={40} color={colors.mutedForeground} />
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>TAP TO UPLOAD PHOTO</Text>
                    </View>
                  </TouchableOpacity>
                )}

                {/* Avatar preview + fit toggle */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <CharacterAvatar portrait={char.portrait} name={char.name} size={52} fit={char.portraitFit ?? 'cover'} offset={char.portraitOffset} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 4 }}>FIT</Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        testID="character-portrait-fit-toggle"
                        accessibilityRole="button"
                        accessibilityLabel={portraitFitMode === 'cover' ? 'Portrait fit: Crop. Switch to full.' : 'Portrait fit: Full. Switch to crop.'}
                        accessibilityState={{ selected: true }}
                        onPress={() => setChar(c => ({ ...c, portraitFit: nextPortraitFitMode }))}
                        style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8, backgroundColor: colors.primary, borderWidth: 1, borderColor: colors.primary }}
                      >
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primaryForeground }}>
                          {portraitFitMode === 'cover' ? 'CROP' : 'FULL'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID="character-board-appearance-advanced"
                        accessibilityRole="button"
                        accessibilityLabel="Advanced board artwork and model settings"
                        onPress={() => setAdvancedAppearanceOpen(true)}
                        style={{ flex: 1, flexDirection: 'row', gap: 6, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}
                      >
                        <Feather name="sliders" size={13} color={colors.mutedForeground} />
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.mutedForeground }}>ADVANCED</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>

              {playerEditMode && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity accessibilityRole="button" testID="player-character-edit-standee" onPress={() => setPlayerBoardArtworkOpen(true)}
                    style={{ flex: 1, paddingVertical: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
                    <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>EDIT STANDEE SPRITE</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" testID="player-character-edit-fo3" onPress={() => setAdvancedAppearanceOpen(true)}
                    style={{ flex: 1, paddingVertical: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
                    <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>EDIT FO3/FNV LOOK</Text>
                  </TouchableOpacity>
                </View>
              )}
              {playerEditMode && (char.portrait || multiplayer.assignedCharacter?.hasPortrait) && (
                <TouchableOpacity accessibilityRole="button" testID="player-character-clear-portrait" onPress={() => {
                  setChar(current => ({ ...current, portrait: undefined }));
                  onPlayerPortraitCleared?.();
                }}>
                  <Text style={{ color: colors.destructive, textAlign: 'center' }}>CLEAR PORTRAIT</Text>
                </TouchableOpacity>
              )}

              {/* Name */}
              <AppTourTarget id="character-editor.name" style={{ width: '100%' }}>
                <PlayerNameplate characterId={char.id} testID="character-sheet-player" />
                <TextInput
                  style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: char.name.trim() ? colors.border : colors.destructive + '88', borderRadius: colors.radius, padding: 14, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 16 }}
                  placeholder="Character name*" placeholderTextColor={colors.mutedForeground} testID="character-name-input"
                  value={char.name} onChangeText={name => setChar(c => ({ ...c, name }))}
                />
              </AppTourTarget>

              <View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 8 }}>GENDER</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['male', 'female', 'nonbinary'] as const).map(gender => {
                    const selected = (char.gender ?? 'male') === gender;
                    return (
                      <TouchableOpacity key={gender} testID={`character-gender-${gender}`} accessibilityRole="button" accessibilityState={{ selected }}
                        onPress={() => setChar(current => ({ ...current, gender }))}
                        style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected ? colors.primaryForeground : colors.foreground }}>{gender.toUpperCase()}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Type */}
              {!playerEditMode && <View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 8 }}>TYPE</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['pc', 'npc'] as CharacterType[]).map(t => (
                    <TouchableOpacity key={t} style={{ flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, backgroundColor: char.type === t ? colors.primary : colors.secondary, borderWidth: 1, borderColor: char.type === t ? colors.primary : colors.border }} onPress={() => setChar(c => ({ ...c, type: t }))}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: char.type === t ? colors.primaryForeground : colors.mutedForeground }}>{t === 'pc' ? 'PLAYER' : 'NPC'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>}

              {/* Race */}
              <View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 8 }}>RACE</Text>
                <ScrollableTabStrip
                  accessibilityLabel="Character race selection"
                  colors={colors}
                  contentContainerStyle={{ flexDirection: 'row', gap: 8 }}
                >
                  {PLAYABLE_RACES.map(r => (
                    <TouchableOpacity key={r.id} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: char.race === r.id ? colors.primary : colors.secondary, borderWidth: 1, borderColor: char.race === r.id ? colors.primary : colors.border }} onPress={() => setRace(r.id as RaceType)}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: char.race === r.id ? colors.primaryForeground : colors.foreground }}>{r.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollableTabStrip>
                {char.race === 'customRace' && (
                  <View style={{ marginTop: 10, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.card }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, marginBottom: 6 }}>CUSTOM RACE PROFILE</Text>
                    {char.customRaceProfile && !customRaces.some(profile => profile.id === char.customRaceProfile?.id) && (
                      <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 7 }}>
                        {char.customRaceProfile.name} is retired from saved profiles. This character keeps its saved profile snapshot.
                      </Text>
                    )}
                    {customRaces.length === 0 && !playerEditMode && (
                      <Text style={{ color: colors.mutedForeground, fontSize: 10, marginBottom: 7 }}>Create a profile to set this race’s SPECIAL limits, resistances, natural protection, and progression.</Text>
                    )}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 7 }}>
                      {[...customRaces, ...(char.customRaceProfile && !customRaces.some(profile => profile.id === char.customRaceProfile?.id) ? [char.customRaceProfile] : [])].map(profile => {
                        const selected = char.customRaceId === profile.id;
                        return (
                          <TouchableOpacity
                            key={profile.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            onPress={() => setRace('customRace', profile)}
                            style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                          >
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: selected ? colors.primaryForeground : colors.foreground }}>{profile.name}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {!playerEditMode && <View style={{ flexDirection: 'row', gap: 7 }}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        testID="character-create-custom-race"
                        onPress={() => { setCustomRaceEditorId(null); setCustomRaceEditorVisible(true); }}
                        style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderWidth: 1, borderColor: colors.primary, borderStyle: 'dashed', borderRadius: colors.radius }}
                      >
                        <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>+ CREATE RACE</Text>
                      </TouchableOpacity>
                      {!!char.customRaceId && (
                        <TouchableOpacity
                          accessibilityRole="button"
                          testID="character-edit-custom-race"
                          onPress={() => { setCustomRaceEditorId(char.customRaceId ?? null); setCustomRaceEditorVisible(true); }}
                          style={{ paddingHorizontal: 12, paddingVertical: 9, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}
                        >
                          <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>EDIT</Text>
                        </TouchableOpacity>
                      )}
                    </View>}
                    {!playerEditMode && <View style={{ marginTop: 10 }}>
                      <SelectableTagMenu
                        title="ADDITIONAL RACE TAGS"
                        buttonLabel="SELECT RACE TAGS"
                        customTagButtonLabel="+ CUSTOM RACE TAG"
                        testID="character-race-tag-menu"
                        options={raceTagOptions}
                        selectedTagIds={char.raceTags ?? []}
                        onToggle={tagId => setChar(current => ({
                          ...current,
                          raceTags: (current.raceTags ?? []).includes(tagId)
                            ? (current.raceTags ?? []).filter(id => id !== tagId)
                            : [...(current.raceTags ?? []), tagId],
                        }))}
                        onAddCustomTag={addCustomRaceTag}
                      />
                    </View>}
                  </View>
                )}
                <View style={{ marginTop: 10, padding: 10, gap: 8, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>
                    COMBAT VOICE · {combatVoiceProfile.label.toUpperCase()}
                  </Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    Plays a hit sound when this character takes damage and a down sound when HP reaches zero.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 7 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      testID="character-choose-sound-profile"
                      onPress={() => setShowVoiceProfileModal(true)}
                      style={{ flex: 1.3, flexDirection: 'row', gap: 7, justifyContent: 'center', alignItems: 'center', paddingVertical: 9, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius, backgroundColor: colors.card }}
                    >
                      <Feather name="volume-2" size={13} color={colors.primary} />
                      <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold' }}>CHOOSE SOUND PROFILE</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      testID="character-preview-hit-sound"
                      onPress={() => { if (combatVoiceAssets) { combatVoicePreviewPlayer.replace(combatVoiceAssets.hit); combatVoicePreviewPlayer.play(); } }}
                      style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}
                    >
                      <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>HIT</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      testID="character-preview-down-sound"
                      onPress={() => { if (combatVoiceAssets) { combatVoicePreviewPlayer.replace(combatVoiceAssets.down); combatVoicePreviewPlayer.play(); } }}
                      style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}
                    >
                      <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>DOWN</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {/* Race traits */}
                <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 10, gap: 4, marginTop: 8 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>SPECIAL range: {SPECIAL_KEYS.map(k => `${SPECIAL_SHORT[k]} ${race.specialMin[k]}–${race.specialMax[k]}`).join(' · ')}</Text>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.success }}>✓ {race.benefits.join(' · ')}</Text>
                  {race.penalties.length > 0 && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.destructive }}>✗ {race.penalties.join(' · ')}</Text>}
                  {(race.naturalDR !== 0 || race.naturalGasDR !== 0 || race.naturalElecDR !== 0) && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.success }}>🛡 Natural: {race.naturalDR}% Rad · {race.naturalGasDR}% Gas · {race.naturalElecDR > 0 ? `+${race.naturalElecDR}%` : `${race.naturalElecDR}%`} Elec</Text>}
                </View>
              </View>

              {/* Level/XP — kept in sync both ways */}
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {/* Level stepper */}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 6 }}>LEVEL</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity testID="character-level-decrease" style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => applyLevel(char.level - 1)}><Feather name="minus" size={14} color={colors.foreground} /></TouchableOpacity>
                    <Text style={{ fontSize: 20, fontFamily: 'Inter_700Bold', color: colors.primary, flex: 1, textAlign: 'center' }}>{char.level}</Text>
                    <TouchableOpacity testID="character-level-increase" style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => applyLevel(char.level + 1)}><Feather name="plus" size={14} color={colors.foreground} /></TouchableOpacity>
                  </View>
                </View>
                {/* XP typeable field */}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 6 }}>XP</Text>
                  <TextInput
                    style={{ backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 12, paddingVertical: 8, color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 18, textAlign: 'center' }}
                    keyboardType="number-pad"
                    value={String(char.xp)}
                    onChangeText={t => applyXP(parseInt(t.replace(/[^0-9]/g, ''), 10) || 0)}
                    placeholder="0" placeholderTextColor={colors.mutedForeground}
                  />
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2, textAlign: 'center' }}>Next Lv {char.level + 1}: {xpForLevel(char.level + 1)}</Text>
                  {!playerEditMode && multiplayer.role !== 'player' && (
                    <View style={{ flexDirection: 'row', gap: 5, marginTop: 6 }}>
                      <TextInput
                        testID="character-xp-award-input"
                        accessibilityLabel="Base XP award"
                        style={{ flex: 1, minWidth: 0, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}
                        keyboardType="number-pad"
                        value={xpAwardInput}
                        onChangeText={value => setXpAwardInput(value.replace(/[^0-9]/g, ''))}
                        placeholder="Award XP"
                        placeholderTextColor={colors.mutedForeground}
                      />
                      <TouchableOpacity
                        testID="character-xp-award-button"
                        accessibilityRole="button"
                        accessibilityLabel="Award XP with Swift Learner"
                        disabled={!Number.parseInt(xpAwardInput, 10)}
                        onPress={awardXP}
                        style={{ justifyContent: 'center', paddingHorizontal: 9, borderRadius: colors.radius, backgroundColor: colors.primary, opacity: Number.parseInt(xpAwardInput, 10) ? 1 : 0.5 }}
                      >
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>AWARD</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>

              {/* HP override */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>HIT POINTS</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity testID="character-hp-decrease" style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setChar(c => ({ ...c, currentHp: Math.max(0, c.currentHp - 1) }))}><Feather name="minus" size={14} color={colors.foreground} /></TouchableOpacity>
                  <Text style={{ fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.foreground, flex: 1, textAlign: 'center' }}>{char.currentHp} / {char.maxHp}</Text>
                  <TouchableOpacity
                    disabled={isHealingBlocked(char, campaignStatuses)}
                    style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: isHealingBlocked(char, campaignStatuses) ? 0.35 : 1 }}
                    onPress={() => setChar(c => ({ ...c, currentHp: resolveHpChange(c, 1, campaignStatuses) }))}
                  >
                    <Feather name="plus" size={14} color={colors.foreground} />
                  </TouchableOpacity>
                </View>
                <HPBar current={char.currentHp} max={char.maxHp} height={6} showText={false} />
                {isHealingBlocked(char, campaignStatuses) && (
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive, textAlign: 'center' }}>HEALING BLOCKED BY WITHDRAWAL</Text>
                )}
              </View>

              {/* Accumulated radiation — intentionally separate from HP. */}
              <View style={{ gap: 7 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>RADIATION</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text testID="character-radiation-meter" style={{ fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.primary }}>{char.accumulatedRadiation ?? 0} / {MAX_RADIATION}</Text>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: !armorSheet.radiationSicknessImmune && (char.accumulatedRadiation ?? 0) >= 50 ? colors.destructive : colors.mutedForeground }}>{radiationSicknessLabel(char.accumulatedRadiation ?? 0, armorSheet.radiationSicknessImmune)}</Text>
                </View>
                <View style={{ height: 7, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                  <View style={{ height: '100%', width: `${Math.min(100, (char.accumulatedRadiation ?? 0) / 10)}%`, backgroundColor: (char.accumulatedRadiation ?? 0) >= 400 ? colors.destructive : colors.primary }} />
                </View>
                <GhoulRadiationHealingProgress
                  character={char}
                  mutantGhoulRadiationRules={mutantGhoulRadiationRules}
                  ghoulRadiationHealingOption={ghoulRadiationHealingOption}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput testID="character-radiation-amount" style={{ flex: 1, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 12, color: colors.foreground, fontFamily: 'Inter_600SemiBold' }} keyboardType="number-pad" placeholder="Amount" placeholderTextColor={colors.mutedForeground} value={radiationInput} onChangeText={text => setRadiationInput(text.replace(/[^0-9]/g, ''))} />
                  <TouchableOpacity testID="character-radiation-subtract" accessibilityRole="button" accessibilityLabel="Subtract radiation" accessibilityHint="Subtracts the entered amount without applying radiation resistance." style={{ paddingHorizontal: 14, justifyContent: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }} onPress={() => { const amount = parseInt(radiationInput, 10) || 0; setChar(c => ({ ...c, accumulatedRadiation: adjustRadiation(c.accumulatedRadiation ?? 0, -amount) })); setRadiationInput(''); }}><Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold' }}>SUBTRACT</Text></TouchableOpacity>
                  <TouchableOpacity testID="character-radiation-add" accessibilityRole="button" accessibilityLabel="Add radiation" accessibilityHint="Choose whether to apply the character's cumulative resistance before adding radiation." style={{ paddingHorizontal: 14, justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }} onPress={() => { const amount = parseInt(radiationInput, 10) || 0; if (amount > 0) setPendingRadiation(amount); }}><Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold' }}>ADD</Text></TouchableOpacity>
                </View>
              </View>

              {/* Resistances */}
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>ELEMENTAL RESISTANCES</Text>
                {[
                  {
                    label: 'Radiation',
                    val: ghoulNaturalRadiationZero ? 0 : char.radiationResistance,
                    resolved: armorSheet.radiationResistance,
                    key: 'radiationResistance' as const,
                    natural: ghoulNaturalRadiationZero ? 0 : race.naturalDR,
                    displayValue: undefined,
                    locked: radiationResistanceLocked,
                    ruleLabel: isRadiationResistanceLocked(char.race, { mutantGhoulRadiationRules, ghoulRadiationHealingOption })
                      ? ' (locked at 100% by optional rule)'
                      : ghoulNaturalRadiationZero ? ' (natural 0% by optional rule)' : '',
                  },
                  { label: 'Gas', val: char.gasResistance, resolved: armorSheet.gasResistance, key: 'gasResistance' as const, natural: race.naturalGasDR, displayValue: gasMaskProtectionActive ? `${gasExposureResistances.inhaled}/${gasExposureResistances.contact}%` : undefined },
                  { label: 'Poison', val: char.poisonResistance ?? 0, resolved: armorSheet.poisonResistance, key: 'poisonResistance' as const, natural: 0, displayValue: undefined },
                  { label: 'Electricity', val: char.electricityResistance, resolved: armorSheet.electricityResistance, key: 'electricityResistance' as const, natural: race.naturalElecDR, displayValue: undefined },
                ].map(({ label, val, resolved, key, natural, locked, ruleLabel, displayValue }) => (
                  <View key={key} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.foreground }}>{label}{ruleLabel ?? (natural !== 0 ? ` (base ${natural}% from race)` : '')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity disabled={locked} style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0.35 : 1 }} onPress={() => setChar(c => ({ ...c, [key]: Math.max(natural, val - 5) }))}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>
                        <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: resolved >= 50 ? colors.success : colors.foreground, minWidth: 45, textAlign: 'center' }}>{displayValue ?? `${resolved}%`}</Text>
                       <TouchableOpacity disabled={locked} testID={`${key}-increase`} accessibilityLabel={`Increase ${label} resistance`} accessibilityState={{ disabled: !!locked }} style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0.35 : 1 }} onPress={() => setChar(c => ({ ...c, [key]: Math.min(100, val + 5) }))}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>

              {/* Natural Protection (AC/DT/DR) — collapsible */}
              <View style={{ gap: 8 }}>
                <TouchableOpacity onPress={() => setShowNaturalProt(v => !v)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>NATURAL PROTECTION (AC/DT/DR)</Text>
                  <Feather name={showNaturalProt ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
                {showNaturalProt && (
                  <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 }}>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Built-in defense from training, hide, or plating. Natural AC stacks with Agility, race, perks, and worn armor. DT/DR applies in addition to worn armor.</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground, flex: 1 }}>Natural AC bonus</Text>
                      <TextInput
                        style={{ width: 72, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' }}
                        keyboardType="number-pad"
                        value={String(char.naturalProtection?.armorClass ?? 0)}
                        onChangeText={t => setNaturalProtectionField('armorClass', parseInt(t.replace(/[^0-9]/g, ''), 10) || 0)}
                      />
                    </View>
                    {DAMAGE_TYPES.map(dt => {
                      const dtKey = ('dt' + dt.charAt(0).toUpperCase() + dt.slice(1)) as keyof NaturalProtection;
                      const drKey = ('dr' + dt.charAt(0).toUpperCase() + dt.slice(1)) as keyof NaturalProtection;
                      const np = char.naturalProtection ?? EMPTY_NATURAL_PROTECTION;
                      return (
                        <View key={dt} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground, width: 78 }}>{DAMAGE_TYPE_NAMES[dt]}</Text>
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>DT</Text>
                            <TextInput
                              style={{ flex: 1, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' }}
                              keyboardType="number-pad"
                              value={String(np[dtKey] ?? 0)}
                              onChangeText={t => setNaturalProtectionField(dtKey, parseInt(t.replace(/[^0-9]/g, ''), 10) || 0)}
                            />
                          </View>
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>DR%</Text>
                            <TextInput
                              style={{ flex: 1, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' }}
                              keyboardType="number-pad"
                              value={String(np[drKey] ?? 0)}
                              onChangeText={t => setNaturalProtectionField(drKey, parseInt(t.replace(/[^0-9]/g, ''), 10) || 0)}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Biography remains host-private in online sessions. */}
              {!playerEditMode && <TouchableOpacity testID="character-biography-editor-open" onPress={() => setShowBioEditor(true)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>BIOGRAPHY</Text>
                  <Text testID="character-biography-preview" style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: char.biography ? colors.foreground : colors.mutedForeground, marginTop: 2 }} numberOfLines={2}>
                    {char.biography ? char.biography.replace(/\n+/g, ' ') : 'Tap to write a backstory…'}
                  </Text>
                </View>
                <Feather name="book-open" size={18} color={colors.primary} />
              </TouchableOpacity>}
            </>
          )}

          {/* ── SPECIAL ── */}
          {activeTab === 1 && (
            <>
              {/* Pool config */}
              <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 12, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>TOTAL POINT POOL</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {!playerEditMode && <TouchableOpacity testID="character-special-pool-decrease" accessibilityState={{ disabled: restrictedPlayer }} disabled={restrictedPlayer} style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: restrictedPlayer ? 0.4 : 1 }} onPress={() => { if (!restrictedPlayer) setSpecialPoolTotal(v => Math.max(7, v - 1)); }}><Feather name="minus" size={12} color={colors.foreground} /></TouchableOpacity>}
                    <Text style={{ fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 36, textAlign: 'center' }}>{specialPoolTotal}</Text>
                    {!playerEditMode && <TouchableOpacity testID="character-special-pool-increase" accessibilityState={{ disabled: restrictedPlayer }} disabled={restrictedPlayer} style={{ width: 28, height: 28, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: restrictedPlayer ? 0.4 : 1 }} onPress={() => { if (!restrictedPlayer) setSpecialPoolTotal(v => Math.min(98, v + 1)); }}><Feather name="plus" size={12} color={colors.foreground} /></TouchableOpacity>}
                  </View>
                </View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  {playerEditMode ? 'Your pool is fixed; you can redistribute these points but cannot add a GM bonus.' : 'Standard: 40 points (Human). Raise for powerful NPCs.'}
                </Text>
              </View>

              <PointCounter label="SPECIAL POINTS REMAINING" remaining={specialRemaining} total={specialPoolTotal} warn />

              {/* Derived stats preview (includes Gain-X + numeric perk bonuses) */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(() => {
                  const sFx = armorSheet.effectiveSpecial;
                  const pdb = computePerkDerivedBonuses(char.perks, char.level);
                  return [
                    ['Max HP', char.maxHp], ['Max AP', armorSheet.maxAP], ['AC', armorSheet.armorClass],
                    ['Sequence', armorSheet.sequence], ['Base Crit%', armorSheet.criticalChance],
                    ['Heal/day', calculateHealingRate(sFx.endurance, char.traits, 0, pdb.healingRate)], ['Carry', `${armorSheet.carryWeight + pdb.carryWeight}lb`],
                    ['Melee dmg', armorSheet.meleeDamage
                      + 2 * (char.perks.find(p => p.perkId === 'bonus_hth_damage')?.rank ?? 0)
                      + (computeTraitEffects(char).meleeDamageBonus ?? 0)],
                    ['Gas resist', `${armorSheet.gasResistance}%`],
                    ['Poison resist', `${armorSheet.poisonResistance}%`],
                    ['Rad resist', `${armorSheet.radiationResistance}%`],
                    ['Elec resist', `${armorSheet.electricityResistance}%`],
                    ['SP/lvl', calculateRuleSkillPointsPerLevel(permanentSpecial.intelligence, char.traits, char.perks)],
                  ] as [string, string | number][];
                })().map(([l, v]) => (
                  <View key={l} style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{l}</Text>
                    <Text testID={
                      l === 'Max HP' ? 'character-special-max-hp'
                        : l === 'Max AP' ? 'character-special-max-ap'
                          : l === 'AC' ? 'character-special-armor-class'
                            : l === 'Sequence' ? 'character-special-sequence'
                              : undefined
                    } style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary }}>{v}</Text>
                  </View>
                ))}
              </View>
              {customCriticalSummary.effects.length > 0 && (
                <View testID="character-custom-critical-summary" style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 7 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CUSTOM CRITICAL EFFECTS</Text>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                    Always-active custom chance: {customCriticalSummary.alwaysActiveChanceBonus > 0 ? '+' : ''}{customCriticalSummary.alwaysActiveChanceBonus}%
                  </Text>
                  {customCriticalSummary.effects.map(effect => {
                    const value = Number(effect.value.toFixed(2));
                    const effectText = effect.kind === 'criticalChance'
                      ? `${value > 0 ? '+' : ''}${value}% critical chance`
                      : effect.kind === 'criticalDamageMultiplier'
                        ? `×${value} critical damage`
                        : effect.kind === 'criticalOnLuckRoll'
                          ? 'Luck rolls can trigger criticals'
                          : 'Automatic criticals';
                    const conditionText = effect.conditional
                      ? `${effect.activeForCharacter ? 'Only ' : 'Inactive now; only '}${effect.conditions.join('; ')}`
                      : 'Applies to all attacks';
                    return (
                      <View key={effect.id} testID={`character-custom-critical-effect-${effect.id}`} style={{ gap: 2 }}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{effect.perkName}: {effectText}</Text>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{conditionText}</Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* SPECIAL sliders */}
              {SPECIAL_KEYS.map(k => {
                const min = race.specialMin[k];
                const max = race.specialMax[k];
                const val = char.special[k];
                return (
                  <View key={k} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View>
                        <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{SPECIAL_SHORT[k]} — {k.charAt(0).toUpperCase() + k.slice(1)}</Text>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Range: {min}–{max}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <TouchableOpacity style={{ width: 34, height: 34, borderRadius: 6, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setSPECIAL(k, val - 1)}><Feather name="minus" size={16} color={colors.foreground} /></TouchableOpacity>
                        <Text testID={`character-special-${k}-effective`} style={{ fontSize: 26, fontFamily: 'Inter_700Bold', color: armorSheet.effectiveSpecial[k] >= 8 ? colors.primary : colors.foreground, width: 40, textAlign: 'center' }}>{armorSheet.effectiveSpecial[k]}</Text>
                        <TouchableOpacity testID={`character-special-${k}-increase`} style={{ width: 34, height: 34, borderRadius: 6, borderWidth: 1, borderColor: specialRemaining <= 0 ? colors.mutedForeground : colors.border, alignItems: 'center', justifyContent: 'center', opacity: specialRemaining <= 0 ? 0.4 : 1 }} onPress={() => setSPECIAL(k, val + 1)} disabled={specialRemaining <= 0}><Feather name="plus" size={16} color={colors.foreground} /></TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </>
          )}

          {/* ── SKILLS ── */}
          {activeTab === 2 && (
            <>
              <View style={{ gap: 6 }}>
                <PointCounter label="SKILL POINTS REMAINING" remaining={char.unspentSkillPoints} total={skillPointsTotal} warn />
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'stretch' }}>
                  <View style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>SP/LVL</Text>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>{calculateRuleSkillPointsPerLevel(permanentSpecial.intelligence, char.traits, char.perks)}</Text>
                  </View>
                  {/* GM: add/remove skill points manually */}
                  {!playerEditMode && <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: colors.border, opacity: restrictedPlayer ? 0.5 : 1 }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.5 }}>ADD SKILL{'\n'}POINTS</Text>
                    <TextInput
                      testID="character-add-skill-points-input"
                      style={{ flex: 1, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 14, textAlign: 'center' }}
                      keyboardType={Platform.OS === 'web' ? 'default' : 'numbers-and-punctuation'}
                      placeholder="±0" placeholderTextColor={colors.mutedForeground}
                      value={skillPointsInput}
                      onChangeText={t => setSkillPointsInput(t.replace(/[^0-9-]/g, ''))}
                      editable={!restrictedPlayer}
                    />
                    <TouchableOpacity
                      testID="character-add-skill-points-apply"
                      accessibilityState={{ disabled: restrictedPlayer }}
                      disabled={restrictedPlayer}
                      style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.primary, borderRadius: 6, opacity: restrictedPlayer ? 0.45 : 1 }}
                      onPress={() => {
                        if (restrictedPlayer) return;
                        const delta = parseInt(skillPointsInput, 10);
                        if (!Number.isFinite(delta) || delta === 0) return;
                        setChar(c => ({ ...c, unspentSkillPoints: Math.max(-9999, Math.min(9999, c.unspentSkillPoints + delta)) }));
                        setSkillPointsInput('');
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>APPLY</Text>
                    </TouchableOpacity>
                  </View>}
                </View>
                {!playerEditMode && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>GM customization only — manually grant or remove skill points. Accepts negatives.</Text>}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Choose up to {tagRules.selectableCapacity} tags before spending skill points. Tagged skills get a free +20% bonus shown in orange. Each press costs 1 skill point: +2% for tagged skills, +1% for untagged. Hold for 2s to auto-repeat.</Text>
                {lockedTagCount > 0 && <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{lockedTagCount} skill tag{lockedTagCount === 1 ? ' is' : 's are'} locked until that skill’s purchased points are refunded.</Text>}
              </View>

              {(['combat', 'support'] as const).map(group => (
                <View key={group} style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2, marginTop: 6 }}>{group === 'combat' ? 'COMBAT SKILLS' : 'SUPPORT SKILLS'}</Text>
                  {(group === 'combat' ? COMBAT_SKILLS : SUPPORT_SKILLS).map(sk => {
                    const base = baseSkills[sk];
                    const total = char.skills[sk];
                    const offset = total - base;
                    const freeTag = tagRules.freeTagSkills.includes(sk);
                    const isTagged = char.taggedSkills.includes(sk) || freeTag;
                    const tagLocked = !canChangeSkillTag(total, base);
                    const displayTotal = effectiveSkills[sk];
                    return (
                      <View key={sk} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
                        <TouchableOpacity
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isTagged, disabled: tagLocked || freeTag }}
                          disabled={tagLocked || freeTag}
                          onPress={() => toggleTag(sk)}
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 4,
                            borderWidth: 2,
                            borderColor: tagLocked || freeTag ? colors.mutedForeground + '55' : isTagged ? colors.primary : colors.border,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: tagLocked || freeTag ? colors.secondary : isTagged ? colors.primary + '33' : 'transparent',
                            opacity: tagLocked || freeTag ? 0.6 : 1,
                            pointerEvents: tagLocked || freeTag ? 'none' : 'auto',
                          }}
                        >
                          {isTagged && <Feather name="tag" size={12} color={colors.primary} />}
                        </TouchableOpacity>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontFamily: 'Inter_500Medium', color: isTagged ? colors.primary : colors.foreground }} numberOfLines={1}>{SKILL_LABELS[sk]}</Text>
                          <Text testID={`character-skill-${sk}-details`} style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                            Base {base}{offset > 0 ? ` +${offset} pts` : ''}{freeTag ? ' +20 Ham Fisted (locked)' : isTagged ? ' +20 tagged' : ''}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <HoldButton
                            active={visible}
                            disabled={offset <= 0}
                            onAction={() => adjustSkill(sk, -1)}
                            testID={`character-skill-${sk}-decrease`}
                            style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
                          >
                            <Feather name="minus" size={12} color={colors.foreground} />
                          </HoldButton>
                          <Text testID={`character-skill-${sk}-effective`} style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: isTagged ? colors.primary : displayTotal >= 75 ? colors.success : colors.foreground, minWidth: 48, textAlign: 'center' }}>{displayTotal}%</Text>
                          <HoldButton
                            active={visible}
                            disabled={char.unspentSkillPoints <= 0}
                            onAction={() => adjustSkill(sk, 1)}
                            testID={`character-skill-${sk}-increase`}
                            style={{ width: 26, height: 26, borderRadius: 4, borderWidth: 1, borderColor: char.unspentSkillPoints <= 0 ? colors.mutedForeground : colors.border, alignItems: 'center', justifyContent: 'center' }}
                          >
                            <Feather name="plus" size={12} color={colors.foreground} />
                          </HoldButton>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ))}
            </>
          )}

          {/* ── PERKS ── */}
          {activeTab === 3 && (
            <>
              <PointCounter label="PERK POINTS REMAINING" remaining={perkPointsRemaining} total={perkPointsAvailable} warn valueTestID="character-perk-points-remaining" />
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Each rank costs 1 perk point. Use the minus button to refund one rank, or the refund button to remove every rank.</Text>
              {!playerEditMode && <TouchableOpacity
                testID="character-open-custom-perk-manager"
                accessibilityRole="button"
                accessibilityLabel="Open custom perk manager"
                accessibilityState={{ disabled: restrictedPlayer }}
                disabled={restrictedPlayer}
                onPress={() => { if (!restrictedPlayer) setShowCustomPerkManager(true); }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '16', opacity: restrictedPlayer ? 0.45 : 1 }}
              >
                <Feather name="plus-circle" size={15} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.6 }}>
                  + CUSTOM PERK
                </Text>
              </TouchableOpacity>}
              {char.breakTheRulesPending && (
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                  BREAK THE RULES READY — your next perk point may select any perk, regardless of requirements or race.
                </Text>
              )}

              {/* Only-show-available toggle */}
              <TouchableOpacity
                onPress={() => setOnlyAvailablePerks(v => !v)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: onlyAvailablePerks ? colors.primary : colors.border }}>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: onlyAvailablePerks ? colors.primary : colors.foreground, letterSpacing: 0.5 }}>ONLY SHOW AVAILABLE</Text>
                <View style={{ width: 44, height: 24, borderRadius: 12, backgroundColor: onlyAvailablePerks ? colors.primary : colors.border, padding: 2, justifyContent: 'center' }}>
                  <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', alignSelf: onlyAvailablePerks ? 'flex-end' : 'flex-start' }} />
                </View>
              </TouchableOpacity>

              {/* Active perks */}
              {char.perks.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>ACTIVE PERKS</Text>
                  {char.perks.map(cp => {
                    const perk = resolvePerkById(cp.perkId);
                    const isDeletedCustomPerk = !perk && !!cp.customPerkNameSnapshot;
                    if (!perk && !isDeletedCustomPerk) return null;
                    const perkName = perk?.name ?? cp.customPerkNameSnapshot ?? 'Deleted custom perk';
                    return (
                      <View key={cp.perkId} testID={`character-active-perk-${cp.perkId}`} style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.primary + '44', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 4 }}>
                            <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>{perkName}</Text>
                            <Text testID={`character-active-perk-rank-${cp.perkId}`} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                              {isDeletedCustomPerk ? `Rank ${cp.rank} · definition deleted` : `Rank ${cp.rank}/${perk!.maxRanks}`}
                            </Text>
                          </View>
                          {perk?.combatEffect?.combatNote && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.success }}>⚔ {perk.combatEffect.combatNote}</Text>}
                        </View>
                        {!isDeletedCustomPerk && cp.perkId === 'tag' && (
                          <TouchableOpacity onPress={() => setTagPerkPickerId(cp.perkId)} style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 5, borderWidth: 1, borderColor: colors.primary + '66' }}>
                            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                              {cp.bonusTaggedSkill ? `TAG: ${SKILL_LABELS[cp.bonusTaggedSkill]}` : 'CHOOSE BONUS TAG'}
                            </Text>
                          </TouchableOpacity>
                        )}
                        {!isDeletedCustomPerk && cp.perkId === 'mutate' && (
                          <TouchableOpacity onPress={() => beginMutateTraitSelection(cp.perkId)} style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 5, borderWidth: 1, borderColor: colors.primary + '66' }}>
                            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                              {cp.replacedTrait
                                ? `${getTraitById(cp.replacedTrait.removedTraitId)?.name ?? 'TRAIT'} → ${getTraitById(cp.replacedTrait.addedTraitId)?.name ?? 'TRAIT'}`
                                : 'CHOOSE MUTATE! TRAITS'}
                            </Text>
                          </TouchableOpacity>
                        )}
                         {!isDeletedCustomPerk && cp.rank < perk!.maxRanks && (
                            <TouchableOpacity testID={`character-increase-perk-rank-${cp.perkId}`} onPress={() => togglePerk(cp.perkId)} style={{ padding: 4 }}>
                             <Feather name="plus-circle" size={18} color={perkPointsRemaining > 0 ? colors.primary : colors.mutedForeground} />
                           </TouchableOpacity>
                         )}
                         {cp.rank > 1 && (
                           <TouchableOpacity
                             testID={`character-refund-perk-rank-${cp.perkId}`}
                             accessibilityRole="button"
                              accessibilityLabel={`Refund one rank of ${perkName}`}
                             onPress={() => {
                               setPerkRefundMode('one');
                               setPerkRefundId(cp.perkId);
                             }}
                             style={{ padding: 4 }}
                           >
                             <Feather name="minus-circle" size={18} color={colors.destructive} />
                           </TouchableOpacity>
                         )}
                         <TouchableOpacity
                           testID={`character-refund-all-perk-ranks-${cp.perkId}`}
                           accessibilityRole="button"
                            accessibilityLabel={`Refund all ranks of ${perkName}`}
                           onPress={() => {
                             setPerkRefundMode('all');
                             setPerkRefundId(cp.perkId);
                           }}
                           style={{ padding: 4 }}
                         >
                           <Feather name="rotate-ccw" size={18} color={colors.destructive} />
                         </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Perk browser */}
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, gap: 8 }}>
                  <Feather name="search" size={16} color={colors.mutedForeground} />
                  <TextInput style={{ flex: 1, paddingVertical: 8, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }} placeholder="Search perks…" placeholderTextColor={colors.mutedForeground} value={perkSearch} onChangeText={setPerkSearch} />
                  {perkSearch ? <TouchableOpacity onPress={() => setPerkSearch('')}><Feather name="x" size={16} color={colors.mutedForeground} /></TouchableOpacity> : null}
                </View>
                {(() => {
                  const visiblePerks = perkList.filter(perk => {
                    if (!onlyAvailablePerks) return true;
                    const existing = char.perks.find(p => p.perkId === perk.id);
                    if (existing) return true; // always show owned perks
                    const { allowed } = canTakePerk(char, perk, 0, armorSheet.armorEffects);
                    return allowed && perkPointsRemaining > 0;
                  });
                  return (
                    <>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{onlyAvailablePerks ? `Showing ${visiblePerks.length} available perks.` : `Showing all ${visiblePerks.length} perks. Unavailable perks are greyed with the reasons they can't be taken.`}</Text>
                {visiblePerks.map(perk => {
                  const existing = char.perks.find(p => p.perkId === perk.id);
                  const currentRanks = existing?.rank ?? 0;
                  const { allowed, reasons } = canTakePerk(char, perk, currentRanks, armorSheet.armorEffects);
                  const atMax = existing && currentRanks >= perk.maxRanks;
                  const noPoints = !existing && perkPointsRemaining <= 0;
                  // A perk is interactive if you can add/upgrade it (allowed + points)
                  // or if it's owned at max rank (tap to remove).
                  const canAddOrUpgrade = allowed && !noPoints;
                   const disabled = !canAddOrUpgrade && !atMax;
                  const reasonText = reasons.filter(r => !r.startsWith('Already at max')).join(' · ');
                  return (
                    <TouchableOpacity
                      key={perk.id}
                      testID={`character-perk-option-${perk.id}`}
                      disabled={disabled}
                      style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: existing ? colors.primary + '88' : colors.border, backgroundColor: existing ? colors.primary + '11' : colors.secondary, opacity: disabled ? 0.45 : 1, gap: 4 }}
                       onPress={() => atMax ? setPerkRefundId(perk.id) : togglePerk(perk.id)}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: existing ? colors.primary : colors.foreground, flex: 1 }}>{perk.name}</Text>
                        <View style={{ gap: 2, alignItems: 'flex-end' }}>
                          {existing && <View style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.primary, borderRadius: 4 }}><Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>R{existing.rank}/{perk.maxRanks}</Text></View>}
                          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Lv {perk.requirements?.level ?? perk.minLevel}{perk.maxRanks > 1 ? ` · ${perk.maxRanks} ranks` : ''}</Text>
                          {perk.requiresRace && <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>{perk.requiresRace.join(' / ')} only</Text>}
                        </View>
                      </View>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{perk.description}</Text>
                      {perk.combatEffect?.combatNote && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.success }}>⚔ {perk.combatEffect.combatNote}</Text>}
                      {!allowed && reasonText.length > 0 && (
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_500Medium', color: colors.destructive }}>🔒 {reasonText}</Text>
                      )}
                      {allowed && noPoints && !existing && (
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_500Medium', color: colors.warning }}>No perk points remaining</Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
                    </>
                  );
                })()}
              </View>
            </>
          )}

          {/* ── TRAITS ── */}
          {activeTab === 4 && (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>TRAITS</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: (char.traits?.length ?? 0) >= MAX_TRAITS ? colors.warning : colors.mutedForeground }}>{char.traits?.length ?? 0}/{MAX_TRAITS} chosen</Text>
              </View>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Optional. Choose up to {MAX_TRAITS} traits — each has a benefit and a penalty. Normally picked at creation, but editable here with host validation.</Text>
              {TRAITS.map(trait => {
                const selected = (char.traits ?? []).includes(trait.id);
                const { allowed, reasons } = canTakeTrait(char, trait);
                // Selected traits are always tappable (to deselect). Others need to pass.
                const disabled = !selected && !allowed;
                const reasonText = reasons.filter(r => r !== 'Already selected').join(' · ');
                return (
                  <TouchableOpacity
                    key={trait.id}
                    disabled={disabled}
                    style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: selected ? colors.primary + '88' : colors.border, backgroundColor: selected ? colors.primary + '11' : colors.secondary, opacity: disabled ? 0.45 : 1, gap: 4 }}
                    onPress={() => toggleTrait(trait.id)}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: selected ? colors.primary : colors.foreground, flex: 1 }}>{trait.name}</Text>
                      {selected
                        ? <Feather name="check-circle" size={18} color={colors.primary} />
                        : <Feather name={disabled ? 'lock' : 'circle'} size={18} color={colors.mutedForeground} />}
                    </View>
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{trait.description}</Text>
                    {(trait.allowedRaces || trait.excludedRaces) && (
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                        {trait.allowedRaces ? `${trait.allowedRaces.join(' / ')} only` : `Not for: ${trait.excludedRaces!.join(' / ')}`}
                      </Text>
                    )}
                    {disabled && reasonText.length > 0 && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_500Medium', color: colors.destructive }}>🔒 {reasonText}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          {/* ── EQUIPMENT ── */}
          {activeTab === 5 && (
            <>
              {/* Hand slots (dual wield) */}
              {(() => {
                const bothCrippled = armStatus.left && armStatus.right;
                const leftW = allWeapons.find(w => w.id === char.leftHandWeaponId);
                const rightW = allWeapons.find(w => w.id === char.rightHandWeaponId);
                return (
                  <>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>WEAPONS — HAND SLOTS</Text>
                    {(bothCrippled || armStatus.left || armStatus.right) && (
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.destructive }}>
                        {bothCrippled ? 'Both arms crippled — no weapons can be held.' : `${armStatus.left ? 'Left' : 'Right'} arm crippled — that hand can only hold a two-handed weapon with a sling.`}
                      </Text>
                    )}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {(['left', 'right'] as const).map(hand => {
                        const w = hand === 'left' ? leftW : rightW;
                        const armCrippled = hand === 'left' ? armStatus.left : armStatus.right;
                        return (
                          <TouchableOpacity
                            key={hand}
                            style={{ flex: 1, padding: 12, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: armCrippled ? colors.destructive + '66' : colors.border }}
                            onPress={() => setHandPick(hand)}>
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{hand === 'left' ? 'LEFT HAND' : 'RIGHT HAND'}</Text>
                            <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: w ? colors.foreground : colors.mutedForeground, marginTop: 4 }} numberOfLines={2}>{w?.name ?? 'None'}</Text>
                            {w && getWeaponHands(w) === 2 && <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary, marginTop: 2 }}>2-HANDED</Text>}
                            {w && (
                              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', marginTop: 2, color: armorSheet.effectiveSpecial.strength >= w.minStr ? colors.success : colors.destructive }}>
                                STR REQ {armorSheet.effectiveSpecial.strength}/{w.minStr}
                              </Text>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {/* Carried weapons inventory */}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>
                        CARRIED WEAPONS ({(char.inventoryWeaponIds ?? []).reduce((total, id) => total + (char.inventoryWeaponCounts?.[id] ?? 1), 0)})
                      </Text>
                      <TouchableOpacity onPress={() => setShowInventoryPick(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '66' }}>
                          <Feather name="plus" size={12} color={colors.primary} />
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>ADD</Text>
                      </TouchableOpacity>
                    </View>
                    {inventoryNotice ? <Text style={{ fontSize: 10, color: colors.destructive }}>{inventoryNotice}</Text> : null}
                    {(char.inventoryWeaponIds ?? []).length > 0 && (
                      <View style={{ gap: 6 }}>
                        {(char.inventoryWeaponIds ?? []).map(wid => {
                          const iw = allWeapons.find(w => w.id === wid);
                          const count = char.inventoryWeaponCounts?.[wid] ?? 1;
                          const equipped = char.leftHandWeaponId === wid || char.rightHandWeaponId === wid;
                          return (
                            <View key={wid} style={{ gap: 6 }}><View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, paddingRight: 6, paddingVertical: 5, backgroundColor: equipped ? colors.primary + '1a' : colors.secondary, borderRadius: 14, borderWidth: 1, borderColor: equipped ? colors.primary + '66' : colors.border }}>
                              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: equipped ? colors.primary : colors.foreground }}>{iw?.name ?? wid}{count > 1 ? ` × ${count}` : ''}</Text>
                              <TouchableOpacity onPress={() => removeFromInventory(wid)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                                <Feather name="x" size={13} color={colors.mutedForeground} />
                              </TouchableOpacity>
                            </View>
                            {iw && <WeaponConditionMeter char={char} setChar={setChar} weapon={iw} />}
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </>
                );
              })()}

              {[
                { label: 'BODY ARMOR', armor: allArmor.find(a => a.id === char.equippedBodyArmorId && a.slot === 'body'), value: allArmor.find(a => a.id === char.equippedBodyArmorId)?.name ?? 'None', onPress: () => setShowBodyPick(true) },
                { label: 'HELMET', armor: allArmor.find(a => a.id === char.equippedHelmetId && a.slot === 'helmet'), value: allArmor.find(a => a.id === char.equippedHelmetId)?.name ?? 'None', onPress: () => setShowHelmetPick(true) },
              ].map(({ label, value, onPress, armor }) => (
                <React.Fragment key={label}>
                <TouchableOpacity style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }} onPress={onPress}>
                  <View>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{label}</Text>
                    <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground, marginTop: 2 }}>{value}</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
                <ArmorConditionMeter char={char} setChar={setChar} armor={armor} inactive={label === 'HELMET' && !!armor && armorSheet.helmet?.id !== armor.id} />
                </React.Fragment>
              ))}
              <TouchableOpacity
                testID="character-gas-mask-toggle"
                accessibilityRole="switch"
                accessibilityLabel={translateText('Gas mask')}
                accessibilityHint={translateText(powerArmorHelmetAutoMask
                  ? 'Power Armor Helmet automatically provides gas mask protection. Remove the helmet to clear this status.'
                  : getInventoryItemQuantity(char.inventoryItems, 'tool', 'gas_mask') > 0
                    ? 'Provides 100% inhaled gas resistance and 0% contact gas resistance without replacing the helmet.'
                    : 'Add a Gas Mask to the character inventory before wearing it.')}
                accessibilityState={{ checked: gasMaskProtectionActive, disabled: powerArmorHelmetAutoMask }}
                disabled={powerArmorHelmetAutoMask}
                onPress={() => {
                  if (powerArmorHelmetAutoMask) return;
                  if (!char.wearingGasMask && getInventoryItemQuantity(char.inventoryItems, 'tool', 'gas_mask') < 1) {
                    setInventoryNotice('Add a Gas Mask in the Inventory tab before wearing it.');
                    return;
                  }
                  setChar(c => ({ ...c, wearingGasMask: !c.wearingGasMask }));
                }}
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12,
                  backgroundColor: gasMaskProtectionActive ? colors.primary + '18' : colors.secondary,
                  borderRadius: colors.radius, borderWidth: 1,
                  borderColor: gasMaskProtectionActive ? colors.primary : colors.border,
                }}
              >
                <GasMaskIcon size={26} color={gasMaskProtectionActive ? colors.primary : colors.mutedForeground} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>
                    Gas mask
                  </Text>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_500Medium', color: colors.mutedForeground }}>
                    {powerArmorHelmetAutoMask
                      ? 'Included with Power Armor Helmet'
                      : getInventoryItemQuantity(char.inventoryItems, 'tool', 'gas_mask') > 0
                        ? '100/0 Gas Resistance'
                        : 'Requires a Gas Mask in inventory'}
                  </Text>
                </View>
                <Feather name={gasMaskProtectionActive ? 'check-circle' : 'circle'} size={18} color={gasMaskProtectionActive ? colors.primary : colors.mutedForeground} />
              </TouchableOpacity>

              {/* Cumulative protection summary: AC + per-type DT/DR from armor,
                  helmet, natural/racial protection, shield mods on held weapons,
                  and defensive perks. */}
              {(() => {
                const body = armorSheet.bodyArmor ?? null;
                const helm = armorSheet.helmet ?? null;
                const natural = char.naturalProtection ?? race.naturalProtection ?? null;

                // ── Shield contributions from held weapons ─────────────────────
                // Deduplicate: if both hands hold the same weapon id (2-handed),
                // count its shield mods only once.
                const heldWeaponIds = new Set<string>();
                if (char.leftHandWeaponId) heldWeaponIds.add(char.leftHandWeaponId);
                if (char.rightHandWeaponId) heldWeaponIds.add(char.rightHandWeaponId);
                if (heldWeaponIds.size === 0 && char.equippedWeaponId) heldWeaponIds.add(char.equippedWeaponId);

                let shieldAC = 0;
                const shieldDT: Record<string, number> = { Normal: 0, Laser: 0, Fire: 0, Plasma: 0, Explosion: 0 };
                const shieldDR: Record<string, number> = { Normal: 0, Laser: 0, Fire: 0, Plasma: 0, Explosion: 0 };
                let hasShield = false;
                const shieldWeaponNames: string[] = [];
                for (const wid of Array.from(heldWeaponIds)) {
                  const w = allWeapons.find(x => x.id === wid);
                  if (!w) continue;
                  const fx = computeModEffects(w);
                  if (fx.acBonus) { shieldAC += fx.acBonus; hasShield = true; shieldWeaponNames.push(w.name); }
                  if (fx.shieldProtection) {
                    hasShield = true;
                    if (!shieldWeaponNames.includes(w.name)) shieldWeaponNames.push(w.name);
                    const sp = fx.shieldProtection;
                    shieldDT.Normal += sp.dtNormal; shieldDT.Laser += sp.dtLaser;
                    shieldDT.Fire += sp.dtFire; shieldDT.Plasma += sp.dtPlasma;
                    shieldDT.Explosion += sp.dtExplosion;
                    shieldDR.Normal += sp.drNormal; shieldDR.Laser += sp.drLaser;
                    shieldDR.Fire += sp.drFire; shieldDR.Plasma += sp.drPlasma;
                    shieldDR.Explosion += sp.drExplosion;
                  }
                }

                // ── Defensive perk bonuses (Dodger AC / Toughness DR etc.) ─────
                let perkAC = 0; let perkDR = 0;
                for (const cp of char.perks ?? []) {
                  const p = resolvePerkById(cp.perkId);
                  const fx = p?.combatEffect;
                  if (!fx) continue;
                  if (/HP\s*<\s*50%/i.test(fx.combatNote ?? '')) continue; // situational
                  if (fx.armorClassBonus) perkAC += fx.armorClassBonus * cp.rank;
                  if (fx.damageResistBonus) perkDR += fx.damageResistBonus * cp.rank;
                  if (p?.id === 'tough_hide') perkDR += 10 * cp.rank;
                }
                // Hide of Scars: +15%/rank to all resistances EXCEPT fire
                const hideOfScars = (char.perks ?? []).find(cp => cp.perkId === 'hide_of_scars');
                const hideOfScarsDR = hideOfScars ? 15 * hideOfScars.rank : 0;

                const types: { key: string; label: string }[] = [
                  { key: 'Normal', label: 'NORM' }, { key: 'Laser', label: 'LASER' },
                  { key: 'Fire', label: 'FIRE' }, { key: 'Plasma', label: 'PLASMA' },
                  { key: 'Explosion', label: 'EXPL' },
                ];
                const ac = armorSheet.armorClassBreakdown;
                const totalAC = armorSheet.armorClass + shieldAC;
                const acParts = [`AGI ${ac.agility}`];
                if (ac.racial) acParts.push(`${ac.racial >= 0 ? '+' : ''}${ac.racial} racial`);
                if (ac.trait) acParts.push(`${ac.trait >= 0 ? '+' : ''}${ac.trait} trait`);
                if (ac.natural) acParts.push(`${ac.natural >= 0 ? '+' : ''}${ac.natural} natural`);
                if (ac.manual) acParts.push(`${ac.manual >= 0 ? '+' : ''}${ac.manual} printed`);
                if (ac.bodyArmor) acParts.push(`+${ac.bodyArmor} body armor`);
                if (ac.helmet) acParts.push(`+${ac.helmet} helmet`);
                if (ac.perks) acParts.push(`+${ac.perks} perks`);
                if (ac.temporary) acParts.push(`${ac.temporary >= 0 ? '+' : ''}${ac.temporary} temporary`);
                if (ac.effects) acParts.push(`${ac.effects >= 0 ? '+' : ''}${ac.effects} effects`);
                if (ac.minimum) acParts.push(`+${ac.minimum} minimum`);
                if (shieldAC > 0) acParts.push(`+${shieldAC} shield`);
                return (
                  <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 12, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CUMULATIVE PROTECTION</Text>
                    <Text style={{ fontSize: 10, lineHeight: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Armor protection is shown after condition. Automatic wear counts damaging hits; area and ongoing exposures are GM adjustable (manual: five successful damaging hits).</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <Text style={{ fontSize: 22, fontFamily: 'Inter_700Bold', color: colors.primary }}>AC {totalAC}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, flexShrink: 1 }}>{acParts.join(' ')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      {types.map(t => {
                        const dt = ((body as any)?.[`dt${t.key}`] ?? 0) + ((helm as any)?.[`dt${t.key}`] ?? 0) + ((natural as any)?.[`dt${t.key}`] ?? 0) + shieldDT[t.key];
                        const dr = Math.min(90, ((body as any)?.[`dr${t.key}`] ?? 0) + ((helm as any)?.[`dr${t.key}`] ?? 0) + ((natural as any)?.[`dr${t.key}`] ?? 0) + shieldDR[t.key] + perkDR + (t.key !== 'Fire' ? hideOfScarsDR : 0));
                        return (
                          <View key={t.key} style={{ flexGrow: 1, minWidth: 58, alignItems: 'center', paddingVertical: 6, paddingHorizontal: 4, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{t.label}</Text>
                            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>DT {Number(dt.toFixed(3))}</Text>
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>DR {Number(dr.toFixed(3))}%</Text>
                          </View>
                        );
                      })}
                    </View>
                    {armorSheet.armorEffects.sources.some(source => (
                      Object.values(source.effects.special ?? {}).some(Boolean)
                      || Object.values(source.effects.skills ?? {}).some(Boolean)
                      || !!source.effects.gasResistance
                      || !!source.effects.poisonResistance
                      || !!source.effects.radiationResistance
                      || !!source.effects.electricityResistance
                    )) && (
                      <View style={{ gap: 2 }}>
                        {armorSheet.armorEffects.sources.map(source => {
                          const effects = [
                            ...Object.entries(source.effects.special ?? {}).map(([key, value]) => `${SPECIAL_SHORT[key as keyof SPECIALStats]} ${Number(value) >= 0 ? '+' : ''}${value}`),
                            ...Object.entries(source.effects.skills ?? {}).map(([key, value]) => `${SKILL_LABELS[key as SkillType]} ${Number(value) >= 0 ? '+' : ''}${value}%`),
                            ...(['gasResistance', 'poisonResistance', 'radiationResistance', 'electricityResistance'] as const)
                              .filter(key => source.effects[key])
                              .map(key => `${key.replace('Resistance', '')} ${source.effects[key]! >= 0 ? '+' : ''}${source.effects[key]}%`),
                          ];
                          return effects.length > 0 ? <Text key={source.armorId} style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                            {source.slot === 'body' ? 'Body' : 'Helmet'} — {source.armorName}: {effects.join(' · ')}
                          </Text> : null;
                        })}
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                          Elemental resistance is capped at 100% (Gas {armorSheet.gasResistance}% · Poison {armorSheet.poisonResistance}% · Rad {armorSheet.radiationResistance}% · Elec {armorSheet.electricityResistance}%).
                        </Text>
                      </View>
                    )}
                    <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, fontStyle: 'italic' }}>
                      Sources: equipment{hasShield ? ` + shield (${shieldWeaponNames.join(', ')})` : ''} + natural/racial protection{perkAC > 0 || perkDR > 0 ? ' + perks' : ''}. DR capped at 90%. Situational perk bonuses (e.g. HP &lt; 50%) apply in combat only.
                    </Text>
                  </View>
                );
              })()}
            </>
          )}

          {/* ── INVENTORY ── */}
          {activeTab === 6 && (
            <CharacterInventoryPanel
              character={char}
              setCharacter={setChar}
              carryCapacity={armorSheet.carryWeight + computePerkDerivedBonuses(char.perks, char.level).carryWeight}
              weapons={allWeapons}
              armor={allArmor}
              campaignRuleTags={campaignRuleTags}
              ammo={allAmmo}
              ammoWeightProfiles={ammoWeightProfiles}
              ammoWeightEnabled={ammoWeightEnabled}
              customConsumables={customConsumables}
              customTools={customTools}
              currencies={customCurrencies}
              tradePartners={char.type === 'pc' && !char.vehicle
                && (multiplayer.role !== 'player' || multiplayer.assignedCharacter?.id === char.id)
                ? multiplayer.peers.flatMap(peer => {
                  if (peer.roles.includes('admin')) return [];
                  const characterId = multiplayer.assignments[peer.userId];
                  const partner = characters.find(candidate => candidate.id === characterId && candidate.type === 'pc' && !candidate.inStorage);
                  if (!partner || partner.id === char.id) return [];
                  return [{ id: partner.id, name: partner.name }];
                })
                : []}
              onTradeWithPartyMember={characterId => {
                if (multiplayer.role === 'player') {
                  void multiplayer.requestPlayerTrade(characterId).catch(cause => {
                    if (Platform.OS === 'web') void pipBoyDialog.alert('', cause instanceof Error ? cause.message : 'Could not open the trade.');
                  });
                } else {
                  multiplayer.openPlayerTrade(char.id, characterId);
                }
              }}
              canAdjustCaps={multiplayer.role !== 'player' && char.type === 'pc' && !char.vehicle}
              onCapsChange={(characterId, change, reason) => {
                const updated = adjustCharacterCaps(characterId, change, reason);
                if (updated) {
                  setChar(current => current.id === characterId
                    ? { ...current, caps: (current.caps ?? 0) + change }
                    : current);
                }
                return updated;
              }}
            />
          )}

          {/* ── EFFECTS (injuries + chem effects) ── */}
          {activeTab === 7 && (
            <>
              {(char.perks.some(perk => perk.perkId === 'fear_the_reaper')
                || char.perks.some(perk => perk.perkId === 'divine_favor')) && (
                <View style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.primary + '10', gap: 10 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>PERK TRACKERS · MANUAL</Text>
                  {char.perks.some(perk => perk.perkId === 'fear_the_reaper') && (
                    <View style={{ gap: 6 }}>
                      <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>Fear the Reaper</Text>
                      <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 }}>Track elapsed days here; there is no in-app clock. Check the perk trigger at the required interval.</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Subtract one elapsed day" onPress={() => setChar(prev => ({
                          ...prev,
                          perkTrackers: {
                            ...(prev.perkTrackers ?? {}),
                            fear_the_reaper: { ...prev.perkTrackers?.fear_the_reaper, daysElapsed: Math.max(0, (prev.perkTrackers?.fear_the_reaper?.daysElapsed ?? 0) - 1) },
                          },
                        }))} style={{ padding: 8, borderRadius: 5, borderWidth: 1, borderColor: colors.border }}>
                          <Feather name="minus" size={15} color={colors.foreground} />
                        </TouchableOpacity>
                        <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 13 }}>{char.perkTrackers?.fear_the_reaper?.daysElapsed ?? 0} days</Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add one elapsed day" onPress={() => setChar(prev => ({
                          ...prev,
                          perkTrackers: {
                            ...(prev.perkTrackers ?? {}),
                            fear_the_reaper: { ...prev.perkTrackers?.fear_the_reaper, daysElapsed: (prev.perkTrackers?.fear_the_reaper?.daysElapsed ?? 0) + 1 },
                          },
                        }))} style={{ padding: 8, borderRadius: 5, borderWidth: 1, borderColor: colors.border }}>
                          <Feather name="plus" size={15} color={colors.foreground} />
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button" onPress={() => setChar(prev => ({
                          ...prev,
                          perkTrackers: { ...(prev.perkTrackers ?? {}), fear_the_reaper: { ...prev.perkTrackers?.fear_the_reaper, daysElapsed: 0 } },
                        }))} style={{ marginLeft: 'auto', padding: 8, borderRadius: 5, borderWidth: 1, borderColor: colors.border }}>
                          <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>RESET</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                  {char.perks.some(perk => perk.perkId === 'divine_favor') && (
                    <TouchableOpacity accessibilityRole="button" onPress={() => setChar(prev => ({
                      ...prev,
                      perkTrackers: {
                        ...(prev.perkTrackers ?? {}),
                        divine_favor: { ...prev.perkTrackers?.divine_favor, used: !(prev.perkTrackers?.divine_favor?.used ?? false) },
                      },
                    }))} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 9, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>Divine Favor</Text>
                        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 }}>Once per 24 hours, reroll one failed roll. Toggle to mark used or reset it manually.</Text>
                      </View>
                      <Text style={{ color: char.perkTrackers?.divine_favor?.used ? colors.destructive : colors.success, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                        {char.perkTrackers?.divine_favor?.used ? 'USED' : 'READY'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, marginTop: 10, gap: 8 }}>
                {(char.traits ?? []).includes('night_person') && (
                  <View style={{ gap: 6, marginBottom: 4 }}>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>NIGHT PERSON</Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Choose the current period. Day applies −1 PER/INT; Night applies +1 PER/INT within racial bounds.</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {(['day', 'night'] as const).map(period => {
                        const selected = (char.nightPersonPeriod ?? 'day') === period;
                        return (
                          <TouchableOpacity
                            key={period}
                            accessibilityRole="button"
                            accessibilityLabel={`Night Person ${period}`}
                            onPress={() => setChar(c => ({ ...c, nightPersonPeriod: period }))}
                            style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 6, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                          >
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected ? colors.primaryForeground : colors.foreground }}>{period.toUpperCase()}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>CONDITIONS</Text>
                {!playerEditMode && <TouchableOpacity
                  testID="character-open-campaign-status-manager"
                  accessibilityRole="button"
                  accessibilityLabel="Manage campaign statuses"
                  onPress={() => setShowCustomStatusManager(true)}
                  style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '16' }}
                >
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>MANAGE CAMPAIGN STATUSES</Text>
                </TouchableOpacity>}
                <TouchableOpacity
                  testID="character-add-chem-effect"
                  accessibilityRole="button"
                  accessibilityLabel="Add chem effect"
                  onPress={() => setShowChemPick(true)}
                  style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '66' }}
                >
                  <Feather name="plus" size={13} color={colors.primary} />
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>ADD CHEM</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="character-open-addiction-status-picker"
                  accessibilityRole="button"
                  accessibilityLabel="Add addiction status"
                  onPress={() => {
                    setPendingAddictionStageId(null);
                    setPendingAddictionLegacyStatusId(null);
                    setShowAddictionStagePick(true);
                  }}
                  style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary }}
                >
                  <Feather name="plus" size={13} color={colors.primary} />
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>ADDICTION STATUS</Text>
                </TouchableOpacity>
                {!addingInjury ? (
                  <TouchableOpacity
                    testID="character-add-injury"
                    accessibilityRole="button"
                    accessibilityLabel="Add injury"
                    style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary }}
                    onPress={() => setAddingInjury(true)}
                  >
                    <Feather name="plus" size={13} color={colors.primary} />
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>ADD INJURY</Text>
                  </TouchableOpacity>
                ) : (
                  <View testID="character-add-injury-form" style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 12 }}>
                    <View>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 6 }}>LOCATION</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {INJURY_LOCATIONS.map(loc => (
                          <TouchableOpacity key={loc} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: injLocation === loc ? colors.destructive : colors.background, borderWidth: 1, borderColor: injLocation === loc ? colors.destructive : colors.border }} onPress={() => setInjLocation(loc)}>
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: injLocation === loc ? '#fff' : colors.foreground }}>
                              {INJURY_LOCATION_INFO.find(info => info.location === loc)?.label ?? loc}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    <TextInput style={{ backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 10, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }} placeholder="Description (optional)" placeholderTextColor={colors.mutedForeground} value={injDesc} onChangeText={setInjDesc} />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border }} onPress={() => { setAddingInjury(false); setInjDesc(''); }}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>CANCEL</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID="character-submit-injury"
                        style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive }}
                        onPress={() => {
                          const inj: Injury = {
                            id: genId(), location: injLocation, severity: 'crippled',
                            description: injDesc || `crippled ${injLocation}`,
                            toHitPenalty: injLocation === 'eyes' ? 40 : injLocation === 'rightArm' || injLocation === 'leftArm' ? 20 : 0,
                            skillPenalty: {}, movementPenalty: (injLocation === 'leftLeg' || injLocation === 'rightLeg') ? 1 : 0,
                            isActive: true, source: 'manual',
                          };
                          setChar(c => ({ ...c, injuries: [...c.injuries, inj] }));
                          setAddingInjury(false); setInjDesc('');
                        }}
                      >
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: '#fff' }}>ADD INJURY</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
                {conditionDefinitions.filter(condition => condition.id !== CONDITION_IDS.drunk && !isAddictionStatusId(condition.id)).map(condition => {
                  const active = (char.conditions ?? []).includes(condition.id);
                  return (
                    <TouchableOpacity
                      key={condition.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${condition.name}: ${active ? 'active; tap to remove' : 'inactive; tap to activate'}`}
                      onPress={() => setChar(c => {
                        const currentlyActive = (c.conditions ?? []).includes(condition.id);
                        return {
                          ...c,
                          conditions: currentlyActive
                            ? (c.conditions ?? []).filter(id => id !== condition.id)
                            : [...(c.conditions ?? []), condition.id],
                        };
                      })}
                      style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: active ? colors.destructive + '88' : colors.border, backgroundColor: active ? colors.destructive + '14' : colors.secondary, gap: 3 }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: active ? colors.destructive : colors.foreground }}>{condition.name}</Text>
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: active ? colors.destructive : colors.mutedForeground }}>{active ? 'ACTIVE — REMOVE' : 'SET ACTIVE'}</Text>
                      </View>
                      {!!condition.description && (
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{condition.description}</Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <TouchableOpacity
                    testID="character-toggle-unconscious"
                    accessibilityRole="button"
                    accessibilityLabel={char.isKnockedOut ? 'Remove unconsciousness' : `Add unconsciousness for ${unconsciousRoundsDraft} rounds`}
                    onPress={() => setChar(c => c.isKnockedOut
                      ? clearUnconsciousness(c)
                      : { ...setUnconsciousness(c, unconsciousRoundsDraft), position: 'prone', currentAP: 0 }
                    )}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 1, borderColor: char.isKnockedOut ? colors.destructive + '88' : colors.primary + '66' }}
                  >
                    <Feather name={char.isKnockedOut ? 'x' : 'plus'} size={13} color={char.isKnockedOut ? colors.destructive : colors.primary} />
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: char.isKnockedOut ? colors.destructive : colors.primary }}>{char.isKnockedOut ? 'REMOVE UNCONSCIOUS' : 'ADD UNCONSCIOUS'}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* ── ACTIVE EFFECTS ── */}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>ACTIVE EFFECTS</Text>
                <TouchableOpacity
                  testID="character-resting-toggle"
                  accessibilityRole="switch"
                  accessibilityLabel={char.isResting ? 'Stop resting' : 'Start resting'}
                  accessibilityState={{ checked: !!char.isResting }}
                  disabled={!canManageCampaignTime}
                  onPress={() => setChar(current => ({ ...current, isResting: !current.isResting }))}
                  style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: char.isResting ? colors.success : colors.border, backgroundColor: char.isResting ? colors.success + '18' : colors.secondary, opacity: canManageCampaignTime ? 1 : 0.5 }}
                >
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: char.isResting ? colors.success : colors.mutedForeground }}>
                    {char.isResting ? 'RESTING' : 'SET RESTING'}
                  </Text>
                </TouchableOpacity>
              </View>
              {activeCampaignTimers.length > 0 && (
                <View testID="character-campaign-timers" style={{ padding: 10, gap: 5, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '44', backgroundColor: colors.primary + '0C' }}>
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>CAMPAIGN TIMERS · {formatCampaignDuration(campaignElapsedMinutes)} ELAPSED</Text>
                  {activeCampaignTimers.slice(0, 12).map(timer => (
                    <View key={timer.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ flex: 1, fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{timer.label}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>{formatCampaignDuration(timer.remaining)} remaining</Text>
                    </View>
                  ))}
                </View>
              )}

              {char.injuries.filter(inj => inj.isActive).map(renderInjuryCard)}

              {postureStatus?.description && (
                <View testID="character-posture-effects" style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary, gap: 6 }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>{postureStatus.label.toUpperCase()}</Text>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 16 }}>{postureStatus.description}</Text>
                </View>
              )}

              {char.isKnockedOut && (
                <View style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '88', backgroundColor: colors.destructive + '14', gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.destructive, backgroundColor: colors.destructive + '33', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
                      <Feather name="check" size={12} color={colors.destructive} />
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>Unconsciousness</Text>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{char.knockOutRoundsLeft} round{char.knockOutRoundsLeft === 1 ? '' : 's'} remaining</Text>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Cannot act in combat. The character remains prone after waking until they get up.</Text>
                    </View>
                    <TouchableOpacity accessibilityLabel="Remove unconsciousness" onPress={() => setChar(c => clearUnconsciousness(c))} style={{ padding: 4 }}>
                      <Feather name="x" size={16} color={colors.mutedForeground} />
                    </TouchableOpacity>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.destructive + '44' }}>
                    <Text style={{ flex: 1, fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.5 }}>DURATION · ROUNDS</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        testID="character-unconscious-rounds-decrease"
                        accessibilityRole="button"
                        accessibilityLabel="Decrease unconscious rounds"
                        disabled={char.knockOutRoundsLeft <= 1}
                        onPress={() => {
                          const next = Math.max(1, char.knockOutRoundsLeft - 1);
                          setUnconsciousRoundsDraft(next);
                          setChar(current => ({ ...setUnconsciousness(current, next), position: 'prone', currentAP: 0 }));
                        }}
                        style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border, opacity: char.knockOutRoundsLeft <= 1 ? 0.4 : 1 }}
                      >
                        <Feather name="minus" size={14} color={colors.foreground} />
                      </TouchableOpacity>
                      <Text testID="character-unconscious-rounds-value" style={{ minWidth: 24, textAlign: 'center', fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground }}>
                        {char.knockOutRoundsLeft}
                      </Text>
                      <TouchableOpacity
                        testID="character-unconscious-rounds-increase"
                        accessibilityRole="button"
                        accessibilityLabel="Increase unconscious rounds"
                        disabled={char.knockOutRoundsLeft >= 99}
                        onPress={() => {
                          const next = Math.min(99, char.knockOutRoundsLeft + 1);
                          setUnconsciousRoundsDraft(next);
                          setChar(current => ({ ...setUnconsciousness(current, next), position: 'prone', currentAP: 0 }));
                        }}
                        style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border, opacity: char.knockOutRoundsLeft >= 99 ? 0.4 : 1 }}
                      >
                        <Feather name="plus" size={14} color={colors.foreground} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}

              {alcoholActive && (
                <View testID="character-active-alcohol" style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>ALCOHOL · DRUNK</Text>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{ALCOHOL_CONSUMABLES[0].description}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>NO UNIVERSAL MODIFIERS OR DURATION</Text>
                    </View>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="Remove alcohol effect"
                      testID="character-remove-alcohol-effect"
                      onPress={() => setChar(current => ({
                        ...current,
                        conditions: (current.conditions ?? []).filter(id => id !== CONDITION_IDS.drunk),
                      }))}
                      style={{ padding: 4 }}
                    >
                      <Feather name="x" size={16} color={colors.mutedForeground} />
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {(char.addictions ?? []).map(addiction => {
                const status = addictionStatusOptions.find(condition => condition.id === addiction.stage);
                if (!status) return null;
                const chemName = addictionChemName(addiction.chemId, addiction.lastKnownChemName);
                return (
                  <View key={addiction.chemId} testID={`character-active-addiction-${addiction.chemId}`} style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '66', backgroundColor: colors.destructive + '12', gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{chemName} · {status.name}</Text>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{status.description}</Text>
                      </View>
                      <TouchableOpacity
                        testID={`character-remove-addiction-${addiction.chemId}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${chemName} addiction status`}
                        onPress={() => setChar(current => ({
                          ...current,
                          addictions: (current.addictions ?? []).filter(item => item.chemId !== addiction.chemId),
                        }))}
                        style={{ padding: 4 }}
                      >
                        <Feather name="x" size={16} color={colors.mutedForeground} />
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                      testID={`character-add-addiction-cause-${addiction.chemId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Add another cause for ${status.name}`}
                      onPress={() => openAddictionCausePicker(addiction.stage)}
                      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.destructive + '88' }}
                    >
                      <Feather name="plus" size={12} color={colors.destructive} />
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>ADD CAUSE</Text>
                    </TouchableOpacity>
                    {addiction.stage === 'dependent' && addiction.withdrawalStartedAtCampaignMinute === undefined && canManageCampaignTime && (
                      <TouchableOpacity
                        testID={`character-start-withdrawal-${addiction.chemId}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Start ${chemName} withdrawal because the supply ended`}
                        onPress={() => setChar(current => startWithdrawalForAddiction(
                          current, addiction.chemId, campaignElapsedMinutes,
                        ))}
                        style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.warning + '77', backgroundColor: colors.background }}
                      >
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.warning }}>SUPPLY ENDED · START WITHDRAWAL CLOCK</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}

              {legacyAddictionStatuses.map(statusId => {
                const status = addictionStatusOptions.find(condition => condition.id === statusId);
                if (!status) return null;
                return (
                  <View key={`legacy-${statusId}`} testID={`character-active-addiction-legacy-${statusId}`} style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '66', backgroundColor: colors.destructive + '12', gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>Unassigned cause · {status.name}</Text>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{status.description}</Text>
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Remove unassigned ${status.name} status`}
                        onPress={() => setChar(current => ({
                          ...current,
                          conditions: (current.conditions ?? []).filter(id => id !== statusId),
                        }))}
                        style={{ padding: 4 }}
                      >
                        <Feather name="x" size={16} color={colors.mutedForeground} />
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                      testID={`character-add-addiction-cause-legacy-${statusId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Add cause for ${status.name}`}
                      onPress={() => openAddictionCausePicker(statusId, statusId)}
                      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.destructive + '88' }}
                    >
                      <Feather name="plus" size={12} color={colors.destructive} />
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>ADD CAUSE</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}

              {radiationEffect && (
                <View style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '88', backgroundColor: colors.destructive + '14', gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.destructive, backgroundColor: colors.destructive + '33', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
                      <Feather name="alert-triangle" size={12} color={colors.destructive} />
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{radiationEffect.name}</Text>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{radiationEffect.description}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 0.5 }}>AUTOMATIC · CONTROLLED BY RADIATION LEVEL</Text>
                    </View>
                  </View>
                </View>
              )}

              {!char.injuries.some(inj => inj.isActive) && (char.effects ?? []).length === 0 && !(char.areaEffects ?? []).length && !(char.addictions ?? []).length && legacyAddictionStatuses.length === 0 && !char.isKnockedOut && !alcoholActive && !radiationEffect && !statusArmor.bodyArmor && !statusArmor.helmet ? (
                <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>No active effects. Add a condition or chem, or equip armor to view its effects.</Text>
              ) : (
                <>
                {(char.areaEffects ?? []).map(effect => (
                  <View key={effect.id} style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '66', backgroundColor: colors.destructive + '10', gap: 5 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{effect.name}</Text>
                        <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                          {effect.damageDieCount}d{effect.damageDie}{effect.damageBonus ? ` + ${effect.damageBonus}` : ''} {effect.damageType} · ticks at end of turn
                        </Text>
                      </View>
                      <TouchableOpacity accessibilityLabel={`Remove ${effect.name}`} onPress={() => setChar(current => ({
                        ...current,
                        areaEffects: (current.areaEffects ?? []).filter(item => item.id !== effect.id),
                      }))} style={{ padding: 5 }}>
                        <Feather name="x" size={16} color={colors.mutedForeground} />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
                {(char.effects ?? []).map(effect => {
                  const chem = effect.chemId ? getChem(effect.chemId) : undefined;
                  const hasNext = chem ? chemHasNextStage(effect, chem) : !!effect.nextStage;
                  const effectModifiers = formatActiveEffectModifiers(effect);
                  return (
                    <View key={effect.id} style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: effect.isActive ? colors.primary + '66' : colors.border, backgroundColor: colors.secondary, gap: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                        <TouchableOpacity testID={`character-effect-toggle-${effect.id}`} onPress={() => toggleEffectActive(effect.id)} style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: effect.isActive ? colors.primary : colors.border, backgroundColor: effect.isActive ? colors.primary + '33' : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
                          {effect.isActive && <Feather name="check" size={12} color={colors.primary} />}
                        </TouchableOpacity>
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: effect.isActive ? colors.primary : colors.mutedForeground }}>{effect.poisonType ? poisonEffectName(effect.poisonType, effect.poisonCount) : effect.name}</Text>
                          {chem && chem.stages.length > 1 && effect.stage !== undefined && (
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.5 }}>STAGE {(effect.stage ?? 0) + 1}/{chem.stages.length} · {chem.stages[effect.stage ?? 0].label}</Text>
                          )}
                          {effect.description ? <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{effect.description}</Text> : null}
                          {effect.poisonType ? <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>POISON · TYPE {effect.poisonType}</Text> : null}
                          {effectModifiers.length > 0 ? (
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: effect.isActive ? colors.success : colors.mutedForeground }}>{effectModifiers.join(' · ')}</Text>
                          ) : <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>No numeric modifiers recorded.</Text>}
                          {(effect.notes ?? []).map((n, i) => (
                            <Text key={i} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>• {n}</Text>
                          ))}
                        </View>
                        <TouchableOpacity onPress={() => removeEffect(effect.id)} style={{ padding: 4 }}>
                          <Feather name="x" size={16} color={colors.mutedForeground} />
                        </TouchableOpacity>
                      </View>
                      {hasNext && (
                        <TouchableOpacity onPress={() => advanceEffect(effect.id)} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.background, borderRadius: 6, borderWidth: 1, borderColor: colors.primary + '55' }}>
                          <Feather name="skip-forward" size={12} color={colors.primary} />
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>NEXT STAGE</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
                {statusArmor.bodyArmor ? (
                  <View testID={`character-active-armor-${statusArmor.bodyArmor.id}`} style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary, gap: 5 }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>BODY ARMOR · {statusArmor.bodyArmor.name}</Text>
                    {formatArmorProtection(statusArmor.bodyArmor).map((line, index) => (
                      <Text key={`${index}-${line}`} style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.success }}>{line}</Text>
                    ))}
                  </View>
                ) : null}
                {statusArmor.helmet ? (
                  <View testID={`character-active-armor-${statusArmor.helmet.id}`} style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66', backgroundColor: colors.secondary, gap: 5 }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>HELMET · {statusArmor.helmet.name}</Text>
                    {formatArmorProtection(statusArmor.helmet).map((line, index) => (
                      <Text key={`${index}-${line}`} style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.success }}>{line}</Text>
                    ))}
                  </View>
                ) : null}
                </>
              )}
              {char.injuries.some(inj => !inj.isActive) && (
                <View testID="character-injury-history" style={{ gap: 8, marginTop: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>INJURY HISTORY</Text>
                  {char.injuries.filter(inj => !inj.isActive).map(renderInjuryCard)}
                </View>
              )}
            </>
          )}

          {/* ── KARMA & FACTION REPUTATION ── */}
          {activeTab === 8 && (
            <>
              <KarmaTracker character={char} onChange={updated => setChar(updated)} />
              <View style={{ height: 1, marginVertical: 8, backgroundColor: colors.border }} />
              <FactionReputationTracker character={char} onChange={updated => setChar(updated)} />
            </>
          )}
        </KeyboardAwareScrollViewCompat>
        <ConfirmModal
          visible={pendingRadiation !== null}
          title="Apply Radiation Resistance?"
          message={`Effective cumulative resistance is ${armorSheet.radiationResistance}%. Applying it would add ${pendingRadiation === null ? 0 : resolveRadiationAddition(pendingRadiation, armorSheet.radiationResistance)} instead of ${pendingRadiation ?? 0} radiation.`}
          cancelLabel="ADD FULL AMOUNT"
          confirmLabel="APPLY RESISTANCE"
          onCancel={() => {
            if (pendingRadiation !== null) setChar(c => ({
              ...c,
              ...applyRadiationGain(c, pendingRadiation, c.maxHp, armorSheet.ghoulRadiationHealingDivisor),
            }));
            setPendingRadiation(null);
            setRadiationInput('');
          }}
          onConfirm={() => {
            if (pendingRadiation !== null) setChar(c => ({
              ...c,
              ...applyRadiationGain(
                c,
                resolveRadiationAddition(pendingRadiation, armorSheet.radiationResistance),
                c.maxHp,
                armorSheet.ghoulRadiationHealingDivisor,
              ),
            }));
            setPendingRadiation(null);
            setRadiationInput('');
          }}
        />

        <ConfirmModal
          visible={perkRefundId !== null}
          testIDPrefix="character-perk-refund"
          title={perkRefundMode === 'one' ? 'REFUND ONE PERK RANK?' : 'REFUND PERK?'}
          message={(() => {
            const owned = char.perks.find(p => p.perkId === perkRefundId);
            const perk = perkRefundId ? resolvePerkById(perkRefundId) : undefined;
            const rank = owned?.rank ?? 0;
            const isSingular = rank === 1;
            const perkName = translateText(perk?.name ?? owned?.customPerkNameSnapshot ?? 'this perk');
            if (perkRefundMode === 'one' && rank > 1) {
              return `Remove 1 rank of ${perkName} and refund 1 perk point?`;
            }
            const rankLabel = translateText(isSingular ? 'rank' : 'ranks');
            const pointLabel = translateText(isSingular ? 'perk point' : 'perk points');
            return `Remove ${rank} ${rankLabel} of ${perkName} and refund ${rank} ${pointLabel}?`;
          })()}
          confirmLabel={perkRefundMode === 'one' ? 'REFUND 1 RANK' : 'REFUND ALL'}
          onCancel={() => {
            setPerkRefundId(null);
            setPerkRefundMode('all');
          }}
          onConfirm={confirmPerkRefund}
        />

        <Modal visible={tagPerkPickerId !== null} transparent animationType="fade" onRequestClose={() => setTagPerkPickerId(null)}>
          <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.8)' }}>
            <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 10 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 14 }}>CHOOSE TAG! SKILL</Text>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11 }}>This bonus tag is granted by Tag! and is removed if the perk is refunded.</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                {(Object.keys(SKILL_LABELS) as SkillType[]).map(skill => (
                  <TouchableOpacity key={skill} accessibilityRole="button" onPress={() => assignTagPerkSkill(skill)} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                    <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{SKILL_LABELS[skill]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity onPress={() => setTagPerkPickerId(null)} style={{ alignItems: 'center', padding: 9 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>CANCEL</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <Modal visible={mutatePerkPickerId !== null} transparent animationType="fade" onRequestClose={() => { setMutatePerkPickerId(null); setMutateOldTraitId(null); }}>
          <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.8)' }}>
            <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 10 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 14 }}>MUTATE! · REPLACE A TRAIT</Text>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11 }}>
                {mutateOldTraitId
                  ? `Choose a legal replacement for ${getTraitById(mutateOldTraitId)?.name ?? 'the selected trait'}.`
                  : 'Choose one trait to give up.'}
              </Text>
              {!mutateOldTraitId ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  {(char.traits ?? []).map(traitId => (
                    <TouchableOpacity key={traitId} accessibilityRole="button" onPress={() => setMutateOldTraitId(traitId)} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                      <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{getTraitById(traitId)?.name ?? traitId}</Text>
                    </TouchableOpacity>
                  ))}
                  {(char.traits ?? []).length === 0 && <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>This character has no trait to replace.</Text>}
                </View>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  {TRAITS.filter(trait => !(char.traits ?? []).includes(trait.id)
                    && canTakeTrait({ ...char, traits: (char.traits ?? []).filter(id => id !== mutateOldTraitId) }, trait).allowed)
                    .map(trait => (
                      <TouchableOpacity key={trait.id} accessibilityRole="button" onPress={() => assignMutatedTrait(trait.id)} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                        <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{trait.name}</Text>
                      </TouchableOpacity>
                    ))}
                </View>
              )}
              <TouchableOpacity onPress={() => { setMutatePerkPickerId(null); setMutateOldTraitId(null); }} style={{ alignItems: 'center', padding: 9 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>CANCEL</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Equipment selection modals */}
        {/* Hand picker: only weapons already in inventory (or 2-handed with sling for crippled arms).
            Uses weapon-category grouping so the list is easy to scan. */}
        <SelectionModal
          visible={handPick !== null} onClose={() => setHandPick(null)}
          title={handPick === 'left' ? 'LEFT HAND WEAPON' : 'RIGHT HAND WEAPON'}
          items={handPick
            ? allWeapons.filter(w =>
                (char.inventoryWeaponIds ?? []).includes(w.id) && weaponLegalForHand(w, handPick)
              )
            : []
          }
          keyFn={w => w.id}
          onSelect={w => { if (handPick) equipHand(handPick, w); }}
          groupBy={w => w.category ?? ''}
          renderItem={w => (
            <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
              {w.name}{getWeaponHands(w) === 2 ? ' (2H)' : ''}
            </Text>
          )}
        />
        {/* Add a weapon copy. Repeated selections add another physical copy. */}
        <SelectionModal
          visible={showInventoryPick} onClose={() => setShowInventoryPick(false)} title="ADD CARRIED WEAPON"
          items={allWeapons} keyFn={w => w.id}
          onSelect={w => addToInventory(w)}
          groupBy={w => w.category ?? ''}
          renderItem={w => <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{w.name}</Text>}
        />
        <SelectionModal
          visible={showChemPick} onClose={() => setShowChemPick(false)} title="ADD CHEM EFFECT"
          testID="character-chem-picker-option"
          items={[
            ...getChemProfileChoices(customConsumables),
            ...ALCOHOL_CONSUMABLES.map(({ id, name, description }) => ({ id, name, description })),
          ]} keyFn={c => c.id}
          onSelect={c => {
            if (!c) return;
            if (getAlcoholConsumable(c.id)) addAlcoholEffect();
            else addChemEffect(c.id);
          }}
          renderItem={c => (
            <View>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{c.name}</Text>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }} numberOfLines={2}>{c.description}</Text>
            </View>
          )}
        />
        <SelectionModal
          visible={showAddictionChemPick}
          onClose={() => {
            setShowAddictionChemPick(false);
            setPendingAddictionStageId(null);
            setPendingAddictionLegacyStatusId(null);
          }}
          title={pendingAddictionStageId
            ? `ADD CAUSE · ${addictionStatusOptions.find(status => status.id === pendingAddictionStageId)?.name ?? 'ADDICTION STATUS'}`
            : 'ADD CAUSE TO ADDICTION STATUS'}
          items={addictionChemChoices}
          keyFn={chem => chem.id}
          onSelect={chem => {
            if (!chem || !pendingAddictionStageId || !isAddictionStatusId(pendingAddictionStageId)) return;
            const stage = pendingAddictionStageId;
            const legacyStatusId = pendingAddictionLegacyStatusId;
            setChar(current => ({
              ...current,
              addictions: setCharacterAddiction(current.addictions, chem.id, stage, chem.name),
              conditions: legacyStatusId
                ? (current.conditions ?? []).filter(id => id !== legacyStatusId)
                : current.conditions,
            }));
          }}
          renderItem={chem => {
            const currentStage = char.addictions?.find(addiction => addiction.chemId === chem.id)?.stage;
            const currentStatus = addictionStatusOptions.find(status => status.id === currentStage);
            return (
              <View>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                  {chem.name}{currentStatus ? ` · CURRENT: ${currentStatus.name}` : ''}
                </Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }} numberOfLines={2}>
                  {chem.description}
                </Text>
              </View>
            );
          }}
        />
        <SelectionModal
          visible={showAddictionStagePick}
          onClose={() => {
            setShowAddictionStagePick(false);
            setPendingAddictionStageId(null);
            setPendingAddictionLegacyStatusId(null);
          }}
          title="ADDICTION STAGE"
          items={addictionStatusOptions}
          keyFn={status => status.id}
          onSelect={status => {
            if (!status) return;
            const stage = status.id;
            if (!isAddictionStatusId(stage)) return;
            setChar(current => {
              const conditions = current.conditions ?? [];
              if (conditions.includes(stage)) return current;
              return { ...current, conditions: [...conditions, stage] };
            });
          }}
          renderItem={status => (
            <View>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                {status.name}{(char.conditions ?? []).includes(status.id)
                  || char.addictions?.some(addiction => addiction.stage === status.id) ? ' · CURRENT' : ''}
              </Text>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }} numberOfLines={2}>
                {status.description}
              </Text>
            </View>
          )}
        />
        <ArmorEquipmentPicker
          visible={showBodyPick}
          onClose={() => setShowBodyPick(false)}
          character={char}
          armorCatalog={allArmor}
          slot="body"
          onEquip={armor => setChar(current => equipCarriedArmor(current, armor))}
          onAdd={armor => setChar(current => addArmorToCharacterInventory(current, armor.id))}
          onUnequip={() => setChar(current => unequipCarriedArmor(current, 'body'))}
        />
        <ArmorEquipmentPicker
          visible={showHelmetPick}
          onClose={() => setShowHelmetPick(false)}
          character={char}
          armorCatalog={allArmor}
          slot="helmet"
          onEquip={armor => setChar(current => equipCarriedArmor(current, armor))}
          onAdd={armor => setChar(current => addArmorToCharacterInventory(current, armor.id))}
          onUnequip={() => setChar(current => unequipCarriedArmor(current, 'helmet'))}
        />

        {/* Biography editor */}
        <BioEditorModal
          visible={showBioEditor}
          name={char.name}
          value={char.biography ?? ''}
          onClose={next => { setChar(c => ({ ...c, biography: next })); setShowBioEditor(false); }}
        />
        {showUnsavedChangesPrompt && (
          <View
            testID="character-unsaved-changes-prompt"
            accessibilityViewIsModal
            importantForAccessibility="yes"
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 100, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.8)', padding: 24 }}
          >
            <View style={{ width: '100%', maxWidth: 380, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
              <View style={{ padding: 20, gap: 8 }}>
                <Text accessibilityRole="header" style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>Save changes before leaving?</Text>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 20 }}>You have unsaved character changes. Save them before leaving?</Text>
                {!isValid && <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.destructive }}>A character name is required before it can be saved.</Text>}
              </View>
              <TouchableOpacity
                testID="character-unsaved-save"
                accessibilityRole="button"
                accessibilityLabel="Save changes"
                disabled={!isValid}
                style={{ paddingVertical: 13, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, opacity: isValid ? 1 : 0.45 }}
                onPress={handleSave}
              >
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>SAVE CHANGES</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="character-unsaved-discard"
                accessibilityRole="button"
                accessibilityLabel="Discard changes"
                style={{ paddingVertical: 13, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border }}
                onPress={discardChangesAndLeave}
              >
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 1 }}>DISCARD CHANGES</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="character-unsaved-keep-editing"
                accessibilityRole="button"
                accessibilityLabel="Keep editing"
                style={{ paddingVertical: 13, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border }}
                onPress={() => setShowUnsavedChangesPrompt(false)}
              >
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>KEEP EDITING</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
      <AppTourGuideLayer layer="character-editor-modal" visible={visible} onTourDismiss={onClose} />
    </Modal>
    <CustomRulesPanel
      section="perks"
      visible={showCustomPerkManager}
      onClose={() => setShowCustomPerkManager(false)}
      draftCharacter={char}
      onCustomPerkDeleted={(perkId, perkName) => {
        setChar(current => ({
          ...current,
          perks: current.perks.map(owned => owned.perkId === perkId && !owned.customPerkNameSnapshot
            ? { ...owned, customPerkNameSnapshot: perkName }
            : owned),
        }));
      }}
    />
    <CustomRulesPanel
      section="statuses"
      visible={showCustomStatusManager}
      onClose={() => setShowCustomStatusManager(false)}
    />
    <CustomRaceEditorModal
      visible={customRaceEditorVisible}
      initial={customRaces.find(profile => profile.id === customRaceEditorId)
        ?? (char.customRaceId === customRaceEditorId ? char.customRaceProfile : null)}
      naturalWeapons={allWeapons.filter(weapon => weapon.category === 'natural')}
      onClose={() => { setCustomRaceEditorVisible(false); setCustomRaceEditorId(null); }}
      onSave={saveCustomRaceProfile}
    />
    <CombatVoiceProfileModal
      visible={showVoiceProfileModal}
      selectedId={combatVoiceProfileId}
      customProfiles={customCombatVoiceProfiles}
      onSelect={id => setChar(current => ({ ...current, combatSoundProfileId: id }))}
      onSaveProfiles={saveCustomCombatVoiceProfiles}
      onClose={() => setShowVoiceProfileModal(false)}
      allowManageProfiles={!playerEditMode}
    />
    {advancedAppearanceOpen && (fo3Active || playerEditMode) ? (
      <Fo3CharacterCreatorModal
        board={advancedPreviewBoard}
        character={char}
        token={advancedPreviewToken}
        onClose={() => setAdvancedAppearanceOpen(false)}
        remoteSearch={playerEditMode ? ((type, query) => multiplayer.searchFo3Catalog(char.id, type, query)) : undefined}
        onSave={appearance => setChar(current => ({ ...current, fo3Appearance: appearance }))}
        onStyleOverrideChange={styleOverride => setChar(current => ({
          ...current,
          boardAppearance: { ...current.boardAppearance, styleOverride },
        }))}
      />
    ) : null}
    {playerBoardArtworkOpen && playerEditMode ? (
      <BoardArtworkManagerModal
        board={advancedPreviewBoard}
        character={char}
        token={advancedPreviewToken}
        onClose={() => setPlayerBoardArtworkOpen(false)}
        onStyleOverrideChange={styleOverride => setChar(current => ({
          ...current,
          boardAppearance: { ...current.boardAppearance, styleOverride },
        }))}
        onSave={(patch, artworkCleared) => {
          setChar(current => ({
            ...current,
            boardAppearance: mergeCharacterBoardAppearance(
              current.boardAppearance,
              boardAppearancePatchFromTokenPatch(patch),
            ),
          }));
          if (artworkCleared) onPlayerBoardImageCleared?.();
        }}
      />
    ) : null}
    {advancedAppearanceOpen && !fo3Active ? (
      <BoardArtworkManagerModal
        board={advancedPreviewBoard}
        character={char}
        token={advancedPreviewToken}
        onClose={() => setAdvancedAppearanceOpen(false)}
        onStyleOverrideChange={styleOverride => setChar(current => ({
          ...current,
          boardAppearance: { ...current.boardAppearance, styleOverride },
        }))}
        onSave={patch => setChar(current => ({
          ...current,
          boardAppearance: mergeCharacterBoardAppearance(
            current.boardAppearance,
            boardAppearancePatchFromTokenPatch(patch),
          ),
        }))}
      />
    ) : null}
    </>
  );
}

// ─── Biography Editor Modal (full-screen notepad) ─────────────────────────────
function BioEditorModal({ visible, name, value, onClose }: {
  visible: boolean; name: string; value: string; onClose: (next: string) => void;
}) {
  const colors = useColors();
  const [text, setText] = useState(value);
  useEffect(() => { if (visible) setText(value); }, [visible]);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => onClose(text)}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, paddingTop: Platform.OS === 'ios' ? 52 : 16, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card }}>
          <TouchableOpacity testID="character-backstory-close" onPress={() => onClose(text)} accessibilityRole="button" accessibilityLabel="Close backstory editor"><Feather name="chevron-left" size={24} color={colors.mutedForeground} /></TouchableOpacity>
          <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }} numberOfLines={1}>{name ? name.toUpperCase() : 'BIOGRAPHY'}</Text>
          <TouchableOpacity onPress={() => onClose(text)}>
            <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>DONE</Text>
          </TouchableOpacity>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          <TextInput
            testID="character-backstory-input"
            style={{ minHeight: 400, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, textAlignVertical: 'top' }}
            multiline
            placeholder="Write this character's backstory, notes, and history…"
            placeholderTextColor={colors.mutedForeground}
            value={text}
            onChangeText={setText}
          />
        </ScrollView>
      </View>
    </Modal>
  );
}

// ─── Premade Picker Modal ─────────────────────────────────────────────────────
function PremadePickerModal({ visible, onClose, onPick }: {
  visible: boolean; onClose: () => void; onPick: (p: PremadeCharacter) => void;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.8)' }}>
        <View style={{ maxHeight: '80%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>PRE-MADE CHARACTERS</Text>
            <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <FlatList
            data={PREMADE_CHARACTERS}
            keyExtractor={p => p.premadeId}
            renderItem={({ item }) => {
              const raceRef = getCharacterRaceDefinition(item);
              return (
                <TouchableOpacity style={{ padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 }} onPress={() => onPick(item)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{item.name}</Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>· Lv 1 {raceRef?.name ?? item.race}</Text>
                  </View>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.primary }}>{item.title}</Text>
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

function PremadeGearRepairPicker({ visible, character, candidateWeaponIds, allWeapons, onClose, onSelect }: {
  visible: boolean;
  character: Character | null;
  candidateWeaponIds: string[];
  allWeapons: { id: string; name: string }[];
  onClose: () => void;
  onSelect: (weaponId: string) => void;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.8)', padding: 20 }}>
        <View style={{ width: '100%', maxWidth: 420, maxHeight: '80%', backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          <View style={{ padding: 18, gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>LEGACY PREMADE GEAR REPAIR</Text>
            <Text style={{ fontSize: 13, lineHeight: 19, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
              {character?.name ?? 'This character'} and its premade origin cannot be verified from saved data. Choose a weapon only if you recognize it as premade gear incorrectly marked broken by the old migration. Legitimate wear should not be reset.
            </Text>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
              Only fully broken, currently carried weapons found in premade loadouts are listed.
            </Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }}>
            {candidateWeaponIds.map(weaponId => {
              const weaponName = allWeapons.find(weapon => weapon.id === weaponId)?.name ?? weaponId;
              return (
                <TouchableOpacity
                  key={weaponId}
                  testID={`legacy-premade-repair-select-${weaponId}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${weaponName} for possible legacy premade repair`}
                  style={{ padding: 13, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}
                  onPress={() => onSelect(weaponId)}
                >
                  <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{weaponName}</Text>
                  <Text style={{ marginTop: 3, fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.destructive }}>Currently marked broken · select to review repair</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <TouchableOpacity onPress={onClose} style={{ padding: 14, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border }}>
            <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CANCEL</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

type CharacterCardAction = 'heal' | 'storage' | 'copy' | 'moveUp' | 'moveDown';
type PendingCharacterAction = { action: CharacterCardAction; characterId: string };

// ─── Character Card ────────────────────────────────────────────────────────────
function CharacterCard({ character, campaignElapsedMinutes, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, onEdit, onSkillRoll, onDelete, onClone, onBio, onToggleStorage, onResetHp, onMoveUp, onMoveDown, canMoveUp, canMoveDown, allWeapons, allArmor, onRepairPremadeGear, repairablePremadeWeaponIds }: {
  character: Character; onEdit: () => void; onDelete: () => void; onClone: () => void;
  campaignElapsedMinutes: number;
  onSkillRoll: () => void;
  hardcoreRadiationRules: boolean;
  mutantGhoulRadiationRules: boolean;
  ghoulRadiationHealingOption: GhoulRadiationHealingOption;
  onBio: () => void; onToggleStorage: () => void; onResetHp: () => void;
  onRepairPremadeGear: () => void; repairablePremadeWeaponIds: string[];
  onMoveUp: () => void; onMoveDown: () => void; canMoveUp: boolean; canMoveDown: boolean;
  allWeapons: { id: string; name: string }[];
  allArmor: Armor[];
}) {
  const colors = useColors();
  const viewportWidth = useWindowDimensions().width;
  const raceTagIds = getCharacterRaceTagIds(character);
  const portraitFraming = defaultRaceCardPortraitFraming(
    character.race,
    raceTagIds,
    viewportWidth,
    { fit: character.portraitFit, offset: character.portraitOffset },
  );
  const weapon = allWeapons.find(w => w.id === character.equippedWeaponId);
  const activeInjuries = (character.injuries ?? []).filter(i => i.isActive);
  const injuryEffects = computeInjuryEffects(character);
  const activeEffects = (character.effects ?? []).filter(e => e.isActive);
  const nextCampaignTimer = getCharacterCampaignTimers(character, campaignElapsedMinutes)[0];
  const race = getCharacterRaceDefinition(character) ?? RACES[0];
  const tagRules = calculateTagSkillRules(character.traits, undefined, character.perks);
  const armorSheet = resolveArmorAwareSheet({
    special: character.special, skills: character.skills,
    taggedSkills: [...character.taggedSkills, ...tagRules.freeTagSkills],
    traits: character.traits, perks: character.perks, conditions: character.conditions, addictions: character.addictions, effects: character.effects,
    raceBounds: { min: race.specialMin, max: race.specialMax }, raceDefinition: race,
    racialNaturalArmorClass: race.naturalACBonus,
    naturalArmorClass: character.naturalProtection?.armorClass,
    manualDerivedStats: character.manualDerivedStats,
    usesDerivedArmorClass: character.usesDerivedArmorClass,
    nightPersonPeriod: character.nightPersonPeriod, tempAC: character.tempAC,
    radiationResistance: character.radiationResistance, gasResistance: character.gasResistance,
    wearingGasMask: character.wearingGasMask,
    poisonResistance: character.poisonResistance, electricityResistance: character.electricityResistance,
    accumulatedRadiation: character.accumulatedRadiation, hardcoreRadiationRules,
    raceId: character.race, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    equippedBodyArmorId: character.equippedBodyArmorId, equippedHelmetId: character.equippedHelmetId,
    armorConditionStates: character.armorConditionStates, allArmor,
  });
  const effSpecial = armorSheet.effectiveSpecial;
  const conditionModifiers = computeConditionModifiers(character);
  const SPECIAL_ROW: [keyof typeof effSpecial, string][] = [
    ['strength', 'STR'], ['perception', 'PER'], ['endurance', 'END'], ['charisma', 'CHA'],
    ['intelligence', 'INT'], ['agility', 'AGI'], ['luck', 'LCK'],
  ];
  return (
    <View style={{ gap: 6 }}>
    <TouchableOpacity testID={`character-card-${character.id}`} style={{ position: 'relative', overflow: 'hidden', backgroundColor: 'transparent', borderRadius: colors.radius, borderWidth: 1, borderColor: character.type === 'pc' ? colors.primary + '44' : colors.destructive + '44', padding: 14, gap: 10 }} onPress={onEdit} activeOpacity={0.8}>
      <PortraitCardBackground
        uri={character.portrait}
        source={character.portrait ? undefined : defaultRaceCardBackground(
          character.race,
          raceTagIds,
        )}
        fit={character.portraitFit ?? 'cover'}
        offset={character.portraitOffset ?? defaultRaceCardBackgroundOffset(character.race, raceTagIds)}
        scrimColor={colors.card}
      />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <RacePortraitCardArt
          uri={character.portrait}
          source={defaultRacePortrait(character.race, raceTagIds)}
          framing={portraitFraming}
          testID={`character-card-portrait-${character.id}`}
        />
        <View style={{ flex: 1 }}>
          <View style={{ minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              testID={`character-skill-open-${character.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Choose a skill check for ${character.name}`}
              onPress={event => {
                event.stopPropagation();
                onSkillRoll();
              }}
              style={{ minHeight: 27, minWidth: 58, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 5, borderWidth: 1, borderColor: colors.primary + '88', backgroundColor: colors.primary + '18' }}
            >
              <Feather name="activity" size={12} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.5 }}>SKILL</Text>
            </TouchableOpacity>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 58, height: 27 }} />
          </View>
          <PlayerNameplate characterId={character.id} testID={`character-card-player-${character.id}`} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{character.name}</Text>
            <View style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: character.type === 'pc' ? colors.primary + '33' : colors.destructive + '33', borderRadius: 4 }}>
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: character.type === 'pc' ? colors.primary : colors.destructive }}>{character.type.toUpperCase()}</Text>
            </View>
            {activeInjuries.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.destructive + '22', borderRadius: 4, borderWidth: 1, borderColor: colors.destructive + '66' }}>
                <Ionicons name="medkit" size={11} color={colors.destructive} />
                <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{activeInjuries.length}</Text>
              </View>
            )}
          </View>
          <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
            Lv {character.level} {character.race} · {weapon?.name ?? 'No weapon'}
          </Text>
          <Text testID={`character-card-health-${character.id}`} style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
            HP {character.currentHp}/{character.maxHp} · AC {armorSheet.armorClass} · AP {Math.min(character.currentAP, armorSheet.maxAP)}/{armorSheet.maxAP} · SEQ {armorSheet.sequence}
          </Text>
          <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
            Carry {armorSheet.carryWeight + computePerkDerivedBonuses(character.perks, character.level).carryWeight} lb
            {(character.traits ?? []).includes('night_person') ? ` · Night Person ${(character.nightPersonPeriod ?? 'day').toUpperCase()}` : ''}
          </Text>
          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: !armorSheet.radiationSicknessImmune && (character.accumulatedRadiation ?? 0) >= 50 ? colors.destructive : colors.mutedForeground }}>
            RAD {character.accumulatedRadiation ?? 0}/{MAX_RADIATION} · {radiationSicknessLabel(character.accumulatedRadiation ?? 0, armorSheet.radiationSicknessImmune)}
          </Text>
          {nextCampaignTimer && (
            <Text testID={`character-card-next-timer-${character.id}`} style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
              NEXT · {nextCampaignTimer.label} · {formatCampaignDuration(nextCampaignTimer.remaining)} remaining
            </Text>
          )}
          <GhoulRadiationHealingProgress
            character={character}
            mutantGhoulRadiationRules={mutantGhoulRadiationRules}
            ghoulRadiationHealingOption={ghoulRadiationHealingOption}
            compact
          />
          {hardcoreRadiationRules && !armorSheet.radiationSicknessImmune && hardcoreRadiationRule(character.accumulatedRadiation ?? 0).threshold > 0 && (
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
              {hardcoreRadiationRule(character.accumulatedRadiation ?? 0).fatal
                ? 'HARDCORE RULE: FATAL — INSTANT DEATH'
                : `HARDCORE PENALTIES: ${formatHardcoreRadiationPenalties(character.accumulatedRadiation ?? 0)}`}
            </Text>
          )}
        </View>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row' }}>
            <TouchableOpacity testID={`character-action-move-up-${character.id}`} onPress={onMoveUp} disabled={!canMoveUp} style={{ padding: 4, opacity: canMoveUp ? 1 : 0.25 }} accessibilityRole="button" accessibilityLabel={`Move ${character.name} up`} accessibilityHint="Asks for confirmation before changing the character order">
              <Feather name="chevron-up" size={18} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID={`character-action-move-down-${character.id}`} onPress={onMoveDown} disabled={!canMoveDown} style={{ padding: 4, opacity: canMoveDown ? 1 : 0.25 }} accessibilityRole="button" accessibilityLabel={`Move ${character.name} down`} accessibilityHint="Asks for confirmation before changing the character order">
              <Feather name="chevron-down" size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity testID={`character-action-heal-${character.id}`} onPress={onResetHp} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={`Heal ${character.name}`} accessibilityHint="Asks for confirmation before restoring full HP">
            <Ionicons name="heart-circle" size={16} color={character.currentHp < character.maxHp ? colors.destructive : colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity testID={`character-action-backstory-${character.id}`} onPress={onBio} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={`Edit ${character.name} backstory`}>
            <Feather name="book-open" size={16} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity testID={`character-action-storage-${character.id}`} onPress={onToggleStorage} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={character.inStorage ? `Return ${character.name} from storage` : `Store ${character.name}`} accessibilityHint="Asks for confirmation before changing storage status">
            <Ionicons name={character.inStorage ? 'file-tray-full' : 'archive-outline'} size={16} color={character.inStorage ? colors.primary : colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity testID={`character-action-copy-${character.id}`} onPress={onClone} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={`Copy ${character.name}`} accessibilityHint="Asks for confirmation before creating a copy">
            <Feather name="copy" size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity testID={`character-action-delete-${character.id}`} onPress={onDelete} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={`Delete ${character.name}`} accessibilityHint="Asks for confirmation before permanently removing this character">
            <Feather name="trash-2" size={16} color={colors.destructive} />
          </TouchableOpacity>
        </View>
      </View>
      {/* Chosen traits */}
      {(character.traits?.length ?? 0) > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {character.traits!.map(tid => {
            const trait = getTraitById(tid);
            if (!trait) return null;
            return (
              <View key={tid} style={{ paddingHorizontal: 8, paddingVertical: 3, backgroundColor: colors.primary + '1a', borderRadius: 4, borderWidth: 1, borderColor: colors.primary + '55' }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>{trait.name}</Text>
              </View>
            );
          })}
        </View>
      )}
      {getCharacterPerkReminders(character.perks).length > 0 && (
        <View style={{ backgroundColor: colors.primary + '12', borderRadius: 7, borderWidth: 1, borderColor: colors.primary + '44', padding: 8, gap: 3 }}>
          <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>PERK REMINDERS</Text>
          {getCharacterPerkReminders(character.perks).map((reminder, index) => (
            <Text key={`${character.id}-perk-reminder-${index}`} style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
              • {reminder}
            </Text>
          ))}
        </View>
      )}
      {/* SPECIAL row — chem-boosted stats render green (may exceed racial max) */}
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {SPECIAL_ROW.map(([key, label]) => {
          const delta = effSpecial[key] - character.special[key];
          const color = delta > 0 ? colors.success : delta < 0 ? colors.destructive : colors.foreground;
          return (
            <View key={key} style={{ flex: 1, alignItems: 'center', paddingVertical: 4, borderRadius: 4, backgroundColor: colors.secondary, borderWidth: 1, borderColor: delta !== 0 ? color + '88' : colors.border }}>
              <Text style={{ fontSize: 8, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{label}</Text>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color }}>{effSpecial[key]}</Text>
            </View>
          );
        })}
      </View>
      {conditionModifiers.active.length > 0 && (
        <View style={{ backgroundColor: colors.destructive + '14', borderRadius: 8, borderWidth: 1, borderColor: colors.destructive + '44', padding: 8, gap: 2 }}>
          {conditionModifiers.active.map(condition => (
            <Text key={condition.id} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.destructive }}>
              {condition.name} — {condition.description}
            </Text>
          ))}
        </View>
      )}
      {/* Active chem effects — shown like injuries, in green */}
      {activeEffects.length > 0 && (
        <View style={{ backgroundColor: colors.success + '14', borderRadius: 8, borderWidth: 1, borderColor: colors.success + '44', padding: 8, gap: 2 }}>
          {activeEffects.map(e => {
            const bits: string[] = [];
            for (const [k, v] of Object.entries(e.statMods ?? {})) if (v) bits.push(`${k.slice(0, 3).toUpperCase()} ${(v as number) > 0 ? '+' : ''}${v}`);
            if (e.acMod) bits.push(`AC ${e.acMod > 0 ? '+' : ''}${e.acMod}`);
            if (e.drMod) bits.push(`DR ${e.drMod > 0 ? '+' : ''}${e.drMod}%`);
            if (e.apMod) bits.push(`AP ${e.apMod > 0 ? '+' : ''}${e.apMod}`);
            if (e.sequenceMod) bits.push(`SEQ ${e.sequenceMod > 0 ? '+' : ''}${e.sequenceMod}`);
            return (
              <Text key={e.id} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.success }}>
                ⚗ {e.poisonType ? poisonEffectName(e.poisonType, e.poisonCount) : e.name}{bits.length ? ` — ${bits.join(', ')}` : ''}
              </Text>
            );
          })}
        </View>
      )}
      {/* Injury effect notes on the sheet */}
      {injuryEffects.notes.length > 0 && (
        <View style={{ backgroundColor: colors.destructive + '14', borderRadius: 8, borderWidth: 1, borderColor: colors.destructive + '44', padding: 8, gap: 2 }}>
          {injuryEffects.notes.map((n, i) => (
            <Text key={i} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.destructive }}>✚ {n}</Text>
          ))}
        </View>
      )}
      <HPBar current={character.currentHp} max={character.maxHp} height={4} showText={false} />
    </TouchableOpacity>
    {repairablePremadeWeaponIds.length > 0 && (
      <TouchableOpacity
        testID={`legacy-premade-repair-open-${character.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Review possible old premade gear repair for ${character.name}`}
        onPress={onRepairPremadeGear}
        style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: colors.destructive + '88', backgroundColor: colors.destructive + '14' }}
      >
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 0.5 }}>REVIEW LEGACY PREMADE GEAR REPAIR</Text>
      </TouchableOpacity>
    )}
    </View>
  );
}

// ─── Characters Screen ────────────────────────────────────────────────────────
export default function CharactersScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const mobileWebLandscape = useMobileWebLandscape();
  const {
    characters, addCharacter, updateCharacter, deleteCharacter, cloneCharacter, moveCharacter, healCharacter,
    campaignElapsedMinutes,
    allWeapons, allArmor, ammoWeightProfiles, customTools, useCustomToolForAutomaticSuccess, customPerks, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    restorePremadeWeaponCondition, customRaces,
  } = useApp();
  const { completeAction: completeCharacterTourAction } = useAppTour();
  const multiplayer = useMultiplayer();
  const connectedAsPlayer = multiplayer.role === 'player';
  const [editingChar, setEditingChar] = useState<Character | null>(null);
  const [playerCreatingCharacter, setPlayerCreatingCharacter] = useState(false);
  const [playerPortraitCleared, setPlayerPortraitCleared] = useState(false);
  const [playerSpriteCleared, setPlayerSpriteCleared] = useState(false);
  const [editingVehicleCharacter, setEditingVehicleCharacter] = useState<Character | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [showPremades, setShowPremades] = useState(false);
  const [bioChar, setBioChar] = useState<Character | null>(null);
  const [showStorage, setShowStorage] = useState(false);
  const [healAllPrompt, setHealAllPrompt] = useState<'radiation' | 'confirm' | null>(null);
  const [healAllIncludesRadiation, setHealAllIncludesRadiation] = useState(false);
  const [statusCleanupPrompt, setStatusCleanupPrompt] = useState<'injuries' | 'confirm' | null>(null);
  const [statusCleanupHealsInjuries, setStatusCleanupHealsInjuries] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Character | null>(null);
  const [pendingCharacterAction, setPendingCharacterAction] = useState<PendingCharacterAction | null>(null);
  const [premadeRepairCharacter, setPremadeRepairCharacter] = useState<Character | null>(null);
  const [premadeRepairPickerVisible, setPremadeRepairPickerVisible] = useState(false);
  const [premadeRepairWeaponId, setPremadeRepairWeaponId] = useState<string | null>(null);
  const [vehicleRepairCharacter, setVehicleRepairCharacter] = useState<Character | null>(null);
  const [skillCheckSession, setSkillCheckSession] = useState<{
    characterId: string;
  } | null>(null);
  const buildSkillCheckProfiles = (character: Character): CharacterSkillCheckProfile[] => {
    const race = getCharacterRaceDefinition(character) ?? RACES[0];
    const tagRules = calculateTagSkillRules(character.traits, undefined, character.perks);
    const sheet = resolveArmorAwareSheet({
      special: character.special,
      skills: character.skills,
      taggedSkills: [...character.taggedSkills, ...tagRules.freeTagSkills],
      traits: character.traits,
      perks: character.perks,
      conditions: character.conditions,
      addictions: character.addictions,
      effects: character.effects,
      raceBounds: { min: race.specialMin, max: race.specialMax },
      raceDefinition: race,
      racialNaturalArmorClass: race.naturalACBonus,
      naturalArmorClass: character.naturalProtection?.armorClass,
      manualDerivedStats: character.manualDerivedStats,
      usesDerivedArmorClass: character.usesDerivedArmorClass,
      nightPersonPeriod: character.nightPersonPeriod,
      tempAC: character.tempAC,
      radiationResistance: character.radiationResistance,
      gasResistance: character.gasResistance,
      wearingGasMask: character.wearingGasMask,
      poisonResistance: character.poisonResistance,
      electricityResistance: character.electricityResistance,
      accumulatedRadiation: character.accumulatedRadiation,
      hardcoreRadiationRules,
      raceId: character.race,
      mutantGhoulRadiationRules,
      ghoulRadiationHealingOption,
      equippedBodyArmorId: character.equippedBodyArmorId,
      equippedHelmetId: character.equippedHelmetId,
      armorConditionStates: character.armorConditionStates,
      allArmor,
    });
    const equippedArmor = allArmor.filter(armor =>
      armor.id === character.equippedBodyArmorId || armor.id === character.equippedHelmetId);
    const equippedWeapon = allWeapons.find(weapon => weapon.id === character.equippedWeaponId);
    const customPerkEffects = computeCustomPerkEffects(character, customPerks, {
      weapon: equippedWeapon,
      armor: equippedArmor,
      mode: null,
    });
    const toolProfiles = [...BUILT_IN_TOOLS, ...customTools];

    return ALL_SKILLS.map(skill => {
      const savedSkill = character.skills[skill] ?? 0;
      const buildModifier = Math.floor((sheet.effectiveSkills[skill] ?? 0) - savedSkill);
      const injuryPenalty = computeInjurySkillPenalty(character, skill);
      const { bonus: carriedToolBonus, details: carriedToolDetails } =
        getCarriedToolSkillCheckModifier(character, skill, toolProfiles);
      const customPerkBonus = customPerkEffects.skillBonuses[skill] ?? 0;
      const customPerkBonusDetails = customPerkEffects.skillBonusContributions
        .filter(contribution => contribution.skill === skill)
        .map(contribution => ({ perkName: contribution.perkName, bonus: contribution.value }));
      return {
        skill,
        savedSkill,
        buildModifier,
        injuryPenalty,
        carriedToolBonus,
        carriedToolDetails,
        customPerkBonus,
        customPerkBonusDetails,
        target: calculateSkillCheckTarget(
          sheet.effectiveSkills[skill] ?? 0,
          injuryPenalty,
          carriedToolBonus,
          customPerkBonus,
        ),
      };
    });
  };
  const skillCheckCharacter = skillCheckSession
    ? characters.find(character => character.id === skillCheckSession.characterId)
    : undefined;
  const skillCheckProfiles = skillCheckCharacter ? buildSkillCheckProfiles(skillCheckCharacter) : [];
  const repairMechanics = useMemo(() => characters
    .filter(character => !character.inStorage && !character.vehicle && !character.combatDevice)
    .map(character => {
      const race = getCharacterRaceDefinition(character) ?? RACES[0];
      const tagRules = calculateTagSkillRules(character.traits, undefined, character.perks);
      const sheet = resolveArmorAwareSheet({
        special: character.special,
        skills: character.skills,
        taggedSkills: [...character.taggedSkills, ...tagRules.freeTagSkills],
        traits: character.traits,
        perks: character.perks,
        conditions: character.conditions,
        addictions: character.addictions,
        effects: character.effects,
        raceBounds: { min: race.specialMin, max: race.specialMax },
        raceDefinition: race,
        racialNaturalArmorClass: race.naturalACBonus,
        naturalArmorClass: character.naturalProtection?.armorClass,
        manualDerivedStats: character.manualDerivedStats,
        usesDerivedArmorClass: character.usesDerivedArmorClass,
        nightPersonPeriod: character.nightPersonPeriod,
        tempAC: character.tempAC,
        radiationResistance: character.radiationResistance,
        gasResistance: character.gasResistance,
        wearingGasMask: character.wearingGasMask,
        poisonResistance: character.poisonResistance,
        electricityResistance: character.electricityResistance,
        accumulatedRadiation: character.accumulatedRadiation,
        hardcoreRadiationRules,
        raceId: character.race,
        mutantGhoulRadiationRules,
        ghoulRadiationHealingOption,
        equippedBodyArmorId: character.equippedBodyArmorId,
        equippedHelmetId: character.equippedHelmetId,
        armorConditionStates: character.armorConditionStates,
        allArmor,
      });
      const wornArmor = allArmor.filter(armor =>
        armor.id === character.equippedBodyArmorId || armor.id === character.equippedHelmetId);
      const contextualSkillBonus = computeCustomPerkEffects(character, customPerks, {
        weapon: allWeapons.find(weapon => weapon.id === character.equippedWeaponId),
        armor: wornArmor,
      }).skillBonuses.repair ?? 0;
      const carriedToolSkills = applyCarriedToolSkillBonuses(character, sheet.effectiveSkills, customTools);
      return {
        id: character.id,
        name: character.name,
        repairSkill: Math.max(0, Math.min(100, Math.floor((carriedToolSkills.repair ?? 0) + contextualSkillBonus))),
        inventoryItems: character.inventoryItems,
      };
    }), [
      characters, allWeapons, allArmor, customTools, customPerks,
      hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    ]);
  const premadeRepairCandidateWeaponIds = premadeRepairCharacter
    ? getLegacyPremadeRepairCandidateWeaponIds(premadeRepairCharacter, PREMADE_WEAPON_IDS)
    : [];

  const matchesSearch = (c: Character) => !search || c.name.toLowerCase().includes(search.toLowerCase());
  const active = characters.filter(c => !c.inStorage && !c.combatDevice && matchesSearch(c));
  const stored = characters.filter(c => c.inStorage && !c.combatDevice && matchesSearch(c));
  const activeSections = createCharacterListSections(active);
  const storedSections = createCharacterListSections(stored);

  const toggleStorage = (c: Character) => {
    updateCharacter({ ...c, inStorage: !c.inStorage });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const resetHp = (c: Character) => {
    if (isHealingBlocked(c)) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    healCharacter(c.id, c.maxHp);
    updateCharacter({ ...c, currentHp: c.maxHp, isKnockedOut: false, knockOutRoundsLeft: 0 });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const askForCharacterAction = (action: CharacterCardAction, character: Character) => {
    setPendingCharacterAction({ action, characterId: character.id });
  };

  const pendingActionCharacter = pendingCharacterAction
    ? characters.find(character => character.id === pendingCharacterAction.characterId)
    : undefined;
  const pendingActionDetails = pendingCharacterAction && pendingActionCharacter
    ? (() => {
        const name = pendingActionCharacter.name;
        switch (pendingCharacterAction.action) {
          case 'heal':
            return {
              title: 'Heal Character?',
              message: `Restore ${name} to full HP and clear unconsciousness?`,
              confirmLabel: 'HEAL',
            };
          case 'storage':
            return pendingActionCharacter.inStorage
              ? {
                  title: 'Return Character?',
                  message: `Move ${name} from the storage chest back to the active character list?`,
                  confirmLabel: 'RETURN',
                }
              : {
                  title: 'Store Character?',
                  message: `Find ${name} in the storage chest below.`,
                  confirmLabel: 'STORE',
                };
          case 'copy':
            return {
              title: 'Copy Character?',
              message: `Create a copy of ${name} with the same stats and equipment?`,
              confirmLabel: 'COPY',
            };
          case 'moveUp':
            return {
              title: 'Move Character Up?',
              message: `Move ${name} one position up in the list?`,
              confirmLabel: 'MOVE UP',
            };
          case 'moveDown':
            return {
              title: 'Move Character Down?',
              message: `Move ${name} one position down in the list?`,
              confirmLabel: 'MOVE DOWN',
            };
        }
      })()
    : null;

  const confirmCharacterAction = () => {
    if (!pendingCharacterAction || !pendingActionCharacter) {
      setPendingCharacterAction(null);
      return;
    }

    const character = pendingActionCharacter;
    switch (pendingCharacterAction.action) {
      case 'heal':
        resetHp(character);
        break;
      case 'storage':
        toggleStorage(character);
        break;
      case 'copy':
        cloneCharacter(character.id);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case 'moveUp':
      case 'moveDown': {
        const visibleCharacters = getCharacterListSectionMembers(
          character.inStorage ? stored : active,
          character,
        );
        const index = visibleCharacters.findIndex(item => item.id === character.id);
        const step = pendingCharacterAction.action === 'moveUp' ? -1 : 1;
        const neighbor = visibleCharacters[index + step];
        if (neighbor) {
          moveCharacter(character.id, neighbor.id);
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
        break;
      }
    }
    setPendingCharacterAction(null);
  };

  const resetAllHp = (healRadiation: boolean) => {
    characters.filter(c => !c.inStorage && !c.vehicle).forEach(c => {
      const resetHp = !isHealingBlocked(c) && (c.currentHp !== c.maxHp || c.isKnockedOut);
      const resetRad = healRadiation && (c.accumulatedRadiation ?? 0) > 0;
      if (!resetHp && !resetRad) return;

      const updated = { ...c };
      if (resetHp) {
        updated.currentHp = c.maxHp;
        updated.isKnockedOut = false;
        updated.knockOutRoundsLeft = 0;
      }
      if (resetRad) updated.accumulatedRadiation = 0;
      updateCharacter(updated);
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const chooseHealAllRadiation = (healRadiation: boolean) => {
    setHealAllIncludesRadiation(healRadiation);
    setHealAllPrompt('confirm');
  };

  const openStatusCleanupPrompt = () => {
    setStatusCleanupHealsInjuries(false);
    setStatusCleanupPrompt('injuries');
  };

  const chooseStatusCleanupInjuries = (healInjuries: boolean) => {
    setStatusCleanupHealsInjuries(healInjuries);
    setStatusCleanupPrompt('confirm');
  };

  const removeAllStatusEffects = () => {
    const cleanedCharacters = clearTemporaryEffectsFromActiveCharacters(characters, statusCleanupHealsInjuries);
    cleanedCharacters.forEach((character, index) => {
      if (character !== characters[index]) updateCharacter(character);
    });
    setStatusCleanupPrompt(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handlePickPremade = (p: PremadeCharacter) => {
    addCharacter(createCharacterFromPremade(p, genId()));
    setShowPremades(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleSave = (c: Character) => {
    if (characters.find(existing => existing.id === c.id)) updateCharacter(c);
    else addCharacter(c);
    setShowForm(false);
    setEditingChar(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handlePlayerCharacterSave = async (edited: Character) => {
    const assigned = multiplayer.assignedCharacter;
    const original = editingChar;
    const creating = playerCreatingCharacter;
    if (!original || (creating ? !!assigned : !assigned || original.id !== assigned.id)) return;
    const characterId = original.id;
    const { fields } = diffPlayerCharacterEdit(original, edited);
    try {
      const appearance: {
        portraitAssetId?: string | null;
        boardImageAssetId?: string | null;
        boardModelAssetId?: string | null;
        boardAppearance?: Omit<Partial<NonNullable<Character['boardAppearance']>>, 'imageDataUri' | 'modelDataUri'>;
        fo3Appearance?: Character['fo3Appearance'] | null;
      } = {};
      if (playerPortraitCleared) {
        appearance.portraitAssetId = null;
      } else if (edited.portrait !== original.portrait) {
        appearance.portraitAssetId = edited.portrait
          ? await multiplayer.uploadAppearanceImage(characterId, edited.portrait)
          : assigned?.hasPortrait ? null : undefined;
      }
      const oldSprite = original.boardAppearance?.imageDataUri;
      const newSprite = edited.boardAppearance?.imageDataUri;
      if (playerSpriteCleared) {
        appearance.boardImageAssetId = null;
      } else if (newSprite !== oldSprite) {
        appearance.boardImageAssetId = newSprite
          ? await multiplayer.uploadAppearanceImage(characterId, newSprite)
          : assigned?.hasBoardImage ? null : undefined;
      }
      const oldModel = original.boardAppearance?.modelDataUri;
      const newModel = edited.boardAppearance?.modelDataUri;
      if (newModel !== oldModel) {
        appearance.boardModelAssetId = newModel
          ? await multiplayer.uploadAppearanceAsset(characterId, newModel)
          : null;
      }
      const { imageDataUri: _imageDataUri, modelDataUri: _modelDataUri, ...originalBoardMeta } = original.boardAppearance ?? {};
      const { imageDataUri: _editedImage, modelDataUri: _editedModel, ...editedBoardMeta } = edited.boardAppearance ?? {};
      if (JSON.stringify(editedBoardMeta) !== JSON.stringify(originalBoardMeta)) {
        appearance.boardAppearance = editedBoardMeta;
      }
      if (JSON.stringify(edited.fo3Appearance ?? null) !== JSON.stringify(original.fo3Appearance ?? null)) {
        appearance.fo3Appearance = edited.fo3Appearance ?? null;
      }
      await multiplayer.submitPlayerCharacterEdit({
        characterId,
        ...(creating ? { create: true as const } : {}),
        ...fields,
        ...appearance,
      });
      setShowForm(false);
      setEditingChar(null);
      setPlayerCreatingCharacter(false);
    } catch (cause) {
      if (typeof window !== 'undefined') void pipBoyDialog.alert('', cause instanceof Error ? cause.message : 'Could not send your sheet edits.');
    }
  };

  const renderCharacterCard = (item: Character, visibleCharacters: Character[]) => {
    const index = visibleCharacters.findIndex(character => character.id === item.id);
    if (item.vehicle) {
      const vehicle = item.vehicle;
      const performance = resolveVehiclePerformance(vehicle);
      const structure = performance.systems.find(system => system.kind === 'structure') ?? performance.systems[0];
      return (
        <TouchableOpacity
          testID={`vehicle-character-card-${item.vehicle.id}`}
          key={item.id}
          activeOpacity={0.92}
          onPress={() => setEditingVehicleCharacter(item)}
          accessibilityRole="button"
          accessibilityLabel={`Edit vehicle ${item.name}`}
          style={{ padding: 13, gap: 9, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {item.portrait
              ? <Image source={{ uri: item.portrait }} style={{ width: 52, height: 42, borderRadius: 6, backgroundColor: colors.secondary }} />
              : <View style={{ width: 52, height: 42, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }}><Feather name="truck" size={22} color={colors.primary} /></View>}
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{item.name}</Text>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                VEHICLE · AC {vehicle.armorClass} · STRUCTURE {structure?.currentHp ?? item.currentHp}/{structure?.maxHp ?? item.maxHp}
              </Text>
            </View>
            {item.inStorage && <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>STORED</Text>}
          </View>
          {performance.systems.map(system => (
            <View key={system.id} style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ flex: 1, color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{system.name}</Text>
                <Text testID={`vehicle-character-system-status-${item.vehicle!.id}-${system.id}`} style={{ color: vehicleSystemStatus(system) === 'operational' ? colors.mutedForeground : colors.destructive, fontSize: 10, fontFamily: 'Inter_700Bold' }}>
                  {system.currentHp}/{system.maxHp} HP · {vehicleSystemStatus(system).toUpperCase()}
                </Text>
              </View>
              {!!vehicleSystemEffectDescription(system) && (
                <Text style={{ color: colors.destructive, fontSize: 9, fontFamily: 'Inter_400Regular' }}>
                  {vehicleSystemEffectDescription(system)}
                </Text>
              )}
            </View>
          ))}
          <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>
            {vehiclePerformanceSummary(vehicle)}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}><Text>Normal DR:</Text> {performance.damageResistance.normal}%</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}><Text>Laser DR:</Text> {performance.damageResistance.laser}%</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}><Text>Fire DR:</Text> {performance.damageResistance.fire}%</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}><Text>Plasma DR:</Text> {performance.damageResistance.plasma}%</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_400Regular' }}><Text>Explosive DR:</Text> {performance.damageResistance.explosion}%</Text>
          </View>
          {vehicleUpgradePlayNotes(vehicle).map((note, index) => (
            <Text key={`vehicle-note-${index}`} style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_600SemiBold' }}>{note}</Text>
          ))}
          {vehicle.mountedWeapons.map((mountedWeapon, weaponIndex) => (
            <Text key={`${item.id}-mounted-${weaponIndex}`} style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>
              <Text>Weapon:</Text> {mountedWeapon}
            </Text>
          ))}
          <TouchableOpacity
            testID={`vehicle-repair-open-${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Repair ${item.name}`}
            onPress={event => { event.stopPropagation(); setVehicleRepairCharacter(item); }}
            style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, paddingVertical: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '18' }}
          >
            <Feather name="tool" size={13} color={colors.primary} />
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.7 }}>REPAIR VEHICLE</Text>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 14, paddingTop: 3 }}>
            <TouchableOpacity onPress={event => { event.stopPropagation(); askForCharacterAction('storage', item); }} accessibilityRole="button" accessibilityLabel={`${item.inStorage ? 'Restore' : 'Store'} ${item.name}`}>
              <Feather name={item.inStorage ? 'corner-up-left' : 'archive'} size={16} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID={`vehicle-character-delete-${item.vehicle.id}`} onPress={event => { event.stopPropagation(); setDeleteTarget(item); }} accessibilityRole="button" accessibilityLabel={`Delete ${item.name}`}>
              <Feather name="trash-2" size={16} color={colors.destructive} />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      );
    }
    return (
      <CharacterCard
        key={item.id}
        character={item}
        campaignElapsedMinutes={campaignElapsedMinutes}
        allWeapons={allWeapons}
        allArmor={allArmor}
        onSkillRoll={() => setSkillCheckSession({ characterId: item.id })}
        repairablePremadeWeaponIds={getLegacyPremadeRepairCandidateWeaponIds(item, PREMADE_WEAPON_IDS)}
        onRepairPremadeGear={() => {
          setPremadeRepairCharacter(item);
          setPremadeRepairPickerVisible(true);
        }}
        hardcoreRadiationRules={hardcoreRadiationRules}
        mutantGhoulRadiationRules={mutantGhoulRadiationRules}
        ghoulRadiationHealingOption={ghoulRadiationHealingOption}
        onEdit={() => { setEditingChar(item); setShowForm(true); }}
        onBio={() => setBioChar(item)}
        onToggleStorage={() => askForCharacterAction('storage', item)}
        onResetHp={() => askForCharacterAction('heal', item)}
        onDelete={() => setDeleteTarget(item)}
        onClone={() => askForCharacterAction('copy', item)}
        onMoveUp={() => askForCharacterAction('moveUp', item)}
        onMoveDown={() => askForCharacterAction('moveDown', item)}
        canMoveUp={index > 0}
        canMoveDown={index >= 0 && index < visibleCharacters.length - 1}
      />
    );
  };
  const renderCharacterSectionHeader = (section: CharacterListSection) => (
    <View
      testID={`character-section-${section.key}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: 7, paddingBottom: 1 }}
    >
      <Text style={{
        color: colors.primary,
        fontSize: 10,
        fontFamily: 'Inter_700Bold',
        letterSpacing: 1.2,
        textTransform: 'uppercase',
      }}>
        {section.title}
      </Text>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
    </View>
  );

  if (connectedAsPlayer) {
    const openAssignedEditor = () => {
      const editable = multiplayer.assignedCharacter?.editableCharacter;
      if (!editable) return;
      const syncedArt = multiplayer.characterArtwork.find(item => item.id === editable.id)
        ?? multiplayer.syncedBoard?.characters.find(item => item.id === editable.id);
      setPlayerPortraitCleared(false);
      setPlayerSpriteCleared(false);
      setPlayerCreatingCharacter(false);
      setEditingChar({
        ...(editable as Character),
        ...(syncedArt ? {
          portrait: syncedArt.portrait ?? undefined,
          portraitFit: syncedArt.portraitFit ?? undefined,
          portraitOffset: syncedArt.portraitOffset ?? undefined,
          boardAppearance: syncedArt.boardAppearance ?? undefined,
        } : {}),
      });
      setShowForm(true);
    };
    const openPlayerCharacterCreator = () => {
      if (multiplayer.assignedCharacter) return;
      setPlayerPortraitCleared(false);
      setPlayerSpriteCleared(false);
      setPlayerCreatingCharacter(true);
      setEditingChar(makeDefaultCharacter());
      setShowForm(true);
    };
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <LiveCharactersRoster onEditOwn={openAssignedEditor} onCreateOwn={openPlayerCharacterCreator} />
        <CharacterFormModal
          visible={showForm}
          character={editingChar}
          onSave={handlePlayerCharacterSave}
          onClose={() => { setShowForm(false); setEditingChar(null); setPlayerCreatingCharacter(false); }}
          playerEditMode
          isPlayerCreate={playerCreatingCharacter}
          onPlayerPortraitCleared={() => setPlayerPortraitCleared(true)}
          onPlayerBoardImageCleared={() => setPlayerSpriteCleared(true)}
        />
      </View>
    );
  }

  return (
    <View testID="landscape-screen-characters" style={{ flex: 1, backgroundColor: colors.background, paddingTop: Platform.OS === 'web' ? (mobileWebLandscape ? 8 : 67) : 0 }}>
      {/* Header */}
      <View style={{ padding: mobileWebLandscape ? 8 : 16, gap: mobileWebLandscape ? 6 : 10 }}>
        <Text style={{ fontSize: mobileWebLandscape ? 18 : 22, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2, textAlign: 'center' }}>CHARACTERS</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary + '66' }} onPress={() => setShowPremades(true)}>
              <Feather name="users" size={14} color={colors.primary} />
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>PREMADE</Text>
            </TouchableOpacity>
            <AppTourTarget id="characters.newCharacter">
              <TouchableOpacity testID="open-character-editor" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.primary, borderRadius: colors.radius }} onPress={() => { setEditingChar(null); setShowForm(true); completeCharacterTourAction('character-form-opened'); }}>
                <Feather name="plus" size={14} color={colors.primaryForeground} />
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 1 }}>NEW CHARACTER</Text>
              </TouchableOpacity>
            </AppTourTarget>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, gap: 8 }}>
          <Feather name="search" size={16} color={colors.mutedForeground} />
          <TextInput style={{ flex: 1, paddingVertical: 8, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }} placeholder="Search…" placeholderTextColor={colors.mutedForeground} value={search} onChangeText={setSearch} />
          {search ? <TouchableOpacity onPress={() => setSearch('')}><Feather name="x" size={16} color={colors.mutedForeground} /></TouchableOpacity> : null}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: mobileWebLandscape ? 5 : 8 }}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Heal All Characters"
            testID="heal-all-characters"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '66' }}
            onPress={() => {
              setHealAllIncludesRadiation(false);
              setHealAllPrompt('radiation');
            }}
          >
            <Ionicons name="heart-circle" size={13} color={colors.destructive} />
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 0.3 }}>Heal All Characters</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Remove All Status Effects"
            testID="remove-all-status-effects"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive + '66' }}
            onPress={openStatusCleanupPrompt}
          >
            <Feather name="x-circle" size={13} color={colors.destructive} />
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 0.3 }}>Remove All Status Effects</Text>
          </TouchableOpacity>
        </View>
      </View>

      {active.length === 0 && stored.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 40 }}>
          <Feather name="users" size={52} color={colors.mutedForeground} />
          <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, textAlign: 'center' }}>{search ? 'No results' : 'No characters yet'}</Text>
          {!search && (
            <TouchableOpacity style={{ paddingHorizontal: 20, paddingVertical: 12, backgroundColor: colors.primary, borderRadius: colors.radius }} onPress={() => { setEditingChar(null); setShowForm(true); completeCharacterTourAction('character-form-opened'); }}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>Create First Character</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <SectionList
          sections={activeSections}
          keyExtractor={character => character.id}
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 80 }}
          renderSectionHeader={({ section }) => renderCharacterSectionHeader(section)}
          renderItem={({ item, section }) => renderCharacterCard(item, section.data)}
          ListFooterComponent={stored.length > 0 ? (
            <View style={{ marginTop: 18, gap: 10 }}>
              <TouchableOpacity testID="character-storage-toggle" onPress={() => setShowStorage(v => !v)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="file-tray-full" size={18} color={colors.primary} />
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>STORAGE ({stored.length})</Text>
                </View>
                <Feather name={showStorage ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
              {showStorage && storedSections.map(section => (
                <View key={section.key} style={{ gap: 9 }}>
                  {renderCharacterSectionHeader(section)}
                  {section.data.map(item => renderCharacterCard(item, section.data))}
                </View>
              ))}
            </View>
          ) : null}
        />
      )}

      <CharacterFormModal
        visible={showForm}
        character={editingChar}
        onSave={handleSave}
        onClose={() => { setShowForm(false); setEditingChar(null); }}
      />
      <VehicleFormModal
        visible={editingVehicleCharacter !== null}
        initial={editingVehicleCharacter?.vehicle ?? null}
        title="EDIT VEHICLE"
        weaponOptions={allWeapons}
        crewCandidates={characters.filter(character =>
          !character.inStorage && !character.vehicle && !character.combatDevice && character.id !== editingVehicleCharacter?.id)}
        initialCrew={editingVehicleCharacter?.vehicleCrew}
        onClose={() => setEditingVehicleCharacter(null)}
        onSave={(vehicle, crew) => {
          if (!editingVehicleCharacter) return;
          const performance = resolveVehiclePerformance(vehicle);
          const structure = performance.systems.find(system => system.kind === 'structure') ?? performance.systems[0];
          updateCharacter({
            ...editingVehicleCharacter,
            name: vehicle.name,
            portrait: vehicle.portrait,
            biography: vehicle.description,
            armorClass: vehicle.armorClass,
            maxHp: structure?.maxHp ?? editingVehicleCharacter.maxHp,
            currentHp: structure?.currentHp ?? editingVehicleCharacter.currentHp,
            naturalProtection: {
              ...(editingVehicleCharacter.naturalProtection ?? EMPTY_NATURAL_PROTECTION),
              armorClass: vehicle.armorClass,
              drNormal: performance.damageResistance.normal,
              drLaser: performance.damageResistance.laser,
              drFire: performance.damageResistance.fire,
              drPlasma: performance.damageResistance.plasma,
              drExplosion: performance.damageResistance.explosion,
            },
            manualDerivedStats: {
              ...editingVehicleCharacter.manualDerivedStats,
              armorClass: vehicle.armorClass,
              maxAP: 0,
              sequence: 0,
            },
            vehicle,
            vehicleCrew: crew,
          });
          setEditingVehicleCharacter(null);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }}
      />
      <VehicleRepairModal
        visible={vehicleRepairCharacter !== null}
        vehicle={vehicleRepairCharacter
          ? characters.find(character => character.id === vehicleRepairCharacter.id)?.vehicle ?? vehicleRepairCharacter.vehicle ?? null
          : null}
        mechanics={repairMechanics}
        customTools={customTools}
        onClose={() => setVehicleRepairCharacter(null)}
        onUseAutomaticSuccessTool={useCustomToolForAutomaticSuccess}
        onApply={updatedVehicle => {
          const current = vehicleRepairCharacter
            ? characters.find(character => character.id === vehicleRepairCharacter.id) ?? vehicleRepairCharacter
            : null;
          if (!current?.vehicle) return;
          updateCharacter({ ...current, vehicle: updatedVehicle });
        }}
      />
      <PremadePickerModal
        visible={showPremades}
        onClose={() => setShowPremades(false)}
        onPick={handlePickPremade}
      />
      <PremadeGearRepairPicker
        visible={premadeRepairPickerVisible}
        character={premadeRepairCharacter}
        candidateWeaponIds={premadeRepairCandidateWeaponIds}
        allWeapons={allWeapons}
        onClose={() => {
          setPremadeRepairPickerVisible(false);
          setPremadeRepairCharacter(null);
          setPremadeRepairWeaponId(null);
        }}
        onSelect={weaponId => {
          setPremadeRepairWeaponId(weaponId);
          setPremadeRepairPickerVisible(false);
        }}
      />
      <ConfirmModal
        visible={premadeRepairCharacter !== null && premadeRepairWeaponId !== null}
        title="RESTORE THIS PREMADE WEAPON?"
        message={`Only continue if ${premadeRepairCharacter?.name ?? 'this character'} is a premade and this weapon was marked broken by the old migration—not by combat wear. This sets only ${allWeapons.find(weapon => weapon.id === premadeRepairWeaponId)?.name ?? premadeRepairWeaponId ?? 'the selected weapon'} to pristine. Its ammo, armor, other weapons, and all other condition history stay unchanged.`}
        confirmLabel="RESTORE TO PRISTINE"
        cancelLabel="KEEP CONDITION"
        onCancel={() => {
          setPremadeRepairWeaponId(null);
          setPremadeRepairCharacter(null);
        }}
        onConfirm={() => {
          if (premadeRepairCharacter && premadeRepairWeaponId) {
            restorePremadeWeaponCondition(premadeRepairCharacter.id, premadeRepairWeaponId);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }
          setPremadeRepairWeaponId(null);
          setPremadeRepairCharacter(null);
        }}
      />

      {/* Card-level biography editor */}
      <BioEditorModal
        visible={bioChar !== null}
        name={bioChar?.name ?? ''}
        value={bioChar?.biography ?? ''}
        onClose={next => {
          if (bioChar) updateCharacter({ ...bioChar, biography: next });
          setBioChar(null);
        }}
      />

      <ConfirmModal
        visible={healAllPrompt === 'radiation'}
        title="Also Heal Radiation?"
        message="Should accumulated radiation also be cleared to 0 for all active characters?"
        confirmLabel="CLEAR RADIATION"
        cancelLabel="KEEP RADIATION"
        onCancel={() => chooseHealAllRadiation(false)}
        onConfirm={() => chooseHealAllRadiation(true)}
      />
      <ConfirmModal
        visible={healAllPrompt === 'confirm'}
        title="Are you sure?"
        message={healAllIncludesRadiation
          ? 'This will restore active characters to full HP where healing is allowed and clear their accumulated radiation. Characters in storage will not be changed.'
          : 'This will restore active characters to full HP where healing is allowed. Characters in storage will not be changed.'}
        confirmLabel="HEAL ALL"
        onCancel={() => setHealAllPrompt(null)}
        onConfirm={() => {
          resetAllHp(healAllIncludesRadiation);
          setHealAllPrompt(null);
        }}
      />
      <ConfirmModal
        visible={statusCleanupPrompt === 'injuries'}
        title="Also Heal Injuries?"
        message="Should injuries such as broken limbs also be healed? Their entries will be kept but marked inactive."
        confirmLabel="HEAL INJURIES"
        cancelLabel="KEEP INJURIES"
        testIDPrefix="status-cleanup-injuries"
        onCancel={() => chooseStatusCleanupInjuries(false)}
        onConfirm={() => chooseStatusCleanupInjuries(true)}
      />
      <ConfirmModal
        visible={statusCleanupPrompt === 'confirm'}
        title="Are you sure?"
        message={statusCleanupHealsInjuries
          ? 'This clears temporary effects and marks all injuries inactive for all active characters. Stored characters, HP, radiation, armor, and perk effects are unchanged.'
          : 'This clears temporary effects (poison, unconsciousness, drug effects, withdrawal, and ongoing hazards) from all active characters. Stored characters, HP, radiation, armor, and perk effects are unchanged.'}
        confirmLabel="REMOVE ALL EFFECTS"
        testIDPrefix="status-cleanup-confirm"
        onCancel={() => setStatusCleanupPrompt(null)}
        onConfirm={removeAllStatusEffects}
      />

      <ConfirmModal
        visible={pendingActionDetails !== null}
        title={pendingActionDetails?.title ?? ''}
        message={pendingActionDetails?.message ?? ''}
        confirmLabel={pendingActionDetails?.confirmLabel}
        confirmColor={colors.primary}
        testIDPrefix="character-action-confirmation"
        onCancel={() => setPendingCharacterAction(null)}
        onConfirm={confirmCharacterAction}
      />

      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete Character?"
        message={`Permanently remove ${deleteTarget?.name ?? 'this character'} from the campaign? This cannot be undone.`}
        confirmLabel="DELETE"
        testIDPrefix="character-delete-confirmation"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteCharacter(deleteTarget.id);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          }
          setDeleteTarget(null);
        }}
      />
      <CharacterSkillCheckModal
        visible={skillCheckSession !== null}
        characterName={skillCheckCharacter?.name ?? ''}
        profiles={skillCheckProfiles}
        onClose={() => setSkillCheckSession(null)}
      />
    </View>
  );
}
