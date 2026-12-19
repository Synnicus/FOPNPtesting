import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.EQUIPMENT_VEHICLE_ART_TEST_PORT ?? 8132);
const baseUrl = process.env.EQUIPMENT_VEHICLE_ART_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-equipment-vehicle-art-'));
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
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(150);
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

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/equipment-vehicle-art-test?platform=web`);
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
  if (!process.env.EQUIPMENT_VEHICLE_ART_TEST_BASE_URL) {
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
    width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/equipment-vehicle-art-test?platform=web` });

  await waitFor(
    `!!document.querySelector('[data-testid="equipment-tab-vehicles"]')`,
    'the Equipment screen and vehicle category tab',
  );
  await click('equipment-tab-vehicles');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-catalog-open-browser-no-bundled-vehicle"]')`,
    'the synthetic built-in profile without bundled art',
  );
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-catalog-open-browser-custom-no-photo-vehicle"]')`,
    'the synthetic custom vehicle without a photo',
  );
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-catalog-open-browser-custom-with-photo-vehicle"]')`,
    'the synthetic custom vehicle with its own photo',
  );

  const customFallbackVisible = await evaluate(`(() => {
    const fallback = document.querySelector('[data-testid="vehicle-category-fallback-browser-custom-no-photo-vehicle"]');
    const row = document.querySelector('[data-testid="vehicle-catalog-open-browser-custom-no-photo-vehicle"]');
    return !!fallback && !!fallback.querySelector('svg path') && !!row
      && !document.querySelector('[data-testid="vehicle-built-in-art-browser-custom-no-photo-vehicle"]');
  })()`);
  assert.equal(
    customFallbackVisible,
    true,
    'A custom vehicle without its own photo should render the generic category silhouette.',
  );
  const customPhotoVisible = await evaluate(`(() => {
    const row = document.querySelector('[data-testid="vehicle-catalog-open-browser-custom-with-photo-vehicle"]');
    const photo = row?.parentElement?.querySelector('img[src^="data:image/png;base64,"]');
    return !!photo
      && !document.querySelector('[data-testid="vehicle-category-fallback-browser-custom-with-photo-vehicle"]')
      && !document.querySelector('[data-testid="vehicle-built-in-art-browser-custom-with-photo-vehicle"]');
  })()`);
  assert.equal(
    customPhotoVisible,
    true,
    'A custom vehicle photo should remain visible instead of being covered by fallback artwork.',
  );

  await waitFor(
    `(() => {
      const row = document.querySelector('[data-testid="vehicle-catalog-open-corvega_highwayman"]');
      const photo = row?.parentElement?.querySelector('img[src^="data:image/png;base64,"]');
      return !!photo && !document.querySelector('[data-testid="vehicle-built-in-art-corvega_highwayman"]');
    })()`,
    'the campaign portrait override to replace bundled Corvega art in its catalog row',
  );
  await click('vehicle-catalog-open-corvega_highwayman');
  await waitFor(
    `(() => {
      const preview = document.querySelector('[data-testid="vehicle-photo-corvega_highwayman-crop-preview"]');
      return !!preview?.querySelector('img[src^="data:image/png;base64,"]')
        && !document.querySelector('[data-testid="vehicle-built-in-art-corvega_highwayman"]');
    })()`,
    'the campaign portrait override to appear in Corvega details without bundled art covering it',
  );
  await click('vehicle-photo-corvega_highwayman-remove');
  await waitFor(
    `(() => {
      const image = document.querySelector('[data-testid="vehicle-built-in-art-corvega_highwayman"] img');
      return image?.complete && image.naturalWidth > 0
        && !document.querySelector('[data-testid="vehicle-photo-corvega_highwayman-remove"]');
    })()`,
    'removing the campaign portrait to restore Corvega bundled artwork in the details card',
  );
  await click('vehicle-details-close');

  for (const vehicleId of ['corvega_highwayman', 'canyonero_suv']) {
    await waitFor(
      `(() => {
        const image = document.querySelector('[data-testid="vehicle-built-in-art-${vehicleId}"] img');
        return image?.complete && image.naturalWidth > 0 && image.currentSrc.startsWith('data:image/png;base64,');
      })()`,
      `the ${vehicleId} bundled artwork to load in its catalog row`,
    );
    assert.equal(
      await evaluate(`!!document.querySelector('[data-testid="vehicle-category-fallback-${vehicleId}"]')`),
      false,
      `${vehicleId} should not render the generic category fallback when bundled art exists.`,
    );

    await click(`vehicle-catalog-open-${vehicleId}`);
    await waitFor(
      `document.querySelectorAll('[data-testid="vehicle-built-in-art-${vehicleId}"]').length >= 2
        && [...document.querySelectorAll('[data-testid="vehicle-built-in-art-${vehicleId}"] img')]
          .some(image => image.complete && image.naturalWidth > 0)`,
      `the ${vehicleId} bundled artwork to load in the vehicle details card`,
    );
    await click('vehicle-details-close');
  }

  await click('vehicle-catalog-open-corvega_highwayman');
  await click('vehicle-details-copy');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-form-save"]')`,
    'the prefilled custom vehicle form',
  );
  await click('vehicle-form-save');
  await click('equipment-vehicles-filter-custom');
  await waitFor(
    `(() => {
      const row = [...document.querySelectorAll('[data-testid^="vehicle-catalog-open-"]')]
        .find(element => element.textContent.includes('Highwayman') && element.textContent.includes('(Copy)'));
      if (!row) return false;
      const id = row.getAttribute('data-testid').replace('vehicle-catalog-open-', '');
      const image = document.querySelector('[data-testid="vehicle-built-in-art-' + id + '"] img');
      return image?.complete && image.naturalWidth > 0
        && image.currentSrc.startsWith('data:image/png;base64,');
    })()`,
    'the customized Corvega copy to retain and load its bundled art',
    15_000,
  );
  await click('equipment-vehicles-filter-all');

  const fallbackVisible = await evaluate(`(() => {
    const fallback = document.querySelector('[data-testid="vehicle-category-fallback-browser-no-bundled-vehicle"]');
    const row = document.querySelector('[data-testid="vehicle-catalog-open-browser-no-bundled-vehicle"]');
    return !!fallback && !!fallback.querySelector('svg path') && !!row
      && !document.querySelector('[data-testid="vehicle-built-in-art-browser-no-bundled-vehicle"]');
  })()`);
  assert.equal(
    fallbackVisible,
    true,
    'A built-in profile without a bundled image should render the generic category silhouette.',
  );

  console.log('Equipment vehicle-art regression passed: a campaign portrait replaced and then restored Corvega bundled art; Corvega and Canyonero art loaded in the list and details cards; custom photos and customized copies retained their artwork; built-in and custom profiles without bundled art used the generic fallback.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
