import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.COMBAT_WEAPON_SOUND_TEST_PORT ?? 8096);
const baseUrl = process.env.COMBAT_WEAPON_SOUND_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-combat-weapon-sound-'));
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
  let lastValue;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}; last value: ${JSON.stringify(lastValue)}`);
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

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/combat-weapon-sound-test?platform=web`);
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
  if (!process.env.COMBAT_WEAPON_SOUND_TEST_BASE_URL) {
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
    '--autoplay-policy=no-user-gesture-required',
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
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__combatWeaponSoundPlayCalls = [];
      const originalPlay = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function(...args) {
        window.__combatWeaponSoundPlayCalls.push({
          src: this.currentSrc || this.src,
          player: this,
          atMs: performance.now(),
        });
        return originalPlay.apply(this, args);
      };
    })();`,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/combat-weapon-sound-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="combat-weapon-sound-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the seeded real-combat weapon sound fixture',
  );
  const fixture = await evaluate(
    `JSON.parse(document.querySelector('[data-testid="combat-weapon-sound-fixture-state"]').textContent)`,
  );
  assert.equal(fixture.weaponId, '10mm_pistol', 'The test must attack with the selected built-in pistol');
  assert.equal(fixture.profileId, 'heavyPistol', 'The pistol should resolve to its heavy-pistol sound profile');

  for (const [role, id, expectedName] of [
    ['attacker', 'browser-weapon-sound-attacker', 'Weapon Sound Attacker'],
    ['defender', 'browser-weapon-sound-defender', 'Weapon Sound Defender'],
  ]) {
    await click(`combat-${role}-card`);
    await waitFor(
      `!!document.querySelector('[data-testid="combat-character-picker-option-${id}"]')`,
      `${role} picker to show the seeded character`,
    );
    await click(`combat-character-picker-option-${id}`);
    await waitFor(
      `!document.querySelector('[data-testid="combat-character-picker-close"]')`,
      `${role} picker to close after selecting the seeded character`,
    );
    await waitFor(
      `document.querySelector('[data-testid="combat-${role}-name"]')?.textContent.includes(${JSON.stringify(expectedName)})`,
      `${role} selection to update`,
    );
  }

  await click('combat-confirm-attack-spend');
  await waitFor(
    `(() => {
      const button = document.querySelector('[data-testid="combat-roll-for-attack"]');
      return !!button && !button.disabled;
    })()`,
    'the confirmed attack to become ready to roll',
  );
  await click('combat-roll-for-attack');

  const playerSnapshot = await waitFor(
    `(() => {
      const call = window.__combatWeaponSoundPlayCalls?.find(entry => entry.src.includes('weapon-heavy-pistol.mp3'));
      if (!call) return null;
      const player = call.player;
      if (player.paused || !Number.isFinite(player.duration) || player.duration <= 0) return null;
      return JSON.stringify({
        src: call.src,
        paused: player.paused,
        duration: player.duration,
        currentTime: player.currentTime,
        readyState: player.readyState,
      });
    })()`,
    'the heavy-pistol asset to play through an active browser audio player',
    10_000,
  );
  const player = JSON.parse(playerSnapshot);
  assert.ok(player.src.includes('weapon-heavy-pistol.mp3'), `Unexpected weapon audio asset: ${player.src}`);
  assert.equal(player.paused, false, 'The real attack should leave its browser audio player active');
  assert.ok(player.duration > 0, `The expected audio asset should load in Chromium: ${JSON.stringify(player)}`);
  console.log('Real combat attack started the built-in heavy-pistol sound in an active browser audio player.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
