import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.VEHICLE_GUNNER_TEST_PORT ?? 8100);
const baseUrl = process.env.VEHICLE_GUNNER_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-vehicle-gunner-'));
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
  while (Date.now() < deadline) {
    try {
      const value = await evaluate(expression);
      if (value) return value;
    } catch {}
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}\n${serverOutput}`);
}

async function click(testId) {
  const point = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') return null;
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return rect.width > 0 && rect.height > 0 && (hit === element || element.contains(hit)) ? { x, y } : null;
  })()`);
  assert.ok(point, `${testId} should be visible and receive a pointer event`);
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1,
  });
  await delay(150);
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
  if (!process.env.VEHICLE_GUNNER_TEST_BASE_URL) {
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
        ready = (await fetch(`${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1&weaponSelection=1&gunnerControls=1`)).ok;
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

  // Set the phone viewport before navigation so React Native Web receives the
  // intended dimensions during its first responsive layout pass.
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1&weaponSelection=1&gunnerControls=1`,
  });
  await waitFor(`window.innerWidth === 390 && window.innerHeight === 844
    && !!document.querySelector('[data-testid="combat-tool-panels-gunner-state"]')
    && !!document.querySelector('[data-testid="combat-hud-weapon-browser-gunner-mount-mg3"]')`,
  'the phone-sized gunner HUD with multiple assigned mounts');
  await delay(350);

  const initialGeometry = await evaluate(`(() => {
    const rect = id => {
      const element = document.querySelector('[data-testid="' + id + '"]');
      if (!element) return null;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const center = rect('combat-hud-center-controls');
    const actions = rect('combat-hud-action-controls');
    const dock = rect('combat-hud-dock');
    const weapon = document.querySelector('[data-testid="combat-hud-weapon-browser-gunner-mount-mg3"]');
    let weaponScroll = weapon?.parentElement ?? null;
    while (weaponScroll && weaponScroll !== document.body
      && weaponScroll.scrollWidth <= weaponScroll.clientWidth + 1) {
      weaponScroll = weaponScroll.parentElement;
    }
    const scroll = weaponScroll?.getBoundingClientRect();
    return {
      center, actions, dock,
      scroll: scroll ? { left: scroll.left, right: scroll.right, top: scroll.top, bottom: scroll.bottom } : null,
      mounted: ['mg3', 'm2hb'].map(id => rect('combat-hud-weapon-browser-gunner-mount-' + id)),
    };
  })()`);
  assert.ok(initialGeometry.center && initialGeometry.actions && initialGeometry.dock,
    `Expected all HUD regions to be present: ${JSON.stringify(initialGeometry)}`);
  assert.ok(initialGeometry.center.right <= initialGeometry.actions.left + 1,
    `Weapon controls must end before the action buttons: ${JSON.stringify(initialGeometry)}`);
  assert.ok(initialGeometry.scroll
    && initialGeometry.scroll.left >= initialGeometry.center.left - 1
    && initialGeometry.scroll.right <= initialGeometry.center.right + 1,
  `The mount strip should remain clipped to its weapon-control region: ${JSON.stringify(initialGeometry)}`);
  assert.ok(initialGeometry.mounted[0].left >= initialGeometry.scroll.left - 1
    && initialGeometry.mounted[0].right <= initialGeometry.scroll.right + 1,
  `The selected mount button should fit inside the weapon strip: ${JSON.stringify(initialGeometry)}`);

  const secondMountIsInStrip = await evaluate(`(() => {
    const weapon = document.querySelector('[data-testid="combat-hud-weapon-browser-gunner-mount-mg3"]');
    const second = document.querySelector('[data-testid="combat-hud-weapon-browser-gunner-mount-m2hb"]');
    let scroll = weapon?.parentElement ?? null;
    while (scroll && scroll !== document.body
      && scroll.scrollWidth <= scroll.clientWidth + 1) {
      scroll = scroll.parentElement;
    }
    if (!scroll || !second) return false;
    scroll.scrollLeft = scroll.scrollWidth;
    const rect = second.getBoundingClientRect();
    const clip = scroll.getBoundingClientRect();
    return {
      reachable: rect.width > 0 && rect.left >= clip.left - 1 && rect.right <= clip.right + 1,
      scrollLeft: scroll.scrollLeft,
      scrollWidth: scroll.scrollWidth,
      clientWidth: scroll.clientWidth,
      second: { left: rect.left, right: rect.right },
      clip: { left: clip.left, right: clip.right },
    };
  })()`);
  assert.equal(secondMountIsInStrip?.reachable, true,
    `The second mount should be reachable by scrolling inside the weapon strip: ${JSON.stringify(secondMountIsInStrip)}`);
  await click('combat-hud-weapon-browser-gunner-mount-m2hb');
  await waitFor(`JSON.parse(document.querySelector('[data-testid="combat-tool-panels-gunner-state"]').textContent)
    .selectedMountId === 'browser-gunner-mount-m2hb'`,
  'the selected mount to change to the second vehicle weapon');

  await click('combat-hud-reload');
  await waitFor(`(() => {
    const state = JSON.parse(document.querySelector('[data-testid="combat-tool-panels-gunner-state"]').textContent);
    return state.reload?.weaponId === 'browser-gunner-mount-m2hb'
      && state.reload?.characterId === 'browser-panel-character-0';
  })()`, 'reload to route the selected mount through the gunner character');

  await evaluate('window.confirm = () => true');
  await click('combat-hud-open-actions');
  await click('gunner-ammo-picker-open');
  await waitFor(`document.querySelector('[data-testid="gunner-ammo-picker"]')?.textContent
    .includes('M2HB Roof Mount')`,
  'the ammo picker to open for the currently selected mount');
  const pickerState = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="combat-tool-panels-gunner-state"]').textContent`,
  ));
  assert.equal(pickerState.ammoPickerMountId, 'browser-gunner-mount-m2hb');
  console.log(`Mobile gunner controls passed at 390×844: ${JSON.stringify(initialGeometry)}; selected mount, reload callback, and ammo picker stayed on the chosen weapon.`);
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
