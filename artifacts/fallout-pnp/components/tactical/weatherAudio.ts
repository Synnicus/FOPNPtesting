import {
  DEFAULT_TACTICAL_LIGHTING_CONDITION,
  DEFAULT_TACTICAL_MOON_PHASE,
  DEFAULT_TACTICAL_TIME_OF_DAY,
  resolveTacticalWeatherPreset,
  type TacticalLightingCondition,
  type TacticalMoonPhase,
  type TacticalTimeOfDay,
} from '../../data/combatLighting.ts';

export const ATMOSPHERIC_LIGHTNING_EVENT = 'atomic-tabletop:atmospheric-lightning';

export interface AtmosphericSoundProfile {
  rain: number;
  wind: number;
  snowfall: number;
  geigerClicks: boolean;
  thunder: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function atmosphericSoundProfileForPreset(
  weatherPresetId: unknown,
  lightingCondition: TacticalLightingCondition = DEFAULT_TACTICAL_LIGHTING_CONDITION,
  timeOfDay: TacticalTimeOfDay = DEFAULT_TACTICAL_TIME_OF_DAY,
  moonPhase: TacticalMoonPhase = DEFAULT_TACTICAL_MOON_PHASE,
): AtmosphericSoundProfile {
  const preset = resolveTacticalWeatherPreset(weatherPresetId, lightingCondition, timeOfDay, moonPhase);
  const intensity = clamp(preset.intensity, 0, 1);
  switch (preset.particleType) {
    case 'rain':
      return {
        rain: 0.16 + intensity * 0.44,
        wind: preset.id === 'hurricane_tornado' ? 0.92 : intensity * 0.2,
        snowfall: 0,
        geigerClicks: false,
        thunder: preset.id === 'downpour' || preset.id === 'hurricane_tornado',
      };
    case 'dust':
      return { rain: 0, wind: 0.34 + intensity * 0.56, snowfall: 0, geigerClicks: false, thunder: false };
    case 'radstorm':
      return { rain: 0, wind: 0.7, snowfall: 0, geigerClicks: true, thunder: true };
    case 'snow':
      return {
        rain: 0,
        wind: preset.id === 'blizzard' ? 0.9 : 0.18,
        snowfall: 0.22 + intensity * 0.4,
        geigerClicks: false,
        thunder: false,
      };
    case 'legacy-mixed':
      return { rain: 0.42, wind: 0.58, snowfall: 0, geigerClicks: false, thunder: false };
    default:
      return { rain: 0, wind: 0, snowfall: 0, geigerClicks: false, thunder: false };
  }
}

type FilterSettings = { type: BiquadFilterType; frequency: number; q?: number };
type AudioNodeLike = AudioNode & { stop?: () => void };

function dispatchLightning(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(ATMOSPHERIC_LIGHTNING_EVENT));
}

/** Keeps storm flashes active even when the player has muted atmospheric audio. */
export function startAtmosphericLightning(
  profile: AtmosphericSoundProfile,
  onLightning?: () => void,
): () => void {
  if (!profile.thunder || typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }
  let stopped = false;
  let paused = document.visibilityState === 'hidden';
  let timer: ReturnType<typeof setTimeout> | null = null;
  const scheduleNext = () => {
    if (stopped || paused) return;
    timer = setTimeout(() => {
      timer = null;
      if (stopped || paused) return;
      dispatchLightning();
      onLightning?.();
      scheduleNext();
    }, 11_000 + Math.random() * 22_000);
  };
  const onVisibilityChange = () => {
    paused = document.visibilityState === 'hidden';
    if (paused) {
      if (timer) clearTimeout(timer);
      timer = null;
      return;
    }
    scheduleNext();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  scheduleNext();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

/** Starts short procedural weather loops and returns a complete lifecycle cleanup. */
export function startAtmosphericWeatherAudio(
  profile: AtmosphericSoundProfile,
  volume: number,
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined;
  const audioWindow = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioContextConstructor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
  if (!AudioContextConstructor) return () => undefined;
  if (profile.rain <= 0 && profile.wind <= 0 && profile.snowfall <= 0
    && !profile.geigerClicks && !profile.thunder) return () => undefined;

  let context: AudioContext;
  try {
    context = new AudioContextConstructor();
  } catch {
    return () => undefined;
  }
  const master = context.createGain();
  master.gain.value = clamp(volume, 0, 1) * 0.34;
  master.connect(context.destination);
  const activeNodes: AudioNodeLike[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const noise = context.createBuffer(1, Math.round(context.sampleRate * 2), context.sampleRate);
  const noiseData = noise.getChannelData(0);
  let lowFrequencyNoise = 0;
  for (let index = 0; index < noiseData.length; index++) {
    const white = Math.random() * 2 - 1;
    lowFrequencyNoise = lowFrequencyNoise * 0.94 + white * 0.06;
    noiseData[index] = lowFrequencyNoise * 3.2;
  }

  let stopped = false;
  let paused = document.visibilityState === 'hidden';
  const schedule = (callback: () => void, delay: number) => {
    if (stopped || paused) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!stopped && !paused) callback();
    }, delay);
    timers.add(timer);
  };
  const clearTimers = () => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };
  const releaseNodes = (nodes: AudioNodeLike[]) => {
    for (const node of nodes) {
      const index = activeNodes.indexOf(node);
      if (index >= 0) activeNodes.splice(index, 1);
      try {
        node.disconnect();
      } catch {
        // A node may already be disconnected by the browser.
      }
    }
  };

  const addNoiseLoop = (filters: FilterSettings[], gainAmount: number, gusting = false) => {
    if (gainAmount <= 0) return;
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    let output: AudioNode = source;
    for (const settings of filters) {
      const filter = context.createBiquadFilter();
      filter.type = settings.type;
      filter.frequency.value = settings.frequency;
      if (settings.q !== undefined) filter.Q.value = settings.q;
      output.connect(filter);
      output = filter;
      activeNodes.push(filter);
    }
    const gain = context.createGain();
    gain.gain.value = gainAmount;
    output.connect(gain);
    gain.connect(master);
    source.start();
    activeNodes.push(source, gain);
    if (gusting) {
      const lfo = context.createOscillator();
      const depth = context.createGain();
      lfo.frequency.value = 0.07;
      depth.gain.value = gainAmount * 0.45;
      lfo.connect(depth);
      depth.connect(gain.gain);
      lfo.start();
      activeNodes.push(lfo, depth);
    }
  };

  if (profile.rain > 0) {
    addNoiseLoop(
      [{ type: 'highpass', frequency: 260 }, { type: 'lowpass', frequency: 7600 }],
      profile.rain * 0.32,
    );
  }
  if (profile.wind > 0) {
    addNoiseLoop(
      [{ type: 'lowpass', frequency: 1500 }, { type: 'bandpass', frequency: 360, q: 0.55 }],
      profile.wind * 0.27,
      true,
    );
    addNoiseLoop(
      [{ type: 'bandpass', frequency: 1100, q: 0.42 }],
      profile.wind * 0.09,
      true,
    );
  }
  if (profile.snowfall > 0) {
    addNoiseLoop(
      [{ type: 'highpass', frequency: 1300 }, { type: 'lowpass', frequency: 6200 }],
      profile.snowfall * 0.12,
    );
  }

  const playThunder = () => {
    if (stopped || paused) return;
    const now = context.currentTime;
    const rumbleDuration = 1.8 + Math.random() * 2.2;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 90 + Math.random() * 210;
    const thunderGain = context.createGain();
    const peak = 0.2 + Math.random() * 0.28;
    thunderGain.gain.setValueAtTime(0.0001, now);
    thunderGain.gain.exponentialRampToValueAtTime(peak, now + 0.025 + Math.random() * 0.04);
    thunderGain.gain.exponentialRampToValueAtTime(0.0001, now + rumbleDuration);
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(filter);
    filter.connect(thunderGain);
    thunderGain.connect(master);
    source.start(now);
    source.stop(now + rumbleDuration + 0.1);
    const thunderNodes: AudioNodeLike[] = [source, filter, thunderGain];
    activeNodes.push(...thunderNodes);
    source.addEventListener('ended', () => releaseNodes(thunderNodes), { once: true });
    if (Math.random() > 0.64) {
      schedule(() => playThunderRumble(0.12 + Math.random() * 0.2), 550 + Math.random() * 650);
    }
  };

  function playThunderRumble(strength: number): void {
    if (stopped || paused) return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = noise;
    source.loop = true;
    filter.type = 'lowpass';
    filter.frequency.value = 75 + Math.random() * 115;
    gain.gain.setValueAtTime(Math.max(0.0001, strength), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5 + Math.random() * 1.3);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
    source.stop(now + 3);
    const rumbleNodes: AudioNodeLike[] = [source, filter, gain];
    activeNodes.push(...rumbleNodes);
    source.addEventListener('ended', () => releaseNodes(rumbleNodes), { once: true });
  }

  const playGeigerBurst = () => {
    if (stopped || paused) return;
    const clickCount = 2 + Math.floor(Math.random() * 5);
    for (let index = 0; index < clickCount; index++) {
      schedule(() => {
        if (stopped || paused) return;
        const now = context.currentTime;
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'square';
        oscillator.frequency.setValueAtTime(2600 + Math.random() * 2500, now);
        oscillator.frequency.exponentialRampToValueAtTime(900 + Math.random() * 500, now + 0.035);
        envelope.gain.setValueAtTime(0.0001, now);
        envelope.gain.exponentialRampToValueAtTime(0.14, now + 0.003);
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        oscillator.connect(envelope);
        envelope.connect(master);
        oscillator.start(now);
        oscillator.stop(now + 0.05);
        const clickNodes: AudioNodeLike[] = [oscillator, envelope];
        activeNodes.push(...clickNodes);
        oscillator.addEventListener('ended', () => releaseNodes(clickNodes), { once: true });
      }, index * (45 + Math.random() * 75));
    }
  };

  const scheduleGeiger = () => schedule(() => {
    playGeigerBurst();
    scheduleGeiger();
  }, 1200 + Math.random() * 3800);
  if (profile.geigerClicks) scheduleGeiger();
  const onLightningEvent = () => playThunder();
  if (profile.thunder) window.addEventListener(ATMOSPHERIC_LIGHTNING_EVENT, onLightningEvent);

  const onVisibilityChange = () => {
    paused = document.visibilityState === 'hidden';
    if (paused) {
      clearTimers();
      void context.suspend().catch(() => undefined);
      return;
    }
    void context.resume().catch(() => undefined);
    if (profile.geigerClicks) scheduleGeiger();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  let resumeListenerActive = true;
  const resumeOnGesture = () => {
    if (!resumeListenerActive) return;
    resumeListenerActive = false;
    document.removeEventListener('pointerdown', resumeOnGesture);
    document.removeEventListener('keydown', resumeOnGesture);
    void context.resume().catch(() => undefined);
  };
  document.addEventListener('pointerdown', resumeOnGesture);
  document.addEventListener('keydown', resumeOnGesture);
  if (!paused) void context.resume().catch(() => undefined);

  return () => {
    if (stopped) return;
    stopped = true;
    clearTimers();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener(ATMOSPHERIC_LIGHTNING_EVENT, onLightningEvent);
    document.removeEventListener('pointerdown', resumeOnGesture);
    document.removeEventListener('keydown', resumeOnGesture);
    for (const node of activeNodes) {
      try {
        node.stop?.();
        node.disconnect();
      } catch {
        // Nodes may already have ended during a preset change.
      }
    }
    void context.close().catch(() => undefined);
  };
}
