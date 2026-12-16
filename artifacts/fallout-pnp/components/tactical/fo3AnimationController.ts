import * as THREE from 'three';
import { parseKf, type KfSequence } from '../../data/fo3/nif.ts';
import { readFo3Asset, listFo3Assets } from '../../data/fo3/library.ts';
import { findAnimationPath, type Fo3AnimationEvent } from '../../data/fo3/mapping.ts';

/** Convert a parsed NiControllerSequence into a Three.js clip (tracks keyed by node name). */
export function kfSequenceToClip(sequence: KfSequence, name = sequence.name): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of sequence.tracks) {
    if (track.translations) {
      tracks.push(new THREE.VectorKeyframeTrack(`${track.node}.position`, track.times, track.translations.flat()));
    }
    if (track.rotations) {
      // NIF quaternions are w,x,y,z; Three.js is x,y,z,w.
      const values: number[] = [];
      for (const [w, x, y, z] of track.rotations) values.push(x, y, z, w);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${track.node}.quaternion`, track.times, values));
    }
    if (track.scales) {
      tracks.push(new THREE.VectorKeyframeTrack(
        `${track.node}.scale`, track.times, track.scales.flatMap(s => [s, s, s]),
      ));
    }
  }
  return new THREE.AnimationClip(name, sequence.duration || -1, tracks);
}

export async function loadKfClips(path: string): Promise<THREE.AnimationClip[]> {
  const sequences = parseKf(await readFo3Asset(path));
  return sequences.map(sequence => kfSequenceToClip(sequence, path));
}

/** Combat events the controller can respond to. */
export type Fo3CombatEvent =
  | { type: 'move'; gait: 'walk' | 'run' | 'sneak' }
  | { type: 'stop' }
  | { type: 'equip' } | { type: 'ready' } | { type: 'aim' }
  | { type: 'fire' } | { type: 'melee' } | { type: 'reload' }
  | { type: 'hit' } | { type: 'stimpak' }
  | { type: 'stance'; stance: 'standing' | 'crouch' | 'prone' | 'unconscious' | 'dead' };

const ONE_SHOT: ReadonlySet<Fo3AnimationEvent> = new Set([
  'equip', 'fire', 'melee', 'reload', 'hit', 'stimpak',
]);
const HELD_STANCES: ReadonlySet<Fo3AnimationEvent> = new Set(['crouch', 'prone', 'unconscious', 'dead']);

export interface Fo3AnimationControllerOptions {
  /** Folder holding the subject's animation set (e.g. meshes\characters\_male). */
  animDir: string;
  /** Selected non-aiming idle KF path from the NPC idle library. */
  idlePath?: string | null;
}

export class Fo3AnimationController {
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<Fo3AnimationEvent, THREE.AnimationClip>();
  private readonly pool: string[];
  private current: THREE.AnimationAction | null = null;
  private baseEvent: Fo3AnimationEvent = 'idle';
  private disposed = false;

  constructor(private readonly root: THREE.Object3D, private readonly options: Fo3AnimationControllerOptions) {
    this.mixer = new THREE.AnimationMixer(root);
    this.pool = listFo3Assets(options.animDir + '\\', /\.kf$/);
    this.mixer.addEventListener('finished', () => {
      if (!this.disposed && !HELD_STANCES.has(this.baseEvent)) void this.play(this.baseEvent, false);
    });
  }

  /** Resolve which KF file serves an event, loading it on first use. */
  private async clipFor(event: Fo3AnimationEvent): Promise<THREE.AnimationClip | null> {
    const cached = this.clips.get(event);
    if (cached) return cached;
    const path = event === 'idle' && this.options.idlePath
      ? this.options.idlePath
      : findAnimationPath(this.options.animDir, event, this.pool);
    if (!path) return null;
    try {
      const clip = (await loadKfClips(path))[0];
      if (!clip) return null;
      this.clips.set(event, clip);
      return clip;
    } catch {
      return null;
    }
  }

  private async play(event: Fo3AnimationEvent, oneShot: boolean): Promise<void> {
    const clip = await this.clipFor(event);
    if (!clip || this.disposed) return;
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.clampWhenFinished = oneShot || HELD_STANCES.has(event);
    next.setLoop(oneShot || HELD_STANCES.has(event) ? THREE.LoopOnce : THREE.LoopRepeat, oneShot || HELD_STANCES.has(event) ? 1 : Infinity);
    if (this.current && this.current !== next) next.crossFadeFrom(this.current, 0.2, false);
    next.play();
    this.current = next;
  }

  /** Change the non-aiming idle; takes effect immediately when idling. */
  async setIdle(path: string | null): Promise<void> {
    this.options.idlePath = path;
    this.clips.delete('idle');
    if (this.baseEvent === 'idle') await this.play('idle', false);
  }

  async handle(event: Fo3CombatEvent): Promise<void> {
    let name: Fo3AnimationEvent;
    switch (event.type) {
      case 'move': name = event.gait; break;
      case 'stop': name = 'idle'; break;
      case 'stance': name = event.stance === 'standing' ? 'idle' : event.stance; break;
      default: name = event.type;
    }
    if (ONE_SHOT.has(name)) {
      if (!(await this.clipFor(name))) return; // Missing clip: leave the current pose untouched.
      await this.play(name, true);
      return;
    }
    this.baseEvent = name;
    await this.play(name, false);
  }

  update(deltaSeconds: number): void {
    this.mixer.update(deltaSeconds);
  }

  dispose(): void {
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
