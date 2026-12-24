import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import UPNG from 'upng-js';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { createTacticalBoard, isTacticalBoard } from './tacticalBoard.ts';

const testGlobal = globalThis as unknown as Record<string, unknown>;
const originalRequire = testGlobal.require;
testGlobal.require = (assetPath: string) => assetPath;
const trapArtwork = await import('./trapArtwork.ts');
if (originalRequire === undefined) delete testGlobal.require;
else testGlobal.require = originalRequire;

const assetDirectory = fileURLToPath(new NodeURL('../assets/trap-icons/', import.meta.url));
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test('every built-in trap and mine uses its matching dedicated silhouette', () => {
  const trapWeaponIds = BUILT_IN_WEAPONS
    .filter(weapon => weapon.category === 'minesTraps')
    .map(weapon => weapon.id)
    .sort();
  assert.deepEqual(trapWeaponIds, Object.keys(trapArtwork.BUILT_IN_TRAP_ICON_BY_WEAPON_ID).sort());
  for (const weaponId of trapWeaponIds) {
    assert.equal(trapArtwork.BUILT_IN_TRAP_ICON_BY_WEAPON_ID[weaponId], weaponId);
    assert.equal(
      trapArtwork.trapIconAsset(weaponId),
      `../assets/trap-icons/${weaponId}.png`,
      `${weaponId} should never resolve to the robot standee`,
    );
  }
  assert.equal(trapArtwork.defaultTrapIconId('campaign_custom_trap'), 'generic_trap');
});

test('all trap silhouettes are transparent 512px PNGs with visible linework', async () => {
  const actualFiles = (await readdir(assetDirectory)).sort();
  assert.deepEqual(actualFiles, [...trapArtwork.TRAP_ICON_IDS].map(id => `${id}.png`).sort());

  for (const iconId of trapArtwork.TRAP_ICON_IDS) {
    const file = await readFile(path.join(assetDirectory, `${iconId}.png`));
    assert.ok(file.length > 1_000 && file.length < 100_000, `${iconId} file should stay compact`);
    assert.deepEqual(file.subarray(0, 8), pngSignature, `${iconId} should be a PNG`);
    const decoded = UPNG.decode(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    assert.equal(decoded.width, 512, `${iconId} width`);
    assert.equal(decoded.height, 512, `${iconId} height`);
    const rgba = new Uint8Array(UPNG.toRGBA8(decoded)[0]);
    let transparentPixels = 0;
    let visiblePixels = 0;
    for (let index = 3; index < rgba.length; index += 4) {
      if (rgba[index] === 0) transparentPixels += 1;
      else visiblePixels += 1;
    }
    assert.ok(transparentPixels > 0, `${iconId} must have a transparent background`);
    assert.ok(visiblePixels > 10_000, `${iconId} must include a clearly visible silhouette`);
  }
});

test('trap artwork data uses campaign-safe image and scale validation', async () => {
  const icon = await readFile(path.join(assetDirectory, 'generic_trap.png'));
  const board = createTacticalBoard();
  board.trapArtworkOverrides = {
    explosive_trap: {
      iconId: 'generic_trap',
      imageDataUri: `data:image/png;base64,${icon.toString('base64')}`,
      scale: 1.25,
    },
  };
  assert.equal(isTacticalBoard(board), true);
  board.trapArtworkOverrides.explosive_trap.scale = 3;
  assert.equal(isTacticalBoard(board), false);
});

test('themed token SVGs use the active theme colors without changing campaign art', () => {
  const uri = trapArtwork.trapIconSvgDataUri('gas_trap', '#FFB642', '#170E02');
  assert.ok(uri.startsWith('data:image/svg+xml;charset=utf-8,'));
  const svg = decodeURIComponent(uri.slice(uri.indexOf(',') + 1));
  assert.ok(svg.includes('fill="#FFB642"'));
  assert.ok(svg.includes('stroke="#FFB642"'));
  assert.ok(svg.includes('fill="#170E02"'));
});
