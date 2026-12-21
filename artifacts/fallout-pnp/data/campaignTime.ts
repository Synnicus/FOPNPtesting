import type {
  ActiveEffect,
  CampaignTimedEvent,
  Character,
  Injury,
  PoisonDoseTimer,
} from '../context/types.ts';
import { computePerkDerivedBonuses } from './derived.ts';
import { getChem } from './chems.ts';
import { progressChemEffect } from './effects.ts';
import { calculateHealingRate } from './effectiveRules.ts';
import { isHealingBlocked } from './conditions.ts';
import { effectiveSpecial } from './effects.ts';

export const CAMPAIGN_MINUTES_PER_HOUR = 60;
export const CAMPAIGN_MINUTES_PER_DAY = 24 * CAMPAIGN_MINUTES_PER_HOUR;
export const RADIATION_SICKNESS_THRESHOLDS = [50, 100, 400, 600, 800] as const;

export interface CampaignClockState {
  campaignElapsedMinutes: number;
  characters: Character[];
}

export interface CampaignTimeRolls {
  d10?: () => number;
  d100?: () => number;
}

export interface CampaignClockResult extends CampaignClockState {
  logLines: string[];
}

const rollD10 = (rolls: CampaignTimeRolls) => Math.max(1, Math.min(10, Math.floor(rolls.d10?.() ?? Math.random() * 10 + 1)));
const rollD100 = (rolls: CampaignTimeRolls) => Math.max(1, Math.min(100, Math.floor(rolls.d100?.() ?? Math.random() * 100 + 1)));

function eventId(kind: string, dueAt: number, suffix = ''): string {
  return `clock-${kind}-${Math.max(0, Math.floor(dueAt))}${suffix ? `-${suffix}` : ''}`;
}

function parseCampaignDuration(text: string | undefined, rolls: CampaignTimeRolls): number | null {
  if (!text) return null;
  const value = text.trim().toLowerCase().replace(/,/g, '');
  const die = rollD10(rolls);
  if (/half|one-half/.test(value) && /1d10\s*hours?/.test(value)) {
    return Math.max(1, Math.floor(die / 2)) * CAMPAIGN_MINUTES_PER_HOUR;
  }
  if (/1d10\s*hours?/.test(value)) return die * CAMPAIGN_MINUTES_PER_HOUR;
  if (/1d10\s*minutes?/.test(value)) return die;
  if (/2\s*days?/.test(value)) return 2 * CAMPAIGN_MINUTES_PER_DAY;
  if (/1\s*day/.test(value)) return CAMPAIGN_MINUTES_PER_DAY;
  if (/30\s*minutes?/.test(value)) return 30;
  if (/1\s*hour/.test(value)) return CAMPAIGN_MINUTES_PER_HOUR;
  if (/after\s+1\s*hour/.test(value)) return CAMPAIGN_MINUTES_PER_HOUR;
  if (/in\s+1d10\s*hours?/.test(value)) return die * CAMPAIGN_MINUTES_PER_HOUR;
  return null;
}

function isDelayedAftershock(text: string | undefined): boolean {
  return !!text && /^(after|in)\b/i.test(text.trim());
}

/** Attach a campaign-clock duration to built-in chem effects at the moment of use. */
export function scheduleActiveEffect(
  effect: ActiveEffect,
  now: number,
  rolls: CampaignTimeRolls = {},
): ActiveEffect {
  if (effect.kind !== 'chem' || !effect.chemId) return effect;
  if (effect.chemId === 'radaway') {
    return {
      ...effect,
      radAwayStartedAtCampaignMinute: effect.radAwayStartedAtCampaignMinute ?? now,
    };
  }
  if (effect.expiresAtCampaignMinute !== undefined) return effect;
  const chem = getChem(effect.chemId);
  if (!chem) return effect;
  const index = Math.max(0, Math.min(effect.stage ?? 0, chem.stages.length - 1));
  const stage = chem.stages[index];
  const nextStage = chem.stages[index + 1];

  if (effect.chemId === 'radX') {
    return { ...effect, expiresAtCampaignMinute: now + rollD10(rolls) * CAMPAIGN_MINUTES_PER_HOUR };
  }

  if (stage.durationText.trim().toLowerCase() === 'instant' && nextStage) {
    const nextDuration = parseCampaignDuration(nextStage.durationText, rolls);
    if (isDelayedAftershock(nextStage.durationText) && nextDuration !== null) {
      return { ...effect, expiresAtCampaignMinute: now + nextDuration };
    }
    if (nextDuration !== null && !isDelayedAftershock(nextStage.durationText)) {
      const afterEffect = progressChemEffect(effect, chem);
      return afterEffect
        ? { ...afterEffect, expiresAtCampaignMinute: now + nextDuration }
        : effect;
    }
    if (nextStage.durationText.toLowerCase().includes('positive effects wear off')) {
      return { ...effect, expiresAtCampaignMinute: now };
    }
    return effect;
  }

  const duration = parseCampaignDuration(stage.durationText, rolls);
  return duration === null ? effect : { ...effect, expiresAtCampaignMinute: now + duration };
}

function poisonDose(
  type: PoisonDoseTimer['poisonType'],
  source: string,
  now: number,
  rolls: CampaignTimeRolls,
  index: number,
): PoisonDoseTimer {
  const dose: PoisonDoseTimer = {
    id: eventId(`poison-${type}`, now, String(index + 1)),
    poisonType: type,
    source,
    appliedAtCampaignMinute: now,
  };
  if (type === 'A' || type === 'B') {
    dose.nextTickAtCampaignMinute = now + CAMPAIGN_MINUTES_PER_HOUR;
    dose.expiresAtCampaignMinute = now + 18 * CAMPAIGN_MINUTES_PER_HOUR;
  } else if (type === 'D' || type === 'E') {
    dose.nextTickAtCampaignMinute = now + CAMPAIGN_MINUTES_PER_HOUR;
    dose.expiresAtCampaignMinute = now + CAMPAIGN_MINUTES_PER_DAY;
  } else if (type === 'C') {
    dose.expiresAtCampaignMinute = now + 12 * CAMPAIGN_MINUTES_PER_HOUR;
  } else if (type === 'F') {
    dose.comaAtCampaignMinute = now + CAMPAIGN_MINUTES_PER_HOUR;
    dose.comaEndsAtCampaignMinute = dose.comaAtCampaignMinute + rollD10(rolls) * CAMPAIGN_MINUTES_PER_DAY;
  } else {
    dose.expiresAtCampaignMinute = now + 5;
  }
  return dose;
}

/** Initialize a poison timer when an exposure is applied or when a legacy status is first advanced. */
export function schedulePoisonEffect(
  effect: ActiveEffect,
  now: number,
  character?: Character,
  rolls: CampaignTimeRolls = {},
): ActiveEffect {
  if (!effect.poisonType) return effect;
  const existingDoses = effect.poisonDoses ?? [];
  const count = Math.max(1, effect.poisonCount ?? 1);
  const doses = existingDoses.length
    ? existingDoses
    : Array.from({ length: count }, (_, index) => poisonDose(
      effect.poisonType!,
      effect.notes?.find(note => note.startsWith('Source:'))?.slice(8).trim() ?? 'Unknown source',
      now,
      rolls,
      index,
    ));
  if (effect.poisonType !== 'C' || !character) {
    return { ...effect, poisonDoses: doses, poisonCount: doses.length };
  }
  const current = effectiveSpecial(character).stats;
  const statMods = {
    strength: 2 - current.strength,
    perception: 2 - current.perception,
    agility: 2 - current.agility,
    endurance: 2 - current.endurance,
  };
  return { ...effect, poisonDoses: doses, poisonCount: doses.length, statMods };
}

export function removeOnePoisonDose(character: Character): Character {
  const index = (character.effects ?? []).findIndex(effect => effect.poisonType);
  if (index < 0) return character;
  const effects = [...(character.effects ?? [])];
  const effect = effects[index];
  const doses = effect.poisonDoses?.length
    ? [...effect.poisonDoses]
    : Array.from({ length: Math.max(1, effect.poisonCount ?? 1) }, (_, doseIndex) => ({
        id: `${effect.id}-legacy-${doseIndex}`,
        poisonType: effect.poisonType!,
        source: 'Legacy exposure',
        appliedAtCampaignMinute: 0,
      }));
  doses.shift();
  if (doses.length) {
    effects[index] = { ...effect, poisonDoses: doses, poisonCount: doses.length };
  } else {
    effects.splice(index, 1);
  }
  const stillComatose = effects.some(item => item.poisonDoses?.some(dose => dose.poisonType === 'F'));
  return {
    ...character,
    effects,
    ...(!stillComatose && character.campaignTimeKnockedOutUntilMinute !== undefined
      ? {
          campaignTimeKnockedOutUntilMinute: undefined,
          isKnockedOut: false,
          knockOutRoundsLeft: 0,
          position: 'prone' as const,
        }
      : {}),
  };
}

export function syncRadiationTimeEvents(character: Character, now: number): Character {
  const rads = Math.max(0, Math.min(1000, Math.floor(character.accumulatedRadiation ?? 0)));
  let events = [...(character.campaignTimeEvents ?? [])];
  const addIfMissing = (event: CampaignTimedEvent) => {
    if (!events.some(item => item.id === event.id)) events.push(event);
  };
  for (const threshold of RADIATION_SICKNESS_THRESHOLDS) {
    const id = eventId('radiation-onset', now, String(threshold));
    if (rads >= threshold) {
      if (!events.some(event => event.kind === 'radiation-onset' && event.threshold === threshold)) {
        addIfMissing({ id, kind: 'radiation-onset', threshold, dueAtCampaignMinute: now + CAMPAIGN_MINUTES_PER_DAY });
      }
    } else {
      events = events.filter(event => !(event.kind === 'radiation-onset' && event.threshold === threshold));
    }
  }
  if (rads >= 1000) {
    if (!events.some(event => event.kind === 'radiation-unconscious')) {
      addIfMissing({ id: eventId('radiation-unconscious', now), kind: 'radiation-unconscious', dueAtCampaignMinute: now + 5 });
    }
  } else {
    events = events.filter(event => event.kind !== 'radiation-unconscious' || event.triggered);
  }
  if (rads >= 800) {
    if (!events.some(event => event.kind === 'radiation-death')) {
      addIfMissing({ id: eventId('radiation-death', now), kind: 'radiation-death', dueAtCampaignMinute: now + 72 * CAMPAIGN_MINUTES_PER_HOUR });
    }
  } else {
    events = events.filter(event => event.kind !== 'radiation-death' || event.triggered);
  }
  return { ...character, campaignTimeEvents: events };
}

function enduranceTarget(character: Character): number {
  return Math.max(1, Math.min(10, Math.floor(effectiveSpecial(character).stats.endurance))) * 10;
}

function takeDamage(character: Character, amount: number): Character {
  const currentHp = Math.max(0, character.currentHp - Math.max(0, Math.floor(amount)));
  return {
    ...character,
    currentHp,
    ...(currentHp === 0 ? { isKnockedOut: true, knockOutRoundsLeft: 0, position: 'prone' as const } : {}),
  };
}

function applyTimedEvents(
  character: Character,
  start: number,
  end: number,
  logs: string[],
): Character {
  let current = syncRadiationTimeEvents(character, start);
  let events = [...(current.campaignTimeEvents ?? [])];
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event.triggered || event.dueAtCampaignMinute > end) continue;
    if (event.kind === 'radiation-onset') {
      if ((current.accumulatedRadiation ?? 0) >= event.threshold) {
        logs.push(`${current.name} reaches the ${event.threshold}-RAD radiation sickness stage.`);
      }
      events[index] = { ...event, triggered: true };
    } else if (event.kind === 'radiation-unconscious') {
      if ((current.accumulatedRadiation ?? 0) >= 1000) {
        current = { ...current, isKnockedOut: true, knockOutRoundsLeft: 0, position: 'prone' };
        logs.push(`${current.name} loses consciousness five minutes after reaching 1,000 RAD.`);
      }
      events[index] = { ...event, triggered: true };
    } else if (event.kind === 'radiation-death') {
      if ((current.accumulatedRadiation ?? 0) >= 800) {
        current = takeDamage(current, current.currentHp);
        logs.push(`${current.name} dies after 72 hours at 800 or more RAD.`);
      }
      events[index] = { ...event, triggered: true };
    } else if (event.kind === 'radaway-dose') {
      const effect = current.effects?.find(item => item.id === event.effectId);
      if (!effect) {
        events[index] = { ...event, triggered: true };
        continue;
      }
      const accumulatedRadiation = Math.max(0, (current.accumulatedRadiation ?? 0) - event.amount);
      current = {
        ...current,
        accumulatedRadiation,
        ...(event.dose === 2 ? { effects: (current.effects ?? []).filter(item => item.id !== event.effectId) } : {}),
      };
      logs.push(`${current.name} loses ${event.amount} RAD from RadAway (${event.dose}/2).`);
      events[index] = { ...event, triggered: true };
    } else if (event.kind === 'injury-recovery') {
      const injuries = (current.injuries ?? []).map(injury =>
        injury.id === event.injuryId ? { ...injury, isActive: false, recoveryRestMinutesRemaining: 0 } : injury);
      current = { ...current, injuries };
      logs.push(`${current.name}'s treated ${current.injuries?.find(injury => injury.id === event.injuryId)?.location ?? 'injury'} finishes recovery.`);
      events[index] = { ...event, triggered: true };
    }
  }
  return { ...current, campaignTimeEvents: events };
}

function ensureRadAwayEvents(character: Character, start: number): Character {
  let events = [...(character.campaignTimeEvents ?? [])];
  let changed = false;
  for (const effect of character.effects ?? []) {
    if (effect.chemId !== 'radaway') continue;
    const startedAt = effect.radAwayStartedAtCampaignMinute ?? start;
    for (const dose of [1, 2] as const) {
      const id = eventId('radaway', startedAt, `${effect.id}-${dose}`);
      if (!events.some(event => event.id === id)) {
        events.push({
          id,
          kind: 'radaway-dose',
          effectId: effect.id,
          dose,
          amount: 25,
          dueAtCampaignMinute: startedAt + dose * CAMPAIGN_MINUTES_PER_DAY,
        });
        changed = true;
      }
    }
  }
  return changed ? { ...character, campaignTimeEvents: events } : character;
}

function applyAddictionTimeline(
  character: Character,
  start: number,
  end: number,
  rolls: CampaignTimeRolls,
  logs: string[],
): Character {
  let current = character;
  const addictions = [...(current.addictions ?? [])];
  for (let index = 0; index < addictions.length; index += 1) {
    let addiction = addictions[index];
    if (addiction.withdrawalStartedAtCampaignMinute === undefined) continue;
    const withdrawalStartedAt = addiction.withdrawalStartedAtCampaignMinute;
    const chem = addiction.chemId.toLowerCase();
    const halfTime = (current.traits ?? []).includes('flower_child') && chem !== 'alcohol';
    const stageMinutes = (halfTime ? 12 : 24) * CAMPAIGN_MINUTES_PER_HOUR;
    const elapsed = end - withdrawalStartedAt;
    const nextStage = elapsed >= stageMinutes * 3
      ? 'addictionRecovery'
      : elapsed >= stageMinutes * 2
        ? 'majorWithdrawal'
        : elapsed >= stageMinutes
          ? 'minorWithdrawal'
          : 'dependent';
    if (addiction.stage !== nextStage) {
      addiction = { ...addiction, stage: nextStage };
      logs.push(`${current.name}: ${addiction.lastKnownChemName ?? addiction.chemId} withdrawal advances to ${nextStage}.`);
    }
    if (nextStage === 'addictionRecovery') {
      let checkAt = addiction.nextRecoveryCheckAtCampaignMinute
        ?? withdrawalStartedAt + stageMinutes * 3 + CAMPAIGN_MINUTES_PER_HOUR;
      let successes = addiction.recoverySuccesses ?? 0;
      let failures = addiction.recoveryFailures ?? 0;
      while (checkAt <= end && successes < 5 && failures < 5) {
        const roll = rollD100(rolls);
        if (roll <= enduranceTarget(current)) {
          successes += 1;
          failures = 0;
          logs.push(`${current.name} passes hourly withdrawal Endurance check (${roll}/100; ${successes}/5 consecutive successes).`);
        } else {
          failures += 1;
          successes = 0;
          logs.push(`${current.name} fails hourly withdrawal Endurance check (${roll}/100; ${failures}/5 consecutive failures).`);
        }
        checkAt += CAMPAIGN_MINUTES_PER_HOUR;
      }
    if (successes >= 5) {
      const remainingAddictions = addictions.filter(item => item.chemId !== addiction.chemId);
        current = {
          ...current,
          special: { ...current.special, endurance: Math.max(1, current.special.endurance - 1) },
        addictions: remainingAddictions,
        };
        logs.push(`${current.name} completes withdrawal from ${addiction.lastKnownChemName ?? addiction.chemId}; permanent END −1.`);
      addictions.splice(index, 1);
      index -= 1;
      continue;
      }
      if (failures >= 5) {
        current = takeDamage(current, current.currentHp);
        logs.push(`${current.name} dies after five consecutive failed withdrawal Endurance checks.`);
        addiction = {
          ...addiction,
          recoverySuccesses: successes,
          recoveryFailures: failures,
          nextRecoveryCheckAtCampaignMinute: checkAt,
        };
      } else {
        addiction = {
          ...addiction,
          recoverySuccesses: successes,
          recoveryFailures: failures,
          nextRecoveryCheckAtCampaignMinute: checkAt,
        };
      }
    }
    addictions[index] = addiction;
  }
  return { ...current, addictions };
}

function applyPoisonTimers(
  character: Character,
  start: number,
  end: number,
  rolls: CampaignTimeRolls,
  logs: string[],
): Character {
  let current = character;
  let effects = [...(current.effects ?? [])];
  for (let effectIndex = 0; effectIndex < effects.length; effectIndex += 1) {
    let effect = effects[effectIndex];
    if (!effect.poisonType) continue;
    if (!effect.poisonDoses?.length) effect = schedulePoisonEffect(effect, start, current, rolls);
    let doses = [...(effect.poisonDoses ?? [])];
    const survivors: PoisonDoseTimer[] = [];
    for (let dose of doses) {
      if (dose.poisonType === 'A' || dose.poisonType === 'B' || dose.poisonType === 'D' || dose.poisonType === 'E') {
        const damage = dose.poisonType === 'A' ? 1
          : dose.poisonType === 'B' ? 2
            : dose.poisonType === 'D' ? 4 : 6;
        while ((dose.nextTickAtCampaignMinute ?? Number.POSITIVE_INFINITY) <= end
          && (dose.nextTickAtCampaignMinute ?? 0) <= (dose.expiresAtCampaignMinute ?? Number.POSITIVE_INFINITY)) {
          const roll = rollD100(rolls);
          const resisted = roll <= enduranceTarget(current);
          const appliedDamage = resisted
            ? (dose.poisonType === 'D' || dose.poisonType === 'E' ? Math.floor(damage / 2) : 0)
            : damage;
          if (appliedDamage > 0) current = takeDamage(current, appliedDamage);
          logs.push(`${current.name} takes ${appliedDamage} HP from Type ${dose.poisonType} poison${resisted ? ' after an Endurance save' : ''}.`);
          dose = { ...dose, nextTickAtCampaignMinute: (dose.nextTickAtCampaignMinute ?? end) + CAMPAIGN_MINUTES_PER_HOUR };
        }
      } else if (dose.poisonType === 'G' && (dose.expiresAtCampaignMinute ?? Number.POSITIVE_INFINITY) <= end) {
        current = takeDamage(current, current.currentHp);
        logs.push(`${current.name} dies five minutes after Type G poison exposure.`);
        continue;
      } else if (dose.poisonType === 'F') {
        if ((dose.comaAtCampaignMinute ?? Number.POSITIVE_INFINITY) <= end
          && current.campaignTimeKnockedOutUntilMinute === undefined) {
          current = {
            ...current,
            isKnockedOut: true,
            knockOutRoundsLeft: 0,
            position: 'prone',
            campaignTimeKnockedOutUntilMinute: dose.comaEndsAtCampaignMinute,
          };
          logs.push(`${current.name} falls into a Type F poison coma.`);
          dose = {
            ...dose,
            nextEnduranceCheckAtCampaignMinute: (dose.comaAtCampaignMinute ?? end) + CAMPAIGN_MINUTES_PER_DAY,
          };
        }
        while (dose.nextEnduranceCheckAtCampaignMinute !== undefined
          && dose.nextEnduranceCheckAtCampaignMinute <= end
          && dose.nextEnduranceCheckAtCampaignMinute <= (dose.comaEndsAtCampaignMinute ?? end)) {
          const roll = rollD100(rolls);
          if (roll > enduranceTarget(current)) {
            current = takeDamage(current, current.currentHp);
            logs.push(`${current.name} dies after failing a daily Type F poison Endurance check.`);
            dose = { ...dose, nextEnduranceCheckAtCampaignMinute: undefined };
            break;
          }
          logs.push(`${current.name} survives a daily Type F poison Endurance check (${roll}/100).`);
          dose = { ...dose, nextEnduranceCheckAtCampaignMinute: dose.nextEnduranceCheckAtCampaignMinute + CAMPAIGN_MINUTES_PER_DAY };
        }
      }
      const comaIsOver = dose.poisonType === 'F'
        && dose.comaEndsAtCampaignMinute !== undefined
        && dose.comaEndsAtCampaignMinute <= end;
      if (!comaIsOver && (dose.expiresAtCampaignMinute === undefined || dose.expiresAtCampaignMinute > end)) {
        survivors.push(dose);
      }
    }
    if (survivors.length) {
      effects[effectIndex] = { ...effect, poisonDoses: survivors, poisonCount: survivors.length };
    } else {
      effects[effectIndex] = null as unknown as ActiveEffect;
    }
  }
  effects = effects.filter(Boolean);
  if (current.campaignTimeKnockedOutUntilMinute !== undefined
    && current.campaignTimeKnockedOutUntilMinute <= end) {
    current = {
      ...current,
      campaignTimeKnockedOutUntilMinute: undefined,
      ...(current.currentHp > 0 ? {
        isKnockedOut: false,
        knockOutRoundsLeft: 0,
        position: 'prone' as const,
      } : {}),
    };
    if (current.currentHp > 0) logs.push(`${current.name} wakes after the poison coma.`);
  }
  return { ...current, effects };
}

function resolveAftershock(
  effect: ActiveEffect,
  character: Character,
  rolls: CampaignTimeRolls,
  logs: string[],
): Character {
  const chemId = effect.chemId;
  let damage = 0;
  if (chemId === 'superStimpak') damage = rollD10(rolls);
  else if (chemId === 'brotherhoodTraumaPack') damage = rollD10(rolls) + rollD10(rolls) + 30;
  else if (chemId === 'mutie') {
    if (rollD100(rolls) > enduranceTarget(character)) {
      damage = rollD10(rolls) + rollD10(rolls) + rollD10(rolls) + rollD10(rolls);
    }
  } else if (chemId === 'ultraStimpack') {
    const roll = rollD100(rolls);
    damage = roll <= enduranceTarget(character)
      ? Math.ceil((effect.aftershockHealingAmount ?? 0) / 2)
      : (effect.aftershockHealingAmount ?? 0);
  }
  if (damage > 0) {
    logs.push(`${character.name} takes ${damage} HP from ${effect.name}'s delayed after-effect.`);
    return takeDamage(character, damage);
  }
  if (['mutie', 'ultraStimpack'].includes(chemId ?? '')) {
    logs.push(`${character.name} passes the ${effect.name} Endurance check; no after-effect damage.`);
  }
  return character;
}

function applyChemTimers(
  character: Character,
  end: number,
  rolls: CampaignTimeRolls,
  logs: string[],
): Character {
  let current = character;
  let effects = [...(current.effects ?? [])];
  let transitions = 0;
  while (transitions < 64) {
    const index = effects.findIndex(effect =>
      effect.kind === 'chem' && effect.expiresAtCampaignMinute !== undefined
      && effect.expiresAtCampaignMinute <= end);
    if (index < 0) break;
    transitions += 1;
    const effect = effects[index];
    const chem = getChem(effect.chemId);
    const dueAt = effect.expiresAtCampaignMinute ?? end;
    if (!chem) {
      effects.splice(index, 1);
      logs.push(`${current.name}'s ${effect.name} effect ends.`);
      continue;
    }
    const nextIndex = (effect.stage ?? 0) + 1;
    const nextStage = chem.stages[nextIndex];
    if (!nextStage) {
      effects.splice(index, 1);
      logs.push(`${current.name}'s ${effect.name} effect ends.`);
      continue;
    }
    const currentText = chem.stages[effect.stage ?? 0]?.durationText ?? '';
    const delayedNext = isDelayedAftershock(nextStage.durationText);
    if (delayedNext || /positive effects wear off/i.test(nextStage.durationText)) {
      current = resolveAftershock(effect, current, rolls, logs);
      effects.splice(index, 1);
      continue;
    }
    const next = progressChemEffect(effect, chem);
    if (!next) {
      effects.splice(index, 1);
      continue;
    }
    if (effect.chemId === 'radaway') {
      effects.splice(index, 1);
      continue;
    }
    const duration = parseCampaignDuration(nextStage.durationText, rolls);
    const scheduled = duration === null
      ? next
      : { ...next, expiresAtCampaignMinute: dueAt + duration };
    effects[index] = scheduled;
    if (next.hpMod) current = takeDamage(current, Math.max(0, -next.hpMod));
    logs.push(`${current.name}'s ${chem.name} advances to ${nextStage.label}.`);
    if (currentText.toLowerCase() === 'instant' && delayedNext) {
      effects.splice(index, 1);
    }
  }
  return { ...current, effects };
}

function applyRestAndInjuryRecovery(
  character: Character,
  start: number,
  end: number,
  logs: string[],
): Character {
  let current = character;
  if (current.isResting) {
    const injuries = (current.injuries ?? []).map(injury => {
      if (!injury.isActive || injury.recoveryRestMinutesRemaining === undefined) return injury;
      const remaining = Math.max(0, injury.recoveryRestMinutesRemaining - (end - start));
      if (remaining === 0) {
        logs.push(`${current.name}'s treated ${injury.location} injury heals after 48 hours of rest.`);
        return { ...injury, isActive: false, recoveryRestMinutesRemaining: 0 };
      }
      return { ...injury, recoveryRestMinutesRemaining: remaining };
    });
    current = { ...current, injuries };
  }
  if (current.race === 'robot' || current.vehicle) return current;
  let healedAt = current.lastNaturalHealingAtCampaignMinute ?? start;
  const interval = current.isResting ? 6 * CAMPAIGN_MINUTES_PER_HOUR : CAMPAIGN_MINUTES_PER_DAY;
  while (healedAt + interval <= end) {
    if (!isHealingBlocked(current) && current.currentHp > 0 && current.currentHp < current.maxHp) {
      const effectiveEndurance = effectiveSpecial(current).stats.endurance;
      const perkHealing = computePerkDerivedBonuses(current.perks, current.level).healingRate;
      const rate = Math.max(0, calculateHealingRate(effectiveEndurance, current.traits, 0, perkHealing));
      current = { ...current, currentHp: Math.min(current.maxHp, current.currentHp + rate) };
      if (rate > 0) logs.push(`${current.name} naturally heals ${rate} HP after ${current.isResting ? 'six hours resting' : '24 hours'}.`);
    }
    healedAt += interval;
  }
  return { ...current, lastNaturalHealingAtCampaignMinute: healedAt };
}

function advanceOneCharacter(
  original: Character,
  start: number,
  end: number,
  rolls: CampaignTimeRolls,
  logs: string[],
): Character {
  let character = ensureRadAwayEvents(original, start);
  character = applyTimedEvents(character, start, end, logs);
  character = applyAddictionTimeline(character, start, end, rolls, logs);
  character = applyPoisonTimers(character, start, end, rolls, logs);
  character = applyChemTimers(character, end, rolls, logs);
  character = applyRestAndInjuryRecovery(character, start, end, logs);
  return character;
}

export function advanceCampaignClock(
  state: CampaignClockState,
  deltaMinutes: number,
  rolls: CampaignTimeRolls = {},
): CampaignClockResult {
  const start = Math.max(0, Math.floor(state.campaignElapsedMinutes ?? 0));
  const delta = Math.max(0, Math.floor(deltaMinutes));
  const end = start + delta;
  const logLines: string[] = [];
  const characters = state.characters.map(character => advanceOneCharacter(character, start, end, rolls, logLines));
  return { campaignElapsedMinutes: end, characters, logLines };
}

export function startWithdrawalForAddiction(
  character: Character,
  chemId: string,
  now: number,
): Character {
  return {
    ...character,
    addictions: (character.addictions ?? []).map(addiction => addiction.chemId === chemId
      ? {
          ...addiction,
          stage: 'dependent',
          withdrawalStartedAtCampaignMinute: now,
          recoverySuccesses: 0,
          recoveryFailures: 0,
          nextRecoveryCheckAtCampaignMinute: undefined,
        }
      : addiction),
  };
}

export function formatCampaignDuration(minutes: number): string {
  const safe = Math.max(0, Math.ceil(minutes));
  const days = Math.floor(safe / CAMPAIGN_MINUTES_PER_DAY);
  const hours = Math.floor((safe % CAMPAIGN_MINUTES_PER_DAY) / CAMPAIGN_MINUTES_PER_HOUR);
  const mins = safe % CAMPAIGN_MINUTES_PER_HOUR;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export interface CharacterCampaignTimer {
  id: string;
  label: string;
  remaining: number;
}

export function getCharacterCampaignTimers(character: Character, now: number): CharacterCampaignTimer[] {
  const timers: CharacterCampaignTimer[] = [];
  for (const effect of character.effects ?? []) {
    if (effect.expiresAtCampaignMinute !== undefined && effect.expiresAtCampaignMinute >= now) {
      timers.push({ id: `effect-${effect.id}`, label: effect.name, remaining: effect.expiresAtCampaignMinute - now });
    }
    for (const dose of effect.poisonDoses ?? []) {
      if (dose.nextTickAtCampaignMinute !== undefined && dose.nextTickAtCampaignMinute >= now) {
        timers.push({ id: `poison-${dose.id}`, label: `Type ${dose.poisonType} poison tick`, remaining: dose.nextTickAtCampaignMinute - now });
      }
      if (dose.comaAtCampaignMinute !== undefined && dose.comaAtCampaignMinute >= now) {
        timers.push({ id: `poison-coma-${dose.id}`, label: 'Type F poison coma', remaining: dose.comaAtCampaignMinute - now });
      }
      if (dose.comaEndsAtCampaignMinute !== undefined && dose.comaEndsAtCampaignMinute >= now) {
        timers.push({ id: `poison-coma-end-${dose.id}`, label: 'Type F coma ends', remaining: dose.comaEndsAtCampaignMinute - now });
      }
      if (dose.nextEnduranceCheckAtCampaignMinute !== undefined && dose.nextEnduranceCheckAtCampaignMinute >= now) {
        timers.push({ id: `poison-endurance-${dose.id}`, label: 'Type F daily Endurance check', remaining: dose.nextEnduranceCheckAtCampaignMinute - now });
      }
      if (dose.expiresAtCampaignMinute !== undefined && dose.expiresAtCampaignMinute >= now) {
        timers.push({ id: `poison-expiry-${dose.id}`, label: `Type ${dose.poisonType} poison ends`, remaining: dose.expiresAtCampaignMinute - now });
      }
    }
  }
  for (const event of character.campaignTimeEvents ?? []) {
    if (event.triggered || event.dueAtCampaignMinute < now) continue;
    timers.push({
      id: `event-${event.id}`,
      label: event.kind === 'radiation-onset'
        ? `${event.threshold}-RAD sickness progression`
        : event.kind === 'radiation-unconscious'
          ? '1,000-RAD unconsciousness'
          : event.kind === 'radiation-death'
            ? '800-RAD fatal window'
            : event.kind === 'radaway-dose'
              ? `RadAway dose ${event.dose}/2`
              : 'Injury recovery',
      remaining: event.dueAtCampaignMinute - now,
    });
  }
  for (const addiction of character.addictions ?? []) {
    if (addiction.withdrawalStartedAtCampaignMinute === undefined) continue;
    const stageMinutes = (character.traits ?? []).includes('flower_child') && addiction.chemId !== 'alcohol' ? 12 * 60 : 24 * 60;
    if (addiction.stage === 'addictionRecovery') {
      const checkAt = addiction.nextRecoveryCheckAtCampaignMinute
        ?? addiction.withdrawalStartedAtCampaignMinute + stageMinutes * 3 + 60;
      timers.push({
        id: `addiction-check-${addiction.chemId}`,
        label: `${addiction.lastKnownChemName ?? addiction.chemId} Endurance check`,
        remaining: Math.max(0, checkAt - now),
      });
    } else {
      const nextStageAt = addiction.withdrawalStartedAtCampaignMinute
        + stageMinutes * (addiction.stage === 'dependent' ? 1 : addiction.stage === 'minorWithdrawal' ? 2 : 3);
      timers.push({
        id: `addiction-${addiction.chemId}`,
        label: `${addiction.lastKnownChemName ?? addiction.chemId} withdrawal`,
        remaining: Math.max(0, nextStageAt - now),
      });
    }
  }
  for (const injury of character.injuries ?? []) {
    if (injury.isActive && injury.recoveryRestMinutesRemaining !== undefined) {
      timers.push({
        id: `injury-${injury.id}`,
        label: `${injury.location} recovery (resting time)`,
        remaining: injury.recoveryRestMinutesRemaining,
      });
    }
  }
  return timers.sort((left, right) => left.remaining - right.remaining);
}

export function scheduleRadAway(
  character: Character,
  effect: ActiveEffect,
  now: number,
): Character {
  const scheduled = scheduleActiveEffect(effect, now);
  const events = [...(character.campaignTimeEvents ?? [])];
  for (const dose of [1, 2] as const) {
    const id = eventId('radaway', now, `${effect.id}-${dose}`);
    if (!events.some(event => event.id === id)) {
      events.push({
        id,
        kind: 'radaway-dose',
        effectId: effect.id,
        dose,
        amount: 25,
        dueAtCampaignMinute: now + dose * CAMPAIGN_MINUTES_PER_DAY,
      });
    }
  }
  return { ...character, effects: [...(character.effects ?? []), scheduled], campaignTimeEvents: events };
}

export function startInjuryRestRecovery(injury: Injury): Injury {
  return { ...injury, recoveryRestMinutesRemaining: 48 * CAMPAIGN_MINUTES_PER_HOUR };
}
