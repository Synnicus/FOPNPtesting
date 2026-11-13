import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.VEHICLE_PILOT_CRASH_TEST_PORT ?? 8097);
const baseUrl = process.env.VEHICLE_PILOT_CRASH_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const boatCrash = process.argv.includes('--boat');
const pilotCrashMode = boatCrash ? 'boat' : '1';
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-vehicle-pilot-crash-'));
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
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError}` : ''}`);
}

async function click(testID) {
  await waitFor(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    return element && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  })()`, `${testID} to be enabled`);
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected ${testID} control to exist`);
}

async function readState() {
  return JSON.parse(await evaluate(`document.querySelector('[data-testid="pilot-crash-browser-state"]')?.textContent ?? 'null'`));
}

async function stopProcess(process) {
  if (!process || process.exitCode !== null || process.signalCode !== null) return;
  await new Promise(resolve => {
    const forceKill = setTimeout(() => process.kill('SIGKILL'), 2_000);
    process.once('exit', () => {
      clearTimeout(forceKill);
      resolve();
    });
    process.kill('SIGTERM');
  });
}

try {
  if (!process.env.VEHICLE_PILOT_CRASH_TEST_BASE_URL) {
    expo = spawn('pnpm', ['exec', 'expo', 'start', '--web', '--localhost', '--port', String(port)], {
      cwd: process.cwd(),
      env: { ...process.env, EXPO_PUBLIC_DOMAIN: process.env.EXPO_PUBLIC_DOMAIN ?? `127.0.0.1:${port}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expo.stdout.on('data', chunk => { serverOutput += chunk.toString(); });
    expo.stderr.on('data', chunk => { serverOutput += chunk.toString(); });
    const deadline = Date.now() + 120_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/combat-tool-panels-test?platform=web&pilotCrash=${pilotCrashMode}`);
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(500);
    }
    if (!ready) throw new Error(`Timed out waiting for Expo web at ${baseUrl}\n${serverOutput}`);
  }

  chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const debugPortFile = path.join(profile, 'DevToolsActivePort');
  const debugDeadline = Date.now() + 15_000;
  let debugPort;
  while (Date.now() < debugDeadline) {
    try {
      debugPort = Number((await readFile(debugPortFile, 'utf8')).split('\n')[0]);
      break;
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
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&pilotCrash=${pilotCrashMode}`,
  });

  await waitFor(`(() => {
    const fixture = document.querySelector('[data-testid="pilot-crash-browser-state"]');
    const active = document.querySelector('[data-testid="combat-tool-panels-active-id"]');
    return fixture && JSON.parse(fixture.textContent).activeEntryId === 'browser-pilot-crash-vehicle-entry'
      && active?.textContent.trim() === 'browser-pilot-crash-vehicle';
  })()`, 'the seeded vehicle to become active in tracked combat');
  await click('combat-hud-drive');
  await waitFor(`!!document.querySelector('[data-testid="pilot-check-auto-roll"]')`,
    'the active vehicle Pilot check panel');

  await evaluate(`(() => {
    const originalRandom = Math.random;
    Math.random = () => 0.999999;
    document.querySelector('[data-testid="pilot-check-auto-roll"]').click();
    Math.random = originalRandom;
  })()`);
  await waitFor(`(() => {
    const overlay = document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]');
    return overlay && overlay.innerText.includes(${JSON.stringify(boatCrash ? 'SEA VEHICLE CAPSIZE' : 'FAILED PILOT CHECK')});
  })()`, boatCrash
    ? 'the failed Pilot check capsize sheet to open inside the visualizer'
    : 'the failed Pilot check crash sheet to open inside the visualizer');

  const beforeRollState = await readState();
  assert.deepEqual(beforeRollState.pendingCrashes, [{
    cause: 'pilot-failure',
    vehicleCharacterId: 'browser-pilot-crash-vehicle',
  }], 'the failed Pilot check should queue a vehicle crash');
  if (boatCrash) {
    const gearTestId = 'capsize-gear-browser-pilot-crash-pilot:firearm:10mm_pistol';
    await waitFor(`(() => {
      const overlay = document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]');
      const gear = document.querySelector('[data-testid="${gearTestId}"]');
      const button = document.querySelector('[data-testid="tread-crash-capsize"]');
      if (!overlay || !gear || !button || !overlay.contains(gear)) return false;
      const rect = gear.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= innerHeight) return false;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return overlay.contains(hit) && gear.innerText.includes('SINKS');
    })()`, 'the selected sinking-gear choice to be visible and topmost');
    await click(gearTestId);
    await waitFor(`document.querySelector('[data-testid="${gearTestId}"]')?.innerText.includes('SAVED')`,
      'the gear choice to toggle to saved');
    await click(gearTestId);
    await waitFor(`document.querySelector('[data-testid="${gearTestId}"]')?.innerText.includes('SINKS')`,
      'the gear choice to toggle back to sinking');
    await waitFor(`(() => {
      const overlay = document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]');
      const button = document.querySelector('[data-testid="tread-crash-capsize"]');
      if (!overlay || !button || !overlay.contains(button)) return false;
      const rect = button.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= innerHeight) return false;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return overlay.contains(hit);
    })()`, 'the capsize action to receive the topmost browser hit');
    await click('tread-crash-capsize');
    await waitFor(`(() => {
      const state = JSON.parse(document.querySelector('[data-testid="pilot-crash-browser-state"]')?.textContent ?? 'null');
      return state && state.pendingCrashes.length === 0 && state.vehicleCapsized && state.pilotSwimming
        && !state.pilotWeaponIds.includes('10mm_pistol')
        && !document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]');
    })()`, 'the capsize to update the boat, crew, and selected sinking gear');
  } else {
    const beforePilotHp = beforeRollState.pilotHp;
    const beforeVehicleHp = beforeRollState.vehicleHp;
    await waitFor(`(() => {
      const overlay = document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]');
      const button = document.querySelector('[data-testid="tread-crash-roll-damage"]');
      if (!overlay || !button) return false;
      const rect = button.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= innerHeight) return false;
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return overlay.contains(hit);
    })()`, 'the crash roll control to receive the topmost browser hit');
    await evaluate(`(() => {
      const originalRandom = Math.random;
      Math.random = () => 0.999999;
      document.querySelector('[data-testid="tread-crash-roll-damage"]').click();
      Math.random = originalRandom;
    })()`);
    await waitFor(`!!document.querySelector('[data-testid="tread-crash-frame-rolls"]')
      && !!document.querySelector('[data-testid="tread-crash-result-browser-pilot-crash-pilot"]')`,
    'rolled occupant and vehicle-frame crash results');
    await click('tread-crash-apply-results');
    await waitFor(`(() => {
      const state = JSON.parse(document.querySelector('[data-testid="pilot-crash-browser-state"]')?.textContent ?? 'null');
      return state && state.pendingCrashes.length === 0 && state.crashResolved
        && state.pilotHp < ${beforePilotHp} && state.vehicleHp < ${beforeVehicleHp}
        && !document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]');
    })()`, 'crash damage to apply and the visualizer crash sheet to close');
  }

  await click('combat-hud-end-turn');
  await waitFor(`(() => {
    const state = JSON.parse(document.querySelector('[data-testid="pilot-crash-browser-state"]')?.textContent ?? 'null');
    const active = document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent.trim();
    return state?.activeEntryId === 'browser-pilot-crash-pilot-entry'
      && active === 'browser-pilot-crash-pilot';
  })()`, 'the vehicle turn to end and advance to its pilot');

  console.log(boatCrash
    ? 'Browser boat-capsize regression passed: the visualizer gear choice and capsize action worked, occupants became swimmers, selected gear sank, and the vehicle turn ended.'
    : 'Browser Pilot-crash regression passed: a failed check opened the topmost crash sheet, rolled and applied ground-crash results, and allowed the vehicle turn to end.');
} catch (error) {
  if (socket?.readyState === WebSocket.OPEN) {
    try {
      const snapshot = await evaluate(`JSON.stringify({
        url: location.href,
        fixture: document.querySelector('[data-testid="pilot-crash-browser-state"]')?.textContent ?? null,
        activeId: document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent ?? null,
        crash: document.querySelector('[data-testid="combat-visualizer-vehicle-crash-overlay"]')?.innerText.slice(0, 500) ?? null,
        body: document.body.innerText.slice(-800),
      })`);
      console.error(`Browser state at failure: ${snapshot}`);
    } catch {}
  }
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
