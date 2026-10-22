import React, { useEffect, useRef, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Animated, Easing, Modal, ScrollView, View, useWindowDimensions } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_TOUR_TOPICS } from '@/data/appTour';
import { useAppTour, type TourLayer } from '@/context/AppTourContext';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';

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
  const availableCombatants = characters.filter(character => !character.inStorage).length;
  const lastRouteKey = useRef('');

  useEffect(() => {
    if (!active || screen !== 'lesson' || !currentStep?.route) return;
    const key = `${topicId}:${stepIndex}:${currentStep.route}`;
    if (lastRouteKey.current === key) return;
    lastRouteKey.current = key;
    if (pathname !== currentStep.route) router.replace(currentStep.route as never);
  }, [active, currentStep?.route, pathname, screen, stepIndex, topicId]);

  const openRoute = (path: (typeof APP_TOUR_TOPICS)[number]['routes'][number]['path']) => {
    minimizeTour();
    router.push(path);
  };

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
                  The tutorial opens real screens and actions. Anything you create or change stays in your campaign, even if you exit before finishing.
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
            ) : (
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
                  <View style={{ gap: 8, marginTop: 3 }}>
                    {topic?.routes.map(route => (
                      <TouchableOpacity
                        key={route.label}
                        accessibilityRole="button"
                        onPress={() => openRoute(route.path)}
                        style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius, paddingHorizontal: 12 }}
                      >
                        <Feather name="external-link" size={14} color={colors.primary} />
                        <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.9 }}>{route.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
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
                    onPress={hasNext ? nextStep : () => { showTopics(); }}
                    style={{ flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}
                  >
                    <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.8 }}>
                      {hasNext ? 'NEXT' : 'FINISH TOPIC'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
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

export function AppTourGuideLayer({ layer }: { layer: TourLayer }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const {
    active,
    minimized,
    screen,
    topicId,
    stepIndex,
    targetRects,
    activateTarget,
    nextStep,
    minimizeTour,
    endTour,
  } = useAppTour();
  const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
  const step = topic?.steps[stepIndex];
  const expectedLayer = step?.layer ?? 'root';
  const target = step?.target ? targetRects[step.target] : undefined;
  const isExpectedLayer = layer === expectedLayer;
  const isRootFallback = layer === 'root' && expectedLayer !== 'root' && !target;
  const cursor = useRef(new Animated.ValueXY({ x: -60, y: -60 })).current;
  const cursorScale = useRef(new Animated.Value(1)).current;
  const autoClickKey = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepKey = `${topicId ?? ''}:${stepIndex}`;

  useEffect(() => {
    if (!active) autoClickKey.current = null;
  }, [active]);

  useEffect(() => {
    if (!active || minimized || screen !== 'lesson' || !isExpectedLayer || !step?.target || !target) return;

    const destination = {
      x: target.x + target.width / 2 - 7,
      y: target.y + target.height / 2 - 12,
    };
    const shouldAutoClick = !!step.autoClick && autoClickKey.current !== stepKey;
    if (shouldAutoClick) autoClickKey.current = stepKey;

    const animation = Animated.timing(cursor, {
      toValue: destination,
      duration: 700,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (!finished || !shouldAutoClick || !step.target) return;
      timer.current = setTimeout(() => {
        Animated.sequence([
          Animated.timing(cursorScale, { toValue: 0.78, duration: 80, useNativeDriver: true }),
          Animated.timing(cursorScale, { toValue: 1, duration: 90, useNativeDriver: true }),
        ]).start(({ finished: clickFinished }) => {
          if (!clickFinished) return;
          activateTarget(step.target!);
          timer.current = setTimeout(nextStep, step.advanceDelayMs ?? 550);
        });
      }, 280);
    });
    return () => {
      animation.stop();
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [
    active,
    minimized,
    screen,
    layer,
    isExpectedLayer,
    expectedLayer,
    step?.target,
    step?.autoClick,
    step?.advanceDelayMs,
    stepKey,
    target?.x,
    target?.y,
    target?.width,
    target?.height,
    cursor,
    cursorScale,
    activateTarget,
    nextStep,
  ]);

  if (!active || minimized || screen !== 'lesson' || (!isExpectedLayer && !isRootFallback) || !step) return null;

  const targetCenterY = target ? target.y + target.height / 2 : height / 2;
  const bubbleAtTop = targetCenterY > height * 0.52;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000, elevation: 10000 }}>
      {target && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: Math.max(2, target.x - 5),
            top: Math.max(2, target.y - 5),
            width: Math.min(width - Math.max(2, target.x - 5), target.width + 10),
            height: target.height + 10,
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
      )}

      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          transform: [...cursor.getTranslateTransform(), { scale: cursorScale }],
          zIndex: 10002,
          elevation: 10002,
        }}
      >
        <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.background }}>
          <Feather name="mouse-pointer" size={18} color={colors.primaryForeground} />
        </View>
      </Animated.View>

      <View
        pointerEvents="auto"
        style={{
          position: 'absolute',
          left: 12,
          right: 12,
          ...(bubbleAtTop
            ? { top: Math.max(insets.top + 12, 18) }
            : { bottom: Math.max(insets.bottom + 18, 28) }),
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
        {step.waitForAction && (
          <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.7, marginTop: 8 }}>
            WAITING FOR YOU TO COMPLETE THIS STEP IN THE APP
          </Text>
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 11 }}>
          {!step.waitForAction && !step.autoClick && (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={nextStep}
              style={{ minHeight: 36, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}
            >
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.7 }}>
                {stepIndex < (topic?.steps.length ?? 1) - 1 ? 'NEXT' : 'FINISH TOPIC'}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="END TOUR"
            onPress={endTour}
            style={{ minHeight: 36, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive }}
          >
            <Text style={{ color: colors.destructiveForeground, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.7 }}>END TOUR</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
