/**
 * Promise-based in-app dialogs. Discord's Activity iframe blocks window.confirm/alert/prompt and
 * react-native-web's Alert is a no-op, so every confirmation routes through this queue instead.
 * PipBoyDialogProvider registers itself as the host and renders the active request.
 */
export interface PipBoyDialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: (value?: string) => void;
}

export interface PipBoyDialogRequest {
  title: string;
  message?: string;
  buttons: PipBoyDialogButton[];
  /** When set, a text field is shown and its value is passed to the pressed button. */
  input?: { defaultValue?: string; placeholder?: string };
  resolve: (result: { index: number; value?: string }) => void;
}

type DialogHost = (request: PipBoyDialogRequest) => void;

let host: DialogHost | null = null;
const pending: PipBoyDialogRequest[] = [];

export function registerPipBoyDialogHost(next: DialogHost | null): () => void {
  host = next;
  if (host) while (pending.length) host(pending.shift()!);
  return () => { if (host === next) host = null; };
}

function enqueue(request: Omit<PipBoyDialogRequest, 'resolve'>): Promise<{ index: number; value?: string }> {
  return new Promise(resolve => {
    const full = { ...request, resolve };
    if (host) host(full);
    else pending.push(full);
  });
}

export interface PipBoyConfirmOptions {
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export const pipBoyDialog = {
  async confirm(title: string, message?: string, options: PipBoyConfirmOptions = {}): Promise<boolean> {
    const { index } = await enqueue({
      title,
      message,
      buttons: [
        { text: options.cancelLabel ?? 'CANCEL', style: 'cancel' },
        { text: options.confirmLabel ?? 'CONFIRM', style: options.destructive ? 'destructive' : 'default' },
      ],
    });
    return index === 1;
  },
  async alert(title: string, message?: string, okLabel = 'OK'): Promise<void> {
    await enqueue({ title, message, buttons: [{ text: okLabel }] });
  },
  /** Resolves with the entered text, or null when cancelled. */
  async prompt(title: string, message?: string, defaultValue = '', options: PipBoyConfirmOptions = {}): Promise<string | null> {
    const { index, value } = await enqueue({
      title,
      message,
      input: { defaultValue },
      buttons: [
        { text: options.cancelLabel ?? 'CANCEL', style: 'cancel' },
        { text: options.confirmLabel ?? 'OK' },
      ],
    });
    return index === 1 ? value ?? '' : null;
  },
  /** Alert.alert-compatible multi-button dialog; invokes the chosen button's onPress. */
  async choice(title: string, message: string | undefined, buttons?: PipBoyDialogButton[]): Promise<void> {
    const list = buttons?.length ? buttons : [{ text: 'OK' }];
    const { index, value } = await enqueue({ title, message, buttons: list });
    list[index]?.onPress?.(value);
  },
};
