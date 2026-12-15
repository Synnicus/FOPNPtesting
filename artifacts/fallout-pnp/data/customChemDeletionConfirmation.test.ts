import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  buildCustomChemDeletionMessage,
  requestCustomChemDeletionConfirmation,
  type CustomChemDeletionAlertButton,
} from './customChemDeletionConfirmation.ts';

const equipmentSource = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
const appContextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');

test('custom chem deletion warns with every matching campaign tag and retains tag IDs', () => {
  const confirmationSource = equipmentSource.slice(
    equipmentSource.indexOf('const confirmDeleteCustomChem'),
    equipmentSource.indexOf('const allWeapons', equipmentSource.indexOf('const confirmDeleteCustomChem')),
  );
  const deletionSource = appContextSource.slice(
    appContextSource.indexOf('const deleteCustomConsumable ='),
    appContextSource.indexOf('// ─── Custom Tools', appContextSource.indexOf('const deleteCustomConsumable =')),
  );

  assert.match(confirmationSource, /campaignChemTags\.filter\(tag => tag\.chemIds\.includes\(chem\.id\)\)/);
  assert.match(confirmationSource, /buildCustomChemDeletionMessage\(chem\.name, matchingTags\)/);
  assert.match(confirmationSource, /onConfirm: \(\) => deleteCustomConsumable\(chem\.id\)/);
  assert.match(equipmentSource, /item\.category === 'chem'[\s\S]*?confirmDeleteCustomChem\(item as CustomConsumable\)/);
  assert.match(deletionSource, /const chem = s\.customConsumables\.find\(consumable => consumable\.id === id && consumable\.category === 'chem'\)/);
  assert.match(deletionSource, /rememberDeletedChemName\(character\.addictions, id, chem\.name\)/);
  assert.match(deletionSource, /customConsumables: s\.customConsumables\.filter\(consumable => consumable\.id !== id\)/);
  assert.doesNotMatch(deletionSource, /campaignChemTags/);

  const message = buildCustomChemDeletionMessage('Battle Serum', [
    { id: 'chem-tag-combat', label: 'Combat' },
    { id: 'chem-tag-focus', label: 'Focus' },
  ]);
  assert.match(message, /Combat \(ID: chem-tag-combat\)/);
  assert.match(message, /Focus \(ID: chem-tag-focus\)/);
  assert.match(message, /tags and their chem IDs will remain unchanged/);
});

test('web and native cancellation preserve the chem; explicit confirmation deletes once', () => {
  let deletionCount = 0;
  const alertCalls: { current: { title: string; message: string; buttons: CustomChemDeletionAlertButton[] }[] } = { current: [] };
  const request = (platform: 'web' | 'native', webResult = false) => requestCustomChemDeletionConfirmation({
    platform,
    title: 'Delete',
    message: 'Campaign tags: Combat. Their chem IDs will remain unchanged.',
    cancelLabel: 'Cancel',
    confirmLabel: 'Delete',
    confirmWeb: (title, message) =>
      title === 'Delete' && message.includes('Combat') && webResult,
    showNativeAlert: (title, message, buttons) => alertCalls.current.push({ title, message, buttons }),
    onConfirm: () => { deletionCount += 1; },
  });

  request('web');
  assert.equal(deletionCount, 0, 'declining the browser confirmation does not delete');

  request('native');
  assert.equal(alertCalls.current.length, 1, 'native confirmation is presented');
  assert.equal(alertCalls.current[0].buttons[0].text, 'Cancel');
  assert.equal(alertCalls.current[0].buttons[0].onPress, undefined, 'native Cancel has no deletion callback');
  assert.equal(deletionCount, 0, 'pressing native Cancel does not delete');

  request('web', true);
  assert.equal(deletionCount, 1, 'accepting the browser confirmation dispatches deletion once');
  request('native');
  alertCalls.current[1].buttons[1].onPress?.();
  assert.equal(deletionCount, 2, 'pressing native Delete dispatches deletion once');
});
