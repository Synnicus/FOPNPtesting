import type { Character } from '@/context/types';

export type CharacterListSectionKey = 'players' | 'npcs' | 'vehicles';

export interface CharacterListSection {
  key: CharacterListSectionKey;
  title: string;
  data: Character[];
}

export function getCharacterListSectionKey(
  character: Pick<Character, 'type' | 'vehicle'>,
): CharacterListSectionKey {
  if (character.vehicle) return 'vehicles';
  return character.type === 'pc' ? 'players' : 'npcs';
}

export function createCharacterListSections(
  characters: readonly Character[],
): CharacterListSection[] {
  const groups: CharacterListSection[] = [
    {
      key: 'players',
      title: 'Player Characters',
      data: characters.filter(character => getCharacterListSectionKey(character) === 'players'),
    },
    {
      key: 'npcs',
      title: 'NPCs / Enemies',
      data: characters.filter(character => getCharacterListSectionKey(character) === 'npcs'),
    },
    {
      key: 'vehicles',
      title: 'Vehicles',
      data: characters.filter(character => getCharacterListSectionKey(character) === 'vehicles'),
    },
  ];
  return groups.filter(section => section.data.length > 0);
}

export function getCharacterListSectionMembers(
  characters: readonly Character[],
  target: Pick<Character, 'type' | 'vehicle'>,
): Character[] {
  const targetSection = getCharacterListSectionKey(target);
  return characters.filter(character => getCharacterListSectionKey(character) === targetSection);
}
