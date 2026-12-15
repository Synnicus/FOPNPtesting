import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.EQUIPMENT_WEAPON_SOUND_TEST_PORT ?? 8123);
const baseUrl = process.env.EQUIPMENT_WEAPON_SOUND_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-equipment-weapon-sound-'));
const weaponId = 'browser-sound-edit-weapon';
const profileId = 'browser-sound-edit-profile';
const renamedProfile = 'Browser Sound Renamed';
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
  let lastError;
  let lastValue;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
    } catch (error) {
      lastError = error;
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}; last value: ${JSON.stringify(lastValue)}\n${serverOutput}`);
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

async function fillInput(selector, value) {
  const filled = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!(element instanceof HTMLInputElement)) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(filled, true, `Expected input ${selector} to exist`);
}

async function fixtureState() {
  const text = await waitFor(
    `document.querySelector('[data-testid="equipment-weapon-sound-fixture-state"]')?.textContent`,
    'the weapon sound editor fixture state',
  );
  return JSON.parse(text);
}

async function chooseFile({ name, mimeType, size, wav = false }) {
  await click('choose-custom-weapon-sound-audio');
  await waitFor('document.querySelectorAll(\'input[type="file"]\').length > 0', 'the browser audio file input');
  const selected = await evaluate(`(() => {
    const inputs = [...document.querySelectorAll('input[type="file"]')];
    const input = inputs.at(-1);
    if (!input) return false;
    const bytes = new Uint8Array(${size});
    if (${wav}) {
      const view = new DataView(bytes.buffer);
      const writeText = (offset, text) => {
        for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
      };
      writeText(0, 'RIFF');
      view.setUint32(4, bytes.length - 8, true);
      writeText(8, 'WAVE');
      writeText(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, 8000, true);
      view.setUint32(28, 16000, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeText(36, 'data');
      view.setUint32(40, bytes.length - 44, true);
    }
    const file = new File([bytes], ${JSON.stringify(name)}, { type: ${JSON.stringify(mimeType)} });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(selected, true, `Expected to select ${name} in the browser file input`);
}

async function waitForAlertCount(count) {
  return waitFor(
    `window.__weaponSoundAlerts?.length >= ${count}`,
    `weapon sound validation alert ${count}`,
  );
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/equipment-weapon-sound-test?platform=web`);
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

try {
  if (!process.env.EQUIPMENT_WEAPON_SOUND_TEST_BASE_URL) {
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
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__weaponSoundAlerts = [];
      window.alert = message => window.__weaponSoundAlerts.push(String(message));
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (typeof value === 'string' && value.length > 4 * 1024 * 1024) return;
        return originalSetItem.call(this, key, value);
      };
    })();`,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/equipment-weapon-sound-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="equipment-weapon-sound-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the seeded custom weapon and four sound profiles',
  );
  const initialState = await fixtureState();
  assert.equal(initialState.weaponId, weaponId);
  assert.equal(initialState.profileId, profileId);
  assert.equal(initialState.profileLabel, 'Browser Sound Original');
  assert.equal(initialState.audioChanged, false);

  await click('equipment-weapon-filter-custom');
  await waitFor(
    `!!document.querySelector('[data-testid="edit-custom-weapon-${weaponId}"]')`,
    'the seeded custom weapon row in Equipment',
  );
  await click(`edit-custom-weapon-${weaponId}`);
  await waitFor(`!!document.querySelector('[data-testid="custom-weapon-name"]')`, 'the custom weapon editor');
  await click('weapon-sound-profile-picker');
  await waitFor(
    `!!document.querySelector('[data-testid="edit-weapon-sound-profile-${profileId}"]')`,
    'the assigned custom sound profile',
  );
  const assignmentText = await evaluate(
    `document.querySelector('[data-testid="weapon-sound-assignments-${profileId}"]')?.textContent`,
  );
  assert.ok(assignmentText.includes('Browser Sound Test Weapon'), 'The profile editor should show its assigned weapon.');
  await click(`edit-weapon-sound-profile-${profileId}`);
  await fillInput('[data-testid="custom-weapon-sound-name"]', renamedProfile);

  await chooseFile({ name: 'not-audio.png', mimeType: 'image/png', size: 16 });
  await waitForAlertCount(1);
  const invalidTypeAlert = await evaluate('window.__weaponSoundAlerts[0]');
  assert.ok(invalidTypeAlert.includes('Unsupported audio file'), `Unexpected invalid-file warning: ${invalidTypeAlert}`);
  let afterInvalidType = await fixtureState();
  assert.equal(afterInvalidType.profileLabel, 'Browser Sound Original');
  assert.equal(afterInvalidType.audioChanged, false, 'An invalid file must not alter the saved clip.');

  await chooseFile({ name: 'unreadable.wav', mimeType: 'audio/wav', size: 8044 });
  await waitForAlertCount(2);
  const unreadableAlert = await evaluate('window.__weaponSoundAlerts[1]');
  assert.ok(unreadableAlert.includes('Could not read audio'), `Unexpected unreadable-metadata warning: ${unreadableAlert}`);
  const afterUnreadableMetadata = await fixtureState();
  assert.equal(afterUnreadableMetadata.profileLabel, 'Browser Sound Original');
  assert.equal(afterUnreadableMetadata.audioChanged, false, 'Unreadable metadata must not alter the saved clip.');
  assert.equal(afterUnreadableMetadata.durationMs, undefined, 'Unreadable metadata must not save a duration.');

  const limitBytes = 20 * 1024 * 1024;
  await chooseFile({
    name: 'over-campaign-total.wav',
    mimeType: 'audio/wav',
    size: 5 * 1024 * 1024 + 1024,
    wav: true,
  });
  await waitFor(
    `document.body.innerText.includes('Audio clip ready ·')`,
    'the oversized-for-total replacement clip to finish loading',
  );
  await waitFor(
    `document.querySelectorAll('input[type="file"]').length === 0`,
    'the browser picker to finish removing its temporary input',
  );
  await click('save-custom-weapon-sound');
  await waitForAlertCount(3);
  const overageAlert = await evaluate('window.__weaponSoundAlerts[2]');
  assert.ok(overageAlert.includes('Profile storage limit reached'), `Unexpected campaign-total warning: ${overageAlert}`);
  assert.ok(overageAlert.includes(String(limitBytes / (1024 * 1024))), 'The campaign-total warning should include its limit.');
  const rejectedSaveState = await fixtureState();
  assert.equal(rejectedSaveState.profileLabel, 'Browser Sound Original');
  assert.equal(rejectedSaveState.audioChanged, false, 'An over-limit replacement must not be saved.');

  await chooseFile({ name: 'replacement.wav', mimeType: 'audio/wav', size: 8044, wav: true });
  await waitFor(
    `document.body.innerText.includes('Audio clip ready · 500 ms')`,
    'the valid replacement audio clip to finish loading',
  );
  await waitFor(
    `document.querySelectorAll('input[type="file"]').length === 0`,
    'the browser picker to finish removing its temporary input',
  );
  await click('save-custom-weapon-sound');
  await waitFor(
    `(() => {
      const state = JSON.parse(document.querySelector('[data-testid="equipment-weapon-sound-fixture-state"]')?.textContent ?? '{}');
      return state.profileLabel === ${JSON.stringify(renamedProfile)} && state.audioChanged && state.durationMs === 500;
    })()`,
    'the renamed profile and short replacement clip to save',
  );
  const savedShortState = await fixtureState();
  assert.equal(savedShortState.weaponId, weaponId);
  assert.equal(savedShortState.profileId, profileId, 'Editing the profile must preserve the weapon assignment ID.');
  assert.equal(savedShortState.profileLabel, renamedProfile);
  assert.equal(savedShortState.audioChanged, true, 'The edited profile should contain the replacement clip.');
  assert.equal(savedShortState.durationMs, 500, 'The short clip should save its measured duration.');
  await click(`edit-weapon-sound-profile-${profileId}`);
  await waitFor(
    `document.body.innerText.includes('Audio clip ready · 500 ms')`,
    'the short clip duration to remain visible after reopening the profile',
  );

  await chooseFile({ name: 'long-replacement.wav', mimeType: 'audio/wav', size: 32044, wav: true });
  await waitFor(
    `document.body.innerText.includes('Audio clip ready · 2000 ms')`,
    'the long replacement audio clip to finish loading',
  );
  await waitFor(
    `document.querySelectorAll('input[type="file"]').length === 0`,
    'the browser picker to finish removing its temporary input',
  );
  await click('save-custom-weapon-sound');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="equipment-weapon-sound-fixture-state"]')?.textContent ?? '{}').durationMs === 2000`,
    'the long clip duration to save',
  );
  const updatedProfileRow = await evaluate(
    `document.querySelector('[data-testid="weapon-sound-profile-${profileId}"]')?.innerText`,
  );
  assert.ok(updatedProfileRow.includes(renamedProfile), 'The updated name should appear in the profile list.');
  await click(`edit-weapon-sound-profile-${profileId}`);
  await waitFor(
    `document.body.innerText.includes('Audio clip ready · 2000 ms')`,
    'the long clip duration to remain visible after reopening the profile',
  );
  const savedLongState = await fixtureState();
  assert.equal(savedLongState.weaponId, weaponId);
  assert.equal(savedLongState.profileId, profileId, 'The second edit must preserve the weapon assignment ID.');
  assert.equal(savedLongState.profileLabel, renamedProfile);
  assert.equal(savedLongState.durationMs, 2000, 'The long clip should save and reopen with its measured duration.');
  console.log('Browser weapon sound editing retained short and long clip durations after reopening and rejected unreadable and over-limit files.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
