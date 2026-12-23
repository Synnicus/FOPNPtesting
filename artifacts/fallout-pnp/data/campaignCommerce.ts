import type {
  BarterOfferItem,
  CampaignBarterSession,
  CampaignMerchantShop,
  CampaignMerchantStock,
  Character,
  CharacterInventoryCategory,
} from '../context/types.ts';
import type { CampaignLootCatalog } from './campaignLoot.ts';
import { getCampaignCurrencies } from './currencies.ts';
import { changeCharacterCaps } from './campaignCaps.ts';
import { getInventoryItemQuantity, setInventoryItemQuantity } from './inventory.ts';

const MAX_SHOPS = 100;
const MAX_STOCK_ROWS = 500;

export function normalizeCampaignMerchantShops(
  value: unknown,
  catalog: CampaignLootCatalog,
): CampaignMerchantShop[] {
  if (!Array.isArray(value)) return [];
  const currencies = getCampaignCurrencies(catalog.currencies.filter(currency => currency.id !== 'caps'));
  const currencyIds = new Set(currencies.map(currency => currency.id));
  const result: CampaignMerchantShop[] = [];
  const shopIds = new Set<string>();
  for (const raw of value.slice(0, MAX_SHOPS)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const shop = raw as Partial<CampaignMerchantShop>;
    const id = typeof shop.id === 'string' ? shop.id.trim().slice(0, 128) : '';
    const name = typeof shop.name === 'string' ? shop.name.trim().slice(0, 120) : '';
    if (!id || !name || shopIds.has(id)) continue;
    shopIds.add(id);
    const stockIds = new Set<string>();
    const stock: CampaignMerchantStock[] = [];
    for (const item of (Array.isArray(shop.stock) ? shop.stock : []).slice(0, MAX_STOCK_ROWS)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const row = item as Partial<CampaignMerchantStock>;
      if (typeof row.id !== 'string' || !row.id.trim() || stockIds.has(row.id)
        || !['weapon', 'armor', 'ammo', 'consumable', 'tool', 'currency'].includes(row.itemType ?? '')
        || typeof row.itemId !== 'string' || !row.itemId
        || !resolveCatalogItem(catalog, row.itemType, row.itemId)
        || !Number.isInteger(row.quantity) || (row.quantity ?? -1) < 0 || (row.quantity ?? 0) > 1_000_000
        || typeof row.price !== 'number' || !Number.isSafeInteger(row.price) || row.price < 0 || row.price > 1_000_000_000
        || typeof row.currencyId !== 'string' || !currencyIds.has(row.currencyId)) continue;
      stockIds.add(row.id);
      stock.push({
        id: row.id.slice(0, 128),
        itemType: row.itemType as CampaignMerchantStock['itemType'],
        itemId: row.itemId.slice(0, 128),
        quantity: row.quantity!,
        price: row.price,
        currencyId: row.currencyId,
        ...(typeof row.conditionPercent === 'number' && Number.isFinite(row.conditionPercent)
          ? { conditionPercent: Math.max(0, Math.min(100, row.conditionPercent)) }
          : {}),
      });
    }
    const ownerName = typeof shop.ownerName === 'string' ? shop.ownerName.trim().slice(0, 120) : '';
    const portraitDataUri = typeof shop.portraitDataUri === 'string'
      && shop.portraitDataUri.length <= 1_500_000
      && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(shop.portraitDataUri)
      ? shop.portraitDataUri
      : undefined;
    const currencyReserves = Object.fromEntries(
      Object.entries(shop.currencyReserves ?? {})
        .filter(([currencyId, quantity]) => currencyIds.has(currencyId)
          && Number.isSafeInteger(quantity) && (quantity as number) >= 0 && (quantity as number) <= 1_000_000_000)
        .slice(0, 100),
    ) as Record<string, number>;
    result.push({
      id,
      name,
      stock,
      ...(ownerName ? { ownerName } : {}),
      ...(portraitDataUri ? { portraitDataUri } : {}),
      ...(Number.isInteger(shop.barterSkill) && shop.barterSkill! >= 0 && shop.barterSkill! <= 300
        ? { barterSkill: shop.barterSkill }
        : {}),
      ...(Number.isSafeInteger(shop.capsReserve) && shop.capsReserve! >= 0 && shop.capsReserve! <= 1_000_000_000
        ? { capsReserve: shop.capsReserve }
        : {}),
      ...(Object.keys(currencyReserves).length ? { currencyReserves } : {}),
    });
  }
  return result;
}

export function isValidCampaignMerchantShops(
  value: unknown,
  catalog: CampaignLootCatalog,
): value is CampaignMerchantShop[] {
  if (!Array.isArray(value)) return false;
  return stableJson(normalizeCampaignMerchantShops(value, catalog)) === stableJson(value);
}

export interface BarterDealResult {
  characters: Character[];
  shops: CampaignMerchantShop[];
}

/** Validates both inventories first, then returns one all-or-nothing exchange. */
export function applyBarterDeal(
  characters: readonly Character[],
  shops: readonly CampaignMerchantShop[],
  session: CampaignBarterSession,
): BarterDealResult | null {
  if (!session.leftAccepted || !session.rightAccepted) return null;
  const left = characters.find(character => character.id === session.leftCharacterId
    && character.type === 'pc' && !character.inStorage && !character.vehicle);
  const right = session.rightCharacterId
    ? characters.find(character => character.id === session.rightCharacterId
      && character.type === 'pc' && !character.inStorage && !character.vehicle)
    : undefined;
  const shop = session.kind === 'merchant' ? shops.find(candidate => candidate.id === session.shopId) : undefined;
  if (!left || (session.kind === 'player' && !right) || (session.kind === 'merchant' && !shop)) return null;
  if (!offerIsAvailable(left, session.leftOffer)) return null;
  if (right ? !offerIsAvailable(right, session.rightOffer) : !shopOfferIsAvailable(shop!, session.rightOffer)) return null;

  let nextLeft = applyCharacterOffer(left, session.leftOffer, -1);
  if (!nextLeft) return null;
  if (right) {
    let nextRight = applyCharacterOffer(right, session.rightOffer, -1);
    if (!nextRight) return null;
    nextLeft = applyCharacterOffer(nextLeft, session.rightOffer, 1);
    nextRight = applyCharacterOffer(nextRight, session.leftOffer, 1);
    if (!nextLeft || !nextRight) return null;
    return {
      characters: characters.map(character => character.id === left.id ? nextLeft!
        : character.id === right.id ? nextRight! : character),
      shops: [...shops],
    };
  }

  const nextShopAfterLeft = applyShopOffer(shop!, session.leftOffer, 1);
  if (!nextShopAfterLeft) return null;
  const nextShop = applyShopOffer(nextShopAfterLeft, session.rightOffer, -1);
  nextLeft = applyCharacterOffer(nextLeft, session.rightOffer, 1);
  if (!nextShop || !nextLeft) return null;
  return {
    characters: characters.map(character => character.id === left.id ? nextLeft! : character),
    shops: shops.map(candidate => candidate.id === shop!.id ? nextShop : candidate),
  };
}

function offerIsAvailable(character: Character, offer: readonly BarterOfferItem[]): boolean {
  const totals = new Map<string, number>();
  for (const item of offer) {
    const key = `${item.itemType}\u0000${item.itemId}`;
    totals.set(key, (totals.get(key) ?? 0) + item.quantity);
  }
  for (const [key, quantity] of totals) {
    const [itemType, itemId] = key.split('\u0000', 2) as [BarterOfferItem['itemType'], string];
    if (itemType === 'caps') {
      if ((character.caps ?? 0) < quantity) return false;
    } else if (itemType === 'weapon') {
      const carried = character.inventoryWeaponCounts?.[itemId]
        ?? ((character.inventoryWeaponIds ?? []).includes(itemId) ? 1 : 0);
      const equipped = new Set([character.equippedWeaponId, character.leftHandWeaponId, character.rightHandWeaponId])
        .has(itemId) ? 1 : 0;
      if (carried - equipped < quantity) return false;
    } else if (getInventoryItemQuantity(character.inventoryItems, categoryFor(itemType), itemId) < quantity) {
      return false;
    }
  }
  return true;
}

function shopOfferIsAvailable(shop: CampaignMerchantShop, offer: readonly BarterOfferItem[]): boolean {
  const totals = new Map<string, number>();
  for (const item of offer) {
    const key = `${item.itemType}\u0000${item.itemId}`;
    totals.set(key, (totals.get(key) ?? 0) + item.quantity);
  }
  for (const [key, quantity] of totals) {
    const [itemType, itemId] = key.split('\u0000', 2) as [BarterOfferItem['itemType'], string];
    const available = itemType === 'caps' ? shop.capsReserve ?? 0
      : itemType === 'currency' ? shop.currencyReserves?.[itemId] ?? 0
        : shop.stock.filter(row => row.itemType === itemType && row.itemId === itemId)
          .reduce((sum, row) => sum + row.quantity, 0);
    if (available < quantity) return false;
  }
  return true;
}

function applyCharacterOffer(
  character: Character,
  offer: readonly BarterOfferItem[],
  direction: 1 | -1,
): Character | null {
  let next = character;
  for (const item of offer) {
    const quantity = item.quantity * direction;
    if (item.itemType === 'caps') {
      const updated = changeCharacterCaps(next, quantity);
      if (!updated) return null;
      next = updated;
    } else if (item.itemType === 'weapon') {
      const counts = { ...(next.inventoryWeaponCounts ?? {}) };
      const previous = counts[item.itemId] ?? ((next.inventoryWeaponIds ?? []).includes(item.itemId) ? 1 : 0);
      const amount = previous + quantity;
      if (amount < 0) return null;
      if (amount === 0) delete counts[item.itemId];
      else counts[item.itemId] = amount;
      const ids = new Set(next.inventoryWeaponIds ?? []);
      if (amount > 0) ids.add(item.itemId);
      else ids.delete(item.itemId);
      next = {
        ...next,
        inventoryWeaponIds: [...ids],
        inventoryWeaponCounts: counts,
        ...(amount === 0 ? {
          equippedWeaponId: next.equippedWeaponId === item.itemId ? undefined : next.equippedWeaponId,
          leftHandWeaponId: next.leftHandWeaponId === item.itemId ? undefined : next.leftHandWeaponId,
          rightHandWeaponId: next.rightHandWeaponId === item.itemId ? undefined : next.rightHandWeaponId,
        } : {}),
      };
    } else {
      const category = categoryFor(item.itemType);
      const amount = getInventoryItemQuantity(next.inventoryItems, category, item.itemId) + quantity;
      if (amount < 0 || amount > 1_000_000) return null;
      next = { ...next, inventoryItems: setInventoryItemQuantity(next.inventoryItems, category, item.itemId, amount) };
    }
  }
  return next;
}

function applyShopOffer(
  shop: CampaignMerchantShop,
  offer: readonly BarterOfferItem[],
  direction: 1 | -1,
): CampaignMerchantShop | null {
  let next = shop;
  for (const item of offer) {
    if (item.itemType === 'caps') {
      const caps = (next.capsReserve ?? 0) + item.quantity * direction;
      if (!Number.isSafeInteger(caps) || caps < 0 || caps > 1_000_000_000) return null;
      next = { ...next, capsReserve: caps };
    } else if (item.itemType === 'currency') {
      const reserves = { ...(next.currencyReserves ?? {}) };
      const amount = (reserves[item.itemId] ?? 0) + item.quantity * direction;
      if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000_000) return null;
      reserves[item.itemId] = amount;
      next = { ...next, currencyReserves: reserves };
    } else {
      const matching = next.stock.filter(row => row.itemType === item.itemType && row.itemId === item.itemId);
      const available = matching.reduce((sum, row) => sum + row.quantity, 0);
      if (direction < 0 && available < item.quantity) return null;
      if (direction < 0) {
        let remaining = item.quantity;
        const stock = next.stock.map(row => {
          if (row.itemType !== item.itemType || row.itemId !== item.itemId || remaining <= 0) return row;
          const moved = Math.min(row.quantity, remaining);
          remaining -= moved;
          return { ...row, quantity: row.quantity - moved };
        });
        next = { ...next, stock };
      } else {
        const existing = matching.find(row => (row.conditionPercent ?? 100) === (item.conditionPercent ?? 100));
        if (existing) {
          if (existing.quantity + item.quantity > 1_000_000) return null;
          next = { ...next, stock: next.stock.map(row => row.id === existing.id
            ? { ...row, quantity: row.quantity + item.quantity }
            : row) };
        } else {
          if (next.stock.length >= MAX_STOCK_ROWS || item.quantity > 1_000_000) return null;
          next = { ...next, stock: [...next.stock, {
            id: `trade-${item.itemType}-${item.itemId}-${item.conditionPercent ?? 100}`.slice(0, 128),
            itemType: item.itemType,
            itemId: item.itemId,
            quantity: item.quantity,
            price: 0,
            currencyId: 'caps',
            ...(item.conditionPercent === undefined ? {} : { conditionPercent: item.conditionPercent }),
          }] };
        }
      }
    }
  }
  return next;
}

function categoryFor(type: Exclude<BarterOfferItem['itemType'], 'caps' | 'weapon'>): CharacterInventoryCategory {
  return type === 'currency' ? 'currency'
    : type === 'armor' ? 'armor'
      : type === 'ammo' ? 'ammo'
        : type === 'tool' ? 'tool'
          : 'consumable';
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function resolveCatalogItem(
  catalog: CampaignLootCatalog,
  type: CampaignMerchantStock['itemType'] | undefined,
  id: string,
): unknown {
  const items = type === 'weapon' ? catalog.weapons
    : type === 'armor' ? catalog.armor
      : type === 'ammo' ? catalog.ammo
        : type === 'consumable' ? catalog.consumables
          : type === 'tool' ? catalog.tools
            : type === 'currency' ? catalog.currencies
              : [];
  return items.find(item => item.id === id);
}
