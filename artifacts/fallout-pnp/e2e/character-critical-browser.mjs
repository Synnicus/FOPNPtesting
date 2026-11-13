import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.CHARACTER_CRITICAL_TEST_PORT ?? 8099);
const baseUrl = process.env.CHARACTER_CRITICAL_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-character-critical-'));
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
      const response = await fetch(`${baseUrl}/character-critical-test?platform=web`);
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

async function readSummary() {
  return evaluate(`document.querySelector('[data-testid="character-custom-critical-summary"]')?.innerText ?? ''`);
}

function assertInitialSummary(summary) {
  assert.match(summary, /Always-active custom chance: \+6%/,
    'The two owned Critical Edge ranks should be summarized separately from base chance');
  assert.match(summary, /Critical Edge: \+6% critical chance/);
  assert.match(summary, /Critical Edge: ×2\.25 critical damage/);
  assert.match(summary, /Luck rolls can trigger criticals/);
  assert.match(summary, /Ranged Burst Specialist: \+5% critical chance/);
  assert.match(summary, /Only with weapons tagged Ranged; during burst attacks/,
    'Weapon and attack-mode restrictions should remain explicit on the sheet');
  assert.match(summary, /Ranged Burst Specialist: Automatic criticals/);
  assert.match(summary, /Last Stand: \+10% critical chance/);
  assert.match(summary, /Inactive now; only below 50% HP/,
    'An inactive health-triggered bonus should not read as always active');
}

try {
  if (!process.env.CHARACTER_CRITICAL_TEST_BASE_URL) {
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
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/character-critical-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="character-critical-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the seeded character critical fixture',
    120_000,
  );

  await click('character-card-browser-character-critical-summary');
  await waitFor(
    `!!document.querySelector('[data-testid="character-editor-close"]')`,
    'the test character sheet to open',
  );
  await click('character-editor-tab-special');
  await waitFor(
    `!!document.querySelector('[data-testid="character-custom-critical-summary"]')`,
    'the sheet to show its custom critical summary',
  );

  const baseCritCardText = await evaluate(`(() => {
    const label = [...document.querySelectorAll('*')].find(element => element.textContent?.trim() === 'Base Crit%');
    return label?.parentElement?.textContent?.trim() ?? '';
  })()`);
  assert.match(baseCritCardText, /^Base Crit%\s*4$/,
    `The base critical chance should remain separately visible as 4%; got "${baseCritCardText}"`);
  assertInitialSummary(await readSummary());

  await click('character-editor-tab-perks');
  await click('character-increase-perk-rank-browser-critical-edge');
  await waitFor(
    `document.querySelector('[data-testid="character-active-perk-rank-browser-critical-edge"]')?.textContent.includes('Rank 3/3')`,
    'the Critical Edge rank to increase',
  );
  await click('character-editor-tab-special');
  await waitFor(
    `(document.querySelector('[data-testid="character-custom-critical-summary"]')?.innerText ?? '').includes('Always-active custom chance: +9%')`,
    'the sheet summary to reflect the new perk rank',
  );
  const rankedSummary = await readSummary();
  assert.match(rankedSummary, /Critical Edge: \+9% critical chance/);
  assert.match(rankedSummary, /Critical Edge: ×3\.38 critical damage/);
  assert.match(rankedSummary, /Only with weapons tagged Ranged; during burst attacks/,
    'Increasing an unconditional perk should not erase attack-specific restrictions');

  await click('character-save');
  await waitFor(
    `!document.querySelector('[data-testid="character-editor-close"]')`,
    'the updated character to save and the sheet to close',
  );
  await evaluate(`window.dispatchEvent(new CustomEvent('character-critical-summary-set-hp', {
    detail: { currentHp: 1 },
  }))`);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="character-critical-fixture-state"]').textContent).currentHp === 1`,
    'the character HP condition to change',
  );
  await click('character-card-browser-character-critical-summary');
  await waitFor(
    `!!document.querySelector('[data-testid="character-editor-close"]')`,
    'the updated character sheet to reopen',
  );
  await click('character-editor-tab-special');
  await waitFor(
    `!!document.querySelector('[data-testid="character-custom-critical-summary"]')`,
    'the reopened sheet critical summary',
  );
  const lowHpSummary = await readSummary();
  assert.ok(lowHpSummary.includes('Only below 50% HP'),
    `The low-HP critical condition should be active; got "${lowHpSummary}"`);
  assert.match(lowHpSummary, /Last Stand: \+10% critical chance/);
  assert.doesNotMatch(lowHpSummary, /Inactive now; only below 50% HP/);
  assert.match(lowHpSummary, /Only below 50% HP/);
  assert.match(lowHpSummary, /Only with weapons tagged Ranged; during burst attacks/);
  console.log('Character critical summary browser regression passed for base chance, rank changes, and conditional effects.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
