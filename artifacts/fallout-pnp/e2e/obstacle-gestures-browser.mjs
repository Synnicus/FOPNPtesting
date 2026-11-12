import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
    if (typeof button.click === 'function') button.click();
    else button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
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

async function campaignState() {
  return JSON.parse(await evaluate(
    `document.querySelector('[data-testid="obstacle-gestures-campaign-state"]').textContent`,
  ));
}

async function storedCampaignState() {
  return evaluate(`new Promise((resolve, reject) => {
    const open = indexedDB.open('fallout-pnp-campaigns', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const request = database.transaction('snapshots', 'readonly')
        .objectStore('snapshots').get('@fallout_pnp_v4');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        try { resolve(JSON.parse(request.result)); } catch (error) { reject(error); }
        database.close();
      };
    };
  })`);
}

async function libraryState() {
  return JSON.parse(await evaluate(
    `document.querySelector('[data-testid="obstacle-gestures-library-state"]').textContent`,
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

async function isPhoneViewport() {
  return evaluate(
    'window.innerWidth < 560 || (window.innerWidth > window.innerHeight'
      + ' && window.innerHeight <= 700 && window.innerWidth <= 1200)',
  );
}

async function screenshotHash(selector) {
  const bounds = await rect(selector);
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0, `Expected ${selector} to be visible`);
  const screenshot = await cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height, scale: 1 },
  });
  return createHash('sha256').update(Buffer.from(screenshot.data, 'base64')).digest('hex');
}

async function dragIn(selector, dx = 56, dy = 34) {
  const bounds = await rect(selector);
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0, `Expected ${selector} to receive camera input`);
  const x = bounds.left + bounds.width * 0.55;
  const y = bounds.top + bounds.height * 0.55;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(250);
}

async function wheelIn(selector, deltaY = -120) {
  const bounds = await rect(selector);
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0, `Expected ${selector} to receive zoom input`);
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: bounds.left + bounds.width * 0.55,
    y: bounds.top + bounds.height * 0.55,
    deltaY,
    deltaX: 0,
  });
  await delay(250);
}

async function isDisabled(testID) {
  return evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    return !element || element.disabled === true || element.getAttribute('aria-disabled') === 'true';
  })()`);
}

async function footprintCellState(q, r) {
  return evaluate(`(() => {
    const cell = document.querySelector('[data-testid="obstacle-default-cell-${q}-${r}"]');
    if (!cell) return null;
    const bounds = cell.getBBox();
    return {
      label: cell.getAttribute('aria-label'),
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
      size: bounds.width,
    };
  })()`);
}

async function verifyObstacleDefaults(testID, itemId, label, grid) {
  await click(testID);
  await waitFor(
    `!!document.querySelector('[data-testid="obstacle-library-item-editor"]')`
      + ` && !!document.querySelector('[data-testid="obstacle-library-3d-preview"] canvas')`,
    `${label}: settings to open with a rendered 3D preview`,
  );
  const preview = 'obstacle-library-3d-preview';
  const canvas = 'obstacle-library-3d-preview';
  const canvasSize = await evaluate(`(() => {
    const node = document.querySelector('[data-testid="${preview}"] canvas');
    return node ? { width: node.width, height: node.height } : null;
  })()`);
  assert.ok(canvasSize && canvasSize.width > 0 && canvasSize.height > 0,
    `${label}: the preview WebGL canvas should be initialized`);
  const gridLabel = grid === 'square' ? 'AFFECTED CELLS' : 'AFFECTED HEXES';
  assert.ok(await evaluate(
    `document.querySelector('[data-testid="obstacle-library-item-editor"]').innerText.includes(${JSON.stringify(gridLabel)})`,
  ), `${label}: settings should use the ${grid} grid`);

  let beforeImage = await screenshotHash(preview);
  await dragIn(canvas);
  let afterImage = await screenshotHash(preview);
  assert.notEqual(afterImage, beforeImage, `${label}: dragging should orbit the 3D preview`);
  beforeImage = afterImage;
  await wheelIn(canvas);
  afterImage = await screenshotHash(preview);
  assert.notEqual(afterImage, beforeImage, `${label}: mouse wheel should zoom the 3D preview`);

  await click('obstacle-default-cell-reset');
  assert.equal((await footprintCellState(0, 0))?.label,
    `${grid === 'square' ? 'Cell' : 'Hex'} 0, 0, affected`,
    `${label}: the anchor should be the only initially affected cell`);
  const addedCell = { q: 1, r: 2 };
  const removableCell = { q: -2, r: 1 };
  const anchorGeometry = await footprintCellState(0, 0);
  const addedGeometry = await footprintCellState(addedCell.q, addedCell.r);
  assert.ok(anchorGeometry && addedGeometry, `${label}: preview cells should exist for the selected coordinates`);
  if (grid === 'square') {
    assert.ok(Math.abs(addedGeometry.x - anchorGeometry.x - anchorGeometry.size) < 1,
      `${label}: square-grid q should move horizontally by one cell`);
    assert.ok(Math.abs(addedGeometry.y - anchorGeometry.y - 2 * anchorGeometry.size) < 1,
      `${label}: square-grid r should move vertically by two cells`);
  }
  await click(`obstacle-default-cell-${addedCell.q}-${addedCell.r}`);
  await waitFor(
    `document.querySelector('[data-testid="obstacle-library-item-editor"]').innerText.includes(${JSON.stringify(
      grid === 'square' ? '2 affected cells' : '2 affected hexes',
    )})`,
    `${label}: footprint editing to add an affected cell`,
  );
  assert.equal((await footprintCellState(addedCell.q, addedCell.r))?.label,
    `${grid === 'square' ? 'Cell' : 'Hex'} ${addedCell.q}, ${addedCell.r}, affected`,
    `${label}: the added cell should be visibly affected`);
  await click(`obstacle-default-cell-${removableCell.q}-${removableCell.r}`);
  await click(`obstacle-default-cell-${addedCell.q}-${addedCell.r}`);
  await waitFor(
    `document.querySelector('[data-testid="obstacle-library-item-editor"]').innerText.includes(${JSON.stringify(
      grid === 'square' ? '2 affected cells' : '2 affected hexes',
    )})`,
    `${label}: removing an affected cell`,
  );
  assert.equal((await footprintCellState(addedCell.q, addedCell.r))?.label,
    `${grid === 'square' ? 'Cell' : 'Hex'} ${addedCell.q}, ${addedCell.r}`,
    `${label}: the removed cell should no longer appear affected`);
  assert.equal((await footprintCellState(removableCell.q, removableCell.r))?.label,
    `${grid === 'square' ? 'Cell' : 'Hex'} ${removableCell.q}, ${removableCell.r}, affected`,
    `${label}: the remaining cell should still appear affected`);

  if (!await isDisabled('obstacle-library-support-height-plus')) {
    await click('obstacle-library-custom-support-toggle');
  }
  assert.equal(await isDisabled('obstacle-library-support-height-plus'), true,
    `${label}: support height should be disabled when custom support is off`);
  await click('obstacle-library-custom-support-toggle');
  assert.equal(await isDisabled('obstacle-library-support-height-plus'), false,
    `${label}: enabling custom support should enable its height control`);
  await click('obstacle-library-support-height-plus');
  await click('obstacle-library-defaults-save');
  await waitFor(
    `!document.querySelector('[data-testid="obstacle-library-item-editor"]')`,
    `${label}: edited defaults to save`,
  );
  const saved = (await libraryState()).items.find(item => item.id === itemId);
  assert.ok(saved, `${label}: defaults should save into the obstacle library`);
  assert.equal(saved.customSupportHeight, true, `${label}: custom support should remain enabled after saving`);
  assert.ok(saved.defaultHeight > saved.defaultExtrusionHeight,
    `${label}: the custom support height should be saved independently of the visual height`);
  assert.deepEqual(
    [...saved.occupiedCells].sort((a, b) => a.q - b.q || a.r - b.r),
    [{ q: 0, r: 0 }, removableCell].sort((a, b) => a.q - b.q || a.r - b.r),
    `${label}: the intended grid coordinates should be saved exactly`,
  );
  await click(testID);
  await waitFor(
    `!!document.querySelector('[data-testid="obstacle-library-item-editor"]')`,
    `${label}: saved defaults to reopen`,
  );
  assert.equal((await footprintCellState(removableCell.q, removableCell.r))?.label,
    `${grid === 'square' ? 'Cell' : 'Hex'} ${removableCell.q}, ${removableCell.r}, affected`,
    `${label}: reopening should restore the saved affected cell`);
  assert.equal((await footprintCellState(addedCell.q, addedCell.r))?.label,
    `${grid === 'square' ? 'Cell' : 'Hex'} ${addedCell.q}, ${addedCell.r}`,
    `${label}: reopening should keep the removed cell unaffected`);
  await click('obstacle-library-editor-close');
  await waitFor(
    `!document.querySelector('[data-testid="obstacle-library-item-editor"]')`,
    `${label}: reopened editor to close`,
  );
  console.log(`${label}: ${grid} grid preview, footprint add/remove/save/reopen, and custom support passed`);
}

async function boardRect() {
  const value = await rect('tactical-3d-board-input');
  assert.ok(value && value.width > 0 && value.height > 0, 'Expected the rendered 3D board input');
  return value;
}

async function waitForStableBoardGeometry(label) {
  await waitFor(`(() => {
    const input = document.querySelector('[data-testid="tactical-3d-board-input"]')?.getBoundingClientRect();
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas')?.getBoundingClientRect();
    if (!input || !canvas || !input.width || !input.height) return false;
    const sample = { left: input.left, top: input.top, width: input.width, height: input.height,
      canvasLeft: canvas.left, canvasTop: canvas.top, canvasWidth: canvas.width, canvasHeight: canvas.height };
    const previous = window.__obstacleBoardGeometrySample;
    const stable = previous && Object.keys(sample).every(key => Math.abs(sample[key] - previous[key]) < 0.5);
    const count = stable ? (previous.count ?? 0) + 1 : 0;
    window.__obstacleBoardGeometrySample = { ...sample, count };
    return count >= 2 && Math.abs(sample.left - sample.canvasLeft) < 0.5
      && Math.abs(sample.top - sample.canvasTop) < 0.5
      && Math.abs(sample.width - sample.canvasWidth) < 0.5
      && Math.abs(sample.height - sample.canvasHeight) < 0.5;
  })()`, `${label}: the 3D board layout to settle after its entrance animation`, 20_000);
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
  const phone = await isPhoneViewport();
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

async function wheel(deltaY = -120) {
  const bounds = await boardRect();
  const blockers = [];
  for (const selector of [
    'combat-visualizer-tool-panel',
    'obstacle-editor-popup',
    'combat-visualizer-camera-pan',
    'combat-visualizer-camera-orbit',
    'gm-token-move-panel',
    'combat-visualizer-placement-toolbar',
    'combat-visualizer-floating-hud',
  ]) {
    const blocker = await rect(selector);
    if (blocker) blockers.push(blocker);
  }
  const candidates = [
    [0.5, 0.5], [0.7, 0.5], [0.5, 0.7], [0.3, 0.5],
    [0.5, 0.3], [0.75, 0.7], [0.25, 0.7], [0.7, 0.3],
  ];
  let point;
  for (const [xRatio, yRatio] of candidates) {
    const candidate = {
      x: bounds.left + bounds.width * xRatio,
      y: bounds.top + bounds.height * yRatio,
    };
    const covered = blockers.some(blocker =>
      candidate.x >= blocker.left && candidate.x <= blocker.left + blocker.width
      && candidate.y >= blocker.top && candidate.y <= blocker.top + blocker.height);
    if (covered) continue;
    const reachesBoard = await evaluate(`(() => {
      const board = document.querySelector('[data-testid="tactical-3d-board-input"]');
      const target = document.elementFromPoint(${candidate.x}, ${candidate.y});
      return !!board && (target === board || board.contains(target));
    })()`);
    if (reachesBoard) {
      point = candidate;
      break;
    }
  }
  assert.ok(point, 'Expected an unobstructed point on the 3D board for wheel zoom');
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: point.x,
    y: point.y,
    deltaY,
    deltaX: 0,
  });
  await delay(150);
}

async function pinch(startDistance = 72, endDistance = 132) {
  const bounds = await boardRect();
  const phone = await isPhoneViewport();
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

async function projectBoardWorldPoint(world) {
  const bounds = await boardRect();
  const cameraPose = await pose();
  const target = { x: cameraPose.x, y: 0, z: cameraPose.z };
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
  assert.ok(depth > 0, `Board point ${JSON.stringify(world)} must be in front of the camera`);
  const tangent = Math.tan(21 * Math.PI / 180);
  const ndcX = (offset.x * right.x + offset.y * right.y + offset.z * right.z)
    / (depth * tangent * bounds.width / bounds.height);
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  return {
    x: bounds.left + (ndcX + 1) * bounds.width / 2,
    y: bounds.top + (1 - ndcY) * bounds.height / 2,
  };
}

async function projectBoardCell(cell, height = 0) {
  return projectBoardWorldPoint({
    x: cell.q + cell.r / 2,
    y: height,
    z: cell.r * Math.sqrt(3) / 2,
  });
}

async function tap3DCell(cell, height = 0) {
  const point = await projectBoardCell(cell, height);
  await tap(point.x, point.y);
  return point;
}

async function tapRaisedObstacleArtwork(obstacle, localX, localZ) {
  const board = await boardState();
  const angle = obstacle.facing * Math.PI / 180;
  const anchor = {
    x: obstacle.q + obstacle.r / 2,
    z: obstacle.r * Math.sqrt(3) / 2,
  };
  const world = {
    x: anchor.x + localX * Math.cos(angle) - localZ * Math.sin(angle),
    y: ((obstacle.elevation ?? 0) + (obstacle.extrusionHeight ?? 0)) / board.metersPerCell,
    z: anchor.z + localX * Math.sin(angle) + localZ * Math.cos(angle),
  };
  const point = await projectBoardWorldPoint(world);
  await tap(point.x, point.y);
  return point;
}

async function tapUncoveredCell(candidates, label) {
  const bounds = await boardRect();
  const blockers = [];
  for (const selector of [
    'combat-visualizer-tool-panel',
    'obstacle-editor-popup',
    'combat-visualizer-camera-pan',
    'combat-visualizer-camera-orbit',
    'gm-token-move-panel',
    'combat-visualizer-placement-toolbar',
    'combat-visualizer-floating-hud',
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

async function placeCharacterOnRaisedObstacleFromDifferentAngles(label, verifyGroundAcrossViewModes = false) {
  const obstacleId = 'browser-gesture-existing-obstacle';
  const characterId = 'browser-obstacle-placement-character';
  const obstacle = (await boardState()).obstacles.find(item => item.id === obstacleId);
  assert.ok(obstacle, `${label}: the raised obstacle should exist`);
  const obstacleCell = { q: obstacle.q, r: obstacle.r };

  await click('combat-visualizer-tool-place');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: character placement panel to open`);
  await click(`combat-visualizer-place-character-${characterId}`);
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-placement-toolbar"]')`,
    `${label}: character placement mode to start`);
  await waitForStableBoardGeometry(`${label}: placement mode`);
  await tapRaisedObstacleArtwork(obstacle, -0.55, 0);
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-placement-cell"]')?.textContent.trim()`
      + ` === ${JSON.stringify(`${obstacleCell.q},${obstacleCell.r}`)}`,
    `${label}: a tap on the left side of raised artwork to stage the character in its anchor hex`,
  );
  await click('combat-visualizer-confirm-placement');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
      + `.tokens.some(token => token.characterId === ${JSON.stringify(characterId)}`
      + ` && token.q === ${obstacleCell.q} && token.r === ${obstacleCell.r})`,
    `${label}: the character to be placed on the obstacle`,
  );
  await click('gm-placement-toggle');
  await waitFor(`!!document.querySelector('[data-testid="gm-token-actions"]')`,
    `${label}: GM move controls to appear for the placed character`);

  const assertSameHexIn2DAnd3D = async angleLabel => {
    let state = await boardState();
    const placedToken = state.tokens.find(token => token.characterId === characterId);
    const currentObstacle = state.obstacles.find(item => item.id === obstacleId);
    assert.deepEqual(
      { q: placedToken?.q, r: placedToken?.r },
      obstacleCell,
      `${label} ${angleLabel}: the character should share the obstacle's hex in 3D`,
    );
    assert.deepEqual(
      { q: currentObstacle?.q, r: currentObstacle?.r },
      obstacleCell,
      `${label} ${angleLabel}: the obstacle should remain in its original hex`,
    );

    await click('combat-visualizer-toggle-3d');
    await waitFor(`!!document.querySelector('[data-testid="tactical-2d-board-input"]')`,
      `${label} ${angleLabel}: the 2D board to render`);
    state = await boardState();
    const tokenIn2D = state.tokens.find(token => token.characterId === characterId);
    const obstacleIn2D = state.obstacles.find(item => item.id === obstacleId);
    assert.deepEqual(
      { q: tokenIn2D?.q, r: tokenIn2D?.r },
      { q: obstacleIn2D?.q, r: obstacleIn2D?.r },
      `${label} ${angleLabel}: the character and obstacle should still share a hex in 2D`,
    );
    await click('combat-visualizer-toggle-3d');
    await waitFor(
      `!!document.querySelector('[data-testid="tactical-3d-board-input"]')`
        + ` && document.querySelector('[data-testid="obstacle-gestures-camera-pose"]')?.textContent !== 'Waiting for camera'`,
      `${label} ${angleLabel}: the 3D board to return`,
    );
    await waitForStableBoardGeometry(`${label} ${angleLabel}`);
  };

  const assertPickedHexSurvivesViewToggle = async (expectedCell, description) => {
    let token = (await boardState()).tokens.find(item => item.characterId === characterId);
    assert.deepEqual(
      { q: token?.q, r: token?.r },
      expectedCell,
      `${label}: ${description} should resolve to the expected hex in 3D`,
    );
    await click('combat-visualizer-toggle-3d');
    await waitFor(`!!document.querySelector('[data-testid="tactical-2d-board-input"]')`,
      `${label}: 2D board to render after ${description}`);
    token = (await boardState()).tokens.find(item => item.characterId === characterId);
    assert.deepEqual(
      { q: token?.q, r: token?.r },
      expectedCell,
      `${label}: ${description} should retain its expected hex in 2D`,
    );
    await click('combat-visualizer-toggle-3d');
    await waitFor(
      `!!document.querySelector('[data-testid="tactical-3d-board-input"]')`
        + ` && document.querySelector('[data-testid="obstacle-gestures-camera-pose"]')?.textContent !== 'Waiting for camera'`,
      `${label}: 3D board to return after ${description}`,
    );
    await waitForStableBoardGeometry(`${label}: ${description} view-mode round trip`);
    token = (await boardState()).tokens.find(item => item.characterId === characterId);
    assert.deepEqual(
      { q: token?.q, r: token?.r },
      expectedCell,
      `${label}: ${description} should retain its expected hex after returning to 3D`,
    );
  };

  await assertSameHexIn2DAnd3D('initial camera');

  const groundCells = [
    { q: obstacle.q + 5, r: obstacle.r + 3 },
    { q: obstacle.q + 5, r: obstacle.r + 4 },
    { q: obstacle.q + 4, r: obstacle.r + 4 },
    { q: obstacle.q + 6, r: obstacle.r + 3 },
    { q: obstacle.q + 4, r: obstacle.r + 3 },
    { q: obstacle.q + 5, r: obstacle.r + 2 },
    { q: obstacle.q + 2, r: obstacle.r + 6 },
    { q: obstacle.q + 3, r: obstacle.r + 5 },
    { q: obstacle.q - 5, r: obstacle.r + 4 },
    { q: obstacle.q + 8, r: obstacle.r + 1 },
    { q: obstacle.q + 2, r: obstacle.r + 3 },
    { q: obstacle.q, r: obstacle.r + 2 },
  ];
  const moveCharacterTo = async (cells, description) => {
    await click('gm-token-move-start');
    await waitFor(`!!document.querySelector('[data-testid="gm-token-move-panel"]')`,
      `${label}: character move mode to start`);
    await waitForStableBoardGeometry(`${label}: ground move mode`);
    const tappedCell = await tapUncoveredCell(Array.isArray(cells) ? cells : [cells], `${label}: ${description}`);
    await delay(300);
    const afterTap = await boardState();
    const movedToken = afterTap.tokens.find(token => token.characterId === characterId);
    if (movedToken?.q !== tappedCell.q || movedToken?.r !== tappedCell.r) {
      throw new Error(`${label}: ${description} missed ${JSON.stringify(tappedCell)}; character=${JSON.stringify(movedToken)}`);
    }
    await waitFor(
      `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
        + `.tokens.some(token => token.characterId === ${JSON.stringify(characterId)}`
        + ` && token.q === ${tappedCell.q} && token.r === ${tappedCell.r})`,
      `${label}: ${description} to resolve to the tapped floor hex`,
    );
    if (verifyGroundAcrossViewModes) {
      await assertPickedHexSurvivesViewToggle(tappedCell, description);
    }
    return tappedCell;
  };
  const moveCharacterOntoObstacle = async (angleIndex, localX, localZ) => {
    await click('gm-token-move-start');
    await waitFor(`!!document.querySelector('[data-testid="gm-token-move-panel"]')`,
      `${label}: character move mode to start at orbit angle ${angleIndex}`);
    await waitForStableBoardGeometry(`${label}: obstacle move mode at orbit angle ${angleIndex}`);
    await tapRaisedObstacleArtwork(obstacle, localX, localZ);
    await delay(300);
    const token = (await boardState()).tokens.find(item => item.characterId === characterId);
    if (token?.q !== obstacleCell.q || token?.r !== obstacleCell.r) {
      throw new Error(`${label}: obstacle move at angle ${angleIndex} missed ${JSON.stringify(obstacleCell)}; `
        + `token=${JSON.stringify(token)}; pose=${JSON.stringify(await pose())}`);
    }
    await waitFor(
      `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
        + `.tokens.some(token => token.characterId === ${JSON.stringify(characterId)}`
        + ` && token.q === ${obstacleCell.q} && token.r === ${obstacleCell.r})`,
      `${label}: raised artwork tap from orbit angle ${angleIndex} to move the character to its anchor hex`,
    );
  };

  let groundCell = await moveCharacterTo(groundCells, 'ordinary ground tap');
  for (const [index, delta, localPoint] of [
    [1, [-58, 36], [0.55, 0]],
    [2, [74, -42], [0, 0.25]],
  ]) {
    const beforeOrbit = await pose();
    await drag(delta[0], delta[1]);
    const angledPose = await pose();
    assertChanged(angledPose, beforeOrbit, ['theta', 'phi'], `${label}: orbit angle ${index}`);
    assert.ok(Math.abs(angledPose.phi - Math.PI / 2) > 0.08,
      `${label}: orbit angle ${index} should remain visibly tilted`);

    await moveCharacterOntoObstacle(index, localPoint[0], localPoint[1]);
    await assertSameHexIn2DAnd3D(`orbit angle ${index}`);
    groundCell = await moveCharacterTo([groundCell, ...groundCells], `move away after orbit angle ${index}`);
  }

  await click('gm-placement-toggle');
  await waitFor(`!document.querySelector('[data-testid="gm-token-actions"]')`,
    `${label}: GM placement to turn off`);
  await click('obstacle-gestures-cleanup-character');
  await waitFor(
    `!JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)`
      + `.tokens.some(token => token.characterId === ${JSON.stringify(characterId)})`,
    `${label}: the browser-only placement fixture to be removed`,
  );
  await click('combat-visualizer-toggle-3d');
  await waitFor(`!!document.querySelector('[data-testid="tactical-2d-board-input"]')`,
    `${label}: reset the browser fixture camera through the 2D board`);
  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `!!document.querySelector('[data-testid="tactical-3d-board-input"]')`
      + ` && document.querySelector('[data-testid="obstacle-gestures-camera-pose"]')?.textContent !== 'Waiting for camera'`,
    `${label}: restore the default 3D camera`,
  );
  await waitForStableBoardGeometry(`${label}: default 3D camera`);
  console.log(`${label}: raised-obstacle character placement, two orbit angles, 2D/3D alignment, and ground picking passed`);
}

async function runHighDpiPicking() {
  const width = 1280;
  const height = 900;
  const deviceScaleFactor = 2;
  const label = 'High-DPI desktop';
  await cdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor, mobile: false,
  });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await cdp('Page.navigate', { url: `${baseUrl}/obstacle-gestures-test?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="obstacle-gestures-board-state"]')`
      + ` && !!document.querySelector('[data-testid="combat-visualizer-toggle-3d"]')`,
    `${label}: obstacle test board to load`,
  );
  assert.equal(await evaluate('window.devicePixelRatio'), deviceScaleFactor,
    `${label}: browser should emulate a 2× device scale factor`);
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
  await waitForStableBoardGeometry(label);
  const canvasSize = await evaluate(`(() => {
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
    const bounds = canvas?.getBoundingClientRect();
    return canvas && bounds
      ? { width: canvas.width, height: canvas.height, cssWidth: bounds.width, cssHeight: bounds.height }
      : null;
  })()`);
  assert.ok(canvasSize, `${label}: the rendered WebGL canvas should be measurable`);
  for (const dimension of ['width', 'height']) {
    const cssDimension = `css${dimension[0].toUpperCase()}${dimension.slice(1)}`;
    const expectedPixels = Math.floor(canvasSize[cssDimension] * deviceScaleFactor);
    assert.ok(
      Math.abs(canvasSize[dimension] - expectedPixels) <= 1,
      `${label}: canvas ${dimension} ${canvasSize[dimension]} should match its 2× CSS size ${expectedPixels}`,
    );
  }
  await placeCharacterOnRaisedObstacleFromDifferentAngles(label, true);
  console.log(`${label}: raised-obstacle and ordinary-ground picks retained their expected hex across 3D/2D`);
}

async function tapUncoveredMapPoint() {
  const bounds = await boardRect();
  const phone = await isPhoneViewport();
  const x = bounds.left + bounds.width * (phone ? 0.9 : 0.22);
  const y = bounds.top + bounds.height * (phone ? 0.82 : 0.84);
  await tap(x, y);
}

async function tapUncovered2DCell(obstacle, label) {
  const bounds = await board2DRect();
  const transform = await board2DTransform();
  const occupied = new Set((obstacle.occupiedCells ?? [{ q: 0, r: 0 }])
    .map(cell => `${obstacle.q + cell.q},${obstacle.r + cell.r}`));
  const candidates = [];
  for (let radius = 1; radius <= 12; radius++) {
    candidates.push(
      { q: obstacle.q + radius, r: obstacle.r },
      { q: obstacle.q - radius, r: obstacle.r },
      { q: obstacle.q, r: obstacle.r + radius },
      { q: obstacle.q, r: obstacle.r - radius },
      { q: obstacle.q + radius, r: obstacle.r - radius },
      { q: obstacle.q - radius, r: obstacle.r + radius },
    );
  }
  const blockers = [];
  for (const selector of [
    'combat-visualizer-tool-panel',
    'obstacle-editor-popup',
    'combat-visualizer-floating-hud',
  ]) {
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

async function tap2DCell(cell) {
  const bounds = await board2DRect();
  const transform = await board2DTransform();
  const worldX = (cell.q + cell.r / 2) * 32;
  const worldY = cell.r * Math.sqrt(3) / 2 * 32;
  await tap(
    bounds.left + transform.x + worldX * transform.scale,
    bounds.top + transform.y + worldY * transform.scale,
  );
}

async function dragOn2DBoard() {
  const point = await uncovered2DPoint();
  const phone = await isPhoneViewport();
  const dx = phone ? 18 : 58;
  const dy = phone ? 20 : 34;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x + dx, y: point.y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x + dx, y: point.y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
}

async function wheelOn2DBoard() {
  const point = await uncovered2DPoint();
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: point.x,
    y: point.y,
    deltaY: -120,
    deltaX: 0,
  });
  await delay(150);
}

async function pinchOn2DBoard() {
  const bounds = await board2DRect();
  const phone = await isPhoneViewport();
  const midpoint = await uncovered2DPoint();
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

async function uncovered2DPoint() {
  const bounds = await board2DRect();
  const phone = await isPhoneViewport();
  const blockers = [];
  for (const selector of [
    'combat-visualizer-tool-panel',
    'obstacle-editor-popup',
    'combat-visualizer-placement-toolbar',
    'gm-token-move-panel',
    'combat-visualizer-floating-hud',
  ]) {
    const blocker = await rect(selector);
    if (blocker) blockers.push(blocker);
  }
  const fractions = phone
    ? [[0.84, 0.64], [0.5, 0.5], [0.84, 0.42], [0.25, 0.72]]
    : [[0.5, 0.35], [0.25, 0.5], [0.75, 0.5], [0.5, 0.72], [0.82, 0.82]];
  for (const [xFraction, yFraction] of fractions) {
    const point = {
      x: bounds.left + bounds.width * xFraction,
      y: bounds.top + bounds.height * yFraction,
    };
    const covered = blockers.some(blocker => point.x >= blocker.left && point.x <= blocker.left + blocker.width
      && point.y >= blocker.top && point.y <= blocker.top + blocker.height);
    if (!covered) return point;
  }
  throw new Error('No uncovered point was available for 2D camera gestures');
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

async function assertLandscapeEditorCanReachFootprintControl(label) {
  const metrics = await evaluate(`(() => {
    const scroll = document.querySelector('[data-testid="obstacle-editor-scroll"]');
    const control = document.querySelector('[data-testid="obstacle-footprint-edit-toggle"]');
    if (!scroll || !control) return null;
    scroll.scrollTop = scroll.scrollHeight;
    const viewport = scroll.getBoundingClientRect();
    const button = control.getBoundingClientRect();
    return {
      scrollHeight: scroll.scrollHeight,
      clientHeight: scroll.clientHeight,
      buttonTop: button.top,
      buttonBottom: button.bottom,
      viewportTop: viewport.top,
      viewportBottom: viewport.bottom,
    };
  })()`);
  assert.ok(metrics && metrics.clientHeight > 0
    && metrics.buttonTop >= metrics.viewportTop - 1
    && metrics.buttonBottom <= metrics.viewportBottom + 1,
  `${label}: scrolling should bring affected-hex editing into view`);
  await evaluate(`document.querySelector('[data-testid="obstacle-editor-scroll"]').scrollTop = 0`);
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
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent).grid === 'hex'`,
    `${label}: hex-grid obstacle test board to load`,
  );
  if (label === 'Landscape phone') {
    assert.equal(await isPhoneViewport(), true, `${label}: landscape dimensions should use phone-sized camera gestures`);
  }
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
  await waitForStableBoardGeometry(label);
  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: obstacle tool to open before settings verification`);
  await click('obstacle-library-open');
  await waitFor(`!!document.querySelector('[data-testid="obstacle-defaults-preset-cracked-boulder"]')`,
    `${label}: obstacle library to show premade settings controls`);
  await verifyObstacleDefaults(
    'obstacle-defaults-preset-cracked-boulder',
    'preset-cracked-boulder',
    `${label} premade obstacle`,
    'hex',
  );
  await verifyObstacleDefaults(
    'obstacle-defaults-browser-gesture-obstacle',
    'browser-gesture-obstacle',
    `${label} custom obstacle`,
    'hex',
  );
  await evaluate(`Array.from(document.querySelectorAll('[aria-label="CLOSE"]')).at(-1)?.click()`);
  await waitFor(`!document.querySelector('[data-testid="obstacle-library-item-editor"]')`,
    `${label}: obstacle library to close after settings verification`);
  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: obstacle tool to close after settings verification`);
  if (label === 'Desktop') await placeCharacterOnRaisedObstacleFromDifferentAngles(label);

  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: obstacle placement panel to open`);
  const panel = await rect('combat-visualizer-tool-panel');
  assertNoIntersection(panel, await rect('combat-visualizer-camera-pan'), `${label}: obstacle panel vs pan`);
  assertNoIntersection(panel, await rect('combat-visualizer-camera-orbit'), `${label}: obstacle panel vs orbit`);
  assertNoIntersection(panel, await rect('combat-visualizer-tool-obstacles'), `${label}: obstacle panel vs toolbar`);

  await click('obstacle-place-browser-gesture-obstacle');
  await waitFor(
    `document.body.innerText.includes('Tap the map to place Browser Gesture Obstacle')`,
    `${label}: obstacle placement mode to start`,
  );
  const beforePlacement = await boardState();
  const initialCount = beforePlacement.obstacles.length;
  const beforePlacementIds = new Set(beforePlacement.obstacles.map(obstacle => obstacle.id));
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
  let placed = state.obstacles.find(obstacle => !beforePlacementIds.has(obstacle.id));
  assert.ok(placed && placed.q === placementCell.q && placed.r === placementCell.r,
    `${label}: the obstacle should be placed at the tapped hex`);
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
  await click('obstacle-rule-blocks-sight');
  await click('obstacle-rule-provides-cover');
  await click('obstacle-display-height-plus');
  await waitFor(
    `(() => {
      const obstacle = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)
        .obstacles.find(item => item.id === ${JSON.stringify(placed.id)});
      return obstacle?.blocksMovement === true && obstacle.blocksSight === true && obstacle.providesCover === true
        && obstacle.extrusionHeight > 0;
    })()`,
    `${label}: movement, sight, cover, and display-height rules to update the obstacle`,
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
  const authoredObstacle = editedBoard.obstacles.find(item => item.id === placed.id);
  assert.ok(authoredObstacle.occupiedCells.length > 1,
    `${label}: the obstacle should have multiple authored affected hexes before resizing`);
  const authoredCells = structuredClone(authoredObstacle.occupiedCells);
  const authoredRules = {
    blocksMovement: authoredObstacle.blocksMovement,
    blocksSight: authoredObstacle.blocksSight,
    providesCover: authoredObstacle.providesCover,
  };
  await click('obstacle-width-plus');
  await click('obstacle-length-plus');
  await waitFor(
    `(() => {
      const obstacle = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent)
        .obstacles.find(item => item.id === ${JSON.stringify(placed.id)});
      return obstacle?.width === 2 && obstacle.length === 2
        && obstacle.occupiedCells.length === ${authoredCells.length}
        && obstacle.blocksMovement === true && obstacle.blocksSight === true && obstacle.providesCover === true;
    })()`,
    `${label}: resizing both artwork dimensions without changing authored affected hexes or rules`,
  );
  const resizedObstacle = (await boardState()).obstacles.find(item => item.id === placed.id);
  assert.deepEqual(resizedObstacle.occupiedCells, authoredCells,
    `${label}: width and length edits must preserve the exact authored affected hexes`);
  assert.deepEqual({
    blocksMovement: resizedObstacle.blocksMovement,
    blocksSight: resizedObstacle.blocksSight,
    providesCover: resizedObstacle.providesCover,
  }, authoredRules, `${label}: resizing must preserve movement, sight, and cover settings`);
  assert.deepEqual(await savedMapState(), await boardState(),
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
  if (label === 'Landscape phone') {
    const editor = await rect('obstacle-editor-popup');
    const viewport = await evaluate('({ width: window.innerWidth, height: window.innerHeight })');
    assert.ok(editor && editor.left >= 0 && editor.top >= 0
      && editor.left + editor.width <= viewport.width
      && editor.top + editor.height <= viewport.height,
    `${label}: the obstacle editor should remain inside the visible browser viewport`);
    await assertLandscapeEditorCanReachFootprintControl(label);
  }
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
  const persistenceObstacleId = placed.id;
  console.log(`${label}: placement, move, affected-hex edit, pan, orbit, pinch, and wheel zoom passed`);

  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `!!document.querySelector('[data-testid="tactical-2d-board-input"]')`
      + ` && !!document.querySelector('[data-testid="tactical-board-camera-transform"]')`,
    `${label}: 2D board to initialize`,
  );
  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: 2D obstacle placement panel to open`);
  await click('obstacle-place-browser-gesture-obstacle');
  await waitFor(
    `document.body.innerText.includes('Tap the map to place Browser Gesture Obstacle')`,
    `${label}: 2D obstacle placement mode to start`,
  );
  const before2DPlacement = (await boardState()).obstacles.length;
  await assert2DGesturesRemainActive(`${label}: 2D placement mode active`);
  assert.equal((await boardState()).obstacles.length, before2DPlacement,
    `${label}: 2D camera gestures must not place an obstacle`);
  const first2DPlacementPoint = await uncovered2DPoint();
  await tap(first2DPlacementPoint.x, first2DPlacementPoint.y);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent).obstacles.length === ${before2DPlacement + 1}`,
    `${label}: 2D tap to place one obstacle`,
  );
  state = await boardState();
  placed = state.obstacles.at(-1);

  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: close the 2D obstacle placement panel`);
  await tap2DCell(placed);
  await waitFor(
    `document.querySelector('[data-testid="obstacle-editor-title"]')?.textContent.includes('BROWSER GESTURE OBSTACLE')`,
    `${label}: select the newly placed 2D obstacle`,
  );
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
  const second2DPlacementPoint = await uncovered2DPoint();
  await tap(second2DPlacementPoint.x, second2DPlacementPoint.y);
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
  await tapUncovered2DCell(after2DGestures.obstacles.find(item => item.id === placed.id), `${label}: 2D affected-hex edit`);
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

  if (label === 'Desktop') {
    const originalCampaign = await campaignState();
    const originalMapId = originalCampaign.activeTacticalMapId;
    const originalMap = originalCampaign.tacticalMaps.find(map => map.id === originalMapId);
    const obstacleBeforeSwitch = (await boardState()).obstacles.find(
      obstacle => obstacle.id === persistenceObstacleId,
    );
    assert.ok(originalMap && obstacleBeforeSwitch,
      `${label}: the edited obstacle and its original map should still exist`);
    assert.equal(obstacleBeforeSwitch.blocksMovement, true,
      `${label}: the persisted obstacle should retain its movement rule`);
    assert.equal(obstacleBeforeSwitch.width, 2,
      `${label}: the persisted obstacle should retain its display size`);
    assert.ok(obstacleBeforeSwitch.occupiedCells.length > 1,
      `${label}: the persisted obstacle should retain its edited affected cells`);
    assert.ok(obstacleBeforeSwitch.extrusionHeight > 0,
      `${label}: the persisted obstacle should retain its display height`);

    let saveSuccessId = Number(await evaluate(
      `document.querySelector('[data-testid="obstacle-gestures-save-state"]').textContent`,
    ));
    await click('combat-visualizer-map-menu');
    await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-map-panel"]')`,
      `${label}: map controls to open before switching maps`);
    await click('combat-visualizer-map-duplicate');
    await waitFor(
      `(() => {
        const state = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-campaign-state"]').textContent);
        return state.activeTacticalMapId !== ${JSON.stringify(originalMapId)}
          && state.tacticalMaps.length === ${originalCampaign.tacticalMaps.length + 1};
      })()`,
      `${label}: a second tactical map to be created and selected`,
    );
    await waitFor(
      `Number(document.querySelector('[data-testid="obstacle-gestures-save-state"]')?.textContent) > ${saveSuccessId}`,
      `${label}: the duplicated map to finish saving`,
    );
    saveSuccessId = Number(await evaluate(
      `document.querySelector('[data-testid="obstacle-gestures-save-state"]').textContent`,
    ));
    const duplicateMapId = (await campaignState()).activeTacticalMapId;
    assert.deepEqual(
      (await boardState()).obstacles.find(obstacle => obstacle.id === persistenceObstacleId),
      obstacleBeforeSwitch,
      `${label}: the duplicated map should carry the obstacle edits`,
    );

    await click(`combat-visualizer-load-map-${originalMapId}`);
    await waitFor(
      `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-campaign-state"]').textContent)`
        + `.activeTacticalMapId === ${JSON.stringify(originalMapId)}`,
      `${label}: the original tactical map to load again`,
    );
    assert.notEqual(duplicateMapId, originalMapId);
    assert.deepEqual(
      (await boardState()).obstacles.find(obstacle => obstacle.id === persistenceObstacleId),
      obstacleBeforeSwitch,
      `${label}: switching away and back should retain all obstacle edits`,
    );
    await waitFor(
      `Number(document.querySelector('[data-testid="obstacle-gestures-save-state"]')?.textContent) > ${saveSuccessId}`,
      `${label}: the selected map to finish saving before reload`,
    );
    const storedBeforeReload = await storedCampaignState();
    assert.equal(storedBeforeReload.activeTacticalMapId, originalMapId,
      `${label}: the selected map should be active in the saved campaign`);
    assert.deepEqual(
      storedBeforeReload.tacticalBoard.obstacles.find(obstacle => obstacle.id === persistenceObstacleId),
      obstacleBeforeSwitch,
      `${label}: the saved active board should contain all obstacle edits`,
    );
    assert.deepEqual(
      storedBeforeReload.tacticalMaps.find(map => map.id === originalMapId)?.board.obstacles
        .find(obstacle => obstacle.id === persistenceObstacleId),
      obstacleBeforeSwitch,
      `${label}: the saved map should contain all obstacle edits`,
    );

    await cdp('Page.navigate', { url: `${baseUrl}/obstacle-gestures-test?platform=web` });
    await delay(2_000);
    await waitFor(
      `(() => {
        const state = JSON.parse(document.querySelector('[data-testid="obstacle-gestures-campaign-state"]').textContent);
        const map = state.tacticalMaps.find(candidate => candidate.id === ${JSON.stringify(originalMapId)});
        return state.activeTacticalMapId === ${JSON.stringify(originalMapId)}
          && map?.board.obstacles.some(obstacle => obstacle.id === ${JSON.stringify(persistenceObstacleId)});
      })()`,
      `${label}: the saved campaign to reload with the edited obstacle`,
    );
    assert.deepEqual(
      (await boardState()).obstacles.find(obstacle => obstacle.id === persistenceObstacleId),
      obstacleBeforeSwitch,
      `${label}: campaign reload should restore obstacle rules, size, affected cells, and display height`,
    );
    assert.deepEqual(await savedMapState(), await boardState(),
      `${label}: the reloaded active board should match its saved map`);
    console.log(`${label}: obstacle rule and geometry edits survived map switching and campaign reload`);
  }
}

async function runSquareGridDefaults() {
  const [width, height] = [1280, 900];
  const label = 'Square-grid';
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await cdp('Page.navigate', { url: `${baseUrl}/obstacle-gestures-test?platform=web&grid=square` });
  await waitFor(
    `!!document.querySelector('[data-testid="obstacle-gestures-board-state"]')`
      + ` && !!document.querySelector('[data-testid="combat-visualizer-toggle-3d"]')`,
    `${label}: obstacle test board to load`,
  );
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="obstacle-gestures-board-state"]').textContent).grid === 'square'`,
    `${label}: square-grid board to load`,
  );
  await click('combat-visualizer-toggle-3d');
  await waitFor(
    `!!document.querySelector('[data-testid="tactical-3d-board-input"]')`
      + ` && !!document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas')`,
    `${label}: 3D board to initialize`,
  );
  await waitForStableBoardGeometry(label);
  await click('combat-visualizer-tool-obstacles');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-tool-panel"]')`,
    `${label}: obstacle tool to open before settings verification`);
  await click('obstacle-library-open');
  await waitFor(`!!document.querySelector('[data-testid="obstacle-defaults-preset-cracked-boulder"]')`,
    `${label}: obstacle library to show premade settings controls`);
  await verifyObstacleDefaults(
    'obstacle-defaults-preset-cracked-boulder',
    'preset-cracked-boulder',
    `${label} premade obstacle`,
    'square',
  );
  await verifyObstacleDefaults(
    'obstacle-defaults-browser-gesture-obstacle',
    'browser-gesture-obstacle',
    `${label} custom obstacle`,
    'square',
  );
  console.log('Premade and custom obstacle defaults passed on a square-grid board.');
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

  const viewports = [
    [1280, 900, 'Desktop'],
    [844, 390, 'Landscape phone'],
    [390, 844, 'Phone-sized'],
  ];
  const selectedViewports = process.env.OBSTACLE_GESTURES_TEST_VIEWPORTS
    ? viewports.filter(([, , label]) => process.env.OBSTACLE_GESTURES_TEST_VIEWPORTS.split(',').includes(label))
    : viewports;
  for (const [width, height, label] of selectedViewports) await runViewport(width, height, label);
  await runHighDpiPicking();
  if (!process.env.OBSTACLE_GESTURES_TEST_VIEWPORTS
    || process.env.OBSTACLE_GESTURES_TEST_VIEWPORTS.split(',').includes('Square-grid')) {
    await runSquareGridDefaults();
  }
  console.log('Responsive obstacle gesture checks passed.');
} catch (error) {
  failWithServerOutput(error);
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
