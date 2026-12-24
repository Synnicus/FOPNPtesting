import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import type {
  Armor,
  Character,
  CharacterInventoryCategory,
  CharacterInventoryItem,
  CampaignRuleTag,
  CampaignCurrency,
  CustomConsumable,
  CustomToolProfile,
  Weapon,
} from '@/context/types';
import { SKILL_LABELS } from '@/context/types';
import type { AmmoType, AmmoWeightProfile } from '@/data/ammo';
import { ALCOHOL_CONSUMABLES, CHEMS } from '@/data/chems';
import { armorHits } from '@/data/armorCondition';
import {
  calculateInventoryWeight,
  equipCarriedArmor,
  getAmmoRoundWeight,
  getInventoryItemQuantity,
  normalizeCharacterInventory,
  setInventoryItemQuantity,
  unequipCarriedArmor,
  useCustomToolForAutomaticSuccess,
  type InventoryCatalog,
} from '@/data/inventory';
import { BUILT_IN_TOOLS, type ToolProfile } from '@/data/tools';
import { getCampaignRuleTagDisplayLabels } from '@/data/customRules';
import { currencyToCaps, formatCapsEquivalent, getCampaignCurrencies } from '@/data/currencies';

type PickerCategory = 'weapon' | CharacterInventoryCategory;

interface Props {
  character: Character;
  setCharacter: React.Dispatch<React.SetStateAction<Character>>;
  carryCapacity: number;
  weapons: readonly Weapon[];
  armor: readonly Armor[];
  campaignRuleTags: readonly CampaignRuleTag[];
  ammo: readonly AmmoType[];
  customConsumables: readonly CustomConsumable[];
  customTools: readonly CustomToolProfile[];
  ammoWeightProfiles: Readonly<Record<string, AmmoWeightProfile>>;
  ammoWeightEnabled: boolean;
  currencies?: readonly CampaignCurrency[];
  canAdjustCaps?: boolean;
  onCapsChange?: (characterId: string, change: number, reason?: string) => boolean;
  tradePartners?: readonly { id: string; name: string }[];
  onTradeWithPartyMember?: (characterId: string) => void;
}

function weightLabel(weight: number | undefined, ammoWeightEnabled = true): string {
  if (!ammoWeightEnabled && weight === undefined) return 'WEIGHT DISABLED';
  return weight === undefined ? 'WEIGHT NOT SET' : `${Number(weight.toFixed(2))} lb each`;
}

export function CharacterInventoryPanel({
  character,
  setCharacter,
  carryCapacity,
  weapons,
  armor,
  campaignRuleTags,
  ammo,
  customConsumables,
  customTools,
  ammoWeightProfiles,
  ammoWeightEnabled,
  currencies = [],
  canAdjustCaps = false,
  onCapsChange = () => false,
  tradePartners = [],
  onTradeWithPartyMember,
}: Props) {
  const colors = useColors();
  const [picker, setPicker] = useState<PickerCategory | null>(null);
  const [notice, setNotice] = useState('');
  const [capsAdjustment, setCapsAdjustment] = useState('1');
  const normalizedCharacter = useMemo(
    () => normalizeCharacterInventory(character),
    [character],
  );
  const tools: ToolProfile[] = useMemo(
    () => [...BUILT_IN_TOOLS, ...customTools],
    [customTools],
  );
  const currencyDefinitions = useMemo(() => getCampaignCurrencies(currencies), [currencies]);
  const catalog: InventoryCatalog = useMemo(() => ({
    weapons,
    armor,
    ammo,
    ammoWeightProfiles,
    ammoWeightEnabled,
    tools,
    consumables: [
      ...CHEMS.map(chem => ({ id: chem.id })),
      ...ALCOHOL_CONSUMABLES.map(item => ({ id: item.id })),
      ...customConsumables,
    ],
  }), [weapons, armor, ammo, ammoWeightProfiles, ammoWeightEnabled, tools, customConsumables]);
  const weight = calculateInventoryWeight(normalizedCharacter, catalog);
  const overweight = weight.totalWeight > carryCapacity;
  const rows = useMemo(() => {
    if (!picker) return [];
    if (picker === 'weapon') {
      return weapons.map(item => ({ id: item.id, name: item.name, detail: `${item.weight} lb` }));
    }
    if (picker === 'armor') {
      return armor.map(item => ({ id: item.id, name: item.name, detail: `${item.weight} lb · ${item.slot}` }));
    }
    if (picker === 'ammo') {
      return ammo.map(item => ({ id: item.id, name: item.name, detail: ammoWeightEnabled ? 'Add one round · box weight in Equipment > Ammo' : 'Add one round' }));
    }
    if (picker === 'tool') {
      return tools.map(item => ({
        id: item.id,
        name: item.name,
        detail: item.behavior?.kind === 'skillBonus'
          ? `${item.weight ?? 'Weight not listed'} lb · ${SKILL_LABELS[item.behavior.skill]} +${item.behavior.bonus}%`
          : item.behavior?.kind === 'automaticSuccess'
            ? `${item.weight ?? 'Weight not listed'} lb · ${item.behavior.usesPerItem === null ? 'Infinite' : `${item.behavior.usesPerItem} uses`} · ${SKILL_LABELS[item.behavior.skill]}`
            : item.weight === undefined ? 'Weight not listed' : `${item.weight} lb`,
      }));
    }
    if (picker === 'currency') {
      return currencyDefinitions
        .filter(item => item.id !== 'caps')
        .map(item => ({ id: item.id, name: item.name, detail: `${item.capsPerUnit} Caps each` }));
    }
    return [
      ...CHEMS.map(item => ({ id: item.id, name: item.name, detail: 'Chem · weight not listed' })),
      ...ALCOHOL_CONSUMABLES.map(item => ({ id: item.id, name: item.name, detail: 'Drink · weight not listed' })),
      ...customConsumables.map(item => ({ id: item.id, name: item.name, detail: 'Custom consumable · set weight below' })),
    ];
  }, [picker, weapons, armor, ammo, ammoWeightEnabled, customConsumables, tools, currencyDefinitions]);
  const getGearTagLabels = (item: Pick<Weapon | Armor, 'tags' | 'tagLabels'> | undefined) =>
    getCampaignRuleTagDisplayLabels(item?.tags, campaignRuleTags, item?.tagLabels);
  const catalogPriceFor = (item: CharacterInventoryItem): number | undefined => {
    if (item.category === 'armor') return armor.find(entry => entry.id === item.itemId)?.value;
    if (item.category === 'ammo') return ammo.find(entry => entry.id === item.itemId)?.value;
    if (item.category === 'tool') return tools.find(entry => entry.id === item.itemId)?.value;
    if (item.category === 'currency') return currencyToCaps(1, item.itemId, currencyDefinitions) ?? undefined;
    return CHEMS.find(entry => entry.id === item.itemId)?.value
      ?? ALCOHOL_CONSUMABLES.find(entry => entry.id === item.itemId)?.value
      ?? customConsumables.find(entry => entry.id === item.itemId)?.value;
  };

  const knownWeightFor = (category: CharacterInventoryCategory, itemId: string) => {
    if (category === 'ammo') return 0;
    if (category === 'currency') return 0;
    const saved = normalizedCharacter.inventoryItems?.find(item => item.category === category && item.itemId === itemId);
    if (saved?.weightPerUnit !== undefined) return saved.weightPerUnit;
    if (category === 'armor') return armor.find(item => item.id === itemId)?.weight;
    if (category === 'tool') return tools.find(item => item.id === itemId)?.weight;
    return undefined;
  };

  const canCarryAdditionalWeight = (additionalWeight: number | undefined) =>
    additionalWeight === undefined || weight.totalWeight + additionalWeight <= carryCapacity;

  const showCapacityNotice = () => {
    setNotice(`This would exceed the ${carryCapacity} lb carry capacity.`);
  };

  const addWeapon = (weaponId: string) => {
    const weapon = weapons.find(item => item.id === weaponId);
    if (!canCarryAdditionalWeight(weapon?.weight)) {
      showCapacityNotice();
      return;
    }
    const counts = normalizedCharacter.inventoryWeaponCounts ?? {};
    setCharacter({
      ...normalizedCharacter,
      inventoryWeaponIds: [...new Set([...(normalizedCharacter.inventoryWeaponIds ?? []), weaponId])],
      inventoryWeaponCounts: {
        ...counts,
        [weaponId]: (counts[weaponId] ?? 1) + (counts[weaponId] ? 1 : 0),
      },
    });
    setNotice('');
  };

  const removeWeapon = (weaponId: string) => {
    const counts = normalizedCharacter.inventoryWeaponCounts ?? {};
    const currentCount = counts[weaponId] ?? 1;
    if (currentCount > 1) {
      setCharacter({
        ...normalizedCharacter,
        inventoryWeaponCounts: { ...counts, [weaponId]: currentCount - 1 },
      });
      return;
    }
    const nextCounts = { ...counts };
    delete nextCounts[weaponId];
    const nextPriceOverrides = { ...(normalizedCharacter.inventoryWeaponPriceOverrides ?? {}) };
    delete nextPriceOverrides[weaponId];
    setCharacter({
      ...normalizedCharacter,
      inventoryWeaponIds: (normalizedCharacter.inventoryWeaponIds ?? []).filter(id => id !== weaponId),
      inventoryWeaponCounts: nextCounts,
      inventoryWeaponPriceOverrides: nextPriceOverrides,
      leftHandWeaponId: normalizedCharacter.leftHandWeaponId === weaponId ? undefined : normalizedCharacter.leftHandWeaponId,
      rightHandWeaponId: normalizedCharacter.rightHandWeaponId === weaponId ? undefined : normalizedCharacter.rightHandWeaponId,
      equippedWeaponId: normalizedCharacter.equippedWeaponId === weaponId
        ? (normalizedCharacter.rightHandWeaponId === weaponId
          ? normalizedCharacter.leftHandWeaponId
          : normalizedCharacter.rightHandWeaponId)
        : normalizedCharacter.equippedWeaponId,
    });
  };

  const addStackItem = (category: CharacterInventoryCategory, itemId: string) => {
    const unitWeight = knownWeightFor(category, itemId);
    const ammoStack = category === 'ammo'
      ? normalizedCharacter.inventoryItems?.find(item => item.category === 'ammo' && item.itemId === itemId)
      : undefined;
    const ammoWeight = category === 'ammo' && ammoWeightEnabled
      ? getAmmoRoundWeight(
        ammoStack ?? { category: 'ammo', itemId, quantity: 1 },
        ammoWeightProfiles[itemId],
        ammo.find(entry => entry.id === itemId),
      )
      : category === 'ammo' ? 0 : undefined;
    if (!canCarryAdditionalWeight(category === 'ammo' ? ammoWeight : unitWeight)) {
      showCapacityNotice();
      return;
    }
    const current = getInventoryItemQuantity(normalizedCharacter.inventoryItems, category, itemId);
    const customTool = category === 'tool' ? customTools.find(tool => tool.id === itemId) : undefined;
    const usesPerItem = customTool?.behavior.kind === 'automaticSuccess'
      ? customTool.behavior.usesPerItem
      : null;
    const currentToolStack = category === 'tool'
      ? normalizedCharacter.inventoryItems?.find(item => item.category === 'tool' && item.itemId === itemId)
      : undefined;
    const defaultPatch: Partial<CharacterInventoryItem> = typeof usesPerItem === 'number'
        ? { toolUsesRemaining: (currentToolStack?.toolUsesRemaining ?? current * usesPerItem) + usesPerItem }
        : {};
    const inventoryItems = setInventoryItemQuantity(
      normalizedCharacter.inventoryItems,
      category,
      itemId,
      current + 1,
      defaultPatch,
    );
    setCharacter({
      ...normalizedCharacter,
      inventoryItems,
      ...(category === 'armor' && itemId === normalizedCharacter.equippedBodyArmorId
        ? {}
        : {}),
    });
    setNotice('');
  };

  const changeQuantity = (
    item: CharacterInventoryItem,
    delta: number,
  ) => {
    const nextQuantity = Math.max(0, item.quantity + delta);
    if (delta > 0) {
      const unitWeight = item.category === 'ammo'
        ? ammoWeightEnabled ? getAmmoRoundWeight(item, ammoWeightProfiles[item.itemId], ammo.find(entry => entry.id === item.itemId)) : 0
        : knownWeightFor(item.category, item.itemId);
      const addedWeight = unitWeight === undefined ? undefined : unitWeight * delta;
      if (!canCarryAdditionalWeight(addedWeight)) {
        showCapacityNotice();
        return;
      }
    }
    const toolProfile = item.category === 'tool' ? tools.find(tool => tool.id === item.itemId) : undefined;
    const usesPerItem = toolProfile?.behavior?.kind === 'automaticSuccess'
      ? toolProfile.behavior.usesPerItem
      : null;
    const currentToolUses = typeof usesPerItem === 'number'
      ? item.toolUsesRemaining ?? item.quantity * usesPerItem
      : undefined;
    const nextToolUses = typeof usesPerItem === 'number'
      ? Math.max(0, Math.min(nextQuantity * usesPerItem, currentToolUses! + delta * usesPerItem))
      : undefined;
    const inventoryItems = setInventoryItemQuantity(
      normalizedCharacter.inventoryItems,
      item.category,
      item.itemId,
      nextQuantity,
      typeof nextToolUses === 'number' && nextQuantity > 0
        ? { toolUsesRemaining: nextToolUses }
        : {},
    );
    const removesWornMask = item.category === 'tool'
      && item.itemId === 'gas_mask'
      && nextQuantity === 0
      && normalizedCharacter.wearingGasMask;
    setCharacter({
      ...normalizedCharacter,
      inventoryItems,
      ...(removesWornMask ? { wearingGasMask: false } : {}),
    });
    setNotice('');
  };

  const updateStack = (item: CharacterInventoryItem, patch: Partial<CharacterInventoryItem>) => {
    const inventoryItems = (normalizedCharacter.inventoryItems ?? []).map(existing =>
      existing.category === item.category && existing.itemId === item.itemId
        ? { ...existing, ...patch }
        : existing);
    setCharacter({ ...normalizedCharacter, inventoryItems });
  };

  const selectPickerItem = (itemId: string) => {
    if (picker === 'weapon') addWeapon(itemId);
    else if (picker) addStackItem(picker, itemId);
    setPicker(null);
  };

  const weaponCounts = normalizedCharacter.inventoryWeaponCounts ?? {};
  const inventoryWeapons = (normalizedCharacter.inventoryWeaponIds ?? [])
    .map(id => weapons.find(item => item.id === id))
    .filter((item): item is Weapon => !!item);
  const inventoryItems = normalizedCharacter.inventoryItems ?? [];
  const getItemName = (item: CharacterInventoryItem) => {
    if (item.category === 'armor') return armor.find(entry => entry.id === item.itemId)?.name ?? item.itemId;
    if (item.category === 'ammo') return ammo.find(entry => entry.id === item.itemId)?.name ?? item.itemId;
    if (item.category === 'tool') return tools.find(entry => entry.id === item.itemId)?.name ?? item.itemId;
    if (item.category === 'currency') return currencyDefinitions.find(entry => entry.id === item.itemId)?.name ?? item.itemId;
    return CHEMS.find(entry => entry.id === item.itemId)?.name
      ?? ALCOHOL_CONSUMABLES.find(entry => entry.id === item.itemId)?.name
      ?? customConsumables.find(entry => entry.id === item.itemId)?.name
      ?? item.itemId;
  };
  const useTool = (item: CharacterInventoryItem) => {
    const tool = customTools.find(candidate => candidate.id === item.itemId);
    if (!tool || tool.behavior.kind !== 'automaticSuccess') return;
    const inventoryItems = useCustomToolForAutomaticSuccess(normalizedCharacter.inventoryItems, tool);
    if (!inventoryItems) {
      setNotice('No uses remain for this tool.');
      return;
    }
    setCharacter({ ...normalizedCharacter, inventoryItems });
    setNotice(`Automatic ${SKILL_LABELS[tool.behavior.skill]} success applied using ${tool.name}.`);
  };
  const getItemWeight = (item: CharacterInventoryItem) => {
    if (item.category === 'ammo') return ammoWeightEnabled
      ? getAmmoRoundWeight(item, ammoWeightProfiles[item.itemId], ammo.find(entry => entry.id === item.itemId))
      : undefined;
    return knownWeightFor(item.category, item.itemId);
  };
  const sectionButtonStyle = (disabled = false) => ({
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: disabled ? colors.border : colors.primary,
    opacity: disabled ? 0.45 : 1,
  });
  return (
    <View style={{ gap: 12 }}>
      {tradePartners.length ? (
        <View style={{ padding: 12, borderWidth: 1, borderColor: colors.primary + '66', borderRadius: colors.radius, backgroundColor: colors.secondary, gap: 8 }}>
          <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>
            TRADE WITH PARTY MEMBER
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {tradePartners.map(partner => (
              <TouchableOpacity
                key={partner.id}
                testID={`inventory-trade-${partner.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Trade with ${partner.name}`}
                onPress={() => onTradeWithPartyMember?.(partner.id)}
                style={{ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.primary, borderRadius: 6, backgroundColor: colors.card }}
              >
                <Feather name="repeat" size={13} color={colors.primary} />
                <Text numberOfLines={1} style={{ maxWidth: 130, color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>{partner.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
      <View style={{
        padding: 14,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: colors.primary + '66',
        backgroundColor: colors.card,
        gap: 4,
      }}>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>
          CAPS BALANCE
        </Text>
        <Text
          testID="inventory-caps-balance"
          style={{ fontSize: 19, fontFamily: 'Inter_700Bold', color: colors.primary }}
        >
          {(character.caps ?? 0).toLocaleString()} CAPS
        </Text>
      </View>
      {canAdjustCaps ? (
        <View style={{ padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.secondary, gap: 8 }}>
          <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>
            GM CAPS ADJUSTMENT
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <TextInput
              testID="inventory-caps-adjustment-amount"
              value={capsAdjustment}
              onChangeText={setCapsAdjustment}
              keyboardType="number-pad"
              placeholder="Amount"
              placeholderTextColor={colors.mutedForeground}
              style={{ minWidth: 90, flex: 1, padding: 8, borderRadius: 5, borderWidth: 1, borderColor: colors.border, color: colors.foreground }}
            />
            <TouchableOpacity
              testID="inventory-caps-award"
              accessibilityRole="button"
              onPress={() => {
                const amount = Number(capsAdjustment);
                if (!Number.isSafeInteger(amount) || amount < 1 || !onCapsChange(character.id, amount, 'Character sheet adjustment')) {
                  setNotice('Enter a valid amount and ensure the balance stays within range.');
                  return;
                }
                setNotice('');
              }}
              style={sectionButtonStyle()}
            >
              <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>AWARD CAPS</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="inventory-caps-deduct"
              accessibilityRole="button"
              onPress={() => {
                const amount = Number(capsAdjustment);
                if (!Number.isSafeInteger(amount) || amount < 1 || !onCapsChange(character.id, -amount, 'Character sheet adjustment')) {
                  setNotice('Enter a valid amount that does not exceed the current balance.');
                  return;
                }
                setNotice('');
              }}
              style={sectionButtonStyle()}
            >
              <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>DEDUCT CAPS</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      <View style={{
        padding: 14,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: overweight ? colors.destructive : colors.primary + '66',
        backgroundColor: colors.secondary,
        gap: 4,
      }}>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>
          TOTAL CARRY WEIGHT
        </Text>
        <Text
          testID="inventory-total-weight"
          style={{ fontSize: 19, fontFamily: 'Inter_700Bold', color: overweight ? colors.destructive : colors.primary }}
        >
          {Number(weight.totalWeight.toFixed(2))} lb / {carryCapacity} lb
        </Text>
        <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
          {weight.unknownWeightCount
            ? `${weight.unknownWeightCount} item type(s) have no weight set; their weight is not included.`
            : 'All carried items have a weight.'}
        </Text>
        {overweight && (
          <Text style={{ fontSize: 10, color: colors.destructive, fontFamily: 'Inter_700Bold' }}>
            Over carry capacity
          </Text>
        )}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {([
          ['weapon', 'WEAPON'],
          ['armor', 'ARMOR'],
          ['ammo', 'AMMO'],
          ['tool', 'TOOL'],
          ['consumable', 'SUPPLY'],
          ['currency', 'CURRENCY'],
        ] as const).map(([category, label]) => (
          <TouchableOpacity
            key={category}
            testID={`inventory-add-${category}`}
            accessibilityRole="button"
            style={sectionButtonStyle()}
            onPress={() => { setNotice(''); setPicker(category); }}
          >
            <Feather name="plus" size={12} color={colors.primary} />
            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {notice ? <Text style={{ fontSize: 10, color: colors.destructive }}>{notice}</Text> : null}

      <InventorySection title={`WEAPONS · ${inventoryWeapons.reduce((total, item) => total + (weaponCounts[item.id] ?? 1), 0)}`}>
        {inventoryWeapons.length === 0
          ? <EmptyInventoryText />
          : inventoryWeapons.map(weapon => {
            const count = weaponCounts[weapon.id] ?? 1;
            const weaponTagLabels = getGearTagLabels(weapon);
            const equipped = normalizedCharacter.leftHandWeaponId === weapon.id
              || normalizedCharacter.rightHandWeaponId === weapon.id;
            return (
              <InventoryRow key={weapon.id} title={`${weapon.name}${count > 1 ? ` × ${count}` : ''}`} subtitle={`${weapon.weight} lb each · ${Number((weapon.weight * count).toFixed(2))} lb total${equipped ? ' · EQUIPPED' : ''}${weaponTagLabels.length ? ` · TAGS: ${weaponTagLabels.join(', ')}` : ''}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold' }}>Price (Caps)</Text>
                  <TextInput
                    testID={`inventory-weapon-price-${weapon.id}`}
                    accessibilityLabel={`Price (Caps) for ${weapon.name}`}
                    keyboardType="number-pad"
                    value={String(normalizedCharacter.inventoryWeaponPriceOverrides?.[weapon.id] ?? weapon.value ?? 0)}
                    onChangeText={text => {
                      const value = Number(text);
                      if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) return;
                      setCharacter(current => ({
                        ...current,
                        inventoryWeaponPriceOverrides: {
                          ...(current.inventoryWeaponPriceOverrides ?? {}),
                          [weapon.id]: value,
                        },
                      }));
                    }}
                    style={{ width: 70, paddingHorizontal: 7, paddingVertical: 5, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, color: colors.foreground, backgroundColor: colors.secondary, fontSize: 10 }}
                  />
                </View>
                <QuantityControl
                  colors={colors}
                  onMinus={() => removeWeapon(weapon.id)}
                  onPlus={() => addWeapon(weapon.id)}
                />
              </InventoryRow>
            );
          })}
      </InventorySection>

      {(['armor', 'ammo', 'tool', 'consumable', 'currency'] as const).map(category => {
        const categoryItems = inventoryItems.filter(item => item.category === category);
        return (
          <InventorySection
            key={category}
            title={`${category === 'ammo' ? 'AMMUNITION' : category === 'tool' ? 'TOOLS' : category === 'consumable' ? 'CONSUMABLES' : category === 'currency' ? 'CURRENCIES' : 'ARMOR'} · ${categoryItems.reduce((total, item) => total + item.quantity, 0)}`}
          >
            {categoryItems.length === 0
              ? <EmptyInventoryText />
              : categoryItems.map(item => {
                const unitWeight = getItemWeight(item);
                const worn = item.category === 'armor'
                  ? item.itemId === normalizedCharacter.equippedBodyArmorId || item.itemId === normalizedCharacter.equippedHelmetId
                  : item.category === 'tool' && item.itemId === 'gas_mask' && normalizedCharacter.wearingGasMask;
                const minimumQuantity = worn ? 1 : 0;
                const totalWeight = unitWeight === undefined ? undefined : unitWeight * item.quantity;
                const capValue = item.category === 'currency'
                  ? currencyToCaps(item.quantity, item.itemId, currencyDefinitions)
                  : null;
                const customTool = item.category === 'tool'
                  ? customTools.find(tool => tool.id === item.itemId)
                  : undefined;
                const armorItem = item.category === 'armor'
                  ? armor.find(entry => entry.id === item.itemId)
                  : undefined;
                const armorIsEquipped = armorItem?.slot === 'body'
                  ? normalizedCharacter.equippedBodyArmorId === armorItem.id
                  : armorItem?.slot === 'helmet'
                    ? normalizedCharacter.equippedHelmetId === armorItem.id
                    : false;
                const armorHitsTaken = armorItem
                  ? armorHits(normalizedCharacter.armorConditionStates, armorItem.id)
                  : 0;
                const armorConditionPercent = Math.max(0, 100 - armorHitsTaken * 2);
                const armorTagLabels = getGearTagLabels(armorItem);
                const catalogPrice = catalogPriceFor(item);
                const currentPrice = item.priceCapsOverride ?? catalogPrice ?? 0;
                const finiteUses = customTool?.behavior.kind === 'automaticSuccess'
                  && customTool.behavior.usesPerItem !== null
                  ? item.toolUsesRemaining ?? item.quantity * customTool.behavior.usesPerItem
                  : undefined;
                return (
                  <InventoryRow
                    key={`${item.category}:${item.itemId}`}
                    title={`${getItemName(item)}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`}
                    subtitle={`${item.category === 'currency'
                      ? (capValue === null ? 'Currency value unavailable' : `≈ ${formatCapsEquivalent(capValue)}`)
                      : `${weightLabel(unitWeight, ammoWeightEnabled || item.category !== 'ammo')}${totalWeight === undefined ? '' : ` · ${Number(totalWeight.toFixed(2))} lb total`}`}${worn && !armorItem ? ' · WORN' : ''}${customTool?.behavior.kind === 'automaticSuccess' ? ` · ${finiteUses === undefined ? '∞' : finiteUses} USES LEFT` : ''}${armorTagLabels.length ? ` · TAGS: ${armorTagLabels.join(', ')}` : ''}`}
                    detail={(
                      <View style={{ gap: 5 }}>
                        {armorItem ? (
                          <Text style={{ fontSize: 9, color: colors.mutedForeground }}>
                            <Text>CONDITION</Text>{` ${armorConditionPercent}% · ${armorHitsTaken}/50 `}
                            <Text>HITS</Text>
                            {armorIsEquipped ? <> · <Text>WORN</Text></> : null}
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ fontSize: 8, color: colors.mutedForeground, fontFamily: 'Inter_700Bold' }}>Price (Caps)</Text>
                          <TextInput
                            testID={`inventory-price-${item.category}-${item.itemId}`}
                            accessibilityLabel={`Price (Caps) for ${getItemName(item)}`}
                            keyboardType="number-pad"
                            value={String(currentPrice)}
                            onChangeText={text => {
                              const value = Number(text);
                              if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) return;
                              updateStack(item, { priceCapsOverride: value });
                            }}
                            style={{ width: 78, paddingHorizontal: 7, paddingVertical: 5, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, color: colors.foreground, backgroundColor: colors.secondary, fontSize: 10 }}
                          />
                          {item.priceCapsOverride !== undefined ? (
                            <TouchableOpacity
                              accessibilityRole="button"
                              accessibilityLabel={`Use catalog price for ${getItemName(item)}`}
                              onPress={() => updateStack(item, { priceCapsOverride: undefined })}
                              style={{ padding: 5 }}
                            >
                              <Feather name="rotate-ccw" size={12} color={colors.mutedForeground} />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>
                    )}
                  >
                    {armorItem && (
                      <TouchableOpacity
                        testID={`inventory-armor-toggle-${armorItem.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={armorIsEquipped ? 'UNEQUIP' : 'EQUIP'}
                        onPress={() => setCharacter(current => {
                          const currentlyWorn = armorItem.slot === 'body'
                            ? current.equippedBodyArmorId === armorItem.id
                            : current.equippedHelmetId === armorItem.id;
                          return currentlyWorn
                            ? unequipCarriedArmor(current, armorItem.slot)
                            : equipCarriedArmor(current, armorItem);
                        })}
                        style={{
                          minHeight: 34,
                          justifyContent: 'center',
                          paddingHorizontal: 8,
                          borderRadius: 5,
                          borderWidth: 1,
                          borderColor: armorIsEquipped ? colors.border : colors.primary,
                        }}
                      >
                        <Text style={{ fontSize: 8, fontFamily: 'Inter_700Bold', color: armorIsEquipped ? colors.mutedForeground : colors.primary }}>
                          {armorIsEquipped ? 'UNEQUIP' : 'EQUIP'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {customTool?.behavior.kind === 'automaticSuccess' && (
                      <TouchableOpacity
                        testID={`inventory-tool-use-${item.itemId}`}
                        accessibilityRole="button"
                        onPress={() => useTool(item)}
                        style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 5, borderWidth: 1, borderColor: colors.primary }}
                      >
                        <Text style={{ fontSize: 8, fontFamily: 'Inter_700Bold', color: colors.primary }}>USE · {SKILL_LABELS[customTool.behavior.skill].toUpperCase()}</Text>
                      </TouchableOpacity>
                    )}
                    <QuantityControl
                      colors={colors}
                      onMinus={() => changeQuantity(item, -1)}
                      onPlus={() => changeQuantity(item, 1)}
                      minusDisabled={item.quantity <= minimumQuantity}
                    />
                  </InventoryRow>
                );
              })}
          </InventorySection>
        );
      })}

      {inventoryItems.filter(item => item.category === 'ammo').map(item => {
        const profile = ammoWeightProfiles[item.itemId];
        const roundWeight = ammoWeightEnabled
          ? getAmmoRoundWeight(item, profile, ammo.find(entry => entry.id === item.itemId))
          : undefined;
        const totalWeight = roundWeight === undefined ? undefined : roundWeight * item.quantity;
        return (
          <View
            key={`ammo-box:${item.itemId}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: 10,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: colors.radius,
              backgroundColor: colors.card,
            }}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                {getItemName(item).toUpperCase()} · {item.quantity} ROUNDS
              </Text>
              {ammoWeightEnabled ? (
                <Text style={{ fontSize: 9, color: colors.mutedForeground }}>
                  {roundWeight === undefined
                    ? 'Set box weight in Equipment > Ammo.'
                    : `${Number(roundWeight.toFixed(4))} lb per round · ${Number(totalWeight!.toFixed(2))} lb total`}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity
              testID={`inventory-add-ammo-box-${item.itemId}`}
              accessibilityRole="button"
              accessibilityLabel={`Add a box of ${getItemName(item)}`}
              onPress={() => {
                const roundsPerBox = profile?.roundsPerBox ?? ammo.find(entry => entry.id === item.itemId)?.volume;
                if (!roundsPerBox || roundsPerBox < 1) {
                  setNotice('The ammunition box quantity is not configured in Equipment > Ammo.');
                  return;
                }
                changeQuantity(item, roundsPerBox);
              }}
              style={sectionButtonStyle(!(profile?.roundsPerBox ?? ammo.find(entry => entry.id === item.itemId)?.volume))}
            >
              <Feather name="plus" size={11} color={colors.primary} />
              <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>BOX</Text>
            </TouchableOpacity>
          </View>
        );
      })}

      {inventoryItems.filter(item => item.category !== 'ammo' && getItemWeight(item) === undefined).map(item => (
        <View
          key={`weight-config:${item.category}:${item.itemId}`}
          style={{ padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.card, gap: 6 }}
        >
          <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>{getItemName(item).toUpperCase()} · WEIGHT NOT IN MANUAL</Text>
          <TextInput
            testID={`inventory-item-weight-${item.category}-${item.itemId}`}
            value={item.weightPerUnit === undefined ? '' : String(item.weightPerUnit)}
            onChangeText={value => updateStack(item, { weightPerUnit: parseNonNegative(value) })}
            placeholder="Pounds per item"
            keyboardType="decimal-pad"
            placeholderTextColor={colors.mutedForeground}
            style={{ padding: 8, borderRadius: 5, borderWidth: 1, borderColor: colors.border, color: colors.foreground }}
          />
        </View>
      ))}

      <Modal visible={picker !== null} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.8)' }}>
          <View style={{ maxHeight: '80%', backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
            <View style={{ padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>
                ADD {picker === 'weapon' ? 'WEAPON' : picker?.toUpperCase()}
              </Text>
              <TouchableOpacity onPress={() => setPicker(null)} accessibilityLabel="Close inventory picker">
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 10, gap: 6 }}>
              {rows.map(item => {
                const estimated = picker === 'weapon'
                  ? weapons.find(profile => profile.id === item.id)?.weight
                  : picker === 'armor'
                    ? armor.find(profile => profile.id === item.id)?.weight
                    : picker === 'tool'
                      ? BUILT_IN_TOOLS.find(profile => profile.id === item.id)?.weight
                      : picker === 'currency' ? 0
                      : undefined;
                const disabled = !canCarryAdditionalWeight(estimated);
                const tagItem = picker === 'weapon'
                  ? weapons.find(profile => profile.id === item.id)
                  : picker === 'armor'
                    ? armor.find(profile => profile.id === item.id)
                    : undefined;
                const tagLabels = getGearTagLabels(tagItem);
                return (
                  <TouchableOpacity
                    key={item.id}
                    testID={`inventory-select-${picker}-${item.id}`}
                    accessibilityRole="button"
                    disabled={disabled}
                    onPress={() => selectPickerItem(item.id)}
                    style={{
                      padding: 10,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.secondary,
                      opacity: disabled ? 0.45 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{item.name}</Text>
                    <Text style={{ fontSize: 9, color: colors.mutedForeground, marginTop: 2 }}>
                      {disabled ? 'Exceeds carry capacity' : item.detail}
                    </Text>
                    {tagLabels.length > 0 && (
                      <Text style={{ fontSize: 9, color: colors.mutedForeground, marginTop: 2 }}>
                        TAGS: {tagLabels.join(', ')}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
              {rows.length === 0 && <Text style={{ padding: 12, color: colors.mutedForeground }}>No items available.</Text>}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function parseNonNegative(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function InventorySection({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ gap: 7 }}>
      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{title}</Text>
      {children}
    </View>
  );
}

function InventoryRow({
  title,
  subtitle,
  detail,
  children,
}: {
  title: string;
  subtitle: string;
  detail?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      padding: 9,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{title}</Text>
        <Text style={{ fontSize: 9, color: colors.mutedForeground }}>{subtitle}</Text>
        {detail}
      </View>
      {children}
    </View>
  );
}

function QuantityControl({
  colors,
  onMinus,
  onPlus,
  minusDisabled = false,
}: {
  colors: ReturnType<typeof useColors>;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Remove one"
        disabled={minusDisabled}
        onPress={onMinus}
        style={{ padding: 5, borderRadius: 5, borderWidth: 1, borderColor: colors.border, opacity: minusDisabled ? 0.4 : 1 }}
      >
        <Feather name="minus" size={12} color={colors.foreground} />
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Add one"
        onPress={onPlus}
        style={{ padding: 5, borderRadius: 5, borderWidth: 1, borderColor: colors.primary }}
      >
        <Feather name="plus" size={12} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function EmptyInventoryText() {
  const colors = useColors();
  return <Text style={{ fontSize: 10, color: colors.mutedForeground, fontStyle: 'italic' }}>None carried.</Text>;
}
