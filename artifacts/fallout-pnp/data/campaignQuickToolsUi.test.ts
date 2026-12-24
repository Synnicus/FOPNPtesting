import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const campaignScreen = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url).pathname, 'utf8');
const campaignToolsPanel = readFileSync(new URL('../components/CampaignToolsPanel.tsx', import.meta.url).pathname, 'utf8');

test('GM Quick Tools sits above the Campaign Tool Chest and owns the campaign clock', () => {
  const quickToolsButton = campaignScreen.indexOf('testID="campaign-quick-tools-open"');
  const toolChestButton = campaignScreen.indexOf('testID="campaign-tool-chest-open"');
  assert.ok(quickToolsButton >= 0 && toolChestButton > quickToolsButton);
  assert.match(campaignScreen, /visible=\{showQuickTools\}/);
  assert.match(campaignScreen, /testID="campaign-quick-tools-modal"/);
  assert.match(campaignScreen, /testID="campaign-clock"/);
  assert.match(campaignScreen, /testID=\{`campaign-advance-time-\$\{hours\}`\}/);
  assert.match(campaignScreen, /advanceCampaignTime\(hours\)/);
  assert.doesNotMatch(campaignScreen.slice(0, quickToolsButton), /testID="campaign-clock"/);
});

test('Manage Campaign Tags opens from inside the Campaign Tool Chest', () => {
  assert.match(campaignToolsPanel, /testID="campaign-manage-tags-open"/);
  assert.match(campaignToolsPanel, /onPress=\{\(\) => setShowCampaignTagManager\(true\)\}/);
  assert.match(campaignToolsPanel, /section="campaign-tags"/);
});

test('GM Quick Tools applies signed Caps through character, party, and split modes', () => {
  assert.match(campaignScreen, /testID="campaign-caps-award"/);
  assert.match(campaignScreen, /testID="campaign-caps-award-amount"/);
  assert.match(campaignScreen, /testID=\{`campaign-caps-award-\$\{character\.id\}`\}/);
  assert.match(campaignScreen, /applyCapsWalletAdjustment\(mode, amount, characterId, 'GM Quick Tools'\)/);
  assert.match(campaignScreen, /normalizeCapsAmountInput\(value\)/);
  assert.match(campaignScreen, /testID=\{`campaign-caps-mode-\$\{mode\}`\}/);
  assert.match(campaignScreen, /\['character', 'CHARACTER'\]/);
  assert.match(campaignScreen, /\['party', 'PARTY'\]/);
  assert.match(campaignScreen, /\['split', 'SPLIT PARTY'\]/);
  assert.match(campaignScreen, /signedCapsAmount/);
  assert.match(campaignScreen, /Every change is recorded in the campaign and combat logs/);
  assert.match(campaignScreen, /setShowQuickTools\(false\)/);
});
