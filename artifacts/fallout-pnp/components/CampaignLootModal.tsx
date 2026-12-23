import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  LocalizedAlert as Alert,
  LocalizedText as Text,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { useColors } from '@/hooks/useColors';
import { currencyToCaps, formatCapsEquivalent, getCampaignCurrencies } from '@/data/currencies';
import type { CampaignLootDrop, Character } from '@/context/types';

export default function CampaignLootModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const colors = useColors();
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
  const eligibleCharacters = useMemo(
    () => app.characters.filter(character => character.type === 'pc' && !character.inStorage && !character.vehicle),
    [app.characters],
  );
  const selectedCharacter: Character | undefined = multiplayer?.role === 'player'
    ? app.characters.find(character => character.id === multiplayer.assignedCharacter?.id)
    : eligibleCharacters.find(character => character.id === selectedCharacterId) ?? eligibleCharacters[0];
  const currencyNames = getCampaignCurrencies(app.customCurrencies);
  const buttonStyle = {
    minHeight: 36,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 6,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: colors.secondary,
  };

  const claim = async (drop: CampaignLootDrop) => {
    if (!selectedCharacter) {
      Alert.alert('No character selected', 'Choose an active player character to receive this drop.');
      return;
    }
    if (multiplayer?.role === 'player') {
      try {
        await multiplayer.submitCombatAction({
          characterId: selectedCharacter.id,
          kind: 'interact',
          summary: `Claim ${drop.name} from ${drop.sourceName}`,
          apCost: 0,
          stage: 'loot-claim',
          lootDropId: drop.id,
        });
      } catch (error) {
        Alert.alert('Claim failed', error instanceof Error ? error.message : 'The host could not process this claim.');
      }
      return;
    }
    if (!app.claimLootDrop(selectedCharacter.id, drop.id)) {
      Alert.alert('Claim failed', 'This drop was already claimed or is no longer available.');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 12, backgroundColor: colors.background + 'dd' }}>
        <View
          testID="combat-loot-modal"
          style={{
            width: '100%',
            maxWidth: 680,
            maxHeight: '92%',
            alignSelf: 'center',
            backgroundColor: colors.background,
            borderWidth: 1,
            borderColor: colors.primary,
            borderRadius: colors.radius,
            overflow: 'hidden',
          }}
        >
          <View style={{
            paddingHorizontal: 14,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            backgroundColor: colors.card,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Feather name="package" size={17} color={colors.primary} />
              <View>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1 }}>
                  DEFEATED ENEMY LOOT
                </Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                  {multiplayer?.role === 'player' ? 'Shared with the party' : 'Claim drops into an active character inventory'}
                </Text>
              </View>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close loot window" onPress={onClose} style={{ padding: 5 }}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          {multiplayer?.role !== 'player' && eligibleCharacters.length > 1 ? (
            <ScrollView horizontal contentContainerStyle={{ padding: 8, gap: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              {eligibleCharacters.map(character => (
                <TouchableOpacity
                  key={character.id}
                  testID={`combat-loot-recipient-${character.id}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: (selectedCharacter?.id ?? selectedCharacterId) === character.id }}
                  onPress={() => setSelectedCharacterId(character.id)}
                  style={[buttonStyle, (selectedCharacter?.id ?? selectedCharacterId) === character.id ? { backgroundColor: colors.primary + '22' } : null]}
                >
                  <Text style={{ color: colors.primary, fontSize: 9 }}>{character.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
          <ScrollView contentContainerStyle={{ padding: 10, gap: 9 }}>
            {app.pendingLoot.slice().reverse().map(batch => (
              <View key={batch.id} style={{ padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, gap: 7 }}>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
                  {batch.sourceName.toUpperCase()}
                </Text>
                {batch.drops.map(drop => {
                  const claimedBy = drop.claimedByCharacterId
                    ? app.characters.find(character => character.id === drop.claimedByCharacterId)?.name ?? 'another character'
                    : null;
                  const equivalent = drop.itemType === 'currency' && drop.currencyId
                    ? currencyToCaps(drop.quantity, drop.currencyId, app.customCurrencies)
                    : null;
                  const currencyName = drop.currencyId
                    ? currencyNames.find(currency => currency.id === drop.currencyId)?.name ?? drop.currencyId
                    : null;
                  return (
                    <View key={drop.id} style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      padding: 8,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: 6,
                      backgroundColor: colors.card,
                    }}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}>
                          {drop.name}{drop.quantity > 1 ? ` × ${drop.quantity}` : ''}
                          {drop.itemType === 'caps' ? ' CAPS' : ''}
                        </Text>
                        <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                          {drop.itemType.toUpperCase()} · from {drop.sourceName}
                          {drop.conditionPercent !== undefined ? ` · ${drop.conditionPercent}% condition` : ''}
                        </Text>
                        {equivalent !== null ? (
                          <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
                            {currencyName} · ≈ {formatCapsEquivalent(equivalent)}
                          </Text>
                        ) : null}
                        {claimedBy ? (
                          <Text style={{ color: colors.primary, fontSize: 9 }}>CLAIMED BY {claimedBy.toUpperCase()}</Text>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        testID={`combat-loot-claim-${drop.id}`}
                        disabled={!!claimedBy || !selectedCharacter}
                        onPress={() => void claim(drop)}
                        style={[buttonStyle, { opacity: claimedBy || !selectedCharacter ? 0.42 : 1 }]}
                      >
                        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9 }}>
                          {claimedBy ? 'CLAIMED' : 'CLAIM'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            ))}
            {app.pendingLoot.length === 0 ? (
              <View style={{ alignItems: 'center', padding: 20, gap: 7 }}>
                <Feather name="package" size={24} color={colors.mutedForeground} />
                <Text style={{ color: colors.mutedForeground, textAlign: 'center', fontSize: 10 }}>
                  No enemy loot has been generated yet. Defeat an NPC, then use LOOT DEFEATED ENEMIES in the Combat Visualizer.
                </Text>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
