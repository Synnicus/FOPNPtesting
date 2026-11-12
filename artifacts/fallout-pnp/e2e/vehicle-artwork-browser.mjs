import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inflateSync } from 'node:zlib';

const port = Number(process.env.VEHICLE_ARTWORK_TEST_PORT ?? 8097);
const baseUrl = process.env.VEHICLE_ARTWORK_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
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
  await cdp('Page.navigate', { url: `${baseUrl}/vehicle-artwork-test?platform=web` });
  await waitFor(
    `(() => {
      const canvas = document.querySelector('canvas');
      const pose = document.querySelector('[data-testid="vehicle-artwork-camera-pose"]')?.textContent;
      const cases = document.querySelector('[data-testid="vehicle-artwork-cases"]')?.textContent;
      return canvas?.width > 0 && canvas?.height > 0 && pose && pose !== 'null' && cases;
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
  await delay(500); // Allow async art decoding and a complete WebGL frame.

  const cameraPose = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-artwork-camera-pose"]').textContent`,
  ));
  const cases = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="vehicle-artwork-cases"]').textContent`,
  ));
  assert.deepEqual(cases.map(item => item.id), ['ring', 'narrow', 'disconnected']);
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
  console.log('Browser vehicle-wrap check passed: all three transparent skins kept their top details, filled enclosed cutouts with sampled color, and rendered aligned extrusion sides.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
