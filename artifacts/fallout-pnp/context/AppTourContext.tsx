import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { APP_TOUR_TOPICS, type AppTourStep, type AppTourLayer } from '@/data/appTour';

export type TourScreen = 'confirm' | 'topics' | 'prerequisite' | 'lesson' | 'section-complete';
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
  registerTarget: (id: string, owner: object, rect: TourTargetRect | null) => void;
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
  const targetOwners = useRef<Record<string, object>>({});

  const registerTarget = useCallback((
    id: string,
    owner: object,
    rect: TourTargetRect | null,
  ) => {
    if (!rect) {
      if (targetOwners.current[id] !== owner) return;
      delete targetOwners.current[id];
      setTargetRects(current => {
        if (!current[id]) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }

    targetOwners.current[id] = owner;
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
      setScreen('section-complete');
    }
  }, [stepIndex, topicId]);

  const completeAction = useCallback((actionId: string) => {
    const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
    const jumpToStep = (predicate: (step: AppTourStep) => boolean) => {
      const index = topic?.steps.findIndex(predicate) ?? -1;
      if (index < 0) return false;
      setStepIndex(index);
      setScreen('lesson');
      setMinimized(false);
      return true;
    };

    if (topicId === 'start-here' && actionId === 'new-campaign-opened') {
      jumpToStep(step => step.target === 'main.newCampaign.name');
      return;
    }
    if (topicId === 'start-here' && actionId === 'campaign-library-opened') {
      if (jumpToStep(step => step.targets?.includes('campaign-library.load') ?? false)) return;
    }
    if (topicId === 'start-here' && actionId === 'campaign-ready') {
      jumpToStep(step => step.route === '/(tabs)' && step.target === 'navigation.combat');
      return;
    }
    if (actionId === 'character-form-opened') {
      if (jumpToStep(step => step.target === 'character-editor.name')) return;
    }
    if (actionId === 'combat-visualizer-opened') {
      if (jumpToStep(step => step.target === 'combat-visualizer.place-combatant')) return;
    }
    if (actionId === 'campaign-tool-chest-opened') {
      if (jumpToStep(step => step.target === 'campaign-tools.loot')) return;
    }
    if (topicId === 'campaign' && actionId === 'campaign-library-loaded') {
      if (jumpToStep(step => step.target === 'campaign.toolChest')) return;
    }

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
    active, minimized, screen, topicId, stepIndex, targetRects, registerTarget,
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
