import React, { forwardRef } from 'react';
import {
  Pressable as NativePressable,
  Text as NativeText,
  TextInput as NativeTextInput,
  TouchableOpacity as NativeTouchableOpacity,
  type AlertButton,
  type AlertOptions,
  type PressableProps,
  type TextInputProps,
  type TextProps,
  type TouchableOpacityProps,
} from 'react-native';
import { Alert as PipBoyAlert } from '@/components/pipBoyAlert';
import { useLocalization } from '@/context/LocalizationContext';
import { useSystemUiSounds } from '@/context/SystemSoundsContext';
import { getActiveLocale, t } from '@/data/localization';
import { pipBoyDialog } from '@/data/pipBoyDialogService';

export function localizedConfirm(title: string, message?: string): Promise<boolean> {
  return pipBoyDialog.confirm(t(title), message ? t(message) : undefined);
}

function translateChildren(children: React.ReactNode, locale: ReturnType<typeof getActiveLocale>): React.ReactNode {
  if (typeof children === 'string') return t(children, locale);
  if (Array.isArray(children)) return children.map((child, index) => (
    <React.Fragment key={index}>{translateChildren(child, locale)}</React.Fragment>
  ));
  return children;
}

export function LocalizedText({ children, accessibilityLabel, accessibilityHint, ...props }: TextProps) {
  const { locale } = useLocalization();
  return (
    <NativeText
      {...props}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel, locale) : accessibilityLabel}
      accessibilityHint={accessibilityHint ? t(accessibilityHint, locale) : accessibilityHint}
    >
      {translateChildren(children, locale)}
    </NativeText>
  );
}

export function LocalizedTextInput({ placeholder, accessibilityLabel, accessibilityHint, ...props }: TextInputProps) {
  const { locale } = useLocalization();
  return (
    <NativeTextInput
      {...props}
      placeholder={placeholder ? t(placeholder, locale) : placeholder}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel, locale) : accessibilityLabel}
      accessibilityHint={accessibilityHint ? t(accessibilityHint, locale) : accessibilityHint}
    />
  );
}

export const LocalizedTouchableOpacity = forwardRef<
  React.ComponentRef<typeof NativeTouchableOpacity>,
  TouchableOpacityProps
>(function LocalizedTouchableOpacity({ accessibilityLabel, accessibilityHint, ...props }, ref) {
  const { locale } = useLocalization();
  const { playUiClick } = useSystemUiSounds();
  return (
    <NativeTouchableOpacity
      {...props}
      ref={ref}
      onPress={props.onPress ? event => {
        playUiClick();
        props.onPress?.(event);
      } : undefined}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel, locale) : accessibilityLabel}
      accessibilityHint={accessibilityHint ? t(accessibilityHint, locale) : accessibilityHint}
    />
  );
});

export const LocalizedPressable = forwardRef<
  React.ComponentRef<typeof NativePressable>,
  PressableProps
>(function LocalizedPressable({ accessibilityLabel, accessibilityHint, ...props }, ref) {
  const { locale } = useLocalization();
  const { playUiClick } = useSystemUiSounds();
  return (
    <NativePressable
      {...props}
      ref={ref}
      onPress={props.onPress ? event => {
        playUiClick();
        props.onPress?.(event);
      } : undefined}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel, locale) : accessibilityLabel}
      accessibilityHint={accessibilityHint ? t(accessibilityHint, locale) : accessibilityHint}
    />
  );
});

export const LocalizedAlert = {
  alert(title?: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    const locale = getActiveLocale();
    void options;
    const translatedButtons = buttons?.map(button => ({
      ...button,
      text: button.text ? t(button.text, locale) : button.text,
    }));
    PipBoyAlert.alert(
      title ? t(title, locale) : title,
      message ? t(message, locale) : message,
      translatedButtons,
    );
  },
};
