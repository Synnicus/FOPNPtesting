import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import UPNG from 'upng-js';
import { getRacePortraitCardKind, RACES } from './races.ts';

const standeeDirectory = fileURLToPath(new URL('../assets/images/race-standees/', import.meta.url));
const standee3dDirectory = fileURLToPath(new URL('../assets/images/race-standees-3d/', import.meta.url));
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
  ['race-flailer', 'flailer'],
  ['race-crawler', 'crawler'],
  ['race-protectron', 'protectron'],
  ['race-mr-handy', 'mrHandy'],
  ['race-sentry-bot', 'sentryBot'],
  ['race-eyebot', 'eyebot'],
] as const;

const testGlobal = globalThis as unknown as Record<string, unknown>;
const originalRequire = testGlobal.require;
testGlobal.require = (assetPath: string) => assetPath;
const {
  defaultRaceCardBackground,
  defaultRaceCardBackgroundOffset,
  defaultRaceCardPortraitFraming,
  defaultRacePortrait,
  defaultRacePortraitFocusY,
  defaultRaceStandee,
  defaultRaceStandee3D,
  defaultRaceStandeeOffsetY,
  defaultRaceStandeeScaleMultiplier,
  defaultRaceTokenPortrait,
} = await import('./raceStandees.ts');
if (originalRequire === undefined) delete testGlobal.require;
else testGlobal.require = originalRequire;

test('default 3D species standees use their intended size without scaling custom artwork', () => {
  assert.equal(defaultRaceStandeeScaleMultiplier('deathclaw'), 2);
  assert.equal(defaultRaceStandeeScaleMultiplier('centaur'), 2);
  assert.equal(defaultRaceStandeeScaleMultiplier('superMutant'), 1.3);
  assert.equal(defaultRaceStandeeScaleMultiplier('human'), 1);
  for (const templateId of ['greater_radscorpion', 'greater_molerat', 'greater_pigrat']) {
    assert.equal(defaultRaceStandeeScaleMultiplier('molerat', [], false, templateId), 2, templateId);
    assert.equal(defaultRaceStandeeScaleMultiplier('molerat', [], true, templateId), 1, `${templateId} custom art`);
  }
  assert.equal(defaultRaceStandeeScaleMultiplier('robot', ['race-mr-handy']), 1.25);
  assert.equal(defaultRaceStandeeScaleMultiplier('robot', ['race-sentry-bot']), 1.75);
  assert.equal(defaultRaceStandeeScaleMultiplier('human', ['race-deathclaw']), 2);
  assert.equal(defaultRaceStandeeScaleMultiplier('deathclaw', [], true), 1);
  assert.equal(defaultRaceStandeeScaleMultiplier('centaur', [], true), 1);
  assert.equal(defaultRaceStandeeScaleMultiplier('superMutant', [], true), 1);
});

test('Mr. Handy default standee receives its requested vertical lift only without custom artwork', () => {
  assert.equal(defaultRaceStandeeOffsetY('robot', ['race-mr-handy']), 0.1);
  assert.equal(defaultRaceStandeeOffsetY('robot', ['race-mr-handy'], true), 0);
  assert.equal(defaultRaceStandeeOffsetY('robot', ['race-sentry-bot']), 0);
});

test('every built-in and custom race has a compact portrait standee asset', async () => {
  const files = (await readdir(standeeDirectory)).sort();
  const expectedFiles = [
    ...RACES.map(race => `${race.id}.png`),
    ...bestiarySpeciesArtwork.map(([, asset]) => `${asset}.png`),
    'feralGhoul.png',
    'ncrTrooper.png',
    'veteranRaider.png',
    'raiderScavenger.png',
    'raiderWarlord.png',
    'tribalWarrior.png',
    'brotherhoodPaladin.png',
    'enclaveSoldier.png',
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

test('3D fallback standees use transparent cutouts and preserve original 2D art', async () => {
  const cutouts = [
    ['brahmin', 'brahmin', []],
    ['centaur', 'centaur', []],
    ['customRace', 'customRace', []],
    ['deathclaw', 'deathclaw', []],
    ['dog', 'dog', []],
    ['ghoul', 'feralGhoul', ['race-feral-ghoul']],
    ['human', 'ncrTrooper', ['race-ncr-trooper']],
    ['human', 'veteranRaider', ['race-veteran-raider']],
    ['human', 'raiderScavenger', ['race-raider-scavenger']],
    ['human', 'raiderWarlord', ['race-raider-warlord']],
    ['human', 'tribalWarrior', ['race-tribal-warrior']],
    ['human', 'brotherhoodPaladin', ['race-brotherhood-paladin']],
    ['human', 'enclaveSoldier', ['race-enclave-soldier']],
    ['floater', 'floater', []],
    ['ghoul', 'ghoul', []],
    ['halfMutant', 'halfMutant', []],
    ['human', 'human', []],
    ['molerat', 'molerat', []],
    ['radscorpion', 'radscorpion', []],
    ['robot', 'robot', []],
    ['superMutant', 'superMutant', []],
    ['yaoguai', 'yaoguai', []],
  ] as const;

  for (const [race, asset, raceTagIds] of cutouts) {
    assert.equal(
      defaultRaceStandee3D(race, raceTagIds) as unknown as string,
      `../assets/images/race-standees-3d/${asset}.png`,
      `${asset} resolves to its transparent 3D artwork`,
    );
    const bytes = await readFile(path.join(standee3dDirectory, `${asset}.png`));
    const pngBytes = new Uint8Array(bytes.length);
    pngBytes.set(bytes);
    const decoded = UPNG.decode(pngBytes.buffer);
    const pixels = new Uint8Array(UPNG.toRGBA8(decoded)[0]);
    assert.equal(decoded.width, 384, `${asset} cutout width`);
    assert.equal(decoded.height, 640, `${asset} cutout height`);
    assert.equal(pixels[3], 0, `${asset} background corner is transparent`);
    assert.ok(
      pixels.some((value, index) => index % 4 === 3 && value > 0),
      `${asset} artwork remains visible`,
    );
  }

  assert.equal(
    defaultRaceStandee('brahmin') as unknown as string,
    '../assets/images/race-standees/brahmin.png',
    '2D artwork preview still uses the original standee',
  );
});

test('every race has a square portrait crop for tokens and crew badges', async () => {
  const files = (await readdir(portraitDirectory)).sort();
  const expectedFiles = [
    ...RACES.map(race => `${race.id}.png`),
    ...bestiarySpeciesArtwork.map(([, asset]) => `${asset}.png`),
    'deathclawToken.png',
    'feralGhoul.png',
    'feralGhoulToken.png',
    'ncrTrooper.png',
    'veteranRaider.png',
    'raiderScavenger.png',
    'raiderWarlord.png',
    'tribalWarrior.png',
    'brotherhoodPaladin.png',
    'enclaveSoldier.png',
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
    'ncrTrooper.png',
    'veteranRaider.png',
    'raiderScavenger.png',
    'raiderWarlord.png',
    'tribalWarrior.png',
    'brotherhoodPaladin.png',
    'enclaveSoldier.png',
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

test('card portraits use viewport-aware humanoid and full-creature framing', () => {
  const humanoidRaces = ['human', 'ghoul', 'superMutant', 'halfMutant', 'robot', 'customRace'] as const;
  for (const race of humanoidRaces) {
    const desktop = defaultRaceCardPortraitFraming(race, [], 1200);
    const mobile = defaultRaceCardPortraitFraming(race, [], 402);
    assert.equal(desktop.kind, 'humanoid', `${race} uses humanoid framing`);
    assert.equal(desktop.fit, 'cover', `${race} fills its desktop portrait frame`);
    assert.equal(mobile.fit, 'cover', `${race} fills its mobile portrait frame`);
    assert.ok(desktop.offset.y < 0.1, `${race} keeps the head high on desktop`);
    assert.ok(mobile.offset.y < 0.1, `${race} keeps the head high on mobile`);
    assert.ok(mobile.height > mobile.width, `${race} gets a taller mobile portrait`);
  }

  const creatureTags = [
    'race-brahmin', 'race-centaur', 'race-coyote', 'race-deathclaw', 'race-dog',
    'race-floater', 'race-gecko', 'race-giant-ant', 'race-giant-cockroach',
    'race-giant-rat', 'race-mantis', 'race-molerat', 'race-pigrat', 'race-rad-rat',
    'race-radscorpion', 'race-spitting-plant', 'race-wolf', 'race-yaoguai',
  ];
  for (const tag of creatureTags) {
    assert.equal(getRacePortraitCardKind('human', [tag]), 'creature', `${tag} overrides the base race`);
    assert.equal(defaultRaceCardPortraitFraming('human', [tag], 1200).fit, 'contain', `${tag} remains fully visible on desktop`);
    assert.equal(defaultRaceCardPortraitFraming('human', [tag], 402).fit, 'contain', `${tag} remains fully visible on mobile`);
  }
});

test('saved portrait framing overrides remain unchanged on cards', () => {
  const offset = { x: 0.18, y: 0.73 };
  const custom = defaultRaceCardPortraitFraming('human', [], 402, { fit: 'contain', offset });
  assert.equal(custom.fit, 'contain');
  assert.deepEqual(custom.offset, offset);

  const offsetOnly = defaultRaceCardPortraitFraming('deathclaw', [], 1200, { offset });
  assert.equal(offsetOnly.fit, 'cover');
  assert.deepEqual(offsetOnly.offset, offset);
});

test('inverted black card art anchors near the top without changing saved portrait crop overrides', () => {
  assert.ok(defaultRaceCardBackgroundOffset('human').y < 0.1);
  assert.ok(defaultRaceCardBackgroundOffset('superMutant').y < 0.1);
  assert.ok(defaultRaceCardBackgroundOffset('human', ['race-ncr-trooper']).y < 0.1);
  assert.ok(defaultRaceCardBackgroundOffset('deathclaw').y < 0.1);
});

test('2D deathclaw tokens use a padded portrait while other default portraits remain unchanged', () => {
  assert.equal(
    defaultRaceTokenPortrait('deathclaw') as unknown as string,
    '../assets/images/race-portraits/deathclawToken.png',
  );
  assert.equal(
    defaultRaceTokenPortrait('human', ['race-deathclaw']) as unknown as string,
    '../assets/images/race-portraits/deathclawToken.png',
  );
  assert.equal(defaultRaceTokenPortrait('human'), defaultRacePortrait('human'));
});

test('2D feral-ghoul tokens use padded artwork while standard ghoul portraits remain unchanged', () => {
  assert.equal(
    defaultRaceTokenPortrait('ghoul', ['race-feral-ghoul']) as unknown as string,
    '../assets/images/race-portraits/feralGhoulToken.png',
  );
  assert.equal(
    defaultRaceTokenPortrait('ghoul') as unknown as string,
    defaultRacePortrait('ghoul'),
  );
});
