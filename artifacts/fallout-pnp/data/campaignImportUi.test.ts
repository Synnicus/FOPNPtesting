import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const campaignTabSource = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url), 'utf8');
const campaignLibrarySource = readFileSync(new URL('../components/CampaignLibraryModal.tsx', import.meta.url), 'utf8');
const localizedTextSource = readFileSync(new URL('../components/LocalizedText.tsx', import.meta.url), 'utf8');

function sourceBetween(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `source contains ${start}`);
  assert.notEqual(endIndex, -1, `source contains ${end} after ${start}`);
  return source.slice(startIndex, endIndex);
}

test('campaign import explanations reach localized status messages in both screens', () => {
  const tabImport = sourceBetween(
    campaignTabSource,
    'const importCampaignJson = async',
    'const importIndividualJson = async',
  );
  const tabFileImport = sourceBetween(
    campaignTabSource,
    'const importJsonFile = async',
    'const handleImportFile = async',
  );
  const savedCampaignLoad = sourceBetween(
    campaignLibrarySource,
    'const loadCampaign =',
    'const title =',
  );

  assert.match(tabImport, /if \(!result\.ok\)\s*\{\s*showStatus\('error', result\.message\)/,
    'the campaign tab preserves the importer’s specific rejection or save-failure explanation');
  assert.match(tabFileImport, /const error = campaign\.error\.includes\('individual asset file'\)\s*\? individual\.error\s*:\s*campaign\.error;\s*showStatus\('error', error\)/,
    'campaign-file parsing errors are not replaced with a generic message');
  assert.match(savedCampaignLoad, /if \(!validated\.ok\)\s*\{\s*setStatus\(validated\.error\)/,
    'saved-campaign parsing errors are preserved');
  assert.match(savedCampaignLoad, /if \(!imported\.ok\)\s*\{\s*setStatus\(imported\.message\)/,
    'saved-campaign load preserves the importer’s specific rejection or save-failure explanation');

  assert.match(campaignTabSource, /<Text[^>]*>\s*\{status\.message\}\s*<\/Text>/,
    'campaign-tab status is rendered through its localized Text component');
  assert.match(campaignLibrarySource, /<Text[^>]*>\s*\{status\}\s*<\/Text>/,
    'campaign-library status is rendered through its localized Text component');
  assert.match(localizedTextSource, /function LocalizedText[\s\S]*?translateChildren\(children, locale\)/,
    'the shared Text component translates dynamic status content');
});
