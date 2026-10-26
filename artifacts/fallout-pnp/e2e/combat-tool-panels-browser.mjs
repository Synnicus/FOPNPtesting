import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.COMBAT_PANELS_TEST_PORT ?? 8092);
const baseUrl = process.env.COMBAT_PANELS_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-combat-panels-'));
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

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) failWithServerOutput(new Error(`Expo exited with code ${expo.exitCode}`));
    try {
      const response = await fetch(`${baseUrl}/combat-tool-panels-test?platform=web`);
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
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function click(testID) {
  const clicked = await evaluate(`(() => {
    const button = document.querySelector('[data-testid="${testID}"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected ${testID} control to exist`);
}

async function pose() {
  return JSON.parse(await evaluate(`document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent`));
}

async function geometry() {
  return evaluate(`(() => {
    const rect = selector => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const { left, top, width, height } = element.getBoundingClientRect();
      return { left, top, width, height };
    };
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
    return {
      viewport: rect('[data-testid="combat-visualizer-map-viewport"]'),
      board: rect('[data-testid="tactical-3d-board-input"]'),
      canvas: rect('[data-testid="combat-visualizer-map-viewport"] canvas'),
      canvasPixels: canvas ? { width: canvas.width, height: canvas.height } : null,
      scrollY: window.scrollY,
      viewportOffsetTop: document.querySelector('[data-testid="combat-visualizer-map-viewport"]')?.offsetTop,
    };
  })()`);
}

async function stableGeometry() {
  const deadline = Date.now() + 5_000;
  let previous = await geometry();
  let consecutiveMatches = 0;
  while (Date.now() < deadline) {
    await delay(100);
    const current = await geometry();
    const stable = ['viewport', 'board', 'canvas'].every(key =>
      ['left', 'top', 'width', 'height'].every(dimension =>
        Math.abs(current[key][dimension] - previous[key][dimension]) < 0.5,
      ),
    ) && JSON.stringify(current.canvasPixels) === JSON.stringify(previous.canvasPixels);
    consecutiveMatches = stable ? consecutiveMatches + 1 : 0;
    if (consecutiveMatches >= 3) return current;
    previous = current;
  }
  throw new Error(`Battlefield bounds did not settle: ${JSON.stringify(previous)}`);
}

function assertGeometryNear(actual, expected, label) {
  for (const key of ['viewport', 'board', 'canvas']) {
    assert.ok(actual[key] && expected[key], `${label}: expected ${key} bounds`);
    for (const dimension of ['left', 'top', 'width', 'height']) {
      assert.ok(
        Math.abs(actual[key][dimension] - expected[key][dimension]) < 0.5,
        `${label}: ${key}.${dimension} changed from ${expected[key][dimension]} to ${actual[key][dimension]}`,
      );
    }
  }
  assert.deepEqual(actual.canvasPixels, expected.canvasPixels, `${label}: WebGL drawing-buffer dimensions changed`);
}

function assertPoseNear(actual, expected, label) {
  for (const key of ['theta', 'phi', 'distance', 'x', 'z']) {
    assert.ok(
      Math.abs(actual[key] - expected[key]) < 1e-8,
      `${label}: camera ${key} changed from ${expected[key]} to ${actual[key]}`,
    );
  }
}

async function dragOutsidePanel(dx, dy) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible');
  const x = rect.left + rect.width * 0.24;
  const y = rect.top + rect.height * 0.58;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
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
  if (!process.env.COMBAT_PANELS_TEST_BASE_URL) {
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
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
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
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/combat-tool-panels-test?platform=web` });

  try {
    await waitFor(
      `(() => {
        return !!document.querySelector('[data-testid="combat-visualizer-toggle-3d"]')
          && !!document.querySelector('[data-testid="combat-tool-panels-camera-pose"]');
      })()`,
      'the combat board and 3D mode control',
    );
  } catch (error) {
    const snapshot = await evaluate(`JSON.stringify({
      url: location.href,
      title: document.title,
      body: document.body.innerText.slice(0, 1600),
      testIds: [...document.querySelectorAll('[data-testid]')].slice(0, 30).map(element => element.getAttribute('data-testid')),
    })`);
    throw new Error(`${error.message}; browser snapshot ${snapshot}`);
  }
  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `(() => {
      const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
      const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
      const value = document.querySelector('[data-testid="combat-tool-panels-camera-pose"]')?.textContent;
      return input && canvas && canvas.width > 0 && canvas.height > 0 && value && value !== 'Waiting for camera';
    })()`,
    'the live 3D combat board and camera pose',
  );
  const baselineGeometry = await stableGeometry();
  let expectedPose = await pose();
  console.log(`Baseline battlefield bounds: ${JSON.stringify(baselineGeometry)}`);
  await click('combat-initiative-tracker-open');
  await delay(300);
  console.log('Initiative toggle state:', await evaluate(`JSON.stringify({
    button: !!document.querySelector('[data-testid="combat-initiative-tracker-open"]'),
    popup: !!document.querySelector('[data-testid="combat-initiative-tracker-popup"]'),
    content: !!document.querySelector('[data-testid="initiative-tracker-test-content"]'),
    labels: [...document.querySelectorAll('[data-testid]')].map(node => node.getAttribute('data-testid')).filter(id => id.includes('initiative')),
    text: document.body.innerText.slice(0, 600)
  })`));
  await waitFor(
    `document.querySelector('[data-testid="combat-initiative-tracker-popup"]')`,
    'the initiative tracker overlay to open in the visualizer',
    10_000,
  );
  const trackerContentVisible = await evaluate(`!!document.querySelector('[data-testid="initiative-tracker-test-content"]')`);
  assert.equal(trackerContentVisible, true, 'The visualizer should render the shared initiative tracker content');
  assertGeometryNear(await stableGeometry(), baselineGeometry, 'Initiative tracker open');
  await click('combat-initiative-tracker-open');
  await waitFor(
    `document.querySelector('[data-testid="combat-initiative-tracker-popup"]') === null`,
    'the initiative tracker button to close its own overlay',
  );
  assertGeometryNear(await stableGeometry(), baselineGeometry, 'Initiative tracker close');
  const panels = [
    { name: 'Place', id: 'place', controlId: 'combat-visualizer-tool-place' },
    { name: 'Obstacles', id: 'obstacles', controlId: 'combat-visualizer-tool-obstacles' },
    { name: 'Blast', id: 'blast', controlId: 'combat-visualizer-tool-blast' },
    { name: 'Crew', id: 'crew', controlId: 'combat-hud-vehicle-crew' },
    { name: 'Driving', id: 'drive', controlId: 'combat-hud-vehicle-driving' },
  ];

  for (const panel of panels) {
    const controlId = panel.controlId;
    await click(controlId);
    await waitFor(
      `document.querySelector('[data-testid="combat-visualizer-tool-panel"]') !== null`,
      `${panel.name} panel to open`,
    );
    const openedGeometry = await stableGeometry();
    const openedPose = await pose();
    console.log(`${panel.name} open battlefield bounds: ${JSON.stringify(openedGeometry)}`);
    assertGeometryNear(openedGeometry, baselineGeometry, `${panel.name} open`);
    assertPoseNear(openedPose, expectedPose, `${panel.name} open`);

    if (panel.id === 'place') {
      const scrollMetrics = await evaluate(`(() => {
        const element = document.querySelector('[data-testid="combat-visualizer-tool-scroll"]');
        if (!element) return null;
        return { clientHeight: element.clientHeight, scrollHeight: element.scrollHeight };
      })()`);
      assert.ok(scrollMetrics && scrollMetrics.scrollHeight > scrollMetrics.clientHeight,
        `Place panel should contain scrollable content, got ${JSON.stringify(scrollMetrics)}`);
      await evaluate(`(() => {
        const element = document.querySelector('[data-testid="combat-visualizer-tool-scroll"]');
        element.scrollTop = Math.min(220, element.scrollHeight);
        element.dispatchEvent(new Event('scroll', { bubbles: true }));
      })()`);
      await waitFor(
        `document.querySelector('[data-testid="combat-visualizer-tool-scroll"]')?.scrollTop > 0`,
        'the Place panel to scroll',
      );

    }

    if (panel.id === 'blast') {
      const beforeDrag = await pose();
      await dragOutsidePanel(72, -44);
      await waitFor(
        `(() => {
          const current = JSON.parse(document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent);
          const start = ${JSON.stringify(beforeDrag)};
          return Math.abs(current.theta - start.theta) > 0.1 || Math.abs(current.phi - start.phi) > 0.1;
        })()`,
        'the map to respond to a drag outside the open panel',
      );
      assertGeometryNear(await stableGeometry(), baselineGeometry, 'Blast panel map drag');
      expectedPose = await pose();
      assert.ok(
        Math.abs(expectedPose.theta - beforeDrag.theta) > 0.1 || Math.abs(expectedPose.phi - beforeDrag.phi) > 0.1,
        'The map drag outside the panel should change its camera pose',
      );
    }

    await click(controlId);
    await waitFor(
      `document.querySelector('[data-testid="combat-visualizer-tool-panel"]') === null`,
      `${panel.name} panel to close`,
    );
    const closedGeometry = await stableGeometry();
    const closedPose = await pose();
    assertGeometryNear(closedGeometry, baselineGeometry, `${panel.name} close`);
    assertPoseNear(closedPose, expectedPose, `${panel.name} close`);
  }

  const webglAvailable = await evaluate(`(() => {
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
    return !!canvas && (!!canvas.getContext('webgl2') || !!canvas.getContext('webgl') || !!canvas.getContext('experimental-webgl'));
  })()`);
  assert.equal(webglAvailable, true, 'The browser test must use a live WebGL canvas');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 402, height: 874, deviceScaleFactor: 1, mobile: false,
  });
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await cdp('Page.navigate', { url: `${baseUrl}/combat-tool-panels-test?platform=web` });
  const mobileHud = JSON.parse(await waitFor(`(() => {
    const ids = [
      'combat-hud-dock',
      'combat-hud-log',
      'combat-hud-token-settings',
      'combat-hud-center-controls',
      'combat-hud-action-controls',
      'combat-hud-vehicle-crew',
      'combat-hud-vehicle-driving',
      'combat-hud-target',
      'combat-hud-move',
      'combat-hud-attack',
      'combat-hud-open-actions',
      'combat-hud-end-turn',
    ];
    return window.innerWidth === 402 && ids.every(id => document.querySelector('[data-testid="' + id + '"]'));
  })() && (() => {
    const rect = id => {
      const { left, right, top, bottom, width, height } =
        document.querySelector('[data-testid="' + id + '"]').getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    return JSON.stringify({
      dock: rect('combat-hud-dock'),
      log: rect('combat-hud-log'),
      portrait: rect('combat-hud-token-settings'),
      center: rect('combat-hud-center-controls'),
      actions: rect('combat-hud-action-controls'),
      crew: rect('combat-hud-vehicle-crew'),
      driving: rect('combat-hud-vehicle-driving'),
      target: rect('combat-hud-target'),
      move: rect('combat-hud-move'),
      attack: rect('combat-hud-attack'),
      actionButton: rect('combat-hud-open-actions'),
      endTurn: rect('combat-hud-end-turn'),
    });
  })()`, 'the mobile combat HUD controls'));
  const within = (inner, outer, label) => {
    assert.ok(inner.left >= outer.left - 1 && inner.right <= outer.right + 1
      && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1,
    `${label} should stay within its section: ${JSON.stringify({ inner, outer })}`);
  };
  assert.ok(mobileHud.log.right <= mobileHud.portrait.left + 1, 'The combat log and portrait should not overlap');
  assert.ok(mobileHud.portrait.right <= mobileHud.center.left + 1, 'The portrait and center controls should not overlap');
  assert.ok(mobileHud.center.right <= mobileHud.actions.left + 1, 'The center controls and action buttons should not overlap');
  within(mobileHud.crew, mobileHud.center, 'Crew button');
  within(mobileHud.driving, mobileHud.center, 'Driving button');
  assert.ok(mobileHud.crew.right <= mobileHud.driving.left + 1, 'Vehicle controls should have clear separation');
  for (const id of ['target', 'move', 'attack', 'actionButton', 'endTurn']) {
    within(mobileHud[id], mobileHud.actions, `${id} button`);
  }
  assert.ok(mobileHud.target.right <= mobileHud.move.left + 1, 'Target and move buttons should not overlap');
  assert.ok(mobileHud.attack.right <= mobileHud.actionButton.left + 1, 'Attack and actions buttons should not overlap');
  assert.ok(mobileHud.target.bottom <= mobileHud.attack.top + 1, 'Action rows should not overlap');
  assert.ok(mobileHud.endTurn.top >= mobileHud.attack.bottom - 1, 'End-turn button should be separated from the action grid');
  console.log(`Mobile combat HUD bounds: ${JSON.stringify(mobileHud)}`);
  console.log('Browser panel interaction passed: initiative tracker toggle, five tool panels, stable viewport and camera, panel scrolling, and map dragging outside the panel.');
} catch (error) {
  failWithServerOutput(error);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
