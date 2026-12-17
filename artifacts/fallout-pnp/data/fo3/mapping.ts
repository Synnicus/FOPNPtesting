import { listFo3Assets } from './library.ts';

/** Maps the app's built-in races and creatures to folders in the game's meshes archive. */

export interface Fo3Subject {
  /** Archive folder holding the skeleton, body NIFs and the animation set. */
  dir: string;
  /** True for humanoid skeletons that assemble body parts and take equipment. */
  humanoid: boolean;
  /** Animation folder when the animations live elsewhere. */
  animDir?: string;
}

const RACE_DIRS: Record<string, Fo3Subject> = {
  human: { dir: 'meshes\\characters\\_male', humanoid: true },
  ghoul: { dir: 'meshes\\characters\\_male', humanoid: true },
  halfMutant: { dir: 'meshes\\characters\\_male', humanoid: true },
  superMutant: { dir: 'meshes\\creatures\\supermutant', humanoid: true },
  nightkin: { dir: 'meshes\\creatures\\nightkin', humanoid: true },
  feralGhoul: { dir: 'meshes\\creatures\\ghoulferal', humanoid: true },
  deathclaw: { dir: 'meshes\\creatures\\deathclaw', humanoid: false },
  dog: { dir: 'meshes\\creatures\\dog', humanoid: false },
  molerat: { dir: 'meshes\\creatures\\molerat', humanoid: false },
  radscorpion: { dir: 'meshes\\creatures\\radscorpion', humanoid: false },
  yaoguai: { dir: 'meshes\\creatures\\yaoguai', humanoid: false },
  gecko: { dir: 'meshes\\creatures\\gecko', humanoid: false },
  coyote: { dir: 'meshes\\creatures\\coyote', humanoid: false },
  mantis: { dir: 'meshes\\creatures\\mantis', humanoid: false },
  centaur: { dir: 'meshes\\creatures\\centaur', humanoid: false },
  floater: { dir: 'meshes\\creatures\\floater', humanoid: false },
  protectron: { dir: 'meshes\\creatures\\protectron', humanoid: false },
  misterhandy: { dir: 'meshes\\creatures\\misterhandy', humanoid: false },
  mistergutsy: { dir: 'meshes\\creatures\\mistergutsy', humanoid: false },
  sentrybot: { dir: 'meshes\\creatures\\sentrybot', humanoid: false },
  robobrain: { dir: 'meshes\\creatures\\robobrain', humanoid: false },
  securitron: { dir: 'meshes\\creatures\\securitron', humanoid: false },
};

/** Race tag id fragments (e.g. `race-coyote`) that select a creature folder. */
const TAG_ALIASES: [RegExp, string][] = [
  [/feral/, 'feralGhoul'], [/night/, 'nightkin'], [/coyote/, 'coyote'], [/gecko/, 'gecko'],
  [/mantis/, 'mantis'], [/protectron/, 'protectron'], [/handy/, 'misterhandy'], [/gutsy/, 'mistergutsy'],
  [/sentry/, 'sentrybot'], [/robobrain/, 'robobrain'], [/securitron/, 'securitron'],
];

export function resolveFo3Subject(race: string | undefined, raceTagIds: readonly string[] = []): Fo3Subject | null {
  for (const tag of raceTagIds) {
    const alias = TAG_ALIASES.find(([pattern]) => pattern.test(tag));
    if (alias) return RACE_DIRS[alias[1]];
  }
  return race ? RACE_DIRS[race] ?? null : null;
}

export interface Fo3ModelParts {
  skeleton: string | null;
  bodies: string[];
}

/** Find the skeleton and body meshes of a subject among the loaded archives. */
export function resolveFo3ModelParts(subject: Fo3Subject, extraBodies: string[] = []): Fo3ModelParts {
  const prefix = subject.dir + '\\';
  const nifs = listFo3Assets(prefix, /\.nif$/).filter(path => !path.slice(prefix.length).includes('\\'));
  const skeleton = nifs.find(path => path.endsWith('\\skeleton.nif')) ?? null;
  const skip = /skeleton|gore|dismember|_go\.|\bfx|ragdoll|behavior|collision|_lod|facegen|head|hair|eye/;
  const humanBody = /(upperbody|lowerbody|hand)\.nif$/;
  const bodies = subject.humanoid && subject.dir.endsWith('_male')
    ? nifs.filter(path => humanBody.test(path))
    : nifs.filter(path => !skip.test(path.slice(prefix.length)));
  const seen = new Set<string>();
  const uniqueBodies = [...bodies, ...extraBodies].filter(path => {
    const key = path.toLowerCase().replace(/\//g, '\\');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { skeleton, bodies: uniqueBodies };
}

export type Fo3AnimationEvent =
  | 'idle' | 'walk' | 'run' | 'sneak' | 'equip' | 'ready' | 'aim' | 'fire' | 'melee' | 'reload'
  | 'hit' | 'stimpak' | 'crouch' | 'prone' | 'unconscious' | 'dead';

/** Candidate animation file-name patterns per event; the first match in the set is used. */
export const EVENT_PATTERNS: Record<Fo3AnimationEvent, RegExp[]> = {
  idle: [/\\mtidle\.kf$/, /\\idle\.kf$/, /idle.*\.kf$/],
  walk: [/\\mtforward\.kf$/, /walkforward\.kf$/, /\\walk.*\.kf$/],
  run: [/runforward\.kf$/, /\\mtfastforward\.kf$/, /\\run.*\.kf$/, /fastforward\.kf$/],
  sneak: [/sneakforward\.kf$/, /\\sneak.*forward.*\.kf$/, /sneak.*\.kf$/],
  equip: [/equip(?!.*un).*\.kf$/, /\\.*equip.*\.kf$/],
  ready: [/\\.*ready.*\.kf$/, /mtidle\.kf$/],
  aim: [/\\.*(?:aim|attackready|aimidle).*\.kf$/, /\\.*ready.*\.kf$/],
  fire: [/\\.*attackrightmed.*\.kf$/, /\\.*attack(?:right)?\d*\.kf$/, /\\.*attack.*\.kf$/],
  melee: [/\\.*(?:attackleft|attackpower|attack).*\.kf$/],
  reload: [/\\.*reload.*\.kf$/],
  hit: [/\\.*(?:hitreact|stagger|recoil|hit).*\.kf$/],
  stimpak: [/\\.*(?:stimpak|drink|eat|use).*\.kf$/],
  crouch: [/\\.*sneak.*idle.*\.kf$/, /\\.*crouch.*\.kf$/, /\\.*sneakmtidle\.kf$/],
  prone: [/\\.*(?:prone|lying|knockdown|getup).*\.kf$/],
  unconscious: [/\\.*(?:unconscious|knockout|knockdown).*\.kf$/],
  dead: [/\\.*(?:death|dead|deathpose).*\.kf$/],
};

export function findAnimationPath(dir: string, event: Fo3AnimationEvent, candidates?: string[]): string | null {
  const pool = candidates ?? listFo3Assets(dir + '\\', /\.kf$/);
  for (const pattern of EVENT_PATTERNS[event]) {
    const match = pool.find(path => pattern.test(path));
    if (match) return match;
  }
  return null;
}

/** Idle animations a character can be given (non-aiming idles in the NPC idle library). */
export function listIdleAnimations(subject: Fo3Subject): string[] {
  const sets = [
    subject.dir + '\\idleanims\\',
    'meshes\\characters\\_male\\idleanims\\',
  ];
  const seen = new Set<string>();
  for (const set of sets) {
    for (const path of listFo3Assets(set, /\.kf$/)) {
      if (!/aim|attack|ready|weapon|equip|reload|death|dead|walk|run|sneak/.test(path)) seen.add(path);
    }
  }
  return [...seen];
}

export const FO3_RACE_KEYS = Object.keys(RACE_DIRS);

/** Pick a body family for a preset record from its race record or creature model path. */
export function raceKeyForPreset(modelPath: string | undefined, raceEditorId: string | undefined): string | undefined {
  const model = (modelPath ?? '').toLowerCase().replace(/\//g, '\\');
  for (const [key, subject] of Object.entries(RACE_DIRS)) {
    const dir = subject.dir.replace(/^meshes\\/, '');
    if (dir.startsWith('creatures') && model.includes(dir)) return key;
  }
  const race = (raceEditorId ?? '').toLowerCase();
  if (/feral/.test(race)) return 'feralGhoul';
  if (/ghoul/.test(race)) return 'ghoul';
  if (/nightkin/.test(race)) return 'nightkin';
  if (/mutant/.test(race)) return 'superMutant';
  if (race) return 'human';
  return undefined;
}
