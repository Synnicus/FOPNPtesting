import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.STATUS_PANELS_TEST_PORT ?? 8097);
const baseUrl = process.env.STATUS_PANELS_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-status-panels-'));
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
    throw new Error(result.result?.description ?? result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
    } catch {}
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}`);
}

async function click(testID) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected browser control ${testID} to exist`);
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
    // The first circle is the token's centered portrait/base; its center is
    // safer than the facing arrow or name label when tapping the map.
    const geometry = token.querySelector('circle') ?? token.querySelector('path');
    if (!geometry) return null;
    const bounds = geometry.getBBox();
    const matrix = geometry.getScreenCTM();
    if (!matrix || bounds.width <= 0 || bounds.height <= 0) return null;
    const localX = bounds.x + bounds.width / 2;
    const localY = bounds.y + bounds.height / 2;
    return {
      x: matrix.a * localX + matrix.c * localY + matrix.e,
      y: matrix.b * localX + matrix.d * localY + matrix.f,
    };
  })()`);
  assert.ok(point, `Expected ${characterId} to have tappable map art`);
  await tapAt(point);
}

async function tapEmptyMap() {
  const point = await evaluate(`(() => {
    const board = document.querySelector('[data-testid="tactical-board-surface"]');
    const bounds = board?.getBoundingClientRect();
    if (!bounds || bounds.width < 10 || bounds.height < 10) return null;
    const tokens = [...document.querySelectorAll('[data-testid^="tactical-board-token-"]')]
      .map(token => token.getBoundingClientRect());
    const blockers = [...document.querySelectorAll(
      '[data-testid="combat-visualizer-tool-panel"], [data-testid="combat-hud-dock"]',
    )].map(element => element.getBoundingClientRect());
    for (const yRatio of [0.15, 0.32, 0.5, 0.68, 0.84]) {
      for (const xRatio of [0.12, 0.28, 0.5, 0.72, 0.88]) {
        const x = bounds.left + bounds.width * xRatio;
        const y = bounds.top + bounds.height * yRatio;
        const covered = [...tokens, ...blockers].some(rect =>
          x >= rect.left - 8 && x <= rect.right + 8 && y >= rect.top - 8 && y <= rect.bottom + 8,
        );
        const target = document.elementFromPoint(x, y);
        const blockedByOverlay = target?.closest?.(
          '[data-testid="combat-visualizer-tool-panel"], [data-testid="combat-hud-dock"]',
        );
        if (!covered && !blockedByOverlay) return { x, y };
      }
    }
    return null;
  })()`);
  assert.ok(point, 'Expected an unobstructed empty map location for deselection');
  await tapAt(point);
}

async function assertPopupClosed(panelId, label) {
  await waitFor(
    `!document.querySelector('[data-testid="${panelId}"]')`,
    `${label} popup to close`,
  );
}

async function assertNoVehiclePrompt() {
  const promptVisible = await evaluate(
    `document.body.innerText.includes('Select a vehicle combatant')`,
  );
  assert.equal(promptVisible, false, 'No vehicle-selection prompt should remain after status closes');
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
  if (!process.env.STATUS_PANELS_TEST_BASE_URL) {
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
        const response = await fetch(`${baseUrl}/combat-tool-panels-test?platform=web`);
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
    url: `${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1`,
  });

  await waitFor(
    `!!document.querySelector('[data-testid="combat-hud-character-status"]')
      && !!document.querySelector('[data-testid="tactical-board-token-browser-panel-character-0"]')
      && !!document.querySelector('[data-testid="tactical-board-token-browser-panel-vehicle"]')`,
    'the seeded character and vehicle on the combat map',
  );

  // Character popup: verify the X, deselection, and switching to a vehicle.
  await click('combat-hud-character-status');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-character-status-panel"]')`,
    'character status to open',
  );
  await click('combat-visualizer-close-character-status');
  await assertPopupClosed('combat-visualizer-character-status-panel', 'Character status');

  await click('combat-hud-character-status');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-character-status-panel"]')`,
    'character status to reopen before map deselection',
  );
  await tapEmptyMap();
  await assertPopupClosed('combat-visualizer-character-status-panel', 'Character status after map deselection');
  await assertNoVehiclePrompt();

  await tapToken('browser-panel-vehicle');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Vehicle')`,
    'the vehicle to become the selected combatant',
  );
  await click('combat-hud-vehicle-status');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-vehicle-status-panel"]')`,
    'vehicle status to open',
  );
  await tapToken('browser-panel-character-0');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Combatant 01')`,
    'the character to become selected while vehicle status is open',
  );
  await assertPopupClosed('combat-visualizer-vehicle-status-panel', 'Vehicle status after switching to a character');
  await assertNoVehiclePrompt();

  // Vehicle popup: verify the X, map deselection, and switching to a character.
  await tapToken('browser-panel-vehicle');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Vehicle')`,
    'the vehicle to be selected again',
  );
  await click('combat-hud-vehicle-status');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-vehicle-status-panel"]')`,
    'vehicle status to reopen',
  );
  await click('combat-visualizer-close-vehicle-status');
  await assertPopupClosed('combat-visualizer-vehicle-status-panel', 'Vehicle status');

  await click('combat-hud-vehicle-status');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-vehicle-status-panel"]')`,
    'vehicle status to reopen before map deselection',
  );
  await tapEmptyMap();
  await assertPopupClosed('combat-visualizer-vehicle-status-panel', 'Vehicle status after map deselection');
  await assertNoVehiclePrompt();

  await tapToken('browser-panel-character-0');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Combatant 01')`,
    'the character to become the selected combatant',
  );
  await click('combat-hud-character-status');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-character-status-panel"]')`,
    'character status to reopen',
  );
  await tapToken('browser-panel-vehicle');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Vehicle')`,
    'the vehicle to become selected while character status is open',
  );
  await assertPopupClosed('combat-visualizer-character-status-panel', 'Character status after switching to a vehicle');
  await assertNoVehiclePrompt();

  console.log('Browser status-panel regression passed: both X controls close their panels, empty-map taps dismiss both panels without a vehicle prompt, and switching combatant types closes the mismatched panel.');
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
