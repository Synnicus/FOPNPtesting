import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Animated, Easing, Modal, PanResponder, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_TOUR_TOPICS } from '@/data/appTour';
import { useAppTour, type TourLayer } from '@/context/AppTourContext';
import type { AppTourRoute } from '@/data/appTour';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';

const NAVIGATION_TARGET_FOR_ROUTE: Partial<Record<AppTourRoute, string>> = {
  '/(tabs)': 'navigation.combat',
  '/(tabs)/characters': 'navigation.characters',
  '/(tabs)/bestiary': 'navigation.bestiary',
  '/(tabs)/equipment': 'navigation.equipment',
  '/(tabs)/campaign': 'navigation.campaign',
};

export default function AppTourOverlay() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { characters } = useApp();
  const {
    active, minimized, screen, topicId, stepIndex, selectTopic, showTopics,
    previousStep, nextStep, minimizeTour, resumeTour, endTour, confirmStart, showPrerequisite,
  } = useAppTour();
  const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
  const currentStep = topic?.steps[stepIndex];
  const hasNext = !!topic && stepIndex < topic.steps.length - 1;
  const nextTopic = topic
    ? APP_TOUR_TOPICS[APP_TOUR_TOPICS.findIndex(item => item.id === topic.id) + 1]
    : undefined;
  const availableCombatants = characters.filter(character => !character.inStorage).length;

  const openTopic = (item: (typeof APP_TOUR_TOPICS)[number]) => {
    if (item.requiresCombatants && availableCombatants < item.requiresCombatants) {
      showPrerequisite(item.id);
      return;
    }
    selectTopic(item.id);
  };

  return (
    <>
      <Modal
        visible={active && !minimized && screen !== 'lesson'}
        transparent
        animationType="fade"
        onRequestClose={minimizeTour}
      >
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, backgroundColor: 'rgba(0,0,0,0.84)' }}>
          <View style={{ width: '100%', maxWidth: 560, maxHeight: '90%', alignSelf: 'center', backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border }}>
              <Feather name="book-open" size={17} color={colors.primary} />
              <Text style={{ flex: 1, color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.1 }}>
                {screen === 'topics'
                  ? 'CHOOSE A TOUR'
                  : screen === 'confirm'
                    ? 'TAKE A TOUR OF THE APP'
                    : screen === 'prerequisite'
                      ? 'BEFORE THIS COMBAT TOUR'
                      : screen === 'section-complete'
                        ? 'FINISH TOPIC'
                      : topic?.title ?? 'CHOOSE A TOUR'}
              </Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="MINIMIZE" onPress={minimizeTour} style={{ padding: 5 }}>
                <Feather name="minus" size={19} color={colors.mutedForeground} />
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="END TOUR" onPress={endTour} style={{ padding: 5 }}>
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>

            {screen === 'topics' ? (
              <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} showsVerticalScrollIndicator>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
                  Choose a topic to begin. The guide opens live app screens and keeps your changes if you leave early.
                </Text>
                {APP_TOUR_TOPICS.map((item, index) => (
                  <TouchableOpacity
                    key={item.id}
                    testID={`app-tour-topic-${item.id}`}
                    accessibilityRole="button"
                    onPress={() => openTopic(item)}
                    style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, backgroundColor: colors.background, paddingHorizontal: 13 }}
                  >
                    <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11 }}>{String(index + 1).padStart(2, '0')}</Text>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12, letterSpacing: 0.35 }}>{item.title}</Text>
                      <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 14 }} numberOfLines={2}>{item.steps[0]?.body}</Text>
                    </View>
                    <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : screen === 'confirm' ? (
              <View style={{ padding: 18, gap: 14 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 23 }}>
                  Do you want to start the guided tutorial?
                </Text>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 }}>
                  The tutorial highlights controls and explains each step. You choose what to click, and your changes remain in the campaign.
                </Text>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={endTour}
                    style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
                  >
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.5 }}>NOT NOW</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={confirmStart}
                    style={{ flex: 1.2, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}
                  >
                    <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.6 }}>START TUTORIAL</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : screen === 'prerequisite' ? (
              <View style={{ padding: 18, gap: 14 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 21 }}>
                  This walkthrough needs at least two combatants in the campaign. Create a character or spawn a premade NPC first; those changes will be kept.
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => selectTopic('characters')}
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: colors.radius, backgroundColor: colors.primary, paddingHorizontal: 12 }}
                >
                  <Feather name="user-plus" size={15} color={colors.primaryForeground} />
                  <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.7 }}>OPEN CHARACTERS</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => selectTopic('bestiary')}
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius, paddingHorizontal: 12 }}
                >
                  <Feather name="book" size={15} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.7 }}>OPEN BESTIARY</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" onPress={showTopics} style={{ alignSelf: 'center', padding: 8 }}>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.6 }}>ALL TOPICS</Text>
                </TouchableOpacity>
              </View>
            ) : screen === 'section-complete' ? (
              <View style={{ padding: 18, gap: 14 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14, lineHeight: 21 }}>
                  This section is complete. Continue to the next tutorial or return to all tutorials.
                </Text>
                {nextTopic && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    testID="app-tour-next-topic"
                    onPress={() => openTopic(nextTopic)}
                    style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: colors.radius, backgroundColor: colors.primary, paddingHorizontal: 12 }}
                  >
                    <Feather name="arrow-right" size={15} color={colors.primaryForeground} />
                    <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.7 }}>NEXT</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity accessibilityRole="button" onPress={showTopics} style={{ alignSelf: 'center', padding: 8 }}>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.6 }}>ALL TOPICS</Text>
                </TouchableOpacity>
              </View>
            ) : screen === 'lesson' ? (
              <>
                <ScrollView contentContainerStyle={{ padding: 16, gap: 11 }} showsVerticalScrollIndicator>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                    <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.1 }}>
                      {`STEP ${stepIndex + 1} / ${topic?.steps.length ?? 1}`}
                    </Text>
                    <TouchableOpacity accessibilityRole="button" onPress={showTopics} style={{ paddingVertical: 4, paddingHorizontal: 8 }}>
                      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>ALL TOPICS</Text>
                    </TouchableOpacity>
                  </View>
                  {currentStep && (
                    <View style={{ flexDirection: 'row', gap: 11, padding: 13, backgroundColor: colors.background, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
                      <Feather name="check-circle" size={17} color={colors.primary} style={{ marginTop: 2 }} />
                      <Text style={{ flex: 1, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 20 }}>{currentStep.body}</Text>
                    </View>
                  )}
                </ScrollView>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16, paddingVertical: 13, borderTopWidth: 1, borderColor: colors.border }}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={previousStep}
                    style={{ minHeight: 40, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}
                  >
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.6 }}>
                      {stepIndex === 0 ? 'ALL TOPICS' : 'PREVIOUS'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => nextStep(currentStep?.target ?? currentStep?.targets?.[0])}
                    style={{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}
                  >
                    <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
                      {hasNext ? 'NEXT' : 'FINISH TOPIC'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {active && minimized && (
        <View style={{ position: 'absolute', left: 12, right: 12, bottom: Math.max(insets.bottom + 66, 82), alignItems: 'center', zIndex: 1000, pointerEvents: 'box-none' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 440, paddingLeft: 12, paddingRight: 6, paddingVertical: 6, backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }}>
            <Feather name="book-open" size={14} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 10 }} numberOfLines={1}>
                {topic?.title ?? 'TOUR PAUSED'}
              </Text>
              {topic && (
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9 }}>
                  {`STEP ${stepIndex + 1} / ${topic.steps.length}`}
                </Text>
              )}
            </View>
            <TouchableOpacity accessibilityRole="button" onPress={resumeTour} style={{ minHeight: 34, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}>
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.65 }}>RESUME TOUR</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="END TOUR" onPress={endTour} style={{ padding: 5 }}>
              <Feather name="x" size={17} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        </View>
      )}
      <AppTourGuideLayer layer="root" />
    </>
  );
}

export function AppTourGuideLayer({
  layer,
  visible = true,
  onTourDismiss,
}: {
  layer: TourLayer;
  visible?: boolean;
  onTourDismiss?: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const mobileWebLandscape = useMobileWebLandscape();
  const desktopWeb = Platform.OS === 'web' && width >= 900 && !mobileWebLandscape;
  const pathname = usePathname();
  const {
    active,
    minimized,
    screen,
    topicId,
    stepIndex,
    targetRects,
    activeLayers,
    registerLayer,
    previousStep,
    nextStep,
    minimizeTour,
    endTour,
  } = useAppTour();
  const layerOwner = useRef<object>({});
  const onTourDismissRef = useRef(onTourDismiss);
  useEffect(() => {
    onTourDismissRef.current = onTourDismiss;
  }, [onTourDismiss]);
  useEffect(() => {
    if (layer === 'root') return;
    const dismiss = () => onTourDismissRef.current?.();
    registerLayer(layer, layerOwner.current, visible, onTourDismissRef.current ? dismiss : undefined);
    return () => registerLayer(layer, layerOwner.current, false);
  }, [layer, registerLayer, visible]);
  const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
  const step = topic?.steps[stepIndex];
  const normalizeRoute = (path: string) => path.replace(/^\/\(tabs\)/, '') || '/';
  const onTabScreen = pathname === '/(tabs)'
    || pathname.startsWith('/(tabs)/')
    || ['/combat', '/characters', '/bestiary', '/equipment', '/campaign'].includes(pathname)
    || (pathname === '/' && !!targetRects['navigation.combat']);
  const bottomPad = Math.max(
    insets.bottom,
    mobileWebLandscape ? 4 : Platform.OS === 'web' ? 14 : 20,
  ) + (mobileWebLandscape ? 2 : 6);
  const bottomTabBarHeight = onTabScreen && !desktopWeb
    ? (mobileWebLandscape ? 38 : 58) + bottomPad
    : 0;
  const panelBottomOffset = bottomTabBarHeight > 0
    ? bottomTabBarHeight + 8
    : Math.max(insets.bottom + 18, 28);
  const bottomClearance = bottomTabBarHeight > 0
    ? bottomTabBarHeight + 8
    : Math.max(8, insets.bottom + 4);
  const routeMatches = step?.route === '/'
    ? (pathname === '/' || pathname === '/main-menu') && !!targetRects['main.continue']
    : step?.route === '/(tabs)'
      ? pathname === '/(tabs)' || pathname === '/combat' || (pathname === '/' && !!targetRects['navigation.combat'])
      : !step?.route || normalizeRoute(pathname) === normalizeRoute(step.route);
  const routeMismatch = !!step?.route && !routeMatches;
  const routeTarget = routeMismatch && step?.route
    ? NAVIGATION_TARGET_FOR_ROUTE[step.route]
    : undefined;
  const requestedTargetIds = routeMismatch
    ? routeTarget ? [routeTarget] : step?.fallbackTarget ? [step.fallbackTarget] : []
    : step?.targets ?? (step?.target ? [step.target] : []);
  const modalLayers = activeLayers.filter(activeLayer => activeLayer !== 'root');
  const activeModalLayer = modalLayers[modalLayers.length - 1];
  const activeStepLayer = !!step?.layer && activeLayers.includes(step.layer);
  const registeredTargetIds = requestedTargetIds.filter(id =>
    !!targetRects[id]
    && (routeMismatch ? !activeModalLayer : !step?.layer || activeStepLayer),
  );
  const fallbackTargetId = !routeMismatch && registeredTargetIds.length === 0
    && step?.fallbackTarget && targetRects[step.fallbackTarget]
    && (!step.layer || !activeStepLayer)
    ? step.fallbackTarget
    : undefined;
  const displayLayer = routeMismatch
    ? activeModalLayer ?? 'root'
    : activeStepLayer
      ? step?.layer ?? 'root'
      : activeModalLayer ?? 'root';
  const canHighlightTargets = !activeModalLayer
    ? true
    : !!step?.layer && displayLayer === step.layer && activeStepLayer;
  const displayedTargetIds = canHighlightTargets
    ? registeredTargetIds.length
      ? registeredTargetIds
      : fallbackTargetId ? [fallbackTargetId] : []
    : [];
  const displayedTargets = displayedTargetIds
    .map(id => ({ id, rect: targetRects[id] }))
    .filter((target): target is { id: string; rect: NonNullable<typeof target.rect> } => !!target.rect);
  const target = displayedTargets[0]?.rect;
  const isVisibleLayer = layer === displayLayer;
  const cursor = useRef(new Animated.ValueXY({ x: -60, y: -60 })).current;
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragOffsetRef = useRef(dragOffset);
  const dragStartRef = useRef(dragOffset);
  const bubbleLayoutRef = useRef({ x: 0, y: 0, width: 0, height: 0 });

  useEffect(() => {
    if (!active || minimized || screen !== 'lesson' || !isVisibleLayer || !target) return;
    const animation = Animated.timing(cursor, {
      toValue: { x: target.x + target.width / 2 - 7, y: target.y + target.height / 2 - 12 },
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [
    active,
    minimized,
    screen,
    isVisibleLayer,
    target?.x,
    target?.y,
    target?.width,
    target?.height,
    cursor,
  ]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
    onPanResponderGrant: () => {
      dragStartRef.current = dragOffsetRef.current;
    },
    onPanResponderMove: (_event, gesture) => {
      const layout = bubbleLayoutRef.current;
      const minX = 8 - layout.x;
      const maxX = width - layout.width - 8 - layout.x;
      const minY = Math.max(8, insets.top + 4) - layout.y;
      const maxY = height - bottomClearance - layout.height - layout.y;
      const next = {
        x: Math.max(Math.min(minX, maxX), Math.min(Math.max(minX, maxX), dragStartRef.current.x + gesture.dx)),
        y: Math.max(Math.min(minY, maxY), Math.min(Math.max(minY, maxY), dragStartRef.current.y + gesture.dy)),
      };
      dragOffsetRef.current = next;
      setDragOffset(next);
    },
  }), [bottomClearance, height, insets.top, width]);

  if (!visible || !active || minimized || screen !== 'lesson' || !isVisibleLayer || !step) return null;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000, elevation: 10000 }}>
      {displayedTargets.map(({ id, rect }) => (
        <View
          key={id}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: Math.max(2, rect.x - 5),
            top: Math.max(2, rect.y - 5),
            width: Math.min(width - Math.max(2, rect.x - 5), rect.width + 10),
            height: rect.height + 10,
            borderRadius: 9,
            borderWidth: 2,
            borderColor: colors.primary,
            backgroundColor: colors.primary + '18',
            shadowColor: colors.primary,
            shadowOpacity: 0.55,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 0 },
          }}
        />
      ))}

      {target && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: cursor.getTranslateTransform(),
            zIndex: 10002,
            elevation: 10002,
          }}
        >
          <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.background }}>
            <Feather name="mouse-pointer" size={18} color={colors.primaryForeground} />
          </View>
        </Animated.View>
      )}

      <Animated.View
        {...panResponder.panHandlers}
        testID="app-tour-tip-panel"
        pointerEvents="auto"
        onLayout={event => {
          bubbleLayoutRef.current = event.nativeEvent.layout;
        }}
        style={{
          position: 'absolute',
          left: 12,
          right: 12,
          bottom: panelBottomOffset,
          maxWidth: 620,
          alignSelf: 'center',
          padding: 14,
          borderRadius: colors.radius,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.primary,
          shadowColor: '#000',
          shadowOpacity: 0.45,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 5 },
          transform: [{ translateX: dragOffset.x }, { translateY: dragOffset.y }],
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 7 }}>
          <Feather name="compass" size={15} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.9 }} numberOfLines={1}>
            {topic?.title ?? 'APP TOUR'} · {`STEP ${stepIndex + 1} / ${topic?.steps.length ?? 1}`}
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="MINIMIZE TOUR" onPress={minimizeTour} style={{ padding: 4 }}>
            <Feather name="minus" size={17} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>
        <Text style={{ color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
          {step.body}
        </Text>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 11 }}>
          <TouchableOpacity
            accessibilityRole="button"
            testID="app-tour-previous"
            onPress={previousStep}
            style={{ minHeight: 36, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius }}
          >
            <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.5 }}>
              {stepIndex === 0 ? 'ALL TOPICS' : 'PREVIOUS'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            testID="app-tour-next"
            onPress={() => nextStep(displayedTargetIds[0])}
            style={{ minHeight: 36, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}
          >
            <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.7 }}>
              {stepIndex < (topic?.steps.length ?? 1) - 1 ? 'NEXT' : 'FINISH TOPIC'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="END TOUR"
            onPress={endTour}
            style={{ minHeight: 36, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive }}
          >
            <Text style={{ color: colors.destructiveForeground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.7 }}>END TOUR</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}
