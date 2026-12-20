export type VehicleMountRemovalButton = {
  text: string;
  style?: 'cancel' | 'destructive';
  onPress?: () => void;
};

export function requestVehicleWeaponSlotRemovalConfirmation({
  platform,
  slot,
  weaponName,
  confirmWeb,
  showNativeAlert,
  onConfirm,
}: {
  platform: 'web' | 'native';
  slot: { id: string; name: string; weaponId?: string; quantity: number };
  weaponName?: string;
  confirmWeb: (title: string, message: string) => boolean | Promise<boolean>;
  showNativeAlert: (title: string, message: string, buttons: VehicleMountRemovalButton[]) => void;
  onConfirm: () => void;
}) {
  if (!slot.weaponId && slot.quantity <= 1) {
    onConfirm();
    return;
  }

  const weaponDescription = slot.weaponId ? weaponName ?? 'an assigned weapon' : 'no weapon assigned';
  const quantityDescription = slot.quantity > 1 ? ` (${slot.quantity} mounted)` : '';
  const message = `“${slot.name || 'Weapon mount'}” has ${weaponDescription}${quantityDescription}. Removing it will discard this mount and its assignment.`;
  const confirm = () => onConfirm();

  if (platform === 'web') {
    const answer = confirmWeb('Remove weapon mount?', message);
    if (typeof answer === 'boolean') { if (answer) confirm(); }
    else void answer.then(confirmed => { if (confirmed) confirm(); });
    return;
  }

  showNativeAlert('Remove weapon mount?', message, [
    { text: 'CANCEL', style: 'cancel' },
    { text: 'REMOVE', style: 'destructive', onPress: confirm },
  ]);
}
