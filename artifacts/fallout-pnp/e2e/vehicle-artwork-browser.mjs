import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateSync } from 'node:zlib';

const port = Number(process.env.VEHICLE_ARTWORK_TEST_PORT ?? 8097);
const baseUrl = process.env.VEHICLE_ARTWORK_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const builtInOnly = process.env.VEHICLE_ARTWORK_TEST_BUILTIN_ONLY === '1';
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-vehicle-artwork-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
let serverOutput = '';

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/vehicle-artwork-test?platform=web`);
      if (response.ok) return;
      lastError = new Error(`Expo returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for Expo web: ${lastError}\n${serverOutput}`);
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
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error(result.result?.description ?? result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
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
    const estimate = a + b - c;
    const da = Math.abs(estimate - a), db = Math.abs(estimate - b), dc = Math.abs(estimate - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[sourceOffset++];
    const rowOffset = y * stride;
    for (let x = 0; x < stride; x++) {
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

async function screenshot() {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true });
  return decodePng(Buffer.from(data, 'base64'));
}

function projectPoint(camera, rect, world) {
  const horizontal = camera.distance * Math.cos(camera.phi);
  const cameraPosition = {
    x: camera.x + horizontal * Math.sin(camera.theta),
    y: camera.distance * Math.sin(camera.phi),
    z: camera.z + horizontal * Math.cos(camera.theta),
  };
  const normalize = vector => {
    const length = Math.hypot(vector.x, vector.y, vector.z);
    return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
  };
  const forward = normalize({ x: camera.x - cameraPosition.x, y: -cameraPosition.y, z: camera.z - cameraPosition.z });
  const right = normalize({ x: -forward.z, y: 0, z: forward.x });
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const offset = {
    x: world.x - cameraPosition.x,
    y: world.y - cameraPosition.y,
    z: world.z - cameraPosition.z,
  };
  const depth = offset.x * forward.x + offset.y * forward.y + offset.z * forward.z;
  const tangent = Math.tan(21 * Math.PI / 180);
  const ndcX = (offset.x * right.x + offset.y * right.y + offset.z * right.z)
    / (depth * tangent * (rect.width / rect.height));
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  return {
    x: rect.left + (ndcX + 1) * rect.width / 2,
    y: rect.top + (1 - ndcY) * rect.height / 2,
  };
}

function imagePoint(camera, rect, cell, uv, y = 0.85) {
  return projectPoint(camera, rect, {
    x: cell.q + (uv.x - 0.5) * 2,
    y,
    z: cell.r + (uv.y - 0.5) * 2,
  });
}

function countNear(image, point, predicate, radius = 7) {
  let count = 0;
  const centerX = Math.round(point.x), centerY = Math.round(point.y);
  for (let y = Math.max(0, centerY - radius); y <= Math.min(image.height - 1, centerY + radius); y++) {
    for (let x = Math.max(0, centerX - radius); x <= Math.min(image.width - 1, centerX + radius); x++) {
      const index = y * image.stride + x * image.channels;
      if (predicate(image.rows[index], image.rows[index + 1], image.rows[index + 2])) count++;
    }
  }
  return count;
}

function colorBounds(image, center, predicate, radiusX = 80, radiusY = 100) {
  let minX = image.width, minY = image.height, maxX = -1, maxY = -1;
  for (let y = Math.max(0, Math.round(center.y) - radiusY); y <= Math.min(image.height - 1, Math.round(center.y) + radiusY); y++) {
    for (let x = Math.max(0, Math.round(center.x) - radiusX); x <= Math.min(image.width - 1, Math.round(center.x) + radiusX); x++) {
      const index = y * image.stride + x * image.channels;
      if (!predicate(image.rows[index], image.rows[index + 1], image.rows[index + 2])) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return maxX < 0 ? null : { width: maxX - minX + 1, height: maxY - minY + 1 };
}

async function stopProcess(process) {
  if (!process || process.exitCode !== null) return;
  process.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => process.once('exit', resolve)),
    delay(3000).then(() => process.kill('SIGKILL')),
  ]);
}

try {
  if (!process.env.VEHICLE_ARTWORK_TEST_BASE_URL) {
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
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl',
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--remote-allow-origins=*', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const debugPort = await waitForCdpPort();
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      console.error(`Browser exception: ${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`);
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      console.error(`Browser error: ${message.params.entry.text}`);
    }
  });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const initialRoute = builtInOnly ? 'vehicle-built-in-art-test' : 'vehicle-artwork-test';
  await cdp('Page.navigate', { url: `${baseUrl}/${initialRoute}?platform=web` });
  if (builtInOnly) {
    await waitFor(
      `(() => {
        const state = document.querySelector('[data-testid="vehicle-built-in-art-state"]')?.textContent;
        if (!state) return false;
        const parsed = JSON.parse(state);
        return parsed.artReady && parsed.builtInCatalogId === 'corvega_highwayman' && parsed.mode === '2d';
      })()`,
      'the spawned built-in Corvega and its composed art',
    );
  } else {
    await waitFor(
      `(() => {
        const canvas = document.querySelector('canvas');
        const pose = document.querySelector('[data-testid="vehicle-artwork-camera-pose"]')?.textContent;
        const cases = document.querySelector('[data-testid="vehicle-artwork-cases"]')?.textContent;
        const webpReady = document.querySelector('[data-testid="vehicle-artwork-webp-ready"]')?.textContent;
        return canvas?.width > 0 && canvas?.height > 0 && pose && pose !== 'null'
          && cases && webpReady === 'ready';
      })()`,
      'the 3D vehicle artwork scene and camera pose',
    ).catch(async error => {
      console.error(`Page state: ${JSON.stringify(await evaluate(`JSON.stringify({
        url: location.href,
        text: document.body.innerText.slice(0, 1000),
        canvas: [...document.querySelectorAll('canvas')].map(canvas => ({ width: canvas.width, height: canvas.height })),
        cases: document.querySelector('[data-testid="vehicle-artwork-cases"]')?.textContent ?? null,
        pose: document.querySelector('[data-testid="vehicle-artwork-camera-pose"]')?.textContent ?? null,
      })`))}`);
      throw error;
    });
  }
  await delay(500); // Allow async art decoding and a complete WebGL frame.

  if (!builtInOnly) {
  let cameraPose = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-artwork-camera-pose"]').textContent`,
  ));
  const cases = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-artwork-cases"]').textContent`,
  ));
  assert.deepEqual(cases.map(item => item.id), ['ring', 'narrow', 'disconnected']);
  assert.ok(cases.every(item => item.format === 'webp'),
    'The live 3D cases should use browser-encoded WebP skins');
  assert.equal(cameraPose.theta, 0.65);
  assert.equal(cameraPose.phi, 0.78);
  assert.equal(cameraPose.x, 6);
  assert.equal(cameraPose.z, 4);
  assert.ok(cameraPose.distance > 0, 'The browser layout should settle to a usable camera distance');
  const rect = await evaluate(`(() => {
    const canvas = document.querySelector('canvas');
    const bounds = canvas?.getBoundingClientRect();
    return bounds ? { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height } : null;
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'The 3D canvas should have visible browser bounds');

  const image = await screenshot();
  const sample = (cell, uv, predicate, label, y = 0.85) => {
    const point = imagePoint(cameraPose, rect, cell, uv, y);
    const count = countNear(image, point, predicate);
    if (!count) {
      const samples = [];
      for (let py = Math.max(0, Math.round(point.y) - 4); py <= Math.min(image.height - 1, Math.round(point.y) + 4); py++) {
        for (let px = Math.max(0, Math.round(point.x) - 4); px <= Math.min(image.width - 1, Math.round(point.x) + 4); px++) {
          const index = py * image.stride + px * image.channels;
          samples.push([image.rows[index], image.rows[index + 1], image.rows[index + 2]]);
        }
      }
      console.error(`${label} pixel debug at ${JSON.stringify(point)}: ${JSON.stringify(samples.slice(0, 20))}`);
    }
    assert.ok(count > 0, `${label} should be visible near its expected texture position (${count} matching pixels)`);
    return count;
  };

  const pink = (red, green, blue) => red > 90 && red > blue * 1.08 && blue > green * 1.35;
  const yellow = (red, green, blue) => red > 145 && green > 115 && blue < 135 && red > blue * 1.2;
  const orange = (red, green, blue) => red > 145 && red > green * 1.3 && green > blue * 1.25;
  const purple = (red, green, blue) => red > 100 && blue > 120 && blue > green * 1.3;
  const blue = (red, green, blue) => blue > 80 && blue > red * 1.15 && blue > green;
  const green = (red, green, blue) => green > 80 && green > red * 1.2 && green > blue;
  sample({ q: 3, r: 4 }, { x: 0.25, y: 0.5 }, pink, 'The magenta top wrap');
  sample({ q: 3, r: 4 }, { x: 0.5, y: 0.5 }, pink,
    'The enclosed transparent window backed with the sampled magenta fill');
  sample({ q: 3, r: 4 }, { x: 0.5, y: 0.22 },
    (red, green, blue) => red > 170 && green > 150 && blue > 125,
    'The narrow pale roof detail');
  sample({ q: 6, r: 4 }, { x: 0.3, y: 0.5 }, blue, 'The blue vehicle wrap');
  sample({ q: 6, r: 4 }, { x: 0.5, y: 0.5 }, yellow, 'The narrow yellow pinstripe');
  sample({ q: 6, r: 4 }, { x: 0.1, y: 0.5 }, orange,
    'The detached orange front detail');
  sample({ q: 9, r: 4 }, { x: 0.3, y: 0.5 }, green, 'The green vehicle wrap');
  sample({ q: 9, r: 4 }, { x: 0.5, y: 0.5 }, green,
    'The second enclosed transparent window backed with the sampled green fill');
  sample({ q: 9, r: 4 }, { x: 0.1, y: 0.5 }, purple,
    'The disconnected purple mirror');

  for (const side of [
    { cell: { q: 3, r: 4 }, localX: 0.72, matches: pink, color: 'magenta' },
    { cell: { q: 6, r: 4 }, localX: 0.55, matches: blue, color: 'blue' },
    { cell: { q: 9, r: 4 }, localX: 0.63, matches: green, color: 'green' },
  ]) {
    const sidePoint = projectPoint(cameraPose, rect, {
      x: side.cell.q + side.localX,
      y: 0.45,
      z: side.cell.r,
    });
    const sidePixels = countNear(image, sidePoint, side.matches, 9);
    assert.ok(sidePixels > 0,
      `The ${side.color} extrusion side should render below its aligned top silhouette (${sidePixels} matching pixels)`);
  }
  const flatPoint = projectPoint(cameraPose, rect, { x: 10, y: 0.45, z: 6 });
  const flatGreen = (red, green, blue) => green > 105 && green > red * 1.25 && green > blue * 1.12;
  assert.ok(countNear(image, flatPoint, flatGreen, 8) > 0,
    'The flat obstacle extrusion should retain its visible green artwork');
  const wallCenter = { x: 6, y: 0.5, z: 5.5 };
  const wallRed = (red, green, blue) => red > 115 && red > green * 1.45 && red > blue * 1.3;
  const wallCyan = (red, green, blue) => green > 135 && blue > 130 && green > red * 1.18 && blue > red * 1.18;
  const wallOutside = (camera, currentImage, sideLabel) => {
    const redPoints = [0.24, 0.76].map(u => projectPoint(camera, rect, {
      x: wallCenter.x + u - 0.5, y: wallCenter.y, z: wallCenter.z,
    }));
    const wallPixels = redPoints.reduce((total, point) => total + countNear(currentImage, point, wallRed, 8), 0);
    assert.ok(wallPixels > 0, `The red cutout wall artwork should render from the ${sideLabel} (${wallPixels} pixels)`);
    const holePoint = projectPoint(camera, rect, wallCenter);
    assert.ok(countNear(currentImage, holePoint, wallRed, 5) < 20,
      `The transparent wall cutout should remain open from the ${sideLabel}`);
    const outsidePoint = projectPoint(camera, rect, {
      x: wallCenter.x - 0.85, y: wallCenter.y, z: wallCenter.z,
    });
    assert.ok(countNear(currentImage, outsidePoint, wallRed, 4) < 20,
      `The transparent border outside the wall silhouette should remain open from the ${sideLabel}`);
    assert.ok(colorBounds(currentImage, holePoint, wallCyan, 75, 75),
      `The cyan artwork detail should be visible from the ${sideLabel}`);
  };
  wallOutside(cameraPose, image, 'front');

  async function dragCamera(dx) {
    const input = await evaluate(`(() => {
      const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
      if (!element) return null;
      const bounds = element.getBoundingClientRect();
      return { x: bounds.left + bounds.width * 0.5, y: bounds.top + bounds.height * 0.5 };
    })()`);
    assert.ok(input, 'The 3D board input should be available for camera orbiting');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: input.x, y: input.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: input.x, y: input.y, button: 'left', buttons: 1, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: input.x + dx, y: input.y, button: 'left', buttons: 1,
    });
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: input.x + dx, y: input.y, button: 'left', buttons: 0, clickCount: 1,
    });
    await delay(350);
    cameraPose = JSON.parse(await evaluate(
      `document.querySelector('[data-testid="vehicle-artwork-camera-pose"]').textContent`,
    ));
    return cameraPose;
  }
  async function setWallThickness(testId, value) {
    const clicked = await evaluate(`(() => {
      const button = document.querySelector('[data-testid="${testId}"]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(clicked, true, `Expected the ${value} wall thickness control`);
    await waitFor(
      `JSON.parse(document.querySelector('[data-testid="vehicle-artwork-wall-state"]').textContent).thickness === ${value}`,
      `the wall thickness to update to ${value}`,
    );
    await delay(400);
  }

  cameraPose = await dragCamera(392); // Orbit to the opposite side of the vertical wall.
  assert.ok(Math.cos(cameraPose.theta) < -0.7, `The camera should face the wall's back side (${cameraPose.theta})`);
  wallOutside(cameraPose, await screenshot(), 'back');

  cameraPose = await dragCamera(-507); // Turn edge-on to compare the visible wall depth.
  assert.ok(Math.abs(Math.sin(cameraPose.theta)) > 0.95, `The camera should be edge-on to the wall (${cameraPose.theta})`);
  const sideCenter = projectPoint(cameraPose, rect, wallCenter);
  await setWallThickness('vehicle-artwork-wall-thin', 0.1);
  const thinBounds = colorBounds(await screenshot(), sideCenter, wallRed);
  assert.ok(thinBounds, 'The thin wall should have a visible colored side profile');
  await setWallThickness('vehicle-artwork-wall-thick', 0.4);
  const thickBounds = colorBounds(await screenshot(), sideCenter, wallRed);
  assert.ok(thickBounds, 'The thick wall should have a visible colored side profile');
  assert.ok(thickBounds.width > thinBounds.width * 1.7,
    `Increasing wall thickness should visibly widen its edge-on profile (${thinBounds.width}px to ${thickBounds.width}px)`);
  assert.ok(Math.abs(thickBounds.height - thinBounds.height) <= Math.max(8, thinBounds.height * 0.25),
    `Changing thickness should not materially change wall height (${thinBounds.height}px to ${thickBounds.height}px)`);

  async function assertArtworkWarning(kind, expectedText) {
    const opened = await evaluate(`(() => {
      const button = document.querySelector('[data-testid="vehicle-artwork-open-${kind}"]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(opened, true, `The ${kind} WebP editor case should open`);
    await waitFor(
      `document.querySelector('[data-testid="board-artwork-manager"]')?.innerText.includes(${JSON.stringify(expectedText)})`,
      `the ${kind} WebP warning`,
    );
    const closed = await evaluate(`(() => {
      const button = document.querySelector('[data-testid="board-artwork-manager-close"]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(closed, true, `The ${kind} WebP editor should close`);
    await waitFor(
      `!document.querySelector('[data-testid="board-artwork-manager"]')`,
      `the ${kind} WebP editor to close`,
    );
  }

  await assertArtworkWarning('transparent',
    'Transparent pixels detected: artwork-based 3D vehicle shape follows the image.');
  await assertArtworkWarning('opaque',
    'No transparent pixels detected: artwork-based 3D vehicle appears as a solid rectangular block.');
  await assertArtworkWarning('broken',
    'Transparency could not be confirmed: artwork-based 3D uses a side-silhouette and flat-art fallback, not a shape-matched extrusion.');
  }

  if (!builtInOnly) {
    await cdp('Page.navigate', { url: `${baseUrl}/vehicle-built-in-art-test?platform=web` });
  }
  await waitFor(
    `(() => {
      const state = document.querySelector('[data-testid="vehicle-built-in-art-state"]')?.textContent;
      if (!state) return false;
      const parsed = JSON.parse(state);
      return parsed.artReady && parsed.builtInCatalogId === 'corvega_highwayman' && parsed.mode === '2d';
    })()`,
    'the spawned built-in Corvega and its composed art',
  );
  const builtInState = () => evaluate(
    `JSON.parse(document.querySelector('[data-testid="vehicle-built-in-art-state"]').textContent)`,
  );
  const topState = await builtInState();
  assert.ok(topState.topDataUri?.startsWith('data:image/png;base64,'),
    'The spawned Corvega should resolve to bundled top-view art');
  assert.ok(topState.topColors.length > 0, 'The bundled top-view art should contain opaque pixels');

  const countPaletteInBounds = (frame, bounds, palette, radius = 12) => {
    const left = Math.max(0, Math.floor(bounds.left - radius));
    const right = Math.min(frame.width - 1, Math.ceil(bounds.right + radius));
    const top = Math.max(0, Math.floor(bounds.top - radius));
    const bottom = Math.min(frame.height - 1, Math.ceil(bounds.bottom + radius));
    let count = 0;
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const index = y * frame.stride + x * frame.channels;
        const red = frame.rows[index], green = frame.rows[index + 1], blue = frame.rows[index + 2];
        if (palette.some(([r, g, b]) =>
          Math.abs(red - r) <= 18 && Math.abs(green - g) <= 18 && Math.abs(blue - b) <= 18)) count++;
      }
    }
    return count;
  };

  const imageDetails = await evaluate(`(() => {
    const image = document.querySelector('[data-testid="tactical-board-token-art-browser-built-in-corvega"]');
    if (!image) return null;
    const bounds = image.getBoundingClientRect();
    return {
      href: image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? image.href?.baseVal ?? null,
      bounds: { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom },
    };
  })()`);
  assert.ok(imageDetails, 'The 2D tactical board should render a stable Corvega artwork image');
  assert.equal(imageDetails.href, topState.topDataUri,
    'The 2D combat token should display the built-in Corvega art, not generated fallback art');
  assert.ok(imageDetails.bounds.right > imageDetails.bounds.left
    && imageDetails.bounds.bottom > imageDetails.bounds.top,
  'The 2D Corvega artwork should occupy visible canvas bounds');
  await delay(300);
  const twoDFrame = await screenshot();
  const twoDPixels = countPaletteInBounds(twoDFrame, imageDetails.bounds, topState.topColors);
  assert.ok(twoDPixels >= 12,
    `The built-in Corvega artwork colors should appear in the 2D canvas (${twoDPixels} matching pixels)`);

  const switched = await evaluate(`(() => {
    const button = document.querySelector('[data-testid="vehicle-built-in-art-show-3d"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(switched, true, 'The browser fixture should expose a 3D combat-view switch');
  await waitFor(
    `(() => {
      const state = document.querySelector('[data-testid="vehicle-built-in-art-state"]')?.textContent;
      const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
      if (!state || !input) return false;
      const parsed = JSON.parse(state);
      const bounds = input.getBoundingClientRect();
      return parsed.mode === '3d' && parsed.cameraPose?.distance > 0 && bounds.width > 0 && bounds.height > 0;
    })()`,
    'the same spawned Corvega in the 3D combat view',
  );
  await delay(600);
  const threeDState = await builtInState();
  const threeDBounds = await evaluate(`(() => {
    const input = document.querySelector('[data-testid="tactical-3d-board-input"]');
    const bounds = input?.getBoundingClientRect();
    return bounds ? { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height } : null;
  })()`);
  assert.ok(threeDBounds, 'The 3D combat board should have visible bounds');
  const vehicleScreenPoint = projectPoint(threeDState.cameraPose, threeDBounds, {
    x: 4,
    y: 0.45,
    z: 4,
  });
  const threeDFrame = await screenshot();
  const threeDPixels = countPaletteInBounds(threeDFrame, {
    left: vehicleScreenPoint.x - 34,
    top: vehicleScreenPoint.y - 30,
    right: vehicleScreenPoint.x + 34,
    bottom: vehicleScreenPoint.y + 30,
  }, threeDState.topColors, 0);
  assert.ok(threeDPixels >= 12,
    `The Corvega's bundled top-view texture should be visible in the 3D combat scene (${threeDPixels} matching pixels)`);
  console.log(`Browser vehicle artwork passed: the spawned built-in Corvega rendered its bundled top art in 2D (${twoDPixels} matching pixels) and 3D (${threeDPixels} matching pixels).`);
  if (builtInOnly) {
    console.log('Built-in vehicle artwork browser check passed in both 2D and 3D combat views.');
  } else {
    console.log('Browser artwork check passed: transparent WebP skins, vehicle extrusion, editor warnings, and built-in Corvega art remained visible in both combat views.');
  }
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
