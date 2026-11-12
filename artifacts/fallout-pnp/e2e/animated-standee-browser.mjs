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
  const { rect } = geometry;
  const scaleX = image.width / rect.width;
  const scaleY = image.height / rect.height;
  const canvasCounts = { red: 0, green: 0, blue: 0 };
  const countPixel = (target, r, g, b) => {
    if (r > 90 && r > g * 1.45 && r > b * 1.45) target.red += 1;
    if (g > 90 && g > r * 1.35 && g > b * 1.2) target.green += 1;
    if (b > 90 && b > r * 1.35 && b > g * 1.1) target.blue += 1;
    if (r > 100 && b > 100 && g < Math.min(r, b) * 0.65) target.magenta = (target.magenta ?? 0) + 1;
    if (g > 100 && b > 100 && r < Math.min(g, b) * 0.65) target.cyan = (target.cyan ?? 0) + 1;
  };
  const boardTop = Math.max(rect.top, 120);
  for (let y = Math.max(0, Math.round(boardTop * scaleY)); y < Math.min(image.height, Math.round((rect.top + rect.height) * scaleY)); y += 1) {
    for (let x = Math.max(0, Math.round(rect.left * scaleX)); x < Math.min(image.width, Math.round((rect.left + rect.width) * scaleX)); x += 1) {
      const offset = y * image.stride + x * image.channels;
      countPixel(canvasCounts, image.pixels[offset], image.pixels[offset + 1], image.pixels[offset + 2]);
    }
  }
  return canvasCounts;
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

async function observeAllFrames(colors, description) {
  const seen = new Set();
  const deadline = Date.now() + 8_000;
  let latest;
  while (Date.now() < deadline && seen.size < colors.length) {
    latest = await captureStandeeColors();
    for (const color of colors) {
      if ((latest[color] ?? 0) > 30) seen.add(color);
    }
    await delay(45);
  }
  assert.deepEqual([...seen].sort(), [...colors].sort(),
    `${description} should visibly upload every shared and distinct GIF frame; last sample: ${JSON.stringify(latest)}`);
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
    '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--use-gl=angle', '--use-angle=swiftshader',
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
      && JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).standees === 6
      && document.querySelector('canvas')?.width > 0
      && globalThis.__falloutPnpAnimatedGifStats?.activeAnimations === 3
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > 0`,
    'six animated standees using three shared GIF artworks to render',
  );
  await delay(350);

  const expectedFrameColors = ['red', 'green', 'blue', 'magenta', 'cyan'];
  await observeAllFrames(expectedFrameColors, 'enabled standee animation');
  const initialGifStats = await evaluate('globalThis.__falloutPnpAnimatedGifStats');
  assert.deepEqual(initialGifStats, { activeAnimations: 3, cachedArtworks: 3, decodedArtworks: 3 },
    'six standees should share three decoded animations and three live textures');

  const frameTiming = await evaluate(`new Promise(resolve => {
    const gaps = [];
    let previous = performance.now();
    const sample = now => {
      gaps.push(now - previous);
      previous = now;
      if (gaps.length < 180) requestAnimationFrame(sample);
      else {
        const sorted = gaps.slice().sort((a, b) => a - b);
        resolve({
          p95: sorted[Math.floor(sorted.length * 0.95)],
          max: sorted[sorted.length - 1],
        });
      }
    };
    requestAnimationFrame(sample);
  })`);
  assert.ok(frameTiming.p95 < 100,
    `the six animated standees should keep 95% of browser frames under 100 ms (observed ${frameTiming.p95.toFixed(1)} ms)`);
  assert.ok(frameTiming.max < 1000,
    `the browser should not freeze while animated standees play (observed ${frameTiming.max.toFixed(1)} ms)`);

  const buildsBeforeToggle = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-toggle');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).enabled === false
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeToggle}`,
    'animation to turn off and rebuild the scene',
  );
  await waitFor(
    'globalThis.__falloutPnpAnimatedGifStats?.activeAnimations === 0',
    'the static first-frame fallback after disabling animation',
  );
  await delay(450);
  const staticSamples = [];
  for (let index = 0; index < 5; index += 1) {
    staticSamples.push(await captureStandeeColors());
    await delay(110);
  }
  for (const color of ['red', 'blue', 'magenta']) {
    assert.ok(staticSamples.every(sample => sample[color] > 30),
      `Disabled animation should keep the ${color} first frame visible: ${JSON.stringify(staticSamples)}; browser errors: ${JSON.stringify(browserErrors)}`);
  }
  for (const color of ['green', 'cyan']) {
    assert.ok(staticSamples.every(sample => (sample[color] ?? 0) === 0),
      `Disabled animation should not show the ${color} second frame: ${JSON.stringify(staticSamples)}`);
  }

  const buildsBeforeReenable = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-toggle');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).enabled === true
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeReenable}`,
    'animation to turn on again and rebuild the scene',
  );
  await waitFor(
    'globalThis.__falloutPnpAnimatedGifStats?.activeAnimations === 3',
    'three shared GIF textures to resume',
  );
  await observeAllFrames(expectedFrameColors, 're-enabled standee animation');

  await cdp('HeapProfiler.collectGarbage');
  const heapBeforeMapChanges = await evaluate('performance.memory?.usedJSHeapSize ?? null');
  assert.ok(Number.isFinite(heapBeforeMapChanges), 'Chromium should expose JavaScript heap usage for the stability check');
  for (let index = 0; index < 5; index += 1) {
    const buildsBeforeMapChange = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
    const expectedColumns = 10 + index;
    await click('animated-standee-change-map');
    await waitFor(
      `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).columns === ${expectedColumns}
        && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeMapChange}`,
      `map rebuild ${index + 1} with six animated standees`,
    );
    await waitFor(
      'globalThis.__falloutPnpAnimatedGifStats?.activeAnimations === 3'
        + ' && globalThis.__falloutPnpAnimatedGifStats?.cachedArtworks === 3'
        + ' && globalThis.__falloutPnpAnimatedGifStats?.decodedArtworks === 3',
      `the shared GIF cache after map rebuild ${index + 1}`,
    );
  }
  await delay(500);
  await observeAllFrames(expectedFrameColors, 'animation after repeated map changes');
  await cdp('HeapProfiler.collectGarbage');
  const heapAfterMapChanges = await evaluate('performance.memory?.usedJSHeapSize ?? null');
  const heapGrowth = heapAfterMapChanges - heapBeforeMapChanges;
  assert.ok(heapGrowth < 8 * 1024 * 1024,
    `repeated map rebuilds should not retain decoded GIF data or scene resources (heap grew ${Math.round(heapGrowth / 1024)} KiB)`);

  const buildsBeforeArtworkChange = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
  await click('animated-standee-replace-artwork');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="animated-standee-state"]').textContent).artworkIndex === 1
      && (globalThis.__falloutPnp3dSceneBuildCount ?? 0) > ${buildsBeforeArtworkChange}`,
    'replacement standee artwork to rebuild the 3D scene',
  );
  await waitFor(
    'globalThis.__falloutPnpAnimatedGifStats?.activeAnimations === 3'
      + ' && globalThis.__falloutPnpAnimatedGifStats?.decodedArtworks === 3',
    'replacement art to reuse the bounded decoded GIF cache',
  );
  await observeAllFrames(expectedFrameColors, 'replacement standee artwork');

  console.log(`Animated standee browser test passed: six standees shared three GIF textures; frame p95 ${frameTiming.p95.toFixed(1)} ms; heap growth after five map changes ${Math.round(heapGrowth / 1024)} KiB; toggle and replacement artwork remained correct.`);
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
