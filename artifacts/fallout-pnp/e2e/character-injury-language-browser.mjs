import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.CHARACTER_INJURY_LANGUAGE_TEST_PORT ?? 8108);
const baseUrl = process.env.CHARACTER_INJURY_LANGUAGE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-injury-language-'));
let expo;
let chrome;
let socket;
let nextId = 1;
let serverOutput = '';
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

async function waitFor(expression, description, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}\n${serverOutput}`);
}

async function click(testId) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected enabled control ${testId}`);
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

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/character-injury-language-test?platform=web`);
      if (response.ok) return;
      lastError = new Error(`Expo returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for Expo web: ${lastError}\n${serverOutput}`);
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
  if (!process.env.CHARACTER_INJURY_LANGUAGE_TEST_BASE_URL) {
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
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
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
  await cdp('Page.navigate', { url: `${baseUrl}/character-injury-language-test?platform=web` });

  const fixtureSelector = '[data-testid="character-injury-language-fixture-state"]';
  await waitFor(
    `JSON.parse(document.querySelector('${fixtureSelector}')?.textContent ?? '{}').ready === true`,
    'the seeded character with a healed injury',
  );
  const initialState = await evaluate(`JSON.parse(document.querySelector('${fixtureSelector}').textContent)`);
  assert.equal(initialState.locale, 'en', 'The browser starts with the English interface');
  assert.equal(initialState.injuries.length, 1);
  assert.equal(initialState.injuries[0].isActive, false);

  await click('character-card-browser-injury-language-character');
  await waitFor(
    `!!document.querySelector('[data-testid="character-editor-close"]')`,
    'the character editor to open',
  );
  await click('character-editor-tab-effects');
  const injurySelector = '[data-testid="character-injury-browser-injury-language-healed-injury"]';
  await waitFor(
    `!!document.querySelector('${injurySelector} [data-testid="character-healed-injury-marker"]')`,
    'the healed injury marker to appear in the open editor',
  );
  const englishMarker = await evaluate(
    `document.querySelector('${injurySelector} [data-testid="character-healed-injury-marker"]')?.textContent?.trim()`,
  );
  assert.equal(englishMarker, 'Healed');

  await evaluate(`window.dispatchEvent(new CustomEvent('browser-injury-language-change-locale', { detail: { locale: 'fr' } }))`);
  await waitFor(
    `JSON.parse(document.querySelector('${fixtureSelector}')?.textContent ?? '{}').locale === 'fr'`,
    'the selected locale to change to French',
  );
  await waitFor(
    `document.querySelector('${injurySelector} [data-testid="character-healed-injury-marker"]')?.textContent?.trim()
      === JSON.parse(document.querySelector('${fixtureSelector}').textContent).expectedLabel`,
    'the open injury marker to update to French without reopening the editor',
  );

  const finalState = await evaluate(`JSON.parse(document.querySelector('${fixtureSelector}').textContent)`);
  const frenchMarker = await evaluate(
    `document.querySelector('${injurySelector} [data-testid="character-healed-injury-marker"]')?.textContent?.trim()`,
  );
  assert.notEqual(frenchMarker, englishMarker, 'The healed marker visibly changes language');
  assert.equal(finalState.locale, 'fr');
  assert.deepEqual(finalState.injuries, initialState.injuries,
    'Changing the interface language does not modify the saved injury data');
  assert.ok(await evaluate(`!!document.querySelector('[data-testid="character-editor-close"]')`),
    'The same character editor remains open after changing languages');
  console.log(`Open injury card changed from "${englishMarker}" to "${frenchMarker}" without changing injury data.`);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
