import { Platform } from 'react-native';
import { LocalizedAlert, localizedConfirm } from '@/components/LocalizedText';
import { portableFileNeedsSizeWarning } from '@/data/portableExports';

export type LargeJsonFileAction = 'download' | 'upload' | 'load';

export function confirmLargeJsonFile(
  sizeBytesOrTextLength: number,
  action: LargeJsonFileAction,
): Promise<boolean> {
  if (!portableFileNeedsSizeWarning(sizeBytesOrTextLength)) return Promise.resolve(true);

  const sizeMiB = (sizeBytesOrTextLength / (1024 * 1024)).toFixed(1);
  const actionDescription = action === 'download'
    ? 'download and load'
    : action === 'upload'
      ? 'read, validate, and load'
      : 'load';
  const title = 'Large JSON file';
  const message = `This file is approximately ${sizeMiB} MiB. Larger files can take longer to ${actionDescription}. Continue?`;

  if (Platform.OS === 'web') {
    return Promise.resolve(localizedConfirm(title, message));
  }

  return new Promise(resolve => {
    let settled = false;
    const settle = (confirmed: boolean) => {
      if (settled) return;
      settled = true;
      resolve(confirmed);
    };
    LocalizedAlert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => settle(false) },
        { text: action === 'download' ? 'Download' : 'Continue', onPress: () => settle(true) },
      ],
      { cancelable: true, onDismiss: () => settle(false) },
    );
  });
}
