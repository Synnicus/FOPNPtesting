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
    url: `${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1&hudFit=1&hudLabels=long`,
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
      weaponName: rect(byId('combat-hud-weapon-name')),
      weaponAmmoSummary: rect(byId('combat-hud-weapon-ammo-summary')),
      reload: rect(byId('combat-hud-reload')),
      reloadLabel: rect(byId('combat-hud-reload-label')),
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
    const weapon = byId('combat-hud-weapon-browser-test-ammo-weapon');
    const reload = byId('combat-hud-reload');
    const modeLabels = [...document.querySelectorAll('[data-testid^="combat-hud-fire-mode-label-"]')]
      .map(element => ({ id: element.getAttribute('data-testid'), text: element.textContent.trim(), ...rect(element) }));
    const modeApLabels = [...document.querySelectorAll('[data-testid^="combat-hud-fire-mode-ap-"]')]
      .map(element => ({ id: element.getAttribute('data-testid'), text: element.textContent.trim(), ...rect(element) }));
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
      weaponNameText: byId('combat-hud-weapon-name').textContent.trim(),
      weaponAmmoSummaryText: byId('combat-hud-weapon-ammo-summary').textContent.trim(),
      reloadLabelText: byId('combat-hud-reload-label').textContent.trim(),
      reloadDisabled: reload.disabled || reload.getAttribute('aria-disabled') === 'true',
      modeLabels,
      modeApLabels,
      groups, visibleModes, hitTests,
      scrollableControls: {
        centerOverflowX: byId('combat-hud-center-controls').scrollWidth
          - byId('combat-hud-center-controls').clientWidth,
      },
    });
  })()`));

  const nonzero = ['dock', 'log', 'selected', 'name', 'portrait', 'status', 'center',
    'weapon', 'weaponName', 'weaponAmmoSummary', 'reload', 'reloadLabel', 'reloadControls', 'modes', 'actions', 'target', 'move',
    'attack', 'openActions', 'endTurn'];
  for (const key of nonzero) {
    const box = layout.groups[key];
    assert.ok(box.width > 0 && box.height > 0,
      `${key} should be visible at ${width}x${height}: ${JSON.stringify(layout)}`);
    assert.ok(box.left >= -1 && box.right <= width + 1 && box.top >= -1 && box.bottom <= height + 1,
      `${key} should stay inside the viewport at ${width}x${height}: ${JSON.stringify(box)}`);
  }
  assert.ok(layout.selectedName.length > 0, `The selected combatant name should render: ${JSON.stringify(layout)}`);
  assert.match(layout.weaponNameText, /^Custom:/, `The long custom weapon name should render: ${JSON.stringify(layout)}`);
  assert.equal(layout.weaponAmmoSummaryText, '4/10',
    `The loaded ammunition should replace the mode-cost shorthand: ${JSON.stringify(layout)}`);
  assert.equal(layout.reloadLabelText, 'RELOAD', `The compact Reload label should stay readable: ${JSON.stringify(layout)}`);
  assert.ok(layout.visibleModes.length > 0, `At least one shot mode should render: ${JSON.stringify(layout)}`);
  assert.deepEqual(layout.modeApLabels.map(label => label.text), ['125 AP', '250 AP', '375 AP'],
    `Every shot-mode AP cost should render as a readable label: ${JSON.stringify(layout.modeApLabels)}`);
  for (const label of [layout.groups.weaponName, layout.groups.weaponAmmoSummary, layout.groups.reloadLabel,
    ...layout.modeLabels, ...layout.modeApLabels]) {
    const parent = label.id?.startsWith('combat-hud-fire-mode-')
      ? layout.visibleModes.find(mode => mode.id === label.id.replace('combat-hud-fire-mode-label-', 'combat-hud-fire-mode-').replace('combat-hud-fire-mode-ap-', 'combat-hud-fire-mode-'))
      : null;
    const outer = parent ?? (label === layout.groups.weaponName || label === layout.groups.weaponAmmoSummary
      ? layout.groups.weapon
      : label === layout.groups.reloadLabel ? layout.groups.reload : null);
    if (outer) {
      assert.ok(label.left >= outer.left - 1 && label.right <= outer.right + 1,
        `Text ${label.id ?? 'label'} should remain within its fixed-size control: ${JSON.stringify({ label, outer })}`);
    }
  }
  assert.equal(layout.reloadDisabled, false, 'The ready weapon should have an enabled Reload action');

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

async function inspectAmmoControlStates(width, height, readyLayout) {
  const originalGeometry = {
    weapon: readyLayout.groups.weapon,
    reloadControls: readyLayout.groups.reloadControls,
    actions: readyLayout.groups.actions,
    actionButtons: [
      readyLayout.groups.target,
      readyLayout.groups.move,
      readyLayout.groups.attack,
      readyLayout.groups.openActions,
      readyLayout.groups.endTurn,
    ],
  };
  const setState = async state => {
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-hud-labels-set-ammo-state', {
      detail: ${JSON.stringify(state)}
    }))`);
  };
  const readState = () => evaluate(`(() => {
    const rect = id => {
      const element = document.querySelector('[data-testid="' + id + '"]');
      if (!element) return null;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const reload = document.querySelector('[data-testid="combat-hud-reload"]');
    return {
      weapon: rect('combat-hud-weapon-browser-test-ammo-weapon'),
      reloadControls: rect('combat-hud-reload-controls'),
      reload: rect('combat-hud-reload'),
      reloadLabel: document.querySelector('[data-testid="combat-hud-reload-label"]')?.textContent.trim() ?? null,
      reloadDisabled: reload ? reload.disabled || reload.getAttribute('aria-disabled') === 'true' : null,
      actions: rect('combat-hud-action-controls'),
      actionButtons: ['combat-hud-target', 'combat-hud-move', 'combat-hud-attack',
        'combat-hud-open-actions', 'combat-hud-end-turn'].map(rect),
      changeAmmoPresent: !!document.querySelector('[data-testid="combat-hud-change-ammo"]'),
      weaponName: document.querySelector('[data-testid="combat-hud-weapon-name"]')?.textContent.trim() ?? null,
    };
  })()`);
  const assertSameSize = (actual, expected, label) => {
    assert.ok(actual && Math.abs(actual.width - expected.width) <= 1
      && Math.abs(actual.height - expected.height) <= 1,
    `${label} should not resize when only the label or reload state changes: ${JSON.stringify({ actual, expected })}`);
  };

  await setState('blocked');
  await waitFor(`(() => {
    const reload = document.querySelector('[data-testid="combat-hud-reload"]');
    return reload && (reload.disabled || reload.getAttribute('aria-disabled') === 'true');
  })()`, `the disabled Reload state at ${width}x${height}`);
  const blocked = await readState();
  assert.equal(blocked.reloadLabel, 'RELOAD');
  assert.equal(blocked.reloadDisabled, true);
  assert.equal(blocked.changeAmmoPresent, false,
    'The HUD should not add a separate Change Ammo action to its reload controls');
  assertSameSize(blocked.weapon, originalGeometry.weapon, 'The selected weapon button');
  assertSameSize(blocked.reloadControls, originalGeometry.reloadControls, 'The Reload control group');
  assert.equal(blocked.actions.width, originalGeometry.actions.width,
    'Disabling Reload should not change the right-side action group width');
  blocked.actionButtons.forEach((button, index) =>
    assertSameSize(button, originalGeometry.actionButtons[index], 'A right-side action button'));
  assert.ok(blocked.reloadControls.right <= blocked.actions.left + 1,
    `Disabled Reload should remain in its own control area: ${JSON.stringify(blocked)}`);

  await setState('without-magazine');
  await waitFor(`!document.querySelector('[data-testid="combat-hud-reload"]')
    && !document.querySelector('[data-testid="combat-hud-reload-controls"]')`,
  `Reload to be absent for a weapon without a magazine at ${width}x${height}`);
  const withoutMagazine = await readState();
  assert.equal(withoutMagazine.reload, null);
  assert.equal(withoutMagazine.reloadControls, null);
  assert.equal(withoutMagazine.reloadLabel, null);
  assert.equal(withoutMagazine.changeAmmoPresent, false);
  assert.ok(withoutMagazine.weaponName.startsWith('Custom:'),
    'The long custom name should remain available when no reload control applies');
  assert.equal(withoutMagazine.actions.width, originalGeometry.actions.width,
    'Removing Reload should not resize the right-side action group');
  withoutMagazine.actionButtons.forEach((button, index) =>
    assertSameSize(button, originalGeometry.actionButtons[index], 'A right-side action button'));
  assert.ok(withoutMagazine.actions.left >= -1
    && withoutMagazine.actions.right <= width + 1
    && withoutMagazine.actions.bottom <= height + 1,
  `Removing Reload should not hide or move the action group: ${JSON.stringify(withoutMagazine)}`);

  await setState('ready');
  await waitFor(`(() => {
    const reload = document.querySelector('[data-testid="combat-hud-reload"]');
    return reload && !reload.disabled && reload.getAttribute('aria-disabled') !== 'true';
  })()`, `Reload to return to its enabled state at ${width}x${height}`);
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
    const layout = await inspectHud(width, height);
    layouts.push(layout);
    await inspectAmmoControlStates(width, height, layout);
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
