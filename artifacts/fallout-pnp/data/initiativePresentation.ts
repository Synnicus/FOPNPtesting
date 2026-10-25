export interface InitiativeRoleIds {
  activeId: string | null;
  attackerId: string | null;
  defenderId: string | null;
  focusedId: string | null;
}

export function getInitiativeRoleStates(characterId: string, roles: InitiativeRoleIds) {
  return {
    isActive: roles.activeId === characterId,
    isAttacker: roles.attackerId === characterId,
    isTarget: roles.defenderId === characterId,
    isFocused: roles.focusedId === characterId,
  };
}

export function getInitiativeAutoScrollOffset(
  item: { x: number; width: number } | undefined,
  currentOffset: number,
  viewportWidth: number,
  margin = 8,
): number | null {
  if (!item || viewportWidth <= 0) return null;

  const visibleLeft = currentOffset;
  const visibleRight = currentOffset + viewportWidth;
  const itemRight = item.x + item.width;
  if (item.x >= visibleLeft + margin && itemRight <= visibleRight - margin) return null;
  if (item.x < visibleLeft + margin) return Math.max(0, item.x - margin);
  return Math.max(0, itemRight - viewportWidth + margin);
}
