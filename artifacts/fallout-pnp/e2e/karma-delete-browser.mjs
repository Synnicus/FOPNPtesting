import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.KARMA_DELETE_TEST_PORT ?? 8117);
const baseUrl = process.env.KARMA_DELETE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-karma-delete-'));
const runName = `Karma delete ${Date.now()}`;
const characterName = `${runName} Character`;
const additions = [
  { amount: '+100', reason: 'Rescued the settlers' },
  { amount: '-25', reason: 'Lost the supplies' },
  { amount: '+40', reason: 'Shared the reward' },
];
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
    throw new Error(result.result?.description
      ?? result.exceptionDetails.exception?.description
      ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
    } catch {}
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}\n${serverOutput}`);
}

async function clickTestId(testId) {
  await waitFor(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    return element && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  })()`, `control ${testId} to be enabled`);
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected enabled control ${testId}`);
}

async function clickByLabel(label) {
  await waitFor(
    `!![...document.querySelectorAll('[aria-label]')]
      .find(candidate => candidate.getAttribute('aria-label') === ${JSON.stringify(label)})`,
    `control labeled "${label}" to appear`,
  );
  const clicked = await evaluate(`(() => {
    const element = [...document.querySelectorAll('[aria-label]')]
      .find(candidate => candidate.getAttribute('aria-label') === ${JSON.stringify(label)});
    element?.click();
    return !!element;
  })()`);
  assert.equal(clicked, true, `Expected control labeled "${label}"`);
}

async function clickExactText(text) {
  const clicked = await evaluate(`(() => {
    const element = [...document.querySelectorAll('*')].find(candidate =>
      candidate.children.length === 0
      && candidate.textContent?.trim() === ${JSON.stringify(text)}
      && candidate.getClientRects().length > 0);
    element?.click();
    return !!element;
  })()`);
  assert.equal(clicked, true, `Expected visible control "${text}"`);
}

async function fillInput(selector, value) {
  const filled = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return false;
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(filled, true, `Expected input ${selector} to exist`);
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/?platform=web`);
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

async function assertTotal(expected, description) {
  const summary = await waitFor(
    `document.querySelector('[data-testid="karma-summary"]')?.innerText`,
    `${description} Karma summary`,
  );
  assert.ok(summary.includes(String(expected)), `${description}: expected Karma total ${expected}, got "${summary}"`);
}

try {
  if (!process.env.KARMA_DELETE_TEST_BASE_URL) {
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
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });

  await waitFor(`!!document.querySelector('[data-testid="new-campaign"]')`, 'the fresh campaign start screen');
  await clickTestId('new-campaign');
  await waitFor(`!!document.querySelector('[data-testid="new-campaign-confirm"]')`, 'the new campaign form');
  await fillInput('[data-testid="new-campaign-name"]', runName);
  await clickTestId('new-campaign-confirm');
  await clickByLabel('Characters');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-characters"]')`, 'the Characters screen');

  await clickTestId('open-character-editor');
  await waitFor(`!!document.querySelector('[data-testid="character-name-input"]')`, 'the character editor');
  await fillInput('[data-testid="character-name-input"]', characterName);
  await clickExactText('KARMA & REPUTATION');
  await waitFor(`!!document.querySelector('[data-testid="karma-change-input"]')`, 'the Karma tab');

  for (let index = 0; index < additions.length; index += 1) {
    const entry = additions[index];
    await fillInput('[data-testid="karma-change-input"]', entry.amount);
    await fillInput('[data-testid="karma-reason-input"]', entry.reason);
    await clickTestId('karma-record-change');
    await waitFor(
      `document.body.innerText.includes(${JSON.stringify(`KARMA HISTORY (${index + 1})`)})`,
      `Karma entry ${index + 1} to be recorded`,
    );
  }
  await assertTotal(115, 'After recording three entries');

  const targetEntry = additions[1];
  await evaluate(`(() => {
    window.__karmaDeletePrompts = [];
    window.confirm = message => {
      window.__karmaDeletePrompts.push(String(message));
      return false;
    };
  })()`);
  await clickByLabel(`Delete Karma log entry: ${targetEntry.reason}`);
  await waitFor(`window.__karmaDeletePrompts?.length === 1`, 'the browser delete confirmation to appear');
  const cancelPrompt = await evaluate('window.__karmaDeletePrompts[0]');
  assert.ok(cancelPrompt.includes('Delete this Karma history entry?'), 'The browser should ask before deleting Karma history.');
  assert.ok(cancelPrompt.includes('cannot be undone'), 'The confirmation should explain that deletion cannot be undone.');
  await waitFor(`document.body.innerText.includes('KARMA HISTORY (3)')`, 'the canceled history to remain unchanged');
  await waitFor(`document.body.innerText.includes(${JSON.stringify(targetEntry.reason)})`,
    'the canceled entry to remain visible');
  await assertTotal(115, 'After canceling deletion');
  for (const entry of additions) {
    assert.ok(
      await evaluate(`document.body.innerText.includes(${JSON.stringify(entry.reason)})`),
      `Canceling deletion should preserve "${entry.reason}"`,
    );
  }

  await evaluate(`(() => {
    window.__karmaDeletePrompts = [];
    window.confirm = message => {
      window.__karmaDeletePrompts.push(String(message));
      return true;
    };
  })()`);
  await clickByLabel(`Delete Karma log entry: ${targetEntry.reason}`);
  await waitFor(`window.__karmaDeletePrompts?.length === 1`, 'the browser delete confirmation for the accepted deletion');
  await waitFor(`document.body.innerText.includes('KARMA HISTORY (2)')`, 'the selected entry to be removed');
  await waitFor(`!document.body.innerText.includes(${JSON.stringify(targetEntry.reason)})`,
    'the selected explanation to disappear');
  await assertTotal(140, 'After confirming deletion');
  for (const entry of additions.filter(item => item !== targetEntry)) {
    assert.ok(
      await evaluate(`document.body.innerText.includes(${JSON.stringify(entry.reason)})`),
      `Confirming deletion should preserve "${entry.reason}"`,
    );
  }

  await clickTestId('character-save');
  await waitFor(
    `document.querySelector('[data-testid="landscape-screen-characters"]')?.innerText.includes(${JSON.stringify(characterName)})`,
    'the character editor to save and close',
  );
  const savedCharacter = await waitFor(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaigns', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const serialized = await new Promise((resolve, reject) => {
        const request = database.transaction('snapshots', 'readonly')
          .objectStore('snapshots').get('@fallout_pnp_v4');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const state = serialized ? JSON.parse(serialized) : null;
      return state?.characters?.find(character => character.name === ${JSON.stringify(characterName)});
    } finally {
      database.close();
    }
  })()`, 'the Karma history changes to persist');
  assert.equal(savedCharacter.karma, 140, 'The saved Karma total should reflect the confirmed deletion.');
  assert.deepEqual(
    savedCharacter.karmaLog.map(entry => entry.reason),
    additions.filter(item => item !== targetEntry).map(entry => entry.reason),
    'The saved history should omit only the confirmed entry.',
  );
  console.log('Browser Karma deletion regression passed: cancel preserved all entries and confirming removed only the selected entry and recalculated the total.');
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
