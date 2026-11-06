import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import { RACES } from './races.ts';

const standeeDirectory = fileURLToPath(new URL('../assets/images/race-standees/', import.meta.url));
const portraitDirectory = fileURLToPath(new URL('../assets/images/race-portraits/', import.meta.url));
const cardBackgroundDirectory = fileURLToPath(new URL('../assets/images/race-card-backgrounds/', import.meta.url));
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const bestiarySpeciesArtwork = [
  ['race-coyote', 'coyote'],
  ['race-gecko', 'gecko'],
  ['race-giant-ant', 'giantAnt'],
  ['race-giant-cockroach', 'giantCockroach'],
  ['race-giant-rat', 'giantRat'],
  ['race-mantis', 'mantis'],
  ['race-pigrat', 'pigrat'],
  ['race-rad-rat', 'radRat'],
  ['race-spitting-plant', 'spittingPlant'],
  ['race-wolf', 'wolf'],
] as const;

const testGlobal = globalThis as unknown as Record<string, unknown>;
const originalRequire = testGlobal.require;
testGlobal.require = (assetPath: string) => assetPath;
const {
  defaultRaceCardBackground,
  defaultRacePortrait,
  defaultRacePortraitFocusY,
  defaultRaceStandee,
} = await import('./raceStandees.ts');
if (originalRequire === undefined) delete testGlobal.require;
else testGlobal.require = originalRequire;

test('every built-in and custom race has a compact portrait standee asset', async () => {
  const files = (await readdir(standeeDirectory)).sort();
  const expectedFiles = [
    ...RACES.map(race => `${race.id}.png`),
    ...bestiarySpeciesArtwork.map(([, asset]) => `${asset}.png`),
    'feralGhoul.png',
  ].sort();
  assert.deepEqual(files, expectedFiles);

  for (const file of expectedFiles) {
    const image = await readFile(path.join(standeeDirectory, file));
    assert.deepEqual(image.subarray(0, 8), pngSignature, `${file} standee is a PNG`);
    assert.equal(image.readUInt32BE(16), 384, `${file} standee width`);
    assert.equal(image.readUInt32BE(20), 640, `${file} standee height`);
    assert.ok(image.length < 100_000, `${file} standee stays compact`);
  }
});

test('every race has a square portrait crop for tokens and crew badges', async () => {
  const files = (await readdir(portraitDirectory)).sort();
  const expectedFiles = [
    ...RACES.map(race => `${race.id}.png`),
    ...bestiarySpeciesArtwork.map(([, asset]) => `${asset}.png`),
    'feralGhoul.png',
  ].sort();
  assert.deepEqual(files, expectedFiles);

  for (const file of expectedFiles) {
    const image = await readFile(path.join(portraitDirectory, file));
    assert.deepEqual(image.subarray(0, 8), pngSignature, `${file} portrait is a PNG`);
    assert.equal(image.readUInt32BE(16), image.readUInt32BE(20), `${file} portrait is square`);
    assert.ok(image.length < 100_000, `${file} portrait stays compact`);
  }
});

test('every race has a compact negative standee for character-card backgrounds', async () => {
  const files = (await readdir(cardBackgroundDirectory)).sort();
  const expectedFiles = [
    ...RACES.map(race => `${race.id}.png`),
    ...bestiarySpeciesArtwork.map(([, asset]) => `${asset}.png`),
    'feralGhoul.png',
  ].sort();
  assert.deepEqual(files, expectedFiles);

  for (const file of expectedFiles) {
    const image = await readFile(path.join(cardBackgroundDirectory, file));
    assert.deepEqual(image.subarray(0, 8), pngSignature, `${file} card background is a PNG`);
    assert.equal(image.readUInt32BE(16), 384, `${file} background width`);
    assert.equal(image.readUInt32BE(20), 640, `${file} background height`);
    assert.ok(image.length < 100_000, `${file} background stays compact`);
  }
});

test('built-in bestiary identity tags resolve matching standees and card backgrounds', () => {
  for (const [tag, asset] of bestiarySpeciesArtwork) {
    assert.equal(
      defaultRaceStandee('human', [tag]) as unknown as string,
      `../assets/images/race-standees/${asset}.png`,
      `${tag} resolves to its species standee before the mechanical race`,
    );
    assert.equal(
      defaultRaceCardBackground('human', [tag]) as unknown as string,
      `../assets/images/race-card-backgrounds/${asset}.png`,
      `${tag} resolves to its species card background before the mechanical race`,
    );
    assert.equal(
      defaultRacePortrait('human', [tag]) as unknown as string,
      `../assets/images/race-portraits/${asset}.png`,
      `${tag} resolves to its species portrait crop before the mechanical race`,
    );
  }

  assert.equal(
    defaultRaceStandee('human') as unknown as string,
    '../assets/images/race-standees/human.png',
    'characters without a species tag retain the mechanical-race fallback',
  );
  assert.equal(
    defaultRacePortrait('human') as unknown as string,
    '../assets/images/race-portraits/human.png',
    'characters without a species tag use the human portrait crop',
  );
});

test('upright humanoid portraits anchor high while centered creatures keep centered framing', () => {
  assert.equal(defaultRacePortraitFocusY('human'), 0);
  assert.equal(defaultRacePortraitFocusY('ghoul'), 0);
  assert.equal(defaultRacePortraitFocusY('superMutant'), 0);
  assert.equal(defaultRacePortraitFocusY('halfMutant'), 0);
  assert.equal(defaultRacePortraitFocusY('robot'), 0);
  assert.equal(defaultRacePortraitFocusY('human', ['race-feral-ghoul']), 0);
  assert.equal(defaultRacePortraitFocusY('radscorpion'), 0.5);
  assert.equal(defaultRacePortraitFocusY('deathclaw'), 0.5);
  assert.equal(defaultRacePortraitFocusY('customRace'), 0.5);
});
