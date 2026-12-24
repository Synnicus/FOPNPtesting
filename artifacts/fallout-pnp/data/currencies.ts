import type { CampaignCurrency } from '@/context/types';

export const MAX_CAMPAIGN_CURRENCIES = 100;
export const MAX_CURRENCY_CAPS_PER_UNIT = 1_000_000_000;

/** Rates are expressed as the value of one unit in bottle caps. */
export const BUILT_IN_CURRENCIES: readonly CampaignCurrency[] = [
  { id: 'caps', name: 'Bottle Caps', capsPerUnit: 1 },
  { id: 'ncr-dollar', name: 'NCR Dollar', capsPerUnit: 0.4 },
  { id: 'legion-denarius', name: 'Legion Denarius', capsPerUnit: 4 },
  { id: 'ring-pull', name: 'Ring Pull / Tabs', capsPerUnit: 0.1 },
  { id: 'pre-war-money', name: 'Pre-War Money', capsPerUnit: 10 },
];

const BUILT_IN_CURRENCY_IDS = new Set(BUILT_IN_CURRENCIES.map(currency => currency.id));

export function normalizeCampaignCurrency(value: unknown): CampaignCurrency | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const currency = value as Partial<CampaignCurrency>;
  const id = typeof currency.id === 'string' ? currency.id.trim() : '';
  const name = typeof currency.name === 'string' ? currency.name.trim() : '';
  if (!id || id.length > 128
    || !/^[a-z0-9][a-z0-9._:-]*$/i.test(id)
    || !name || name.length > 80
    || typeof currency.capsPerUnit !== 'number'
    || !Number.isFinite(currency.capsPerUnit)
    || currency.capsPerUnit <= 0
    || currency.capsPerUnit > MAX_CURRENCY_CAPS_PER_UNIT) return null;
  if (id === 'caps' && currency.capsPerUnit !== 1) return null;
  return { id, name, capsPerUnit: currency.capsPerUnit };
}

export function normalizeCampaignCurrencies(value: unknown): CampaignCurrency[] {
  if (!Array.isArray(value)) return [];
  const used = new Set<string>();
  const builtInById = new Map(BUILT_IN_CURRENCIES.map(currency => [currency.id, currency]));
  const result: CampaignCurrency[] = [];
  for (const candidate of value.slice(0, MAX_CAMPAIGN_CURRENCIES)) {
    const currency = normalizeCampaignCurrency(candidate);
    if (!currency || used.has(currency.id)) continue;
    used.add(currency.id);
    const builtIn = builtInById.get(currency.id);
    if (builtIn
      && builtIn.name === currency.name
      && builtIn.capsPerUnit === currency.capsPerUnit) continue;
    result.push(currency);
  }
  return result;
}

export function getCampaignCurrencies(
  customCurrencies: readonly CampaignCurrency[] = [],
): CampaignCurrency[] {
  const saved = normalizeCampaignCurrencies(customCurrencies);
  const byId = new Map(saved.map(currency => [currency.id, currency]));
  return [
    ...BUILT_IN_CURRENCIES.map(currency => byId.get(currency.id) ?? currency),
    ...saved.filter(currency => !BUILT_IN_CURRENCY_IDS.has(currency.id)),
  ];
}

export function resolveCampaignCurrency(
  currencyId: string,
  customCurrencies: readonly CampaignCurrency[] = [],
): CampaignCurrency | undefined {
  return getCampaignCurrencies(customCurrencies).find(currency => currency.id === currencyId);
}

export function currencyToCaps(
  quantity: number,
  currencyId: string,
  customCurrencies: readonly CampaignCurrency[] = [],
): number | null {
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  const currency = resolveCampaignCurrency(currencyId, customCurrencies);
  if (!currency) return null;
  const value = quantity * currency.capsPerUnit;
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

export function formatCapsEquivalent(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded} Caps` : `${rounded.toFixed(2)} Caps`;
}
