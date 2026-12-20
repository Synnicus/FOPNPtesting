import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Modal, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { translateText } from '@/data/localization';
import {
  pipBoyDialog,
  registerPipBoyDialogHost,
  type PipBoyDialogRequest,
} from '@/data/pipBoyDialogService';

const PipBoyDialogContext = createContext(pipBoyDialog);

/** Await confirm/alert/prompt from any component; never uses browser dialogs. */
export function usePipBoyDialog() {
  return useContext(PipBoyDialogContext);
}

export function PipBoyDialogProvider({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  const [queue, setQueue] = useState<PipBoyDialogRequest[]>([]);
  const [value, setValue] = useState('');
  const active = queue[0] ?? null;

  useEffect(() => registerPipBoyDialogHost(request => setQueue(current => [...current, request])), []);
  useEffect(() => { setValue(active?.input?.defaultValue ?? ''); }, [active]);

  const finish = useCallback((index: number) => {
    if (!active) return;
    active.resolve({ index, value: active.input ? value : undefined });
    setQueue(current => current.slice(1));
  }, [active, value]);

  const cancelIndex = active ? Math.max(0, active.buttons.findIndex(button => button.style === 'cancel')) : 0;
  const stacked = !!active && (active.buttons.length > 2 || active.buttons.some(button => button.text.length > 16));
  const contextValue = useMemo(() => pipBoyDialog, []);

  return (
    <PipBoyDialogContext.Provider value={contextValue}>
      {children}
      {active ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => finish(cancelIndex)}>
          <View
            testID="pip-boy-dialog"
            accessibilityViewIsModal
            style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.82)', padding: 24, zIndex: 99999 }}
          >
            <View style={{ width: '100%', maxWidth: 400, backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: colors.primary, overflow: 'hidden' }}>
              <View style={{ padding: 20, gap: 10 }}>
                {active.title ? (
                  <Text accessibilityRole="header" style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.2 }}>
                    {active.title.toUpperCase()}
                  </Text>
                ) : null}
                {active.message ? (
                  <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 20 }}>{active.message}</Text>
                ) : null}
                {active.input ? (
                  <TextInput
                    testID="pip-boy-dialog-input"
                    value={value}
                    onChangeText={setValue}
                    autoFocus
                    selectTextOnFocus
                    placeholder={active.input.placeholder}
                    placeholderTextColor={colors.mutedForeground}
                    onSubmitEditing={() => finish(active.buttons.length - 1)}
                    style={{
                      borderWidth: 1, borderColor: colors.border, borderRadius: 6, padding: 10,
                      color: colors.foreground, backgroundColor: colors.background, fontFamily: 'Inter_400Regular', fontSize: 14,
                      ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : {}),
                    }}
                  />
                ) : null}
              </View>
              <View style={{ flexDirection: stacked ? 'column' : 'row', borderTopWidth: 1, borderTopColor: colors.border }}>
                {active.buttons.map((button, index) => {
                  const destructive = button.style === 'destructive';
                  const cancel = button.style === 'cancel';
                  return (
                    <TouchableOpacity
                      key={`${button.text}-${index}`}
                      testID={`pip-boy-dialog-button-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={translateText(button.text)}
                      onPress={() => finish(index)}
                      style={{
                        flex: stacked ? undefined : 1, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center',
                        ...(stacked
                          ? { borderTopWidth: index === 0 ? 0 : 1, borderTopColor: colors.border }
                          : { borderLeftWidth: index === 0 ? 0 : 1, borderLeftColor: colors.border }),
                      }}
                    >
                      <Text style={{
                        fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, textAlign: 'center',
                        color: destructive ? colors.destructive : cancel ? colors.mutedForeground : colors.primary,
                      }}>
                        {button.text.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </PipBoyDialogContext.Provider>
  );
}
