import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.CHARACTER_BASE_TEST_PORT ?? 8095);
const baseUrl = process.env.CHARACTER_BASE_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-character-base-'));
let expo;
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
let serverOutput = '';

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (expo.exitCode !== null) throw new Error(`Expo exited with code ${expo.exitCode}\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/character-base-test?platform=web`);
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
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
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
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}`);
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

function assertBaseContacts(contacts, label) {
  for (const [characterId, expectedKind] of Object.entries({
    'base-fallback': 'fallback',
    'base-portrait': 'portrait',
    'base-stl': 'stl',
    'base-glb': 'glb',
    'base-glb-rotated-offset': 'glb',
    'base-textured-glb': 'glb',
  })) {
    const contact = contacts[characterId];
    assert.ok(contact, `${label}: ${characterId} should render in the browser`);
    assert.equal(contact.kind, expectedKind, `${label}: ${characterId} should use its intended artwork`);
    assert.ok(Number.isFinite(contact.visibleBottom) && Number.isFinite(contact.baseTop),
      `${label}: ${characterId} should report finite rendered bounds`);
    assert.ok(Math.abs(contact.visibleBottom - contact.baseTop) < 0.001,
      `${label}: ${characterId} bottom ${contact.visibleBottom} should meet base top ${contact.baseTop}`);
    if (characterId.startsWith('base-glb')) {
      assert.ok(Number.isFinite(contact.modelScale), `${label}: ${characterId} should report its model scale`);
    }
  }
}

try {
  if (!process.env.CHARACTER_BASE_TEST_BASE_URL) {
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
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl',
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--remote-allow-origins=*', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const debugPort = await waitForCdpPort();
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__characterBaseAlphaDraws = [];
      window.__characterBaseAlphaReads = [];
      const drawImage = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function(...args) {
        const source = args[0];
        const sourceWidth = source.naturalWidth ?? source.videoWidth ?? source.width ?? 0;
        const sourceHeight = source.naturalHeight ?? source.videoHeight ?? source.height ?? 0;
        if (sourceWidth >= 2048 && sourceHeight >= 4096) {
          window.__characterBaseAlphaDraws.push({
            sourceWidth,
            sourceHeight,
            sampleWidth: args[3],
            sampleHeight: args[4],
          });
        }
        return drawImage.apply(this, args);
      };
      const getImageData = CanvasRenderingContext2D.prototype.getImageData;
      CanvasRenderingContext2D.prototype.getImageData = function(...args) {
        window.__characterBaseAlphaReads.push({ width: args[2], height: args[3] });
        return getImageData.apply(this, args);
      };
    })();`,
  });
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/character-base-test?platform=web` });
  await waitFor(
    `(() => {
      const canvas = document.querySelector('canvas');
      const results = document.querySelector('[data-testid="character-base-contact-results"]')?.textContent;
      return canvas && canvas.width > 0 && canvas.height > 0 && results && Object.keys(JSON.parse(results)).length === 6;
    })()`,
    'fallback, portrait, STL, and transformed GLB figures including an embedded-texture model in the live WebGL scene',
  );

  const initialContacts = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="character-base-contact-results"]').textContent`,
  ));
  assertBaseContacts(initialContacts, 'Default artwork scale');
  const alphaTrace = JSON.parse(await evaluate(`JSON.stringify({
    draws: window.__characterBaseAlphaDraws,
    reads: window.__characterBaseAlphaReads,
  })`));
  assert.deepEqual(alphaTrace.draws, [{
    sourceWidth: 2048,
    sourceHeight: 4096,
    sampleWidth: 256,
    sampleHeight: 512,
  }], 'The large portrait should be drawn into a proportionally scaled alpha sample');
  assert.ok(alphaTrace.reads.some(({ width, height }) => width === 256 && height === 512),
    'The large portrait should use its expected bounded alpha sample');
  assert.ok(alphaTrace.reads.every(({ width, height }) => width <= 512 && height <= 512),
    'Alpha detection should keep every pixel buffer within the bounded sample dimensions');
  assert.ok(Math.abs(initialContacts['base-portrait'].visibleAlphaTopInset - 512) <= 8,
    'The scaled scan should preserve the large portrait top margin in source pixels');
  assert.ok(Math.abs(initialContacts['base-portrait'].visibleAlphaBottomInset - 512) <= 8,
    'The scaled scan should preserve the large portrait bottom margin in source pixels');
  assert.ok(initialContacts['base-portrait'].visibleAlphaTopInset >= 1,
    'The portrait fixture should have transparent pixels above its visible artwork');
  assert.ok(initialContacts['base-portrait'].visibleAlphaBottomInset >= 1,
    'The portrait fixture should have transparent pixels below its visible artwork');
  assert.equal(initialContacts['base-portrait'].imageScale, 1,
    'The portrait fixture should begin at its default zoom');
  for (const characterId of ['base-glb', 'base-glb-rotated-offset', 'base-textured-glb']) {
    assert.equal(initialContacts[characterId].modelScale, 1,
      `The ${characterId} fixture should begin at its default model scale`);
  }
  await waitFor(
    `document.querySelector('[data-testid="character-base-texture-board-status"]')?.textContent === '1/1'`,
    'the combat board to render the embedded GLB texture through its material map',
  );
  await waitFor(
    `document.querySelector('[data-testid="character-base-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible'`,
    'the combat board to produce a rendered pixel from the embedded cyan texture',
  );
  const openPreview = await evaluate(`(() => {
    const button = document.querySelector('[data-testid="character-base-open-model-preview"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(openPreview, true, 'The textured GLB model manager preview control should exist');
  await waitFor(
    `document.querySelector('[data-testid="board-model-manager"]')
      && document.querySelector('[data-testid="character-base-texture-preview-status"]')?.textContent === '1/1'`,
    'the model manager preview to render the embedded GLB texture through its material map',
  );
  await waitFor(
    `document.querySelector('[data-testid="character-base-texture-preview-pixel-status"]')?.textContent === 'preview-texture-pixel-visible'`,
    'the model manager preview to produce a rendered pixel from the embedded cyan texture',
  );
  await evaluate(`document.querySelector('[data-testid="board-model-manager-close"]')?.click()`);
  await waitFor(
    `!document.querySelector('[data-testid="board-model-manager"]')`,
    'the model manager preview to close before board interactions continue',
  );
  const initialScreenshot = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true });
  assert.ok(Buffer.from(initialScreenshot.data, 'base64').length > 1_000,
    'The browser should capture the rendered combat board');
  const adjustments = [
    { id: 'negative-small', imageScale: 0.75, imageOffsetY: -0.4 },
    { id: 'positive-small', imageScale: 0.75, imageOffsetY: 0.4 },
    { id: 'negative-large', imageScale: 1.5, imageOffsetY: -0.4 },
    { id: 'positive-large', imageScale: 1.5, imageOffsetY: 0.4 },
  ];
  for (const adjustment of adjustments) {
    const clicked = await evaluate(`(() => {
      const button = document.querySelector('[data-testid="character-base-adjust-portrait-${adjustment.id}"]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(clicked, true, `Portrait adjustment control ${adjustment.id} should exist`);
    await waitFor(
      `(() => {
        const results = document.querySelector('[data-testid="character-base-contact-results"]')?.textContent;
        const portrait = results && JSON.parse(results)['base-portrait'];
        return portrait
          && portrait.imageScale === ${adjustment.imageScale}
          && portrait.visibleAlphaBottomInset >= 1
          && Math.abs(portrait.visibleBottom - portrait.baseTop) < 0.001;
      })()`,
      `${adjustment.id} portrait crop to remain anchored to its base`,
    );
    const contacts = JSON.parse(await evaluate(
      `document.querySelector('[data-testid="character-base-contact-results"]').textContent`,
    ));
    assertBaseContacts(contacts, `Portrait adjustment ${adjustment.id}`);
  }
  for (const modelScale of [0.65, 1.8]) {
    const clicked = await evaluate(`(() => {
      const button = document.querySelector('[data-testid="character-base-adjust-glb-scale-${modelScale}"]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert.equal(clicked, true, `GLB scale adjustment control ${modelScale} should exist`);
    await waitFor(
      `(() => {
        const results = document.querySelector('[data-testid="character-base-contact-results"]')?.textContent;
        const contacts = results && JSON.parse(results);
        return contacts
          && ['base-glb', 'base-glb-rotated-offset'].every(id =>
            contacts[id]
            && contacts[id].modelScale === ${modelScale}
            && Math.abs(contacts[id].visibleBottom - contacts[id].baseTop) < 0.001);
      })()`,
      `both transformed GLB models at scale ${modelScale} to remain anchored to their bases`,
    );
    const contacts = JSON.parse(await evaluate(
      `document.querySelector('[data-testid="character-base-contact-results"]').textContent`,
    ));
    assertBaseContacts(contacts, `GLB model scale ${modelScale}`);
  }
  const savedModelsBeforeReload = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="character-base-campaign-models"]').textContent`,
  ));
  const saveClicked = await evaluate(`(() => {
    const button = document.querySelector('[data-testid="character-base-save-campaign"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(saveClicked, true, 'The campaign save control should exist');
  await waitFor(
    `document.querySelector('[data-testid="character-base-campaign-save-status"]')?.textContent === 'saved'`,
    'the transformed GLB campaign to be saved',
  );
  const storedCampaign = await evaluate(
    `JSON.parse(localStorage.getItem('character-base-regression-campaign'))`,
  );
  assert.equal(storedCampaign.kind, 'campaign', 'The saved model should be part of a portable campaign bundle');
  assert.equal(storedCampaign.state.tacticalBoard.tokens.filter(token => token.modelFormat === 'glb').length, 3,
    'The saved campaign should contain all three GLB models, including its embedded texture');
  assert.deepEqual(
    storedCampaign.state.tacticalBoard.tokens
      .filter(token => token.modelFormat === 'glb')
      .map(({ characterId, modelFormat, modelDataUri, modelScale }) => ({
        characterId, modelFormat, modelDataUri, modelScale: modelScale ?? 1,
      })),
    savedModelsBeforeReload,
    'Saving should retain each GLB data URI and its selected scale',
  );

  await cdp('Page.reload', { ignoreCache: true });
  await waitFor(
    `(() => {
      const canvas = document.querySelector('canvas');
      const contacts = document.querySelector('[data-testid="character-base-contact-results"]')?.textContent;
      const models = document.querySelector('[data-testid="character-base-campaign-models"]')?.textContent;
      return canvas && canvas.width > 0 && canvas.height > 0
        && contacts && Object.keys(JSON.parse(contacts)).length === 6
        && models && JSON.parse(models).length === 3
        && document.querySelector('[data-testid="character-base-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible';
    })()`,
    'the saved campaign and transformed GLBs to reload into the WebGL scene',
  );
  const restoredModels = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="character-base-campaign-models"]').textContent`,
  ));
  assert.deepEqual(restoredModels, savedModelsBeforeReload,
    'Reloading should restore the exact embedded GLB data and selected scales');
  const restoredContacts = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="character-base-contact-results"]').textContent`,
  ));
  assertBaseContacts(restoredContacts, 'Restored campaign');
  for (const model of restoredModels) {
    assert.equal(restoredContacts[model.characterId].modelScale, model.modelScale,
      `The ${model.characterId} rendered scale should match its restored campaign scale`);
  }
  const adjustedScreenshot = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true });
  assert.notEqual(adjustedScreenshot.data, initialScreenshot.data,
    'The portrait crop/zoom adjustments should visibly change the rendered board');
  console.log('Browser character-base regression passed: large portrait alpha detection used a bounded sample and retained source-pixel margins and bottom anchoring; the embedded GLB texture rendered on the board and preview; nested/rotated GLBs remained grounded; model bytes and scales survived portable campaign save/reload alongside fallback and STL.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
