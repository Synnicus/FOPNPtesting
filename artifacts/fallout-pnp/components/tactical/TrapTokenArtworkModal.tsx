import React, { useMemo, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Image, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import type { Weapon } from '@/context/types';
import {
  defaultTrapIconId,
  isTrapIconId,
  trapIconAsset,
  TRAP_ICON_IDS,
  type TrapArtworkOverride,
} from '@/data/trapArtwork';
import type { TacticalBoard } from '@/data/tacticalBoard';
import { useColors } from '@/hooks/useColors';
import { pickBoardImage } from './boardAssets';
import { tr } from './i18n';

const ICON_LABELS: Record<string, string> = {
  bullhorn_trap: 'Bullhorn',
  silent_alarm: 'Silent Alarm',
  gas_trap: 'Gas Trap',
  poison_needle: 'Poison Needle',
  pit_of_spikes: 'Pit of Spikes',
  explosive_trap: 'Explosive Trap',
  claymore_trap: 'Claymore',
  t13_antipersonnel_mine: 'T13 Mine',
  t45_se_antivehicle_mine: 'T45 Mine',
  generic_trap: 'Generic Trap',
};

export default function TrapTokenArtworkModal({
  weapon,
  board,
  artwork,
  onClose,
  onSave,
}: {
  weapon: Weapon;
  board: TacticalBoard;
  artwork?: TrapArtworkOverride;
  onClose: () => void;
  onSave: (artwork: TrapArtworkOverride) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<TrapArtworkOverride>(() => ({
    iconId: isTrapIconId(artwork?.iconId) ? artwork.iconId : defaultTrapIconId(weapon.id),
    imageDataUri: artwork?.imageDataUri,
    scale: artwork?.scale ?? 1,
  }));
  const [notice, setNotice] = useState('');
  const previewSource = useMemo(
    () => draft.imageDataUri ? { uri: draft.imageDataUri } : trapIconAsset(draft.iconId),
    [draft.imageDataUri, draft.iconId],
  );

  const uploadCustomImage = async () => {
    const picked = await pickBoardImage(board, artwork?.imageDataUri?.length ?? 0);
    if (!picked) return;
    if ('error' in picked) {
      setNotice(picked.error);
      return;
    }
    setNotice('');
    setDraft(current => ({ ...current, imageDataUri: picked.uri }));
  };

  const setScale = (delta: number) => {
    setDraft(current => ({
      ...current,
      scale: Math.min(2, Math.max(0.5, Math.round(((current.scale ?? 1) + delta) * 10) / 10)),
    }));
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: colors.background }}>
        <View style={{
          minHeight: 58,
          paddingHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 14, letterSpacing: 1 }}>
              TRAP TOKEN ARTWORK
            </Text>
            <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 11 }}>
              {weapon.name}
            </Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={tr('Close')}
            testID="trap-art-close"
            onPress={onClose}
            style={{ padding: 10 }}
          >
            <Feather name="x" size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 28 }}>
          <View style={{ alignItems: 'center', gap: 8, paddingVertical: 8 }}>
            <View style={{
              width: 108,
              height: 108,
              borderRadius: 54,
              borderWidth: 2,
              borderColor: colors.primary,
              backgroundColor: colors.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Image
                source={previewSource}
                resizeMode="contain"
                style={{
                  width: 84,
                  height: 84,
                  tintColor: draft.imageDataUri ? undefined : colors.primary,
                  transform: [{ scale: draft.scale ?? 1 }],
                }}
              />
            </View>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, textAlign: 'center' }}>
              Choose the art used for this trap when it is placed on the tactical board.
            </Text>
          </View>

          <View style={{ gap: 9 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>
              BUILT-IN SILHOUETTES
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {TRAP_ICON_IDS.map(iconId => {
                const selected = !draft.imageDataUri && draft.iconId === iconId;
                return (
                  <TouchableOpacity
                    key={iconId}
                    testID={`trap-art-icon-${iconId}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={tr(ICON_LABELS[iconId])}
                    onPress={() => {
                      setNotice('');
                      setDraft(current => ({ ...current, iconId, imageDataUri: undefined }));
                    }}
                    style={{
                      width: '31%',
                      minWidth: 92,
                      minHeight: 82,
                      padding: 7,
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      borderRadius: 6,
                      backgroundColor: selected ? colors.primary + '18' : colors.card,
                    }}
                  >
                    <Image
                      source={trapIconAsset(iconId)}
                      resizeMode="contain"
                      style={{ width: 42, height: 42, tintColor: colors.primary }}
                    />
                    <Text numberOfLines={1} style={{ color: selected ? colors.primary : colors.foreground, fontSize: 9 }}>
                      {ICON_LABELS[iconId]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 9 }}>
            <TouchableOpacity
              accessibilityRole="button"
              testID="trap-art-upload"
              onPress={uploadCustomImage}
              style={{
                minHeight: 46,
                paddingHorizontal: 12,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                borderWidth: 1,
                borderColor: colors.primary,
                borderRadius: 6,
                backgroundColor: colors.card,
              }}
            >
              <Feather name="upload" size={15} color={colors.primary} />
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.6 }}>
                {draft.imageDataUri ? 'REPLACE CUSTOM IMAGE' : 'UPLOAD CUSTOM IMAGE'}
              </Text>
            </TouchableOpacity>
            {draft.imageDataUri ? (
              <TouchableOpacity
                accessibilityRole="button"
                testID="trap-art-remove-custom"
                onPress={() => setDraft(current => ({ ...current, imageDataUri: undefined }))}
                style={{ alignSelf: 'center', padding: 7 }}
              >
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                  USE BUILT-IN ART INSTEAD
                </Text>
              </TouchableOpacity>
            ) : null}
            {notice ? <Text style={{ color: colors.warning, fontSize: 10 }}>{notice}</Text> : null}
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>
              TOKEN SCALE
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={tr('Decrease scale')}
                testID="trap-art-scale-down"
                onPress={() => setScale(-0.1)}
                disabled={(draft.scale ?? 1) <= 0.5}
                style={{ padding: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 5, opacity: (draft.scale ?? 1) <= 0.5 ? 0.45 : 1 }}
              >
                <Feather name="minus" size={16} color={colors.primary} />
              </TouchableOpacity>
              <Text testID="trap-art-scale-value" style={{ minWidth: 54, color: colors.foreground, textAlign: 'center', fontFamily: 'Inter_700Bold' }}>
                {Math.round((draft.scale ?? 1) * 100)}%
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={tr('Increase scale')}
                testID="trap-art-scale-up"
                onPress={() => setScale(0.1)}
                disabled={(draft.scale ?? 1) >= 2}
                style={{ padding: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 5, opacity: (draft.scale ?? 1) >= 2 ? 0.45 : 1 }}
              >
                <Feather name="plus" size={16} color={colors.primary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.mutedForeground, textAlign: 'center', fontSize: 9 }}>
              50% – 200%
            </Text>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            testID="trap-art-reset"
            onPress={() => {
              setNotice('');
              setDraft({ iconId: defaultTrapIconId(weapon.id), scale: 1 });
            }}
            style={{ alignSelf: 'center', paddingVertical: 7, paddingHorizontal: 10 }}
          >
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
              RESET TO THIS TRAP’S BUILT-IN ART
            </Text>
          </TouchableOpacity>
        </ScrollView>

        <View style={{ paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
          <TouchableOpacity
            accessibilityRole="button"
            testID="trap-art-save"
            onPress={() => onSave({
              iconId: draft.iconId,
              imageDataUri: draft.imageDataUri,
              scale: draft.scale ?? 1,
            })}
            style={{
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 6,
              backgroundColor: colors.primary,
            }}
          >
            <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>
              SAVE ARTWORK
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
