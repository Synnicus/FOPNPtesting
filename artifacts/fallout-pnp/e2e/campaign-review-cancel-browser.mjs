import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.CAMPAIGN_REVIEW_CANCEL_TEST_PORT ?? 8106);
const baseUrl = process.env.CAMPAIGN_REVIEW_CANCEL_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-campaign-review-cancel-'));
const reviewFixtureName = 'Portable Review Payload Name';
const reviewFixtureResult = spawnSync(
  'node',
  ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--experimental-strip-types',
    'e2e/create-campaign-review-fixture.mjs', reviewFixtureName],
  { encoding: 'utf8' },
);
if (reviewFixtureResult.status !== 0) {
  throw new Error(`Could not create the campaign review fixture:\n${reviewFixtureResult.stderr}`);
}
const reviewFixtureJson = reviewFixtureResult.stdout;
const reviewFixtureBundle = JSON.parse(reviewFixtureJson);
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
    throw new Error(result.result?.description
      ?? result.exceptionDetails.exception?.description
      ?? result.exceptionDetails.text);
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
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}`);
}

async function clickTestId(testId) {
  await waitFor(
    `(() => {
      const element = document.querySelector('[data-testid="${testId}"]');
      return element && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
    })()`,
    `control ${testId} to be enabled`,
  );
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected browser control ${testId} to exist`);
}

async function clickByLabel(label) {
  await waitFor(
    `!![...document.querySelectorAll('[aria-label]')]
      .find(candidate => candidate.getAttribute('aria-label') === ${JSON.stringify(label)})`,
    `control labeled "${label}" to appear`,
  );
  const clicked = await evaluate(`(() => {
    const element = [...document.querySelectorAll('[aria-label]')]
      .find(candidate => candidate.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected browser control labeled "${label}" to exist`);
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
  assert.equal(filled, true, `Expected input ${selector} to exist`);
}

const activeStateExpression = `(async () => {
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
    return serialized ? JSON.parse(serialized) : null;
  } finally {
    database.close();
  }
})()`;

const savedCampaignsExpression = `(async () => {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('fallout-pnp-campaign-library', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction('campaigns', 'readonly')
        .objectStore('campaigns').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
})()`;

async function readActiveState() {
  return evaluate(activeStateExpression);
}

async function readSavedCampaigns() {
  return evaluate(savedCampaignsExpression);
}

async function updateSavedCampaign(id, name, campaignJson) {
  await evaluate(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaign-library', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('campaigns', 'readwrite');
        const store = transaction.objectStore('campaigns');
        const request = store.get(${JSON.stringify(id)});
        request.onsuccess = () => {
          if (!request.result) {
            reject(new Error('Saved campaign entry disappeared.'));
            return;
          }
          store.put({
            ...request.result,
            name: ${JSON.stringify(name)},
            campaignJson: ${JSON.stringify(campaignJson)},
          });
        };
        request.onerror = () => reject(request.error);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  })()`);
}

function assertCampaignRestored(actual, expected, description) {
  assert.equal(actual?.campaignName, expected.campaignName, `${description}: campaign name`);
  assert.deepEqual(
    actual?.characters?.map(({ id, name, type, level, xp, special, skills, perks }) => ({
      id, name, type, level, xp, special, skills, perks,
    })),
    expected.characters.map(({ id, name, type, level, xp, special, skills, perks }) => ({
      id, name, type, level, xp, special, skills, perks,
    })),
    `${description}: campaign characters`,
  );
  for (const field of ['customWeapons', 'customArmor', 'campaignMaps', 'campaignRuleTags']) {
    assert.deepEqual(
      (actual?.[field] ?? []).map(item => item.id),
      (expected[field] ?? []).map(item => item.id),
      `${description}: ${field}`,
    );
  }
}

function expectedCampaignReview(state, campaignName = state.campaignName) {
  const equipmentCount = ['customWeapons', 'customArmor', 'customVehicles', 'customAmmo', 'customConsumables']
    .reduce((count, field) => count + (state[field]?.length ?? 0), 0);
  return [
    `Campaign: ${campaignName?.trim() || 'Unnamed campaign'}`,
    `Characters: ${state.characters.length}`,
    `Custom NPCs: ${state.characters.filter(character => character.type === 'npc').length}`,
    `Equipment: ${equipmentCount}`,
    `Maps: ${state.campaignMaps?.length ?? 0}`,
    '',
    'Replacing will discard unsaved changes in the current campaign.',
  ].join('\n');
}

function assertCampaignActivated(actual, expected, campaignName, description) {
  assert.equal(actual?.campaignName, campaignName, `${description}: active campaign name`);
  assert.deepEqual(
    actual?.characters?.map(({ id, name, type }) => ({ id, name, type })),
    expected.characters.map(({ id, name, type }) => ({ id, name, type })),
    `${description}: active characters`,
  );
  for (const field of [
    'customWeapons', 'customArmor', 'customVehicles', 'customAmmo', 'customConsumables', 'campaignMaps',
  ]) {
    const actualRecords = actual?.[field] ?? [];
    const expectedRecords = expected[field] ?? [];
    assert.equal(actualRecords.length, expectedRecords.length, `${description}: active ${field} count`);
    assert.deepEqual(
      actualRecords.map(record => record.id),
      expectedRecords.map(record => record.id),
      `${description}: active ${field} IDs`,
    );
  }
}

async function armReviewCancellation() {
  await evaluate(`(() => {
    window.__campaignReviewPrompts = [];
    window.confirm = message => {
      window.__campaignReviewPrompts.push(String(message));
      return false;
    };
  })()`);
}

async function armReviewConfirmation() {
  await evaluate(`(() => {
    window.__campaignReviewPrompts = [];
    window.confirm = message => {
      window.__campaignReviewPrompts.push(String(message));
      return true;
    };
  })()`);
}

async function assertReviewWasShown(expectedState, expectedName = expectedState.campaignName) {
  const prompt = await waitFor(
    `window.__campaignReviewPrompts?.[window.__campaignReviewPrompts.length - 1]`,
    `the review summary for ${expectedName}`,
  );
  assert.ok(prompt.includes('Review campaign before replacing'), `Unexpected review title: ${prompt}`);
  assert.ok(prompt.includes(expectedCampaignReview(expectedState, expectedName)),
    `The summary must match the selected campaign name and counts: ${prompt}`);
  return prompt;
}

async function addCharacter(name) {
  await clickByLabel('Characters');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-characters"]')`, 'the Characters tab');
  await clickTestId('open-character-editor');
  await waitFor(`!!document.querySelector('[data-testid="character-name-input"]')`, 'the character editor');
  await fillInput('[data-testid="character-name-input"]', name);
  await clickTestId('character-save');
  await waitFor(
    `(${activeStateExpression}).then(state => state?.characters?.some(character => character.name === ${JSON.stringify(name)}))`,
    `${name} to be saved in the active campaign`,
  );
}

async function startNewCampaign(name) {
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="new-campaign"]')`, 'the main menu');
  await clickTestId('new-campaign');
  await waitFor(`!!document.querySelector('[data-testid="new-campaign-confirm"]')`, 'the new campaign form');
  await fillInput('[data-testid="new-campaign-name"]', name);
  await clickTestId('new-campaign-confirm');
  await clickByLabel('Campaign');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-campaign"]')`, `${name} to open`);
}

async function assertCharacterVisible(name) {
  if (!await evaluate(`!!document.querySelector('[data-testid="landscape-screen-characters"]')`)) {
    await cdp('Page.navigate', { url: `${baseUrl}/characters?platform=web` });
    await waitFor(`!!document.querySelector('[data-testid="landscape-screen-characters"]')`,
      'the Characters screen');
  } else {
    await clickByLabel('Characters');
  }
  await waitFor(
    `document.querySelector('[data-testid="landscape-screen-characters"]')?.innerText.includes(${JSON.stringify(name)})`,
    `${name} to remain visible in the active campaign`,
  );
}

async function resumeCampaignAfterReload(description) {
  await cdp('Page.navigate', { url: `${baseUrl}/campaign?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="landscape-screen-campaign"]')`,
    `${description} after reload`,
  );
}

async function importCampaignFromPaste(json, expectedState, expectedName = expectedState.campaignName) {
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="continue-campaign"]')`, 'the active campaign');
  await clickTestId('continue-campaign');
  await clickByLabel('Campaign');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-campaign"]')`,
    'the Campaign tab for file import');
  await clickExactText('PASTE JSON INSTEAD');
  await waitFor(`!!document.querySelector('[data-testid="campaign-import-json-input"]')`,
    'the paste-JSON form');
  await fillInput('[data-testid="campaign-import-json-input"]', json);
  await armReviewConfirmation();
  await clickTestId('campaign-import-json-submit');
  await assertReviewWasShown(expectedState, expectedName);
  await waitFor(
    `(${activeStateExpression}).then(state => state?.campaignName === ${JSON.stringify(expectedName)})`,
    `${expectedName} to become the active campaign`,
  );
  assertCampaignActivated(await readActiveState(), expectedState, expectedName,
    `Confirming the review for ${expectedName}`);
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

const originalName = 'Review Cancel Original';
const originalCharacter = 'Original Campaign Sentinel';
const importedName = 'Canceled Import Candidate';
const importedCharacter = 'Imported Intruder';
const savedCandidateName = 'Saved Review Candidate';
const renamedCandidateName = 'Renamed Saved Review Candidate';
const savedCandidateDescription = 'Distinct description that must survive a library rename.';
const currentName = 'Review Cancel Current';
const currentCharacter = 'Current Campaign Sentinel';

try {
  if (!process.env.CAMPAIGN_REVIEW_CANCEL_TEST_BASE_URL) {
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
  await waitFor(`!!document.querySelector('[data-testid="new-campaign"]')`, 'the campaign welcome screen');

  await clickTestId('new-campaign');
  await waitFor(`!!document.querySelector('[data-testid="new-campaign-confirm"]')`, 'the new campaign form');
  await fillInput('[data-testid="new-campaign-name"]', originalName);
  await clickTestId('new-campaign-confirm');
  await clickByLabel('Campaign');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-campaign"]')`, 'the original campaign');
  await addCharacter(originalCharacter);
  const originalState = await readActiveState();
  assert.equal(originalState.campaignName, originalName);
  assert.ok(originalState.characters.some(character => character.name === originalCharacter));

  // Save the original campaign as a distinct library entry through the real UI.
  await clickByLabel('Campaign');
  await clickTestId('campaign-save-button');
  await waitFor(`!!document.querySelector('[data-testid="campaign-library-modal"]')`, 'the Campaign Library');
  await clickTestId('save-current-campaign');
  await fillInput('[data-testid="new-campaign-name"]', savedCandidateName);
  await fillInput('[data-testid="new-campaign-description"]', savedCandidateDescription);
  await clickTestId('confirm-save-campaign');
  const savedRecord = await waitFor(
    `(${savedCampaignsExpression}).then(records => records.find(record => record.name === ${JSON.stringify(savedCandidateName)}))`,
    'the saved replacement candidate',
  );
  assert.equal(savedRecord.description, savedCandidateDescription,
    'The campaign description should be saved before renaming');

  // Rename the saved entry through the Campaign Library UI and confirm its
  // independent description persists after closing and reopening the library.
  await clickTestId(`rename-campaign-${savedRecord.id}`);
  await fillInput(`[data-testid="rename-campaign-input-${savedRecord.id}"]`, renamedCandidateName);
  await clickTestId(`rename-campaign-save-${savedRecord.id}`);
  const renamedSavedRecord = await waitFor(
    `(${savedCampaignsExpression}).then(records => records.find(record =>
      record.id === ${JSON.stringify(savedRecord.id)}
      && record.name === ${JSON.stringify(renamedCandidateName)}
      && record.description === ${JSON.stringify(savedCandidateDescription)}))`,
    'the renamed campaign with its original description',
  );
  assert.equal(renamedSavedRecord.name, renamedCandidateName);
  assert.equal(renamedSavedRecord.description, savedCandidateDescription);
  await clickTestId('close-campaign-library');
  await waitFor(`!document.querySelector('[data-testid="campaign-library-modal"]')`,
    'the Campaign Library to close');
  await clickTestId('campaign-save-button');
  await waitFor(`!!document.querySelector('[data-testid="campaign-library-modal"]')`,
    'the reopened Campaign Library');
  const reopenedLibraryState = await evaluate(`(() => {
    const row = document.querySelector('[data-testid="saved-campaign-${savedRecord.id}"]');
    const description = document.querySelector('[data-testid="campaign-description-${savedRecord.id}"]');
    return {
      nameVisible: row?.innerText.includes(${JSON.stringify(renamedCandidateName)}) ?? false,
      description: description?.value ?? null,
    };
  })()`);
  assert.equal(reopenedLibraryState.nameVisible, true,
    'The renamed campaign name should remain visible after reopening the library');
  assert.equal(reopenedLibraryState.description, savedCandidateDescription,
    'The saved description should remain visible after reopening the library');
  const reopenedRecord = (await readSavedCampaigns()).find(record => record.id === savedRecord.id);
  assert.equal(reopenedRecord?.name, renamedCandidateName);
  assert.equal(reopenedRecord?.description, savedCandidateDescription);

  const savedCandidateState = JSON.parse(savedRecord.campaignJson);
  savedCandidateState.state.campaignName = savedCandidateName;
  savedCandidateState.state.characters[0].name = importedCharacter;
  const importJson = JSON.stringify(savedCandidateState);
  await clickTestId('close-campaign-library');

  // Direct campaign import: review, cancel, verify the active state, then reload.
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="continue-campaign"]')`, 'the saved active campaign');
  await clickTestId('continue-campaign');
  await clickByLabel('Campaign');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-campaign"]')`, 'the Campaign tab');
  await clickExactText('PASTE JSON INSTEAD');
  await waitFor(`!!document.querySelector('[data-testid="campaign-import-json-input"]')`, 'the paste-JSON form');
  await fillInput('[data-testid="campaign-import-json-input"]', importJson);
  const directImportBaseline = await readActiveState();
  await armReviewCancellation();
  await clickTestId('campaign-import-json-submit');
  await assertReviewWasShown(savedCandidateState.state, savedCandidateName);
  assert.deepEqual(await readActiveState(), directImportBaseline,
    'Canceling a direct import must not change the active campaign or persisted snapshot');
  await clickByLabel('Close import');
  await assertCharacterVisible(originalCharacter);
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await resumeCampaignAfterReload('the original campaign');
  assertCampaignRestored(await readActiveState(), directImportBaseline,
    'Reloading after a canceled direct import must restore the original campaign');
  await assertCharacterVisible(originalCharacter);

  // Establish a different active campaign, then cancel loading the saved entry.
  await clickByLabel('Campaign');
  await startNewCampaign(currentName);
  await addCharacter(currentCharacter);
  const currentState = await readActiveState();
  assert.equal(currentState.campaignName, currentName);
  assert.ok(currentState.characters.some(character => character.name === currentCharacter));

  await clickTestId('campaign-main-menu-button');
  await clickTestId('open-campaign-library');
  await waitFor(`!!document.querySelector('[data-testid="campaign-library-modal"]')`, 'the saved campaigns');
  const libraryRecords = await readSavedCampaigns();
  const candidate = libraryRecords.find(record => record.name === renamedCandidateName);
  assert.ok(candidate, `Expected saved campaign ${savedCandidateName} in the library`);
  const libraryLoadBaseline = await readActiveState();
  await armReviewCancellation();
  await clickTestId(`load-campaign-${candidate.id}`);
  await assertReviewWasShown(savedCandidateState.state, renamedCandidateName);
  assert.deepEqual(await readActiveState(), libraryLoadBaseline,
    'Canceling a saved-library load must not change the active campaign or persisted snapshot');
  await clickTestId('close-campaign-library');
  await assertCharacterVisible(currentCharacter);
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await resumeCampaignAfterReload('the current campaign');
  assertCampaignRestored(await readActiveState(), libraryLoadBaseline,
    'Reloading after a canceled library load must restore the active campaign');
  await assertCharacterVisible(currentCharacter);

  // Confirmed portable and legacy imports must activate exactly the campaign
  // whose name and counts were shown in the review summary.
  await importCampaignFromPaste(reviewFixtureJson, reviewFixtureBundle.state);
  const legacyFixtureState = structuredClone(reviewFixtureBundle.state);
  legacyFixtureState.campaignName = 'Legacy Review Payload Name';
  await importCampaignFromPaste(JSON.stringify(legacyFixtureState), legacyFixtureState);

  // A saved-library label is authoritative even when the portable payload
  // contains a different campaignName.
  const renamedLibraryEntry = 'Renamed Review Library Entry';
  await updateSavedCampaign(candidate.id, renamedLibraryEntry, reviewFixtureJson);
  await clickTestId('campaign-save-button');
  await waitFor(`!!document.querySelector('[data-testid="campaign-library-modal"]')`,
    'the renamed saved campaign');
  const renamedRecord = (await readSavedCampaigns()).find(record => record.id === candidate.id);
  assert.equal(renamedRecord?.name, renamedLibraryEntry, 'The saved entry should have its renamed library label');
  await armReviewConfirmation();
  await clickTestId(`load-campaign-${candidate.id}`);
  await assertReviewWasShown(reviewFixtureBundle.state, renamedLibraryEntry);
  await waitFor(
    `(${activeStateExpression}).then(state => state?.campaignName === ${JSON.stringify(renamedLibraryEntry)})`,
    'the renamed library entry name to become active',
  );
  assertCampaignActivated(
    await readActiveState(),
    reviewFixtureBundle.state,
    renamedLibraryEntry,
    'Confirming the renamed library entry',
  );

  console.log('Campaign review browser regression passed: cancellation preserved the current campaign, a UI rename retained its saved description across library reopen, and confirmed imports activated the reviewed campaign.');
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
