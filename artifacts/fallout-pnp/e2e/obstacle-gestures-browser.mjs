import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.OBSTACLE_GESTURES_TEST_PORT ?? 8093);
const baseUrl = process.env.OBSTACLE_GESTURES_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-obstacle-gestures-'));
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
      const response = await fetch(`${baseUrl}/obstacle-gestures-test?platform=web`);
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
  return JSON.parse(await evaluate(
    `document.querySelector('[data-testid="obstacle-gestures-camera-pose"]').textContent`,
  ));
}

async function boardState() {
  return JSON.parse(await evaluate(
    `document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent`,
  ));
}

async function savedMapState() {
  return JSON.parse(await evaluate(
    `document.querySelector('[data-testid="obstacle-gestures-map-state"]').textContent`,
  ));
}

async function rect(selector) {
  return evaluate(`(() => {
    const element = document.querySelector('[data-testid="${selector}"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
}

async function boardRect() {
  const value = await rect('tactical-3d-board-input');
  assert.ok(value && value.width > 0 && value.height > 0, 'Expected the rendered 3D board input');
  return value;
}

async function board2DRect() {
  const value = await rect('tactical-2d-board-input');
  assert.ok(value && value.width > 0 && value.height > 0, 'Expected the rendered 2D board input');
  return value;
}

async function board2DTransform() {
  const transform = await evaluate(
    `document.querySelector('[data-testid="tactical-board-camera-transform"]')?.getAttribute('transform')`,
  );
  const match = transform?.match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)\s*scale\(([-\d.]+)\)/);
  assert.ok(match, `Expected the 2D camera transform; received ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) };
}

function assertChanged(actual, before, keys, description) {
  assert.ok(keys.some(key => Math.abs(actual[key] - before[key]) > 1e-8),
    `${description}: expected a camera change; before ${JSON.stringify(before)}, after ${JSON.stringify(actual)}`);
}

function assertNoIntersection(a, b, description) {
  assert.ok(a && b, `${description}: expected both controls to be visible`);
  const overlaps = a.left < b.left + b.width && a.left + a.width > b.left
    && a.top < b.top + b.height && a.top + a.height > b.top;
  assert.equal(overlaps, false, `${description}: the floating panel covers a camera control`);
}

async function drag(dx = 58, dy = 34, yRatio = 0.72) {
  const bounds = await boardRect();
  const phone = await evaluate('window.innerWidth < 560');
  const x = bounds.left + bounds.width * (phone ? 0.9 : 0.22);
  const y = bounds.top + bounds.height * (phone ? 0.82 : 0.84);
  if (phone) { dx = 18; dy = 20; }
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
}

async function tap(x, y) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
}

async function tap3DCell(cell) {
  const point = await projectBoardCell(cell);
  await tap(point.x, point.y);
}

async function wheel(deltaY = -120) {
  const bounds = await boardRect();
  const phone = await evaluate('window.innerWidth < 560');
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: bounds.left + bounds.width * (phone ? 0.9 : 0.22),
    y: bounds.top + bounds.height * (phone ? 0.82 : 0.84),
    deltaY,
    deltaX: 0,
  });
  await delay(150);
}

async function pinch(startDistance = 72, endDistance = 132) {
  const bounds = await boardRect();
  const phone = await evaluate('window.innerWidth < 560');
  const midpoint = {
    x: bounds.left + bounds.width * (phone ? 0.85 : 0.22),
    y: bounds.top + bounds.height * (phone ? 0.82 : 0.84),
  };
  if (phone) { startDistance = 40; endDistance = 64; }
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
  await delay(180);
}

async function projectBoardCell(cell) {
  const bounds = await boardRect();
  const cameraPose = await pose();
  const target = { x: cameraPose.x, y: 0, z: cameraPose.z };
  const world = { x: cell.q + cell.r / 2, y: 0, z: cell.r * Math.sqrt(3) / 2 };
  const horizontal = cameraPose.distance * Math.cos(cameraPose.phi);
  const camera = {
    x: cameraPose.x + horizontal * Math.sin(cameraPose.theta),
    y: cameraPose.distance * Math.sin(cameraPose.phi),
    z: cameraPose.z + horizontal * Math.cos(cameraPose.theta),
  };
  const normalize = vector => {
    const length = Math.hypot(vector.x, vector.y, vector.z);
    return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
  };
  const forward = normalize({ x: target.x - camera.x, y: target.y - camera.y, z: target.z - camera.z });
  const right = normalize({ x: -forward.z, y: 0, z: forward.x });
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const offset = { x: world.x - camera.x, y: world.y - camera.y, z: world.z - camera.z };
  const depth = offset.x * forward.x + offset.y * forward.y + offset.z * forward.z;
  assert.ok(depth > 0, `Board cell ${cell.q},${cell.r} must be in front of the camera`);
  const tangent = Math.tan(21 * Math.PI / 180);
  const ndcX = (offset.x * right.x + offset.y * right.y + offset.z * right.z)
    / (depth * tangent * bounds.width / bounds.height);
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  return {
    x: bounds.left + (ndcX + 1) * bounds.width / 2,
    y: bounds.top + (1 - ndcY) * bounds.height / 2,
  };
}

async function tapUncoveredCell(candidates, label) {
  const bounds = await boardRect();
  const blockers = [];
  for (const selector of [
    'combat-visualizer-tool-panel',
    'obstacle-editor-popup',
    'combat-visualizer-camera-pan',
    'combat-visualizer-camera-orbit',
  ]) {
    const blocker = await rect(selector);
    if (blocker) blockers.push(blocker);
  }
  for (const cell of candidates) {
    const point = await projectBoardCell(cell);
    const inBoard = point.x >= bounds.left && point.x <= bounds.left + bounds.width
      && point.y >= bounds.top && point.y <= bounds.top + bounds.height;
    const covered = blockers.some(blocker => point.x >= blocker.left && point.x <= blocker.left + blocker.width
      && point.y >= blocker.top && point.y <= blocker.top + blocker.height);
    if (inBoard && !covered) {
      await tap(point.x, point.y);
      return cell;
    }
  }
  throw new Error(`${label}: no visible test hex was available outside the floating panels; tested ${JSON.stringify(candidates)}`);
}

async function tapUncoveredMapPoint() {
  const bounds = await boardRect();
  const phone = await evaluate('window.innerWidth < 560');
  const x = bounds.left + bounds.width * (phone ? 0.9 : 0.22);
  const y = bounds.top + bounds.height * (phone ? 0.82 : 0.84);
  await tap(x, y);
}

async function tapUncovered2DMapPoint(yRatio) {
  const bounds = await board2DRect();
  const phone = await evaluate('window.innerWidth < 560');
  const x = bounds.left + bounds.width * (phone ? 0.9 : 0.5);
  const y = bounds.top + bounds.height * yRatio;
  await tap(x, y);
}

async function tapAdjacent2DCell(obstacle, label) {
  const bounds = await board2DRect();
  const transform = await board2DTransform();
  const occupied = new Set((obstacle.occupiedCells ?? [{ q: 0, r: 0 }])
    .map(cell => `${obstacle.q + cell.q},${obstacle.r + cell.r}`));
  const candidates = [
    { q: obstacle.q + 1, r: obstacle.r },
    { q: obstacle.q - 1, r: obstacle.r },
    { q: obstacle.q, r: obstacle.r + 1 },
    { q: obstacle.q, r: obstacle.r - 1 },
    { q: obstacle.q + 1, r: obstacle.r - 1 },
    { q: obstacle.q - 1, r: obstacle.r + 1 },
  ];
  const blockers = [];
  for (const selector of ['combat-visualizer-tool-panel', 'obstacle-editor-popup']) {
    const blocker = await rect(selector);
    if (blocker) blockers.push(blocker);
  }
  for (const cell of candidates) {
    if (occupied.has(`${cell.q},${cell.r}`)) continue;
    const worldX = (cell.q + cell.r / 2) * 32;
    const worldY = cell.r * Math.sqrt(3) / 2 * 32;
    const point = {
      x: bounds.left + transform.x + worldX * transform.scale,
      y: bounds.top + transform.y + worldY * transform.scale,
    };
    const inBoard = point.x >= bounds.left && point.x <= bounds.left + bounds.width
      && point.y >= bounds.top && point.y <= bounds.top + bounds.height;
    const covered = blockers.some(blocker => point.x >= blocker.left && point.x <= blocker.left + blocker.width
      && point.y >= blocker.top && point.y <= blocker.top + blocker.height);
    if (inBoard && !covered) {
      await tap(point.x, point.y);
      return cell;
    }
  }
  throw new Error(`${label}: no visible neighboring hex was available outside the floating panels`);
}

async function dragOn2DBoard() {
  const bounds = await board2DRect();
  const phone = await evaluate('window.innerWidth < 560');
  const x = bounds.left + bounds.width * (phone ? 0.9 : 0.5);
  const y = bounds.top + bounds.height * (phone ? 0.82 : 0.82);
  const dx = phone ? 18 : 58;
  const dy = phone ? 20 : 34;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
}

async function wheelOn2DBoard() {
  const bounds = await board2DRect();
  const phone = await evaluate('window.innerWidth < 560');
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: bounds.left + bounds.width * (phone ? 0.9 : 0.5),
    y: bounds.top + bounds.height * (phone ? 0.82 : 0.82),
    deltaY: -120,
    deltaX: 0,
  });
  await delay(150);
}

async function pinchOn2DBoard() {
  const bounds = await board2DRect();
  const phone = await evaluate('window.innerWidth < 560');
  const midpoint = {
    x: bounds.left + bounds.width * (phone ? 0.85 : 0.5),
    y: bounds.top + bounds.height * (phone ? 0.82 : 0.82),
  };
  const startDistance = phone ? 40 : 72;
  const endDistance = phone ? 64 : 132;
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
  await delay(180);
}

async function assert2DGesturesRemainActive(label) {
  let before = await board2DTransform();
  await dragOn2DBoard();
  let after = await board2DTransform();
  assertChanged(after, before, ['x', 'y'], `${label}: 2D pan drag`);

  before = after;
  await wheelOn2DBoard();
  after = await board2DTransform();
  assertChanged(after, before, ['scale'], `${label}: 2D mouse-wheel zoom`);

  before = after;
  await pinchOn2DBoard();
  after = await board2DTransform();
  assertChanged(after, before, ['scale'], `${label}: 2D pinch zoom`);
}

async function assertGesturesRemainActive(label) {
  let activeStyle = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="combat-visualizer-camera-pan"]');
    return { backgroundColor: getComputedStyle(element).backgroundColor, borderColor: getComputedStyle(element).borderColor };
  })()`);
  await click('combat-visualizer-camera-pan');
  await waitFor(
    `(() => {
      const element = document.querySelector('[data-testid="combat-visualizer-camera-pan"]');
      const style = { backgroundColor: getComputedStyle(element).backgroundColor, borderColor: getComputedStyle(element).borderColor };
      return style.backgroundColor !== ${JSON.stringify(activeStyle.backgroundColor)}
        || style.borderColor !== ${JSON.stringify(activeStyle.borderColor)};
    })()`,
    `${label}: pan mode to become active`,
  );
  await delay(60);
  let before = await pose();
  await drag();
  let after = await pose();
  assertChanged(after, before, ['x', 'z'], `${label}: pan drag`);

  activeStyle = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="combat-visualizer-camera-orbit"]');
    return { backgroundColor: getComputedStyle(element).backgroundColor, borderColor: getComputedStyle(element).borderColor };
  })()`);
  await click('combat-visualizer-camera-orbit');
  await waitFor(
    `(() => {
      const element = document.querySelector('[data-testid="combat-visualizer-camera-orbit"]');
      const style = { backgroundColor: getComputedStyle(element).backgroundColor, borderColor: getComputedStyle(element).borderColor };
      return style.backgroundColor !== ${JSON.stringify(activeStyle.backgroundColor)}
        || style.borderColor !== ${JSON.stringify(activeStyle.borderColor)};
    })()`,
    `${label}: orbit mode to become active`,
  );
  await delay(60);
  before = after;
  await drag(-44, 38);
  after = await pose();
  assertChanged(after, before, ['theta', 'phi'], `${label}: orbit drag`);

  before = after;
  await wheel(-120);
  after = await pose();
  assertChanged(after, before, ['distance'], `${label}: mouse-wheel zoom`);

  before = after;
  await pinch();
  after = await pose();
  assertChanged(after, before, ['distance'], `${label}: pinch zoom`);
}

async function assertEditorDoesNotCoverCameraControls() {
  const editor = await rect('obstacle-editor-popup');
  assertNoIntersection(editor, await rect('combat-visualizer-camera-pan'), 'Obstacle editor vs pan');
  assertNoIntersection(editor, await rect('combat-visualizer-camera-orbit'), 'Obstacle editor vs orbit');
}

async function runViewport(width, height, label) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await cdp('Page.navigate', { url: `${baseUrl}/obstacle-gestures-test?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="obstacle-gestures-board-state"]')`
      + ` && !!document.querySelector('[data-testid="combat-visualizer-toggle-3d"]')`,
    `${label}: obstacle test board to load`,
  );
  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `(() => {
      const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
      const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
      const value = document.querySelector('[data-testid="obstacle-gestures-camera-pose"]')?.textContent;
      return input && canvas && canvas.width > 0 && canvas.height > 0 && value && value !== 'Waiting for camera';
    })()`,
    `${label}: 3D board to initialize`,
  );

  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: obstacle placement panel to open`);
  const panel = await rect('combat-visualizer-tool-panel');
  assertNoIntersection(panel, await rect('combat-visualizer-camera-pan'), `${label}: obstacle panel vs pan`);
  assertNoIntersection(panel, await rect('combat-visualizer-camera-orbit'), `${label}: obstacle panel vs orbit`);

  await click('obstacle-place-browser-gesture-obstacle');
  await waitFor(
    `document.body.innerText.includes('Tap a map hex to place Browser Gesture Obstacle')`,
    `${label}: obstacle placement mode to start`,
  );
  const initialCount = (await boardState()).obstacles.length;
  await assertGesturesRemainActive(`${label}: placement panel active`);
  assert.equal((await boardState()).obstacles.length, initialCount,
    `${label}: dragging or zooming in placement mode must not place an obstacle`);

  const placementCell = await tapUncoveredCell([
    { q: 42, r: 26 }, { q: 38, r: 26 }, { q: 44, r: 24 }, { q: 36, r: 24 },
  ], `${label}: placement`);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent).obstacles.length === ${initialCount + 1}`,
    `${label}: a tap in placement mode to add one obstacle`,
  );
  let state = await boardState();
  let placed = state.obstacles.find(obstacle => obstacle.id !== 'browser-gesture-existing-obstacle');
  assert.ok(placed && placed.q === placementCell.q && placed.r === placementCell.r,
    `${label}: the obstacle should be placed at the tapped hex`);
  await waitFor(`!!document.querySelector('[data-testid="obstacle-editor-title"]')`,
    `${label}: the newly placed obstacle editor to open`);
  assert.equal(await evaluate(`document.querySelector('[data-testid="obstacle-editor-title"]').textContent.trim()`),
    'EDIT BROWSER GESTURE OBSTACLE', `${label}: the new placement should be selected for editing`);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="obstacle-editor-open"]')`), false,
    `${label}: the placement panel must not contain an editor-opening button`);
  await click('obstacle-editor-close');
  await waitFor(`!document.querySelector('[data-testid="obstacle-editor-popup"]')`,
    `${label}: closing the editor to dismiss it`);
  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: the obstacle placement panel to close`);

  const existingObstacle = state.obstacles.find(obstacle => obstacle.id === 'browser-gesture-existing-obstacle');
  assert.ok(existingObstacle);
  await tap3DCell(existingObstacle);
  await waitFor(
    `document.querySelector('[data-testid="obstacle-editor-title"]')?.textContent.trim() === 'EDIT EXISTING BROWSER OBSTACLE'`,
    `${label}: selecting an existing placed obstacle to open its editor`,
  );
  await click('obstacle-editor-close');
  await waitFor(`!document.querySelector('[data-testid="obstacle-editor-popup"]')`,
    `${label}: closing the selected obstacle editor`);

  const emptyMapCandidates = [
    { q: placed.q + 5, r: placed.r + 5 },
    { q: placed.q - 5, r: placed.r + 5 },
    { q: placed.q + 5, r: placed.r - 5 },
    { q: placed.q - 5, r: placed.r - 5 },
  ];
  await tapUncoveredCell(emptyMapCandidates, `${label}: empty map dismissal`);
  await waitFor(`!document.querySelector('[data-testid="obstacle-editor-popup"]')`,
    `${label}: tapping empty map space to dismiss the editor`);

  await tap3DCell(placed);
  await waitFor(
    `document.querySelector('[data-testid="obstacle-editor-title"]')?.textContent.trim() === 'EDIT BROWSER GESTURE OBSTACLE'`,
    `${label}: selecting a different obstacle to switch editor targets`,
  );
  await click('obstacle-rule-blocks-movement');
  await click('obstacle-width-plus');
  await click('obstacle-display-height-plus');
  await waitFor(
    `(() => {
      const obstacle = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)
        .obstacles.find(item => item.id === ${JSON.stringify(placed.id)});
      return obstacle?.blocksMovement === true && obstacle.width === 2 && obstacle.extrusionHeight > 0;
    })()`,
    `${label}: rule, artwork size, and display-height edits to update the obstacle`,
  );
  await click('obstacle-footprint-edit-toggle');
  await waitFor(`document.body.innerText.includes('Tap map hexes to add or remove affected cells')`,
    `${label}: affected-cell editing to start from the selected obstacle`);
  const beforeSelectedFootprint = (await boardState()).obstacles.find(item => item.id === placed.id);
  const beforeCellCount = beforeSelectedFootprint.occupiedCells?.length ?? 1;
  await tapUncoveredMapPoint();
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
      + `.obstacles.find(item => item.id === ${JSON.stringify(placed.id)}).occupiedCells.length === ${beforeCellCount + 1}`,
    `${label}: affected-cell edits to update the selected obstacle`,
  );
  await click('obstacle-footprint-edit-toggle');
  const editedBoard = await boardState();
  assert.deepEqual(await savedMapState(), editedBoard,
    `${label}: rule, size, affected cells, and display height must persist with the active map`);
  await click('obstacle-editor-close');
  await waitFor(`!document.querySelector('[data-testid="obstacle-editor-popup"]')`,
    `${label}: edited obstacle editor to close`);
  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: obstacle panel to reopen for the remaining gesture checks`);
  await tap3DCell(placed);
  await waitFor(
    `document.querySelector('[data-testid="obstacle-editor-title"]')?.textContent.trim() === 'EDIT BROWSER GESTURE OBSTACLE'`,
    `${label}: the edited obstacle to reopen for move checks`,
  );
  await assertEditorDoesNotCoverCameraControls();

  await click('obstacle-move-start');
  await waitFor(
    `!!document.querySelector('[data-testid="obstacle-move-cancel"]')`,
    `${label}: move mode to start`,
  );
  await assertEditorDoesNotCoverCameraControls();
  await assertGesturesRemainActive(`${label}: move mode active`);
  state = await boardState();
  placed = state.obstacles.find(obstacle => obstacle.id === placed.id);
  assert.ok(placed && placed.q === placementCell.q && placed.r === placementCell.r,
    `${label}: camera drags must not move the obstacle`);
  const beforeMove = { q: placed.q, r: placed.r };
  await tapUncoveredMapPoint();
  await waitFor(
    `(() => {
      const obstacle = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)
        .obstacles.find(item => item.id === ${JSON.stringify(placed.id)});
      return obstacle && (obstacle.q !== ${beforeMove.q} || obstacle.r !== ${beforeMove.r});
    })()`,
    `${label}: a destination tap in move mode to move the obstacle`,
  );
  state = await boardState();
  placed = state.obstacles.find(obstacle => obstacle.id === placed.id);

  await click('obstacle-footprint-edit-toggle');
  await waitFor(
    `document.body.innerText.includes('Tap map hexes to add or remove affected cells')`,
    `${label}: affected-hex editing to start`,
  );
  await assertEditorDoesNotCoverCameraControls();
  const beforeFootprint = await boardState();
  const editedBefore = beforeFootprint.obstacles.find(item => item.id === placed.id).occupiedCells.length;
  await assertGesturesRemainActive(`${label}: affected-hex editing active`);
  state = await boardState();
  const unchangedAfterGestures = state.obstacles.find(item => item.id === placed.id).occupiedCells.length;
  assert.equal(unchangedAfterGestures, editedBefore,
    `${label}: camera gestures must not change affected hexes`);
  await tapUncoveredMapPoint();
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
      + `.obstacles.find(item => item.id === ${JSON.stringify(placed.id)}).occupiedCells.length === ${editedBefore + 1}`,
    `${label}: a tap in affected-hex mode to add one affected cell`,
  );
  console.log(`${label}: placement, move, affected-hex edit, pan, orbit, pinch, and wheel zoom passed`);

  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `!!document.querySelector('[data-testid="tactical-2d-board-input"]')`
      + ` && !!document.querySelector('[data-testid="tactical-board-camera-transform"]')`,
    `${label}: 2D board to initialize`,
  );

  await click('obstacle-place-browser-gesture-obstacle');
  await waitFor(
    `document.body.innerText.includes('Tap a map hex to place Browser Gesture Obstacle')`,
    `${label}: 2D obstacle placement mode to start`,
  );
  const before2DPlacement = (await boardState()).obstacles.length;
  await assert2DGesturesRemainActive(`${label}: 2D placement mode active`);
  assert.equal((await boardState()).obstacles.length, before2DPlacement,
    `${label}: 2D camera gestures must not place an obstacle`);
  await tapUncovered2DMapPoint(label === 'Phone-sized' ? 0.82 : 0.82);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent).obstacles.length === ${before2DPlacement + 1}`,
    `${label}: 2D tap to place one obstacle`,
  );
  state = await boardState();
  placed = state.obstacles.at(-1);

  await click('obstacle-move-start');
  await waitFor(`!!document.querySelector('[data-testid="obstacle-move-cancel"]')`,
    `${label}: 2D obstacle move mode to start`);
  await assert2DGesturesRemainActive(`${label}: 2D move mode active`);
  const before2DMove = await boardState();
  const placedBefore2DMove = before2DMove.obstacles.find(item => item.id === placed.id);
  assert.deepEqual(
    { q: placedBefore2DMove.q, r: placedBefore2DMove.r },
    { q: placed.q, r: placed.r },
    `${label}: 2D camera drags must not move the obstacle`,
  );
  await tapUncovered2DMapPoint(0.66);
  await waitFor(
    `(() => {
      const obstacle = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)
        .obstacles.find(item => item.id === ${JSON.stringify(placed.id)});
      return obstacle && (obstacle.q !== ${placed.q} || obstacle.r !== ${placed.r});
    })()`,
    `${label}: 2D tap to move the obstacle`,
  );

  await click('obstacle-footprint-edit-toggle');
  await waitFor(`document.body.innerText.includes('Tap map hexes to add or remove affected cells')`,
    `${label}: 2D affected-hex editing to start`);
  const before2DEdit = await boardState();
  const editObstacle = before2DEdit.obstacles.find(item => item.id === placed.id);
  const affectedCount = editObstacle.occupiedCells.length;
  await assert2DGesturesRemainActive(`${label}: 2D affected-hex mode active`);
  const after2DGestures = await boardState();
  assert.equal(after2DGestures.obstacles.find(item => item.id === placed.id).occupiedCells.length,
    affectedCount, `${label}: 2D camera gestures must not change affected hexes`);
  await tapAdjacent2DCell(after2DGestures.obstacles.find(item => item.id === placed.id), `${label}: 2D affected-hex edit`);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
      + `.obstacles.find(item => item.id === ${JSON.stringify(placed.id)}).occupiedCells.length === ${affectedCount + 1}`,
    `${label}: 2D tap to add an affected hex`,
  );
  await click('obstacle-delete-instance');
  await waitFor(
    `!JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
      + `.obstacles.some(item => item.id === ${JSON.stringify(placed.id)})`,
    `${label}: deleting the selected obstacle`,
  );
  await waitFor(`!document.querySelector('[data-testid="obstacle-editor-popup"]')`,
    `${label}: deleting an obstacle to close its editor`);
  assert.deepEqual(await savedMapState(), await boardState(),
    `${label}: obstacle deletion must persist with the active map`);
  console.log(`${label}: 2D placement, move, affected-hex edit, delete, pan, pinch, and wheel zoom passed`);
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
  if (!process.env.OBSTACLE_GESTURES_TEST_BASE_URL) {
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

  await runViewport(1280, 900, 'Desktop');
  await runViewport(390, 844, 'Phone-sized');
  console.log('Responsive obstacle gesture checks passed.');
} catch (error) {
  failWithServerOutput(error);
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
