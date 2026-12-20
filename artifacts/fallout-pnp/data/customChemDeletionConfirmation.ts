export interface CustomChemDeletionTag {
  id: string;
  label: string;
}

export interface CustomChemDeletionAlertButton {
  text: string;
  style?: 'cancel' | 'destructive';
  onPress?: () => void;
}

interface RequestCustomChemDeletionConfirmationOptions {
  platform: 'web' | 'native';
  title: string;
  message: string;
  cancelLabel: string;
  confirmLabel: string;
  confirmWeb: (title: string, message: string) => boolean | Promise<boolean>;
  showNativeAlert: (title: string, message: string, buttons: CustomChemDeletionAlertButton[]) => void;
  onConfirm: () => void;
}

export function buildCustomChemDeletionMessage(
  chemName: string,
  tags: readonly CustomChemDeletionTag[],
): string {
  const tagList = tags.map(tag => `• ${tag.label} (ID: ${tag.id})`).join('\n');
  return `Deleting ${chemName} will remove this custom chem. It is used by these campaign chem tags:\n${tagList}\nThe tags and their chem IDs will remain unchanged. Continue?`;
}

/** Route chem-tag warnings through the platform's real confirmation UI. */
export function requestCustomChemDeletionConfirmation({
  platform,
  title,
  message,
  cancelLabel,
  confirmLabel,
  confirmWeb,
  showNativeAlert,
  onConfirm,
}: RequestCustomChemDeletionConfirmationOptions): void {
  if (platform === 'web') {
    const answer = confirmWeb(title, message);
    if (typeof answer === 'boolean') { if (answer) onConfirm(); }
    else void answer.then(confirmed => { if (confirmed) onConfirm(); });
    return;
  }

  showNativeAlert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}
