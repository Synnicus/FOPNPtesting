import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.VEHICLE_CREW_BADGES_TEST_PORT ?? 8098);
const baseUrl = process.env.VEHICLE_CREW_BADGES_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-crew-badges-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
let serverOutput = '';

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
    throw new Error(result.result?.description
      ?? result.exceptionDetails.exception?.description
      ?? result.exceptionDetails.text);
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
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}\n${serverOutput}`);
}

async function stopProcess(process) {
  if (!process || process.exitCode !== null || process.signalCode !== null) return;
  process.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => process.once('exit', resolve)),
    delay(3000).then(() => process.kill('SIGKILL')),
  ]);
}

try {
  if (!process.env.VEHICLE_CREW_BADGES_TEST_BASE_URL) {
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
    const deadline = Date.now() + 120_000;
    let ready = false;
    while (Date.now() < deadline && !ready) {
      if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/vehicle-crew-badges-test?platform=web`);
        ready = response.ok;
      } catch {}
      if (!ready) await delay(500);
    }
    assert.equal(ready, true, `Timed out waiting for Expo web\n${serverOutput}`);
  }

  chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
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
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/vehicle-crew-badges-test?platform=web` });
  const stateJson = await waitFor(
    `(() => {
      const state = document.querySelector('[data-testid="vehicle-crew-badges-test-state"]')?.textContent;
      const badge = document.querySelector('[data-testid="vehicle-crew-badge-outline-browser-full-crew-pilot"]');
      return state && badge ? state : null;
    })()`,
    'the fully occupied 2D vehicle board',
  );
  const state = JSON.parse(stateJson);
  assert.equal(state.passengerCount, 70, 'Fixture should use the largest built-in passenger capacity');
  assert.equal(state.occupantIds.length, state.passengerCount + 2, 'Pilot and gunner should supplement full passenger capacity');
  await waitFor(`(() => {
    const viewport = document.querySelector('[data-testid="tactical-2d-board-input"]')?.getBoundingClientRect();
    const circles = [...document.querySelectorAll('[data-testid^="vehicle-crew-badge-outline-"]')];
    return viewport?.width > 0 && viewport?.height > 0 && circles.length === ${state.occupantIds.length}
      && circles.every(circle => {
        const rect = circle.getBoundingClientRect();
        return rect.width > 0 && rect.left >= viewport.left && rect.right <= viewport.right
          && rect.top >= viewport.top && rect.bottom <= viewport.bottom;
      });
  })()`, 'all crew badges to finish layout inside the 2D board');

  const geometry = await evaluate(`(() => {
    const state = JSON.parse(document.querySelector('[data-testid="vehicle-crew-badges-test-state"]').textContent);
    const viewport = document.querySelector('[data-testid="tactical-2d-board-input"]').getBoundingClientRect();
    const ids = state.occupantIds;
    const badges = ids.map(id => {
      const circle = document.querySelector('[data-testid="vehicle-crew-badge-outline-' + id + '"]');
      const portrait = document.querySelector('[data-testid="vehicle-crew-badge-portrait-' + id + '"]');
      if (!circle || !portrait) return null;
      const rect = circle.getBoundingClientRect();
      return {
        id,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        width: rect.width,
        height: rect.height,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        clipPath: portrait.getAttribute('clip-path') || portrait.getAttribute('clipPath'),
        visible: rect.width > 0 && rect.height > 0 && rect.left >= viewport.left
          && rect.right <= viewport.right && rect.top >= viewport.top && rect.bottom <= viewport.bottom,
      };
    });
    const health = document.querySelector('[data-testid="tactical-board-token-health-browser-full-crew-vehicle"]')
      ?.getBoundingClientRect();
    const label = document.querySelector('[data-testid="tactical-board-token-label-browser-full-crew-vehicle"]')
      ?.getBoundingClientRect();
    return { badges, health: health && { bottom: health.bottom }, label: label && {
      left: label.left, right: label.right, top: label.top, bottom: label.bottom,
    }, viewport: { left: viewport.left, right: viewport.right } };
  })()`);
  assert.equal(geometry.badges.length, state.occupantIds.length);
  assert.ok(geometry.badges.every(Boolean), 'Every crew portrait and border should render');
  assert.ok(geometry.badges.every(badge => badge.visible),
    `Every crew portrait should be fully visible inside the board: ${JSON.stringify({
      outside: geometry.badges.filter(badge => !badge.visible).map(({ id, left, right, top, bottom }) => ({
        id, left, right, top, bottom,
      })),
      viewport: geometry.viewport,
    })}`);
  assert.ok(geometry.badges.every(badge => badge.clipPath),
    'Every portrait image should be clipped into its circular badge');
  const first = geometry.badges[0];
  assert.ok(geometry.badges.every(badge =>
    Math.abs(badge.width - first.width) < 0.1 && Math.abs(badge.height - first.height) < 0.1
      && Math.abs(badge.width - badge.height) < 0.1),
  'Portrait badges should stay circular and consistently sized');
  assert.ok(geometry.badges.every((badge, index) => index === 0
    || badge.x - geometry.badges[index - 1].x >= (badge.width + geometry.badges[index - 1].width) / 2),
  'Adjacent portraits should not overlap');
  assert.ok(geometry.badges.every(badge => Math.abs(badge.y - first.y) < 0.1),
    'Portraits should share one centered row');
  assert.ok(geometry.health && geometry.label
    && first.top >= geometry.health.bottom
    && geometry.badges.every(badge => badge.bottom < geometry.label.top),
  'Portraits should sit below the health bar and above the vehicle label');
  assert.ok(first.left > geometry.viewport.left && geometry.badges.at(-1).right < geometry.viewport.right,
    'The full portrait row should stay clear of nearby board controls and viewport edges');

  for (const badge of geometry.badges) {
    await cdp('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: badge.x, y: badge.y, button: 'left', clickCount: 1,
    });
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: badge.x, y: badge.y, button: 'left', clickCount: 1,
    });
    const selected = await waitFor(
      `JSON.parse(document.querySelector('[data-testid="vehicle-crew-badges-test-state"]').textContent).selectedId === ${JSON.stringify(badge.id)}`,
      `portrait ${badge.id} to select independently`,
    ).catch(async error => {
      console.error(`Failed tap ${badge.id}; fixture state: ${await evaluate(
        `document.querySelector('[data-testid="vehicle-crew-badges-test-state"]').textContent`,
      )}`);
      throw error;
    });
    assert.equal(selected, true);
  }

  console.log(`Vehicle crew badges browser test passed: ${geometry.badges.length} independently selectable portraits.`);
} finally {
  if (socket && socket.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
