import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.COMBAT_PANELS_TEST_PORT ?? 8092);
const baseUrl = process.env.COMBAT_PANELS_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const deviceScaleFactor = Number(process.env.COMBAT_PANELS_TEST_DEVICE_SCALE_FACTOR ?? 2);
assert.ok(
  Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0,
  `COMBAT_PANELS_TEST_DEVICE_SCALE_FACTOR must be a positive finite number, got ${process.env.COMBAT_PANELS_TEST_DEVICE_SCALE_FACTOR}`,
);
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
  const details = clicked ? '' : await evaluate(`JSON.stringify({
    selected: document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent ?? null,
    attacker: document.querySelector('[data-testid="combat-tool-panels-attacker-id"]')?.textContent ?? null,
    dock: document.querySelector('[data-testid="combat-hud-dock"]')?.innerText ?? null,
  })`);
  assert.equal(clicked, true, `Expected ${testID} control to exist${details ? `; HUD ${details}` : ''}`);
}

async function tapVisibleControl(testID, label) {
  const point = await evaluate(`(() => {
    const target = document.querySelector('[data-testid="${testID}"]');
    if (!target) return null;
    const rect = target.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    const layer = document.querySelector('[data-testid="combat-visualizer-area-attack-popup-layer"]');
    return {
      x, y, width: rect.width, height: rect.height,
      hitTarget: hit === target || target.contains(hit),
      hitTestId: hit?.getAttribute('data-testid') ?? hit?.parentElement?.getAttribute('data-testid') ?? null,
      layerZIndex: layer ? getComputedStyle(layer).zIndex : null,
      layerContainsTarget: !!layer?.contains(target),
    };
  })()`);
  assert.ok(point && point.width > 0 && point.height > 0
    && point.hitTarget && point.layerContainsTarget && Number(point.layerZIndex) > 0,
  `${label} should receive a real pointer hit above the combat map: ${JSON.stringify(point)}`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await delay(200);
}

async function pose() {
  return JSON.parse(await evaluate(`document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent`));
}

async function fitBoardState() {
  return JSON.parse(await evaluate(
    `document.querySelector('[data-testid="combat-tool-panels-fit-board-state"]').textContent`,
  ));
}

async function selectSavedMap(mapId) {
  await click('combat-visualizer-map-menu');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-load-map-${mapId}"]')`,
    `saved map ${mapId} to appear in the map menu`,
  );
  await click(`combat-visualizer-load-map-${mapId}`);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="combat-tool-panels-fit-board-state"]').textContent).activeMapId === ${JSON.stringify(mapId)}`,
    `saved map ${mapId} to become active`,
  );
  await click('combat-visualizer-map-menu');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-map-panel"]') === null`,
    'the map menu to close after selecting a saved map',
  );
}

function expectedFitArea(state) {
  const visible = new Set(state.visibleCharacterIds);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const include = (x, z, halfX, halfZ) => {
    minX = Math.min(minX, x - halfX);
    maxX = Math.max(maxX, x + halfX);
    minZ = Math.min(minZ, z - halfZ);
    maxZ = Math.max(maxZ, z + halfZ);
  };
  for (const token of state.tokens) {
    if (!visible.has(token.characterId)) continue;
    const x = state.grid === 'hex' ? token.q + token.r / 2 : token.q;
    const z = state.grid === 'hex' ? token.r * Math.sqrt(3) / 2 : token.r;
    include(
      x,
      z,
      Math.max(0.5, token.width / 2),
      Math.max(state.grid === 'hex' ? 1 / Math.sqrt(3) : 0.5, token.length / 2),
    );
  }
  for (const obstacle of state.obstacles) {
    const x = state.grid === 'hex' ? obstacle.q + obstacle.r / 2 : obstacle.q;
    const z = state.grid === 'hex' ? obstacle.r * Math.sqrt(3) / 2 : obstacle.r;
    const angle = obstacle.facing * Math.PI / 180;
    const halfWidth = (Math.abs(Math.cos(angle)) * obstacle.width
      + Math.abs(Math.sin(angle)) * obstacle.length) / 2;
    const halfLength = (Math.abs(Math.sin(angle)) * obstacle.width
      + Math.abs(Math.cos(angle)) * obstacle.length) / 2;
    include(x, z, halfWidth, halfLength);
    for (const cell of obstacle.occupiedCells ?? [{ q: obstacle.q, r: obstacle.r }]) {
      const cellX = state.grid === 'hex' ? cell.q + cell.r / 2 : cell.q;
      const cellZ = state.grid === 'hex' ? cell.r * Math.sqrt(3) / 2 : cell.r;
      include(cellX, cellZ, 0.5, state.grid === 'hex' ? 1 / Math.sqrt(3) : 0.5);
    }
  }
  assert.ok(Number.isFinite(minX), 'The fit regression fixture should contain visible combatants');
  const padding = 3.5;
  return {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    minX, maxX, minZ, maxZ,
    areaWidth: Math.max(8, maxX - minX + padding * 2),
    areaHeight: Math.max(8, maxZ - minZ + padding * 2),
  };
}

function assertBattlefieldFramed(actualPose, viewport, area, label) {
  const aspect = Math.max(0.05, viewport.width / Math.max(1, viewport.height));
  const halfViewHeight = actualPose.distance * Math.tan(21 * Math.PI / 180);
  const halfViewWidth = halfViewHeight * aspect;
  const expectedDistance = Math.max(
    2.5,
    area.areaHeight / (2 * Math.tan(21 * Math.PI / 180)),
    area.areaWidth / (2 * Math.tan(21 * Math.PI / 180) * aspect),
  ) * 1.12;
  assert.ok(Math.abs(actualPose.x - area.centerX) < 1e-8,
    `${label}: camera x should center the occupied battlefield (${actualPose.x} vs ${area.centerX})`);
  assert.ok(Math.abs(actualPose.z - area.centerZ) < 1e-8,
    `${label}: camera z should center the occupied battlefield (${actualPose.z} vs ${area.centerZ})`);
  assert.ok(Math.abs(actualPose.distance - expectedDistance) < 1e-6,
    `${label}: camera distance should frame the occupied battlefield (${actualPose.distance} vs ${expectedDistance})`);
  assert.ok(area.minX >= actualPose.x - halfViewWidth && area.maxX <= actualPose.x + halfViewWidth,
    `${label}: horizontal occupied bounds should remain in frame`);
  assert.ok(area.minZ >= actualPose.z - halfViewHeight && area.maxZ <= actualPose.z + halfViewHeight,
    `${label}: vertical occupied bounds should remain in frame`);
}

function pointCellForCamera(pose, grid) {
  if (grid === 'square') {
    return { q: Math.round(pose.x), r: Math.round(pose.z) };
  }
  const r = pose.z * 2 / Math.sqrt(3);
  const q = pose.x - r / 2;
  let rq = Math.round(q), rr = Math.round(r), rs = Math.round(-q - r);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs + q + r);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq || 0, r: rr || 0 };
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
      deviceScaleFactor: window.devicePixelRatio,
      scrollY: window.scrollY,
      viewportOffsetTop: document.querySelector('[data-testid="combat-visualizer-map-viewport"]')?.offsetTop,
      windowSize: { width: window.innerWidth, height: window.innerHeight },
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
        Math.abs(actual[key][dimension] - expected[key][dimension]) < 1.5,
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

function assertCameraFocusOrientationNear(actual, expected, label) {
  for (const key of ['theta', 'phi', 'x', 'z']) {
    assert.ok(
      Math.abs(actual[key] - expected[key]) < 1e-8,
      `${label}: camera ${key} changed from ${expected[key]} to ${actual[key]}`,
    );
  }
}

function assertCanvasTracksLayout(actual, width, height, label) {
  assert.deepEqual(actual.windowSize, { width, height }, `${label}: browser viewport did not resize`);
  assert.equal(actual.deviceScaleFactor, deviceScaleFactor, `${label}: browser device scale factor changed`);
  assert.ok(actual.board && actual.canvas, `${label}: expected the 3D board and canvas bounds`);
  for (const dimension of ['left', 'top', 'width', 'height']) {
    assert.ok(
      Math.abs(actual.canvas[dimension] - actual.board[dimension]) < 1,
      `${label}: canvas ${dimension} ${actual.canvas[dimension]} does not match board ${actual.board[dimension]}`,
    );
  }
  for (const dimension of ['width', 'height']) {
    const expectedPixels = Math.floor(actual.canvas[dimension] * deviceScaleFactor);
    assert.ok(
      Math.abs(actual.canvasPixels[dimension] - expectedPixels) <= 1,
      `${label}: WebGL ${dimension} ${actual.canvasPixels[dimension]} does not match expected ${deviceScaleFactor}x backing size ${expectedPixels}`,
    );
  }
}

async function resizeViewport(width, height) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor, mobile: false,
  });
  await waitFor(
    `window.innerWidth === ${width} && window.innerHeight === ${height}`,
    `the browser viewport to resize to ${width}x${height}`,
  );
  return stableGeometry();
}

async function assertShortLandscapeFormReachable({ name, inputId, scrollId, actionIds, closeId }) {
  await waitFor(
    `!!document.querySelector('[data-testid="${inputId}"]')`,
    `${name} text field to appear`,
  );
  await delay(350);
  const fieldBounds = await evaluate(`(() => {
    const field = document.querySelector('[data-testid="${inputId}"]');
    field.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = field.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  })()`);
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: fieldBounds.x, y: fieldBounds.y,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: fieldBounds.x, y: fieldBounds.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: fieldBounds.x, y: fieldBounds.y, button: 'left', buttons: 0, clickCount: 1,
  });
  const focusedBeforeResize = await evaluate(`(() => {
    const field = document.querySelector('[data-testid="${inputId}"]');
    return field === document.activeElement || field.contains(document.activeElement);
  })()`);
  assert.ok(focusedBeforeResize,
    `${name}: the text field should receive focus before the viewport shrinks`);
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 260, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    'window.innerWidth === 844 && window.innerHeight === 260',
    `${name} viewport to shorten while the field is focused`,
  );
  const focusedAfterResize = await evaluate(`(() => {
    const field = document.querySelector('[data-testid="${inputId}"]');
    return field === document.activeElement || field.contains(document.activeElement);
  })()`);
  assert.equal(focusedAfterResize, true,
    `${name}: the focused field should remain active after the keyboard-sized resize`);

  const metrics = await evaluate(`(() => {
    const scroll = document.querySelector('[data-testid="${scrollId}"]');
    const input = document.querySelector('[data-testid="${inputId}"]');
    if (!scroll || !input) return null;
    return {
      clientHeight: scroll.clientHeight,
      scrollHeight: scroll.scrollHeight,
      scrollTop: scroll.scrollTop,
      scrollable: getComputedStyle(scroll).overflowY,
    };
  })()`);
  assert.ok(metrics && metrics.clientHeight > 0,
    `${name}: expected a visible form scroll area, got ${JSON.stringify(metrics)}`);
  assert.ok(metrics.scrollHeight > metrics.clientHeight,
    `${name}: the form should retain scrollable content after the viewport shrinks, got ${JSON.stringify(metrics)}`);

  const checkReachable = async (testId, label, scrollToEnd = false) => {
    const result = await evaluate(`(() => {
      const scroll = document.querySelector('[data-testid="${scrollId}"]');
      const target = document.querySelector('[data-testid="${testId}"]');
      const shouldScrollToEnd = ${JSON.stringify(scrollToEnd)};
      if (!target) return null;
      const ancestors = [];
      for (let node = target.parentElement; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (node.scrollHeight > node.clientHeight + 1 && /(auto|scroll)/.test(style.overflowY)) {
          if (shouldScrollToEnd) {
            node.scrollTop = node.scrollHeight;
          } else {
            const targetRect = target.getBoundingClientRect();
            const scrollRect = node.getBoundingClientRect();
            const delta = targetRect.top < scrollRect.top
              ? targetRect.top - scrollRect.top
              : targetRect.bottom > scrollRect.bottom
                ? targetRect.bottom - scrollRect.bottom
                : 0;
            node.scrollTop = Math.max(0, Math.min(
              node.scrollHeight - node.clientHeight,
              node.scrollTop + delta,
            ));
          }
          node.dispatchEvent(new Event('scroll', { bubbles: true }));
          ancestors.push({
            tag: node.tagName,
            testId: node.getAttribute('data-testid'),
            scrollTop: node.scrollTop,
            scrollHeight: node.scrollHeight,
            clientHeight: node.clientHeight,
            overflowY: style.overflowY,
          });
        }
      }
      const rect = target.getBoundingClientRect();
      const scrollRect = scroll?.getBoundingClientRect();
      return {
        top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right,
        width: rect.width, height: rect.height,
        disabled: target.disabled ?? false,
        viewportHeight: window.innerHeight,
        scrollTop: scroll?.scrollTop ?? null,
        scrollHeight: scroll?.scrollHeight ?? null,
        clientHeight: scroll?.clientHeight ?? null,
        scrollBounds: scrollRect ? { top: scrollRect.top, bottom: scrollRect.bottom } : null,
        ancestors,
      };
    })()`);
    assert.ok(result && result.width > 0 && result.height > 0
      && result.top >= -1 && result.bottom <= result.viewportHeight + 1,
    `${name}: ${label} should be reachable in the shortened viewport: ${JSON.stringify(result)}`);
    return result;
  };

  await checkReachable(inputId, 'the focused field');
  for (const actionId of actionIds) await checkReachable(actionId, actionId, true);
  await checkReachable(closeId, 'the dialog close action');
  console.log(`${name} remained scrollable at 844x260 with its focused field and controls reachable.`);
}

async function assertShortLandscapeDialogScrollable({ name, scrollId, closeId }) {
  await delay(350);
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 260, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    'window.innerWidth === 844 && window.innerHeight === 260',
    `${name} viewport to shorten`,
  );
  const metrics = await evaluate(`(() => {
    const scroll = document.querySelector('[data-testid="${scrollId}"]');
    if (!scroll) return null;
    scroll.scrollTop = scroll.scrollHeight;
    scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    return {
      clientHeight: scroll.clientHeight,
      scrollHeight: scroll.scrollHeight,
      scrollTop: scroll.scrollTop,
      maxScrollTop: scroll.scrollHeight - scroll.clientHeight,
    };
  })()`);
  assert.ok(metrics && metrics.clientHeight > 0 && metrics.scrollHeight > metrics.clientHeight
    && metrics.scrollTop > 0 && metrics.maxScrollTop > 0,
    `${name} should keep scrolling its settings after the viewport shortens: ${JSON.stringify(metrics)}`);
  const close = await evaluate(`(() => {
    const target = document.querySelector('[data-testid="${closeId}"]');
    if (!target) return null;
    const rect = target.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: rect.height, viewportHeight: window.innerHeight };
  })()`);
  assert.ok(close && close.height > 0 && close.top >= -1 && close.bottom <= close.viewportHeight + 1,
    `${name}: the close action should remain visible while its settings scroll: ${JSON.stringify(close)}`);
  console.log(`${name} remained scrollable at 844x260 with its close action reachable.`);
}

async function dragOutsidePanel(dx, dy, xRatio = 0.5, yRatio = 0.5) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible');
  // The broad fit fixture places combatants near the edges; keep generic
  // camera-drag checks in the empty center so they do not select a token.
  const x = rect.left + rect.width * xRatio;
  const y = rect.top + rect.height * yRatio;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
}

async function wheelOnBoard(deltaY, selector = 'tactical-3d-board-input') {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${selector}"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, `Expected ${selector} to be visible for a wheel gesture`);
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: rect.left + rect.width * 0.24,
    y: rect.top + rect.height * 0.58,
    deltaY,
    deltaX: 0,
  });
  await delay(150);
}

async function pinchOnBoard(startDistance, endDistance, selector = 'tactical-3d-board-input') {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${selector}"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, `Expected ${selector} to be visible for a pinch`);
  const midpoint = { x: rect.left + rect.width * 0.24, y: rect.top + rect.height * 0.58 };
  const points = distance => [
    { x: midpoint.x - distance / 2, y: midpoint.y, id: 0, radiusX: 1, radiusY: 1, force: 1 },
    { x: midpoint.x + distance / 2, y: midpoint.y, id: 1, radiusX: 1, radiusY: 1, force: 1 },
  ];
  const initial = points(startDistance);
  const contacts = [{ ...initial[0], x: initial[0].x - 1 }, { ...initial[1], x: initial[1].x + 1 }];
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [contacts[0]] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: contacts });
  await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: initial });
  await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(endDistance) });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await delay(200);
}

async function dragOn2DBoard(dx, dy) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-board-surface"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the 2D board surface to be visible');
  const x = rect.left + rect.width * 0.24;
  const y = rect.top + rect.height * 0.58;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
}

async function dragScreenPoint(start, end) {
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: start.x, y: start.y,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: start.x + (end.x - start.x) * 0.55,
    y: start.y + (end.y - start.y) * 0.55,
    button: 'left',
    buttons: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: end.x, y: end.y, button: 'left', buttons: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await delay(200);
}

function project3dCell(pose, cell, grid, bounds, worldY = 0) {
  const worldX = grid === 'hex' ? cell.q + cell.r / 2 : cell.q;
  const worldZ = grid === 'hex' ? cell.r * Math.sqrt(3) / 2 : cell.r;
  const camera = [
    pose.x + pose.distance * Math.cos(pose.phi) * Math.sin(pose.theta),
    pose.distance * Math.sin(pose.phi),
    pose.z + pose.distance * Math.cos(pose.phi) * Math.cos(pose.theta),
  ];
  const target = [pose.x, 0, pose.z];
  const normalize = vector => {
    const length = Math.hypot(...vector);
    return vector.map(value => value / length);
  };
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
  const forward = normalize(target.map((value, index) => value - camera[index]));
  const cameraUp = Math.abs(pose.phi - Math.PI / 2) < 1e-6 ? [0, 0, -1] : [0, 1, 0];
  const right = normalize(cross(forward, cameraUp));
  const up = cross(right, forward);
  const relative = [worldX - camera[0], worldY - camera[1], worldZ - camera[2]];
  const depth = dot(relative, forward);
  const tangent = Math.tan(21 * Math.PI / 180);
  const aspect = bounds.width / bounds.height;
  return {
    x: bounds.left + bounds.width / 2 + dot(relative, right) / (depth * tangent * aspect) * bounds.width / 2,
    y: bounds.top + bounds.height / 2 - dot(relative, up) / (depth * tangent) * bounds.height / 2,
  };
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
    width: 1280, height: 900, deviceScaleFactor, mobile: false,
  });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await cdp('Page.navigate', { url: `${baseUrl}/combat-tool-panels-test?platform=web&selectVehicle=1&fitEdges=1&fitMaps=1` });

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
  let baselineGeometry = await stableGeometry();
  let expectedPose = await pose();
  assertCanvasTracksLayout(baselineGeometry, 1280, 900, '3D board at high-DPI baseline');
  const desktopHudLayout = await evaluate(`(() => {
    const rect = element => {
      const { top, bottom, left, right, height } = element.getBoundingClientRect();
      return { top, bottom, left, right, height };
    };
    const map = document.querySelector('[data-testid="combat-visualizer-map-viewport"]');
    const overlay = document.querySelector('[data-testid="combat-visualizer-desktop-hud-overlay"]');
    const dock = document.querySelector('[data-testid="combat-hud-dock"]');
    return {
      map: rect(map),
      overlay: overlay ? rect(overlay) : null,
      dock: rect(dock),
      viewportHeight: window.innerHeight,
      overlayPosition: overlay ? getComputedStyle(overlay).position : null,
    };
  })()`);
  assert.ok(desktopHudLayout.overlay && desktopHudLayout.overlayPosition === 'absolute',
    `Desktop combat controls should overlay the visualizer: ${JSON.stringify(desktopHudLayout)}`);
  assert.ok(desktopHudLayout.map.height > 500
    && desktopHudLayout.map.bottom >= desktopHudLayout.viewportHeight - 1,
  `Desktop map viewport should fill the bottom space behind the controls: ${JSON.stringify(desktopHudLayout)}`);
  assert.ok(desktopHudLayout.dock.top > desktopHudLayout.map.top
    && desktopHudLayout.dock.bottom <= desktopHudLayout.viewportHeight + 1,
  `Desktop combat controls should remain visible on top of the map: ${JSON.stringify(desktopHudLayout)}`);
  console.log(`Baseline battlefield bounds: ${JSON.stringify(baselineGeometry)}`);

  // Fit a deliberately broad battle with combatants close to all four map
  // edges, then preserve that focus while the viewport changes aspect ratio.
  await click('combat-visualizer-fit-board');
  await waitFor(
    `(() => {
      const value = document.querySelector('[data-testid="combat-tool-panels-camera-pose"]')?.textContent;
      if (!value || value === 'Waiting for camera') return false;
      const current = JSON.parse(value);
      return current.phi === Math.PI / 2 && current.theta === 0;
    })()`,
    'fit-to-board to restore the top-down camera',
  );
  const occupiedArea = expectedFitArea(await fitBoardState());
  assert.ok(occupiedArea.maxX - occupiedArea.minX > 70 && occupiedArea.maxZ - occupiedArea.minZ > 40,
    `The fit regression needs combatants spread near the battlefield edges: ${JSON.stringify(occupiedArea)}`);
  const fitPose = await pose();
  assertBattlefieldFramed(fitPose, baselineGeometry.canvas, occupiedArea, 'Fit battlefield view');
  expectedPose = fitPose;

  const fixtureMaps = (await fitBoardState()).maps;
  const wideMap = fixtureMaps.find(map => map.name === 'Camera Fit Wide');
  const compactMap = fixtureMaps.find(map => map.name === 'Camera Fit Compact');
  assert.ok(wideMap && compactMap, `The regression fixture should save two maps: ${JSON.stringify(fixtureMaps)}`);
  await selectSavedMap(compactMap.id);
  const compactArea = expectedFitArea(await fitBoardState());
  await click('combat-visualizer-fit-board');
  await waitFor(
    `(() => {
      const value = document.querySelector('[data-testid="combat-tool-panels-camera-pose"]')?.textContent;
      return value && value !== 'Waiting for camera' && JSON.parse(value).phi === Math.PI / 2;
    })()`,
    'fit-to-board to frame the compact saved map',
  );
  assert.ok(Math.abs(compactArea.centerX - occupiedArea.centerX) > 10
    || Math.abs(compactArea.centerZ - occupiedArea.centerZ) > 10,
  `The saved maps should have distinct occupied centers: ${JSON.stringify({ wide: occupiedArea, compact: compactArea })}`);
  assertBattlefieldFramed(await pose(), baselineGeometry.canvas, compactArea, 'Compact saved map fit');
  const compactFitPose = await pose();
  const compactResizedGeometry = await resizeViewport(1120, 760);
  assertCameraFocusOrientationNear(await pose(), compactFitPose, 'Compact saved map after resize');
  assertBattlefieldFramed(await pose(), compactResizedGeometry.canvas, compactArea, 'Resized compact saved map');

  await selectSavedMap(wideMap.id);
  await click('combat-visualizer-fit-board');
  await waitFor(
    `(() => {
      const value = document.querySelector('[data-testid="combat-tool-panels-camera-pose"]')?.textContent;
      return value && value !== 'Waiting for camera' && JSON.parse(value).phi === Math.PI / 2;
    })()`,
    'fit-to-board to restore the wide saved map framing',
  );
  const restoredWidePose = await pose();
  assertBattlefieldFramed(restoredWidePose, compactResizedGeometry.canvas, occupiedArea, 'Restored wide saved map fit');
  const restoredWideGeometry = await resizeViewport(1280, 900);
  assertCameraFocusOrientationNear(await pose(), restoredWidePose, 'Wide saved map after resize');
  assertBattlefieldFramed(await pose(), restoredWideGeometry.canvas, occupiedArea, 'Resized wide saved map');
  expectedPose = await pose();
  const restoredFitState = await fitBoardState();
  const vehiclePoint = project3dCell(await pose(), { q: 2, r: 2 }, restoredFitState.grid, restoredWideGeometry.canvas);
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: vehiclePoint.x, y: vehiclePoint.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: vehiclePoint.x, y: vehiclePoint.y, button: 'left', buttons: 0, clickCount: 1,
  });
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent === 'Browser Test Vehicle'`,
    'the original vehicle selection to be restored after map switching',
  );
  expectedPose = fitPose;

  // Browser resizing without a panel must resize both the visible canvas and
  // its WebGL drawing buffer, without moving or rotating the camera focus.
  const baselinePose = await pose();
  const resizedGeometry = await resizeViewport(960, 720);
  assertCanvasTracksLayout(resizedGeometry, 960, 720, '3D board resized with no tool panel');
  assertCameraFocusOrientationNear(await pose(), baselinePose, '3D board resized with no tool panel');
  assertBattlefieldFramed(await pose(), resizedGeometry.canvas, occupiedArea, 'Resized fit battlefield view');

  // Open the panel after resizing, resize again with it open, then make sure its
  // scroll area still works and it can be dismissed before restoring the
  // original viewport for the existing panel regression checks.
  await click('combat-visualizer-tool-place');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-tool-panel"]') !== null`,
    'Place panel to open after resizing the browser',
  );
  assertCameraFocusOrientationNear(await pose(), baselinePose, 'Place panel opened after resizing');
  const panelResizedGeometry = await resizeViewport(1120, 760);
  assertCanvasTracksLayout(panelResizedGeometry, 1120, 760, '3D board resized with Place panel open');
  assertCameraFocusOrientationNear(await pose(), baselinePose, '3D board resized with Place panel open');
  const resizedPanelScroll = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="combat-visualizer-tool-scroll"]');
    if (!element) return null;
    return { clientHeight: element.clientHeight, scrollHeight: element.scrollHeight };
  })()`);
  assert.ok(resizedPanelScroll && resizedPanelScroll.scrollHeight > resizedPanelScroll.clientHeight,
    `Place panel should remain scrollable after resizing, got ${JSON.stringify(resizedPanelScroll)}`);
  await evaluate(`(() => {
    const element = document.querySelector('[data-testid="combat-visualizer-tool-scroll"]');
    element.scrollTop = Math.min(220, element.scrollHeight);
    element.dispatchEvent(new Event('scroll', { bubbles: true }));
  })()`);
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-tool-scroll"]')?.scrollTop > 0`,
    'the Place panel to scroll after resizing',
  );
  await click('combat-visualizer-tool-place');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-tool-panel"]') === null`,
    'Place panel to close after resizing',
  );
  assertCameraFocusOrientationNear(await pose(), baselinePose, 'Place panel closed after resizing');
  assertCanvasTracksLayout(await resizeViewport(1280, 900), 1280, 900, '3D board restored to its original viewport');
  assertCameraFocusOrientationNear(await pose(), baselinePose, '3D board restored to its original viewport');
  console.log(`High-DPI battlefield sizing and camera framing passed at ${deviceScaleFactor}x across viewport resizes.`);
  // Rebase overlay checks on the fully settled restored viewport. React Native
  // Web can finish its first layout pass after the initial canvas measurement.
  baselineGeometry = await stableGeometry();

  await click('combat-initiative-tracker-open');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-initiative-tracker-popup"]')`
      + ` && !!document.querySelector('[data-testid="initiative-setup-begin"]')`,
    'the shared initiative setup controls to open in the visualizer',
    10_000,
  );
  assert.equal(
    await evaluate(`!!document.querySelector('[data-testid="initiative-setup-roll-all"]')`),
    true,
    'The initiative popup should include the shared roll controls',
  );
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
    {
      name: 'Driving',
      id: 'drive',
      controlId: 'combat-hud-drive',
      panelTestId: 'combat-visualizer-drive-overlay',
      closeTestId: 'combat-visualizer-drive-close',
    },
  ];

  for (const panel of panels) {
    const controlId = panel.controlId;
    const panelTestId = panel.panelTestId ?? 'combat-visualizer-tool-panel';
    await click(controlId);
    await waitFor(
      `document.querySelector('[data-testid="${panelTestId}"]') !== null`,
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

    await click(panel.closeTestId ?? controlId);
    await waitFor(
      `document.querySelector('[data-testid="${panelTestId}"]') === null`,
      `${panel.name} panel to close`,
    );
    const closedGeometry = await stableGeometry();
    const closedPose = await pose();
    assertGeometryNear(closedGeometry, baselineGeometry, `${panel.name} close`);
    assertPoseNear(closedPose, expectedPose, `${panel.name} close`);
  }

  // Real placement keeps all camera gestures active. Only a drag that begins on
  // the selected preview token may change its pending hex.
  await click('combat-visualizer-tool-place');
  await click('combat-visualizer-place-character-browser-panel-character-0');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')`,
    'the selected combatant placement controls',
  );
  const pendingCell = await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`);
  const focusCell = pointCellForCamera(await pose(), (await fitBoardState()).grid);
  assert.equal(pendingCell, `${focusCell.q},${focusCell.r}`,
    'The placement preview should begin at the camera focus established by fit-to-board');
  const placementGeometry = await stableGeometry();

  let placementPose = await pose();
  await dragOutsidePanel(72, -44, 0.36, 0.36);
  await waitFor(
    `(() => {
      const current = JSON.parse(document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent);
      const start = ${JSON.stringify(placementPose)};
      return Math.abs(current.theta - start.theta) > 0.05 || Math.abs(current.phi - start.phi) > 0.05
        || Math.abs(current.x - start.x) > 0.01 || Math.abs(current.z - start.z) > 0.01;
    })()`,
    'the 3D camera to move while placement is pending',
  );
  let placedCamera = await pose();
  assert.equal(await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`), pendingCell,
    'Panning/orbiting the map must not move the pending combatant');
  assertGeometryNear(await stableGeometry(), placementGeometry, 'Pending placement map drag');

  placementPose = await pose();
  await wheelOnBoard(120);
  await waitFor(
    `(() => {
      const current = JSON.parse(document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent);
      const start = ${JSON.stringify(placementPose)};
      return Math.abs(current.distance - start.distance) > 0.01;
    })()`,
    'the 3D camera to zoom with the mouse wheel during placement',
  );
  placedCamera = await pose();
  assert.notEqual(placedCamera.distance, placementPose.distance, 'Mouse-wheel zoom should remain available during placement');
  assert.equal(await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`), pendingCell,
    'Mouse-wheel zoom must not move the pending combatant');

  placementPose = await pose();
  await pinchOnBoard(100, 160);
  await waitFor(
    `(() => {
      const current = JSON.parse(document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent);
      const start = ${JSON.stringify(placementPose)};
      return Math.abs(current.distance - start.distance) > 0.01;
    })()`,
    'the 3D camera to zoom with a pinch during placement',
  );
  placedCamera = await pose();
  assert.notEqual(placedCamera.distance, placementPose.distance, 'Pinch zoom should remain available during placement');
  assert.equal(await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`), pendingCell,
    'Pinching must not move the pending combatant');
  await click('combat-visualizer-cancel-placement');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')`,
    'the pending placement to cancel after camera gestures',
  );

  // Repeat on the 2D board to cover its drag, pinch, and wheel handlers as well.
  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `!!document.querySelector('[data-testid="tactical-board-camera-transform"]')`,
    'the 2D board camera transform',
  );
  await click('combat-visualizer-tool-place');
  await click('combat-visualizer-place-character-browser-panel-character-0');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')`,
    'the 2D placement controls',
  );
  const pendingCell2D = await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`);
  const transformBeforePan = await evaluate(`document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform')`);
  await dragOn2DBoard(72, -44);
  await waitFor(
    `document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform') !== ${JSON.stringify(transformBeforePan)}`,
    'the 2D camera to pan while placement is pending',
  );
  assert.equal(await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`), pendingCell2D,
    '2D camera panning must not move the pending combatant');

  let transformBeforeZoom = await evaluate(`document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform')`);
  await wheelOnBoard(120, 'tactical-board-surface');
  await waitFor(
    `document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform') !== ${JSON.stringify(transformBeforeZoom)}`,
    'the 2D camera to zoom with the mouse wheel during placement',
  );
  assert.equal(await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`), pendingCell2D,
    '2D mouse-wheel zoom must not move the pending combatant');

  transformBeforeZoom = await evaluate(`document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform')`);
  await pinchOnBoard(100, 160, 'tactical-board-surface');
  await waitFor(
    `document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform') !== ${JSON.stringify(transformBeforeZoom)}`,
    'the 2D camera to zoom with a pinch during placement',
  );
  assert.equal(await evaluate(`document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`), pendingCell2D,
    '2D pinching must not move the pending combatant');
  await click('combat-visualizer-cancel-placement');

  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `!!document.querySelector('[data-testid="tactical-3d-board-input"]')`,
    'the 3D board to return after 2D placement gesture coverage',
  );
  expectedPose = await pose();

  const webglAvailable = await evaluate(`(() => {
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
    return !!canvas && (!!canvas.getContext('webgl2') || !!canvas.getContext('webgl') || !!canvas.getContext('experimental-webgl'));
  })()`);
  assert.equal(webglAvailable, true, 'The browser test must use a live WebGL canvas');

  // Exercise the GM device flow end to end on a clean browser-only board. The
  // staged preview is moved first in 2D, then again in 3D before it is saved.
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await cdp('Page.navigate', { url: `${baseUrl}/combat-tool-panels-test?platform=web&trapPlacement=1` });
  await waitFor(
    `!!document.querySelector('[data-testid="combat-gm-trap-placement-state"]')
      && !!document.querySelector('[data-testid="combat-visualizer-tool-blast"]')`,
    'the isolated GM trap placement fixture',
  );
  await click('combat-visualizer-tool-blast');
  const trapButtonId = await waitFor(
    `document.querySelector('[data-testid^="combat-visualizer-trap-"]')?.getAttribute('data-testid')`,
    'a mine or trap option in the visualizer',
  );
  assert.ok(trapButtonId, 'The GM placement fixture should expose a real mine or trap');
  await click(trapButtonId);
  const tapTarget = await evaluate(`(() => {
    const board = document.querySelector('[data-testid="tactical-2d-board-input"]');
    if (!board) return null;
    const rect = board.getBoundingClientRect();
    return { x: rect.left + rect.width * 0.7, y: rect.top + rect.height * 0.45 };
  })()`);
  assert.ok(tapTarget, 'The 2D map should be available for initial trap placement');
  await dragScreenPoint(tapTarget, tapTarget);
  await waitFor(
    `!!document.querySelector('[data-testid="combat-gm-trap-check-dialog"]')
      && !!document.querySelector('[data-testid="place-device-success"]')`,
    'the GM Traps check after selecting a trap and an open hex',
  );
  await click('place-device-success');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')
      && JSON.parse(document.querySelector('[data-testid="combat-gm-trap-placement-state"]').textContent).pendingPlacement?.gmPlacement === true`,
    'the movable preview after the successful GM Traps check',
  );
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="combat-visualizer-confirm-placement"]')`), true,
    'The staged GM device should expose Confirm placement');
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="combat-visualizer-cancel-placement"]')`), true,
    'The staged GM device should expose Cancel placement');

  const pendingDeviceId = await evaluate(
    `JSON.parse(document.querySelector('[data-testid="combat-gm-trap-placement-state"]').textContent).pendingPlacement.characterId`,
  );
  const initialTrapCell = await evaluate(
    `document.querySelector('[data-testid="combat-visualizer-placement-cell"]').textContent`,
  );
  const twoDimensionalDrag = await evaluate(`(() => {
    const token = document.querySelector('[data-testid="tactical-board-token-${pendingDeviceId}"]');
    const circle = token?.querySelector('circle');
    const boardTransform = document.querySelector('[data-testid="tactical-board-camera-transform"]');
    if (!token || !circle || !boardTransform) return null;
    const transformPoint = (matrix, x, y) => ({
      x: matrix.a * x + matrix.c * y + matrix.e,
      y: matrix.b * x + matrix.d * y + matrix.f,
    });
    const tokenPoint = transformPoint(circle.getScreenCTM(),
      Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy')));
    const matrix = boardTransform.getScreenCTM();
    const origin = transformPoint(matrix, 0, 0);
    const nextCell = transformPoint(matrix, 64, 0);
    return {
      start: { x: tokenPoint.x, y: tokenPoint.y },
      end: { x: tokenPoint.x + nextCell.x - origin.x, y: tokenPoint.y + nextCell.y - origin.y },
    };
  })()`);
  assert.ok(twoDimensionalDrag, 'The 2D map should render the pending device token');
  await dragScreenPoint(twoDimensionalDrag.start, twoDimensionalDrag.end);
  const movedTrapCell2D = await waitFor(
    `(() => {
      const cell = document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent;
      return cell && cell !== ${JSON.stringify(initialTrapCell)} ? cell : false;
    })()`,
    'the GM device preview to move to another valid 2D hex',
  );
  const expected2DCell = (() => {
    const [q, r] = initialTrapCell.split(',').map(Number);
    return `${q + 2},${r}`;
  })();
  assert.equal(movedTrapCell2D, expected2DCell,
    'The 2D token drag should update the staged device to the destination cell');

  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `(() => {
      const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
      const poseText = document.querySelector('[data-testid="combat-tool-panels-camera-pose"]')?.textContent;
      return !!document.querySelector('[data-testid="tactical-3d-board-input"]')
        && canvas && canvas.width > 0 && poseText && poseText !== 'Waiting for camera';
    })()`,
    'the 3D board while the GM device preview remains staged',
  );
  const poseBeforeTrapFit = await pose();
  await click('combat-visualizer-fit-board');
  await waitFor(
    `(() => {
      const current = JSON.parse(document.querySelector('[data-testid="combat-tool-panels-camera-pose"]').textContent);
      const previous = ${JSON.stringify(poseBeforeTrapFit)};
      return Math.abs(current.x - previous.x) > 0.01
        || Math.abs(current.z - previous.z) > 0.01
        || Math.abs(current.distance - previous.distance) > 0.01;
    })()`,
    'the 3D camera to fit around the pending device',
  );
  const movedTrapCellBefore3D = await evaluate(
    `document.querySelector('[data-testid="combat-visualizer-placement-cell"]').textContent`,
  );
  const [pendingQ, pendingR] = movedTrapCellBefore3D.split(',').map(Number);
  const trapGrid = (await evaluate(
    `JSON.parse(document.querySelector('[data-testid="combat-gm-trap-placement-state"]').textContent).grid`,
  ));
  const threeDimensionalTargetCell = { q: pendingQ + 2, r: pendingR };
  const threeDimensionalGeometry = await geometry();
  const threeDimensionalTarget = project3dCell(
    await pose(),
    threeDimensionalTargetCell,
    trapGrid,
    threeDimensionalGeometry.canvas,
  );
  let movedTrapCell3D = false;
  const previewWorld = { q: pendingQ, r: pendingR };
  for (const height of [0.15, 0.45, 0.8, 1.2]) {
    if (movedTrapCell3D) break;
    const projected = project3dCell(
      await pose(),
      previewWorld,
      trapGrid,
      threeDimensionalGeometry.canvas,
      height,
    );
    for (let offsetY = -12; offsetY <= 12 && !movedTrapCell3D; offsetY += 6) {
      for (let offsetX = -12; offsetX <= 12 && !movedTrapCell3D; offsetX += 6) {
        const start = { x: projected.x + offsetX, y: projected.y + offsetY };
        await dragScreenPoint(start, threeDimensionalTarget);
        const currentCell = await evaluate(
          `document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent`,
        );
        if (currentCell && currentCell !== movedTrapCellBefore3D) movedTrapCell3D = currentCell;
      }
    }
  }
  assert.equal(movedTrapCell3D, `${threeDimensionalTargetCell.q},${threeDimensionalTargetCell.r}`,
    `The 3D token drag should update the staged device to the destination cell; last observed cell ${movedTrapCell3D}`);
  const stagedTrapState = await evaluate(
    `JSON.parse(document.querySelector('[data-testid="combat-gm-trap-placement-state"]').textContent)`,
  );
  assert.equal(stagedTrapState.savedDevices.length, 0,
    'Moving the pending GM device must not save it before placement is confirmed');
  await click('combat-visualizer-confirm-placement');
  await waitFor(
    `(() => {
      const state = JSON.parse(document.querySelector('[data-testid="combat-gm-trap-placement-state"]').textContent);
      return state.pendingPlacement === null && state.savedDevices.some(device =>
        device.characterId === ${JSON.stringify(pendingDeviceId)}
        && device.tokenCount === 1
        && device.tokens[0]?.q === ${threeDimensionalTargetCell.q}
        && device.tokens[0]?.r === ${threeDimensionalTargetCell.r});
    })()`,
    'exactly one saved GM device token at the final 3D hex',
  );
  const savedTrapPlacement = await evaluate(
    `JSON.parse(document.querySelector('[data-testid="combat-gm-trap-placement-state"]').textContent).savedDevices`,
  );
  assert.deepEqual(savedTrapPlacement, [{
    characterId: pendingDeviceId,
    tokenCount: 1,
    tokens: [{ q: threeDimensionalTargetCell.q, r: threeDimensionalTargetCell.r }],
  }], 'Confirming placement should save exactly one device token at its adjusted final cell');
  console.log(`GM trap preview moved from ${initialTrapCell} through 2D cell ${movedTrapCell2D} to 3D cell ${movedTrapCell3D}; one device token was saved at the final cell.`);

  // Open the real visualizer overlay at a phone-sized viewport. The modal must
  // be scrollable, and physical pointer hits must land on the sheet instead of
  // the map beneath it. Run cancellation and application separately.
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 1, mobile: false,
  });
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&vehicleBlast=1&vehicleBlastRun=cancel`,
  });
  await waitFor(
    `window.innerWidth === 844 && window.innerHeight === 390
      && !!document.querySelector('[data-testid="vehicle-blast-browser-state"]')
      && !!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')
      && !!document.querySelector('[data-testid="combat-visualizer-area-attack-popup-layer"]')
      && !!document.querySelector('[data-testid="aoe-cancel"]')`,
    'the phone-sized visualizer with its vehicle blast sheet above the map',
  );
  const cancelFixture = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-blast-browser-state"]').textContent`,
  ));
  assert.ok(cancelFixture.preselectedSystemId.includes('structure'),
    `The attack setup should carry Structure into the blast picker: ${JSON.stringify(cancelFixture)}`);
  const cancelScroll = await evaluate(`(() => {
    const scroll = document.querySelector('[data-testid="aoe-damage-scroll"]');
    if (!scroll) return null;
    scroll.scrollTop = scroll.scrollHeight;
    scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    return {
      clientHeight: scroll.clientHeight,
      scrollHeight: scroll.scrollHeight,
      scrollTop: scroll.scrollTop,
      cancel: (() => {
        const rect = document.querySelector('[data-testid="aoe-cancel"]').getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, height: rect.height };
      })(),
    };
  })()`);
  assert.ok(cancelScroll && cancelScroll.scrollHeight > cancelScroll.clientHeight
    && cancelScroll.scrollTop > 0 && cancelScroll.cancel.height > 0
    && cancelScroll.cancel.top >= -1 && cancelScroll.cancel.bottom <= 392,
  `The AoE sheet should scroll to its final controls on a phone-sized viewport: ${JSON.stringify(cancelScroll)}`);
  const cancelEngineId = `aoe-vehicle-system-${cancelFixture.vehicleId}-${cancelFixture.engineSystemId}`;
  const cancelEngineBorderBefore = await evaluate(
    `document.querySelector('[data-testid="${cancelEngineId}"]')?.style.borderColor ?? null`,
  );
  await tapVisibleControl(cancelEngineId, 'Engine system choice');
  const cancelEngineSelected = await evaluate(`(() => {
    const engine = document.querySelector('[data-testid="${cancelEngineId}"]');
    return engine?.getAttribute('aria-checked') === 'true'
      || engine?.getAttribute('aria-selected') === 'true'
      || engine?.style.borderColor !== ${JSON.stringify(cancelEngineBorderBefore)};
  })()`);
  assert.equal(cancelEngineSelected, true, 'The vehicle-system choice should be clickable above the map');
  await tapVisibleControl('aoe-cancel', 'Cancel control');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-area-attack-popup-layer"]')
      && !!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`,
    'Cancel to close the AoE sheet while leaving the map open',
  );

  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&vehicleBlast=1&vehicleBlastRun=apply`,
  });
  await waitFor(
    `window.innerWidth === 844 && window.innerHeight === 390
      && !!document.querySelector('[data-testid="vehicle-blast-browser-state"]')
      && !!document.querySelector('[data-testid="combat-visualizer-area-attack-popup-layer"]')
      && !!document.querySelector('[data-testid="aoe-apply"]')`,
    'the vehicle blast sheet to reopen for Apply coverage',
  );
  const initialVehicleBlast = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-blast-browser-state"]').textContent`,
  ));
  const applyScroll = await evaluate(`(() => {
    const scroll = document.querySelector('[data-testid="aoe-damage-scroll"]');
    if (!scroll) return null;
    scroll.scrollTop = scroll.scrollHeight;
    scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    return { scrollHeight: scroll.scrollHeight, clientHeight: scroll.clientHeight, scrollTop: scroll.scrollTop };
  })()`);
  assert.ok(applyScroll && applyScroll.scrollHeight > applyScroll.clientHeight && applyScroll.scrollTop > 0,
    `The vehicle-system and Apply choices should remain reachable by scrolling: ${JSON.stringify(applyScroll)}`);
  const engineOptionId = `aoe-vehicle-system-${initialVehicleBlast.vehicleId}-${initialVehicleBlast.engineSystemId}`;
  const applyStateBeforeSelection = await evaluate(`(() => {
    const button = document.querySelector('[data-testid="aoe-apply"]');
    return button?.disabled === true || button?.getAttribute('aria-disabled') === 'true';
  })()`);
  assert.equal(applyStateBeforeSelection, true,
    'Apply should remain disabled until an additional vehicle system is selected');
  await tapVisibleControl(engineOptionId, 'Engine system choice for Apply');
  try {
    await waitFor(
      `(() => {
        const apply = document.querySelector('[data-testid="aoe-apply"]');
        return apply && apply.disabled !== true && apply.getAttribute('aria-disabled') !== 'true';
      })()`,
      'Engine selection to enable Apply',
      5_000,
    );
  } catch (error) {
    const selectionState = await evaluate(`(() => {
      const apply = document.querySelector('[data-testid="aoe-apply"]');
      const engine = document.querySelector('[data-testid="${engineOptionId}"]');
      return JSON.stringify({
        applyDisabled: apply?.disabled,
        applyAriaDisabled: apply?.getAttribute('aria-disabled'),
        applyText: apply?.innerText,
        engineChecked: engine?.getAttribute('aria-checked'),
        engineSelected: engine?.getAttribute('aria-selected'),
        engineBorder: engine?.style.borderColor,
        engineHtml: engine?.outerHTML,
      });
    })()`);
    throw new Error(`${error.message}; selection state ${selectionState}`);
  }
  await tapVisibleControl('aoe-apply', 'Apply control');
  await waitFor(
    `(() => {
      const state = JSON.parse(document.querySelector('[data-testid="vehicle-blast-browser-state"]').textContent);
      return state.applyCount === 1 && state.damage > 0
        && !!document.querySelector('[data-testid="aoe-summary-done"]');
    })()`,
    'the vehicle blast to apply once and show its result',
  );
  const appliedVehicleBlast = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-blast-browser-state"]').textContent`,
  ));
  assert.equal(appliedVehicleBlast.currentStructureHp,
    Math.max(0, appliedVehicleBlast.initialStructureHp - appliedVehicleBlast.damage),
    `Structure should receive one blast: ${JSON.stringify(appliedVehicleBlast)}`);
  assert.equal(appliedVehicleBlast.currentEngineHp,
    Math.max(0, appliedVehicleBlast.initialEngineHp - appliedVehicleBlast.damage),
    `The selected Engine should receive the same blast: ${JSON.stringify(appliedVehicleBlast)}`);
  assert.equal(appliedVehicleBlast.currentDriveHp, appliedVehicleBlast.initialDriveHp,
    `An unselected Drive should remain unchanged: ${JSON.stringify(appliedVehicleBlast)}`);
  assert.equal(appliedVehicleBlast.currentVehicleHp, appliedVehicleBlast.currentStructureHp,
    'Vehicle HP should follow Structure without applying the blast twice');
  assert.equal(appliedVehicleBlast.applyCount, 1, 'The blast should submit exactly once');
  await tapVisibleControl('aoe-summary-done', 'Done control');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-area-attack-popup-layer"]')
      && !!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`,
    'Done to close the AoE result while leaving the map open',
  );
  console.log(`AoE sheet stayed scrollable and interactive above the mobile combat map; Apply damaged Structure and Engine once (${appliedVehicleBlast.damage} damage), while Cancel and Done also worked.`);

  // Start a fresh short landscape page so the responsive hook sees the
  // landscape viewport on initial mount, as it does when a phone is rotated.
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 1, mobile: false,
  });
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await cdp('Page.navigate', { url: `${baseUrl}/combat-tool-panels-test?platform=web&selectVehicle=1` });
  await waitFor(`window.innerWidth === 844 && window.innerHeight === 390
    && !!document.querySelector('[data-testid="combat-hud-dock"]')`,
  'the combat visualizer in a fresh landscape browser viewport');
  await waitFor(
    `!!document.querySelector('[data-testid="multiplayer-status-pill"]')`,
    'the visualizer P2P button',
  );
  await click('multiplayer-status-pill');
  await waitFor(
    `!!document.querySelector('[data-testid="multiplayer-lobby"]')
      && !document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`,
    'the Multiplayer tab to open after the visualizer closes',
  );
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&selectVehicle=1`,
  });
  await waitFor(`window.innerWidth === 844 && window.innerHeight === 390
    && !!document.querySelector('[data-testid="combat-hud-dock"]')`,
  'the landscape combat visualizer after the Multiplayer navigation check');
  await click('combat-visualizer-toggle-3d');
  await waitFor(`(() => {
    const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
    return input && canvas && canvas.width > 0 && canvas.height > 0;
  })()`, 'the 3D board to finish rendering in landscape');
  const landscapeLayout = JSON.parse(await evaluate(`(() => {
    const rect = id => {
      const { left, right, top, bottom, width, height } =
        document.querySelector('[data-testid="' + id + '"]').getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const headerId = document.querySelector('[data-testid="combat-visualizer-header"]')
      ? 'combat-visualizer-header'
      : 'combat-visualizer-landscape-header-controls';
    return JSON.stringify({
      viewport: { width: window.innerWidth, height: window.innerHeight },
      header: rect(headerId),
      initiative: document.querySelector('[data-testid="combat-visualizer-initiative-strip"]')
        ? rect('combat-visualizer-initiative-strip')
        : { height: 0 },
      map: rect('combat-visualizer-map-viewport'),
      dock: rect('combat-hud-dock'),
    });
  })()`));
  assert.ok(landscapeLayout.header.height <= 44,
    `The landscape visualizer header should stay compact: ${JSON.stringify(landscapeLayout)}`);
  assert.ok(landscapeLayout.initiative.height <= 56,
    `The landscape initiative strip should stay compact: ${JSON.stringify(landscapeLayout)}`);
  assert.ok(landscapeLayout.map.height >= 180 && landscapeLayout.map.bottom >= landscapeLayout.viewport.height - 1,
    `The map should retain the lower screen area behind the floating HUD: ${JSON.stringify(landscapeLayout)}`);
  assert.ok(landscapeLayout.dock.left >= -1
    && landscapeLayout.dock.right < landscapeLayout.viewport.width * 0.8
    && landscapeLayout.dock.bottom >= landscapeLayout.viewport.height - 12,
  `The landscape combat controls should stay within a compact bottom area: ${JSON.stringify(landscapeLayout)}`);
  const landscapeGeometry = await stableGeometry();
  await click('combat-visualizer-tool-place');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    'the landscape Place panel to open',
  );
  assertGeometryNear(await stableGeometry(), landscapeGeometry, 'Landscape Place panel open');
  await click('combat-visualizer-tool-place');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    'the landscape Place panel to close',
  );
  await click('combat-visualizer-map-menu');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-map-panel"]')`,
    'the landscape Map settings panel to open',
  );
  assertGeometryNear(await stableGeometry(), landscapeGeometry, 'Landscape Map settings panel open');
  await click('combat-visualizer-map-menu');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: false,
  });
  await evaluate('localStorage.clear(); sessionStorage.clear();');
  await cdp('Page.navigate', { url: `${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1` });
  const mobileHudIds = [
    'combat-hud-dock',
    'combat-hud-log',
    'combat-hud-log-readout',
    'combat-hud-token-settings',
    'combat-hud-center-controls',
    'combat-hud-action-controls',
    'combat-hud-target',
    'combat-hud-move',
    'combat-hud-attack',
    'combat-hud-open-actions',
    'combat-hud-end-turn',
  ];
  let mobileHudJson;
  try {
    mobileHudJson = await waitFor(`(() => {
      const ids = ${JSON.stringify(mobileHudIds)};
      const dock = document.querySelector('[data-testid="combat-hud-dock"]')?.getBoundingClientRect();
      return window.innerWidth === 390 && window.innerHeight === 844
        && ids.every(id => document.querySelector('[data-testid="' + id + '"]'))
        && dock && dock.bottom >= window.innerHeight - 20 && dock.bottom <= window.innerHeight + 1;
    })() && (() => {
      const rect = id => {
        const { left, right, top, bottom, width, height } =
          document.querySelector('[data-testid="' + id + '"]').getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      return JSON.stringify({
        dock: rect('combat-hud-dock'),
        log: rect('combat-hud-log'),
        logReadout: rect('combat-hud-log-readout'),
        portrait: rect('combat-hud-token-settings'),
        center: rect('combat-hud-center-controls'),
        centerText: document.querySelector('[data-testid="combat-hud-center-controls"]').textContent,
        actions: rect('combat-hud-action-controls'),
        target: rect('combat-hud-target'),
        move: rect('combat-hud-move'),
        attack: rect('combat-hud-attack'),
        actionButton: rect('combat-hud-open-actions'),
        endTurn: rect('combat-hud-end-turn'),
        viewport: { width: window.innerWidth, height: window.innerHeight },
        viewportElement: {
          documentClientHeight: document.documentElement.clientHeight,
          documentScrollHeight: document.documentElement.scrollHeight,
          bodyClientHeight: document.body.clientHeight,
          bodyScrollHeight: document.body.scrollHeight,
          scrollY: window.scrollY,
          visualViewportHeight: window.visualViewport?.height ?? null,
          floatingHud: document.querySelector('[data-testid="combat-visualizer-floating-hud"]')?.getBoundingClientRect().toJSON() ?? null,
          modalAncestors: (() => {
            const result = [];
            for (let node = document.querySelector('[data-testid="combat-hud-dock"]')?.parentElement; node && result.length < 7; node = node.parentElement) {
              const box = node.getBoundingClientRect();
              result.push({ tag: node.tagName, testID: node.getAttribute('data-testid'), top: box.top, bottom: box.bottom, height: box.height, position: getComputedStyle(node).position });
            }
            return result;
          })(),
        },
      });
    })()`, 'the mobile combat HUD controls', 15_000);
  } catch (error) {
    const missing = await evaluate(`JSON.stringify({
      url: location.href,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      missing: ${JSON.stringify(mobileHudIds)}.filter(id => !document.querySelector('[data-testid="' + id + '"]')),
      body: document.body.innerText.slice(0, 900),
    })`);
    throw new Error(`${error.message}; mobile HUD snapshot ${missing}`);
  }
  const mobileHud = JSON.parse(mobileHudJson);
  const within = (inner, outer, label) => {
    assert.ok(inner.left >= outer.left - 1 && inner.right <= outer.right + 1
      && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1,
    `${label} should stay within its section: ${JSON.stringify({ inner, outer })}`);
  };
  assert.ok(mobileHud.log.right <= mobileHud.portrait.left + 1, 'The combat log and portrait should not overlap');
  assert.ok(mobileHud.log.height > mobileHud.log.width + 8,
    'The compact combat log should fill the available character-control height, not stay square');
  assert.ok(mobileHud.logReadout.height >= mobileHud.log.height - 18,
    'The scrollable log readout should use nearly all of the log panel height');
  assert.doesNotMatch(mobileHud.centerText, /AP REMAINING|AP AFTER MOVE|HP\s+\d+\/\d+/,
    'The selected mobile HUD should omit the AP bar and HP/AP readouts');
  assert.ok(mobileHud.dock.left <= 10
    && mobileHud.dock.width >= mobileHud.viewport.width - 24
    && mobileHud.dock.bottom >= mobileHud.viewport.height - 12
    && mobileHud.dock.bottom <= mobileHud.viewport.height + 1,
  `Portrait mode should keep the combat HUD full-width and anchored to the lower screen: ${JSON.stringify(mobileHud)}`);
  assert.ok(mobileHud.portrait.right <= mobileHud.center.left + 1, 'The portrait and center controls should not overlap');
  assert.ok(mobileHud.center.right <= mobileHud.actions.left + 1, 'The center controls and action buttons should not overlap');
  for (const id of ['target', 'move', 'attack', 'actionButton', 'endTurn']) {
    within(mobileHud[id], mobileHud.actions, `${id} button`);
  }
  assert.ok(mobileHud.target.right <= mobileHud.move.left + 1, 'Target and move buttons should not overlap');
  assert.ok(mobileHud.attack.right <= mobileHud.actionButton.left + 1, 'Attack and actions buttons should not overlap');
  assert.ok(mobileHud.target.bottom <= mobileHud.attack.top + 1, 'Action rows should not overlap');
  assert.ok(mobileHud.endTurn.top >= mobileHud.attack.bottom - 1, 'End-turn button should be separated from the action grid');
  await click('combat-initiative-tracker-open');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-initiative-tracker-popup"]')`
      + ` && !!document.querySelector('[data-testid="initiative-setup-begin"]')`,
    'the initiative setup panel on a phone-sized browser viewport',
    10_000,
  );
  const initiativeBounds = JSON.parse(await evaluate(`(() => {
    const rect = id => {
      const { top, bottom } = document.querySelector('[data-testid="' + id + '"]').getBoundingClientRect();
      return { top, bottom };
    };
    return JSON.stringify({
      trigger: rect('combat-initiative-tracker-open'),
      popup: rect('combat-initiative-tracker-popup')
    });
  })()`));
  assert.ok(
    initiativeBounds.popup.top >= initiativeBounds.trigger.bottom - 1,
    `The initiative overlay should leave its toggle visible: ${JSON.stringify(initiativeBounds)}`,
  );
  await click('combat-initiative-tracker-open');
  await waitFor(
    `!document.querySelector('[data-testid="combat-initiative-tracker-popup"]')`,
    'the phone-sized initiative tracker button to close its own overlay',
    10_000,
  );

  await evaluate(`window.dispatchEvent(new Event('combat-tool-panels-start-combat'))`);
  await waitFor(
    `document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent === 'browser-panel-character-0'`,
    'the browser fixture to start initiative for the targeting regression test',
  );
  const activeIdBeforeFocus = await evaluate(
    `document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent`,
  );
  const activeApBeforeFocus = await evaluate(
    `document.querySelector('[data-testid="combat-tool-panels-active-ap"]')?.textContent`,
  );
  await click('combat-initiative-entry-browser-panel-character-1');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent.includes('Browser Test Combatant 02')`,
    'the lower HUD to show a non-active combatant selected from the initiative tracker',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-attacker-id"]')?.textContent`),
    'browser-panel-vehicle',
    'Focusing another combatant must not replace the calculator attacker',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-defender-id"]')?.textContent`),
    '',
    'Focusing another combatant must not replace the calculator defender',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent`),
    activeIdBeforeFocus,
    'Focusing another combatant must not change initiative order',
  );

  await evaluate('window.confirm = () => false');
  await click('combat-hud-target');
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-visualizer-targeting-step"]')?.textContent`),
    '',
    'Canceling an out-of-turn target warning must not start target selection',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-attacker-id"]')?.textContent`),
    'browser-panel-vehicle',
    'Canceling an out-of-turn target warning must preserve calculator roles',
  );

  await evaluate('window.confirm = () => true');
  await click('combat-hud-target');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-targeting-step"]')?.textContent === 'defender'`,
    'confirmation to start target selection for the off-turn combatant',
  );
  await click('combat-initiative-entry-browser-panel-character-2');
  await waitFor(
    `document.querySelector('[data-testid="combat-tool-panels-attacker-id"]')?.textContent === 'browser-panel-character-1'`
      + ` && document.querySelector('[data-testid="combat-tool-panels-defender-id"]')?.textContent === 'browser-panel-character-2'`,
    'the target selection to assign the focused attacker and chosen defender',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent`),
    activeIdBeforeFocus,
    'Targeting an off-turn combatant must leave the active initiative entry unchanged',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-active-ap"]')?.textContent`),
    activeApBeforeFocus,
    'Targeting an off-turn combatant must leave the active character’s remaining AP untouched',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent.includes('Browser Test Combatant 02')`),
    true,
    'After target selection the HUD should return to the attacking combatant',
  );

  const ammoButtons = await evaluate(`(() => {
    const weapon = document.querySelector('[data-testid="combat-hud-weapon-browser-test-ammo-weapon"]');
    const controls = document.querySelector('[data-testid="combat-hud-reload-controls"]');
    const reload = document.querySelector('[data-testid="combat-hud-reload"]');
    const changeAmmo = document.querySelector('[data-testid="combat-hud-change-ammo"]');
    const actions = document.querySelector('[data-testid="combat-hud-action-controls"]');
    if (!weapon || !controls || !reload || !actions) return null;
    return {
      weapon: weapon.getBoundingClientRect().toJSON(),
      controls: controls.getBoundingClientRect().toJSON(),
      reload: reload.getBoundingClientRect().toJSON(),
      changeAmmoPresent: !!changeAmmo,
      actions: actions.getBoundingClientRect().toJSON(),
    };
  })()`);
  assert.ok(ammoButtons, 'The selected weapon should expose Reload controls');
  assert.equal(ammoButtons.changeAmmoPresent, false, 'The duplicate HUD Change Ammo button should be absent');
  assert.ok(
    ammoButtons.controls.left >= ammoButtons.weapon.right - 1
      && ammoButtons.reload.left >= ammoButtons.controls.left - 1
      && ammoButtons.reload.right <= ammoButtons.controls.right + 1,
    `Reload should fit beside the selected weapon: ${JSON.stringify(ammoButtons)}`,
  );
  assert.ok(
    ammoButtons.controls.right <= ammoButtons.actions.left + 1,
    `The Reload controls should fit before the right-side action panel: ${JSON.stringify(ammoButtons)}`,
  );

  // Check the other main tabs at the same short landscape browser size. This
  // catches route-level overflow and confirms the compact tab bar stays visible.
  // A 1.25 device scale at a proportionally smaller CSS viewport models browser
  // zoom while keeping the same physical screen size.
  const landscapeTabs = [
    { name: 'Combat', path: '/(tabs)', testID: 'landscape-screen-combat-calculator', heading: 'COMBAT CALCULATOR', actionID: 'open-combat-visualizer' },
    { name: 'Characters', path: '/characters', testID: 'landscape-screen-characters', heading: 'CHARACTERS', actionID: 'open-character-editor' },
    { name: 'Bestiary', path: '/bestiary', testID: 'landscape-screen-bestiary', heading: 'BESTIARY', actionID: 'open-custom-npc' },
    { name: 'Equipment', path: '/equipment', testID: 'landscape-screen-equipment', heading: 'EQUIPMENT', actionID: 'open-custom-weapon' },
    { name: 'Campaign', path: '/campaign', testID: 'landscape-screen-campaign', heading: 'CAMPAIGN', actionID: 'campaign-options-button' },
  ];
  const landscapeProfiles = [
    { physicalWidth: 667, physicalHeight: 390, zoom: 1 },
    { physicalWidth: 844, physicalHeight: 390, zoom: 1 },
    { physicalWidth: 667, physicalHeight: 390, zoom: 1.25 },
    { physicalWidth: 844, physicalHeight: 390, zoom: 1.25 },
  ];
  for (const profile of landscapeProfiles) {
    const width = Math.round(profile.physicalWidth / profile.zoom);
    const height = Math.round(profile.physicalHeight / profile.zoom);
    await cdp('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: profile.zoom, mobile: false,
    });
    await waitFor(
      `window.innerWidth === ${width} && window.innerHeight === ${height}`,
      `the ${profile.physicalWidth}px landscape viewport at ${profile.zoom}x zoom`,
    );
    for (const tab of landscapeTabs) {
      await evaluate('localStorage.clear(); sessionStorage.clear();');
      await cdp('Page.navigate', { url: `${baseUrl}${tab.path}?platform=web` });
      await waitFor(
        `window.innerWidth === ${width} && window.innerHeight === ${height}
          && !!document.querySelector('[data-testid="${tab.testID}"]')
          && !!document.querySelector('[data-testid="${tab.actionID}"]')`,
        `${tab.name} tab and primary action to render at ${profile.physicalWidth}px, ${profile.zoom}x`,
      );
      const tabLayout = JSON.parse(await evaluate(`(() => {
        const rect = element => {
          const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
          return { left, right, top, bottom, width, height };
        };
        const root = document.querySelector('[data-testid="${tab.testID}"]');
        const action = document.querySelector('[data-testid="${tab.actionID}"]');
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const tabList = tabs[0]?.closest('[role="tablist"]');
        const nav = tabList ? rect(tabList) : null;
        const tabBounds = tabs.map(rect);
        const actionRect = rect(action);
        const clippingAncestors = [];
        for (let node = action.parentElement; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
            clippingAncestors.push({ ...rect(node), overflowX: style.overflowX });
          }
        }
        const { left, right, top, bottom, width: rootWidth, height, } = rect(root);
        return JSON.stringify({
          viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
          root: { left, right, top, bottom, width: rootWidth, height, scrollWidth: root.scrollWidth, clientWidth: root.clientWidth },
          documentWidth: document.documentElement.scrollWidth,
          nav,
          tabBounds,
          action: actionRect,
          clippingAncestors,
          bodyText: document.body.innerText.slice(0, 800),
        });
      })()`));
      assert.ok(tabLayout.root.width > 0 && tabLayout.root.right <= width + 1 && tabLayout.root.left >= -1,
        `${tab.name} root should fit the ${profile.physicalWidth}px landscape viewport at ${profile.zoom}x: ${JSON.stringify(tabLayout)}`);
      assert.ok(tabLayout.root.scrollWidth <= tabLayout.root.clientWidth + 2,
        `${tab.name} should not overflow horizontally at ${profile.physicalWidth}px, ${profile.zoom}x: ${JSON.stringify(tabLayout)}`);
      assert.ok(tabLayout.documentWidth <= width + 2,
        `${tab.name} should not create document-level horizontal scrolling at ${profile.physicalWidth}px, ${profile.zoom}x: ${JSON.stringify(tabLayout)}`);
      assert.ok(Math.abs(tabLayout.viewport.dpr - profile.zoom) < 0.01,
        `${tab.name} should use the expected ${profile.zoom}x browser zoom scale: ${JSON.stringify(tabLayout.viewport)}`);
      assert.ok(tabLayout.bodyText.includes(tab.heading),
        `${tab.name} heading should render in landscape: ${JSON.stringify(tabLayout.bodyText)}`);
      assert.ok(tabLayout.action.width > 0 && tabLayout.action.height > 0
        && tabLayout.action.left >= -1 && tabLayout.action.right <= width + 1
        && tabLayout.action.top >= -1 && tabLayout.action.bottom <= height + 1,
      `${tab.name} primary action should remain visible: ${JSON.stringify(tabLayout)}`);
      for (const ancestor of tabLayout.clippingAncestors) {
        assert.ok(tabLayout.action.left >= ancestor.left - 1
          && tabLayout.action.right <= ancestor.right + 1
          && tabLayout.action.top >= ancestor.top - 1
          && tabLayout.action.bottom <= ancestor.bottom + 1,
        `${tab.name} primary action should not be clipped by its panel: ${JSON.stringify(tabLayout)}`);
      }
      assert.equal(tabLayout.tabBounds.length, 5,
        `Expected all five navigation tabs at ${profile.physicalWidth}px, ${profile.zoom}x: ${JSON.stringify(tabLayout)}`);
      for (const bounds of tabLayout.tabBounds) {
        assert.ok(bounds.width > 0 && bounds.height > 0
          && bounds.left >= -1 && bounds.right <= width + 1
          && bounds.top >= -1 && bounds.bottom <= height + 1,
        `Navigation labels should remain visible at ${profile.physicalWidth}px, ${profile.zoom}x: ${JSON.stringify(tabLayout)}`);
      }
      if (tabLayout.nav) {
        assert.ok(tabLayout.nav.height <= 60, `${tab.name} landscape tab bar should stay compact`);
      }
      console.log(`${tab.name} layout passed (${profile.physicalWidth}px screen, ${profile.zoom}x zoom; ${width}x${height} CSS px).`);
    }
  }

  const setFormLandscapeHeight = async height => {
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: 844, height, deviceScaleFactor: 1, mobile: false,
    });
    await waitFor(
      `window.innerWidth === 844 && window.innerHeight === ${height}`,
      `form-test viewport to become 844x${height}`,
    );
  };

  // Campaign Options has no text inputs of its own, so verify its settings
  // scroll and close control remain reachable in the keyboard-sized viewport.
  await click('campaign-options-button');
  await waitFor(
    `!!document.querySelector('[data-testid="campaign-options-modal"]')`,
    'Campaign Options to open',
  );
  await assertShortLandscapeDialogScrollable({
    name: 'Campaign Options',
    scrollId: 'campaign-options-scroll',
    closeId: 'campaign-options-close',
  });
  await click('campaign-options-close');
  await setFormLandscapeHeight(390);

  // Campaign Library's save form includes both Save and Cancel actions below
  // its text fields.
  await click('campaign-save-button');
  await waitFor(
    `!!document.querySelector('[data-testid="campaign-library-modal"]')`,
    'Campaign Library to open',
  );
  await click('save-current-campaign');
  await waitFor(
    `!!document.querySelector('[data-testid="new-campaign-name"]')`,
    'Campaign Library save form to open',
  );
  await assertShortLandscapeFormReachable({
    name: 'Campaign Library save form',
    inputId: 'new-campaign-name',
    scrollId: 'campaign-library-scroll',
    actionIds: ['confirm-save-campaign', 'cancel-save-campaign'],
    closeId: 'close-campaign-library',
  });
  await click('cancel-save-campaign');
  await click('close-campaign-library');
  await setFormLandscapeHeight(390);

  await cdp('Page.navigate', { url: `${baseUrl}/bestiary?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="open-custom-npc"]')`, 'Bestiary custom NPC control');
  await click('open-custom-npc');
  await assertShortLandscapeFormReachable({
    name: 'Custom NPC form',
    inputId: 'custom-npc-name',
    scrollId: 'custom-npc-scroll',
    actionIds: ['custom-npc-save'],
    closeId: 'custom-npc-close',
  });
  await click('custom-npc-close');
  await setFormLandscapeHeight(390);

  await cdp('Page.navigate', { url: `${baseUrl}/characters?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="open-character-editor"]')`, 'Characters new-character control');
  await click('open-character-editor');
  await assertShortLandscapeFormReachable({
    name: 'Character editor',
    inputId: 'character-name-input',
    scrollId: 'character-editor-scroll',
    actionIds: ['character-save'],
    closeId: 'character-editor-close',
  });
  await click('character-editor-close');
  await setFormLandscapeHeight(390);

  await cdp('Page.navigate', { url: `${baseUrl}/equipment?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="open-custom-weapon"]')`, 'Equipment custom weapon control');
  await click('open-custom-weapon');
  await assertShortLandscapeFormReachable({
    name: 'Custom weapon form',
    inputId: 'custom-weapon-name',
    scrollId: 'custom-weapon-scroll',
    actionIds: ['custom-weapon-save'],
    closeId: 'custom-weapon-modal-close',
  });
  await click('custom-weapon-modal-close');
  await setFormLandscapeHeight(390);

  await click('equipment-tab-armor');
  await click('open-custom-armor');
  await assertShortLandscapeFormReachable({
    name: 'Custom armor form',
    inputId: 'custom-armor-name',
    scrollId: 'custom-armor-scroll',
    actionIds: ['custom-armor-save'],
    closeId: 'custom-armor-close',
  });
  await click('custom-armor-close');

  // Ensure the landscape-only scroll sizing is removed in portrait mode.
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/characters?platform=web` });
  await waitFor(
    `window.innerWidth === 390 && window.innerHeight === 844
      && !!document.querySelector('[data-testid="open-character-editor"]')`,
    'the Characters tab to return to portrait dimensions',
  );
  await click('open-character-editor');
  await delay(350);
  const portraitEditorBounds = await evaluate(`(() => {
    const bounds = testId => {
      const rect = document.querySelector('[data-testid="' + testId + '"]').getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height };
    };
    return {
      close: bounds('character-editor-close'),
      save: bounds('character-save'),
      viewportHeight: window.innerHeight,
    };
  })()`);
  for (const control of ['close', 'save']) {
    assert.ok(portraitEditorBounds[control].height > 0
      && portraitEditorBounds[control].top >= -1
      && portraitEditorBounds[control].bottom <= portraitEditorBounds.viewportHeight + 1,
    `Portrait character editing should keep ${control} visible: ${JSON.stringify(portraitEditorBounds)}`);
  }
  await click('character-editor-close');

  console.log(`Mobile combat HUD bounds: ${JSON.stringify(mobileHud)}`);
  console.log('Browser forms passed: Campaign Options, Campaign Library, custom NPC, character, and equipment editors remain reachable after a keyboard-sized landscape resize; portrait sizing remains unchanged.');
  console.log('Browser combat interaction passed: camera gestures, portrait and landscape HUD layouts, landscape tab bounds, tool panels, off-turn focus, and unchanged initiative/AP.');
} catch (error) {
  failWithServerOutput(error);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
