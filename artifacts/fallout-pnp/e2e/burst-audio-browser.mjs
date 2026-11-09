import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const baseUrl = process.env.COMBAT_BURST_AUDIO_TEST_BASE_URL;
if (!baseUrl) {
  throw new Error(
    'Set COMBAT_BURST_AUDIO_TEST_BASE_URL to the running Fallout PnP web preview before running this browser regression.',
  );
}
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-burst-audio-'));
let chrome;
let socket;
let nextId = 1;
const pending = new Map();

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
    throw new Error(result.result?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
    } catch {}
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}`);
}

async function click(testID) {
  const bounds = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(bounds, `Expected ${testID} to exist`);
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: bounds.x, y: bounds.y, button: 'left', clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: bounds.x, y: bounds.y, button: 'left', clickCount: 1,
  });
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
  const response = await fetch(`${baseUrl}/combat-burst-audio-test?platform=web`);
  assert.ok(response.ok, `The burst-audio browser-test route returned HTTP ${response.status}`);
  chrome = spawn(chromium, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    '--remote-allow-origins=*',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: 'ignore' });
  const devToolsFile = path.join(profile, 'DevToolsActivePort');
  let debugPort;
  const debugDeadline = Date.now() + 15_000;
  while (!debugPort && Date.now() < debugDeadline) {
    try {
      debugPort = Number((await readFile(devToolsFile, 'utf8')).split('\n')[0]);
    } catch {
      if (chrome.exitCode !== null) throw new Error(`Chromium exited with code ${chrome.exitCode}`);
      await delay(100);
    }
  }
  assert.ok(debugPort, 'Chromium did not start its DevTools endpoint');
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1000, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/combat-burst-audio-test?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="combat-burst-audio-test-ready"]')
      && !!window.__combatBurstAudioMetadata`,
    'the web audio test route to initialize',
    90_000,
  );
  const metadata = await evaluate('window.__combatBurstAudioMetadata');
  assert.equal(metadata.shotCount, 4);
  assert.equal(metadata.tailDurationMs, 6400, 'The browser check must use the long built-in rocket cue');
  assert.ok(metadata.intervalMs * 3 >= metadata.tailDurationMs,
    'The player reuse interval must account for the cue tail');

  await click('combat-burst-audio-test-start');
  const eventSnapshot = await waitFor(
    `window.__combatBurstAudioEvents?.length === ${metadata.shotCount}
      ? JSON.stringify(window.__combatBurstAudioEvents) : null`,
    'the four burst shots to play through the browser audio players',
    30_000,
  );
  const events = JSON.parse(eventSnapshot);
  assert.deepEqual(events.map(event => event.shotIndex), [0, 1, 2, 3]);
  assert.deepEqual(events.map(event => event.playerIndex), [0, 1, 2, 0],
    'the fourth shot should reuse the first player only after its long cue ends');

  const firstPlayerReuse = events[3];
  assert.ok(firstPlayerReuse.atMs - events[0].atMs >= metadata.tailDurationMs,
    'the first player must remain reserved for the full encoded clip tail');
  assert.ok(firstPlayerReuse.previous.duration >= 6.0,
    `the previous long cue should have loaded in Chromium: ${JSON.stringify(firstPlayerReuse.previous)}`);
  assert.equal(firstPlayerReuse.previous.paused, true,
    `the long cue was replaced while still playing: ${JSON.stringify(firstPlayerReuse.previous)}`);
  assert.ok(
    firstPlayerReuse.previous.ended
      || firstPlayerReuse.previous.currentTime >= firstPlayerReuse.previous.duration - 0.15,
    `the previous cue should reach its encoded tail before player reuse: ${JSON.stringify(firstPlayerReuse.previous)}`,
  );
  console.log('Browser long-weapon burst playback preserved the rocket cue tail before player reuse.');
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
