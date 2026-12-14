import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.COMBAT_DOUBLE_SHOT_AMMO_TEST_PORT ?? 8097);
const baseUrl = process.env.COMBAT_DOUBLE_SHOT_AMMO_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-double-shot-ammo-'));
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
    throw new Error(result.result?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 90_000) {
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
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected enabled control ${testID}`);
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

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/combat-double-shot-ammo-test?platform=web`);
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

try {
  if (!process.env.COMBAT_DOUBLE_SHOT_AMMO_TEST_BASE_URL) {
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
  await cdp('Page.navigate', { url: `${baseUrl}/combat-double-shot-ammo-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="combat-double-shot-ammo-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the real combat calculator fixture',
  );

  for (const [role, id, expectedName] of [
    ['attacker', 'browser-double-shot-ammo-attacker', 'Double-Shot Ammo Attacker'],
    ['defender', 'browser-double-shot-ammo-defender', 'Double-Shot Ammo Defender'],
  ]) {
    await click(`combat-${role}-card`);
    await waitFor(
      `!!document.querySelector('[data-testid="combat-character-picker-option-${id}"]')`,
      `${role} picker to show its fixture character`,
    );
    await click(`combat-character-picker-option-${id}`);
    await waitFor(
      `!document.querySelector('[data-testid="combat-character-picker-close"]')`,
      `${role} picker to close after selection`,
    );
    await waitFor(
      `document.querySelector('[data-testid="combat-${role}-name"]')?.textContent.includes(${JSON.stringify(expectedName)})`,
      `${role} selection to update`,
    );
  }

  await waitFor(
    `!!document.querySelector('[data-testid="combat-calculator-shot-double"]')`,
    'the double-shot control to render',
  );
  await click('combat-calculator-shot-double');
  const doubleShotGuidance = await evaluate(
    `document.querySelector('[data-testid="combat-calculator-shot-double"]')?.textContent ?? ''`,
  );
  assert.match(
    doubleShotGuidance,
    /2 loaded rounds/,
    'The double-shot selector should continue to state its two-round requirement',
  );

  for (const rounds of [0, 1]) {
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-double-shot-ammo-set', { detail: { rounds: ${rounds} } }))`);
    await waitFor(
      `JSON.parse(document.querySelector('[data-testid="combat-double-shot-ammo-fixture-state"]').textContent).loadedRounds === ${rounds}`,
      `${rounds} loaded rounds to update`,
    );
    const warning = await evaluate(
      `document.querySelector('[data-testid="combat-calculator-double-shot-ammo-warning"]')?.textContent.trim() ?? ''`,
    );
    assert.equal(
      warning,
      `Double-shot needs 2 loaded rounds; only ${rounds} loaded.`,
      `The warning should state the actual ${rounds}-round count before an attack`,
    );
    assert.equal(
      await evaluate(`document.querySelector('[data-testid="combat-confirm-attack-spend"]')?.disabled`),
      true,
      `A double-shot with ${rounds} loaded rounds must not be confirmed`,
    );
  }

  await click('combat-calculator-reload');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="combat-double-shot-ammo-fixture-state"]').textContent).loadedRounds === 2`,
    'the real reload control to fill the double-shot magazine',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-calculator-double-shot-ammo-warning"]') === null`),
    true,
    'Reloading to two rounds must clear the low-ammo warning without reopening combat',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-confirm-attack-spend"]')?.disabled`),
    false,
    'A double-shot with two loaded rounds should be confirmable',
  );

  await click('combat-calculator-shot-single');
  await click('combat-confirm-attack-spend');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="combat-double-shot-ammo-fixture-state"]').textContent).loadedRounds === 1`,
    'a single attack to spend one loaded round',
  );
  await click('combat-calculator-shot-double');
  await waitFor(
    `document.querySelector('[data-testid="combat-calculator-double-shot-ammo-warning"]')?.textContent.trim() === 'Double-shot needs 2 loaded rounds; only 1 loaded.'`,
    'the low-ammo warning to return at one loaded round',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-confirm-attack-spend"]')?.disabled`),
    true,
    'A double-shot with one loaded round must not be confirmable',
  );
  console.log('Double-shot ammo guidance passed in Chromium: real reload clears the warning; spending one round restores it in the same combat.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
