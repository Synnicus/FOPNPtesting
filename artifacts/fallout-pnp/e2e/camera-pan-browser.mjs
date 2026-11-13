import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateSync } from 'node:zlib';

const port = Number(process.env.CAMERA_TEST_PORT ?? 8091);
const baseUrl = process.env.CAMERA_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-camera-test-'));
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
      const response = await fetch(`${baseUrl}/camera-test?platform=web`);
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
  return JSON.parse(await evaluate(`document.querySelector('[data-testid="camera-test-pose"]').textContent`));
}

function decodePng(buffer) {
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const imageChunks = [];
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') imageChunks.push(data);
    offset += length + 12;
    if (type === 'IEND') break;
  }
  assert.equal(bitDepth, 8, 'Expected an 8-bit browser screenshot');
  assert.ok(colorType === 2 || colorType === 6, `Unsupported screenshot color type ${colorType}`);
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(imageChunks));
  const rows = Buffer.alloc(height * stride);
  let sourceOffset = 0;
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[sourceOffset++];
    const rowOffset = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[sourceOffset++];
      const left = x >= channels ? rows[rowOffset + x - channels] : 0;
      const above = y > 0 ? rows[rowOffset + x - stride] : 0;
      const upperLeft = y > 0 && x >= channels ? rows[rowOffset + x - stride - channels] : 0;
      rows[rowOffset + x] = filter === 0 ? value
        : filter === 1 ? value + left
          : filter === 2 ? value + above
            : filter === 3 ? value + Math.floor((left + above) / 2)
              : filter === 4 ? value + paeth(left, above, upperLeft)
                : (() => { throw new Error(`Unsupported PNG filter ${filter}`); })();
    }
  }
  return { width, height, channels, rows, stride };
}

async function captureScreenshot() {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true });
  return decodePng(Buffer.from(data, 'base64'));
}

function projectStatusPoint(cameraPose, rect, cell, height, localX = 0, localY = 0) {
  const horizontal = cameraPose.distance * Math.cos(cameraPose.phi);
  const camera = {
    x: cameraPose.x + horizontal * Math.sin(cameraPose.theta),
    y: cameraPose.distance * Math.sin(cameraPose.phi),
    z: cameraPose.z + horizontal * Math.cos(cameraPose.theta),
  };
  const target = { x: cameraPose.x, y: 0, z: cameraPose.z };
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
  const point = {
    x: cell.q + cell.r / 2 + right.x * localX + up.x * localY,
    y: height + right.y * localX + up.y * localY,
    z: cell.r * Math.sqrt(3) / 2 + right.z * localX + up.z * localY,
  };
  const offset = { x: point.x - camera.x, y: point.y - camera.y, z: point.z - camera.z };
  const depth = offset.x * forward.x + offset.y * forward.y + offset.z * forward.z;
  if (depth <= 0) return null;
  const tangent = Math.tan(21 * Math.PI / 180);
  const ndcX = (offset.x * right.x + offset.y * right.y + offset.z * right.z) / (depth * tangent * (rect.width / rect.height));
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  return {
    x: rect.left + (ndcX + 1) * rect.width / 2,
    y: rect.top + (1 - ndcY) * rect.height / 2,
  };
}

function greenPixelsNear(image, point, radiusX = 10, radiusY = 6) {
  if (!point) return 0;
  const centerX = Math.round(point.x), centerY = Math.round(point.y);
  let count = 0;
  for (let y = Math.max(0, centerY - radiusY); y <= Math.min(image.height - 1, centerY + radiusY); y += 1) {
    for (let x = Math.max(0, centerX - radiusX); x <= Math.min(image.width - 1, centerX + radiusX); x += 1) {
      const index = y * image.stride + x * image.channels;
      const red = image.rows[index], green = image.rows[index + 1], blue = image.rows[index + 2];
      if (green > 70 && green > red * 1.2 && green > blue * 1.1) count += 1;
    }
  }
  return count;
}

function bluePixelsNear(image, point, radiusX = 4, radiusY = 3) {
  if (!point) return 0;
  const centerX = Math.round(point.x), centerY = Math.round(point.y);
  let count = 0;
  for (let y = Math.max(0, centerY - radiusY); y <= Math.min(image.height - 1, centerY + radiusY); y += 1) {
    for (let x = Math.max(0, centerX - radiusX); x <= Math.min(image.width - 1, centerX + radiusX); x += 1) {
      const index = y * image.stride + x * image.channels;
      const red = image.rows[index], green = image.rows[index + 1], blue = image.rows[index + 2];
      if (blue > 70 && blue > red * 1.35 && blue > green * 1.2) count += 1;
    }
  }
  return count;
}

function brownPixelsNear(image, point, radiusX = 28, radiusY = 28) {
  if (!point) return 0;
  const centerX = Math.round(point.x), centerY = Math.round(point.y);
  let count = 0;
  for (let y = Math.max(0, centerY - radiusY); y <= Math.min(image.height - 1, centerY + radiusY); y += 1) {
    for (let x = Math.max(0, centerX - radiusX); x <= Math.min(image.width - 1, centerX + radiusX); x += 1) {
      const index = y * image.stride + x * image.channels;
      const red = image.rows[index], green = image.rows[index + 1], blue = image.rows[index + 2];
      if (red > 55 && red > green * 1.1 && green > blue * 1.1) count += 1;
    }
  }
  return count;
}

async function assertOverlappingStatusBarsRespectStandeeAlpha(cameraPose) {
  await click('camera-test-use-overlap-fixture');
  await waitFor(
    `document.querySelector('[data-testid="camera-test-overlap-loaded"]')?.textContent === 'ready'`,
    'the opaque-and-transparent standee overlap fixture to mount',
  );
  await delay(750);

  const rect = await boardRect();
  const image = await captureScreenshot();
  const rearCell = { q: 9, r: 7 };
  const rearStatusHeight = 0.094 + 0.85 + 0.32;
  const healthCovered = projectStatusPoint(cameraPose, rect, rearCell, rearStatusHeight, -0.02);
  const healthOutsideAlpha = projectStatusPoint(cameraPose, rect, rearCell, rearStatusHeight, -0.35);
  const apCovered = projectStatusPoint(cameraPose, rect, rearCell, rearStatusHeight - 0.11);
  const apOutsideAlpha = projectStatusPoint(cameraPose, rect, rearCell, rearStatusHeight - 0.11, -0.315);

  assert.ok(bluePixelsNear(image, healthCovered) > 0,
    'opaque foreground standee artwork should cover the rear health bar location');
  assert.equal(greenPixelsNear(image, healthCovered, 3, 8), 0,
    'rear health pixels must not draw across opaque standee artwork');
  assert.ok(greenPixelsNear(image, healthOutsideAlpha, 3, 8) > 0,
    'the rear health bar should remain visible outside the standee alpha mask');

  assert.ok(bluePixelsNear(image, apCovered) > 0,
    'opaque foreground standee artwork should cover the rear AP row');
  assert.equal(greenPixelsNear(image, apCovered, 3, 15), 0,
    'rear AP dots must not draw across opaque standee artwork');
  assert.ok(greenPixelsNear(image, apOutsideAlpha, 4, 15) > 0,
    'rear AP dots should remain visible outside the standee alpha mask');
}

async function assertStatusIndicatorsVisible(description, cameraPose, glbOnly = false) {
  await delay(250);
  const rect = await boardRect();
  const image = await captureScreenshot();
  const cases = glbOnly
    ? [
      { name: 'transparent uploaded GLB', cell: { q: 12, r: 8 }, statusHeight: 0.094 + 2.7 + 0.32, checkAp: true },
    ]
    : [
      { name: 'fallback standee', cell: { q: 8, r: 8 }, statusHeight: 0.094 + 0.85 + 0.32 },
      { name: 'tall uploaded model', cell: { q: 12, r: 8 }, statusHeight: 0.094 + 2.7 + 0.32 },
    ];
  for (const fixture of cases) {
    const health = projectStatusPoint(cameraPose, rect, fixture.cell, fixture.statusHeight, -0.21);
    const healthPixels = greenPixelsNear(image, health, 10, glbOnly ? 40 : 5);
    assert.ok(healthPixels > 0,
      `${description}: green health bar should be visible in front of the ${fixture.name} (${healthPixels} pixels)`);
    if (fixture.checkAp) {
      const ap = projectStatusPoint(cameraPose, rect, fixture.cell, fixture.statusHeight - 0.11);
      const apPixels = greenPixelsNear(image, ap, 4, 30);
      assert.ok(apPixels > 0,
        `${description}: AP dots should be visible in front of the ${fixture.name} (${apPixels} pixels)`);
    }
  }
}

async function assertRendererViewportSynced(description) {
  const viewportState = JSON.parse(await waitFor(`(() => {
    const canvas = document.querySelector('canvas');
    const gl = canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
    if (!gl) return false;
    const viewport = Array.from(gl.getParameter(gl.VIEWPORT));
    const buffer = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const parentRect = canvas.parentElement?.getBoundingClientRect();
    const expectedWidth = parentRect && Math.max(1, Math.floor(parentRect.width * (window.devicePixelRatio || 1)));
    const expectedHeight = parentRect && Math.max(1, Math.floor(parentRect.height * (window.devicePixelRatio || 1)));
    return viewport[0] === 0 && viewport[1] === 0
      && viewport[2] === buffer[0] && viewport[3] === buffer[1]
      && canvas.width === expectedWidth && canvas.height === expectedHeight
      ? JSON.stringify({ buffer, viewport })
      : false;
  })()`, `${description}: the WebGL viewport to match its drawing buffer`));
  assert.deepEqual(viewportState.viewport, [0, 0, ...viewportState.buffer],
    `${description}: Three.js must render across the full GL drawing buffer`);
  return viewportState.buffer;
}

async function boardRect() {
  return evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
}

async function waitForPoseChange(start, description) {
  try {
    await waitFor(`(() => {
      const start = ${JSON.stringify(start)};
      const current = document.querySelector('[data-testid="camera-test-pose"]')?.textContent;
      if (!current || current === 'No camera gesture recorded') return false;
      const pose = JSON.parse(current);
      return Object.keys(pose).some(key => Math.abs(pose[key] - start[key]) > 1e-8);
    })()`, description, 10_000);
  } catch (error) {
    const output = await evaluate(`document.querySelector('[data-testid="camera-test-pose"]')?.textContent`);
    const events = await evaluate('window.__cameraMouseEvents');
    const touches = await evaluate('window.__cameraTouchEvents');
    throw new Error(`${error.message}; start ${JSON.stringify(start)}, output ${output}, mouse events ${JSON.stringify(events)}, touch events ${JSON.stringify(touches)}`);
  }
  return pose();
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

async function drag(dx, dy, xRatio = 0.18, yRatio = 0.82) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible');
  const x = rect.left + rect.width * xRatio;
  const y = rect.top + rect.height * yRatio;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
  await delay(150);
  return rect.height;
}

async function middleDrag(dx, dy, xRatio = 0.5, yRatio = 0.5) {
  const rect = await boardRect();
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible');
  const x = rect.left + rect.width * xRatio;
  const y = rect.top + rect.height * yRatio;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'middle', buttons: 4, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + dy, button: 'middle', buttons: 4 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'middle', buttons: 0, clickCount: 1 });
  await delay(150);
  return rect.height;
}

async function projectBoardCell(pose, cell, grid = 'hex') {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible');

  const target = { x: pose.x, y: 0, z: pose.z };
  const world = grid === 'square'
    ? { x: cell.q, y: 0, z: cell.r }
    : { x: cell.q + cell.r / 2, y: 0, z: cell.r * Math.sqrt(3) / 2 };
  const horizontal = pose.distance * Math.cos(pose.phi);
  const camera = {
    x: pose.x + horizontal * Math.sin(pose.theta),
    y: pose.distance * Math.sin(pose.phi),
    z: pose.z + horizontal * Math.cos(pose.theta),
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
    / (depth * tangent * rect.width / rect.height);
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  return {
    x: rect.left + (ndcX + 1) * rect.width / 2,
    y: rect.top + (1 - ndcY) * rect.height / 2,
  };
}

async function assertObstacleVisible(description, cameraPose, grid = 'hex') {
  const cells = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="camera-test-obstacle-cells"]')?.textContent`,
  ));
  assert.deepEqual(cells, [{ q: 7, r: 10 }, { q: 8, r: 10 }],
    `${description}: the obstacle should retain its two authored occupied cells`);
  // Camera-pose updates can precede the next completed WebGL frame.
  await delay(250);
  const image = await captureScreenshot();
  for (const cell of cells) {
    const position = await projectBoardCell(cameraPose, cell, grid);
    const pixels = brownPixelsNear(image, position);
    assert.ok(pixels > 0,
      `${description}: the obstacle should remain visible at occupied cell ${cell.q},${cell.r} (${pixels} matching pixels)`);
  }
}

async function dragTokenToCell(targetCell, description, grid = 'hex') {
  const current = (await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  )).split(',').map(Number);
  const startPose = await pose();
  const start = await projectBoardCell(startPose, { q: current[0], r: current[1] }, grid);
  const end = await projectBoardCell(startPose, targetCell, grid);
  assert.ok(Math.hypot(end.x - start.x, end.y - start.y) > 8,
    `${description}: target cell should be distinct from the combatant's current cell`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: end.x, y: end.y, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 1 });
  await waitFor(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent === ${JSON.stringify(`${targetCell.q},${targetCell.r}`)}`,
    `${description}: combatant to land in cell ${targetCell.q},${targetCell.r}`,
  );
  assertPoseNear(await pose(), startPose, `${description}: dragging the combatant must not move the camera`);
}

async function cancelTokenDrag(targetCell, description) {
  const current = (await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  )).split(',').map(Number);
  const startPose = await pose();
  const start = await projectBoardCell(startPose, { q: current[0], r: current[1] });
  const end = await projectBoardCell(startPose, targetCell);
  assert.ok(Math.hypot(end.x - start.x, end.y - start.y) > 8,
    `${description}: target cell should be distinct from the combatant's current cell`);
  const dropCount = await evaluate(
    `Number(document.querySelector('[data-testid="camera-test-drop-count"]')?.textContent)`,
  );
  const touchPoint = (position, id = 0) => ({
    x: position.x, y: position.y, id, radiusX: 1, radiusY: 1, force: 1,
  });
  const touchEventStart = await evaluate('window.__cameraTouchEvents.length');
  await cdp('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [touchPoint(start)],
  });
  await cdp('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [touchPoint(end)],
  });
  await cdp('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await delay(150);

  const cellAfterCancel = await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  );
  assert.equal(cellAfterCancel, `${current[0]},${current[1]}`,
    `${description}: canceling the drag must leave the combatant in its original cell`);
  assert.equal(
    await evaluate(`Number(document.querySelector('[data-testid="camera-test-drop-count"]')?.textContent)`),
    dropCount,
    `${description}: canceling the drag must not commit a drop`,
  );
  assertPoseNear(await pose(), startPose, `${description}: canceling the drag must not move the camera`);
  const touchEvents = await evaluate(`window.__cameraTouchEvents.slice(${touchEventStart})`);
  assert.ok(touchEvents.some(event => event.type === 'touchstart' && event.touches === 1)
    && touchEvents.some(event => event.type === 'touchmove' && event.touches === 1)
    && touchEvents.some(event => event.type === 'touchcancel' && event.touches === 0),
  `${description}: the browser must deliver an active touch drag followed by touchcancel; got ${JSON.stringify(touchEvents)}`);
}

async function pinch(startDistance, endDistance, xRatio = 0.56, yRatio = 0.58) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible for a pinch');
  const midpoint = { x: rect.left + rect.width * xRatio, y: rect.top + rect.height * yRatio };
  const points = distance => [
    { x: midpoint.x - distance / 2, y: midpoint.y, id: 0, radiusX: 1, radiusY: 1, force: 1 },
    { x: midpoint.x + distance / 2, y: midpoint.y, id: 1, radiusX: 1, radiusY: 1, force: 1 },
  ];
  const first = points(startDistance);
  const contacts = [{ ...first[0], x: first[0].x - 1 }, { ...first[1], x: first[1].x + 1 }];
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [contacts[0]] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: contacts });
  await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: first });
  await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(endDistance) });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await delay(200);
  return rect.height;
}

async function wheel(deltaY, xRatio = 0.2, yRatio = 0.8) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible for a wheel gesture');
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: rect.left + rect.width * xRatio,
    y: rect.top + rect.height * yRatio,
    deltaY,
    deltaX: 0,
  });
  await delay(150);
}

function assertPoseNear(actual, expected, message) {
  for (const key of ['theta', 'phi', 'distance', 'x', 'z']) {
    assert.ok(Math.abs(actual[key] - expected[key]) < 1e-4, `${message}: ${key} expected ${expected[key]}, got ${actual[key]}`);
  }
}

async function assertPinchPair(mode, description) {
  const activeMode = await evaluate(`document.querySelector('[data-testid="camera-test-mode"]')?.textContent`);
  assert.equal(activeMode, mode, `${description}: expected ${mode} mode to be selected`);
  const beforeIn = await pose();
  await pinch(100, 200);
  const zoomedIn = await waitForPoseChange(beforeIn, `${description} spread pinch`);
  assertPoseNear(zoomedIn, { ...beforeIn, distance: beforeIn.distance / 2 }, `${description} spread pinch should zoom in without shifting focus or angles`);
  assert.ok(zoomedIn.distance < beforeIn.distance, `${description}: spreading fingers should zoom in`);

  const beforeOut = await pose();
  await pinch(200, 100);
  const zoomedOut = await waitForPoseChange(beforeOut, `${description} pinch-together`);
  assertPoseNear(zoomedOut, { ...beforeOut, distance: beforeOut.distance * 2 }, `${description} pinch-together should zoom out without shifting focus or angles`);
  assert.ok(zoomedOut.distance > beforeOut.distance, `${description}: bringing fingers together should zoom out`);
}

function expectedPan(start, dx, dy, height) {
  const worldPerPixel = (2 * Math.max(2.5, start.distance) * Math.tan(21 * Math.PI / 180)) / Math.max(180, height);
  const sinPhi = Math.max(0.15, Math.sin(start.phi));
  return {
    ...start,
    x: start.x - dx * worldPerPixel * Math.cos(start.theta) - dy * worldPerPixel * Math.sin(start.theta) / sinPhi,
    z: start.z + dx * worldPerPixel * Math.sin(start.theta) - dy * worldPerPixel * Math.cos(start.theta) / sinPhi,
  };
}

function assertVerticalPanFollowsPointer(actual, start, dy, message) {
  const screenVerticalBoardMotion = (actual.x - start.x) * Math.sin(start.theta)
    + (actual.z - start.z) * Math.cos(start.theta);
  assert.ok(screenVerticalBoardMotion * dy < 0, `${message}: the map should follow the vertical pointer drag`);
}

try {
  if (!process.env.CAMERA_TEST_BASE_URL) {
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
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await cdp('Page.navigate', { url: `${baseUrl}/camera-test?platform=web` });

  await waitFor(
    `(() => {
      const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
      const canvas = document.querySelector('canvas');
      return input && canvas && canvas.width > 0 && canvas.height > 0;
    })()`,
    'the live 3D canvas and mouse input overlay',
  );
  await waitFor(
    `document.querySelector('[data-testid="camera-test-pose"]')?.textContent !== 'No camera gesture recorded'`,
    'the initial camera pose',
  );
  // The pose callback can arrive just before the first complete status-bar render.
  await delay(250);
  let previousDrawingBuffer = await assertRendererViewportSynced('initial isometric mount');
  let statusPose = await pose();
  await assertStatusIndicatorsVisible('the initial isometric view', statusPose);
  await click('camera-test-use-transparent-glb');
  await waitFor(
    `document.querySelector('[data-testid="camera-test-glb-loaded"]')?.textContent === 'glb'`,
    'the transparent GLB model to load',
  );
  await assertStatusIndicatorsVisible('the initial view with the transparent GLB', await pose(), true);
  const statusStartPose = statusPose;
  await drag(70, -55);
  statusPose = await waitForPoseChange(statusStartPose, 'the first status-bar camera tilt');
  await assertStatusIndicatorsVisible('the first tilted view', statusPose, true);
  const secondStatusStartPose = statusPose;
  await drag(-110, 38);
  statusPose = await waitForPoseChange(secondStatusStartPose, 'the second status-bar camera tilt');
  await assertStatusIndicatorsVisible('the second tilted view', statusPose, true);

  await evaluate(`(() => {
    window.__cameraMouseEvents = [];
    window.__cameraTouchEvents = [];
    const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
    for (const type of ['pointerdown', 'mousedown', 'pointermove', 'mousemove', 'pointerup', 'mouseup']) {
      input.addEventListener(type, event => window.__cameraMouseEvents.push({ type, buttons: event.buttons, x: event.clientX, y: event.clientY }));
    }
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      input.addEventListener(type, event => window.__cameraTouchEvents.push({
        type, touches: event.touches.length,
        points: Array.from(event.touches, touch => ({ x: touch.clientX, y: touch.clientY })),
      }), { passive: true });
    }
  })()`);

  // Two-touch gestures must zoom without introducing pan/orbit motion in either
  // control mode, both at the exact reset pose and after tilting the camera.
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the exact top-down camera reset before pinch testing',
  );
  await assertPinchPair('orbit', 'Reset pose in orbit mode');
  await click('camera-test-pan');
  await assertPinchPair('pan', 'Reset pose in pan mode');
  const touchEvents = await evaluate('window.__cameraTouchEvents');
  assert.ok(touchEvents.some(event => event.type === 'touchstart' && event.touches === 2)
    && touchEvents.some(event => event.type === 'touchmove' && event.touches === 2)
    && touchEvents.some(event => event.type === 'touchend' && event.touches === 0),
  `The browser must deliver real two-finger touch events; got ${JSON.stringify(touchEvents)}`);
  await click('camera-test-orbit');

  // Orbit with a mouse drag to set a real tilted pose; orbit must change only angles.
  const initialPose = await pose();
  await drag(70, -55);
  const orbitPose = await waitForPoseChange(initialPose, 'the orbit gesture result');
  const mouseEvents = await evaluate('window.__cameraMouseEvents');
  assert.ok(mouseEvents.some(event => event.type === 'mousedown')
    && mouseEvents.some(event => event.type === 'mousemove' && event.buttons === 1)
    && mouseEvents.some(event => event.type === 'mouseup'), 'The browser must deliver a complete primary-button mouse drag');
  assert.ok(Math.abs(orbitPose.theta - initialPose.theta) > 0.2,
    `Orbit drag should change the horizontal camera angle; got ${JSON.stringify(orbitPose)}`);
  assert.ok(Math.abs(orbitPose.phi - initialPose.phi) > 0.2, 'Orbit drag should visibly tilt the camera');
  assert.equal(orbitPose.x, initialPose.x, 'Orbit must preserve the initial board focus x');
  assert.equal(orbitPose.z, initialPose.z, 'Orbit must preserve the initial board focus z');

  // Middle mouse always uses the camera mode opposite the selected toolbar mode,
  // even when the gesture starts over the combatant token.
  const tokenBeforeMiddleDrag = await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  );
  let middleStart = await pose();
  let middleHeight = await middleDrag(52, 34);
  let middleResult = await waitForPoseChange(middleStart, 'middle-mouse panning while orbit mode is selected');
  assertPoseNear(middleResult, expectedPan(middleStart, 52, 34, middleHeight),
    'Middle mouse in orbit mode should pan the board');
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    tokenBeforeMiddleDrag,
    'Middle mouse camera movement must not move the combatant token',
  );

  await click('camera-test-pan');
  middleStart = await pose();
  await middleDrag(43, -31);
  middleResult = await waitForPoseChange(middleStart, 'middle-mouse orbiting while pan mode is selected');
  assert.ok(Math.abs(middleResult.theta - middleStart.theta) > 0.1
    && Math.abs(middleResult.phi - middleStart.phi) > 0.1,
  'Middle mouse in pan mode should orbit the camera');
  assert.equal(middleResult.x, middleStart.x, 'Middle mouse orbit should preserve board focus x');
  assert.equal(middleResult.z, middleStart.z, 'Middle mouse orbit should preserve board focus z');
  await click('camera-test-orbit');

  await assertPinchPair('orbit', 'Tilted pose in orbit mode');
  await click('camera-test-pan');
  await assertPinchPair('pan', 'Tilted pose in pan mode');

  // Pan at the first tilted angle and check the actual camera focus follows the expected board-plane mapping.
  let start = await pose();
  let height = await drag(94, 68);
  let actual = await waitForPoseChange(start, 'panning at the first tilt');
  assertPoseNear(actual, expectedPan(start, 94, 68, height), 'Pan at first tilt');
  assert.ok(Math.abs(actual.x - start.x) > 1e-4 && Math.abs(actual.z - start.z) > 1e-4,
    'Horizontal and vertical mouse movement should both move the board focus');

  // Orbit again to a second tilt, then verify vertical-dominant and reverse-horizontal panning there too.
  await click('camera-test-orbit');
  const beforeSecondOrbit = await pose();
  await drag(-35, -32);
  const secondOrbit = await waitForPoseChange(beforeSecondOrbit, 'the second orbit gesture');
  assert.ok(Math.abs(secondOrbit.phi - beforeSecondOrbit.phi) > 0.1, 'Second orbit drag should produce another camera tilt');
  assert.equal(secondOrbit.x, beforeSecondOrbit.x, 'Orbit should preserve focus x');
  assert.equal(secondOrbit.z, beforeSecondOrbit.z, 'Orbit should preserve focus z');

  await click('camera-test-pan');
  start = await pose();
  height = await drag(-76, 103);
  actual = await waitForPoseChange(start, 'panning at the second tilt');
  assertPoseNear(actual, expectedPan(start, -76, 103, height), 'Pan at second tilt');
  assert.ok(Math.abs(actual.x - start.x) > 1e-4 && Math.abs(actual.z - start.z) > 1e-4,
    'Reverse horizontal and vertical movement should both move the board focus at the second tilt');
  assertVerticalPanFollowsPointer(actual, start, 103, 'Pan at second tilt');

  start = await pose();
  height = await drag(0, -89);
  actual = await waitForPoseChange(start, 'upward panning at the second tilt');
  assertPoseNear(actual, expectedPan(start, 0, -89, height), 'Upward pan at second tilt');
  assertVerticalPanFollowsPointer(actual, start, -89, 'Upward pan at second tilt');

  // Reset and check both vertical drag directions, then verify horizontal pan is unchanged.
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the exact top-down camera reset',
  );
  await click('camera-test-pan');
  start = await pose();
  height = await drag(0, 72);
  actual = await waitForPoseChange(start, 'downward panning after reset');
  assertPoseNear(actual, expectedPan(start, 0, 72, height), 'Downward pan after reset');
  assert.ok(actual.z < start.z, 'Dragging down at reset should move the visible battlefield down');
  assertVerticalPanFollowsPointer(actual, start, 72, 'Downward pan after reset');

  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the second exact top-down camera reset',
  );
  start = await pose();
  height = await drag(0, -72);
  actual = await waitForPoseChange(start, 'upward panning after reset');
  assertPoseNear(actual, expectedPan(start, 0, -72, height), 'Upward pan after reset');
  assert.ok(actual.z > start.z, 'Dragging up at reset should move the visible battlefield up');
  assertVerticalPanFollowsPointer(actual, start, -72, 'Upward pan after reset');

  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the third exact top-down camera reset',
  );
  start = await pose();
  height = await drag(72, 0);
  actual = await waitForPoseChange(start, 'horizontal panning after reset');
  assertPoseNear(actual, expectedPan(start, 72, 0, height), 'Horizontal pan after reset');
  assert.ok(actual.x < start.x, 'Horizontal panning direction should remain unchanged');

  await click('camera-test-lock');
  start = await pose();
  const releaseCount = await evaluate('window.__cameraMouseEvents.filter(event => event.type === "mouseup").length');
  await drag(120, -90);
  await waitFor(
    `window.__cameraMouseEvents.filter(event => event.type === "mouseup").length > ${releaseCount}`,
    'the locked mouse release',
  );
  actual = await pose();
  assertPoseNear(actual, start, 'Placement lock');

  // In placement mode, map gestures still control the camera while only the preview token can move.
  await click('camera-test-lock');
  await click('camera-test-placement');
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the centered top-down camera pose before placement gestures',
  );
  const tokenCellBeforePlacementGestures = await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  );
  let placementPose = await pose();
  await drag(72, -44, 0.2, 0.8);
  let placementCamera = await waitForPoseChange(placementPose, 'panning/orbiting while placing a combatant');
  assert.notEqual(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    '',
    'Placement gestures should preserve a combatant on the board',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    tokenCellBeforePlacementGestures,
    'Dragging empty board space must move the camera, not the preview token',
  );

  placementPose = await pose();
  await pinch(100, 160, 0.2, 0.8);
  placementCamera = await waitForPoseChange(placementPose, 'pinch-zooming while placing a combatant');
  assert.notEqual(placementCamera.distance, placementPose.distance, 'Pinching during placement should zoom the camera');
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    tokenCellBeforePlacementGestures,
    'Pinching must not move the preview token',
  );

  placementPose = await pose();
  await wheel(120);
  placementCamera = await waitForPoseChange(placementPose, 'mouse-wheel zoom while placing a combatant');
  assert.notEqual(placementCamera.distance, placementPose.distance, 'Mouse-wheel scrolling during placement should zoom the camera');
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    tokenCellBeforePlacementGestures,
    'Mouse-wheel zoom must not move the preview token',
  );

  // Dragging directly on the preview token still moves it without changing the camera.
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the reset camera pose before direct token dragging',
  );
  const tokenCellBeforeDrag = await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  );
  const poseBeforeTokenDrag = await pose();
  const dropCountBeforeCancel = await evaluate(
    `Number(document.querySelector('[data-testid="camera-test-drop-count"]')?.textContent)`,
  );
  await cancelTokenDrag({ q: 12, r: 8 }, 'Canceled placement');
  const dropCountAfterCancel = await evaluate(
    `Number(document.querySelector('[data-testid="camera-test-drop-count"]')?.textContent)`,
  );
  assert.equal(dropCountAfterCancel, dropCountBeforeCancel, 'Canceled placement must not invoke the drop handler');
  start = await pose();
  height = await drag(38, 29);
  actual = await waitForPoseChange(start, 'panning after a canceled combatant drag');
  assertPoseNear(actual, expectedPan(start, 38, 29, height), 'Pan after canceled combatant drag');
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the centered top-down camera pose after pan recovery',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    tokenCellBeforeDrag,
    'The canceled drag must leave the combatant in its original cell before the normal placement check',
  );
  assertPoseNear(await pose(), poseBeforeTokenDrag, 'A reset after the canceled drag must restore the initial placement camera');
  await dragTokenToCell({ q: 12, r: 9 }, 'Placement preview token drag');
  const poseAfterTokenDrag = await pose();
  assertPoseNear(poseAfterTokenDrag, poseBeforeTokenDrag, 'Placement preview token drag');

  // Repeat placement after orbiting and at both closer and farther zoom levels.
  await click('camera-test-orbit');
  const poseBeforeAngledDrag = await pose();
  await drag(48, -34);
  const angledPose = await waitForPoseChange(poseBeforeAngledDrag, 'the angled placement camera pose');
  assert.ok(Math.abs(angledPose.theta - poseBeforeAngledDrag.theta) > 0.2
    && Math.abs(angledPose.phi - Math.PI / 2) > 0.1, 'Placement test must use a genuinely angled camera');
  assert.equal(angledPose.x, poseBeforeAngledDrag.x, 'Orbit before placement should preserve focus x');
  assert.equal(angledPose.z, poseBeforeAngledDrag.z, 'Orbit before placement should preserve focus z');
  await assertObstacleVisible('angled camera orbit', angledPose);
  await dragTokenToCell({ q: 11, r: 9 }, 'Angled camera orbit placement');

  let zoomStart = await pose();
  await pinch(100, 200);
  let zoomedPose = await waitForPoseChange(zoomStart, 'zooming in before angled placement');
  assertPoseNear(zoomedPose, { ...zoomStart, distance: zoomStart.distance / 2 }, 'Angled placement zoom-in');
  assert.ok(zoomedPose.distance < poseBeforeAngledDrag.distance, 'First placement drag must be zoomed in');
  await dragTokenToCell({ q: 10, r: 9 }, 'Angled zoomed-in placement');

  // Two zoom-out pinches put the view beyond its starting distance.
  zoomStart = await pose();
  await pinch(200, 100);
  zoomedPose = await waitForPoseChange(zoomStart, 'first zoom-out before angled placement');
  assertPoseNear(zoomedPose, { ...zoomStart, distance: zoomStart.distance * 2 }, 'First angled placement zoom-out');
  zoomStart = await pose();
  await pinch(200, 100);
  zoomedPose = await waitForPoseChange(zoomStart, 'second zoom-out before angled placement');
  assertPoseNear(zoomedPose, { ...zoomStart, distance: zoomStart.distance * 2 }, 'Second angled placement zoom-out');
  assert.ok(zoomedPose.distance > poseBeforeAngledDrag.distance, 'Second placement drag must be zoomed out');
  await dragTokenToCell({ q: 9, r: 7 }, 'Angled zoomed-out placement');

  // Resize the same mounted board through phone portrait and landscape, then
  // confirm the token stays on its grid cell and camera gestures still work.
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 400, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().height > element.getBoundingClientRect().width; })()`,
    'the mounted board to resize into phone portrait',
  );
  let resizedDrawingBuffer = await assertRendererViewportSynced('phone portrait resize');
  assert.notDeepEqual(resizedDrawingBuffer, previousDrawingBuffer,
    'The GL drawing buffer should resize with the mounted portrait board');
  previousDrawingBuffer = resizedDrawingBuffer;
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the centered camera pose before the orientation resize check',
  );
  await click('camera-test-pan');
  let orientationRect = await boardRect();
  assert.ok(orientationRect.width > 0 && orientationRect.height > 0);
  assert.ok(orientationRect.width < orientationRect.height,
    `Expected a phone portrait board, got ${orientationRect.width}x${orientationRect.height}`);
  const portraitTokenCell = await evaluate(
    `document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`,
  );
  const portraitPose = await pose();
  const portraitToken = portraitTokenCell.split(',').map(Number);
  const portraitPosition = await projectBoardCell(portraitPose, { q: portraitToken[0], r: portraitToken[1] });
  assert.ok(portraitPosition.x >= orientationRect.left && portraitPosition.x <= orientationRect.left + orientationRect.width
    && portraitPosition.y >= orientationRect.top && portraitPosition.y <= orientationRect.top + orientationRect.height,
  'The combatant should remain visible inside the portrait board');
  await assertObstacleVisible('phone portrait', portraitPose);
  await dragTokenToCell({ q: 10, r: 9 }, 'Portrait orientation grid placement');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 800, height: 400, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().width > element.getBoundingClientRect().height; })()`,
    'the mounted board to resize into landscape',
  );
  resizedDrawingBuffer = await assertRendererViewportSynced('phone landscape resize');
  assert.notDeepEqual(resizedDrawingBuffer, previousDrawingBuffer,
    'The GL drawing buffer should resize with the mounted landscape board');
  previousDrawingBuffer = resizedDrawingBuffer;
  orientationRect = await boardRect();
  assert.ok(orientationRect.width > orientationRect.height,
    `Expected a phone landscape board, got ${orientationRect.width}x${orientationRect.height}`);
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    '10,9',
    'Resizing to landscape must preserve the token grid cell',
  );
  let orientationPose = await pose();
  let tokenPosition = await projectBoardCell(orientationPose, { q: 10, r: 9 });
  assert.ok(tokenPosition.x >= orientationRect.left && tokenPosition.x <= orientationRect.left + orientationRect.width
    && tokenPosition.y >= orientationRect.top && tokenPosition.y <= orientationRect.top + orientationRect.height,
  'The combatant should remain visible inside the landscape board');
  await assertObstacleVisible('phone landscape', orientationPose);
  let orientationStart = orientationPose;
  await drag(54, 36);
  orientationPose = await waitForPoseChange(orientationStart, 'panning after the landscape resize');
  assert.ok(Math.abs(orientationPose.x - orientationStart.x) > 1e-4
    || Math.abs(orientationPose.z - orientationStart.z) > 1e-4,
  'Panning should remain available after the landscape resize');
  orientationStart = orientationPose;
  await wheel(-120);
  orientationPose = await waitForPoseChange(orientationStart, 'zooming after the landscape resize');
  assert.ok(orientationPose.distance < orientationStart.distance,
    'Zooming should remain available after the landscape resize');
  await dragTokenToCell({ q: 11, r: 9 }, 'Landscape orientation grid placement');
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the centered camera pose before returning to portrait',
  );

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 400, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().height > element.getBoundingClientRect().width; })()`,
    'the mounted board to resize back into portrait',
  );
  resizedDrawingBuffer = await assertRendererViewportSynced('return to phone portrait');
  assert.notDeepEqual(resizedDrawingBuffer, previousDrawingBuffer,
    'The GL drawing buffer should resize when returning to portrait');
  orientationRect = await boardRect();
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="camera-test-token-cell"]')?.textContent`),
    '11,9',
    'Resizing back to portrait must preserve the token grid cell',
  );
  orientationPose = await pose();
  tokenPosition = await projectBoardCell(orientationPose, { q: 11, r: 9 });
  assert.ok(tokenPosition.x >= orientationRect.left && tokenPosition.x <= orientationRect.left + orientationRect.width
    && tokenPosition.y >= orientationRect.top && tokenPosition.y <= orientationRect.top + orientationRect.height,
  'The combatant should remain visible inside the portrait board after returning from landscape');
  await assertObstacleVisible('portrait after landscape', orientationPose);
  orientationStart = orientationPose;
  await drag(40, -28);
  orientationPose = await waitForPoseChange(orientationStart, 'panning after returning to portrait');
  assert.ok(Math.abs(orientationPose.x - orientationStart.x) > 1e-4
    || Math.abs(orientationPose.z - orientationStart.z) > 1e-4,
  'Panning should remain available after returning to portrait');
  orientationStart = orientationPose;
  await wheel(120);
  orientationPose = await waitForPoseChange(orientationStart, 'zooming after returning to portrait');
  assert.ok(orientationPose.distance > orientationStart.distance,
    'Zooming should remain available after returning to portrait');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().width > 800; })()`,
    'the camera test board to return to a wide browser viewport',
  );

  // The square-grid fixture must use square world coordinates for both the
  // obstacle-pixel projection and the ground-plane placement gesture.
  await click('camera-test-use-square-grid');
  await waitFor(
    `document.querySelector('[data-testid="camera-test-grid"]')?.textContent === 'square'`,
    'the square-grid obstacle fixture',
  );
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the top-down camera pose for square-grid alignment checks',
  );
  await assertObstacleVisible('wide square-grid fixture', await pose(), 'square');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 400, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().height > element.getBoundingClientRect().width; })()`,
    'the square-grid board to resize into phone portrait',
  );
  await assertRendererViewportSynced('square-grid phone portrait resize');
  await assertObstacleVisible('square-grid phone portrait', await pose(), 'square');
  await dragTokenToCell({ q: 10, r: 10 }, 'Square-grid portrait placement', 'square');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 800, height: 400, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().width > element.getBoundingClientRect().height; })()`,
    'the square-grid board to resize into phone landscape',
  );
  await assertRendererViewportSynced('square-grid phone landscape resize');
  await assertObstacleVisible('square-grid phone landscape', await pose(), 'square');
  await dragTokenToCell({ q: 11, r: 10 }, 'Square-grid landscape placement', 'square');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await waitFor(
    `(() => { const element = document.querySelector('[data-testid="tactical-3d-board-input"]'); return element && element.getBoundingClientRect().width > 800; })()`,
    'the camera test board to return to a wide browser viewport after square-grid checks',
  );
  await click('camera-test-use-square-grid');
  await waitFor(
    `document.querySelector('[data-testid="camera-test-grid"]')?.textContent === 'hex'`,
    'the hex-grid fixture before the overlap test',
  );

  await click('camera-test-orbit');
  await click('camera-test-reset');
  await waitFor(
    `(() => { const text = document.querySelector('[data-testid="camera-test-pose"]')?.textContent; return text && Math.abs(JSON.parse(text).phi - Math.PI / 2) < 1e-6; })()`,
    'the top-down camera pose before setting the overlap angle',
  );
  const overlapPoseStart = await pose();
  await drag(-65, -132);
  const overlapPose = await waitForPoseChange(overlapPoseStart, 'the angled overlap camera pose');
  assert.ok(Math.abs(overlapPose.theta - 0.52) < 0.02 && Math.abs(overlapPose.phi - 0.78) < 0.02,
    `The overlap fixture needs a shallow camera angle; got ${JSON.stringify(overlapPose)}`);
  await assertOverlappingStatusBarsRespectStandeeAlpha(overlapPose);

  const webglAvailable = await evaluate(`(() => {
    const canvas = document.querySelector('canvas');
    return !!canvas && (!!canvas.getContext('webgl2') || !!canvas.getContext('webgl') || !!canvas.getContext('experimental-webgl'));
  })()`);
  assert.equal(webglAvailable, true, 'The browser test must use a live WebGL canvas');
  console.log('Browser camera tests passed: touch and mouse pan/zoom, angled combatant placement, placement lock, hex and square obstacle/token alignment across portrait and landscape resizes, and health/AP occlusion through standee alpha.');
} catch (error) {
  failWithServerOutput(error);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  try {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    console.warn(`Could not fully remove the temporary Chromium profile: ${error}`);
  }
}
