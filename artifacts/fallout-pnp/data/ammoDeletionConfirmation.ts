export interface AmmoDeletionAlertButton {
  text: string;
  style?: 'cancel' | 'destructive';
  onPress?: () => void;
}

interface RequestCustomAmmoDeletionConfirmationOptions {
  platform: 'web' | 'native';
  title: string;
  message: string;
  cancelLabel: string;
  confirmLabel: string;
  confirmWeb: (title: string, message: string) => boolean;
  showNativeAlert: (title: string, message: string, buttons: AmmoDeletionAlertButton[]) => void;
  onConfirm: () => void;
}

/** Route the referenced-ammo warning through the platform's real confirmation UI. */
export function requestCustomAmmoDeletionConfirmation({
  platform,
  title,
  message,
  cancelLabel,
  confirmLabel,
  confirmWeb,
  showNativeAlert,
  onConfirm,
}: RequestCustomAmmoDeletionConfirmationOptions): void {
  if (platform === 'web') {
    if (confirmWeb(title, message)) onConfirm();
    return;
  }

  showNativeAlert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}
