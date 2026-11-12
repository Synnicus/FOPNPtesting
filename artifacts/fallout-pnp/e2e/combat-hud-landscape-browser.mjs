import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.COMBAT_HUD_LANDSCAPE_TEST_PORT ?? 8093);
const baseUrl = process.env.COMBAT_HUD_LANDSCAPE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-combat-hud-landscape-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
let serverOutput = '';

function failWithServerOutput(error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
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
    throw new Error(result.result?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}`);
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) failWithServerOutput(new Error(`Expo exited with code ${expo.exitCode}`));
    try {
      const response = await fetch(`${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1`);
      if (response.ok) return;
      lastError = new Error(`Expo returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }
  failWithServerOutput(new Error(`Timed out waiting for Expo web: ${lastError}`));
}

async function waitForCdpPort() {
  const file = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      return Number((await readFile(file, 'utf8')).split('\n')[0]);
    } catch {
      if (chrome.exitCode !== null) throw new Error(`Chromium exited with code ${chrome.exitCode}`);
      await delay(100);
    }
  }
  throw new Error('Chromium did not start its DevTools endpoint');
}

async function inspectHud(width, height) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1&hudFit=1`,
  });

  const requiredIds = [
    'combat-hud-dock',
    'combat-hud-log',
    'combat-hud-selected-character-panel',
    'combat-hud-selected-character-name',
    'combat-hud-token-settings',
    'combat-hud-character-status',
    'combat-hud-center-controls',
    'combat-hud-reload',
    'combat-hud-fire-modes',
    'combat-hud-action-controls',
    'combat-hud-target',
    'combat-hud-move',
    'combat-hud-attack',
    'combat-hud-open-actions',
    'combat-hud-end-turn',
  ];
  await waitFor(`window.innerWidth === ${width} && window.innerHeight === ${height}
    && !!document.querySelector('[data-testid="combat-hud-selected-character-name"]')`,
  `selected character HUD at ${width}x${height}`, 120_000);
  await delay(500);
  await evaluate(`window.dispatchEvent(new Event('combat-tool-panels-start-combat'))`);
  await waitFor(`document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent
    === 'browser-panel-character-0'`, `combat to start at ${width}x${height}`, 15_000);
  const hudStatus = JSON.parse(await evaluate(`JSON.stringify({
    missing: ${JSON.stringify(requiredIds)}.filter(id => !document.querySelector('[data-testid="' + id + '"]')),
    names: [...document.querySelectorAll('[data-testid="combat-hud-selected-character-name"]')]
      .map(element => element.textContent.trim()),
    body: document.body.innerText.slice(0, 1000),
    testIds: [...document.querySelectorAll('[data-testid]')]
      .map(element => element.getAttribute('data-testid'))
      .filter(id => id?.startsWith('combat-hud-')),
  })`));
  assert.deepEqual(hudStatus.missing, [],
    `Expected all selected character HUD controls at ${width}x${height}: ${JSON.stringify(hudStatus)}`);

  const layout = JSON.parse(await evaluate(`(() => {
    const rect = element => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const byId = id => document.querySelector('[data-testid="' + id + '"]');
    const groups = {
      dock: rect(byId('combat-hud-dock')),
      log: rect(byId('combat-hud-log')),
      selected: rect(byId('combat-hud-selected-character-panel')),
      name: rect(byId('combat-hud-selected-character-name')),
      portrait: rect(byId('combat-hud-token-settings')),
      status: rect(byId('combat-hud-character-status')),
      center: rect(byId('combat-hud-center-controls')),
      weapon: rect(document.querySelector('[data-testid^="combat-hud-weapon-"]')),
      reload: rect(byId('combat-hud-reload')),
      reloadControls: rect(byId('combat-hud-reload-controls')),
      modes: rect(byId('combat-hud-fire-modes')),
      actions: rect(byId('combat-hud-action-controls')),
      target: rect(byId('combat-hud-target')),
      move: rect(byId('combat-hud-move')),
      attack: rect(byId('combat-hud-attack')),
      openActions: rect(byId('combat-hud-open-actions')),
      endTurn: rect(byId('combat-hud-end-turn')),
      viewport: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight,
        width: window.innerWidth, height: window.innerHeight },
    };
    const visibleModes = [...document.querySelectorAll('[data-testid^="combat-hud-fire-mode-"]')]
      .map(element => ({ id: element.getAttribute('data-testid'), ...rect(element) }));
    const hitTests = [
      'combat-hud-log', 'combat-hud-token-settings', 'combat-hud-character-status',
      ...[...document.querySelectorAll('[data-testid^="combat-hud-weapon-"]')]
        .map(element => element.getAttribute('data-testid')),
      'combat-hud-reload', ...visibleModes.map(mode => mode.id),
      'combat-hud-target', 'combat-hud-move', 'combat-hud-attack',
      'combat-hud-open-actions', 'combat-hud-end-turn',
    ].map(id => {
      const element = document.querySelector('[data-testid="' + id + '"]');
      const box = element?.getBoundingClientRect();
      if (!element || !box || box.width <= 0 || box.height <= 0) return { id, hit: false };
      const x = Math.min(window.innerWidth - 1, Math.max(0, box.left + box.width / 2));
      const y = Math.min(window.innerHeight - 1, Math.max(0, box.top + box.height / 2));
      const hit = document.elementFromPoint(x, y);
      return {
        id,
        hit: !!hit && (hit === element || element.contains(hit)),
        disabled: element.disabled === true || element.getAttribute('aria-disabled') === 'true',
      };
    });
    return JSON.stringify({
      viewport: { width: window.innerWidth, height: window.innerHeight },
      document: {
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        clientHeight: document.documentElement.clientHeight,
        scrollHeight: document.documentElement.scrollHeight,
      },
      selectedName: byId('combat-hud-selected-character-name').textContent.trim(),
      groups, visibleModes, hitTests,
      scrollableControls: {
        centerOverflowX: byId('combat-hud-center-controls').scrollWidth
          - byId('combat-hud-center-controls').clientWidth,
      },
    });
  })()`));

  const nonzero = ['dock', 'log', 'selected', 'name', 'portrait', 'status', 'center',
    'weapon', 'reload', 'reloadControls', 'modes', 'actions', 'target', 'move',
    'attack', 'openActions', 'endTurn'];
  for (const key of nonzero) {
    const box = layout.groups[key];
    assert.ok(box.width > 0 && box.height > 0,
      `${key} should be visible at ${width}x${height}: ${JSON.stringify(layout)}`);
    assert.ok(box.left >= -1 && box.right <= width + 1 && box.top >= -1 && box.bottom <= height + 1,
      `${key} should stay inside the viewport at ${width}x${height}: ${JSON.stringify(box)}`);
  }
  assert.ok(layout.selectedName.length > 0, `The selected combatant name should render: ${JSON.stringify(layout)}`);
  assert.ok(layout.visibleModes.length > 0, `At least one shot mode should render: ${JSON.stringify(layout)}`);

  const separated = [
    ['log', 'portrait'],
    ['selected', 'center'],
    ['center', 'actions'],
  ];
  for (const [leftKey, rightKey] of separated) {
    assert.ok(layout.groups[leftKey].right <= layout.groups[rightKey].left + 1,
      `${leftKey} and ${rightKey} should not overlap at ${width}x${height}: ${JSON.stringify(layout.groups)}`);
  }
  for (const mode of layout.visibleModes) {
    assert.ok(mode.width > 0 && mode.height > 0
      && mode.left >= layout.groups.center.left - 1
      && mode.right <= layout.groups.center.right + 1
      && mode.top >= layout.groups.center.top - 1
      && mode.bottom <= layout.groups.center.bottom + 1,
    `Shot mode ${mode.id} should remain visible inside the center controls: ${JSON.stringify({ mode, center: layout.groups.center })}`);
  }

  assert.ok(layout.document.scrollWidth <= layout.document.clientWidth + 1
    && layout.document.bodyScrollWidth <= layout.document.bodyClientWidth + 1,
  `The landscape page should not gain horizontal scrolling at ${width}x${height}: ${JSON.stringify(layout.document)}`);
  assert.ok(layout.document.scrollHeight <= height + 1,
    `The landscape page should not gain vertical scrolling at ${width}x${height}: ${JSON.stringify(layout.document)}`);
  assert.ok(layout.hitTests.every(result => result.hit),
    `Every visible HUD control should receive pointer hits: ${JSON.stringify(layout.hitTests)}`);
  assert.ok(layout.hitTests.every(result => !result.disabled),
    `Every HUD control should remain enabled during the active combat turn: ${JSON.stringify(layout.hitTests)}`);
  return layout;
}

try {
  if (!process.env.COMBAT_HUD_LANDSCAPE_TEST_BASE_URL) {
    expo = spawn('pnpm', ['exec', 'expo', 'start', '--web', '--localhost', '--port', String(port)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        EXPO_PUBLIC_DOMAIN: process.env.EXPO_PUBLIC_DOMAIN ?? `127.0.0.1:${port}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expo.stdout.on('data', chunk => { serverOutput += chunk.toString(); });
    expo.stderr.on('data', chunk => { serverOutput += chunk.toString(); });
    await waitForServer();
  }

  chrome = spawn(chromium, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--remote-allow-origins=*',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: 'ignore' });
  const debugPort = await waitForCdpPort();
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');

  const layouts = [];
  for (const [width, height] of [[568, 320], [844, 390]]) {
    layouts.push(await inspectHud(width, height));
  }
  console.log(`Selected combat HUD fits and remains interactive at narrow 568x320 and wide 844x390 landscape sizes: ${JSON.stringify(layouts.map(({ viewport, selectedName, groups }) => ({ viewport, selectedName, dock: groups.dock, log: groups.log, portrait: groups.portrait, status: groups.status, weapon: groups.weapon, reload: groups.reload, modes: groups.modes, actions: groups.actions })))}`);
} catch (error) {
  failWithServerOutput(error);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
