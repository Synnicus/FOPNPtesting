import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.ARMOR_TAG_PERK_TEST_PORT ?? 8097);
const baseUrl = process.env.ARMOR_TAG_PERK_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-armor-tag-perk-'));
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

async function pickCharacter(role, id, expectedName) {
  await click(`combat-${role}-card`);
  await waitFor(
    `!!document.querySelector('[data-testid="combat-character-picker-option-${id}"]')`,
    `${role} picker to show the test character`,
  );
  await click(`combat-character-picker-option-${id}`);
  await waitFor(
    `!document.querySelector('[data-testid="combat-character-picker-close"]')`,
    `${role} picker to close after choosing the character`,
  );
  const selected = `[...document.querySelectorAll('[data-testid="combat-${role}-name"]')]`
    + `.some(element => element.textContent.includes(${JSON.stringify(expectedName)}))`;
  await waitFor(selected, `${role} selection to update`);
}

async function chanceToHit() {
  return evaluate(`Number(document.querySelector(
    '[data-testid="combat-calculator-chance-to-hit-value"]',
  )?.textContent)`);
}

async function setArmor(armorId) {
  await evaluate(`window.dispatchEvent(new CustomEvent('armor-tag-perk-change', {
    detail: { armorId: ${JSON.stringify(armorId)} },
  }))`);
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="armor-tag-perk-fixture-state"]').textContent).attackerArmorId`
      + ` === ${JSON.stringify(armorId)}`,
    `attacker armor to update to ${armorId ?? 'none'}`,
  );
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
      const response = await fetch(`${baseUrl}/armor-tag-perk-test?platform=web`);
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
  if (!process.env.ARMOR_TAG_PERK_TEST_BASE_URL) {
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
    width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/armor-tag-perk-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="armor-tag-perk-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the seeded armor-tag fixture',
    120_000,
  );

  await pickCharacter('attacker', 'browser-armor-tag-perk-attacker', 'Armor Tag Attacker');
  await pickCharacter('defender', 'browser-armor-tag-perk-defender', 'Armor Tag Defender');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-calculator-chance-to-hit-value"]')`,
    'a visible combat chance-to-hit value',
  );
  const baseChance = await chanceToHit();
  assert.ok(Number.isInteger(baseChance) && baseChance > 0 && baseChance < 87,
    `Expected a usable baseline chance-to-hit below the 99% cap; got ${baseChance}%`);

  await setArmor('browser-tagged-armor');
  await waitFor(
    `(Number(document.querySelector('[data-testid="combat-calculator-chance-to-hit-value"]').textContent)`
      + ` === ${baseChance + 12})`,
    'the tagged-armor bonus to update displayed chance-to-hit',
  );
  assert.equal(await chanceToHit(), baseChance + 12,
    'wearing campaign-tagged armor should add the custom perk to chance-to-hit');

  await setArmor('browser-untagged-armor');
  await waitFor(
    `Number(document.querySelector('[data-testid="combat-calculator-chance-to-hit-value"]').textContent)`
      + ` === ${baseChance}`,
    'replacement armor to remove the old bonus from chance-to-hit',
  );
  assert.equal(await chanceToHit(), baseChance,
    'replacing tagged armor should immediately remove its bonus');

  await setArmor('browser-tagged-armor');
  await waitFor(
    `Number(document.querySelector('[data-testid="combat-calculator-chance-to-hit-value"]').textContent)`
      + ` === ${baseChance + 12}`,
    'the tagged-armor bonus to return',
  );
  await setArmor(null);
  await waitFor(
    `Number(document.querySelector('[data-testid="combat-calculator-chance-to-hit-value"]').textContent)`
      + ` === ${baseChance}`,
    'unequipping armor to remove the bonus from chance-to-hit',
  );
  assert.equal(await chanceToHit(), baseChance,
    'unequipping tagged armor should immediately remove its bonus');

  console.log('Armor-tag perk browser regression passed for worn, replaced, and unequipped armor.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
