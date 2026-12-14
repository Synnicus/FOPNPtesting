import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.VEHICLE_TARGET_SWITCH_TEST_PORT ?? 8113);
const baseUrl = process.env.VEHICLE_TARGET_SWITCH_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-vehicle-target-switch-'));
const campaignNames = ['Vehicle Target Source', 'Vehicle Target Destination'];
const campaignBundles = campaignNames.map(name => {
  const result = spawnSync('node', [
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
    '--experimental-strip-types',
    'e2e/create-vehicle-target-campaign-fixture.mjs',
    name,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Could not create campaign fixture:\n${result.stderr}`);
  return JSON.parse(result.stdout);
});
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
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}`);
}

async function clickTestId(testId) {
  await waitFor(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    return element && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  })()`, `control ${testId}`);
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    element?.click();
    return !!element;
  })()`);
  assert.equal(clicked, true, `Expected ${testId} to exist`);
}

async function clickByLabel(label) {
  await waitFor(`!![...document.querySelectorAll('[aria-label]')]
    .find(element => element.getAttribute('aria-label') === ${JSON.stringify(label)})`,
  `navigation control ${label}`);
  await evaluate(`(() => {
    const element = [...document.querySelectorAll('[aria-label]')]
      .find(candidate => candidate.getAttribute('aria-label') === ${JSON.stringify(label)});
    element?.click();
    return !!element;
  })()`);
}

async function clickExactText(text) {
  const clicked = await evaluate(`(() => {
    const element = [...document.querySelectorAll('*')].find(candidate =>
      candidate.children.length === 0 && candidate.textContent?.trim() === ${JSON.stringify(text)}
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
  assert.equal(filled, true, `Expected input ${selector}`);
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

async function importCampaign(bundle) {
  await clickByLabel('Campaign');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-campaign"]')`,
    'the Campaign screen');
  await clickExactText('PASTE JSON INSTEAD');
  await waitFor(`!!document.querySelector('[data-testid="campaign-import-json-input"]')`,
    'the campaign paste form');
  await fillInput('[data-testid="campaign-import-json-input"]', JSON.stringify(bundle));
  await evaluate('window.confirm = () => true');
  await clickTestId('campaign-import-json-submit');
  const loadedCampaign = await waitFor(`(async () => {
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
      return serialized && JSON.parse(serialized).campaignName === ${JSON.stringify(bundle.state.campaignName)};
    } finally {
      database.close();
    }
  })()`, `${bundle.state.campaignName} to load`, 15_000).catch(async error => {
    const diagnostics = await evaluate(`(async () => {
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
        return { campaignName: serialized ? JSON.parse(serialized).campaignName : null,
          visibleText: document.body.innerText.slice(-1200) };
      } finally {
        database.close();
      }
    })()`);
    throw new Error(`${error.message}; browser state: ${JSON.stringify(diagnostics)}`);
  });
  assert.equal(loadedCampaign, true);
}

async function selectVehicleAndTargetEngine() {
  await clickByLabel('Combat');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-combat-calculator"]')`,
    'the Combat screen');
  await clickTestId('combat-defender-card');
  await clickTestId('combat-character-picker-option-vehicle-target-shared-vehicle');
  await waitFor(`document.querySelector('[data-testid="combat-target-vehicle-system"]')
    ?.textContent.includes('TARGET: Structure')`, 'the vehicle Structure target');
  await clickTestId('combat-target-vehicle-system');
  await clickTestId('combat-vehicle-system-option-engine');
  await waitFor(`document.querySelector('[data-testid="combat-target-vehicle-system"]')
    ?.textContent.includes('TARGET: Engine')`, 'the selected Engine target');
}

async function selectVehicleWithoutChangingTarget() {
  await clickByLabel('Combat');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-combat-calculator"]')`,
    'the Combat screen');
  await clickTestId('combat-defender-card');
  await clickTestId('combat-character-picker-option-vehicle-target-shared-vehicle');
  await waitFor(`document.querySelector('[data-testid="combat-target-vehicle-system"]')
    ?.textContent.includes('TARGET: Structure')`, 'the new vehicle Structure target');
}

async function assertVehicleSystemPickerClosedAfterReselect() {
  await waitFor(`document.querySelector('[data-testid="combat-target-vehicle-system"]')
    ?.textContent.includes('TARGET: Structure')`, 'the reselected vehicle defender');
  await delay(300);
  assert.equal(
    await evaluate(`(() => {
      const title = document.querySelector('[data-testid="combat-vehicle-system-picker-title"]');
      return !!title && title.getClientRects().length > 0
        && getComputedStyle(title).visibility !== 'hidden';
    })()`),
    false,
    'Reselecting a vehicle after storage and restore must not reopen the system picker',
  );
}

async function storeAndRestoreVehicleDefenderWhilePickerIsOpen() {
  const vehicleName = 'Vehicle Target Destination Corvega';
  await clickTestId('combat-target-vehicle-system');
  await waitFor(`!!document.querySelector('[data-testid="combat-vehicle-system-picker-title"]')`,
    'the vehicle system picker before storage');
  await clickByLabel('Characters');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-characters"]')`,
    'the Characters screen');
  await clickByLabel(`Store ${vehicleName}`);
  await clickTestId('character-action-confirmation-confirm');
  await clickTestId('character-storage-toggle');
  await clickByLabel(`Restore ${vehicleName}`);
  await clickTestId('character-action-confirmation-confirm');
  await clickByLabel('Combat');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-combat-calculator"]')`,
    'the Combat screen after restoring the vehicle');
  await clickTestId('combat-defender-card');
  await clickTestId('combat-character-picker-option-vehicle-target-shared-vehicle');
  await assertVehicleSystemPickerClosedAfterReselect();
}

try {
  if (!process.env.VEHICLE_TARGET_SWITCH_TEST_BASE_URL) {
    expo = spawn('pnpm', ['exec', 'expo', 'start', '--web', '--localhost', '--port', String(port)], {
      cwd: process.cwd(),
      env: { ...process.env, EXPO_PUBLIC_DOMAIN: process.env.EXPO_PUBLIC_DOMAIN ?? `127.0.0.1:${port}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expo.stdout.on('data', chunk => { serverOutput += chunk.toString(); });
    expo.stderr.on('data', chunk => { serverOutput += chunk.toString(); });
    const deadline = Date.now() + 120_000;
    let ready = false;
    let lastError;
    while (Date.now() < deadline) {
      if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/?platform=web`);
        if (response.ok) {
          ready = true;
          break;
        }
        lastError = new Error(`Expo returned HTTP ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      await delay(500);
    }
    if (!ready) throw new Error(`Timed out waiting for Expo web: ${lastError}\n${serverOutput}`);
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
    width: 1365, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="new-campaign"]')`, 'the welcome screen');
  await clickTestId('new-campaign');
  await waitFor(`!!document.querySelector('[data-testid="new-campaign-confirm"]')`, 'the new campaign form');
  await fillInput('[data-testid="new-campaign-name"]', 'Vehicle Target Browser Baseline');
  await clickTestId('new-campaign-confirm');

  await importCampaign(campaignBundles[0]);
  await selectVehicleAndTargetEngine();
  await importCampaign(campaignBundles[1]);
  await selectVehicleWithoutChangingTarget();
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-target-vehicle-system"]')?.textContent.trim()`),
    'TARGET: Structure',
    'Loading the second campaign must reset the target even when vehicle and character IDs are reused',
  );
  await storeAndRestoreVehicleDefenderWhilePickerIsOpen();

  console.log('Vehicle target browser regression passed: campaign changes reset the target, and storing then restoring a defender does not reopen the system picker.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
