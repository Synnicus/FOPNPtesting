import React, { useEffect, useRef } from 'react';
import { Platform, Text, View } from 'react-native';
import EquipmentScreen from './(tabs)/equipment';
import { useApp } from '@/context/AppContext';
import type { CustomCombatWeaponSoundProfile } from '@/context/types';
import { getWeaponById } from '@/data/weapons';

const WEAPON_ID = 'browser-sound-edit-weapon';
const PROFILE_ID = 'browser-sound-edit-profile';
const PROFILE_BYTES = 5 * 1024 * 1024;

function createSilentWavDataUri(size: number): Promise<string> {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
  };
  writeText(0, 'RIFF');
  view.setUint32(4, size - 8, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, size - 44, true);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not prepare the weapon sound browser fixture.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(new Blob([bytes], { type: 'audio/wav' }));
  });
}

export default function EquipmentWeaponSoundTestScreen() {
  const app = useApp();
  const seeded = useRef(false);
  const originalAudioUri = useRef('');

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;
    void (async () => {
      const baseWeapon = getWeaponById('10mm_pistol');
      if (!baseWeapon) throw new Error('The weapon sound editor fixture requires the built-in 10mm pistol.');

      const audioDataUri = await createSilentWavDataUri(PROFILE_BYTES);
      originalAudioUri.current = audioDataUri;
      const profiles: CustomCombatWeaponSoundProfile[] = [
        { id: PROFILE_ID, label: 'Browser Sound Original', audioDataUri },
        ...['one', 'two', 'three'].map((suffix, index) => ({
          id: `browser-sound-edit-filler-${suffix}`,
          label: `Browser Sound Filler ${index + 1}`,
          audioDataUri,
        })),
      ];
      app.saveCustomCombatWeaponSoundProfiles(profiles);
      app.addCustomWeapon({
        ...baseWeapon,
        id: WEAPON_ID,
        name: 'Browser Sound Test Weapon',
        isCustom: true,
        combatSoundProfileId: PROFILE_ID,
      });
    })().catch(error => {
      console.error('Could not seed the weapon sound editor browser fixture.', error);
    });
  }, [app.addCustomWeapon, app.loaded, app.saveCustomCombatWeaponSoundProfiles]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const weapon = app.customWeapons.find(item => item.id === WEAPON_ID);
  const profile = app.customCombatWeaponSoundProfiles.find(item => item.id === PROFILE_ID);
  const state = {
    ready: app.loaded && app.customCombatWeaponSoundProfiles.length === 4 && !!weapon && !!profile,
    weaponId: weapon?.id,
    profileId: weapon?.combatSoundProfileId,
    profileLabel: profile?.label,
    audioChanged: !!profile && profile.audioDataUri !== originalAudioUri.current,
    durationMs: profile?.durationMs,
  };

  return (
    <View style={{ flex: 1 }}>
      <Text testID="equipment-weapon-sound-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify(state)}
      </Text>
      <EquipmentScreen />
    </View>
  );
}
