import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import { RACES } from './races.ts';

const standeeDirectory = fileURLToPath(new URL('../assets/images/race-standees/', import.meta.url));
const cardBackgroundDirectory = fileURLToPath(new URL('../assets/images/race-card-backgrounds/', import.meta.url));
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test('every built-in and custom race has a compact portrait standee asset', async () => {
  const files = (await readdir(standeeDirectory)).sort();
  const expectedFiles = [...RACES.map(race => `${race.id}.png`), 'feralGhoul.png'].sort();
  assert.deepEqual(files, expectedFiles);

  for (const race of RACES) {
    const image = await readFile(path.join(standeeDirectory, `${race.id}.png`));
    assert.deepEqual(image.subarray(0, 8), pngSignature, `${race.name} standee is a PNG`);
    assert.equal(image.readUInt32BE(16), 384, `${race.name} standee width`);
    assert.equal(image.readUInt32BE(20), 640, `${race.name} standee height`);
    assert.ok(image.length < 100_000, `${race.name} standee stays compact`);
  }
});

test('every race has a compact negative standee for character-card backgrounds', async () => {
  const files = (await readdir(cardBackgroundDirectory)).sort();
  const expectedFiles = [...RACES.map(race => `${race.id}.png`), 'feralGhoul.png'].sort();
  assert.deepEqual(files, expectedFiles);

  for (const race of RACES) {
    const image = await readFile(path.join(cardBackgroundDirectory, `${race.id}.png`));
    assert.deepEqual(image.subarray(0, 8), pngSignature, `${race.name} card background is a PNG`);
    assert.equal(image.readUInt32BE(16), 384, `${race.name} background width`);
    assert.equal(image.readUInt32BE(20), 640, `${race.name} background height`);
    assert.ok(image.length < 100_000, `${race.name} background stays compact`);
  }
});
