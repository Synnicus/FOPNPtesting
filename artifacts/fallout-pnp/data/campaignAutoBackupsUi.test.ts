import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const campaignScreenSource = readFileSync(
  new URL('../app/(tabs)/campaign.tsx', import.meta.url).pathname,
  'utf8',
);
const appContextSource = readFileSync(
  new URL('../context/AppContext.tsx', import.meta.url).pathname,
  'utf8',
);

test('Campaign tab lets the GM preview a selected recovery point before confirming restore', () => {
  assert.match(campaignScreenSource, /testID="campaign-auto-backup-open"/);
  assert.match(campaignScreenSource, /visible=\{showAutoBackupModal\}/);
  assert.match(campaignScreenSource, /testID="campaign-auto-backup-list"/);
  assert.match(campaignScreenSource, /testID="campaign-auto-backup-preview"/);
  assert.match(campaignScreenSource, /testID="campaign-auto-backup-confirm-restore"/);
  assert.match(
    campaignScreenSource,
    /await confirmCampaignReplacement\([\s\S]*?await restoreCampaignAutoBackup\(selected\.id\)/,
  );
  assert.match(campaignScreenSource, /setAutoBackups\(backups\)/);
  const restoreButton = campaignScreenSource.indexOf('testID="campaign-auto-backup-open"');
  const clearButton = campaignScreenSource.indexOf('testID="campaign-clear-button"');
  assert.ok(restoreButton >= 0 && clearButton > restoreButton, 'Restore Auto-Backup appears immediately before Clear Campaign');
});

test('campaign time and encounter loads await a pre-change recovery snapshot', () => {
  assert.match(
    appContextSource,
    /const advanceCampaignTime = useCallback\(async[\s\S]*?await saveAutoBackup\('before-time'\);[\s\S]*?setState\(s =>/,
  );
  assert.match(
    appContextSource,
    /const loadEncounterPreset = useCallback\(async[\s\S]*?await saveAutoBackup\('before-encounter'\);[\s\S]*?setState\(state =>/,
  );
});

test('portable campaign files do not carry the device-local recovery identity', () => {
  assert.match(appContextSource, /localCampaignRecoveryId:\s*_localRecoveryId/);
  assert.match(appContextSource, /localCampaignRecoveryId:\s*genId\(\)/);
});
