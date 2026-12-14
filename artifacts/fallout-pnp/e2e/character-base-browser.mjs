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

async function clickTestId(testID) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected ${testID} to exist and be clickable`);
}

async function dragSlider(testID, ratio) {
  const bounds = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return null;
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  })()`);
  assert.ok(bounds, `Expected ${testID} to exist`);
  const y = bounds.top + bounds.height / 2;
  const startX = bounds.left + bounds.width * 0.15;
  const endX = bounds.left + bounds.width * ratio;
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: startX, y,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: startX, y, button: 'left', buttons: 1, clickCount: 1,
  });
  for (const fraction of [0.35, 0.7, 1]) {
    await cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: startX + (endX - startX) * fraction,
      y,
      button: 'left',
      buttons: 1,
    });
  }
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: endX, y, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function readPreviewContact(characterId, description, timeoutMs = 30_000) {
  const serialized = await waitFor(`(() => {
    const text = document.querySelector('[data-testid="character-base-preview-contact-status"]')?.textContent;
    if (!text || text === 'pending') return null;
    try {
      const contact = JSON.parse(text);
      return contact.characterId === ${JSON.stringify(characterId)} ? text : null;
    } catch { return null; }
  })()`, description, timeoutMs);
  return JSON.parse(serialized);
}

async function openModelPreview(targetTestId, characterId, expectedKind) {
  if (targetTestId) await clickTestId(targetTestId);
  await clickTestId('character-base-open-model-preview');
  await waitFor(
    `document.querySelector('[data-testid="board-model-manager"]') !== null`,
    `${characterId} model manager to open`,
  );
  const contact = await readPreviewContact(characterId, `${characterId} preview model to render`);
  assert.equal(contact.kind, expectedKind, `${characterId} should render as ${expectedKind}`);
  assert.ok(contact.visibleBounds?.min.every(Number.isFinite), `${characterId} should expose visible 3D bounds`);
  assert.ok(contact.visibleBounds?.max.every(Number.isFinite), `${characterId} should expose visible 3D bounds`);
  await assertPreviewCanvasVisible(characterId);
  return contact;
}

async function assertPreviewCanvasVisible(description) {
  const canvasState = await evaluate(`(() => {
    const manager = document.querySelector('[data-testid="board-model-manager"]');
    const canvas = manager?.querySelector('canvas');
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const style = getComputedStyle(canvas);
    return {
      width: canvas.width,
      height: canvas.height,
      visibleWidth: rect.width,
      visibleHeight: rect.height,
      display: style.display,
      visibility: style.visibility,
    };
  })()`);
  assert.ok(canvasState, `${description} should have a preview canvas`);
  assert.ok(canvasState.width > 0 && canvasState.height > 0, `${description} preview canvas should have a rendered buffer`);
  assert.ok(canvasState.visibleWidth > 0 && canvasState.visibleHeight > 0,
    `${description} preview canvas should remain visible in the model manager`);
  assert.notEqual(canvasState.display, 'none', `${description} preview canvas should remain displayed`);
  assert.notEqual(canvasState.visibility, 'hidden', `${description} preview canvas should remain visible`);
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

const expectedBaseKinds = {
  'base-fallback': 'fallback',
  'base-portrait': 'portrait',
  'base-stl': 'stl',
  'base-glb': 'glb',
  'base-glb-rotated-offset': 'glb',
  'base-textured-glb': 'glb',
  'base-shared-textured-glb': 'glb',
  'base-invalid-model': 'portrait',
  'base-invalid-stl': 'portrait',
};

function baseContactsReadyExpression() {
  return `(() => {
    const text = document.querySelector('[data-testid="character-base-contact-results"]')?.textContent;
    if (!text) return false;
    let contacts;
    try { contacts = JSON.parse(text); } catch { return false; }
    return Object.entries(${JSON.stringify(expectedBaseKinds)}).every(([characterId, expectedKind]) => {
      const contact = contacts[characterId];
      return contact
        && contact.kind === expectedKind
        && Number.isFinite(contact.visibleBottom)
        && Number.isFinite(contact.baseTop);
    });
  })()`;
}

function assertBaseContacts(contacts, label) {
  for (const [characterId, expectedKind] of Object.entries(expectedBaseKinds)) {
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

function assertEmbeddedWebpGlb(modelDataUri) {
  assert.match(modelDataUri, /^data:model\/gltf-binary;base64,/,
    'The textured fixture should be supplied as an embedded GLB');
  const bytes = Buffer.from(modelDataUri.slice(modelDataUri.indexOf(',') + 1), 'base64');
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF', 'The textured fixture should contain a GLB header');
  const jsonLength = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a, 'The GLB should start with its JSON chunk');
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength).trim());
  const texture = json.textures?.find(item => Number.isInteger(item.extensions?.EXT_texture_webp?.source));
  assert.ok(texture, 'The GLB texture should use EXT_texture_webp');
  const image = json.images?.[texture.extensions.EXT_texture_webp.source];
  assert.equal(image?.mimeType, 'image/webp', 'The GLB image should be WebP');
  assert.ok(Number.isInteger(image.bufferView), 'The WebP image should be embedded in a GLB bufferView');
  assert.equal(image.uri, undefined, 'The WebP image should not bypass the embedded-buffer path with a URI');
  const bufferView = json.bufferViews?.[image.bufferView];
  assert.ok(bufferView, 'The embedded WebP image should reference a valid bufferView');
  const binChunkOffset = 20 + jsonLength;
  assert.equal(bytes.readUInt32LE(binChunkOffset + 4), 0x004e4942, 'The GLB should contain its binary chunk');
  const binStart = binChunkOffset + 8;
  const imageStart = binStart + (bufferView.byteOffset ?? 0);
  assert.equal(bytes.toString('ascii', imageStart, imageStart + 4), 'RIFF',
    'The embedded WebP bytes should begin with a RIFF header');
  assert.equal(bytes.toString('ascii', imageStart + 8, imageStart + 12), 'WEBP',
    'The embedded image payload should be WebP data');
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
      return canvas && canvas.width > 0 && canvas.height > 0 && ${baseContactsReadyExpression()};
    })()`,
    'fallback, portrait, STL, and transformed GLB figures including an embedded-texture model in the live WebGL scene',
  );

  const initialContacts = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="character-base-contact-results"]').textContent`,
  ));
  const initialModels = JSON.parse(await evaluate(
    `document.querySelector('[data-testid="character-base-campaign-models"]').textContent`,
  ));
  assertEmbeddedWebpGlb(initialModels.find(model => model.characterId === 'base-textured-glb')?.modelDataUri);
  const sharedTexturedModel = initialModels.find(model => model.characterId === 'base-shared-textured-glb');
  assertEmbeddedWebpGlb(sharedTexturedModel?.modelDataUri);
  assert.equal(
    sharedTexturedModel.modelDataUri,
    initialModels.find(model => model.characterId === 'base-textured-glb')?.modelDataUri,
    'Both textured combatants should use the exact same embedded GLB data',
  );
  await waitFor(
    `document.querySelector('[data-testid="character-base-texture-board-status"]')?.textContent === '1/1'`,
    'the combat board to render the embedded GLB texture through its material map',
  );
  await waitFor(
    `document.querySelector('[data-testid="character-base-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible'`,
    'the combat board to produce a rendered pixel from the embedded cyan texture',
  );
  await waitFor(
    `document.querySelector('[data-testid="character-base-shared-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible'`,
    'the second combatant using the same GLB to produce its embedded cyan texture pixel',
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
  for (const characterId of ['base-glb', 'base-glb-rotated-offset', 'base-textured-glb', 'base-shared-textured-glb']) {
    assert.equal(initialContacts[characterId].modelScale, 1,
      `The ${characterId} fixture should begin at its default model scale`);
  }
  const glbInitial = await openModelPreview(
    'character-base-preview-target-glb',
    'base-glb',
    'glb',
  );
  assert.equal(glbInitial.modelScale, 1, 'The GLB preview should start at its saved scale');
  let glbContact = glbInitial;
  const adjustPreview = async (testID, ratio, characterId, field, expectedValue, description) => {
    await dragSlider(testID, ratio);
    const serialized = await waitFor(`(() => {
      const text = document.querySelector('[data-testid="character-base-preview-contact-status"]')?.textContent;
      if (!text || text === 'pending') return null;
      try {
        const contact = JSON.parse(text);
        return contact.characterId === ${JSON.stringify(characterId)}
          && contact[${JSON.stringify(field)}] === ${JSON.stringify(expectedValue)}
          ? text : null;
      } catch { return null; }
    })()`, description);
    const contact = JSON.parse(serialized);
    assert.equal(contact.kind, characterId === 'base-stl' ? 'stl' : 'glb',
      `${characterId} should remain a 3D model after ${description}`);
    assert.ok(contact.visibleBounds?.min.every(Number.isFinite), `${description} should retain visible 3D bounds`);
    assert.ok(contact.visibleBounds?.max.every(Number.isFinite), `${description} should retain visible 3D bounds`);
    await assertPreviewCanvasVisible(description);
    return contact;
  };
  const centerOfBounds = contact => contact.visibleBounds.min.map((min, axis) =>
    (min + contact.visibleBounds.max[axis]) / 2);
  const sizeOfBounds = contact => contact.visibleBounds.min.map((min, axis) =>
    contact.visibleBounds.max[axis] - min);
  const assertOffsetShift = (before, after, axis, offsetField, description) => {
    const beforeCenter = centerOfBounds(before);
    const afterCenter = centerOfBounds(after);
    const expectedShift = after[offsetField] - before[offsetField];
    assert.ok(Math.abs((afterCenter[axis] - beforeCenter[axis]) - expectedShift) < 0.08,
      `${description} should move the rendered ${['X', 'Y', 'Z'][axis]} bounds by ${expectedShift}; got ${afterCenter[axis] - beforeCenter[axis]}`);
  };

  const glbLargeScale = await adjustPreview('board-model-scale', 0.7, 'base-glb', 'modelScale', 2.2, 'the GLB scale increase');
  glbContact = await adjustPreview('board-model-scale', 0.35, 'base-glb', 'modelScale', 1.2, 'the repeated GLB scale change');
  assert.notDeepEqual(sizeOfBounds(glbLargeScale), sizeOfBounds(glbContact),
    'The GLB geometry bounds should update when scale changes again');
  let nextGlbContact = await adjustPreview('board-model-offset-x', 0.75, 'base-glb', 'modelOffsetX', 2.5, 'the GLB X position edit');
  assertOffsetShift(glbContact, nextGlbContact, 0, 'modelOffsetX', 'The GLB X offset');
  glbContact = nextGlbContact;
  nextGlbContact = await adjustPreview('board-model-offset-y', 0.65, 'base-glb', 'modelOffsetY', 1.5, 'the GLB Y position edit');
  assertOffsetShift(glbContact, nextGlbContact, 1, 'modelOffsetY', 'The GLB Y offset');
  glbContact = nextGlbContact;
  nextGlbContact = await adjustPreview('board-model-offset-z', 0.65, 'base-glb', 'modelOffsetZ', 1.5, 'the GLB Z position edit');
  assertOffsetShift(glbContact, nextGlbContact, 2, 'modelOffsetZ', 'The GLB Z offset');
  glbContact = nextGlbContact;
  const glbBeforeRotations = sizeOfBounds(glbContact);
  for (const [axis, ratio, value] of [
    ['x', 0.75, 90],
    ['y', 0.35, -55],
    ['z', 0.8, 110],
    ['z', 0.2, -110],
  ]) {
    glbContact = await adjustPreview(
      `board-model-rotation-${axis}`,
      ratio,
      'base-glb',
      `modelRotation${axis.toUpperCase()}`,
      value,
      `the GLB ${axis.toUpperCase()} rotation to ${value} degrees`,
    );
  }
  assert.equal(glbContact.modelScale, 1.2, 'The latest GLB transform should preserve its scale edit');
  assert.equal(glbContact.modelOffsetX, 2.5, 'The latest GLB transform should preserve its X position');
  assert.equal(glbContact.modelOffsetY, 1.5, 'The latest GLB transform should preserve its Y position');
  assert.equal(glbContact.modelOffsetZ, 1.5, 'The latest GLB transform should preserve its Z position');
  assert.deepEqual(
    [glbContact.modelRotationX, glbContact.modelRotationY, glbContact.modelRotationZ],
    [90, -55, -110],
    'Repeated GLB rotations on every axis should remain reflected in the rendered preview',
  );
  assert.notDeepEqual(sizeOfBounds(glbContact), glbBeforeRotations,
    'The GLB rendered bounds should change when the model is rotated');
  await clickTestId('board-model-manager-close');
  await waitFor(
    `!document.querySelector('[data-testid="board-model-manager"]')`,
    'the adjusted GLB preview to close',
  );

  const stlInitial = await openModelPreview(
    'character-base-preview-target-stl',
    'base-stl',
    'stl',
  );
  assert.equal(stlInitial.modelScale, 1, 'The STL preview should start at its saved scale');
  const stlLargeScale = await adjustPreview('board-model-scale', 0.7, 'base-stl', 'modelScale', 2.2, 'the STL scale increase');
  let stlContact = await adjustPreview('board-model-scale', 0.35, 'base-stl', 'modelScale', 1.2, 'the repeated STL scale change');
  assert.notDeepEqual(sizeOfBounds(stlLargeScale), sizeOfBounds(stlContact),
    'The STL geometry bounds should update when scale changes again');
  nextGlbContact = await adjustPreview('board-model-offset-x', 0.75, 'base-stl', 'modelOffsetX', 2.5, 'the STL X position edit');
  assertOffsetShift(stlInitial, nextGlbContact, 0, 'modelOffsetX', 'The STL X offset');
  stlContact = nextGlbContact;
  stlContact = await adjustPreview('board-model-offset-z', 0.35, 'base-stl', 'modelOffsetZ', -1.5, 'the STL Z position edit');
  const stlBeforeRotation = sizeOfBounds(stlContact);
  stlContact = await adjustPreview('board-model-rotation-y', 0.625, 'base-stl', 'modelRotationY', 45, 'the STL rotation edit');
  assert.notDeepEqual(sizeOfBounds(stlContact), stlBeforeRotation,
    'The STL rendered bounds should change when rotated');

  await clickTestId('board-model-color-open');
  await waitFor(
    `document.querySelector('[data-testid="board-model-color-hex-input"]') !== null`,
    'the STL model color picker to open',
  );
  const colorInputUpdated = await evaluate(`(() => {
    const input = document.querySelector('[data-testid="board-model-color-hex-input"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) return false;
    setter.call(input, '#2D9F5B');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(colorInputUpdated, true, 'The STL color picker should accept a test color');
  await clickTestId('board-model-color-apply');
  const stlColorContact = await waitFor(`(() => {
    const text = document.querySelector('[data-testid="character-base-preview-contact-status"]')?.textContent;
    if (!text || text === 'pending') return null;
    try {
      const contact = JSON.parse(text);
      return contact.characterId === 'base-stl'
        && contact.modelColor === '#2d9f5b'
        && contact.materialColors?.includes('#2d9f5b')
        ? text : null;
    } catch { return null; }
  })()`, 'the STL mesh material to update to the selected color');
  stlContact = JSON.parse(stlColorContact);
  assert.equal(stlContact.kind, 'stl', 'The recolored STL should remain visible as an STL preview');
  assert.equal(stlContact.modelScale, 1.2, 'STL scale edits should persist across later color changes');
  assert.equal(stlContact.modelOffsetX, 2.5, 'STL position edits should persist across later color changes');
  assert.equal(stlContact.modelOffsetZ, -1.5, 'STL position edits should persist across later color changes');
  assert.equal(stlContact.modelRotationY, 45, 'STL rotation should persist across color changes');
  await clickTestId('board-model-manager-close');
  await waitFor(
    `!document.querySelector('[data-testid="board-model-manager"]')`,
    'the adjusted STL preview to close',
  );

  const invalidContact = await openModelPreview(
    'character-base-preview-target-invalid',
    'base-invalid-model',
    'portrait',
  );
  assert.ok(invalidContact.visibleBottom <= invalidContact.baseTop + 0.001,
    'An invalid GLB should keep the existing 2D standee fallback in the preview');
  await clickTestId('board-model-manager-close');
  await waitFor(
    `!document.querySelector('[data-testid="board-model-manager"]')`,
    'the invalid-model fallback preview to close',
  );
  const invalidStlContact = await openModelPreview(
    'character-base-preview-target-invalid-stl',
    'base-invalid-stl',
    'portrait',
  );
  assert.ok(invalidStlContact.visibleBottom <= invalidStlContact.baseTop + 0.001,
    'An invalid STL should keep the existing 2D standee fallback in the preview');
  await clickTestId('board-model-manager-close');
  await waitFor(
    `!document.querySelector('[data-testid="board-model-manager"]')`,
    'the invalid-STL fallback preview to close',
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
  assert.equal(storedCampaign.state.tacticalBoard.tokens.filter(token => token.modelFormat === 'glb').length, 5,
    'The saved campaign should contain all valid GLB models, its embedded texture, and the invalid-model fallback fixture');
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
        && contacts && Object.keys(JSON.parse(contacts)).length === 9
        && models && JSON.parse(models).length === 5
        && document.querySelector('[data-testid="character-base-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible'
        && document.querySelector('[data-testid="character-base-shared-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible';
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
  await clickTestId('character-base-rebuild-textured-combatant');
  await waitFor(
    `(() => {
      const models = JSON.parse(document.querySelector('[data-testid="character-base-campaign-models"]').textContent);
      const updated = models.find(model => model.characterId === 'base-textured-glb');
      const shared = models.find(model => model.characterId === 'base-shared-textured-glb');
      return updated && shared && updated.modelDataUri !== shared.modelDataUri
        && document.querySelector('[data-testid="character-base-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible'
        && document.querySelector('[data-testid="character-base-shared-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible';
    })()`,
    'both shared GLB textures to remain visible after rebuilding one combatant',
  );
  await clickTestId('character-base-remove-textured-combatant');
  await waitFor(
    `(() => {
      const models = JSON.parse(document.querySelector('[data-testid="character-base-campaign-models"]').textContent);
      return !models.some(model => model.characterId === 'base-textured-glb')
        && models.some(model => model.characterId === 'base-shared-textured-glb')
        && document.querySelector('[data-testid="character-base-shared-texture-board-pixel-status"]')?.textContent === 'board-texture-pixel-visible';
    })()`,
    'the remaining combatant texture to stay visible after removing its shared-model peer',
  );
  console.log('Browser character-base regression passed: large portrait alpha detection used a bounded sample and retained source-pixel margins and bottom anchoring; the embedded GLB texture rendered on the board and preview; nested/rotated GLBs remained grounded; model bytes and scales survived portable campaign save/reload alongside fallback and STL.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }).catch(error => {
    console.warn(`Could not immediately remove the temporary Chromium profile: ${error.message}`);
  });
}
