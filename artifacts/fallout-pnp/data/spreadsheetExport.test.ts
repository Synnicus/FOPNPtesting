import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync } from 'fflate';
import {
  createCampaignSpreadsheetFiles,
  createSpreadsheetArchive,
  createSpreadsheetCsv,
  type CampaignSpreadsheetCatalogs,
} from './spreadsheetExport.ts';

test('CSV uses RFC-4180 escaping, CRLF records, Unicode, and omits embedded portrait data', () => {
  const csv = createSpreadsheetCsv([
    {
      source: 'Campaign custom',
      id: 'custom-1',
      name: 'Scrap, "Special"\nRifle',
      tags: ['custom', 'energy'],
      portraitDataUri: 'data:image/png;base64,private-payload',
      notes: '=HYPERLINK("https://bad.example","click")',
    },
    { source: 'Built-in Manual', id: 'stock-1', name: 'Épée' },
  ]);

  assert.match(csv, /^Source,id,name,/);
  assert.ok(csv.includes('\r\n'));
  assert.ok(csv.includes('"Scrap, ""Special""\nRifle"'));
  assert.ok(csv.includes('"[""custom"",""energy""]"'));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes('Épée'));
  assert.equal(csv.includes('private-payload'), false);
});

test('campaign exports contain seven categorized CSV files and Download All ZIPs them together', () => {
  const catalogs: CampaignSpreadsheetCatalogs = {
    weapons: [
      { source: 'Built-in Manual', id: 'pistol', name: '10mm Pistol', damageDieCount: 1 },
      { source: 'Campaign custom', id: 'custom-pistol', name: 'Reinforced Pistol', damageDieCount: 2 },
    ],
    armor: [{ source: 'Built-in Manual', id: 'leather', name: 'Leather Armor', dtNormal: 2 }],
    ammunition: [{ source: 'Campaign custom', id: 'custom-round', name: 'Ranger Round', volume: 20 }],
    chemsAndConsumables: [{ source: 'Built-in Manual', id: 'jet', name: 'Jet', stages: [{ label: 'Immediate' }] }],
    perksAndTraits: [{ source: 'Campaign custom', id: 'custom-perk', name: 'Wasteland Scout', effects: [{ kind: 'skill' }] }],
    bestiaryAndNpcs: [{ source: 'Campaign NPC', id: 'npc-1', name: 'Marauder' }],
    vehicles: [{ source: 'Campaign custom', id: 'truck', name: 'Armored Truck', systems: [{ id: 'engine' }] }],
  };
  const files = createCampaignSpreadsheetFiles(catalogs);

  assert.equal(files.length, 7);
  assert.deepEqual(files.map(file => file.filename), [
    'weapons.csv',
    'armor.csv',
    'ammunition.csv',
    'chems-consumables.csv',
    'perks-traits.csv',
    'bestiary-npcs.csv',
    'vehicles.csv',
  ]);
  assert.equal(files[0].rowCount, 2);
  assert.ok(files[0].csv.includes('10mm Pistol'));
  assert.ok(files[0].csv.includes('Reinforced Pistol'));

  const archive = unzipSync(createSpreadsheetArchive(files));
  assert.deepEqual(Object.keys(archive).sort(), files.map(file => file.filename).sort());
  const decodedWeapons = new TextDecoder().decode(archive['weapons.csv']);
  assert.ok(decodedWeapons.includes('Built-in Manual'));
  assert.ok(decodedWeapons.includes('Campaign custom'));
  assert.ok(decodedWeapons.includes('Reinforced Pistol'));
  assert.ok(new TextDecoder().decode(archive['vehicles.csv']).includes('Armored Truck'));
});
