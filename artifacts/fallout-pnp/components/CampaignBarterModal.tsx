import React, { useMemo, useState } from 'react';
import { Image, Modal, ScrollView, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import type { BarterOfferItem, CampaignBarterSession, CampaignLootItemType, Character } from '@/context/types';
import { calculateBarterUnitPrice, effectiveBarterSkill, offerCapsValue, reconcileCapsDifference } from '@/data/barter';
import { currencyToCaps, formatCapsEquivalent, getCampaignCurrencies } from '@/data/currencies';
import { ALCOHOL_CONSUMABLES, CHEMS } from '@/data/chems';
import { BUILT_IN_TOOLS } from '@/data/tools';
import { useColors } from '@/hooks/useColors';

type InventoryLine = BarterOfferItem & { name: string; unitCaps: number };
type OfferSide = 'left' | 'right';

function characterLines(character: Character, app: ReturnType<typeof useApp>): InventoryLine[] {
  const lines: InventoryLine[] = [{ itemType: 'caps', itemId: 'caps', quantity: character.caps ?? 0, name: 'Bottle Caps', unitCaps: 1 }];
  const counts = character.inventoryWeaponCounts ?? {};
  for (const weaponId of new Set([...(character.inventoryWeaponIds ?? []), ...Object.keys(counts)])) {
    const total = counts[weaponId] ?? 1;
    const equipped = new Set([character.equippedWeaponId, character.leftHandWeaponId, character.rightHandWeaponId]).has(weaponId) ? 1 : 0;
    const weapon = app.allWeapons.find(item => item.id === weaponId);
    const conditionBoxes = character.weaponAmmoStates?.find(state => state.weaponId === weaponId)?.conditionBoxes ?? 10;
    if (weapon && total > equipped) lines.push({
      itemType: 'weapon',
      itemId: weaponId,
      quantity: total - equipped,
      conditionPercent: Math.max(0, Math.min(100, Math.round(conditionBoxes * 10))),
      name: weapon.name,
      unitCaps: 0,
    });
  }
  for (const item of character.inventoryItems ?? []) {
    if (item.quantity <= 0) continue;
    const itemType = item.category === 'currency' ? 'currency' : item.category;
    const name = item.category === 'armor' ? app.allArmor.find(value => value.id === item.itemId)?.name
      : item.category === 'ammo' ? app.allAmmo.find(value => value.id === item.itemId)?.name
        : item.category === 'tool' ? app.customTools.find(value => value.id === item.itemId)?.name
          ?? BUILT_IN_TOOLS.find(value => value.id === item.itemId)?.name
          : item.category === 'consumable' ? app.customConsumables.find(value => value.id === item.itemId)?.name
            ?? CHEMS.find(value => value.id === item.itemId)?.name
            ?? ALCOHOL_CONSUMABLES.find(value => value.id === item.itemId)?.name
            : getCampaignCurrencies(app.customCurrencies).find(value => value.id === item.itemId)?.name;
    const caps = item.category === 'currency' ? currencyToCaps(1, item.itemId, app.customCurrencies) ?? 0 : 0;
    const conditionPercent = item.category === 'armor'
      ? Math.max(0, Math.min(100, 100 - (character.armorConditionStates?.find(state => state.armorId === item.itemId)?.hitSegments ?? 0) * 2))
      : undefined;
    lines.push({ itemType, itemId: item.itemId, quantity: item.quantity, name: name ?? item.itemId, unitCaps: caps, ...(conditionPercent === undefined ? {} : { conditionPercent }) });
  }
  return lines.filter(line => line.quantity > 0);
}

function merchantLines(shop: ReturnType<typeof useApp>['merchantShops'][number], app: ReturnType<typeof useApp>): InventoryLine[] {
  const rows: InventoryLine[] = [
    { itemType: 'caps', itemId: 'caps', quantity: shop.capsReserve ?? 0, name: 'Bottle Caps', unitCaps: 1 },
  ];
  for (const [currencyId, quantity] of Object.entries(shop.currencyReserves ?? {})) {
    const name = getCampaignCurrencies(app.customCurrencies).find(currency => currency.id === currencyId)?.name ?? currencyId;
    rows.push({ itemType: 'currency', itemId: currencyId, quantity, name, unitCaps: currencyToCaps(1, currencyId) ?? 0 });
  }
  for (const stock of shop.stock) {
    rows.push({
      itemType: stock.itemType,
      itemId: stock.itemId,
      quantity: stock.quantity,
      conditionPercent: stock.conditionPercent ?? 100,
      name: stock.itemType === 'weapon' ? app.allWeapons.find(item => item.id === stock.itemId)?.name ?? stock.itemId
        : stock.itemType === 'armor' ? app.allArmor.find(item => item.id === stock.itemId)?.name ?? stock.itemId
          : stock.itemType === 'ammo' ? app.allAmmo.find(item => item.id === stock.itemId)?.name ?? stock.itemId
            : stock.itemType === 'tool' ? BUILT_IN_TOOLS.find(item => item.id === stock.itemId)?.name
              ?? app.customTools.find(item => item.id === stock.itemId)?.name ?? stock.itemId
              : stock.itemType === 'consumable' ? app.customConsumables.find(item => item.id === stock.itemId)?.name ?? stock.itemId
                : getCampaignCurrencies(app.customCurrencies).find(item => item.id === stock.itemId)?.name ?? stock.itemId,
      unitCaps: stock.itemType === 'currency'
        ? currencyToCaps(stock.price, stock.currencyId) ?? 0
        : currencyToCaps(stock.price, stock.currencyId) ?? 0,
    });
  }
  return rows.filter(line => line.quantity > 0);
}

function offerKey(item: BarterOfferItem): string {
  return `${item.itemType}\u0000${item.itemId}\u0000${item.conditionPercent ?? 100}`;
}

function changeOffer(offer: BarterOfferItem[], line: BarterOfferItem, delta: number): BarterOfferItem[] {
  const key = offerKey(line);
  const current = offer.find(item => offerKey(item) === key);
  const nextQuantity = (current?.quantity ?? 0) + delta;
  return nextQuantity <= 0
    ? offer.filter(item => offerKey(item) !== key)
    : current
      ? offer.map(item => offerKey(item) === key ? { ...item, quantity: nextQuantity } : item)
      : [...offer, { itemType: line.itemType, itemId: line.itemId, quantity: nextQuantity, conditionPercent: line.conditionPercent }];
}

export default function CampaignBarterModal() {
  const colors = useColors();
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const { width } = useWindowDimensions();
  const [notice, setNotice] = useState('');
  const session = multiplayer?.barterSession ?? null;
  const shop = session?.shopId ? app.merchantShops.find(item => item.id === session.shopId) : undefined;
  const leftCharacter = session ? app.characters.find(item => item.id === session.leftCharacterId) : undefined;
  const rightCharacter = session?.rightCharacterId ? app.characters.find(item => item.id === session.rightCharacterId) : undefined;
  const isMerchant = session?.kind === 'merchant';
  const leftLines = useMemo(() => leftCharacter ? characterLines(leftCharacter, app) : [], [leftCharacter, app]);
  const rightLines = useMemo(() => isMerchant && shop ? merchantLines(shop, app)
    : rightCharacter ? characterLines(rightCharacter, app) : [], [isMerchant, shop, rightCharacter, app]);
  if (!multiplayer || !session) return null;

  const ownCharacterId = multiplayer.role === 'player' ? multiplayer.assignedCharacter?.id : null;
  const leftEditable = multiplayer.role === 'host' && isMerchant || ownCharacterId === session.leftCharacterId;
  const rightEditable = multiplayer.role === 'host' && isMerchant || ownCharacterId === session.rightCharacterId;
  const leftSkill = effectiveBarterSkill(leftCharacter);
  const rightSkill = isMerchant ? shop?.barterSkill ?? 0 : effectiveBarterSkill(rightCharacter);
  const currencies = getCampaignCurrencies(app.customCurrencies);
  const unitCapsValue = (side: OfferSide, item: BarterOfferItem): number => {
    if (item.itemType === 'caps') return 1;
    if (item.itemType === 'currency') return currencyToCaps(1, item.itemId, app.customCurrencies) ?? 0;
    if (!isMerchant || !shop) return 0;
    const stock = shop.stock.find(row => row.itemType === item.itemType && row.itemId === item.itemId);
    if (!stock) return 0;
    const baseCaps = currencyToCaps(stock.price, stock.currencyId, app.customCurrencies) ?? 0;
    const condition = item.conditionPercent ?? stock.conditionPercent ?? 100;
    return side === 'left'
      ? calculateBarterUnitPrice(baseCaps, rightSkill, leftSkill, condition)
      : calculateBarterUnitPrice(baseCaps, leftSkill, rightSkill, condition);
  };
  const leftValue = offerCapsValue(session.leftOffer, currencies, item => unitCapsValue('left', item));
  const rightValue = offerCapsValue(session.rightOffer, currencies, item => unitCapsValue('right', item));
  const leftWallet: Record<string, number> = {
    caps: leftCharacter?.caps ?? 0,
    ...Object.fromEntries((leftCharacter?.inventoryItems ?? [])
      .filter(item => item.category === 'currency').map(item => [item.itemId, item.quantity])),
  };
  const rightWallet: Record<string, number> = isMerchant
    ? { caps: shop?.capsReserve ?? 0, ...(shop?.currencyReserves ?? {}) }
    : {
      caps: rightCharacter?.caps ?? 0,
      ...Object.fromEntries((rightCharacter?.inventoryItems ?? [])
        .filter(item => item.category === 'currency').map(item => [item.itemId, item.quantity])),
    };
  const reconciliation = reconcileCapsDifference({
    leftValue,
    rightValue,
    leftWallet,
    rightWallet,
    currencies,
  });
  const canReconcile = reconciliation.debtor === 'left' ? leftEditable
    : reconciliation.debtor === 'right' ? rightEditable
      : false;
  const applySession = (next: CampaignBarterSession) => {
    setNotice('');
    void multiplayer.updateBarterSession(next).catch(error => {
      setNotice(error instanceof Error ? error.message : 'Trade update could not be sent.');
    });
  };
  const editOffer = (side: OfferSide, line: InventoryLine, delta: number) => {
    const offerKeyName = side === 'left' ? 'leftOffer' : 'rightOffer';
    const currentOffer = session[offerKeyName];
    const existing = currentOffer.find(item => offerKey(item) === offerKey(line))?.quantity ?? 0;
    const available = (side === 'left' ? leftLines : rightLines)
      .filter(item => offerKey(item) === offerKey(line))
      .reduce((sum, item) => sum + item.quantity, 0);
    if (delta > 0 && existing >= available) return;
    const nextOffer = changeOffer(currentOffer, line, delta);
    applySession({
      ...session,
      [offerKeyName]: nextOffer,
      leftAccepted: false,
      rightAccepted: false,
    });
  };
  const reconcile = () => {
    if (!reconciliation.debtor || reconciliation.currencyQuantity < 1) {
      setNotice('No available Caps or currency reserve can balance this offer.');
      return;
    }
    const side = reconciliation.debtor;
    const itemType: CampaignLootItemType = reconciliation.currencyId === 'caps' ? 'caps' : 'currency';
    const item = { itemType, itemId: reconciliation.currencyId, quantity: reconciliation.currencyQuantity };
    applySession({
      ...session,
      [side === 'left' ? 'leftOffer' : 'rightOffer']: changeOffer(session[side === 'left' ? 'leftOffer' : 'rightOffer'], item, reconciliation.currencyQuantity),
      leftAccepted: false,
      rightAccepted: false,
    });
  };
  const itemsFor = (side: OfferSide) => side === 'left' ? leftLines : rightLines;
  const offeredFor = (side: OfferSide, line: InventoryLine) =>
    session[side === 'left' ? 'leftOffer' : 'rightOffer']
      .find(item => offerKey(item) === offerKey(line))?.quantity ?? 0;
  const columnWidth = width < 780 ? Math.max(280, width - 48) : Math.max(250, (width - 90) / 3);
  const cardStyle = { width: columnWidth, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.card, gap: 8 } as const;
  const totalLabel = (value: number) => formatCapsEquivalent(Math.round(value));
  const column = (title: string, side: OfferSide, lines: InventoryLine[], editable: boolean) => (
    <View style={cardStyle}>
      <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>{title}</Text>
      {side === 'left' && leftCharacter?.portrait
        ? <Image source={{ uri: leftCharacter.portrait }} style={{ width: 42, height: 42, borderRadius: 21 }} />
        : side === 'right' && isMerchant && shop?.portraitDataUri
          ? <Image source={{ uri: shop.portraitDataUri }} style={{ width: 42, height: 42, borderRadius: 21 }} />
          : null}
      {lines.map((line, index) => {
        const offered = offeredFor(side, line);
        const rowPrice = unitCapsValue(side, line);
        return (
          <View key={`${line.itemType}-${line.itemId}-${line.conditionPercent}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 9, fontFamily: 'Inter_600SemiBold' }}>{line.name}</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>
                {line.quantity} available · {rowPrice > 0 ? `${totalLabel(rowPrice)} each` : 'no listed value'}
                {line.conditionPercent !== undefined ? ` · ${line.conditionPercent}% condition` : ''}
              </Text>
            </View>
            <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>{offered || ''}</Text>
            {editable ? (
              <TouchableOpacity
                testID={`barter-add-${side}-${line.itemType}-${line.itemId}`}
                accessibilityRole="button"
                accessibilityLabel={`Offer one ${line.name}`}
                disabled={offered >= line.quantity}
                onPress={() => editOffer(side, line, 1)}
                style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: offered >= line.quantity ? colors.border : colors.primary, borderRadius: 5, opacity: offered >= line.quantity ? 0.4 : 1 }}
              >
                <Feather name="plus" size={14} color={colors.primary} />
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
      {!lines.length ? <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>No tradeable inventory.</Text> : null}
    </View>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => multiplayer.closeBarterSession()}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 12, backgroundColor: '#000B' }}>
        <View testID="campaign-barter-modal" style={{ maxHeight: '94%', borderWidth: 1, borderColor: colors.primary, borderRadius: 10, backgroundColor: colors.background, padding: 14, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {isMerchant && shop?.portraitDataUri ? <Image source={{ uri: shop.portraitDataUri }} style={{ width: 40, height: 40, borderRadius: 20 }} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>
                {isMerchant ? `BARTER · ${shop?.name ?? 'MERCHANT'}` : 'TRADE WITH PARTY MEMBER'}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                {isMerchant ? `${shop?.ownerName ? `${shop.ownerName} · ` : ''}Barter ${rightSkill} vs ${leftCharacter?.name ?? 'PC'} ${leftSkill}` : `${leftCharacter?.name ?? 'Party member'} ↔ ${rightCharacter?.name ?? 'Party member'}`}
              </Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close barter" onPress={() => multiplayer.closeBarterSession()} style={{ minWidth: 38, minHeight: 38, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="x" size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
          <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingBottom: 4 }} showsHorizontalScrollIndicator>
            {column(`${leftCharacter?.name ?? 'PLAYER'} INVENTORY`, 'left', leftLines, leftEditable)}
            <View style={[cardStyle, { borderColor: colors.primary + '88' }]}>
              <Text style={{ color: colors.primary, fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>OFFER TRAY</Text>
              {(['left', 'right'] as const).map(side => {
                const offer = session[side === 'left' ? 'leftOffer' : 'rightOffer'];
                const editable = side === 'left' ? leftEditable : rightEditable;
                return (
                  <View key={side} style={{ gap: 4 }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 8, fontFamily: 'Inter_700Bold' }}>
                      {side === 'left' ? leftCharacter?.name ?? 'PLAYER' : isMerchant ? shop?.name ?? 'MERCHANT' : rightCharacter?.name ?? 'PARTY MEMBER'}
                    </Text>
                    {offer.map((item, index) => {
                      const line = itemsFor(side).find(entry => offerKey(entry) === offerKey(item));
                      return (
                        <View key={`${offerKey(item)}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ flex: 1, color: colors.foreground, fontSize: 8 }} numberOfLines={1}>
                            {item.quantity} × {line?.name ?? item.itemId}
                          </Text>
                          {editable ? (
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove one ${line?.name ?? item.itemId}`} onPress={() => line && editOffer(side, line, -1)} style={{ minWidth: 30, minHeight: 30, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 4 }}>
                              <Feather name="minus" size={12} color={colors.primary} />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                );
              })}
              <View style={{ paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border, gap: 4 }}>
                <Text style={{ color: colors.foreground, fontSize: 9 }}>Offer values: {totalLabel(leftValue)} ↔ {totalLabel(rightValue)}</Text>
                <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>
                  {Math.round(leftValue - rightValue) === 0 ? 'BALANCED' : `${Math.abs(Math.round(leftValue - rightValue))} CAPS DIFFERENCE`}
                </Text>
                {reconciliation.debtor && reconciliation.currencyQuantity > 0 && canReconcile ? (
                  <TouchableOpacity testID="barter-reconcile-caps" accessibilityRole="button" onPress={reconcile} style={{ minHeight: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 5 }}>
                    <Text style={{ color: colors.primary, fontSize: 8, fontFamily: 'Inter_700Bold' }}>
                      RECONCILE WITH {reconciliation.currencyId.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
            {column(`${isMerchant ? shop?.name ?? 'MERCHANT' : rightCharacter?.name ?? 'PARTY MEMBER'} INVENTORY`, 'right', rightLines, rightEditable)}
          </ScrollView>
          {notice ? <Text style={{ color: colors.destructive, fontSize: 9 }}>{notice}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 9 }}>
              {session.leftAccepted ? 'First side accepted' : 'Waiting for first side'}
              {' · '}
              {session.rightAccepted ? 'Second side accepted' : 'Waiting for second side'}
            </Text>
            {leftEditable || rightEditable ? (
              <TouchableOpacity
                testID="barter-accept"
                accessibilityRole="button"
                onPress={() => void multiplayer.acceptBarterSession().catch(error => setNotice(error instanceof Error ? error.message : 'Could not accept trade.'))}
                style={{ minHeight: 40, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 6, backgroundColor: colors.secondary }}
              >
                <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Inter_700Bold' }}>
                  {multiplayer.role === 'host' && isMerchant ? 'GM APPROVE / COMPLETE' : 'ACCEPT OFFER'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              testID="barter-cancel"
              accessibilityRole="button"
              onPress={() => multiplayer.closeBarterSession()}
              style={{ minHeight: 40, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 6 }}
            >
              <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>CANCEL</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
