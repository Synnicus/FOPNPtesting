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

function crewBadgePoint(pose, viewport, index) {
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
  const forward = normalize({
    x: pose.x - cameraPosition.x,
    y: -cameraPosition.y,
    z: pose.z - cameraPosition.z,
  });
  const right = normalize({ x: -forward.z, y: 0, z: forward.x });
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const badgeX = (index - 1) * 0.24;
  const world = {
    x: 6.5 + right.x * badgeX - up.x * 0.16 - forward.x * 0.025,
    y: 1.27 + right.y * badgeX - up.y * 0.16 - forward.y * 0.025,
    z: 4.5 + right.z * badgeX - up.z * 0.16 - forward.z * 0.025,
  };
  const offset = {
    x: world.x - cameraPosition.x,
    y: world.y - cameraPosition.y,
    z: world.z - cameraPosition.z,
  };
  const depth = offset.x * forward.x + offset.y * forward.y + offset.z * forward.z;
  const tangent = Math.tan(21 * Math.PI / 180);
  const ndcX = (offset.x * right.x + offset.y * right.y + offset.z * right.z)
    / (depth * tangent * (viewport.width / viewport.height));
  const ndcY = (offset.x * up.x + offset.y * up.y + offset.z * up.z) / (depth * tangent);
  return {
    x: viewport.left + (ndcX + 1) * viewport.width / 2,
    y: viewport.top + (1 - ndcY) * viewport.height / 2,
  };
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
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl',
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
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
      const canvas = document.querySelector('canvas');
      if (!state || !canvas?.width || !canvas?.height) return null;
      const parsed = JSON.parse(state);
      return parsed.cameraPose && parsed.loadedPortraitIds?.length === 3 ? state : null;
    })()`,
    'the 3D board and all three loaded crew portrait textures',
  );
  const state = JSON.parse(stateJson);
  assert.deepEqual(state.loadedPortraitIds.sort(), [...state.occupantIds].sort(),
    'The pilot, gunner, and passenger portraits should finish loading in the 3D scene');
  assert.deepEqual(state.occupantIds, [state.pilotId, state.gunnerId, state.passengerId],
    'The test fixture should include one pilot, one gunner, and one passenger');
  await delay(250); // Let the first complete WebGL render draw the loaded badge textures.
  const viewport = await evaluate(`(() => {
    const bounds = document.querySelector('[data-testid="tactical-3d-board-input"]')?.getBoundingClientRect();
    return bounds ? { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height } : null;
  })()`);
  assert.ok(viewport && viewport.width > 0 && viewport.height > 0, 'The 3D input surface should be visible');
  const expected = [
    { id: state.pilotId, role: 'pilot' },
    { id: state.gunnerId, role: 'gunner' },
    { id: state.passengerId, role: 'passenger' },
  ];

  for (const [index, crew] of expected.entries()) {
    const point = crewBadgePoint(state.cameraPose, viewport, index);
    assert.ok(point.x > viewport.left && point.x < viewport.left + viewport.width
      && point.y > viewport.top && point.y < viewport.top + viewport.height,
    `The ${crew.role} portrait should be inside the 3D input surface`);
    await cdp('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
    });
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
    });
    const selected = await waitFor(
      `(() => {
        const state = JSON.parse(document.querySelector('[data-testid="vehicle-crew-badges-test-state"]').textContent);
        return state.selectedId === ${JSON.stringify(crew.id)}
          && state.lastHit === ${JSON.stringify(`crew:${crew.id}`)};
      })()`,
      `${crew.role} portrait to select its character instead of the vehicle`,
    ).catch(async error => {
      console.error(`Failed ${crew.role} portrait tap at ${JSON.stringify(point)}; fixture state: ${await evaluate(
        `document.querySelector('[data-testid="vehicle-crew-badges-test-state"]').textContent`,
      )}`);
      throw error;
    });
    assert.equal(selected, true);
  }

  console.log('Vehicle crew badges browser test passed: loaded pilot, gunner, and passenger portraits selected their matching characters in 3D.');
} finally {
  if (socket && socket.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
