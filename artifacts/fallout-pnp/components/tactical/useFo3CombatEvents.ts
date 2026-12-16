import { useEffect, useRef } from 'react';
import type { Character } from '@/context/types';
import { sendFo3CombatEvent, setFo3RestingStance } from './fo3Standee';

interface Snapshot {
  hp: number;
  position: Character['position'];
  weaponId: string | undefined;
  ammo: Map<string, number>;
}

function snapshotOf(character: Character): Snapshot {
  return {
    hp: character.currentHp,
    position: character.position,
    weaponId: character.rightHandWeaponId ?? character.equippedWeaponId,
    ammo: new Map((character.weaponAmmoStates ?? []).map(state => [state.weaponId, state.currentAmmo])),
  };
}

function stanceOf(character: Character): 'standing' | 'crouch' | 'prone' | 'unconscious' | 'dead' {
  if (character.currentHp <= -(character.maxHp ?? 0)) return 'dead';
  if (character.currentHp <= 0) return character.type === 'pc' ? 'unconscious' : 'dead';
  return character.position === 'prone' ? 'prone' : character.position === 'crouching' ? 'crouch' : 'standing';
}

/**
 * Turns character state changes into Fallout 3 / New Vegas animation events, so every flow
 * (calculator, visualizer, GM edits) animates without each action calling the controller.
 */
export function useFo3CombatEvents(
  active: boolean,
  characters: readonly Character[],
  attackerId: string | null | undefined,
  defenderId: string | null | undefined,
  isMeleeWeapon: (weaponId: string | undefined) => boolean,
): void {
  const previous = useRef(new Map<string, Snapshot>());
  const lastTargeting = useRef<string | null>(null);

  useEffect(() => {
    if (!active) { previous.current.clear(); return; }
    for (const character of characters) {
      const now = snapshotOf(character);
      const before = previous.current.get(character.id);
      const stance = stanceOf(character);
      setFo3RestingStance(character.id, stance);
      if (before) {
        const send = (event: Parameters<typeof sendFo3CombatEvent>[1]) => sendFo3CombatEvent(character.id, event);
        const wasStance = stanceOf({ ...character, currentHp: before.hp, position: before.position });
        if (stance !== wasStance) send({ type: 'stance', stance });
        else if (now.hp < before.hp && now.hp > 0) send({ type: 'hit' });
        else if (now.hp > before.hp && stance === 'standing') send({ type: 'stimpak' });
        if (now.weaponId !== before.weaponId && now.weaponId) send({ type: 'equip' });
        const weaponId = now.weaponId;
        if (weaponId) {
          const oldAmmo = before.ammo.get(weaponId);
          const newAmmo = now.ammo.get(weaponId);
          if (oldAmmo !== undefined && newAmmo !== undefined) {
            if (newAmmo > oldAmmo) send({ type: 'reload' });
            else if (newAmmo < oldAmmo) send({ type: isMeleeWeapon(weaponId) ? 'melee' : 'fire' });
          }
        }
      } else if (stance !== 'standing') {
        sendFo3CombatEvent(character.id, { type: 'stance', stance });
      }
      previous.current.set(character.id, now);
    }
  }, [active, characters, isMeleeWeapon]);

  useEffect(() => {
    if (!active) return;
    const key = attackerId && defenderId ? `${attackerId}>${defenderId}` : null;
    if (key && key !== lastTargeting.current && attackerId) sendFo3CombatEvent(attackerId, { type: 'aim' });
    if (!key && lastTargeting.current) sendFo3CombatEvent(lastTargeting.current.split('>')[0], { type: 'stop' });
    lastTargeting.current = key;
  }, [active, attackerId, defenderId]);
}
