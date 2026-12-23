import * as THREE from 'three';
import type { Character } from '../../context/types.ts';
import { getFo3Library, isFo3LibraryReady as libraryReady, hasFo3Asset, readFo3AssetSource, type Fo3ResolvedAsset } from '../../data/fo3/library.ts';
import { fo3RaceRecordForKey, fo3RecordModelPaths } from '../../data/fo3/esm.ts';
import { buildNifModel, FO3_UNIT_SCALE, type Fo3BuiltModel } from '../../data/fo3/model.ts';
import { resolveFo3ModelParts, resolveFo3Subject } from '../../data/fo3/mapping.ts';
import { Fo3AnimationController, type Fo3CombatEvent } from './fo3AnimationController.ts';
import { setFo3CharacterNifDiagnostic, type Fo3CharacterNifDiagnostic, type Fo3NifAssetDiagnostic } from '../../data/fo3/diagnostics.ts';

/** Whether the campaign has the experimental local-assets option on (set by the visualizer). */
let renderingEnabled = false;
export function setFo3RenderingEnabled(enabled: boolean): void { renderingEnabled = enabled; }
export function isFo3RenderingActive(): boolean { return renderingEnabled && libraryReady(); }

interface Registered { generation: number; controller: Fo3AnimationController; root: THREE.Object3D }

let previewSpin = false;
/** Rotate figures slowly (used by the creator's live preview). */
export function setFo3PreviewSpin(enabled: boolean): void { previewSpin = enabled; }
const registry = new Map<string, Registered>();
const combatEventListeners = new Set<(characterId: string, event: Fo3CombatEvent) => void>();

export function tickFo3Controllers(generation: number, deltaSeconds: number): void {
  for (const entry of registry.values()) {
    if (entry.generation !== generation) continue;
    entry.controller.update(deltaSeconds);
    if (previewSpin) entry.root.rotation.y += deltaSeconds * 0.8;
  }
}

export function releaseFo3Controllers(beforeGeneration: number): void {
  for (const [id, entry] of registry) {
    if (entry.generation < beforeGeneration) { entry.controller.dispose(); registry.delete(id); }
  }
}

export function sendFo3CombatEvent(characterId: string, event: Fo3CombatEvent): void {
  void registry.get(characterId)?.controller.handle(event);
  combatEventListeners.forEach(listener => listener(characterId, event));
}

/** Apply a host-broadcast event locally without echoing it back to peers. */
export function receiveFo3CombatEvent(characterId: string, event: Fo3CombatEvent): void {
  void registry.get(characterId)?.controller.handle(event);
}

export function subscribeFo3CombatEvents(listener: (characterId: string, event: Fo3CombatEvent) => void): () => void {
  combatEventListeners.add(listener);
  return () => combatEventListeners.delete(listener);
}

type Stance = 'standing' | 'crouch' | 'prone' | 'unconscious' | 'dead';
const restingStances = new Map<string, Stance>();

function failedNifAssetDiagnostic(path: string, error: unknown, source?: Fo3ResolvedAsset): Fo3NifAssetDiagnostic {
  return {
    requestedPath: path,
    resolvedPath: source ? `${source.archiveName}:${source.internalPath}` : null,
    archiveName: source?.archiveName ?? null,
    headerVersion: null,
    blockTypes: [],
    verticesBeforePartition: 0,
    verticesAfterPartition: 0,
    trianglesBeforePartition: 0,
    trianglesAfterPartition: 0,
    partitionFallbackTriangles: 0,
    cacheHit: false,
    missingDdsTextures: [],
    error: error instanceof Error ? error.message : 'Could not load this NIF asset.',
  };
}

/** Remember the posture a combatant returns to after movement or one-shot actions. */
export function setFo3RestingStance(characterId: string, stance: Stance): void {
  restingStances.set(characterId, stance);
}

export function startFo3Movement(characterId: string, gait: 'walk' | 'run' | 'sneak'): void {
  sendFo3CombatEvent(characterId, { type: 'move', gait });
}

/** Back to the selected non-aiming idle (or the held posture) on arrival. */
export function finishFo3Movement(characterId: string): void {
  const stance = restingStances.get(characterId) ?? 'standing';
  sendFo3CombatEvent(characterId, stance === 'standing' ? { type: 'stop' } : { type: 'stance', stance });
}

export interface Fo3Figure {
  root: THREE.Group;
  model: Fo3BuiltModel;
  controller: Fo3AnimationController;
}

/** Build the textured, skinned figure for a character, or null when assets are unavailable. */
export async function buildFo3Figure(
  character: Pick<Character, 'id' | 'name' | 'race' | 'fo3Appearance'>,
  raceTagIds: readonly string[],
  targetHeight: number,
  generation: number,
  characterId: string,
): Promise<Fo3Figure | null> {
  if (!isFo3RenderingActive()) return null;
  const appearance = character.fo3Appearance;
  const subject = resolveFo3Subject(appearance?.raceKey ?? character.race, raceTagIds);
  if (!subject) return null;
  const index = getFo3Library().index;
  const gender = appearance?.modelGender ?? 'male';
  const modelPathsFor = (formId: number | undefined) => {
    if (formId === undefined) return [];
    const record = index?.byFormId.get(formId);
    return fo3RecordModelPaths(index, record, gender).map(model =>
      /^meshes[\\/]/i.test(model) ? model : `meshes\\${model}`);
  };
  const preset = appearance?.presetFormId !== undefined ? index?.byFormId.get(appearance.presetFormId) : undefined;
  const raceRecordId = appearance?.raceFormId ?? preset?.race;
  const raceRecord = raceRecordId !== undefined
    ? index?.byFormId.get(raceRecordId)
    : fo3RaceRecordForKey(index, appearance?.raceKey ?? character.race);
  const racePaths = fo3RecordModelPaths(index, raceRecord, gender).map(model =>
    /^meshes[\\/]/i.test(model) ? model : `meshes\\${model}`);
  const hairPaths = modelPathsFor(appearance?.hairFormId);
  const hairPath = hairPaths[0];
  const recipeModels = [
    ...racePaths,
    ...hairPaths,
    ...(appearance?.headPartFormIds ?? []).flatMap(modelPathsFor),
    ...modelPathsFor(appearance?.armorFormId),
    ...modelPathsFor(appearance?.headgearFormId),
  ];
  const parts = resolveFo3ModelParts(subject, [...new Set([...(appearance?.extraModels ?? []), ...recipeModels])]);
  const shared = new Map<string, THREE.Object3D>();
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  root.scale.setScalar(FO3_UNIT_SCALE);
  const fittedFigure = new THREE.Group();
  root.add(fittedFigure);
  const models: Fo3BuiltModel[] = [];
  const diagnosticAssets: Fo3NifAssetDiagnostic[] = [];
  const publishDiagnostics = () => {
    const report: Fo3CharacterNifDiagnostic = {
      characterId,
      characterName: character.name,
      generation,
      generatedAt: new Date().toISOString(),
      assets: [...diagnosticAssets],
    };
    setFo3CharacterNifDiagnostic(report);
  };
  if (parts.bodies.length === 0 && !parts.skeleton) {
    publishDiagnostics();
    return null;
  }
  let first: Fo3BuiltModel | null = null;
  const sources = [...(parts.skeleton ? [parts.skeleton] : []), ...parts.bodies];
  for (const path of sources) {
    let assetSource: Fo3ResolvedAsset | undefined;
    try {
      if (!hasFo3Asset(path)) throw new Error(`${path} was not found in the loaded game archives.`);
      assetSource = await readFo3AssetSource(path);
      const partTint = hairPath && path.toLowerCase() === hairPath.toLowerCase() && appearance?.hairColor !== undefined
        ? new THREE.Color(appearance.hairColor)
        : appearance?.skinTone;
      const built = await buildNifModel(assetSource.bytes, {
        sharedNodes: shared,
        tint: partTint,
        coordinateSpace: 'gamebryo',
        assetSource,
      });
      fittedFigure.add(built.root);
      models.push(built);
      diagnosticAssets.push(built.diagnostic);
      publishDiagnostics();
      first ??= built;
    } catch (error) {
      diagnosticAssets.push(failedNifAssetDiagnostic(path, error, assetSource));
      publishDiagnostics();
    }
  }
  if (diagnosticAssets.length === 0) publishDiagnostics();
  if (!first || root.children.length === 0) return null;
  const weaponPath = modelPathsFor(appearance?.weaponFormId)[0];
  if (weaponPath) {
    const path = weaponPath;
    const hand = shared.get('Weapon') ?? shared.get('Bip01 R Hand');
    if (hand) {
      let assetSource: Fo3ResolvedAsset | undefined;
      try {
        assetSource = await readFo3AssetSource(path);
        const weaponModel = await buildNifModel(assetSource.bytes, { assetSource });
        diagnosticAssets.push(weaponModel.diagnostic);
        publishDiagnostics();
        const raw = weaponModel.root.children[0];
        raw.rotation.set(0, 0, 0); // stay in the hand bone's Gamebryo space
        raw.scale.setScalar(1);
        hand.add(raw);
      } catch (error) {
        diagnosticAssets.push(failedNifAssetDiagnostic(path, error, assetSource));
        publishDiagnostics();
      }
  }
  }
  const box = new THREE.Box3().setFromObject(root);
  const height = box.max.y - box.min.y;
  if (!(height > 0.05) || !Number.isFinite(height)) return null;
  const scale = targetHeight / height;
  fittedFigure.scale.setScalar(scale);
  root.position.y = -box.min.y * scale;
  root.updateMatrixWorld(true);
  for (const model of models) model.rebindSkins();
  const controller = new Fo3AnimationController(root, {
    animDir: subject.animDir ?? subject.dir,
    idlePath: appearance?.idle ?? null,
  });
  registry.get(characterId)?.controller.dispose();
  registry.set(characterId, { generation, controller, root });
  void controller.handle({ type: 'stop' });
  return { root, model: first, controller };
}
