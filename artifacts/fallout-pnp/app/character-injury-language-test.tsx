import React, { useEffect, useRef } from 'react';
import { Platform, Text, View } from 'react-native';
import { useApp } from '@/context/AppContext';
import { useLocalization } from '@/context/LocalizationContext';
import type { Character, Injury } from '@/context/types';
import { translateText } from '@/data/localization';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import CharactersScreen from './(tabs)/characters';

const CHARACTER_ID = 'browser-injury-language-character';
const CHANGE_LOCALE_EVENT = 'browser-injury-language-change-locale';
const INJURY: Injury = {
  id: 'browser-injury-language-healed-injury',
  location: 'leftArm',
  severity: 'broken',
  description: 'Browser language test injury',
  toHitPenalty: 0,
  skillPenalty: {},
  movementPenalty: 0,
  isActive: false,
  source: 'browser-language-test',
};

function createFixtureCharacter(): Character {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  if (!sample) throw new Error('The injury-language browser test requires the Maverick premade character.');

  return {
    ...createCharacterFromPremade(sample, CHARACTER_ID),
    name: 'Injury Language Test',
    injuries: [{ ...INJURY }],
  };
}

export default function CharacterInjuryLanguageTestScreen() {
  const app = useApp();
  const { locale, setLocale } = useLocalization();
  const seeded = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;
    app.addCharacter(createFixtureCharacter());
  }, [app.loaded, app.addCharacter]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || typeof window === 'undefined') return;
    const changeLocale = (event: Event) => {
      const nextLocale = (event as CustomEvent<{ locale?: string }>).detail?.locale;
      if (nextLocale === 'fr') setLocale('fr');
    };
    window.addEventListener(CHANGE_LOCALE_EVENT, changeLocale);
    return () => window.removeEventListener(CHANGE_LOCALE_EVENT, changeLocale);
  }, [setLocale]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const character = app.characters.find(item => item.id === CHARACTER_ID);
  return (
    <View style={{ flex: 1 }}>
      <Text testID="character-injury-language-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: !!character,
          locale,
          expectedLabel: translateText('Healed', locale),
          injuries: character?.injuries ?? [],
        })}
      </Text>
      <CharactersScreen />
    </View>
  );
}
