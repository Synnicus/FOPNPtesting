import React, { useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, Switch, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as TouchableOpacity,
} from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { useColors } from '@/hooks/useColors';
import {
  DICE_PRESETS,
  deliverDiceRoll,
  formatDiceRollLogEntry,
  formatDiceRollResult,
  rollDiceFormula,
} from '@/data/diceRoller';

interface DiceRollerLauncherProps {
  testID: string;
}

interface DisplayedRoll {
  id: string;
  text: string;
  secret: boolean;
}

export default function DiceRollerLauncher({ testID }: DiceRollerLauncherProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const [visible, setVisible] = useState(false);
  const [formula, setFormula] = useState('2d6');
  const [secretMode, setSecretMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rollHistory, setRollHistory] = useState<DisplayedRoll[]>([]);
  const canSecretRoll = multiplayer?.role !== 'player';
  const activeSecretMode = canSecretRoll && secretMode;
  const visibleHistory = rollHistory.filter(entry => !entry.secret || canSecretRoll);

  useEffect(() => {
    if (canSecretRoll) return;
    setSecretMode(false);
    setRollHistory(current => current.filter(entry => !entry.secret));
  }, [canSecretRoll]);

  const roll = async (input: string) => {
    setFormula(input);
    setError('');
    if (busy) return;
    setBusy(true);
    try {
      const text = await deliverDiceRoll(input, activeSecretMode ? 'secret' : 'public', {
        storeSecret: outcome => `GM SECRET · ${formatDiceRollResult(outcome)}`,
        publishPublic: async normalizedFormula => {
          if (multiplayer?.role === 'player') {
            return multiplayer.submitPublicDiceRoll(normalizedFormula);
          }
          const outcome = rollDiceFormula(normalizedFormula);
          const logEntry = formatDiceRollLogEntry(
            multiplayer?.role === 'host' ? multiplayer.displayName : 'GM',
            outcome,
          );
          app.addCombatLogEntry(logEntry, 'action');
          return logEntry;
        },
      });
      setRollHistory(current => [{
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text,
        secret: activeSecretMode,
      }, ...current].slice(0, 6));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The roll could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel="Open dice roller"
        onPress={() => setVisible(true)}
        style={{
          minHeight: 36,
          minWidth: 40,
          paddingHorizontal: 8,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: colors.radius,
          backgroundColor: colors.secondary,
        }}
      >
        <Feather name="hash" size={15} color={colors.primary} />
        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.5 }}>DICE</Text>
      </TouchableOpacity>

      <Modal
        visible={visible}
        transparent
        animationType="slide"
        presentationStyle="overFullScreen"
        onRequestClose={() => setVisible(false)}
      >
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={0}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: `${colors.background}CC` }}
        >
          <View
            testID="dice-roller-drawer"
            style={{
              maxHeight: '82%',
              paddingHorizontal: 16,
              paddingTop: 14,
              paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 20 : 12),
              borderTopWidth: 2,
              borderColor: colors.primary,
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              backgroundColor: colors.card,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 7 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.3 }}>DICE ROLLER</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 3 }}>
                  {activeSecretMode
                    ? 'GM ONLY · NOT SAVED OR SHARED'
                    : multiplayer?.role === 'player'
                      ? 'PUBLIC ROLLS ARE RESOLVED BY THE GM'
                      : 'PUBLIC ROLLS ARE ADDED TO THE COMBAT LOG'}
                </Text>
              </View>
              <TouchableOpacity
                testID="dice-roller-close"
                accessibilityRole="button"
                accessibilityLabel="Close dice roller"
                onPress={() => setVisible(false)}
                style={{ minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>

            {canSecretRoll ? (
              <View style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, marginBottom: 10 }}>
                <Text style={{ color: activeSecretMode ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.7 }}>
                  GM SECRET ROLL
                </Text>
                <Switch
                  testID="dice-roller-secret-toggle"
                  value={secretMode}
                  onValueChange={setSecretMode}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.foreground}
                />
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 7, marginBottom: 10 }}>
              {DICE_PRESETS.map(preset => (
                <TouchableOpacity
                  key={preset.formula}
                  testID={`dice-roller-preset-${preset.label}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Roll ${preset.label}`}
                  disabled={busy}
                  onPress={() => void roll(preset.formula)}
                  style={{
                    flex: 1,
                    minHeight: 42,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1,
                    borderColor: colors.primary + '88',
                    borderRadius: colors.radius,
                    backgroundColor: colors.background,
                    opacity: busy ? 0.55 : 1,
                  }}
                >
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11 }}>{preset.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 7 }}>
              <TextInput
                testID="dice-roller-formula"
                accessibilityLabel="Custom dice formula"
                value={formula}
                onChangeText={value => { setFormula(value); setError(''); }}
                placeholder="Example: 2d6+3"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={() => void roll(formula)}
                style={{
                  flex: 1,
                  minHeight: 42,
                  paddingHorizontal: 11,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                  backgroundColor: colors.background,
                  color: colors.foreground,
                  fontFamily: 'Inter_500Medium',
                  fontSize: 13,
                }}
              />
              <TouchableOpacity
                testID="dice-roller-roll"
                accessibilityRole="button"
                accessibilityLabel={activeSecretMode ? 'Roll privately for the GM' : 'Roll publicly'}
                disabled={busy}
                onPress={() => void roll(formula)}
                style={{
                  minHeight: 42,
                  minWidth: 88,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 12,
                  borderRadius: colors.radius,
                  backgroundColor: colors.primary,
                  opacity: busy ? 0.55 : 1,
                }}
              >
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
                  {busy ? 'ROLLING…' : 'ROLL'}
                </Text>
              </TouchableOpacity>
            </View>

            {error ? <Text testID="dice-roller-error" style={{ color: colors.destructive, fontSize: 10, lineHeight: 15, marginBottom: 6 }}>{error}</Text> : null}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingBottom: 4 }}>
              {visibleHistory.length ? visibleHistory.map(entry => (
                <View
                  key={entry.id}
                  testID={entry.secret ? 'dice-roller-secret-result' : 'dice-roller-public-result'}
                  style={{ padding: 9, borderWidth: 1, borderColor: entry.secret ? colors.primary : colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}
                >
                  <Text selectable style={{ color: entry.secret ? colors.primary : colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 11, lineHeight: 17 }}>
                    {entry.text}
                  </Text>
                </View>
              )) : (
                <Text style={{ color: colors.mutedForeground, fontSize: 10, paddingVertical: 7 }}>
                  Tap a die or enter an NdX+Y formula.
                </Text>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
