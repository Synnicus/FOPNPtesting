import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { APP_TOUR_TOPICS, type AppTourLayer } from '@/data/appTour';

export type TourScreen = 'confirm' | 'topics' | 'prerequisite' | 'lesson';
export type TourLayer = AppTourLayer;

export interface TourTargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AppTourContextValue {
  active: boolean;
  minimized: boolean;
  screen: TourScreen;
  topicId: string | null;
  stepIndex: number;
  targetRects: Readonly<Record<string, TourTargetRect>>;
  registerTarget: (id: string, owner: object, rect: TourTargetRect | null, onTourPress?: () => void) => void;
  activateTarget: (id: string) => void;
  startTour: () => void;
  confirmStart: () => void;
  selectTopic: (topicId: string) => void;
  showPrerequisite: (topicId: string) => void;
  showTopics: () => void;
  previousStep: () => void;
  nextStep: () => void;
  completeAction: (actionId: string) => void;
  minimizeTour: () => void;
  resumeTour: () => void;
  endTour: () => void;
}

const AppTourContext = createContext<AppTourContextValue | null>(null);

export function AppTourProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [screen, setScreen] = useState<TourScreen>('topics');
  const [topicId, setTopicId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRects, setTargetRects] = useState<Record<string, TourTargetRect>>({});
  const targetActions = useRef<Record<string, { owner: object; action?: () => void }>>({});

  const registerTarget = useCallback((
    id: string,
    owner: object,
    rect: TourTargetRect | null,
    onTourPress?: () => void,
  ) => {
    const existing = targetActions.current[id];
    if (!rect) {
      if (existing?.owner === owner) {
        delete targetActions.current[id];
        setTargetRects(current => {
          if (!current[id]) return current;
          const next = { ...current };
          delete next[id];
          return next;
        });
      }
      return;
    }

    targetActions.current[id] = { owner, action: onTourPress };
    setTargetRects(current => {
      const previous = current[id];
      if (previous
        && Math.abs(previous.x - rect.x) < 1
        && Math.abs(previous.y - rect.y) < 1
        && Math.abs(previous.width - rect.width) < 1
        && Math.abs(previous.height - rect.height) < 1) {
        return current;
      }
      return { ...current, [id]: rect };
    });
  }, []);

  const activateTarget = useCallback((id: string) => {
    targetActions.current[id]?.action?.();
  }, []);

  const startTour = useCallback(() => {
    setTopicId(null);
    setStepIndex(0);
    setScreen('confirm');
    setMinimized(false);
    setActive(true);
  }, []);

  const confirmStart = useCallback(() => {
    setTopicId(null);
    setStepIndex(0);
    setScreen('topics');
    setMinimized(false);
    setActive(true);
  }, []);

  const selectTopic = useCallback((nextTopicId: string) => {
    setTopicId(nextTopicId);
    setStepIndex(0);
    setScreen('lesson');
    setMinimized(false);
    setActive(true);
  }, []);

  const showPrerequisite = useCallback((nextTopicId: string) => {
    setTopicId(nextTopicId);
    setStepIndex(0);
    setScreen('prerequisite');
    setMinimized(false);
    setActive(true);
  }, []);

  const showTopics = useCallback(() => {
    setTopicId(null);
    setStepIndex(0);
    setScreen('topics');
    setMinimized(false);
  }, []);

  const previousStep = useCallback(() => {
    if (stepIndex > 0) {
      setStepIndex(index => index - 1);
    } else {
      setTopicId(null);
      setScreen('topics');
    }
  }, [stepIndex]);

  const nextStep = useCallback(() => {
    const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
    if (!topic) {
      setTopicId(null);
      setScreen('topics');
      return;
    }
    if (stepIndex < topic.steps.length - 1) {
      setStepIndex(index => index + 1);
    } else {
      setTopicId(null);
      setStepIndex(0);
      setScreen('topics');
    }
  }, [stepIndex, topicId]);

  const completeAction = useCallback((actionId: string) => {
    const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
    if (topic?.steps[stepIndex]?.waitForAction === actionId) {
      nextStep();
    }
  }, [nextStep, stepIndex, topicId]);

  const minimizeTour = useCallback(() => setMinimized(true), []);
  const resumeTour = useCallback(() => setMinimized(false), []);
  const endTour = useCallback(() => {
    setActive(false);
    setMinimized(false);
    setTopicId(null);
    setStepIndex(0);
    setScreen('topics');
  }, []);

  const value = useMemo(() => ({
    active,
    minimized,
    screen,
    topicId,
    stepIndex,
    targetRects,
    registerTarget,
    activateTarget,
    startTour,
    confirmStart,
    selectTopic,
    showPrerequisite,
    showTopics,
    previousStep,
    nextStep,
    completeAction,
    minimizeTour,
    resumeTour,
    endTour,
  }), [
    active, minimized, screen, topicId, stepIndex, targetRects, registerTarget, activateTarget,
    startTour, confirmStart, selectTopic, showPrerequisite, showTopics, previousStep, nextStep, completeAction,
    minimizeTour, resumeTour, endTour,
  ]);

  return <AppTourContext.Provider value={value}>{children}</AppTourContext.Provider>;
}

export function useAppTour() {
  const context = useContext(AppTourContext);
  if (!context) throw new Error('useAppTour must be used inside AppTourProvider');
  return context;
}
