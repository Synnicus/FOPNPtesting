import type { Character } from '../../context/types.ts';

/** Explicitly preserve a character's custom 2D sprite when local game models are active. */
export function shouldUseFo3CharacterModel(
  character: Pick<Character, 'boardAppearance'>,
  fo3AssetsActive: boolean,
): boolean {
  return fo3AssetsActive && character.boardAppearance?.styleOverride !== true;
}
