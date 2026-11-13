import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.WEAPON_TARGET_TEST_PORT ?? 8098);
const baseUrl = process.env.WEAPON_TARGET_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-weapon-target-'));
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
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}`);
}

async function pointerClick(testID) {
  const point = await evaluate(`(() => {
    const target = document.querySelector('[data-testid="${testID}"]');
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return null;
    const rect = target.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return rect.width > 0 && rect.height > 0 && (hit === target || target.contains(hit))
      ? { x, y }
      : null;
  })()`);
  assert.ok(point, `Expected ${testID} to be visible and receive a pointer hit`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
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

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/combat-tool-panels-test?platform=web&weaponSelection=1`);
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
  if (!process.env.WEAPON_TARGET_TEST_BASE_URL) {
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
  await cdp('Page.navigate', {
    url: `${baseUrl}/combat-tool-panels-test?platform=web&selectCharacter=1&weaponSelection=1`,
  });
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-toggle-3d"]')
      && document.querySelector('[data-testid="combat-tool-panels-attacker-id"]')?.textContent === ''
      && JSON.parse(document.querySelector('[data-testid="combat-tool-panels-fit-board-state"]')?.textContent ?? '{}')
        .visibleCharacterIds?.includes('browser-panel-character-2')`,
    'the isolated combat fixture with no active attacker',
  );
  await delay(300);
  await evaluate('window.dispatchEvent(new Event("combat-tool-panels-start-combat"))');
  await waitFor(
    `document.querySelector('[data-testid="combat-tool-panels-active-id"]')?.textContent === 'browser-panel-character-0'`,
    'the fixture initiative to start',
  );

  await pointerClick('combat-initiative-entry-browser-panel-character-1');
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Combatant 02')
      && !!document.querySelector('[data-testid="combat-hud-weapon-browser-preview-weapon-secondary"]')`,
    'the selected character HUD and its weapon choices',
  );
  await pointerClick('combat-hud-weapon-browser-preview-weapon-secondary');
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="combat-tool-panels-preview-weapon-ids"]').textContent)
      ['browser-panel-character-1'] === 'browser-preview-weapon-secondary'`,
    'the selected character weapon preview to update',
  );
  const preTargetRoles = await evaluate(`JSON.stringify({
    attacker: document.querySelector('[data-testid="combat-tool-panels-attacker-id"]').textContent,
    defender: document.querySelector('[data-testid="combat-tool-panels-defender-id"]').textContent,
    attackWeapon: document.querySelector('[data-testid="combat-tool-panels-selected-attack-weapon-id"]').textContent,
    previewWeapons: JSON.parse(document.querySelector('[data-testid="combat-tool-panels-preview-weapon-ids"]').textContent),
  })`);
  assert.deepEqual(JSON.parse(preTargetRoles), {
    attacker: '',
    defender: '',
    attackWeapon: '',
    previewWeapons: { 'browser-panel-character-1': 'browser-preview-weapon-secondary' },
  }, 'Choosing a weapon must not set the active attacker or defender');

  await evaluate('window.confirm = () => false');
  await pointerClick('combat-hud-target');
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-visualizer-targeting-step"]')?.textContent`),
    '',
    'Declining the out-of-turn prompt must not begin target selection',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-attacker-id"]').textContent`),
    '',
    'Declining the prompt must leave the attacker unset',
  );

  await evaluate('window.confirm = () => true');
  await pointerClick('combat-hud-target');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-targeting-step"]')?.textContent === 'defender'`,
    'the defender selection step',
  );
  await pointerClick('combat-visualizer-cancel-targeting');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-targeting-step"]')?.textContent === ''`,
    'target selection to cancel',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-attacker-id"]').textContent`),
    '',
    'Canceling target selection must leave the attacker unchanged',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-tool-panels-defender-id"]').textContent`),
    '',
    'Canceling target selection must leave the defender unchanged',
  );
  assert.equal(
    await evaluate(`JSON.parse(document.querySelector('[data-testid="combat-tool-panels-preview-weapon-ids"]').textContent)
      ['browser-panel-character-1']`),
    'browser-preview-weapon-secondary',
    'Canceling target selection must preserve the selected character weapon preview',
  );

  await pointerClick('combat-hud-target');
  await waitFor(
    `document.querySelector('[data-testid="combat-visualizer-targeting-step"]')?.textContent === 'defender'`,
    'defender selection to reopen',
  );
  await pointerClick('combat-initiative-entry-browser-panel-character-2');
  await waitFor(
    `document.querySelector('[data-testid="combat-tool-panels-attacker-id"]')?.textContent === 'browser-panel-character-1'
      && document.querySelector('[data-testid="combat-tool-panels-defender-id"]')?.textContent === 'browser-panel-character-2'
      && document.querySelector('[data-testid="combat-tool-panels-selected-attack-weapon-id"]')?.textContent
        === 'browser-preview-weapon-secondary'`,
    'choosing a defender to activate the selected attacker with the chosen weapon',
  );
  assert.equal(
    await evaluate(`document.querySelector('[data-testid="combat-hud-selected-character-name"]')?.textContent
      .includes('Browser Test Combatant 02')`),
    true,
    'After choosing a defender the HUD should return to the attacker',
  );

  console.log('Browser combat interaction passed: pre-target weapon selection leaves roles unset, cancellation preserves them, and choosing a defender activates the attacker with that weapon.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
