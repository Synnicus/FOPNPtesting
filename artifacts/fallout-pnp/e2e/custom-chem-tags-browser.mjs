import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.CUSTOM_CHEM_TAGS_TEST_PORT ?? 8096);
const baseUrl = process.env.CUSTOM_CHEM_TAGS_TEST_BASE_URL ?? `http://127.0.0.1:${port}`;
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-custom-chem-tags-'));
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
      const response = await fetch(`${baseUrl}/?platform=web`);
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
    throw new Error(result.result?.description ?? result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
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
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError}` : ''}`);
}

async function clickTestId(testId) {
  await waitFor(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    return element && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  })()`, `control ${testId} to be enabled`);
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testId}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected browser control ${testId} to exist`);
}

async function clickByLabel(label) {
  const clicked = await evaluate(`(() => {
    const element = [...document.querySelectorAll('[aria-label]')]
      .find(candidate => candidate.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected browser control labeled "${label}" to exist`);
}

async function clickExactText(text) {
  const point = await evaluate(`(() => {
    const candidates = [...document.querySelectorAll('*')]
      .filter(element => element.children.length === 0
        && element.textContent?.trim() === ${JSON.stringify(text)}
        && element.getClientRects().length > 0);
    const element = candidates[0];
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(point, `Expected a visible control reading "${text}"`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}

async function fillInput(selector, value) {
  const filled = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return false;
    const descriptor = Object.getOwnPropertyDescriptor(
      element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
      'value',
    );
    descriptor.set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(filled, true, `Expected input ${selector} to exist`);
}

function campaignStateExpression() {
  return `(async () => {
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
}

async function readCampaignState() {
  return evaluate(campaignStateExpression());
}

async function waitForCampaignDownload(directory) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const files = await readdir(directory);
    const downloaded = files.find(file => file.endsWith('.json') && !file.endsWith('.crdownload'));
    if (downloaded) return path.join(directory, downloaded);
    await delay(100);
  }
  throw new Error('Timed out waiting for the campaign export download');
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

const chemName = 'Browser Battle Serum';
const secondChemName = 'Browser Focus Tonic';
const campaignTagName = 'Browser Test Stimulants';
const secondCampaignTagName = 'Browser Test Focus';
const characterName = 'Browser Chem Test';

async function createCustomChem(name) {
  await clickExactText('CUSTOM CONSUMABLE');
  await waitFor(`!!document.querySelector('[data-testid="custom-consumable-name"]')`, 'the custom consumable form');
  await fillInput('[data-testid="custom-consumable-name"]', name);
  await clickTestId('custom-consumable-category-chem');
  await fillInput('[data-testid="custom-consumable-description"]', 'A campaign-created chem profile for browser verification.');
  await fillInput('[data-testid="custom-consumable-effect-notes"]', 'Reference-only serum effect.');
  await clickTestId('custom-consumable-save');
  await waitFor(`!document.querySelector('[data-testid="custom-consumable-name"]')`, 'the chem profile to save');
  return waitFor(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaigns', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const serialized = await new Promise((resolve, reject) => {
      const request = database.transaction('snapshots', 'readonly').objectStore('snapshots').get('@fallout_pnp_v4');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return serialized && JSON.parse(serialized).customConsumables?.find(item => item.name === ${JSON.stringify(name)} && item.category === 'chem')?.id;
  })()`, `the ${name} profile to be saved to the campaign`);
}

try {
  if (!process.env.CUSTOM_CHEM_TAGS_TEST_BASE_URL) {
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
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const debugPort = await waitForCdpPort();
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile });
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1365, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/?platform=web` });
  await waitFor(`!!document.querySelector('[data-testid="new-campaign"]')`, 'the campaign welcome screen');

  await clickTestId('new-campaign');
  await waitFor(`!!document.querySelector('[data-testid="new-campaign-confirm"]')`, 'the new campaign form');
  await fillInput('[data-testid="new-campaign-name"]', 'Custom Chem Browser Regression');
  await clickTestId('new-campaign-confirm');
  await waitFor(`!!document.querySelector('[aria-label="Equipment"]')`, 'the app tabs after starting a campaign');

  await clickByLabel('Equipment');
  await waitFor(`!!document.querySelector('[data-testid="equipment-tab-consumables"]')`, 'the consumables category');
  await clickTestId('equipment-tab-consumables');
  const savedChem = await createCustomChem(chemName);
  const savedSecondChem = await createCustomChem(secondChemName);

  await clickByLabel('Campaign');
  await clickTestId('campaign-tool-chest-open');
  await waitFor(`!!document.querySelector('[data-testid="campaign-manage-tags-open"]')`, 'campaign tag management');
  await clickTestId('campaign-manage-tags-open');
  await waitFor(`!!document.querySelector('[data-testid="campaign-tag-manager-chem-tab"]')`, 'the campaign chem tags tab');
  await clickTestId('campaign-tag-manager-chem-tab');
  await fillInput('[data-testid="campaign-chem-tag-name"]', campaignTagName);
  await clickTestId('campaign-chem-tag-profiles');
  await clickTestId(`campaign-chem-tag-profiles-option-${savedChem}`);
  await clickTestId(`campaign-chem-tag-profiles-option-${savedSecondChem}`);
  await clickTestId('campaign-chem-tag-save');
  const taggedCampaign = await waitFor(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaigns', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const serialized = await new Promise((resolve, reject) => {
      const request = database.transaction('snapshots', 'readonly').objectStore('snapshots').get('@fallout_pnp_v4');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    const state = serialized && JSON.parse(serialized);
    return state?.campaignChemTags?.find(tag => tag.label === ${JSON.stringify(campaignTagName)}
      && tag.chemIds.includes(${JSON.stringify(savedChem)})
      && tag.chemIds.includes(${JSON.stringify(savedSecondChem)}));
  })()`, 'the campaign chem tag assignment to be saved', 10_000);
  const chemConditionTagId = `campaign-chem-${taggedCampaign.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  await fillInput('[data-testid="campaign-chem-tag-name"]', secondCampaignTagName);
  const secondChemProfileOption = `campaign-chem-tag-profiles-option-${savedSecondChem}`;
  if (!await evaluate(`!!document.querySelector('[data-testid="${secondChemProfileOption}"]')`)) {
    await clickTestId('campaign-chem-tag-profiles');
  }
  await waitFor(
    `!!document.querySelector('[data-testid="${secondChemProfileOption}"]')`,
    'the second chem profile to be available for the new tag',
  );
  await clickTestId(secondChemProfileOption);
  await clickTestId('campaign-chem-tag-save');
  const secondTaggedCampaign = await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    return state?.campaignChemTags?.find(tag => tag.label === ${JSON.stringify(secondCampaignTagName)}
      && tag.chemIds.includes(${JSON.stringify(savedSecondChem)}));
  })()`, 'the second campaign chem tag assignment to be saved');
  const secondChemConditionTagId = `campaign-chem-${secondTaggedCampaign.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const savedPerkName = 'Browser Retired Chem Perk';
  await clickTestId('campaign-tag-manager-perks-tab');
  await fillInput('[data-testid="custom-perk-name"]', savedPerkName);
  await clickTestId('custom-perk-defender-chem-menu');
  await waitFor(
    `!!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${chemConditionTagId}"]')`,
    'the active campaign chem tag to be available as a new perk condition',
  );
  await clickTestId(`custom-perk-defender-chem-menu-option-${chemConditionTagId}`);
  await clickTestId(`custom-perk-defender-chem-menu-option-${secondChemConditionTagId}`);
  await clickTestId('custom-perk-create');
  const savedPerk = await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    return state?.customPerks?.find(perk => perk.name === ${JSON.stringify(savedPerkName)}
      && perk.conditions?.defenderChemTags?.includes(${JSON.stringify(chemConditionTagId)})
      && perk.conditions?.defenderChemTags?.includes(${JSON.stringify(secondChemConditionTagId)}));
  })()`, 'the perk with both campaign chem conditions to be saved');

  await clickTestId('campaign-tag-manager-chem-tab');
  await clickTestId(`campaign-chem-tag-retire-${taggedCampaign.id}`);
  await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    return state?.campaignChemTags?.find(tag => tag.id === ${JSON.stringify(taggedCampaign.id)})?.retired === true;
  })()`, 'the campaign chem tag to be retired');

  await clickTestId('campaign-tag-manager-perks-tab');
  await fillInput('[data-testid="custom-perk-name"]', 'Browser New Perk');
  await clickTestId('custom-perk-defender-chem-menu');
  await waitFor(
    `!!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-chem"]')`,
    'the new perk chem condition menu to open',
  );
  assert.equal(
    await evaluate(`!!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${chemConditionTagId}"]')`),
    false,
    'A retired campaign chem tag must not be offered to a new perk.',
  );

  await clickTestId(`custom-perk-edit-${savedPerk.id}`);
  await waitFor(
    `document.querySelector('[data-testid="custom-perk-name"]')?.value === ${JSON.stringify(savedPerkName)}`,
    'the saved perk to open in the editor',
  );
  await waitFor(
    `!!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${chemConditionTagId}"]')`,
    'the existing perk chem condition to remain available while editing',
  );
  await waitFor(
    `!!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${secondChemConditionTagId}"]')`,
    'the other saved perk chem condition to remain available while editing',
  );
  const retiredConditionLabel = await waitFor(
    `document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${chemConditionTagId}"]')?.textContent`,
    'the existing perk to show its saved retired chem condition',
  );
  assert.ok(
    retiredConditionLabel.includes(campaignTagName),
    `The existing perk should display the retired condition label, received "${retiredConditionLabel}".`,
  );
  await clickTestId(`custom-perk-defender-chem-menu-option-${chemConditionTagId}`);
  await waitFor(
    `!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${chemConditionTagId}"]')`,
    'the retired chem condition to be removed from the existing perk',
  );
  const selectedChemConditions = await waitFor(
    `document.querySelector('[data-testid="custom-perk-defender-chem-menu-selected"]')?.textContent`,
    'the remaining chem condition to remain visible on the edited perk',
  );
  assert.ok(
    selectedChemConditions.includes(secondCampaignTagName),
    `The other saved chem condition should remain visible, received "${selectedChemConditions}".`,
  );
  assert.ok(
    !selectedChemConditions.includes(campaignTagName),
    `The removed retired chem condition should no longer be visible, received "${selectedChemConditions}".`,
  );
  await clickTestId('custom-perk-save');
  const perkWithRemainingCondition = await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    const perk = state?.customPerks?.find(perk => perk.id === ${JSON.stringify(savedPerk.id)});
    return perk
      && !perk.conditions?.defenderChemTags?.includes(${JSON.stringify(chemConditionTagId)})
      && perk.conditions?.defenderChemTags?.includes(${JSON.stringify(secondChemConditionTagId)})
      ? perk
      : null;
  })()`, 'the edited perk to save without the retired condition and with the other condition');
  assert.deepEqual(
    perkWithRemainingCondition.conditions.defenderChemTags,
    [secondChemConditionTagId],
    'The existing perk should save only the remaining chem condition after removing the retired one.',
  );
  assert.equal(
    perkWithRemainingCondition.conditions.defenderChemTagLabels?.[secondChemConditionTagId],
    secondCampaignTagName,
    'The saved perk should retain the remaining chem condition label.',
  );

  await clickTestId('campaign-tag-manager-chem-tab');
  await clickTestId(`campaign-chem-tag-retire-${taggedCampaign.id}`);
  await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    return state?.campaignChemTags?.find(tag => tag.id === ${JSON.stringify(taggedCampaign.id)})?.retired !== true;
  })()`, 'the campaign chem tag to be restored');
  await clickTestId('campaign-tag-manager-perks-tab');
  await clickTestId('custom-perk-defender-chem-menu');
  await waitFor(
    `!!document.querySelector('[data-testid="custom-perk-defender-chem-menu-option-${chemConditionTagId}"]')`,
    'the restored campaign chem tag to be available for new perk conditions again',
  );
  await clickTestId('campaign-tag-manager-close');

  await clickByLabel('Characters');
  await waitFor(`!!document.querySelector('[data-testid="landscape-screen-characters"]')`, 'the characters screen');
  await clickExactText('NEW CHARACTER');
  await waitFor(`!!document.querySelector('[data-testid="character-name-input"]')`, 'the character editor');
  await fillInput('[data-testid="character-name-input"]', characterName);
  await clickTestId('character-editor-tab-effects');
  await clickTestId('character-add-chem-effect');
  await waitFor(`document.body.innerText.includes('ADD CHEM EFFECT')`, 'the chem effect picker');
  await clickTestId(`character-chem-picker-option-${savedChem}`);
  await waitFor(`document.body.innerText.includes(${JSON.stringify(chemName)}) && !document.body.innerText.includes('ADD CHEM EFFECT')`, 'the custom chem effect to appear in the editor', 15_000);
  await clickTestId('character-add-chem-effect');
  await waitFor(`document.body.innerText.includes('ADD CHEM EFFECT')`, 'the second chem effect picker');
  await clickTestId(`character-chem-picker-option-${savedSecondChem}`);
  await waitFor(`document.body.innerText.includes(${JSON.stringify(secondChemName)}) && !document.body.innerText.includes('ADD CHEM EFFECT')`, 'the second custom chem effect to appear in the editor', 15_000);
  await clickTestId('character-save');

  let campaignState = await waitFor(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaigns', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const serialized = await new Promise((resolve, reject) => {
      const request = database.transaction('snapshots', 'readonly').objectStore('snapshots').get('@fallout_pnp_v4');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    const state = serialized && JSON.parse(serialized);
    return state?.characters?.find(character => character.name === ${JSON.stringify(characterName)}
      && character.effects?.some(effect => effect.chemId === ${JSON.stringify(savedChem)} && effect.isActive)
      && character.effects?.some(effect => effect.chemId === ${JSON.stringify(savedSecondChem)} && effect.isActive));
  })()`, 'both active custom chem effects to be saved on the character');
  const characterId = campaignState.id;
  assert.ok(campaignState.effects.some(effect => effect.chemId === savedChem && effect.kind === 'chem' && effect.isActive),
    'The character should keep the first selected custom chem as an active effect.');
  assert.ok(campaignState.effects.some(effect => effect.chemId === savedSecondChem && effect.kind === 'chem' && effect.isActive),
    'The character should keep the second selected custom chem as an active effect.');

  await clickExactText(characterName);
  await waitFor(`!!document.querySelector('[data-testid="character-editor-close"]')`, 'the character editor reopened from its card');
  await clickTestId('character-editor-tab-effects');
  const activeEffectId = campaignState.effects.find(effect => effect.chemId === savedChem).id;
  await clickTestId(`character-effect-toggle-${activeEffectId}`);
  await clickTestId('character-save');
  campaignState = await waitFor(`(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('fallout-pnp-campaigns', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const serialized = await new Promise((resolve, reject) => {
      const request = database.transaction('snapshots', 'readonly').objectStore('snapshots').get('@fallout_pnp_v4');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    const state = serialized && JSON.parse(serialized);
    return state?.characters?.find(character => character.id === ${JSON.stringify(characterId)}
      && character.effects?.some(effect => effect.chemId === ${JSON.stringify(savedChem)} && !effect.isActive)
      && character.effects?.some(effect => effect.chemId === ${JSON.stringify(savedSecondChem)} && effect.isActive));
  })()`, 'one inactive and one active custom chem effect to be saved');

  const finalState = await readCampaignState();
  const finalCharacter = finalState.characters.find(character => character.id === characterId);
  assert.ok(taggedCampaign, 'The campaign manager should assign the custom chem to its campaign tag.');
  assert.deepEqual(
    [...taggedCampaign.chemIds].sort(),
    [savedChem, savedSecondChem].sort(),
    'The campaign chem tag should accept both custom profiles.',
  );
  assert.equal(taggedCampaign.chemLabels?.[savedChem], chemName,
    'The campaign tag should retain the custom chem name as a fallback label.');
  assert.equal(taggedCampaign.chemLabels?.[savedSecondChem], secondChemName,
    'The campaign tag should retain the second custom chem name as a fallback label.');
  assert.ok(finalCharacter.effects.some(effect => effect.chemId === savedChem && effect.isActive === false),
    'The character editor should save the custom chem effect as inactive after the toggle.');
  assert.ok(finalCharacter.effects.some(effect => effect.chemId === savedSecondChem && effect.isActive === true),
    'The character editor should keep the second custom chem effect active.');

  await clickByLabel('Campaign');
  await clickExactText('Export Campaign');
  await waitFor(`!!document.querySelector('[data-testid="campaign-export-confirm"]')`,
    'the campaign export form');
  await clickTestId('campaign-export-confirm');
  const exportPath = await waitForCampaignDownload(profile);
  const exportedCampaignJson = await readFile(exportPath, 'utf8');
  const exportedCampaign = JSON.parse(exportedCampaignJson);
  assert.equal(exportedCampaign.kind, 'campaign',
    'The browser export should be a portable campaign bundle.');
  assert.ok(exportedCampaign.state.customConsumables.some(chem => chem.id === savedChem && chem.category === 'chem'),
    'The browser export should include the custom chem profile.');
  assert.ok(exportedCampaign.state.campaignChemTags.some(tag =>
    tag.id === taggedCampaign.id && tag.chemIds.includes(savedChem)),
  'The browser export should include the custom chem tag assignment.');
  await clickExactText('PASTE JSON INSTEAD');
  await waitFor(`!!document.querySelector('[data-testid="campaign-import-json-input"]')`,
    'the campaign import form');
  await fillInput('[data-testid="campaign-import-json-input"]', exportedCampaignJson);
  await evaluate('window.confirm = () => true');
  await clickTestId('campaign-import-json-submit');
  const importedState = await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    const chem = state?.customConsumables?.find(item => item.id === ${JSON.stringify(savedChem)});
    const tag = state?.campaignChemTags?.find(item => item.id === ${JSON.stringify(taggedCampaign.id)});
    const character = state?.characters?.find(item => item.id === ${JSON.stringify(characterId)});
    return chem && tag && character?.effects?.some(effect =>
      effect.chemId === ${JSON.stringify(savedChem)} && effect.isActive === false)
      && character.effects.some(effect =>
        effect.chemId === ${JSON.stringify(savedSecondChem)} && effect.isActive === true)
      ? { chem, tag, character }
      : null;
  })()`, 'the imported campaign to restore chem, tag, and effect state');
  assert.equal(importedState.chem.category, 'chem',
    'The imported profile should remain a chem.');
  assert.ok(importedState.tag.chemIds.includes(savedChem)
    && importedState.tag.chemIds.includes(savedSecondChem),
  'The imported campaign tag should retain both custom chem assignments.');
  assert.ok(importedState.character.effects.some(effect =>
    effect.kind === 'chem' && effect.chemId === savedChem && effect.isActive === false),
  'The imported character effect should remain linked to its chem and inactive.');
  assert.ok(importedState.character.effects.some(effect =>
    effect.kind === 'chem' && effect.chemId === savedSecondChem && effect.isActive === true),
  'The imported character effect should remain linked to its chem and active.');
  const importedTagMatchesActiveEffect = effect => effect.kind === 'chem'
    && effect.isActive
    && importedState.tag.chemIds.includes(effect.chemId);
  assert.equal(importedState.character.effects.some(importedTagMatchesActiveEffect), true,
    'The imported campaign tag should match the active tagged chem effect.');
  assert.equal(importedState.character.effects
    .filter(effect => effect.chemId === savedChem)
    .some(importedTagMatchesActiveEffect), false,
  'The imported campaign tag should reject the inactive tagged chem effect.');

  await clickByLabel('Equipment');
  await clickTestId('equipment-tab-consumables');
  await evaluate('window.__customChemDeletePrompt = null; window.confirm = message => { window.__customChemDeletePrompt = message; return false; }');
  await clickByLabel(`Delete ${chemName}`);
  const deletePrompt = await waitFor('window.__customChemDeletePrompt', 'the custom chem deletion warning');
  assert.ok(deletePrompt.includes(chemName),
    'The deletion warning should identify the custom chem.');
  assert.ok(deletePrompt.includes(campaignTagName),
    'The deletion warning should identify its campaign chem tag.');
  assert.ok(deletePrompt.includes(taggedCampaign.id),
    'The deletion warning should identify the tag by its stable ID.');
  const cancelledDeleteState = await readCampaignState();
  assert.ok(cancelledDeleteState.customConsumables.some(item => item.id === savedChem),
    'Canceling the warning should leave the custom chem in the catalog.');
  assert.deepEqual(
    cancelledDeleteState.campaignChemTags.find(tag => tag.id === taggedCampaign.id)?.chemIds,
    taggedCampaign.chemIds,
    'Canceling the warning should leave the campaign tag assignments unchanged.',
  );

  await evaluate('window.confirm = () => true');
  await clickByLabel(`Delete ${chemName}`);
  await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    const tag = state?.campaignChemTags?.find(item => item.id === ${JSON.stringify(taggedCampaign.id)});
    return !state?.customConsumables?.some(item => item.id === ${JSON.stringify(savedChem)})
      && tag?.chemIds?.includes(${JSON.stringify(savedChem)})
      && tag?.chemIds?.includes(${JSON.stringify(savedSecondChem)});
  })()`, 'the custom chem profile to be deleted');
  await clickByLabel('Campaign');
  await clickTestId('campaign-tool-chest-open');
  await clickTestId('campaign-manage-tags-open');
  await clickTestId('campaign-tag-manager-chem-tab');
  await waitFor(`document.body.innerText.includes(${JSON.stringify(`Missing profile: ${chemName}`)})`,
    'the tag list to show the missing profile by its saved name');
  await clickTestId(`campaign-chem-tag-edit-${taggedCampaign.id}`);
  await waitFor(`document.body.innerText.includes(${JSON.stringify(`Missing profile: ${chemName}`)})`,
    'the tag editor to identify its missing profile');
  await clickTestId(`campaign-chem-tag-missing-remove-${savedChem}`);
  await waitFor(`!document.querySelector('[data-testid="campaign-chem-tag-missing-${savedChem}"]')`,
    'the stale profile reference to be removed from the editor');
  await clickTestId('campaign-chem-tag-save');
  const cleanedTag = await waitFor(`(async () => {
    const state = await ${campaignStateExpression()};
    return state?.campaignChemTags?.find(tag => tag.id === ${JSON.stringify(taggedCampaign.id)});
  })()`, 'the edited campaign tag to be saved');
  assert.deepEqual(cleanedTag.chemIds, [savedSecondChem],
    'removing the missing profile should preserve the other chem assigned to the campaign tag.');
  assert.equal(cleanedTag.chemLabels?.[savedChem], undefined,
    'removing the missing profile should also discard its fallback label.');
  console.log(`Browser custom chem-tag regression passed: ${chemName} and ${secondChemName} shared a tag, retained their effect states through campaign export/import, and the remaining profile stayed readable after deletion.`);
} catch (error) {
  if (serverOutput) console.error(`\nExpo output:\n${serverOutput}`);
  throw error;
} finally {
  socket?.close();
  await stopProcess(chrome);
  await stopProcess(expo);
  await rm(profile, { recursive: true, force: true });
}
