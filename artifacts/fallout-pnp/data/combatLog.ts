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

type CriticalHitLogEntry = {
  title: string;
  description?: string;
  damageMultiplier?: number;
  bypassesArmor?: boolean;
  cripples?: 'arm' | 'leg';
  blinds?: boolean;
  knockdown?: boolean;
  unconsciousTurns?: string;
  instantDeath?: boolean;
};

export function describeCriticalHitOutcome(
  defenderName: string,
  entry: CriticalHitLogEntry,
  appliedNotes: string[],
  isVehicle = false,
): string {
  if (isVehicle) {
    const actualVehicleEffects = appliedNotes.slice(1);
    return actualVehicleEffects.length
      ? actualVehicleEffects.join(' ')
      : `${defenderName}'s vehicle is affected by the critical hit.`;
  }

  const effects: string[] = [];
  if (entry.instantDeath) effects.push(`${defenderName} dies instantly.`);
  if (entry.unconsciousTurns) {
    const unconsciousNote = appliedNotes.find(note => note.startsWith('Unconscious for '));
    const turns = unconsciousNote?.match(/Unconscious for (\d+) turn/)?.[1];
    effects.push(turns
      ? `${defenderName} is knocked unconscious for ${turns} turns and is knocked prone.`
      : `${defenderName} is knocked unconscious and is knocked prone.`);
  }
  if (entry.knockdown) effects.push(`${defenderName} is knocked down and must stand back up.`);
  if (entry.cripples) {
    const injuryNote = appliedNotes.find(note => note.startsWith('Crippled '));
    const location = injuryNote?.slice('Crippled '.length).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    effects.push(location
      ? `${defenderName}'s ${location} is crippled.`
      : `${defenderName}'s ${entry.cripples} is crippled.`);
  }
  if (entry.blinds) effects.push(`${defenderName} is blinded and Perception is reduced to 1.`);
  if (entry.damageMultiplier) {
    effects.push(`${defenderName} takes ${entry.damageMultiplier}× damage.`);
  }
  if (entry.bypassesArmor) effects.push(`The attack bypasses ${defenderName}'s armor.`);
  return effects.join(' ') || entry.description || `${defenderName} suffers ${entry.title}.`;
}

type CriticalFailureLogEntry = {
  title: string;
  description?: string;
  emptyAmmo?: boolean;
  jam?: boolean;
  loseAllAP?: boolean;
  explode?: boolean;
  damageSelfHalf?: boolean;
  slipAndFall?: boolean;
  breaks?: boolean;
  anvil?: boolean;
  displayOnly?: boolean;
  roll: number;
};

export function describeCriticalFailureOutcome(
  attackerName: string,
  entry: CriticalFailureLogEntry,
  appliedNotes: string[],
): string {
  const effects: string[] = [];
  const conditionNote = appliedNotes.find(note => note.startsWith('Weapon condition '));
  const condition = conditionNote?.match(/\((\d+\/\d+) boxes filled\)/)?.[1];
  if (condition) effects.push(`${attackerName}'s weapon condition is now ${condition} boxes filled.`);

  if (entry.emptyAmmo) {
    effects.push(appliedNotes.some(note => note.includes('Magazine discarded'))
      ? `${attackerName}'s magazine is discarded.`
      : `${attackerName}'s gun does not fire; there is no magazine to discard.`);
  }
  if (entry.jam) effects.push(appliedNotes.some(note => note.startsWith('Weapon jammed'))
    ? `${attackerName}'s weapon is jammed and its loaded ammunition is discarded.`
    : `${attackerName} has no weapon to jam.`);
  if (entry.loseAllAP) effects.push(`${attackerName} loses all remaining AP.`);
  if (entry.explode) {
    const explosionNote = appliedNotes.find(note => note.startsWith('Weapon exploded'));
    const damage = explosionNote?.match(/— (\d+ damage)/)?.[1];
    effects.push(explosionNote
      ? `The weapon explodes for ${damage ?? 'damage'}; ${attackerName} takes the blast and everyone within 2 hexes is in the blast area.`
      : 'The weapon does not explode because it is not explosive or energy-based.');
  }
  if (entry.damageSelfHalf) {
    const selfDamageNote = appliedNotes.find(note => note.startsWith('Damaged self'));
    const damage = selfDamageNote?.match(/— (\d+) damage/)?.[1];
    effects.push(selfDamageNote
      ? `${attackerName} takes ${damage} damage from their weapon.`
      : `${attackerName} has no weapon to damage them.`);
  }
  if (entry.slipAndFall) {
    effects.push(`${attackerName} slips and falls, loses all remaining AP, must stand up next round, and has no AGI-based AC while prone.`);
  }
  if (entry.breaks) effects.push(appliedNotes.some(note => note === 'Weapon broken beyond repair')
    ? `${attackerName}'s weapon breaks beyond repair.`
    : `${attackerName} has no weapon to break.`);
  if (entry.anvil) {
    const anvilNote = appliedNotes.find(note => note.startsWith('Anvil!'));
    const damage = anvilNote?.match(/Anvil! (\d+) raw damage/)?.[1];
    effects.push(`${attackerName} takes ${damage ?? '1d10'} raw damage from an anvil; DT and DR do not apply.`);
  }
  if (entry.displayOnly && entry.roll === 4) {
    effects.push(`${attackerName} drops the weapon; the GM adjudicates what happens next.`);
  }
  if (entry.displayOnly && entry.roll === 6) {
    effects.push('The result calls for the next closest target; the GM adjudicates.');
  }
  return effects.join(' ') || entry.description || `${attackerName} suffers ${entry.title}.`;
}

export function formatCriticalAttackLogText(input: {
  attackerName: string;
  defenderName: string;
  weaponName?: string;
  mode: string;
  criticalKind: 'hit' | 'failure';
  criticalTitle: string;
  outcome: string;
  apSpent?: number;
}): string {
  const kindLabel = input.criticalKind === 'hit' ? 'critical hit' : 'critical failure';
  const mode = input.mode.startsWith('manual critical ')
    ? input.mode
    : `${input.mode} ${kindLabel}`;
  const attack = `${input.attackerName} attacks ${input.defenderName} with ${input.weaponName || 'Unarmed attack'} (${mode} - ${input.criticalTitle}) ${input.outcome}`;
  return appendApSpentToCombatLog(attack, input.apSpent);
}
