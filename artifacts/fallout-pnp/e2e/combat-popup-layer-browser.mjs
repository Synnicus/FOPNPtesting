import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.COMBAT_POPUP_LAYER_TEST_PORT ?? 8099);
const baseUrl = process.env.COMBAT_POPUP_LAYER_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-combat-popup-layer-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
let serverOutput = '';

function connectCdp(url) {
  socket = new WebSocket(url);
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
}

function cdp(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch {}
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function readCampaignSnapshot() {
  return evaluate(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaigns');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const serialized = await new Promise((resolve, reject) => {
        const request = database.transaction('snapshots', 'readonly')
          .objectStore('snapshots').get('@fallout_pnp_v4');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (typeof serialized !== 'string') return null;
      const campaign = JSON.parse(serialized);
      return {
        characters: campaign.characters.map(({ id, currentAP, combatDevice }) => ({
          id, currentAP, hasCombatDevice: !!combatDevice,
        })),
        tokens: campaign.tacticalBoard.tokens.map(({ characterId, q, r }) => ({ characterId, q, r })),
      };
    } finally {
      database.close();
    }
  })()`);
}

async function waitForCampaignSnapshot(predicate, description, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const snapshot = await readCampaignSnapshot();
      if (snapshot && predicate(snapshot)) return snapshot;
    } catch {}
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function click(testID) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected ${testID} control to exist`);
}

async function tapAt(point) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1,
  });
  await delay(200);
}

async function tapToken(characterId) {
  const point = await evaluate(`(() => {
    const token = document.querySelector('[data-testid="tactical-board-token-${characterId}"]');
    if (!token) return null;
    const geometry = token.querySelector('circle') ?? token.querySelector('path');
    if (!geometry) return null;
    const bounds = geometry.getBBox();
    const matrix = geometry.getScreenCTM();
    if (!matrix || bounds.width <= 0 || bounds.height <= 0) return null;
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
  })()`);
  assert.ok(point, `Expected ${characterId} to have tappable 2D map art`);
  await tapAt(point);
}

async function assertPickerAboveMap(title) {
  await waitFor(
    `document.querySelector('[data-testid="combat-option-picker-title"]')?.textContent.includes(${JSON.stringify(title)})`,
    `${title} picker to appear`,
  );
  await waitFor(`(() => {
    const card = document.querySelector('[data-testid="combat-option-picker"]');
    const rect = card?.getBoundingClientRect();
    if (!card || !rect || rect.top >= window.innerHeight || rect.bottom <= 0) return false;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !!hit && card.contains(hit);
  })()`, `${title} picker to finish its entrance above the map`, 10_000);
  const geometry = JSON.parse(await evaluate(`(() => {
    const card = document.querySelector('[data-testid="combat-option-picker"]');
    const map = document.querySelector('[data-testid="combat-visualizer-map-viewport"]');
    if (!card || !map) return JSON.stringify({ card: null, map: null, hitInsideCard: false });
    const cardRect = card.getBoundingClientRect();
    const mapRect = map.getBoundingClientRect();
    const x = cardRect.left + cardRect.width / 2;
    const y = cardRect.top + cardRect.height / 2;
    const hit = document.elementFromPoint(x, y);
    const style = getComputedStyle(card);
    return JSON.stringify({
      card: { left: cardRect.left, top: cardRect.top, right: cardRect.right, bottom: cardRect.bottom, width: cardRect.width, height: cardRect.height },
      map: { left: mapRect.left, top: mapRect.top, right: mapRect.right, bottom: mapRect.bottom },
      hitInsideCard: !!hit && card.contains(hit),
      visible: cardRect.width > 0 && cardRect.height > 0 && style.display !== 'none'
        && style.visibility !== 'hidden' && Number(style.opacity) > 0,
    });
  })()`));
  assert.ok(geometry.card?.width > 0 && geometry.card?.height > 0,
    `${title} picker should have visible bounds: ${JSON.stringify(geometry)}`);
  const overlapsMap = geometry.card.left < geometry.map.right
    && geometry.card.right > geometry.map.left
    && geometry.card.top < geometry.map.bottom
    && geometry.card.bottom > geometry.map.top;
  assert.equal(overlapsMap, true, `${title} picker should overlap the map: ${JSON.stringify(geometry)}`);
  assert.equal(geometry.visible, true, `${title} picker should be visible: ${JSON.stringify(geometry)}`);
  assert.equal(geometry.hitInsideCard, true,
    `${title} picker should receive the topmost hit above the map: ${JSON.stringify(geometry)}`);
}

async function assertDialogAboveMap(dialogTestID, label) {
  await waitFor(`!!document.querySelector('[data-testid="${dialogTestID}"]')`,
    `${label} dialog to appear`);
  await waitFor(`(() => {
    const dialog = document.querySelector('[data-testid="${dialogTestID}"]');
    const map = document.querySelector('[data-testid="combat-visualizer-map-viewport"]');
    const rect = dialog?.getBoundingClientRect();
    if (!dialog || !map || !rect || rect.width <= 0 || rect.height <= 0) return false;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return dialog.contains(hit);
  })()`, `${label} dialog to finish its entrance above the map`, 10_000);
  const geometry = JSON.parse(await evaluate(`(() => {
    const dialog = document.querySelector('[data-testid="${dialogTestID}"]');
    const map = document.querySelector('[data-testid="combat-visualizer-map-viewport"]');
    if (!dialog || !map) return JSON.stringify({ dialog: null, map: null, hitInsideDialog: false });
    const dialogRect = dialog.getBoundingClientRect();
    const mapRect = map.getBoundingClientRect();
    const hit = document.elementFromPoint(
      dialogRect.left + dialogRect.width / 2,
      dialogRect.top + dialogRect.height / 2,
    );
    const style = getComputedStyle(dialog);
    return JSON.stringify({
      dialog: {
        left: dialogRect.left, top: dialogRect.top, right: dialogRect.right,
        bottom: dialogRect.bottom, width: dialogRect.width, height: dialogRect.height,
      },
      map: { left: mapRect.left, top: mapRect.top, right: mapRect.right, bottom: mapRect.bottom },
      hitInsideDialog: !!hit && dialog.contains(hit),
      visible: dialogRect.width > 0 && dialogRect.height > 0
        && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity) > 0,
    });
  })()`));
  assert.ok(geometry.dialog?.width > 0 && geometry.dialog?.height > 0,
    `${label} dialog should have visible bounds: ${JSON.stringify(geometry)}`);
  const overlapsMap = geometry.dialog.left < geometry.map.right
    && geometry.dialog.right > geometry.map.left
    && geometry.dialog.top < geometry.map.bottom
    && geometry.dialog.bottom > geometry.map.top;
  assert.equal(overlapsMap, true, `${label} dialog should overlap the map: ${JSON.stringify(geometry)}`);
  assert.equal(geometry.visible, true, `${label} dialog should be visible: ${JSON.stringify(geometry)}`);
  assert.equal(geometry.hitInsideDialog, true,
    `${label} dialog should receive the topmost hit above the map: ${JSON.stringify(geometry)}`);
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => {
    const forceKill = setTimeout(() => child.kill('SIGKILL'), 2_000);
    child.once('exit', () => {
      clearTimeout(forceKill);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

try {
  if (!process.env.COMBAT_POPUP_LAYER_TEST_BASE_URL) {
    expo = spawn('pnpm', ['exec', 'expo', 'start', '--web', '--localhost', '--port', String(port)], {
      cwd: process.cwd(),
      env: { ...process.env, EXPO_PUBLIC_DOMAIN: process.env.EXPO_PUBLIC_DOMAIN ?? `127.0.0.1:${port}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expo.stdout.on('data', chunk => { serverOutput += chunk.toString(); });
    expo.stderr.on('data', chunk => { serverOutput += chunk.toString(); });
    const deadline = Date.now() + 120_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/combat-tool-panels-test?platform=web&popupLayer=1`);
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(500);
    }
    if (!ready) throw new Error(`Timed out waiting for Expo web at ${baseUrl}\n${serverOutput}`);
  }

  chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const debugPortFile = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + 15_000;
  let debugPort;
  while (Date.now() < deadline) {
    try {
      debugPort = Number((await readFile(debugPortFile, 'utf8')).split('\n')[0]);
      break;
    } catch {
      if (chrome.exitCode !== null) throw new Error(`Chromium exited with code ${chrome.exitCode}`);
      await delay(100);
    }
  }
  assert.ok(debugPort, 'Chromium did not start its DevTools endpoint');
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });

  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&popupLayer=1`,
  });
  await waitFor(
    `document.querySelector('[data-testid="combat-popup-layer-fixture-ready"]')?.textContent.trim() === 'browser-popup-character'`,
    'the browser popup fixture to seed a character with an equipped 10mm pistol',
  );

  await cdp('Page.navigate', { url: `${baseUrl}/(tabs)?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="combat-attacker-card"]')
      && !!document.querySelector('[data-testid="open-combat-visualizer"]')`,
    'the real combat calculator and its board control',
  );
  await click('combat-attacker-card');
  await waitFor(`!!document.querySelector('[data-testid="combat-character-picker-option-browser-popup-character"]')`,
    'the seeded character in the calculator attacker picker');
  await click('combat-character-picker-option-browser-popup-character');
  await waitFor(
    `document.querySelector('[data-testid="combat-attacker-name"]')?.textContent.includes('Browser Popup Tester')`,
    'the seeded character to become the calculator attacker',
  );
  await waitFor(
    `!document.querySelector('[data-testid="combat-character-picker-close"]')`,
    'the attacker picker to close after selection',
  );

  await click('open-combat-visualizer');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')
      && !!document.querySelector('[data-testid="tactical-board-token-browser-popup-character"]')`,
    'the combat board and seeded character token to open',
  );
  await tapToken('browser-popup-character');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-hud-open-actions"]')`,
    'the selected character combat actions control',
    15_000,
  );
  await click('combat-hud-open-actions');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')
      && !!document.querySelector('[data-testid="combat-action-take-chems"]')`,
    'the combat action menu to open',
  );

  await click('combat-action-take-chems');
  await assertPickerAboveMap('TAKE CHEMS');
  await click('combat-option-picker-cancel');
  await waitFor(
    `!document.querySelector('[data-testid="combat-option-picker"]')`,
    'the chem picker to dismiss',
  );

  await click('combat-action-equip-switch');
  await assertPickerAboveMap('SWITCH WEAPON / AMMO');
  await click('combat-option-picker-tab-ammo');
  await waitFor(
    `document.querySelector('[data-testid="combat-option-picker"]')?.innerText.includes('10mm AP')`,
    'the ammo choices to replace weapon choices',
  );
  await assertPickerAboveMap('SWITCH WEAPON / AMMO');
  await click('combat-option-picker-cancel');
  await waitFor(
    `!document.querySelector('[data-testid="combat-option-picker"]')`,
    'the weapon and ammo picker to dismiss',
  );

  await click('combat-visualizer-actions-popup-close');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`,
    'the action menu to dismiss',
  );

  await click('combat-hud-open-actions');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`,
    'the action menu to reopen for Use Skill');
  await click('combat-action-use-skill');
  await assertDialogAboveMap('combat-skill-modal', 'Use Skill');
  await click('close-combat-skill');
  await waitFor(`!document.querySelector('[data-testid="combat-skill-modal"]')`,
    'the Use Skill dialog to dismiss');

  await click('combat-action-use-skill');
  await assertDialogAboveMap('combat-skill-modal', 'Use Skill');
  // Exercise the visualizer cleanup while the dialog is still mounted. The
  // dialog covers the return button visually, so invoke its real DOM control.
  await click('combat-visualizer-return-to-calculator');
  await waitFor(
    `!!document.querySelector('[data-testid="open-combat-visualizer"]')
      && !document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`,
    'the calculator to return after closing the board with Use Skill open',
  );
  assert.equal(
    await evaluate(`!!document.querySelector('[data-testid="combat-skill-modal"]')
      || !!document.querySelector('[data-testid="combat-option-picker"]')
      || !!document.querySelector('[data-testid="combat-option-picker-overlay"]')
      || !!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`),
    false,
    'Closing the visualizer with Use Skill open must leave no skill dialog, picker, or action popup mounted',
  );

  await click('open-combat-visualizer');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')
      && !!document.querySelector('[data-testid="tactical-board-token-browser-popup-character"]')`,
    'the combat board to reopen for Lay Mine',
  );
  await tapToken('browser-popup-character');
  await waitFor(`!!document.querySelector('[data-testid="combat-hud-open-actions"]')`,
    'the selected character combat actions control for Lay Mine', 15_000);
  await click('combat-hud-open-actions');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`,
    'the action menu to open for Lay Mine');
  await click('combat-action-lay-mine');
  await assertPickerAboveMap('SELECT MINE OR TRAP');
  await click('combat-option-picker-option-t13_antipersonnel_mine');
  await waitFor(`!document.querySelector('[data-testid="combat-option-picker"]')
    && !!document.querySelector('[data-testid="mine-trap-placement-dialog"]')`,
  'the selected mine to open its placement dialog');
  await assertDialogAboveMap('mine-trap-placement-dialog', 'Lay Mine');
  await click('place-device-cancel');
  await waitFor(`!document.querySelector('[data-testid="mine-trap-placement-dialog"]')`,
    'the mine-placement dialog to dismiss');

  await click('combat-action-lay-mine');
  await assertPickerAboveMap('SELECT MINE OR TRAP');
  await click('combat-option-picker-option-t13_antipersonnel_mine');
  await assertDialogAboveMap('mine-trap-placement-dialog', 'Lay Mine');
  await click('combat-visualizer-return-to-calculator');
  await waitFor(
    `!!document.querySelector('[data-testid="open-combat-visualizer"]')
      && !document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`,
    'the calculator to return after closing the board with Lay Mine open',
  );
  assert.equal(
    await evaluate(`!!document.querySelector('[data-testid="mine-trap-placement-dialog"]')
      || !!document.querySelector('[data-testid="combat-option-picker"]')
      || !!document.querySelector('[data-testid="combat-option-picker-overlay"]')
      || !!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`),
    false,
    'Closing the visualizer with Lay Mine open must leave no mine dialog, picker, or action popup mounted',
  );

  const mineSnapshot = await waitForCampaignSnapshot(
    snapshot => snapshot.characters.some(character => character.id === 'browser-popup-character'),
    'the actor campaign snapshot before a successful Lay Mine check',
  );
  const actorBeforeMine = mineSnapshot.characters.find(character => character.id === 'browser-popup-character');
  assert.ok(actorBeforeMine, 'The Lay Mine actor should exist in the saved campaign');
  const startingAP = actorBeforeMine.currentAP;
  const savedDeviceIdsBefore = mineSnapshot.characters
    .filter(character => character.hasCombatDevice)
    .map(character => character.id)
    .sort();
  const savedTokensBefore = mineSnapshot.tokens;

  await click('open-combat-visualizer');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')
      && !!document.querySelector('[data-testid="tactical-board-token-browser-popup-character"]')`,
    'the combat board and actor token for a successful Lay Mine check',
  );
  await tapToken('browser-popup-character');
  await waitFor(`!!document.querySelector('[data-testid="combat-hud-open-actions"]')`,
    'the actor actions control for the successful Lay Mine check', 15_000);
  await click('combat-hud-open-actions');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`,
    'the combat actions popup for the successful Lay Mine check');
  await click('combat-action-lay-mine');
  await assertPickerAboveMap('SELECT MINE OR TRAP');
  await click('combat-option-picker-option-t13_antipersonnel_mine');
  await waitFor(
    `!document.querySelector('[data-testid="combat-option-picker"]')
      && !!document.querySelector('[data-testid="mine-trap-placement-dialog"]')`,
    'the selected mine Traps-check dialog',
  );
  await click('place-device-success');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')
      && !document.querySelector('[data-testid="mine-trap-placement-dialog"]')
      && !document.querySelector('[data-testid="combat-visualizer-actions-popup"]')`,
    'the action popup and Traps dialog to close as placement controls appear',
  );
  await waitForCampaignSnapshot(
    snapshot => snapshot.characters.find(character => character.id === 'browser-popup-character')?.currentAP
      === startingAP - 6,
    'the six AP cost to save when the successful Traps outcome is confirmed',
  );
  await click('combat-visualizer-cancel-placement');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')`,
    'the staged mine placement to cancel',
  );
  await waitForCampaignSnapshot(snapshot => {
    const actor = snapshot.characters.find(character => character.id === 'browser-popup-character');
    const savedDeviceIds = snapshot.characters.filter(character => character.hasCombatDevice)
      .map(character => character.id).sort();
    return actor?.currentAP === startingAP - 6
      && JSON.stringify(savedDeviceIds) === JSON.stringify(savedDeviceIdsBefore)
      && JSON.stringify(snapshot.tokens) === JSON.stringify(savedTokensBefore);
  }, 'the canceled mine to remain unsaved while the actor keeps the AP cost');

  console.log('Browser combat-popup regression passed: chem, weapon, ammo, skill, mine, and trap dialogs render above the map, dismiss cleanly, and do not remain when returning to the calculator.');
} catch (error) {
  if (socket?.readyState === WebSocket.OPEN) {
    try {
      const snapshot = await evaluate(`JSON.stringify({
        url: location.href,
        calculatorAttacker: document.querySelector('[data-testid="combat-attacker-name"]')?.textContent ?? null,
        selectedHudName: document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent ?? null,
        dockText: document.querySelector('[data-testid="combat-hud-dock"]')?.innerText ?? null,
        map: !!document.querySelector('[data-testid="combat-visualizer-map-viewport"]'),
        token: !!document.querySelector('[data-testid="tactical-board-token-browser-popup-character"]'),
        body: document.body.innerText.slice(-900),
      })`);
      console.error(`Browser state at failure: ${snapshot}`);
    } catch {}
  }
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
