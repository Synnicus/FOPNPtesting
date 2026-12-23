import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.APP_TOUR_TEST_PORT ?? 8098);
const baseUrl = process.env.APP_TOUR_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-app-tour-'));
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
    throw new Error(result.result?.description ?? result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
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

async function clickAt(point) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1,
  });
  await delay(300);
}

async function clickSelector(selector, description = selector) {
  const point = await evaluate(`(() => {
    for (const element of document.querySelectorAll(${JSON.stringify(selector)})) {
      if (element.disabled || element.getAttribute('aria-disabled') === 'true') continue;
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) continue;
      let hidden = false;
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          hidden = true;
          break;
        }
      }
      if (hidden) continue;
      const point = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      return point;
    }
    return null;
  })()`);
  assert.ok(point, `Expected visible, enabled control ${description}`);
  await clickAt(point);
}

async function clickExactText(text) {
  const point = await evaluate(`(() => {
    const element = [...document.querySelectorAll('*')].find(candidate =>
      candidate.children.length === 0
      && candidate.textContent?.trim() === ${JSON.stringify(text)}
      && candidate.getClientRects().length > 0
    );
    if (!element) return null;
    const bounds = element.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  })()`);
  assert.ok(point, `Expected visible text "${text}"`);
  await clickAt(point);
}

async function dragTourTip() {
  const before = await evaluate(`(() => {
    const panel = document.querySelector('[data-testid="app-tour-tip-panel"]');
    if (!panel) return null;
    const bounds = panel.getBoundingClientRect();
    return { x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height };
  })()`);
  assert.ok(before, 'Expected the draggable tutorial tip to be visible');
  const start = { x: before.x + Math.min(110, before.width / 3), y: before.y + before.height / 2 };
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await cdp('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ ...start, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
  });
  for (const [dx, dy] of [[18, -8], [42, -19], [64, -26]]) {
    await cdp('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: start.x + dx, y: start.y + dy, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
    });
    await delay(60);
  }
  await cdp('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await delay(250);
  const after = await evaluate(`(() => {
    const panel = document.querySelector('[data-testid="app-tour-tip-panel"]');
    if (!panel) return null;
    const bounds = panel.getBoundingClientRect();
    return { x: bounds.left, y: bounds.top };
  })()`);
  assert.ok(after, 'Tutorial tip remains visible after dragging');
  assert.ok(
    Math.abs(after.x - before.x) > 10 || Math.abs(after.y - before.y) > 10,
    `Expected the tutorial tip to move; before=${JSON.stringify(before)}, after=${JSON.stringify(after)}`,
  );
}

async function assertTipContains(text) {
  await waitFor(
    `document.querySelector('[data-testid="app-tour-tip-panel"]')?.innerText.includes(${JSON.stringify(text)})`,
    `tutorial tip to contain "${text}"`,
    15_000,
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

try {
  if (!process.env.APP_TOUR_TEST_BASE_URL) {
    expo = spawn('pnpm', ['exec', 'expo', 'start', '--web', '--localhost', '--port', String(port)], {
      cwd: process.cwd(),
      env: { ...process.env, EXPO_PUBLIC_DOMAIN: process.env.EXPO_PUBLIC_DOMAIN ?? `127.0.0.1:${port}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expo.stdout.on('data', chunk => { serverOutput += chunk.toString(); });
    expo.stderr.on('data', chunk => { serverOutput += chunk.toString(); });
    const deadline = Date.now() + 120_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/?platform=web`);
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(500);
    }
    if (!ready) throw new Error(`Timed out waiting for Expo web at ${baseUrl}\n${serverOutput}`);
  }

  chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const debugPortFile = path.join(profile, 'DevToolsActivePort');
  const cdpDeadline = Date.now() + 15_000;
  let debugPort;
  while (Date.now() < cdpDeadline) {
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
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });

  await waitFor(`!!document.querySelector('[data-testid="continue-campaign"]')`, 'the campaign main menu');
  await clickSelector('[data-testid="open-about-this-app"]', 'About This App');
  await clickExactText('TAKE A TOUR OF THE APP');
  await clickExactText('START TUTORIAL');
  await clickExactText('START HERE: CAMPAIGN & TABS');
  await assertTipContains('Continue returns to the active campaign');

  // Drag from the tip content, not a control. The highlighted Continue button
  // must remain untouched until the browser sends a separate click to it.
  await dragTourTip();
  assert.equal(
    await evaluate(`!!document.querySelector('[data-testid="continue-campaign"]')`),
    true,
    'Dragging the tutorial tip must not activate Continue',
  );
  await assertTipContains('Continue returns to the active campaign');
  await clickSelector('[data-testid="continue-campaign"]', 'Continue campaign');
  await assertTipContains('Combat is where you choose attackers');

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await waitFor(`(() => {
    const panel = document.querySelector('[data-testid="app-tour-tip-panel"]');
    const previous = document.querySelector('[data-testid="app-tour-previous"]');
    const next = document.querySelector('[data-testid="app-tour-next"]');
    if (!panel || !previous || !next) return false;
    const bounds = panel.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0
      && bounds.bottom <= innerHeight && previous.getClientRects().length > 0
      && next.getClientRects().length > 0;
  })()`, 'mobile lesson controls to remain visible inside the viewport');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await delay(350);

  const tabs = [
    { label: 'Characters', body: 'The Characters tab holds player characters' },
    { label: 'Bestiary', body: 'The Bestiary is the catalog' },
    { label: 'Equipment', body: 'Equipment organizes weapons' },
    { label: 'Campaign', body: 'Campaign contains saving and export tools' },
  ];
  for (const tab of tabs) {
    await clickSelector('[data-testid="app-tour-next"]', 'tutorial Next');
    await assertTipContains(tab.body);
    await clickSelector(`[aria-label="${tab.label}"]`, `${tab.label} tab`);
    await waitFor(
      `window.location.pathname.toLowerCase().endsWith(${JSON.stringify(`/${tab.label.toLowerCase()}`)})`,
      `${tab.label} tab route`,
    );
  }
  await clickSelector('[data-testid="app-tour-next"]', 'finish Campaign & Tabs');
  await waitFor(
    `document.body.innerText.includes('This section is complete.')`,
    'Campaign & Tabs completion screen',
  );
  // Return to the topic list, then exercise the Campaign topic's actual
  // library and tool-chest modal layers. Next intentionally skips substeps.
  await clickExactText('ALL TOPICS');
  await clickSelector('[data-testid="app-tour-topic-campaign"]', 'Campaign tutorial topic');
  await assertTipContains('Load Campaign and Save Campaign open the campaign library');
  await clickSelector('[aria-label="Campaign"]', 'Campaign tab');
  await waitFor(
    `window.location.pathname.toLowerCase().endsWith('/campaign')`,
    'Campaign tab before the library walkthrough',
  );
  await clickSelector('[data-testid="app-tour-next"]', 'tutorial Next');
  await clickSelector('[data-testid="campaign-save-button"]', 'Save Campaign');
  await waitFor(`!!document.querySelector('[data-testid="campaign-library-modal"]')`, 'campaign library to open');
  await assertTipContains('Choose a saved campaign to load it');
  await clickSelector('[data-testid="close-campaign-library"]', 'close campaign library');
  const libraryClosed = await waitFor(
    `document.querySelector('[data-testid="app-tour-tip-panel"]')?.innerText.includes('Campaign Tools manage configurable loot')`,
    'tutorial to advance after closing campaign library',
    4_000,
  ).catch(() => false);
  if (!libraryClosed) {
    await clickSelector('[data-testid="close-campaign-library"]', 'close campaign library');
  }
  await assertTipContains('Campaign Tools manage configurable loot');

  await clickSelector('[data-testid="campaign-tool-chest-open"]', 'open Campaign Tool Chest');
  await waitFor(`!!document.querySelector('[data-testid="campaign-tools-panel"]')`, 'tool chest to open');
  await assertTipContains('Loot tables can roll multiple items');
  for (let step = 0; step < 8; step++) {
    const expectedStep = 6 + step;
    let advanced = false;
    for (let attempt = 0; attempt < 3 && !advanced; attempt++) {
      await clickSelector('[data-testid="app-tour-next"]', 'skip tutorial substep with Next');
      advanced = await waitFor(
        `document.querySelector('[data-testid="app-tour-tip-panel"]')?.innerText.includes('STEP ${expectedStep} / ')`,
        `Next to advance to Campaign tutorial step ${expectedStep}`,
        4_000,
      ).catch(() => false);
    }
    assert.equal(advanced, true, `Next should advance to Campaign tutorial step ${expectedStep}`);
  }
  await assertTipContains('Close the tool chest to return to Campaign');
  await clickSelector('[aria-label="Close Campaign Tool Chest"]', 'close Campaign Tool Chest');
  await assertTipContains('Campaign Options contains optional gameplay');
  await clickSelector('[data-testid="campaign-options-button"]', 'open Campaign Options');
  await waitFor(`!!document.querySelector('[data-testid="campaign-options-modal"]')`, 'Campaign Options to open');
  await assertTipContains('Campaign Options hold optional gameplay rules');
  await clickSelector('[data-testid="campaign-options-close"]', 'close Campaign Options');
  await waitFor(
    `document.body.innerText.includes('This section is complete.')`,
    'Campaign topic completion screen',
  );
  await clickSelector('[data-testid="app-tour-next-topic"]', 'next topic after Campaign');
  await assertTipContains('The Campaign tab includes a Quick Rules reference');

  console.log('App tour browser regression passed: user-driven campaign/tab navigation, modal layering, Next skips, topic transitions, and draggable tip.');
} catch (error) {
  throw new Error(`${error.stack ?? error}\n\nExpo output:\n${serverOutput}`);
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
