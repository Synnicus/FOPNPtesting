import { pipBoyDialog } from '@/data/pipBoyDialogService';
import { Asset } from 'expo-asset';
import React, { useCallback, useRef, useState } from 'react';
import { Image, Modal, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAudioPlayer } from 'expo-audio';
import { router, useFocusEffect } from 'expo-router';
import { usePreventRemove } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlagIcon } from '@/components/FlagIcon';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { LocalizedAlert, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import CampaignLibraryModal from '@/components/CampaignLibraryModal';
import CampaignOptionsModal from '@/components/CampaignOptionsModal';
import AboutThisAppModal from '@/components/AboutThisAppModal';
import { useApp } from '@/context/AppContext';
import { useLocalization } from '@/context/LocalizationContext';
import { useAppTour } from '@/context/AppTourContext';
import { AppTourTarget } from '@/components/AppTourTarget';
import { AppTourGuideLayer } from '@/components/AppTourOverlay';
import { APP_LANGUAGES, translateText } from '@/data/localization';
import { playSystemUiSound } from '@/data/systemUiSounds';
import { useColors } from '@/hooks/useColors';

const LOGO_GEAR = require('@/assets/images/logo-gear.png');
const LOGO_THUMB = require('@/assets/images/logo-thumb.png');

/** Tinted alpha-mask layer: CSS mask on web, tintColor on native. */
function LogoLayer({ source, size, color }: { source: number; size: number; color: string }) {
  if (Platform.OS === 'web') {
    const mask = `url("${Asset.fromModule(source).uri}") center / contain no-repeat`;
    return React.createElement('div', {
      'aria-hidden': true,
      style: { width: size, height: size, backgroundColor: color, WebkitMask: mask, mask },
    });
  }
  return <Image source={source} resizeMode="contain" style={{ width: size, height: size }} tintColor={color} />;
}

function LogoMark({ size, color }: { size: number; color: string }) {
  const spin = useSharedValue(0);
  React.useEffect(() => {
    spin.value = 0;
    spin.value = withRepeat(withTiming(360, { duration: 27000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(spin);
  }, [spin]);
  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const styleId = 'fallout-logo-gear-spin';
    if (document.getElementById(styleId)) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = '@keyframes logo-gear-spin{to{transform:rotate(360deg)}}';
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const glow = Platform.OS === 'web'
    ? ({ filter: `drop-shadow(0 0 2px ${color}) drop-shadow(0 0 5px ${color}88)` } as object)
    : { shadowColor: color, shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } };
  const layer = { position: 'absolute' as const, top: 0, left: 0, width: size, height: size };
  return (
    <View testID="main-menu-logo" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ width: size, height: size, flexShrink: 0 }, glow]}>
      {Platform.OS === 'web' ? (
        <View style={layer}>
          {React.createElement('div', { style: { width: size, height: size, transformOrigin: 'center center', animation: 'logo-gear-spin 27s linear infinite' } },
            <LogoLayer source={LOGO_GEAR} size={size} color={color} />)}
        </View>
      ) : (
        <Animated.View style={[layer, spinStyle]}>
          <LogoLayer source={LOGO_GEAR} size={size} color={color} />
        </Animated.View>
      )}
      <View style={layer}>
        <LogoLayer source={LOGO_THUMB} size={size} color={color} />
      </View>
    </View>
  );
}

function MenuButton({
  label,
  icon,
  onPress,
  primary = false,
  disabled = false,
  testID,
}: {
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  testID: string;
}) {
  const colors = useColors();
  const color = primary ? colors.primaryForeground : colors.primary;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={{
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        paddingHorizontal: 18,
        borderWidth: primary ? 0 : 1,
        borderColor: colors.primary,
        borderRadius: colors.radius,
        backgroundColor: primary ? colors.primary : colors.card,
        opacity: disabled ? 0.45 : 1,
        shadowColor: primary ? colors.primary : 'transparent',
        shadowOpacity: primary ? 0.25 : 0,
        shadowRadius: primary ? 12 : 0,
        shadowOffset: { width: 0, height: 2 },
      }}
    >
      <Feather name={icon} size={17} color={color} />
      <Text style={{
        fontSize: 13,
        fontFamily: 'Inter_700Bold',
        color,
        letterSpacing: 1.35,
        textTransform: 'uppercase',
      }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function LanguagePicker({
  visible,
  onClose,
  onTourDismiss,
}: {
  visible: boolean;
  onClose: () => void;
  onTourDismiss: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { locale, setLocale } = useLocalization();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} testID="language-picker">
      <View style={{
        flex: 1,
        justifyContent: 'flex-start',
        alignItems: 'flex-end',
        paddingTop: insets.top + 64,
        paddingHorizontal: 14,
        backgroundColor: `${colors.foreground}88`,
      }}>
        <View style={{
          width: '100%',
          maxWidth: 340,
          maxHeight: '78%',
          padding: 14,
          gap: 8,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: colors.radius + 4,
          backgroundColor: colors.card,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
            <Text accessibilityRole="header" style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, textTransform: 'uppercase' }}>
              Choose a language
            </Text>
            <AppTourTarget id="main.language.close">
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} style={{ padding: 6 }}>
                <Feather name="x" size={19} color={colors.mutedForeground} />
              </TouchableOpacity>
            </AppTourTarget>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
            {APP_LANGUAGES.map(language => {
              const selected = locale === language.locale;
              return (
                <TouchableOpacity
                  key={language.locale}
                  accessibilityRole="radio"
                  accessibilityLabel={`${language.label} language`}
                  accessibilityState={{ checked: selected }}
                  testID={`menu-language-${language.locale}`}
                  onPress={() => {
                    setLocale(language.locale);
                    onClose();
                  }}
                  style={{
                    minHeight: 43,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 11,
                    paddingHorizontal: 10,
                    borderWidth: selected ? 2 : 1,
                    borderColor: selected ? colors.primary : colors.border,
                    borderRadius: colors.radius,
                    backgroundColor: colors.secondary,
                  }}
                >
                  <FlagIcon locale={language.locale} size={24} outline={colors.border} />
                  <Text style={{ flex: 1, fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                    {language.label}
                  </Text>
                  {selected && <Feather name="check" size={16} color={colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
        <AppTourGuideLayer layer="language-picker-modal" visible={visible} onTourDismiss={onTourDismiss} />
      </View>
    </Modal>
  );
}

const NEON_FLICKER_FADE_MS = 460;
const NEON_FLICKER_CYCLE_MS = 4100;

export default function MainMenuScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const desktopWeb = Platform.OS === 'web' && windowWidth >= 900;
  const { loaded, importCampaign, systemSoundsEnabled } = useApp();
  const latestSystemSoundsEnabled = useRef(systemSoundsEnabled);
  latestSystemSoundsEnabled.current = systemSoundsEnabled;
  const { locale } = useLocalization();
  const { startTour, completeAction } = useAppTour();
  const neonBuzzPlayer = useAudioPlayer(require('../assets/neon-flicker-buzz.mp3'));
  const menuButtonPlayer = useAudioPlayer(require('../assets/main-menu-button-press.mp3'));
  const continueButtonPlayer = useAudioPlayer(require('../assets/main-menu-continue.mp3'));
  const [showOptions, setShowOptions] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showLanguages, setShowLanguages] = useState(false);
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const hasMenuOverlay = showLanguages || showAbout || showLibrary || showOptions || showNewCampaign;
  usePreventRemove(hasMenuOverlay, () => {
    if (showLanguages) setShowLanguages(false);
    else if (showAbout) setShowAbout(false);
    else if (showLibrary) setShowLibrary(false);
    else if (showOptions) setShowOptions(false);
    else if (showNewCampaign) setShowNewCampaign(false);
  });
  const [newCampaignName, setNewCampaignName] = useState('My Campaign');
  const [newCampaignNameError, setNewCampaignNameError] = useState(false);
  const [isContinuePending, setIsContinuePending] = useState(false);
  const logoLineSize = desktopWeb ? Math.min(52, Math.max(32, (windowWidth - 80) / 7)) : Math.min(34, Math.max(18, (windowWidth - 96) / 13));
  const logoPnpSize = logoLineSize * 1.35;
  const flicker = useSharedValue(1);

  useFocusEffect(useCallback(() => {
    setIsContinuePending(false);
    flicker.value = withRepeat(
      withSequence(
        withTiming(0.12, { duration: 60 }),
        withTiming(0.92, { duration: 55 }),
        withTiming(0.02, { duration: 30 }),
        withTiming(1, { duration: 40 }),
        withTiming(0.32, { duration: 55 }),
        withTiming(1, { duration: 220 }),
        withTiming(1, { duration: 3640 }),
      ),
      -1,
      false,
    );

    let cycleTimer: ReturnType<typeof setInterval> | undefined;
    let fadeTimer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const stopBuzz = () => {
      if (fadeTimer) clearInterval(fadeTimer);
      fadeTimer = undefined;
      neonBuzzPlayer.pause();
      neonBuzzPlayer.volume = 0;
      void neonBuzzPlayer.seekTo(0).catch(() => {});
    };
    const playBuzz = () => {
      if (cancelled || !systemSoundsEnabled) return;
      if (fadeTimer) clearInterval(fadeTimer);
      void playSystemUiSound(
        neonBuzzPlayer,
        () => !cancelled && systemSoundsEnabled,
        0.2,
      ).then(started => {
        if (!started || cancelled) return;
        const startedAt = Date.now();
        fadeTimer = setInterval(() => {
          const progress = Math.min(1, (Date.now() - startedAt) / NEON_FLICKER_FADE_MS);
          neonBuzzPlayer.volume = 0.2 * (1 - progress);
          if (progress >= 1) {
            if (fadeTimer) clearInterval(fadeTimer);
            fadeTimer = undefined;
            neonBuzzPlayer.pause();
            void neonBuzzPlayer.seekTo(0).catch(() => {});
          }
        }, 40);
      });
    };

    if (systemSoundsEnabled) {
      playBuzz();
      cycleTimer = setInterval(playBuzz, NEON_FLICKER_CYCLE_MS);
    } else {
      stopBuzz();
    }

    return () => {
      cancelled = true;
      if (cycleTimer) clearInterval(cycleTimer);
      stopBuzz();
      cancelAnimation(flicker);
    };
  }, [flicker, neonBuzzPlayer, systemSoundsEnabled]));

  const neonStyle = useAnimatedStyle(() => ({ opacity: flicker.value }));

  const continueCampaign = () => {
    if (loaded) router.push('/(tabs)');
  };

  const handleMainMenuAction = (action: () => void, soundPlayer = menuButtonPlayer) => {
    void playSystemUiSound(soundPlayer, () => latestSystemSoundsEnabled.current, 0.35);
    action();
  };

  const handleContinue = () => {
    if (!loaded || isContinuePending) return;
    setIsContinuePending(true);

    void playSystemUiSound(continueButtonPlayer, () => latestSystemSoundsEnabled.current, 0.35);
    continueCampaign();
    completeAction('campaign-ready');
  };

  const startNewCampaign = () => {
    setNewCampaignName('My Campaign');
    setNewCampaignNameError(false);
    setShowNewCampaign(true);
    completeAction('new-campaign-opened');
  };
  const cancelNewCampaign = () => {
    setShowNewCampaign(false);
    completeAction('new-campaign-cancelled');
  };

  const openCampaignLibrary = () => {
    setShowLibrary(true);
    completeAction('campaign-library-opened');
  };

  const confirmNewCampaign = async () => {
    const name = newCampaignName.trim().slice(0, 80);
    if (!name) {
      setNewCampaignNameError(true);
      return;
    }
    const result = await importCampaign(JSON.stringify({
      campaignName: name,
      characters: [],
      customWeapons: [],
      customArmor: [],
    }));
    if (result.ok) {
      setShowNewCampaign(false);
      router.push('/(tabs)');
      completeAction('campaign-ready');
    } else {
      if (Platform.OS === 'web') void pipBoyDialog.alert('', result.message);
      else LocalizedAlert.alert('Could not start a new campaign', result.message);
    }
  };

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppTourTarget id="main.language">
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Choose a language"
          testID="menu-language-selector"
          onPress={() => {
            setShowLanguages(true);
            completeAction('main-language-opened');
          }}
          style={{
          position: 'absolute',
          zIndex: 2,
          top: Math.max(insets.top, webTopInset) + 10,
          right: 18,
          minWidth: 58,
          height: 42,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          paddingHorizontal: 8,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: colors.radius,
          backgroundColor: colors.card,
          }}
        >
          <FlagIcon locale={locale} size={26} outline={colors.border} />
          <Feather name="chevron-down" size={12} color={colors.primary} />
        </TouchableOpacity>
      </AppTourTarget>

      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingTop: Math.max(insets.top, webTopInset) + 54,
          paddingBottom: Math.max(insets.bottom, webBottomInset) + 22,
          paddingHorizontal: 24,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ width: '100%', maxWidth: desktopWeb ? 1080 : 440, alignSelf: 'center', gap: desktopWeb ? 52 : 20, flexDirection: desktopWeb ? 'row' : 'column', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 10,
            width: desktopWeb ? undefined : '100%',
            alignSelf: 'stretch',
            flex: desktopWeb ? 1 : undefined,
          }}>
            <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: desktopWeb ? 18 : 12 }}>
            <LogoMark size={Math.round(Math.min(desktopWeb ? 150 : 88, Math.max(desktopWeb ? 110 : 72, windowWidth * (desktopWeb ? 0.12 : 0.23))))} color={colors.primary} />
            <Animated.View style={[{ flex: 1, minWidth: 0, marginLeft: 30, alignItems: 'center', gap: 0 }, neonStyle]}>
              <Text style={{
                width: '100%',
                fontSize: logoPnpSize,
                lineHeight: logoPnpSize * 1.15,
                fontFamily: 'Overseer',
                color: colors.primary,
                letterSpacing: 4,
                textAlign: 'center',
                textShadowColor: colors.primary,
                textShadowRadius: 6,
                textShadowOffset: { width: 0, height: 0 },
                transform: [{ scaleX: 1.45 }],
              }}>
                PNP
              </Text>
              <Text style={{
                width: '100%',
                fontSize: logoLineSize * 0.88,
                lineHeight: logoLineSize * 1.05,
                fontFamily: 'Overseer',
                color: colors.primary,
                letterSpacing: 2,
                textAlign: 'center',
                textShadowColor: colors.primary,
                textShadowRadius: 5,
                textShadowOffset: { width: 0, height: 0 },
                transform: [{ scaleX: 1.5 }],
              }}>
                COMBAT
              </Text>
              <Text style={{
                width: '100%',
                fontSize: logoLineSize,
                lineHeight: logoLineSize * 1.05,
                fontFamily: 'Overseer',
                color: colors.primary,
                letterSpacing: 0.25,
                textAlign: 'center',
                textShadowColor: colors.primary,
                textShadowRadius: 5,
                textShadowOffset: { width: 0, height: 0 },
                transform: [{ scaleX: 1.7 }],
              }}>
                CALCULATOR
              </Text>
            </Animated.View>
            </View>
          </View>

          <View style={{ gap: 10, width: '100%', maxWidth: desktopWeb ? 380 : undefined }}>
            <AppTourTarget id="main.continue" style={{ width: '100%' }}>
              <MenuButton label="Continue" icon="play" primary onPress={handleContinue} disabled={!loaded || isContinuePending} testID="continue-campaign" />
            </AppTourTarget>
            <AppTourTarget id="main.newCampaign" style={{ width: '100%' }}>
              <MenuButton label="New Campaign" icon="file-plus" onPress={() => handleMainMenuAction(startNewCampaign)} disabled={!loaded || isContinuePending} testID="new-campaign" />
            </AppTourTarget>
            <AppTourTarget id="main.loadCampaign" style={{ width: '100%' }}>
              <MenuButton label="Load Campaign" icon="folder" onPress={() => handleMainMenuAction(openCampaignLibrary)} disabled={!loaded || isContinuePending} testID="open-campaign-library" />
            </AppTourTarget>
            <AppTourTarget id="main.options" style={{ width: '100%' }}>
            <MenuButton label="Options" icon="settings" onPress={() => handleMainMenuAction(() => {
              setShowOptions(true);
              completeAction('main-options-opened');
            })} disabled={!loaded || isContinuePending} testID="open-menu-options" />
            </AppTourTarget>
            <AppTourTarget id="main.about" style={{ width: '100%' }}>
            <MenuButton label="About This App" icon="info" onPress={() => handleMainMenuAction(() => {
              setShowAbout(true);
              completeAction('main-about-opened');
            })} testID="open-about-this-app" />
            </AppTourTarget>
          </View>
        </View>
      </ScrollView>

      <Modal
        visible={showNewCampaign}
        transparent
        animationType="fade"
        onRequestClose={() => setShowNewCampaign(false)}
        testID="new-campaign-modal"
      >
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.85)' }}>
          <View style={{ width: '100%', maxWidth: 440, backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 18 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text accessibilityRole="header" style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1, textTransform: 'uppercase' }}>
                New Campaign
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={cancelNewCampaign}
                style={{ padding: 6 }}
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 12, lineHeight: 18, fontFamily: 'Inter_400Regular', color: colors.foreground, marginBottom: 14 }}>
              This replaces the currently loaded campaign. Save it first if you want to keep it; you can load saved campaigns later.
            </Text>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.3, marginBottom: 7 }}>
              Campaign name
            </Text>
            <AppTourTarget id="main.newCampaign.name" style={{ width: '100%' }}>
              <TextInput
                testID="new-campaign-name"
                accessibilityLabel="Campaign name"
                style={{
                  backgroundColor: colors.input,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                  paddingHorizontal: 12,
                  paddingVertical: 11,
                  color: colors.foreground,
                  fontFamily: 'Inter_400Regular',
                  fontSize: 14,
                }}
                value={newCampaignName}
                onChangeText={value => {
                  setNewCampaignName(value);
                  if (value.trim()) setNewCampaignNameError(false);
                }}
                placeholder="My Campaign"
                placeholderTextColor={colors.mutedForeground}
                maxLength={80}
                autoCapitalize="sentences"
                autoCorrect={false}
              />
            </AppTourTarget>
            {newCampaignNameError && (
              <Text style={{ color: colors.destructive, fontSize: 11, marginTop: 6 }}>
                Campaign name is required.
              </Text>
            )}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <TouchableOpacity
                testID="new-campaign-cancel"
                onPress={cancelNewCampaign}
                style={{ paddingHorizontal: 14, paddingVertical: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
              >
                <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>Cancel</Text>
              </TouchableOpacity>
              <AppTourTarget id="main.newCampaign.confirm">
                <TouchableOpacity
                  testID="new-campaign-confirm"
                  onPress={confirmNewCampaign}
                  style={{ paddingHorizontal: 14, paddingVertical: 11, borderRadius: colors.radius, backgroundColor: colors.destructive }}
                >
                  <Text style={{ color: colors.destructiveForeground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>Start New Campaign</Text>
                </TouchableOpacity>
              </AppTourTarget>
            </View>
          </View>
          <AppTourGuideLayer
            layer="main-menu-modal"
            visible={showNewCampaign}
            onTourDismiss={() => setShowNewCampaign(false)}
          />
        </View>
      </Modal>

      <CampaignOptionsModal
        visible={showOptions}
        onClose={() => {
          setShowOptions(false);
          completeAction('main-options-closed');
        }}
        onTourDismiss={() => setShowOptions(false)}
        hideLanguageOptions
      />
      <CampaignLibraryModal
        visible={showLibrary}
        onClose={() => setShowLibrary(false)}
        onTourDismiss={() => setShowLibrary(false)}
        onCampaignLoaded={() => {
          setShowLibrary(false);
          router.push('/(tabs)');
          completeAction('campaign-ready');
        }}
      />
      <AboutThisAppModal
        visible={showAbout}
        onClose={() => {
          setShowAbout(false);
          completeAction('main-about-closed');
        }}
        onTourDismiss={() => setShowAbout(false)}
        onTakeTour={() => {
          setShowAbout(false);
          startTour();
        }}
      />
      <LanguagePicker
        visible={showLanguages}
        onClose={() => {
          setShowLanguages(false);
          completeAction('main-language-closed');
        }}
        onTourDismiss={() => setShowLanguages(false)}
      />
    </View>
  );
}
