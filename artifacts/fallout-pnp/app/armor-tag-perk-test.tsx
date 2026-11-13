import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { Armor, Character, CustomPerkDefinition } from '@/context/types';
import { BUILT_IN_ARMOR } from '@/data/armor';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import CombatScreen from './(tabs)/index';

const ATTACKER_ID = 'browser-armor-tag-perk-attacker';
const DEFENDER_ID = 'browser-armor-tag-perk-defender';
const PERK_ID = 'browser-armor-tag-perk';
const TAG_ID = 'browser-campaign-armor-tag';
const TAGGED_ARMOR_ID = 'browser-tagged-armor';
const REPLACEMENT_ARMOR_ID = 'browser-untagged-armor';
const WEAPON_ID = '10mm_pistol';
const ARMOR_CHANGE_EVENT = 'armor-tag-perk-change';

function createArmor(id: string, name: string, base: Armor, tags: string[]): Armor {
  return {
    ...base,
    id,
    name,
    tags,
    isCustom: true,
    effects: { special: {}, skills: {} },
  };
}

function createCharacters(perkId: string): [Character, Character] {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  if (!sample) throw new Error('Armor-tag browser regression requires the Maverick premade character.');

  const attacker: Character = {
    ...createCharacterFromPremade(sample, ATTACKER_ID),
    name: 'Armor Tag Attacker',
    race: 'human',
    traits: [],
    skills: { ...sample.skills, smallGuns: 40 },
    special: { ...sample.special, agility: 1, luck: 5 },
    perks: [{ perkId, rank: 1 }],
    currentAP: 7,
    maxAP: 7,
    armorClass: 0,
    equippedWeaponId: WEAPON_ID,
    rightHandWeaponId: WEAPON_ID,
    leftHandWeaponId: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    weaponAmmoStates: [{ weaponId: WEAPON_ID, currentAmmo: 12, conditionBoxes: 0 }],
  };
  const defender: Character = {
    ...createCharacterFromPremade(sample, DEFENDER_ID),
    name: 'Armor Tag Defender',
    race: 'human',
    traits: [],
    perks: [],
    special: { ...sample.special, agility: 1 },
    armorClass: 0,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    weaponAmmoStates: [],
  };
  return [attacker, defender];
}

export default function ArmorTagPerkTestScreen() {
  const app = useApp();
  const seeded = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;
    const baseArmor = BUILT_IN_ARMOR.find(item => item.slot === 'body');
    const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
    if (!baseArmor || !sample) throw new Error('Armor-tag browser regression fixtures are unavailable.');

    const taggedArmor = createArmor(TAGGED_ARMOR_ID, 'Campaign Tagged Vest', baseArmor, [TAG_ID]);
    const replacementArmor = createArmor(REPLACEMENT_ARMOR_ID, 'Plain Replacement Vest', baseArmor, []);
    const perk: CustomPerkDefinition = {
      id: PERK_ID,
      name: 'Armor Focus',
      description: 'A bonus while wearing the tagged vest.',
      category: 'combat',
      minLevel: 1,
      maxRanks: 1,
      programmatic: true,
      conditions: { armorTags: [TAG_ID] },
      effects: [{ id: 'armor-focus-to-hit', kind: 'toHit', value: 12 }],
    };
    app.saveCustomRules({
      customWeaponMods: [],
      customPerks: [perk],
      campaignRuleTags: [{ id: TAG_ID, label: 'Campaign Armor Focus', appliesTo: 'armor' }],
    });
    app.addCustomArmor(taggedArmor);
    app.addCustomArmor(replacementArmor);
    const [attacker, defender] = createCharacters(PERK_ID);
    app.addCharacter(attacker);
    app.addCharacter(defender);
  }, [app.loaded, app.addCharacter, app.addCustomArmor, app.saveCustomRules]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || typeof window === 'undefined') return;
    const changeArmor = (event: Event) => {
      const armorId = (event as CustomEvent<{ armorId: string | null }>).detail?.armorId;
      const attacker = app.characters.find(character => character.id === ATTACKER_ID);
      if (!attacker) return;
      app.updateCharacter({ ...attacker, equippedBodyArmorId: armorId || undefined });
    };
    window.addEventListener(ARMOR_CHANGE_EVENT, changeArmor);
    return () => window.removeEventListener(ARMOR_CHANGE_EVENT, changeArmor);
  }, [app.characters, app.updateCharacter]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const attacker = app.characters.find(character => character.id === ATTACKER_ID);
  const defender = app.characters.find(character => character.id === DEFENDER_ID);
  return (
    <View style={{ flex: 1 }}>
      <Text testID="armor-tag-perk-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: !!attacker && !!defender && app.customArmor.length >= 2 && app.customPerks.some(perk => perk.id === PERK_ID),
          attackerArmorId: attacker?.equippedBodyArmorId ?? null,
        })}
      </Text>
      <CombatScreen />
    </View>
  );
}
