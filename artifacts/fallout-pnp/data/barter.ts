import type { BarterOfferItem, CampaignCurrency, Character } from '@/context/types';
import { currencyToCaps } from './currencies.ts';
import { calculateEffectiveSkills } from './effectiveRules.ts';

export function effectiveBarterSkill(character: Character | undefined): number {
  if (!character) return 0;
  const skills = calculateEffectiveSkills(character.skills, {
    perks: character.perks,
    traits: character.traits,
    taggedSkills: character.taggedSkills,
  }) as unknown as Record<string, number>;
  return Math.max(0, Math.min(300, skills.barter ?? 0));
}

export function calculateBarterUnitPrice(
  basePrice: number,
  buyerBarterSkill: number,
  sellerBarterSkill: number,
  conditionPercent = 100,
): number {
  if (![basePrice, buyerBarterSkill, sellerBarterSkill, conditionPercent].every(Number.isFinite)) return 0;
  const base = Math.max(0, basePrice);
  const buyer = Math.max(0, Math.min(300, buyerBarterSkill));
  const seller = Math.max(0, Math.min(300, sellerBarterSkill));
  const condition = Math.max(0, Math.min(100, conditionPercent)) / 100;
  return Math.max(0, Math.round(base * ((100 + seller) / (100 + buyer)) * condition));
}

export function offerCapsValue(
  offer: readonly BarterOfferItem[],
  currencies: readonly CampaignCurrency[],
  unitCapsValue: (item: BarterOfferItem) => number,
): number {
  return offer.reduce((sum, item) => {
    const quantity = Math.max(0, Math.floor(item.quantity));
    const unitValue = item.itemType === 'caps'
      ? 1
      : item.itemType === 'currency'
        ? currencyToCaps(1, item.itemId, currencies) ?? 0
        : unitCapsValue(item);
    return sum + Math.max(0, unitValue) * quantity;
  }, 0);
}

export interface CapsReconciliation {
  /** Side that must add value to balance the exchange; null means the offers already balance. */
  debtor: 'left' | 'right' | null;
  capsEquivalent: number;
  currencyId: string;
  currencyQuantity: number;
}

/**
 * Calculate the extra currency the underpaying side offers. Caps are preferred;
 * otherwise use the strongest currency reserve that can cover the full difference.
 */
export function reconcileCapsDifference(input: {
  leftValue: number;
  rightValue: number;
  capsId?: string;
  leftWallet: Readonly<Record<string, number>>;
  rightWallet: Readonly<Record<string, number>>;
  currencies: readonly CampaignCurrency[];
}): CapsReconciliation {
  const delta = Math.round(input.leftValue - input.rightValue);
  if (!Number.isFinite(delta) || delta === 0) {
    return { debtor: null, capsEquivalent: 0, currencyId: input.capsId ?? 'caps', currencyQuantity: 0 };
  }
  const debtor = delta > 0 ? 'right' : 'left';
  const wallet = debtor === 'left' ? input.leftWallet : input.rightWallet;
  const capsEquivalent = Math.abs(delta);
  const capsId = input.capsId ?? 'caps';
  if ((wallet[capsId] ?? 0) >= capsEquivalent) {
    return { debtor, capsEquivalent, currencyId: capsId, currencyQuantity: capsEquivalent };
  }
  const available = input.currencies
    .filter(currency => currency.id !== capsId)
    .map(currency => ({
      currency,
      capsPerUnit: currencyToCaps(1, currency.id, input.currencies) ?? 0,
    }))
    .filter(candidate => candidate.capsPerUnit > 0
      && (wallet[candidate.currency.id] ?? 0) >= Math.ceil(capsEquivalent / candidate.capsPerUnit))
    .sort((a, b) => b.capsPerUnit - a.capsPerUnit);
  const selected = available[0];
  if (!selected) {
    return { debtor, capsEquivalent, currencyId: capsId, currencyQuantity: 0 };
  }
  return {
    debtor,
    capsEquivalent,
    currencyId: selected.currency.id,
    currencyQuantity: Math.ceil(capsEquivalent / selected.capsPerUnit),
  };
}

