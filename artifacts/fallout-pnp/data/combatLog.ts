export function appendApSpentToCombatLog(text: string, apSpent?: number): string {
  const normalizedText = text.trim();
  if (typeof apSpent !== 'number' || !Number.isFinite(apSpent) || apSpent <= 0) {
    return normalizedText;
  }

  const roundedAmount = Math.round(apSpent * 100) / 100;
  const amountLabel = String(roundedAmount);
  const suffix = `(${amountLabel} AP Spent)`;

  return normalizedText.endsWith(suffix)
    ? normalizedText
    : `${normalizedText} ${suffix}`;
}
