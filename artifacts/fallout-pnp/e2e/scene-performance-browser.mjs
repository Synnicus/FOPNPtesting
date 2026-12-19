import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.SCENE_PERFORMANCE_TEST_PORT ?? 8097);
const baseUrl = process.env.SCENE_PERFORMANCE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-scene-performance-'));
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
      const response = await fetch(`${baseUrl}/scene-performance-test?platform=web`);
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

async function waitFor(expression, description, timeoutMs = 120_000) {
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
  if (!process.env.SCENE_PERFORMANCE_TEST_BASE_URL) {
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
  await cdp('Page.navigate', { url: `${baseUrl}/scene-performance-test?platform=web` });

  await waitFor(
    `document.querySelector('[data-testid="scene-performance-loaded"]')?.textContent === '6'
      && document.querySelector('[data-testid="tactical-3d-board-input"]')
      && document.querySelector('canvas')?.width > 0`,
    'six unique large STL miniatures to load on the live 3D board',
  );
  await delay(350);
  const initial = await evaluate(`({
    builds: globalThis.__falloutPnp3dSceneBuildCount ?? 0,
    clones: globalThis.__falloutPnp3dModelCloneCount ?? 0,
  })`);
  assert.equal(initial.clones, 6, 'each unique miniature should be cloned once at initial load');

  await evaluate(`(() => {
    window.__scenePerfFrameGaps = [];
    let previous = performance.now();
    const sample = now => {
      window.__scenePerfFrameGaps.push(now - previous);
      previous = now;
      if (window.__scenePerfFrameGaps.length < 180) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  })()`);

  const selectedBefore = await evaluate(
    `document.querySelector('[data-testid="scene-performance-selected"]').textContent`,
  );
  await click('scene-performance-select');
  await waitFor(
    `document.querySelector('[data-testid="scene-performance-selected"]')?.textContent !== ${JSON.stringify(selectedBefore)}`,
    'the selected miniature to change',
  );
  await delay(120);
  const afterSelection = await evaluate(`({
    builds: globalThis.__falloutPnp3dSceneBuildCount ?? 0,
    clones: globalThis.__falloutPnp3dModelCloneCount ?? 0,
  })`);
  assert.equal(afterSelection.builds, initial.builds, 'selection should update highlights without rebuilding the scene');
  assert.equal(afterSelection.clones, initial.clones, 'selection should not reclone any model');

  await click('scene-performance-damage');
  await delay(120);
  const afterVitals = await evaluate(`({
    builds: globalThis.__falloutPnp3dSceneBuildCount ?? 0,
    clones: globalThis.__falloutPnp3dModelCloneCount ?? 0,
  })`);
  assert.equal(afterVitals.builds, afterSelection.builds, 'HP/AP updates should refresh only their status visuals, not rebuild the scene');
  assert.equal(afterVitals.clones, initial.clones, 'HP/AP updates should not clone any model');

  await click('scene-performance-move');
  await waitFor(
    `document.querySelector('[data-testid="scene-performance-first-cell"]')?.textContent === '6,5'`,
    'the first miniature to move one cell',
  );
  await delay(500);
  const afterMove = await evaluate(`({
    builds: globalThis.__falloutPnp3dSceneBuildCount ?? 0,
    clones: globalThis.__falloutPnp3dModelCloneCount ?? 0,
    maxFrameGap: Math.max(...(window.__scenePerfFrameGaps ?? [0])),
  })`);
  assert.ok(afterMove.builds > afterSelection.builds, 'moving a token should update the 3D board');
  assert.equal(afterMove.clones, initial.clones, 'moving one token should reuse every unchanged model instance');
  assert.ok(afterMove.maxFrameGap < 1000, `the browser should not freeze for a second (observed ${afterMove.maxFrameGap.toFixed(0)} ms)`);
  console.log(`Passed: 6 large miniatures; selection ${afterSelection.builds - initial.builds} rebuilds; HP/AP ${afterVitals.builds - afterSelection.builds} rebuilds; move ${afterMove.clones - afterVitals.clones} clones; max frame gap ${afterMove.maxFrameGap.toFixed(0)} ms.`);
} catch (error) {
  failWithServerOutput(error);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
