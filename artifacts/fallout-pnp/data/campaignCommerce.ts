import type {
  CampaignMerchantShop,
  CampaignMerchantStock,
} from '@/context/types';
import type { CampaignLootCatalog } from './campaignLoot.ts';
import { getCampaignCurrencies } from './currencies.ts';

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
      });
    }
    result.push({ id, name, stock });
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
