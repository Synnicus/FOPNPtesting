import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  requestCustomAmmoDeletionConfirmation,
  type AmmoDeletionAlertButton,
} from './ammoDeletionConfirmation.ts';

const equipmentSource = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');

test('referenced custom ammo deletion is wired to the web and native confirmation paths', () => {
  const confirmationSource = equipmentSource.slice(
    equipmentSource.indexOf('const confirmDeleteAmmo'),
    equipmentSource.indexOf('const filteredWeapons', equipmentSource.indexOf('const confirmDeleteAmmo')),
  );

  assert.match(confirmationSource, /requestCustomAmmoDeletionConfirmation\(\{[\s\S]*?platform: Platform\.OS === 'web' \? 'web' : 'native'/);
  assert.match(confirmationSource, /confirmWeb: localizedConfirm/);
  assert.match(confirmationSource, /showNativeAlert: \(title, alertMessage, buttons\) => Alert\.alert\(title, alertMessage, buttons\)/);
  assert.match(confirmationSource, /onConfirm: onDelete/);
  assert.match(confirmationSource, /if \(usage\.weaponCount === 0 && usage\.savedSelectionCount === 0 && usage\.reserveRounds === 0\)/);
  assert.match(confirmationSource, /discard \$\{usage\.loadedRounds\} loaded rounds and \$\{usage\.reserveRounds\} carried reserve rounds/);
});

test('web and native cancellation do not dispatch deletion; confirmation dispatches it once', () => {
  let deletionCount = 0;
  const alertCalls: { current: { title: string; message: string; buttons: AmmoDeletionAlertButton[] }[] } = { current: [] };
  const request = (platform: 'web' | 'native', webResult = false) => requestCustomAmmoDeletionConfirmation({
    platform,
    title: 'Delete',
    message: 'Deleting this round will update campaign equipment. Continue?',
    cancelLabel: 'Cancel',
    confirmLabel: 'Delete',
    confirmWeb: (title, message) => title === 'Delete' && message.includes('campaign equipment') && webResult,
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
