import React, { useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Modal, ScrollView, View } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { COMBAT_SKILLS, SKILL_LABELS, SUPPORT_SKILLS, type SkillType } from '@/context/types';
import { rollSkillCheck, type SkillCheckResult } from '@/data/skillChecks';

export interface CharacterSkillCheckProfile {
  skill: SkillType;
  savedSkill: number;
  buildModifier: number;
  injuryPenalty: number;
  carriedToolBonus: number;
  carriedToolDetails: string[];
  customPerkBonus: number;
  customPerkBonusDetails: Array<{ perkName: string; bonus: number }>;
  target: number;
}

interface Props {
  visible: boolean;
  characterName: string;
  profiles: CharacterSkillCheckProfile[];
  onClose: () => void;
}

export default function CharacterSkillCheckModal({ visible, characterName, profiles, onClose }: Props) {
  const colors = useColors();
  const [selectedSkill, setSelectedSkill] = useState<SkillType | null>(null);
  const [result, setResult] = useState<SkillCheckResult | null>(null);
  const selectedProfile = profiles.find(profile => profile.skill === selectedSkill);

  const close = () => {
    setSelectedSkill(null);
    setResult(null);
    onClose();
  };

  const chooseSkill = (skill: SkillType) => {
    setSelectedSkill(skill);
    setResult(null);
  };

  const renderSkillGroup = (title: string, skills: readonly SkillType[]) => (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>
        {title}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {skills.map(skill => {
          const profile = profiles.find(item => item.skill === skill);
          const selected = selectedSkill === skill;
          return (
            <TouchableOpacity
              key={skill}
              testID={`skill-option-${skill}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => chooseSkill(skill)}
              style={{
                minWidth: '47%',
                flexGrow: 1,
                paddingHorizontal: 10,
                paddingVertical: 10,
                borderRadius: colors.radius,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primary + '22' : colors.card,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Text style={{ color: selected ? colors.primary : colors.foreground, fontSize: 11, fontFamily: 'Inter_600SemiBold', flexShrink: 1 }}>
                {SKILL_LABELS[skill]}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>
                {profile?.target ?? 0}%
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.72)' }}>
        <View style={{
          width: '100%',
          maxWidth: 560,
          maxHeight: '88%',
          alignSelf: 'center',
          backgroundColor: colors.background,
          borderRadius: colors.radius,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1 }}>
                {selectedProfile ? `SKILL CHECK · ${SKILL_LABELS[selectedProfile.skill].toUpperCase()}` : 'SKILL CHECK'}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                {characterName} · choose a skill to review its modifiers
              </Text>
            </View>
            <TouchableOpacity testID="skill-check-close" accessibilityRole="button" accessibilityLabel="Close skill check" onPress={close} style={{ padding: 5 }}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }} keyboardShouldPersistTaps="handled">
            {!selectedProfile ? (
              <>
                {renderSkillGroup('COMBAT SKILLS', COMBAT_SKILLS)}
                {renderSkillGroup('SUPPORT SKILLS', SUPPORT_SKILLS)}
              </>
            ) : (
              <>
                <View style={{ padding: 12, gap: 9, backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                    Review the current modifiers before confirming the percentile roll.
                  </Text>
                  <ModifierRow label="Saved skill (SPECIAL + allocated points)" value={selectedProfile.savedSkill} colors={colors} />
                  <ModifierRow
                    label="Traits, tags, built-in perks, conditions & equipped gear"
                    value={selectedProfile.buildModifier}
                    colors={colors}
                  />
                  <ModifierRow
                    label="Active injury penalty"
                    value={selectedProfile.injuryPenalty}
                    detail={selectedProfile.injuryPenalty ? 'Skill-specific effects from active injuries' : 'No active injury penalty'}
                    colors={colors}
                  />
                  <ModifierRow
                    label="Carried item bonus"
                    value={selectedProfile.carriedToolBonus}
                    detail={selectedProfile.carriedToolDetails.length ? selectedProfile.carriedToolDetails.join(', ') : 'No carried item bonus'}
                    colors={colors}
                  />
                  <ModifierRow
                    label="Custom perk bonus"
                    value={selectedProfile.customPerkBonus}
                    detail={selectedProfile.customPerkBonusDetails.length
                      ? selectedProfile.customPerkBonusDetails
                        .map(contribution => `${contribution.perkName} ${contribution.bonus >= 0 ? '+' : ''}${contribution.bonus}%`)
                        .join(', ')
                      : 'No active custom-perk skill bonus'}
                    colors={colors}
                  />
                  <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 9, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>FINAL SUCCESS CHANCE</Text>
                    <Text testID="skill-check-target" style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 18 }}>{selectedProfile.target}%</Text>
                  </View>
                </View>

                {result ? (
                  <View testID="skill-check-result" style={{
                    alignItems: 'center',
                    gap: 5,
                    padding: 16,
                    borderRadius: colors.radius,
                    borderWidth: 1,
                    borderColor: result.success ? colors.success : colors.destructive,
                    backgroundColor: result.success ? colors.success + '18' : colors.destructive + '18',
                  }}>
                    <Text style={{ color: result.success ? colors.success : colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                      {result.success ? 'SUCCESS' : 'FAILURE'}
                    </Text>
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 28 }}>
                      d100: {result.roll}
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>
                      {result.roll} {result.success ? '≤' : '>'} {result.target}% · margin {result.margin >= 0 ? '+' : ''}{result.margin}
                    </Text>
                  </View>
                ) : null}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <TouchableOpacity
                    testID="skill-check-change-skill"
                    accessibilityRole="button"
                    onPress={() => { setSelectedSkill(null); setResult(null); }}
                    style={{ flexGrow: 1, minWidth: '42%', minHeight: 42, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
                  >
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>CHOOSE ANOTHER SKILL</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="skill-check-confirm-roll"
                    accessibilityRole="button"
                    onPress={() => setResult(rollSkillCheck(selectedProfile.target))}
                    style={{ flexGrow: 1, minWidth: '42%', minHeight: 42, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}
                  >
                    <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                      {result ? 'ROLL AGAIN' : 'CONFIRM & ROLL'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function ModifierRow({ label, value, detail, colors }: {
  label: string;
  value: number;
  detail?: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_600SemiBold' }}>{label}</Text>
        {detail ? <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 2 }}>{detail}</Text> : null}
      </View>
      <Text style={{ color: value >= 0 ? colors.primary : colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
        {value >= 0 ? '+' : ''}{value}%
      </Text>
    </View>
  );
}
