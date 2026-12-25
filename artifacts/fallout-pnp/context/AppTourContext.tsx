import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { prepareAppTourNextStep, APP_TOUR_TOPICS, type AppTourStep, type AppTourLayer } from '@/data/appTour';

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
  activeLayers: readonly TourLayer[];
  registerTarget: (id: string, owner: object, rect: TourTargetRect | null, activate?: () => void) => void;
  registerLayer: (layer: TourLayer, owner: object, visible: boolean, onDismiss?: () => void) => void;
  dismissLayer: (layer: TourLayer) => void;
  startTour: () => void;
  confirmStart: () => void;
  selectTopic: (topicId: string) => void;
  showPrerequisite: (topicId: string) => void;
  showTopics: () => void;
  previousStep: () => void;
  nextStep: (targetId?: string) => void;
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
  const [activeLayers, setActiveLayers] = useState<TourLayer[]>([]);
  const targetOwners = useRef<Record<string, object>>({});
  const targetActions = useRef<Record<string, () => void>>({});
  const layerOwners = useRef<Partial<Record<TourLayer, object>>>({});
  const layerDismissers = useRef<Partial<Record<TourLayer, () => void>>>({});

  const registerTarget = useCallback((
    id: string,
    owner: object,
    rect: TourTargetRect | null,
    activate?: () => void,
  ) => {
    if (!rect) {
      if (targetOwners.current[id] !== owner) return;
      delete targetOwners.current[id];
      delete targetActions.current[id];
      setTargetRects(current => {
        if (!current[id]) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }

    targetOwners.current[id] = owner;
    if (activate) targetActions.current[id] = activate;
    else delete targetActions.current[id];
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

  const registerLayer = useCallback((
    layer: TourLayer,
    owner: object,
    visible: boolean,
    onDismiss?: () => void,
  ) => {
    if (!visible) {
      if (layerOwners.current[layer] !== owner) return;
      delete layerOwners.current[layer];
      delete layerDismissers.current[layer];
      setActiveLayers(current => current.includes(layer)
        ? current.filter(activeLayer => activeLayer !== layer)
        : current);
      return;
    }

    layerOwners.current[layer] = owner;
    if (onDismiss) layerDismissers.current[layer] = onDismiss;
    else delete layerDismissers.current[layer];
    setActiveLayers(current => current.includes(layer) ? current : [...current, layer]);
  }, []);

  const dismissLayer = useCallback((layer: TourLayer) => {
    layerDismissers.current[layer]?.();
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
    const currentStep = APP_TOUR_TOPICS.find(item => item.id === topicId)?.steps[stepIndex];
    if (currentStep?.layer && activeLayers.includes(currentStep.layer)) dismissLayer(currentStep.layer);
    setTopicId(null);
    setStepIndex(0);
    setScreen('topics');
    setMinimized(false);
  }, [activeLayers, dismissLayer, stepIndex, topicId]);

  const previousStep = useCallback(() => {
    if (stepIndex > 0) {
      const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
      const currentLayer = topic?.steps[stepIndex]?.layer;
      const previousLayer = topic?.steps[stepIndex - 1]?.layer;
      if (currentLayer && currentLayer !== previousLayer && activeLayers.includes(currentLayer)) {
        dismissLayer(currentLayer);
      }
      setStepIndex(index => index - 1);
    } else {
      const currentLayer = APP_TOUR_TOPICS.find(item => item.id === topicId)?.steps[stepIndex]?.layer;
      if (currentLayer && activeLayers.includes(currentLayer)) dismissLayer(currentLayer);
      setTopicId(null);
      setScreen('topics');
    }
  }, [activeLayers, dismissLayer, stepIndex, topicId]);

  const nextStep = useCallback((targetId?: string) => {
    const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
    if (!topic) {
      setTopicId(null);
      setScreen('topics');
      return;
    }
    const prepared = prepareAppTourNextStep(
      stepIndex,
      topic.steps.length,
      topic.steps[stepIndex],
      targetId,
      id => {
        const activate = targetActions.current[id];
        if (!activate) return false;
        activate();
        return true;
      },
    );
    if (prepared.waitsForAction) return;
    const transition = prepared.transition!;
    const currentLayer = topic.steps[stepIndex]?.layer;
    const nextLayer = transition.finished ? undefined : topic.steps[transition.stepIndex]?.layer;
    if (currentLayer && currentLayer !== nextLayer && activeLayers.includes(currentLayer)) {
      dismissLayer(currentLayer);
    }
    if (transition.finished) {
      setScreen('section-complete');
    } else {
      setStepIndex(transition.stepIndex);
    }
  }, [activeLayers, dismissLayer, stepIndex, topicId]);

  const completeAction = useCallback((actionId: string) => {
    const topic = APP_TOUR_TOPICS.find(item => item.id === topicId);
    const jumpToStep = (predicate: (step: AppTourStep) => boolean) => {
      const index = topic?.steps.findIndex(predicate) ?? -1;
      if (index < 0) return false;
      const currentLayer = topic?.steps[stepIndex]?.layer;
      const nextLayer = topic?.steps[index]?.layer;
      if (currentLayer && currentLayer !== nextLayer && activeLayers.includes(currentLayer)) {
        dismissLayer(currentLayer);
      }
      setStepIndex(index);
      setScreen('lesson');
      setMinimized(false);
      return true;
    };

    if (topicId === 'start-here' && actionId === 'new-campaign-cancelled') {
      jumpToStep(step => step.target === 'main.newCampaign');
      return;
    }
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
    if (actionId === 'campaign-tool-chest-opened' && topic?.steps[stepIndex]?.target === 'campaign.toolChest') {
      if (jumpToStep(step => step.target === 'campaign-tools.loot')) return;
    }
    if (topicId === 'campaign' && actionId === 'campaign-library-loaded') {
      if (jumpToStep(step => step.target === 'campaign.toolChest')) return;
    }

    if (topic?.steps[stepIndex]?.waitForAction === actionId) {
      nextStep();
    }
  }, [activeLayers, dismissLayer, nextStep, stepIndex, topicId]);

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
    activeLayers,
    registerTarget,
    registerLayer,
    dismissLayer,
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
    active, minimized, screen, topicId, stepIndex, targetRects, activeLayers, registerTarget,
    registerLayer, dismissLayer,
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
