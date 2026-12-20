import type { AlertButton, AlertOptions } from 'react-native';
import { getActiveLocale, translateText } from '@/data/localization';
import { pipBoyDialog } from '@/data/pipBoyDialogService';

/** Drop-in replacement for react-native's Alert that renders the in-app Pip-Boy dialog on every platform. */
export const Alert = {
  alert(title?: string, message?: string, buttons?: AlertButton[], _options?: AlertOptions): void {
    const locale = getActiveLocale();
    void pipBoyDialog.choice(
      title ? translateText(title, locale) : '',
      message ? translateText(message, locale) : undefined,
      buttons?.map(button => ({
        text: button.text ? translateText(button.text, locale) : 'OK',
        style: button.style,
        onPress: button.onPress ? () => button.onPress?.() : undefined,
      })),
    );
  },
};
