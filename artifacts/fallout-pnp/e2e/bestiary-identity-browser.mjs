import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.BESTIARY_IDENTITY_TEST_PORT ?? 8101);
const baseUrl = process.env.BESTIARY_IDENTITY_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-bestiary-identity-'));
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
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}`);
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

async function fillInput(testID, value) {
  const filled = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return false;
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(filled, true, `Expected input ${testID}`);
}

async function readEntryIds() {
  return evaluate(`Array.from(document.querySelectorAll('[data-testid^="bestiary-entry-"]'))
    .map(element => element.getAttribute('data-testid').replace('bestiary-entry-', ''))
    .sort()`);
}

async function assertEntries(expected, description) {
  const sorted = [...expected].sort();
  try {
    await waitFor(
      `JSON.stringify(Array.from(document.querySelectorAll('[data-testid^="bestiary-entry-"]'))`
        + `.map(element => element.getAttribute('data-testid').replace('bestiary-entry-', '')).sort())`
        + ` === ${JSON.stringify(JSON.stringify(sorted))}`,
      description,
      10_000,
    );
  } catch {
    throw new Error(`${description}; rendered entries: ${JSON.stringify(await readEntryIds())}`);
  }
  assert.deepEqual(await readEntryIds(), sorted, description);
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
      const response = await fetch(`${baseUrl}/bestiary-identity-test?platform=web`);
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
  if (!process.env.BESTIARY_IDENTITY_TEST_BASE_URL) {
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
    width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/bestiary-identity-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="bestiary-identity-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the seeded Bestiary identity fixture',
    120_000,
  );

  await click('bestiary-category-mutant');
  const mutantCategoryEntries = await readEntryIds();
  assert.ok(mutantCategoryEntries.includes('floater'), 'the selected Mutant category should show the built-in Floater');
  assert.ok(!mutantCategoryEntries.includes('deathclaw'), 'the selected Mutant category should exclude the Deathclaw');
    assert.ok(!mutantCategoryEntries.includes('browser-campaign-bestiary-custom'),
    'the selected Mutant category should exclude the custom template');

  await click('bestiary-race-tag-filter-toggle');
  for (const tagId of ['race-deathclaw', 'race-floater', 'browser-campaign-bestiary-identity']) {
    await click(`bestiary-race-tag-filter-${tagId}`);
  }
  await assertEntries(
    ['deathclaw', 'floater', 'crawler', 'flailer', 'browser-campaign-bestiary-custom'],
    'multiple built-in and campaign identity tags to show matching entries across categories',
  );

  await fillInput('bestiary-name-search', 'Campaign Floater');
  await assertEntries(
    ['browser-campaign-bestiary-custom'],
    'name search to narrow the identity-filtered matches',
  );

  await click('bestiary-race-tag-filter-clear');
  await assertEntries(
    ['browser-campaign-bestiary-custom'],
    'clearing identity tags to preserve name-search behavior across categories',
  );

  await fillInput('bestiary-name-search', '');
  await assertEntries(mutantCategoryEntries, 'clearing the name search to restore the selected category');

  await click('bestiary-category-beast');
  const beastCategoryEntries = await readEntryIds();
  assert.ok(beastCategoryEntries.includes('deathclaw'), 'the selected Beast category should show the Deathclaw');
  assert.ok(!beastCategoryEntries.includes('floater'), 'the selected Beast category should exclude the Floater');
  assert.ok(!beastCategoryEntries.includes('browser-campaign-bestiary-custom'),
    'the selected Beast category should exclude the custom template');

  console.log('Bestiary identity browser regression passed for multi-tag, search, clear, and category behavior.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
