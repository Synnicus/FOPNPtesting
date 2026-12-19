import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.AIMED_CRITICAL_TEST_PORT ?? 8094);
const baseUrl = process.env.AIMED_CRITICAL_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-aimed-critical-'));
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

async function readFixture() {
  const serialized = await evaluate(
    `document.querySelector('[data-testid="aimed-critical-fixture-state"]')?.textContent`,
  );
  assert.ok(serialized, 'Expected the aimed-critical browser fixture state');
  return JSON.parse(serialized);
}

async function pickCharacter(role, id) {
  await click(`combat-${role}-card`);
  await waitFor(
    `!!document.querySelector('[data-testid="combat-character-picker-option-${id}"]')`,
    `${role} picker to show ${id}`,
  );
  await click(`combat-character-picker-option-${id}`);
  await waitFor(
    `!document.querySelector('[data-testid="combat-character-picker-close"]')`,
    `${role} picker to close after choosing ${id}`,
  );
  const expectedName = role === 'attacker' ? 'Aimed Critical Attacker' : 'Aimed Critical Defender';
  await waitFor(
    `document.querySelector('[data-testid="combat-${role}-name"]')?.textContent.includes(${JSON.stringify(expectedName)})`,
    `${role} selection to update to ${expectedName}`,
  );
}

async function clickAimPopupDefenderCard() {
  const clicked = await evaluate(`(() => {
    const card = document.querySelector('[data-testid="combat-visualizer-aim-popup"] [data-testid="combat-defender-card"]');
    if (!card) return false;
    card.click();
    return true;
  })()`);
  assert.equal(clicked, true, 'Expected the defender card inside the visualizer AIM popup');
}

async function assertCriticalApplied(key, mode) {
  const fixture = await readFixture();
  assert.deepEqual(
    fixture.defender.injuries.map(injury => injury.location),
    [key],
    `${mode} critical aimed at ${key} should injure only that side`,
  );
  assert.equal(fixture.defender.equippedWeaponId, '10mm_pistol',
    `${mode} ${key} critical must preserve the equipped pistol`);
  assert.equal(fixture.defender.rightHandWeaponId, '10mm_pistol',
    `${mode} ${key} critical must preserve the right-hand weapon`);
  assert.equal(fixture.defender.leftHandWeaponId, 'combat_knife',
    `${mode} ${key} critical must preserve the left-hand weapon`);
}

async function applyCriticalFor(key, mode) {
  let criticalEvidence = '';
  if (mode === 'calculator') {
    await click('combat-calculator-shot-aimed');
    await waitFor(`!!document.querySelector('[data-testid="combat-calculator-aimed-target-${key}"]')`,
      `${key} target option in the calculator`);
    await click(`combat-calculator-aimed-target-${key}`);
    await waitFor(`(() => {
      const element = document.querySelector('[data-testid="combat-calculator-aimed-target-${key}"]');
      const group = document.querySelector('[data-testid="combat-calculator-aimed-options"]');
      return !!element && !!group
        && getComputedStyle(element).borderColor !== getComputedStyle(group).borderColor;
    })()`,
      `${key} to be selected in the calculator`,
    );
  } else {
    await click('combat-hud-fire-mode-a');
    await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-targeted-attack-menu"]')`,
      'the visualizer aimed-target diagram');
    await click(`aimed-target-option-${key}`);
    await waitFor(`!document.querySelector('[data-testid="combat-visualizer-targeted-attack-menu"]')`,
      `${key} selection to close the visualizer diagram`);
    await click('combat-hud-attack');
    await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-attack-popup"]')`,
      'the visualizer attack calculator');
  }

  await click(mode === 'calculator'
    ? 'combat-confirm-attack-spend'
    : 'combat-visualizer-confirm-attack-spend');
  await evaluate(`window.__aimedCriticalOriginalRandom = Math.random; Math.random = () => 0`);
  try {
    await click('combat-roll-for-attack');
    if (mode === 'calculator') {
      await waitFor(
        `!!document.querySelector('[data-testid="combat-aimed-critical-panel"]')`,
        `${mode} aimed critical for ${key}`,
        20_000,
      );
    } else {
      await waitFor(
        `document.querySelector('[data-testid="combat-visualizer-attack-outcome"]')?.textContent.includes('CRITICAL HIT')`,
        `${mode} aimed critical for ${key}`,
        20_000,
      );
      criticalEvidence = await evaluate(
        `document.querySelector('[data-testid="combat-visualizer-attack-outcome"]')?.textContent ?? ''`,
      );
      const breakdown = await evaluate(
        `document.querySelector('[data-testid="combat-visualizer-to-hit-breakdown"]')?.textContent`,
      );
      const displayedLimb = key.replace(/([A-Z])/g, ' $1').replace(/^./, value => value.toUpperCase());
      assert.ok(breakdown?.includes(`Targeted · ${displayedLimb}`),
        `${mode} attack should retain the ${key} target: ${breakdown}`);
      await click('combat-visualizer-open-damage');
      await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-damage-popup"]')`,
        'the visualizer damage calculator');
      await click('combat-visualizer-roll-damage');
      await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-apply-damage"]')`,
        'the visualizer calculated damage result');
    }
  } finally {
    await evaluate(`if (window.__aimedCriticalOriginalRandom) {
      Math.random = window.__aimedCriticalOriginalRandom;
      delete window.__aimedCriticalOriginalRandom;
    }`);
  }

  const panelText = mode === 'calculator'
    ? await evaluate(`document.querySelector('[data-testid="combat-aimed-critical-panel"]')?.textContent`)
    : criticalEvidence;
  const displayedLimb = key.replace(/([A-Z])/g, ' $1').toLowerCase();
  assert.ok(panelText?.toLowerCase().includes(mode === 'calculator' ? displayedLimb : 'critical hit'),
    `${mode} critical should name the chosen ${key}: ${panelText}`);
  await click(mode === 'calculator'
    ? 'combat-apply-aimed-critical'
    : 'combat-visualizer-apply-damage');
  await waitFor(
    `(() => {
      const state = JSON.parse(document.querySelector('[data-testid="aimed-critical-fixture-state"]').textContent);
      return state.defender.injuries.length === 1
        && state.defender.injuries[0].location === ${JSON.stringify(key)};
    })()`,
    `${mode} to apply the ${key} injury`,
    20_000,
  );
  await assertCriticalApplied(key, mode);

  if (mode === 'visualizer') {
    await click('combat-visualizer-popup-close');
    await waitFor(`!document.querySelector('[data-testid="combat-visualizer-attack-popup"]')`,
      'the visualizer attack panel to close');
  }
  await evaluate(`window.dispatchEvent(new Event('aimed-critical-reset-case'))`);
  await waitFor(
    `(() => {
      const state = JSON.parse(document.querySelector('[data-testid="aimed-critical-fixture-state"]').textContent);
      return state.defender.injuries.length === 0 && state.attacker.currentAP === state.attacker.maxAP;
    })()`,
    `${mode} fixture to reset before the next limb`,
    20_000,
  );
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/aimed-critical-test?platform=web`);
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
  if (!process.env.AIMED_CRITICAL_TEST_BASE_URL) {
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
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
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
  await cdp('Page.navigate', { url: `${baseUrl}/aimed-critical-test?platform=web` });
  await waitFor(
    `JSON.parse(document.querySelector('[data-testid="aimed-critical-fixture-state"]')?.textContent ?? '{}').ready === true`,
    'the seeded aimed-critical fixture',
    120_000,
  );

  await pickCharacter('attacker', 'browser-aimed-critical-attacker');
  await pickCharacter('defender', 'browser-aimed-critical-defender');
  await waitFor(
    `document.querySelector('[data-testid="combat-attacker-name"]')?.textContent.includes('Aimed Critical Attacker')`
      + ` && document.querySelector('[data-testid="combat-defender-name"]')?.textContent.includes('Aimed Critical Defender')`,
    'the combat calculator to show both test combatants',
  );

  const limbs = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
  await click('open-combat-visualizer');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`
      + ` && !!document.querySelector('[data-testid="combat-hud-fire-mode-a"]')`,
    'the tactical visualizer with aimed attack mode',
  );
  await click('combat-hud-fire-mode-a');
  await waitFor(`!!document.querySelector('[data-testid="combat-visualizer-targeted-attack-menu"]')`,
    'the visualizer aimed-target diagram before opening AIM');
  await click('aimed-target-option-rightArm');
  await waitFor(`!document.querySelector('[data-testid="combat-visualizer-targeted-attack-menu"]')`,
    'the visualizer aimed-target diagram to close');
  await click('combat-hud-attack');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-attack-popup"]')
      && !!document.querySelector('[data-testid="combat-visualizer-aim-popup"]')`,
    'the visualizer AIM popup',
  );
  await clickAimPopupDefenderCard();
  await waitFor(
    `!!document.querySelector('[data-testid="combat-visualizer-aim-defender-picker"]')
      && !!document.querySelector('[data-testid="combat-visualizer-aim-defender-picker"] [data-testid="combat-character-picker-option-browser-aimed-critical-defender"]')`,
    'the inline defender picker over the visualizer AIM popup',
  );
  assert.equal(
    await evaluate(`(() => {
      const overlay = document.querySelector('[data-testid="combat-visualizer-aim-defender-picker"]');
      const popup = document.querySelector('[data-testid="combat-visualizer-attack-popup"]');
      return !!overlay && !!popup && popup.contains(overlay);
    })()`),
    true,
    'The defender picker should be rendered inside the visualizer attack popup',
  );
  await click('combat-character-picker-option-browser-aimed-critical-defender');
  await waitFor(
    `!document.querySelector('[data-testid="combat-visualizer-aim-defender-picker"]')
      && !!document.querySelector('[data-testid="combat-visualizer-aim-popup"]')`,
    'the defender picker to close while keeping the AIM popup open',
  );
  await click('combat-visualizer-popup-close');
  await waitFor(`!document.querySelector('[data-testid="combat-visualizer-attack-popup"]')`,
    'the AIM popup to close after the picker interaction');

  await click('combat-visualizer-return-to-calculator');
  await waitFor(
    `!!document.querySelector('[data-testid="open-combat-visualizer"]')
      && !document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`,
    'the calculator to return after the AIM picker interaction',
  );

  if (process.env.AIMED_CRITICAL_PICKER_ONLY !== '1') {
    for (const limb of limbs) await applyCriticalFor(limb, 'calculator');
    await click('open-combat-visualizer');
    await waitFor(
      `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"]')`
        + ` && !!document.querySelector('[data-testid="combat-hud-fire-mode-a"]')`,
      'the tactical visualizer with aimed attack mode',
    );
    for (const limb of limbs) await applyCriticalFor(limb, 'visualizer');
  }

  console.log(process.env.AIMED_CRITICAL_PICKER_ONLY === '1'
    ? 'The visualizer AIM defender picker stayed on top of its popup and preserved the AIM popup after selection.'
    : 'Aimed critical browser regression passed for both arms and legs in the calculator and visualizer.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
