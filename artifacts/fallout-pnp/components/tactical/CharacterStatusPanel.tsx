import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Armor, CampaignStatusDefinition, Character, CustomConsumable, Injury, SPECIALStats } from '@/context/types';
import { CONDITION_IDS, getConditionDefinition } from '@/data/conditions';
import { ALCOHOL_CONSUMABLES, getChemProfileChoices } from '@/data/chems';
import { formatActiveEffectModifiers, formatArmorProtection, formatConditionModifiers, formatInjuryModifiers } from '@/data/characterStatusSummary';
import { computeInjuryEffects, INJURY_LOCATION_INFO } from '@/data/injuries';
import { armorHits, wornArmor } from '@/data/armorCondition';
import { hasGasMaskProtection } from '@/data/armorEffects';
import { MAX_RADIATION, formatHardcoreRadiationPenalties, hardcoreRadiationRule, isRadiationSicknessImmune, radiationSicknessEffect, radiationSicknessLabel, type GhoulRadiationHealingOption } from '@/data/radiation';
import { useColors } from '@/hooks/useColors';
import GhoulRadiationHealingProgress from '@/components/GhoulRadiationHealingProgress';
import { tr } from './i18n';
import { Label, Note, Section } from './ui';

const LIMB_LOCATION_IDS = new Set<Injury['location']>(['leftArm', 'rightArm', 'leftLeg', 'rightLeg']);
const SPECIAL_LABELS: Record<keyof SPECIALStats, string> = {
  strength: 'STR', perception: 'PER', endurance: 'END', charisma: 'CHA',
  intelligence: 'INT', agility: 'AGI', luck: 'LCK',
};

function ReadoutCard({ title, children, testID }: { title: string; children: React.ReactNode; testID?: string }) {
  const colors = useColors();
  return (
    <View testID={testID} style={{ gap: 5, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.card }}>
      <Text style={{ color: colors.foreground, fontSize: 10, fontWeight: '800' }}>{tr(title)}</Text>
      {children}
    </View>
  );
}

function DetailLines({ lines, tone = 'normal' }: { lines: readonly string[]; tone?: 'normal' | 'danger' | 'good' }) {
  const colors = useColors();
  const color = tone === 'danger' ? colors.destructive : tone === 'good' ? colors.success : colors.mutedForeground;
  return (
    <View style={{ gap: 2 }}>
      {lines.map((line, index) => (
        <Text key={`${index}-${line}`} style={{ color, fontSize: 9, lineHeight: 13 }}>
          {tr(line)}
        </Text>
      ))}
    </View>
  );
}

function InjuryLocationLabel({ location }: { location: Injury['location'] }) {
  const label = INJURY_LOCATION_INFO.find(info => info.location === location)?.label ?? location;
  return <>{tr(label)}</>;
}

function injuryStateLabel(injuries: readonly Injury[]): string {
  const severityRank: Record<Injury['severity'], number> = { minor: 1, crippled: 2, broken: 3 };
  const mostSevere = injuries.reduce<Injury['severity'] | null>((current, injury) => {
    if (!current || severityRank[injury.severity] > severityRank[current]) return injury.severity;
    return current;
  }, null);
  if (mostSevere === 'broken') return 'BROKEN';
  if (mostSevere === 'crippled') return 'CRIPPLED';
  if (mostSevere === 'minor') return 'INJURED';
  return 'CLEAR';
}

function activeInjuryDetails(injury: Injury): string[] {
  const details = [injury.description, ...formatInjuryModifiers(injury)];
  const locationEffect = INJURY_LOCATION_INFO.find(info => info.location === injury.location)?.effectText;
  if (locationEffect && (injury.severity === 'crippled' || injury.severity === 'broken')) details.push(locationEffect);
  return [...new Set(details.filter(Boolean))];
}

function HealthMeter({ current, max, label, danger = false }: { current: number; max: number; label: string; danger?: boolean }) {
  const colors = useColors();
  const percent = Math.max(0, Math.min(100, Math.round((current / Math.max(1, max)) * 100)));
  const barColor = danger ? colors.destructive : current < max ? colors.destructive : colors.success;
  return (
    <View testID={label} style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 10, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{tr('{0}/{1}', current, max)}</Text>
        <Text style={{ color: danger ? colors.destructive : colors.mutedForeground, fontSize: 9, fontWeight: '800' }}>{tr(label)}</Text>
      </View>
      <View style={{ height: 5, overflow: 'hidden', borderRadius: 3, backgroundColor: colors.border }}>
        <View style={{ width: `${percent}%`, height: '100%', backgroundColor: barColor }} />
      </View>
    </View>
  );
}

export default function CharacterStatusPanel({
  character,
  allArmor,
  customConsumables,
  campaignStatuses,
  hardcoreRadiationRules,
  mutantGhoulRadiationRules,
  ghoulRadiationHealingOption,
  onClose,
}: {
  character: Character;
  allArmor: readonly Armor[];
  customConsumables: readonly CustomConsumable[];
  campaignStatuses: readonly CampaignStatusDefinition[];
  hardcoreRadiationRules: boolean;
  mutantGhoulRadiationRules: boolean;
  ghoulRadiationHealingOption: GhoulRadiationHealingOption;
  onClose: () => void;
}) {
  const colors = useColors();
  const radiation = character.accumulatedRadiation ?? 0;
  const radiationImmune = isRadiationSicknessImmune(character.race, {
    mutantGhoulRadiationRules,
    ghoulRadiationHealingOption,
  });
  const radiationLabel = radiationSicknessLabel(radiation, radiationImmune);
  const radiationEffect = radiationSicknessEffect(radiation, radiationImmune);
  const hardcore = hardcoreRadiationRules && !radiationImmune ? hardcoreRadiationRule(radiation) : null;
  const armor = wornArmor(character, allArmor);
  const wornItems = [
    { armor: armor.bodyArmor, slot: 'BODY ARMOR' },
    { armor: armor.helmet, slot: 'HELMET' },
  ].filter((item): item is { armor: Armor; slot: string } => !!item.armor);
  const activeInjuries = (character.injuries ?? []).filter(injury => injury.isActive);
  const conditions = [...new Set(character.conditions ?? [])]
    .map(id => ({ id, definition: getConditionDefinition(id, campaignStatuses) }));
  const addictionChemNames = new Map([
    ...getChemProfileChoices(customConsumables).map(chem => [chem.id, chem.name] as const),
    ...ALCOHOL_CONSUMABLES.map(chem => [chem.id, chem.name] as const),
  ]);
  const addictions = character.addictions ?? [];
  const withdrawalIds = new Set<string>([CONDITION_IDS.minorWithdrawal, CONDITION_IDS.majorWithdrawal, CONDITION_IDS.addictionRecovery]);
  const withdrawalConditions = conditions.filter(condition => withdrawalIds.has(condition.id));
  const otherConditions = conditions.filter(condition => !withdrawalIds.has(condition.id));
  const activeEffects = (character.effects ?? []).filter(effect => effect.isActive);
  const areaEffects = character.areaEffects ?? [];
  const posture = character.position === 'prone' || character.position === 'crouching' ? character.position : null;
  const limbInjuryEffects = computeInjuryEffects(character);
  const hasOtherStatus = !!character.isKnockedOut || !!posture || !!character.combatDefenseSuppressed
    || activeInjuries.length > 0 || otherConditions.length > 0 || withdrawalConditions.length > 0
    || addictions.length > 0
    || activeEffects.length > 0 || areaEffects.length > 0 || !!radiationEffect;

  return (
    <View testID="combat-visualizer-character-status-panel" style={{ gap: 8 }}>
      <Section
        title={tr('CHARACTER STATUS — {0}', character.name.toUpperCase())}
        action={(
          <TouchableOpacity
            testID="combat-visualizer-close-character-status"
            accessibilityRole="button"
            accessibilityLabel={tr('Close character status')}
            onPress={onClose}
            style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 5 }}
          >
            <Feather name="x" size={16} color={colors.primary} />
          </TouchableOpacity>
        )}
      >
        <Label>{tr('HEALTH & RADIATION')}</Label>
        <HealthMeter current={character.currentHp} max={character.maxHp} label="HEALTH" />
        <HealthMeter current={radiation} max={MAX_RADIATION} label={radiationLabel} danger={radiation >= 200 && !radiationImmune} />
        <GhoulRadiationHealingProgress
          character={character}
          mutantGhoulRadiationRules={mutantGhoulRadiationRules}
          ghoulRadiationHealingOption={ghoulRadiationHealingOption}
        />
        {radiationEffect ? (
          <ReadoutCard title={radiationEffect.name} testID="combat-visualizer-radiation-status">
            <DetailLines lines={[radiationEffect.description]} tone="danger" />
          </ReadoutCard>
        ) : null}
        {hardcore && hardcore.threshold > 0 ? (
          <DetailLines
            tone="danger"
            lines={[hardcore.fatal
              ? tr('HARDCORE RULE: FATAL — INSTANT DEATH')
              : tr('HARDCORE PENALTIES: {0}', formatHardcoreRadiationPenalties(radiation))]}
          />
        ) : null}
      </Section>

      <Section title={tr('INJURY STATUS')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          {INJURY_LOCATION_INFO.map(({ location, label }) => {
            const injuries = activeInjuries.filter(injury => injury.location === location);
            const state = injuryStateLabel(injuries);
            const impaired = state !== 'CLEAR';
            return (
              <View
                key={location}
                testID={LIMB_LOCATION_IDS.has(location)
                  ? `combat-visualizer-limb-${location}`
                  : `combat-visualizer-injury-location-${location}`}
                style={{
                  flexGrow: 1,
                  flexBasis: '47%',
                  minWidth: 110,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: 7,
                  borderWidth: 1,
                  borderColor: impaired ? colors.destructive + '88' : colors.border,
                  borderRadius: 5,
                  backgroundColor: impaired ? colors.destructive + '14' : colors.card,
                }}
              >
                <Text style={{ color: colors.foreground, fontSize: 9, fontWeight: '700' }}>{tr(label)}</Text>
                <Text style={{ color: impaired ? colors.destructive : colors.success, fontSize: 8, fontWeight: '900' }}>{tr(state)}</Text>
              </View>
            );
          })}
        </View>
        {limbInjuryEffects.notes.length ? (
          <DetailLines lines={limbInjuryEffects.notes} tone="danger" />
        ) : null}
      </Section>

      <Section title={tr('ACTIVE STATUS & EFFECTS')}>
        {!hasOtherStatus ? <Note>{tr('No active conditions or temporary effects.')}</Note> : null}
        {character.isKnockedOut ? (
          <ReadoutCard title={tr('UNCONSCIOUS')} testID="combat-visualizer-unconscious-status">
            <DetailLines
              tone="danger"
              lines={[
                tr('Unconscious for {0} rounds', character.knockOutRoundsLeft),
                tr('Cause not recorded in combat status.'),
              ]}
            />
          </ReadoutCard>
        ) : null}
        {posture ? (
          <ReadoutCard title={tr('POSTURE')}>
            <DetailLines lines={[tr(posture === 'prone' ? 'Prone' : 'Crouching')]} />
          </ReadoutCard>
        ) : null}
        {character.combatDefenseSuppressed ? (
          <ReadoutCard title={tr('DEFENSE SUPPRESSED')}>
            <DetailLines lines={[tr('Agility and unused-AP armor class are suppressed until this combatant’s next turn.')]} tone="danger" />
          </ReadoutCard>
        ) : null}

        {withdrawalConditions.map(({ id, definition }) => (
          <ReadoutCard key={id} title={tr('ADDICTION / WITHDRAWAL — {0}', definition?.name ?? id)} testID={`combat-visualizer-condition-${id}`}>
            <DetailLines lines={[
              ...(definition ? [definition.description] : [tr('Condition details are not available.')]),
              ...(definition ? formatConditionModifiers(definition) : []),
              tr('Source not recorded for this condition.'),
            ]} tone="danger" />
          </ReadoutCard>
        ))}

        {addictions.map(addiction => {
          const definition = getConditionDefinition(addiction.stage, campaignStatuses);
          const chemName = addictionChemNames.get(addiction.chemId) ?? addiction.lastKnownChemName ?? addiction.chemId;
          return (
            <ReadoutCard
              key={addiction.chemId}
              title={tr('ADDICTION / WITHDRAWAL — {0}', `${chemName} · ${definition?.name ?? addiction.stage}`)}
              testID={`combat-visualizer-addiction-${addiction.chemId}`}
            >
              <DetailLines lines={[
                ...(definition ? [definition.description, ...formatConditionModifiers(definition)] : [tr('Condition details are not available.')]),
                tr('Chem: {0}', chemName),
              ]} tone="danger" />
            </ReadoutCard>
          );
        })}

        {otherConditions.map(({ id, definition }) => (
          <ReadoutCard
            key={id}
            title={definition ? tr(definition.name) : tr('UNRECOGNIZED STATUS — {0}', id)}
            testID={`combat-visualizer-condition-${id}`}
          >
            <DetailLines lines={[
              ...(definition ? [definition.description] : [tr('Condition details are not available.')]),
              ...(definition ? formatConditionModifiers(definition) : []),
            ]} />
          </ReadoutCard>
        ))}

        {activeInjuries.map(injury => (
          <ReadoutCard key={injury.id} title={`${tr(injury.severity.toUpperCase())} · ${tr(injury.location)}`} testID={`combat-visualizer-injury-${injury.id}`}>
            <Text style={{ color: colors.foreground, fontSize: 9 }}>{tr(injury.description)}</Text>
            <DetailLines lines={[
              tr('Cause: {0}', injury.source && injury.source !== 'manual' ? injury.source : tr('Not recorded')),
              ...activeInjuryDetails(injury).slice(1),
            ]} tone="danger" />
          </ReadoutCard>
        ))}

        {activeEffects.map(effect => {
          const modifiers = formatActiveEffectModifiers(effect);
          return (
            <ReadoutCard key={effect.id} title={tr(effect.name)} testID={`combat-visualizer-active-effect-${effect.id}`}>
              {effect.description ? <Text style={{ color: colors.foreground, fontSize: 9, lineHeight: 13 }}>{tr(effect.description)}</Text> : null}
              {effect.poisonType ? <DetailLines lines={[tr('Poison (Type {0})', effect.poisonType)]} tone="danger" /> : null}
              {modifiers.length ? <DetailLines lines={modifiers} tone="good" /> : <DetailLines lines={[tr('No numeric modifiers recorded.')]} />}
              {effect.notes?.length ? <DetailLines lines={effect.notes.map(note => tr(note))} /> : null}
            </ReadoutCard>
          );
        })}

        {areaEffects.map(effect => (
          <ReadoutCard key={effect.id} title={tr(effect.name)} testID={`combat-visualizer-area-effect-${effect.id}`}>
            <DetailLines
              tone="danger"
              lines={[
                tr('Cause: {0}', effect.name),
                tr('{0}d{1}{2} {3} damage', effect.damageDieCount, effect.damageDie, effect.damageBonus ? ` ${effect.damageBonus > 0 ? '+' : ''}${effect.damageBonus}` : '', effect.damageType),
                effect.persistent ? tr('Persistent until removed.') : tr('{0} rounds remaining', effect.roundsLeft ?? 0),
                ...(effect.notes ?? []),
              ]}
            />
          </ReadoutCard>
        ))}
      </Section>

      <Section title={tr('WORN ARMOR & PROTECTION')}>
        {wornItems.length ? wornItems.map(({ armor: worn, slot }) => (
          <ReadoutCard key={worn.id} title={`${tr(slot)} · ${tr(worn.name)}`} testID={`combat-visualizer-worn-armor-${worn.id}`}>
            <DetailLines lines={formatArmorProtection(worn)} tone="good" />
            <Text style={{ color: colors.mutedForeground, fontSize: 8 }}>
              {tr('Armor wear: {0}/50 damaging hits', armorHits(character.armorConditionStates, worn.id))}
            </Text>
          </ReadoutCard>
        )) : <Note>{tr('No body armor or helmet is equipped.')}</Note>}
        {hasGasMaskProtection(character) ? (
          <ReadoutCard title={tr('GAS MASK')}>
            <DetailLines lines={[tr('Inhaled gas resistance +100%.')]} tone="good" />
          </ReadoutCard>
        ) : null}
        {character.naturalProtection ? (
          <ReadoutCard title={tr('NATURAL PROTECTION')}>
            <DetailLines
              lines={[
                tr('AC {0}', character.naturalProtection.armorClass ?? 0),
                tr('DT N/L/F/P/E: {0}/{1}/{2}/{3}/{4}',
                  character.naturalProtection.dtNormal, character.naturalProtection.dtLaser,
                  character.naturalProtection.dtFire, character.naturalProtection.dtPlasma,
                  character.naturalProtection.dtExplosion),
                tr('DR N/L/F/P/E: {0}/{1}/{2}/{3}/{4}%',
                  character.naturalProtection.drNormal, character.naturalProtection.drLaser,
                  character.naturalProtection.drFire, character.naturalProtection.drPlasma,
                  character.naturalProtection.drExplosion),
              ]}
              tone="good"
            />
          </ReadoutCard>
        ) : null}
      </Section>
    </View>
  );
}
