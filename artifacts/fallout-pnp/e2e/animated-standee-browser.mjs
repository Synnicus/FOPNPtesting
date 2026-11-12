import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.ANIMATED_STANDEE_TEST_PORT ?? 8098);
const baseUrl = process.env.ANIMATED_STANDEE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-animated-standee-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
const browserErrors = [];
let serverOutput = '';

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/animated-standee-test?platform=web`);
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
    if (message.method === 'Runtime.exceptionThrown') {
      browserErrors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      browserErrors.push(message.params.args.map(argument => argument.value ?? argument.description).join(' '));
    }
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

async function waitFor(expression, description, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch {}
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}\n${serverOutput}`);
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
  const pixels = Buffer.alloc(height * stride);
  let sourceOffset = 0;
  const paeth = (a, b, c) => {
    const estimate = a + b - c;
    const da = Math.abs(estimate - a), db = Math.abs(estimate - b), dc = Math.abs(estimate - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[sourceOffset++];
    const rowOffset = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[sourceOffset++];
      const left = x >= channels ? pixels[rowOffset + x - channels] : 0;
      const above = y > 0 ? pixels[rowOffset + x - stride] : 0;
      const upperLeft = y > 0 && x >= channels ? pixels[rowOffset + x - stride - channels] : 0;
      pixels[rowOffset + x] = filter === 0 ? value
        : filter === 1 ? value + left
          : filter === 2 ? value + above
            : filter === 3 ? value + Math.floor((left + above) / 2)
              : filter === 4 ? value + paeth(left, above, upperLeft)
                : (() => { throw new Error(`Unsupported PNG filter ${filter}`); })();
    }
  }
  return { width, height, channels, stride, pixels };
}

async function captureStandeeColors() {
  const geometry = await evaluate(`(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas || !canvas.width) return null;
    const bounds = canvas.getBoundingClientRect();
    const poseText = document.querySelector('[data-testid="animated-standee-camera-pose"]')?.textContent;
    if (!poseText || poseText === 'null') return null;
    return { rect: { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }, pose: JSON.parse(poseText) };
  })()`);
  assert.ok(geometry, 'Expected a rendered WebGL canvas and camera pose');
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const image = decodePng(Buffer.from(data, 'base64'));
  const { rect, pose } = geometry;
  const scaleX = image.width / rect.width;
  const scaleY = image.height / rect.height;
  const horizontal = pose.distance * Math.cos(pose.phi);
  const cameraPosition = {
    x: pose.x + horizontal * Math.sin(pose.theta),
    y: pose.distance * Math.sin(pose.phi),
    z: pose.z + horizontal * Math.cos(pose.theta),
  };
  const normalize = vector => {
    const length = Math.hypot(vector.x, vector.y, vector.z);
    return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
  };
  const forward = normalize({ x: pose.x - cameraPosition.x, y: -cameraPosition.y, z: pose.z - cameraPosition.z });
  const right = normalize({ x: -forward.z, y: 0, z: forward.x });
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const offset = { x: 0, y: 0.8 - cameraPosition.y, z: 0 };
  offset.x = 4 - cameraPosition.x;
  offset.z = 4 - cameraPosition.z;
  const depth = offset.x * forward.x + offset.y * forward.y + offset.z * forward.z;
  const tangent = Math.tan(21 * Math.PI / 180);
  const ndcX = (offset.x * right.x + offset.y * right.y + offset.z * right.z)
    / (depth * tangent * (rect.width / rect.height));
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  const centerX = Math.round((rect.left + (ndcX + 1) * rect.width / 2) * scaleX);
  const centerY = Math.round((rect.top + (1 - ndcY) * rect.height / 2) * scaleY);
  const counts = { red: 0, green: 0, blue: 0, yellow: 0 };
  const canvasCounts = { red: 0, green: 0, blue: 0, yellow: 0 };
  const countPixel = (target, r, g, b) => {
    if (r > 90 && r > g * 1.45 && r > b * 1.45) target.red += 1;
    if (g > 90 && g > r * 1.35 && g > b * 1.2) target.green += 1;
    if (b > 90 && b > r * 1.35 && b > g * 1.1) target.blue += 1;
    if (r > 110 && g > 110 && b < Math.min(r, g) * 0.55) target.yellow += 1;
  };
  for (let y = Math.max(0, Math.round(rect.top * scaleY)); y < Math.min(image.height, Math.round((rect.top + rect.height) * scaleY)); y += 1) {
    for (let x = Math.max(0, Math.round(rect.left * scaleX)); x < Math.min(image.width, Math.round((rect.left + rect.width) * scaleX)); x += 1) {
      const offset = y * image.stride + x * image.channels;
      countPixel(canvasCounts, image.pixels[offset], image.pixels[offset + 1], image.pixels[offset + 2]);
    }
  }
  for (let y = Math.max(0, centerY - 120); y <= Math.min(image.height - 1, centerY + 120); y += 1) {
    for (let x = Math.max(0, centerX - 80); x <= Math.min(image.width - 1, centerX + 80); x += 1) {
      const offset = y * image.stride + x * image.channels;
      const r = image.pixels[offset], g = image.pixels[offset + 1], b = image.pixels[offset + 2];
      countPixel(counts, r, g, b);
    }
  }
  return { ...counts, canvasCounts };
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

async function observeBoth(first, second, description) {
  const seen = new Set();
  const deadline = Date.now() + 8_000;
  let latest;
  while (Date.now() < deadline && (seen.size < 2)) {
    latest = await captureStandeeColors();
    if (latest[first] > 30) seen.add(first);
    if (latest[second] > 30) seen.add(second);
    await delay(45);
  }
  assert.deepEqual([...seen].sort(), [first, second].sort(),
    `${description} should visibly upload both GIF frames; last sampled colors: ${JSON.stringify(latest)}`);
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
  if (!process.env.ANIMATED_STANDEE_TEST_BASE_URL) {
    expo = spawn('pnpm', ['exec', 'expo', 'start', '--web', '--localhost', '--port', String(port)], {
      cwd: process.cwd(),
      env: { ...process.env, EXPO_PUBLIC_DOMAIN: process.env.EXPO_PUBLIC_DOMAIN ?? `127.0.0.1:${port}` },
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
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/animated-standee-test?platform=web` });
  await waitFor(
    `document.querySelector('[data-testid="animated-standee-state"]')
      && document.querySelector('canvas')?.width > 0
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > 0`,
    'the animated standee fixture and WebGL scene to render',
  );
  await delay(350);

  await observeBoth('red', 'green', 'enabled standee animation');

  const buildsBeforeToggle = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-toggle');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).enabled === false
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeToggle}`,
    'animation to turn off and rebuild the scene',
  );
  await delay(450);
  const staticSamples = [];
  for (let index = 0; index < 5; index += 1) {
    staticSamples.push(await captureStandeeColors());
    await delay(110);
  }
  assert.ok(staticSamples.every(sample => sample.red > 30),
    `Disabled animation should keep the first red frame visible: ${JSON.stringify(staticSamples)}; browser errors: ${JSON.stringify(browserErrors)}`);
  assert.ok(staticSamples.every(sample => sample.green === 0),
    `Disabled animation should never show the second green frame: ${JSON.stringify(staticSamples)}`);

  const buildsBeforeReenable = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-toggle');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).enabled === true
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeReenable}`,
    'animation to turn on again and rebuild the scene',
  );
  await observeBoth('red', 'green', 're-enabled standee animation');

  const buildsBeforeMapChange = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-change-map');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).columns === 10
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeMapChange}`,
    'the map to change and rebuild the 3D scene',
  );
  await observeBoth('red', 'green', 'animation after a map change');

  const buildsBeforeArtworkChange = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-replace-artwork');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).artworkIndex === 1
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeArtworkChange}`,
    'replacement standee artwork to rebuild the 3D scene',
  );
  await observeBoth('blue', 'yellow', 'replacement standee artwork');
  const replacement = await captureStandeeColors();
  assert.equal(replacement.red, 0, `Replaced artwork should not retain stale red texture pixels: ${JSON.stringify(replacement)}`);
  assert.equal(replacement.green, 0, `Replaced artwork should not retain stale green texture pixels: ${JSON.stringify(replacement)}`);

  console.log('Animated standee browser test passed: WebGL displayed both enabled GIF frames, stayed on frame one when disabled, and refreshed textures after map and artwork rebuilds.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
