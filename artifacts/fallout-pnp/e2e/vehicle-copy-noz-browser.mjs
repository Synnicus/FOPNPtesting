import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.VEHICLE_COPY_NOZ_TEST_PORT ?? 8099);
const baseUrl = process.env.VEHICLE_COPY_NOZ_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-vehicle-copy-noz-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
let serverOutput = '';
let tankAvailableColor = null;

const sourceVehicles = [
  {
    id: 'copy-noz-available-source',
    name: 'Copy Regression Available',
    nitrousTanksAvailable: true,
  },
  {
    id: 'copy-noz-unavailable-source',
    name: 'Copy Regression Unavailable',
    nitrousTanksAvailable: false,
  },
].map(vehicle => ({
  ...vehicle,
  category: 'car',
  description: 'Vehicle copy NOz availability regression fixture.',
  isCustom: true,
  topSpeedKph: 120,
  accelerationKphPerRound: 30,
  brakingKphPerRound: 20,
  turningRadiusMeters: 5,
  rangeKm: 300,
  passengers: '2',
  carryingWeightLb: '500',
  fuelCharges: 10,
  armorClass: 0,
  damageResistance: { normal: 0, laser: 0, fire: 0, plasma: 0, explosion: 0 },
  systems: [{ id: 'structure', name: 'Structure', kind: 'structure', currentHp: 80, maxHp: 80 }],
  mountedWeapons: [],
  enhancements: ['NOz Booster'],
  notes: [],
  terrainPilotModifier: 0,
  inMotion: true,
}));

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

function visibleElementExpression(selector) {
  return `(() => {
    const visible = element => {
      if (!element.getClientRects().length) return false;
      for (let current = element; current; current = current.parentElement) {
        const style = getComputedStyle(current);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    return Array.from(document.querySelectorAll(${JSON.stringify(selector)})).filter(visible).at(-1) ?? null;
  })()`;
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
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch {}
    await delay(200);
  }
  let pageInfo = null;
  try {
    pageInfo = await evaluate(`({
      href: location.href,
      title: document.title,
      text: document.body?.innerText?.slice(0, 500),
      testIds: Array.from(document.querySelectorAll('[data-testid]'))
        .slice(0, 20).map(element => element.getAttribute('data-testid')),
    })`);
  } catch {}
  throw new Error(`Timed out waiting for ${description}; page: ${JSON.stringify(pageInfo)}\n${serverOutput}`);
}

async function clickTestId(testId) {
  const clicked = await evaluate(`(() => {
    const visible = element => {
      if (!element.getClientRects().length) return false;
      for (let current = element; current; current = current.parentElement) {
        const style = getComputedStyle(current);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    const element = Array.from(document.querySelectorAll('[data-testid="${testId}"]')).filter(visible).at(-1);
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not find the ${testId} control`);
}

async function setSearch(value) {
  await evaluate(`(() => {
    const input = document.querySelector('[data-testid="equipment-search-input"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await delay(200);
}

async function statusText() {
  return await evaluate(`(() => {
    const element = Array.from(document.querySelectorAll('[data-testid="vehicle-nitrous-tanks-status"]'))
      .filter(candidate => candidate.getClientRects().length
        && getComputedStyle(candidate).display !== 'none'
        && getComputedStyle(candidate).visibility !== 'hidden')
      .at(-1);
    return element?.textContent.trim() ?? null;
  })()`);
}

async function assertFormTankCheckbox(expected, description, availableColor) {
  const checkbox = await evaluate(`(() => {
    const element = Array.from(document.querySelectorAll('[data-testid="vehicle-nitrous-tanks-available"]'))
      .filter(candidate => candidate.getClientRects().length
        && getComputedStyle(candidate).display !== 'none'
        && getComputedStyle(candidate).visibility !== 'hidden')
      .at(-1);
    if (!element) return null;
    return {
      borderColor: getComputedStyle(element).borderColor,
      html: element.outerHTML,
      name: document.querySelector('[data-testid="vehicle-name-input"]')?.value ?? null,
    };
  })()`);
  assert.ok(checkbox, `${description}: the vehicle form tank control should be visible`);
  assert.equal(checkbox.borderColor === availableColor, expected,
    `${description}: expected the saved tank state to be reflected by the checkbox border; name=${checkbox.name}; rendered control: ${checkbox.html}`);
}

async function assertFormTankCheckboxHidden(description) {
  const isVisible = await evaluate(`Array.from(document.querySelectorAll('[data-testid="vehicle-nitrous-tanks-available"]'))
    .some(candidate => candidate.getClientRects().length
      && getComputedStyle(candidate).display !== 'none'
      && getComputedStyle(candidate).visibility !== 'hidden')`);
  assert.equal(isVisible, false, `${description}: the vehicle form tank control should be hidden`);
}

async function openCatalogDetails(vehicleId) {
  await clickTestId(`vehicle-catalog-open-${vehicleId}`);
  await waitFor(
    `!!${visibleElementExpression(`[data-testid="vehicle-details-${vehicleId}"]`)}`,
    `details for ${vehicleId}`,
  );
}

async function verifyCopy(vehicle) {
  const sourceRow = await waitFor(
    `!!document.querySelector('[data-testid="vehicle-catalog-open-${vehicle.id}"]')`,
    `source vehicle ${vehicle.name}`,
  );
  assert.ok(sourceRow);

  await openCatalogDetails(vehicle.id);
  assert.equal(await statusText(), vehicle.nitrousTanksAvailable ? 'Available' : 'Unavailable',
    `${vehicle.name}: source details should display its saved NOz status`);
  const sourceStatusColor = await evaluate(
    `getComputedStyle(document.querySelector('[data-testid="vehicle-nitrous-tanks-status"]')).color`,
  );
  if (vehicle.nitrousTanksAvailable) tankAvailableColor = sourceStatusColor;
  assert.ok(tankAvailableColor, 'The available source should establish the selected checkbox color');
  await clickTestId('vehicle-details-copy');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-nitrous-tanks-available"]')`,
    `${vehicle.name} copy form`,
  );
  await assertFormTankCheckbox(vehicle.nitrousTanksAvailable, `${vehicle.name} copy form`, tankAvailableColor);
  assert.equal(await evaluate(`document.querySelector('[data-testid="vehicle-name-input"]')?.value`), `${vehicle.name} (Copy)`,
    `${vehicle.name}: the form should be editing the new copy`);
  await clickTestId('vehicle-form-save');

  const copyName = `${vehicle.name} (Copy)`;
  const copyTestId = await waitFor(
    `Array.from(document.querySelectorAll('[data-testid^="vehicle-catalog-open-"]'))
      .find(element => element.getAttribute('aria-label') === ${JSON.stringify(`View ${copyName} stats and spawn`)})
      ?.getAttribute('data-testid') ?? null`,
    `${copyName} in the vehicle catalog`,
  );
  await openCatalogDetails(copyTestId.replace('vehicle-catalog-open-', ''));
  assert.equal(await statusText(), vehicle.nitrousTanksAvailable ? 'Available' : 'Unavailable',
    `${copyName}: details should display the copied NOz status`);

  await clickTestId('vehicle-details-edit');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-nitrous-tanks-available"]')`,
    `${copyName} edit form`,
  );
  await assertFormTankCheckbox(vehicle.nitrousTanksAvailable, `${copyName} edit form`, tankAvailableColor);
  await clickTestId('vehicle-form-save');
  await openCatalogDetails(copyTestId.replace('vehicle-catalog-open-', ''));
  assert.equal(await statusText(), vehicle.nitrousTanksAvailable ? 'Available' : 'Unavailable',
    `${copyName}: details should retain the saved status after editing`);
  await clickTestId('vehicle-details-close');

  await openCatalogDetails(vehicle.id);
  await clickTestId('vehicle-details-edit');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-nitrous-tanks-available"]')`,
    `${vehicle.name} source edit form`,
  );
  await assertFormTankCheckbox(vehicle.nitrousTanksAvailable, `${vehicle.name} source edit form`, tankAvailableColor);
  await clickTestId('vehicle-nitrous-tanks-available');
  await clickTestId('vehicle-form-save');

  await openCatalogDetails(vehicle.id);
  const changedSourceStatus = vehicle.nitrousTanksAvailable ? 'Unavailable' : 'Available';
  assert.equal(await statusText(), changedSourceStatus,
    `${vehicle.name}: changing the source should update its tank status`);
  await clickTestId('vehicle-details-close');

  await openCatalogDetails(vehicle.id);
  await clickTestId('vehicle-details-edit');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-enhancement-noz_booster"]')`,
    `${vehicle.name} enhancement editor`,
  );
  await clickTestId('vehicle-enhancement-noz_booster');
  await assertFormTankCheckboxHidden(`${vehicle.name} form after removing NOz`);
  await clickTestId('vehicle-form-save');
  await openCatalogDetails(vehicle.id);
  assert.equal(await statusText(), null,
    `${vehicle.name}: tank status should be hidden while NOz is removed`);
  await clickTestId('vehicle-details-close');

  await openCatalogDetails(vehicle.id);
  await clickTestId('vehicle-details-edit');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-enhancement-noz_booster"]')`,
    `${vehicle.name} enhancement restoration editor`,
  );
  await assertFormTankCheckboxHidden(`${vehicle.name} reopened form without NOz`);
  await clickTestId('vehicle-enhancement-noz_booster');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-nitrous-tanks-available"]')`,
    `${vehicle.name} restored NOz tank control`,
  );
  await assertFormTankCheckbox(changedSourceStatus === 'Available',
    `${vehicle.name} restored NOz form`, tankAvailableColor);
  await clickTestId('vehicle-form-save');
  await openCatalogDetails(vehicle.id);
  assert.equal(await statusText(), changedSourceStatus,
    `${vehicle.name}: restoring NOz should restore the saved tank status in details`);
  await clickTestId('vehicle-details-close');

  await openCatalogDetails(copyTestId.replace('vehicle-catalog-open-', ''));
  assert.equal(await statusText(), vehicle.nitrousTanksAvailable ? 'Available' : 'Unavailable',
    `${copyName}: changing the source should not change the copied tank status`);
  await clickTestId('vehicle-details-close');
}

async function stopProcess(process) {
  if (!process || process.exitCode !== null || process.signalCode !== null) return;
  process.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => process.once('exit', resolve)),
    delay(3000).then(() => process.kill('SIGKILL')),
  ]);
}

try {
  if (!process.env.VEHICLE_COPY_NOZ_TEST_BASE_URL) {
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
    const deadline = Date.now() + 120_000;
    let ready = false;
    while (Date.now() < deadline && !ready) {
      if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/equipment?platform=web`);
        ready = response.ok;
      } catch {}
      if (!ready) await delay(500);
    }
    assert.equal(ready, true, `Timed out waiting for Expo web\n${serverOutput}`);
  }

  chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const devToolsFile = path.join(profile, 'DevToolsActivePort');
  let debugPort;
  const debugDeadline = Date.now() + 15_000;
  while (!debugPort && Date.now() < debugDeadline) {
    try {
      debugPort = Number((await readFile(devToolsFile, 'utf8')).split('\n')[0]);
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
  await cdp('Page.navigate', { url: `${baseUrl}/equipment?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="landscape-screen-equipment"]')`,
    'the Equipment screen',
  );

  await delay(500);
  await evaluate(`(async () => {
    await new Promise((resolve, reject) => {
      const state = ${JSON.stringify({ characters: [], customVehicles: sourceVehicles })};
      const value = JSON.stringify(state);
      localStorage.setItem('@fallout_pnp_v4', value);
      const request = indexedDB.open('fallout-pnp-campaigns', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('snapshots')) request.result.createObjectStore('snapshots');
      };
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction('snapshots', 'readwrite');
        transaction.objectStore('snapshots').put(value, '@fallout_pnp_v4');
        transaction.oncomplete = () => { database.close(); resolve(true); };
        transaction.onerror = () => { database.close(); reject(transaction.error); };
      };
      request.onerror = () => reject(request.error);
    });
    return true;
  })()`);

  await cdp('Page.reload');
  await waitFor(
    `!!document.querySelector('[data-testid="equipment-tab-vehicles"]')`,
    'the vehicle catalog tab after loading the fixture',
  );
  await clickTestId('equipment-tab-vehicles');
  await setSearch('Copy Regression');
  await waitFor(
    `!!document.querySelector('[data-testid="vehicle-catalog-open-copy-noz-available-source"]')`,
    'the seeded NOz-equipped vehicles',
  );

  for (const vehicle of sourceVehicles) await verifyCopy(vehicle);

  console.log('Vehicle copy NOz browser test passed: available and unavailable tank status survived copying, independent copy edits, and source edits.');
} finally {
  if (socket && socket.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
