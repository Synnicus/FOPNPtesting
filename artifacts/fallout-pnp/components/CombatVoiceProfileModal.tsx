import React, { useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { useAudioPlayer } from 'expo-audio';
import { Feather } from '@expo/vector-icons';
import { LocalizedAlert as Alert, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { useApp } from '@/context/AppContext';
import type { CombatVoiceProfileId, CustomCombatVoiceProfile } from '@/context/types';
import { COMBAT_VOICE_PROFILES, getCombatVoiceProfile } from '@/data/combatSoundProfiles';
import { getCombatVoiceSoundAssets } from '@/data/combatSoundAssets';
import {
  isCustomCombatVoiceProfileCollection,
  MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES,
  MAX_CUSTOM_COMBAT_VOICE_PROFILES,
} from '@/data/combatVoiceProfiles';

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    result += BASE64[a >> 2] + BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)]
      + (b === undefined ? '=' : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)])
      + (c === undefined ? '=' : BASE64[c & 63]);
  }
  return result;
}

async function chooseAudioFile(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'audio/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  if (asset.size && asset.size > MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES) {
    Alert.alert('Audio file is too large', 'Choose a hit or down clip under 6 MB.');
    return null;
  }
  const extension = asset.name.toLowerCase().split('.').pop();
  const mimeType = asset.mimeType?.toLowerCase()
    ?? ({ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm' } as Record<string, string>)[extension ?? ''];
  if (!mimeType || !/^audio\/(?:mpeg|mp3|wav|x-wav|ogg|aac|mp4|webm)$/.test(mimeType)) {
    Alert.alert('Unsupported audio file', 'Choose an MP3, WAV, OGG, AAC, M4A, or WebM audio clip.');
    return null;
  }
  let bytes: Uint8Array;
  if (Platform.OS === 'web') {
    const browserFile = (asset as typeof asset & { file?: globalThis.File }).file;
    if (!browserFile) {
      Alert.alert('Could not read audio', 'Try selecting the audio file again.');
      return null;
    }
    bytes = new Uint8Array(await browserFile.arrayBuffer());
  } else {
    bytes = new Uint8Array(await new ExpoFile(asset.uri).bytes());
  }
  if (bytes.byteLength > MAX_CUSTOM_COMBAT_VOICE_AUDIO_BYTES) {
    Alert.alert('Audio file is too large', 'Choose a hit or down clip under 6 MB.');
    return null;
  }
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

export function CombatVoiceProfileModal({
  visible,
  selectedId,
  customProfiles,
  onSelect,
  onSaveProfiles,
  onClose,
  allowManageProfiles = true,
}: {
  visible: boolean;
  selectedId: CombatVoiceProfileId;
  customProfiles: CustomCombatVoiceProfile[];
  onSelect: (id: CombatVoiceProfileId) => void;
  onSaveProfiles: (profiles: CustomCombatVoiceProfile[]) => void;
  onClose: () => void;
  allowManageProfiles?: boolean;
}) {
  const colors = useColors();
  const { combatVoiceVolume } = useApp();
  const previewPlayer = useAudioPlayer(null);
  const [editingProfile, setEditingProfile] = useState<CustomCombatVoiceProfile | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [hitAudioDataUri, setHitAudioDataUri] = useState('');
  const [downAudioDataUri, setDownAudioDataUri] = useState('');

  useEffect(() => {
    if (visible) return;
    setEditingProfile(null);
    setIsCreating(false);
  }, [visible]);

  const beginNewProfile = () => {
    setEditingProfile(null);
    setIsCreating(true);
    setLabel('');
    setDescription('');
    setHitAudioDataUri('');
    setDownAudioDataUri('');
  };
  const beginEditProfile = (profile: CustomCombatVoiceProfile) => {
    setEditingProfile(profile);
    setIsCreating(true);
    setLabel(profile.label);
    setDescription(profile.description);
    setHitAudioDataUri(profile.hitAudioDataUri);
    setDownAudioDataUri(profile.downAudioDataUri);
  };
  const preview = (source?: number | string) => {
    if (source === undefined) return;
    previewPlayer.volume = 0.54 * combatVoiceVolume;
    previewPlayer.replace(source);
    previewPlayer.play();
  };
  const saveProfile = () => {
    if (!label.trim()) {
      Alert.alert('Name required', 'Give this sound profile a name.');
      return;
    }
    if (!hitAudioDataUri || !downAudioDataUri) {
      Alert.alert('Two clips required', 'Add both a hit sound and a down sound.');
      return;
    }
    const nextProfile: CustomCombatVoiceProfile = {
      id: editingProfile?.id ?? `voice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      label: label.trim().slice(0, 80),
      description: description.trim().slice(0, 300),
      hitAudioDataUri,
      downAudioDataUri,
    };
    const nextProfiles = editingProfile
      ? customProfiles.map(profile => profile.id === editingProfile.id ? nextProfile : profile)
      : [...customProfiles, nextProfile];
    if (!isCustomCombatVoiceProfileCollection(nextProfiles)) {
      Alert.alert('Profile storage limit reached', `Campaign sound profiles are limited to ${MAX_CUSTOM_COMBAT_VOICE_PROFILES} profiles and 20 MB of audio.`);
      return;
    }
    onSaveProfiles(nextProfiles);
    setIsCreating(false);
    setEditingProfile(null);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={isCreating ? () => setIsCreating(false) : onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'flex-end' }}>
        <View style={{ maxHeight: '94%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              {isCreating && (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to sound profiles" onPress={() => setIsCreating(false)} style={{ padding: 4 }}>
                  <Feather name="arrow-left" size={18} color={colors.primary} />
                </TouchableOpacity>
              )}
              <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.5 }}>
                {isCreating ? (editingProfile ? 'EDIT SOUND PROFILE' : 'NEW SOUND PROFILE') : 'CHOOSE SOUND PROFILE'}
              </Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close sound profiles" onPress={onClose} style={{ padding: 4 }}>
              <Feather name="x" size={21} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          {isCreating ? (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
              <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16 }}>
                Add two short audio clips. They are saved in this campaign and included in campaign JSON exports.
              </Text>
              <View style={{ gap: 6 }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>PROFILE NAME</Text>
                <TextInput value={label} onChangeText={setLabel} maxLength={80} placeholder="Name this sound profile" style={{ color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: colors.radius, padding: 10 }} />
              </View>
              <View style={{ gap: 6 }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>DESCRIPTION</Text>
                <TextInput value={description} onChangeText={setDescription} maxLength={300} placeholder="Optional notes about this voice" style={{ color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: colors.radius, padding: 10 }} />
              </View>
              {([
                { kind: 'hit', title: 'HIT SOUND', value: hitAudioDataUri, set: setHitAudioDataUri },
                { kind: 'down', title: 'DOWN SOUND', value: downAudioDataUri, set: setDownAudioDataUri },
              ] as const).map(item => (
                <View key={item.kind} style={{ gap: 7, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
                  <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 1 }}>{item.title}</Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>{item.value ? 'Audio clip ready' : 'No clip selected'}</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity accessibilityRole="button" onPress={async () => {
                      try {
                        const uri = await chooseAudioFile();
                        if (uri) item.set(uri);
                      } catch {
                        Alert.alert('Could not read audio', 'Choose a supported audio file and try again.');
                      }
                    }} style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}>
                      <Text style={{ color: colors.foreground, fontSize: 10, fontFamily: 'Inter_700Bold' }}>{item.value ? 'REPLACE AUDIO' : 'CHOOSE AUDIO'}</Text>
                    </TouchableOpacity>
                    {!!item.value && (
                      <TouchableOpacity accessibilityRole="button" onPress={() => preview(item.value)} style={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius }}>
                        <Feather name="play" size={14} color={colors.primary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
              <TouchableOpacity accessibilityRole="button" onPress={saveProfile} style={{ alignItems: 'center', padding: 12, borderRadius: colors.radius, backgroundColor: colors.primary }}>
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 }}>SAVE SOUND PROFILE</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={{ padding: 14, gap: 8 }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16 }}>
                Select any built-in creature or character profile, or add and manage campaign-specific profiles.
              </Text>
              {[...COMBAT_VOICE_PROFILES, ...customProfiles].map(profile => {
                const sources = getCombatVoiceSoundAssets(profile.id, customProfiles);
                const isCustom = customProfiles.some(custom => custom.id === profile.id);
                const selected = selectedId === profile.id;
                return (
                  <View key={profile.id} style={{ padding: 10, gap: 8, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, borderRadius: colors.radius, backgroundColor: colors.background }}>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { onSelect(profile.id); onClose(); }} style={{ gap: 3 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ flex: 1, color: selected ? colors.primary : colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>{profile.label}</Text>
                        {selected && <Feather name="check" size={16} color={colors.primary} />}
                      </View>
                      <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 14 }}>{profile.description}</Text>
                    </TouchableOpacity>
                    <View style={{ flexDirection: 'row', gap: 7 }}>
                      {(['hit', 'down'] as const).map(kind => (
                        <TouchableOpacity key={kind} accessibilityRole="button" onPress={() => preview(sources?.[kind])} style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}>
                          <Text style={{ color: colors.mutedForeground, fontSize: 9, fontFamily: 'Inter_700Bold' }}>PREVIEW {kind.toUpperCase()}</Text>
                        </TouchableOpacity>
                      ))}
                      {isCustom && allowManageProfiles && (
                        <>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${profile.label}`} onPress={() => beginEditProfile(profile as CustomCombatVoiceProfile)} style={{ paddingHorizontal: 10, justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}>
                            <Feather name="edit-2" size={13} color={colors.primary} />
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Delete ${profile.label}`} onPress={() => {
                            Alert.alert('Delete sound profile?', `${profile.label} will be removed from this campaign. Existing assignments will use their normal Bestiary/race default.`, [
                              { text: 'Cancel', style: 'cancel' },
                              { text: 'Delete', style: 'destructive', onPress: () => onSaveProfiles(customProfiles.filter(item => item.id !== profile.id)) },
                            ]);
                          }} style={{ paddingHorizontal: 10, justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}>
                            <Feather name="trash-2" size={13} color={colors.destructive} />
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  </View>
                );
              })}
              {allowManageProfiles && <TouchableOpacity accessibilityRole="button" onPress={beginNewProfile} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderWidth: 1, borderColor: colors.primary, borderStyle: 'dashed', borderRadius: colors.radius }}>
                <Feather name="plus" size={15} color={colors.primary} />
                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 }}>ADD CUSTOM SOUND PROFILE</Text>
              </TouchableOpacity>}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}
