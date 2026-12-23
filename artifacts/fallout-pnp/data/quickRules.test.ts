import test from 'node:test';
import assert from 'node:assert/strict';

import { QUICK_RULES, type QuickRule } from './quickRules.ts';
import {
  manualPdfPageFromPrintedPage,
  manualPdfUrl,
  resolveManualPrintedPage,
} from './manualPdf.ts';
import {
  allQuickRules,
  countQuickRuleResults,
  highlightManualSearchText,
  QUICK_RULE_SECTIONS,
  type QuickRuleSection,
  searchQuickRuleSections,
} from './manualRuleSections.ts';

const searchFixtureRule = (id: string, title: string): QuickRule => ({
  id,
  title,
  preview: '',
  keywords: [],
  details: [],
  manualPages: 'p. 1',
  manualPageNumber: 1,
  manualPdfPageNumber: 2,
});

test('manual reference follows the manual parts and major chapter hierarchy', () => {
  assert.deepEqual(QUICK_RULE_SECTIONS.map(section => section.title), [
    'Part I — Introduction',
    'Part II — Character Creation',
    'Part III — The Game',
    'Part V — A Fallout Bestiary',
    'Part VI — Arms, Armor, Equipment, and Vehicles',
  ]);

  const gameSubsections = QUICK_RULE_SECTIONS.find(section => section.id === 'the-game')?.subsections ?? [];
  for (const expected of [
    'Before Combat',
    'Combat — Begins, Sequence, and Action',
    'Combat — Attacking and To-Hit',
    'Combat — Damage and Criticals',
    'Combat — Continuing and Ending Combat',
    'Vehicle Combat and Mechanics',
    'Damage and Death',
    'Life in the Wastes',
    'The Art of the Thief',
    'Advancement and Perks',
  ]) {
    assert.ok(gameSubsections.some(child => child.title === expected), `Part III includes ${expected}`);
  }
});

test('vehicle Pilot reference includes the selectable terrain modifiers and rocky-ground exception', () => {
  const vehicleRules = QUICK_RULE_SECTIONS
    .find(section => section.id === 'the-game')
    ?.subsections.find(child => child.id === 'vehicle-combat')?.rules ?? [];
  const pilotRule = vehicleRules.find(item => item.id === 'vehicle-combat-rules');
  assert.ok(pilotRule);
  const terrainTable = pilotRule.tables?.find(table => table.title === 'Pilot terrain modifiers');
  assert.ok(terrainTable);
  assert.ok(terrainTable.rows.some(row => row.label === 'Rockiest ground (GM ruling)' && row.values.includes('-30%')));
  assert.ok(pilotRule.details.some(detail => /GM ruling/.test(detail) && /Antigrav Plates/.test(detail)));
});

test('all reference topics have unique IDs, details, and printed-page citations', () => {
  const rules = allQuickRules();
  assert.ok(rules.length >= 35, `expected broad rules coverage, got ${rules.length} topics`);
  assert.equal(new Set(rules.map(item => item.id)).size, rules.length, 'rule IDs are unique');
  assert.equal(
    new Set(QUICK_RULE_SECTIONS.map(section => section.id)).size,
    QUICK_RULE_SECTIONS.length,
    'section IDs are unique',
  );
  for (const section of QUICK_RULE_SECTIONS) {
    assert.match(section.manualPages, /\bp{1,2}\.\s*\d+/i, `${section.title} has a page span`);
    for (const child of section.subsections) {
      assert.ok(child.rules.length > 0, `${child.title} has at least one rule entry`);
      for (const item of child.rules) {
        assert.ok(item.details.length > 0, `${item.title} has explanation text`);
        assert.match(item.manualPages, /\bp{1,2}\.\s*\d+/i, `${item.title} has a printed page reference`);
        assert.ok(Number.isInteger(item.manualPageNumber), `${item.title} has one exact printed-page anchor`);
        assert.ok(item.manualPageNumber >= 1 && item.manualPageNumber <= 156, `${item.title} has a printed page in the PDF`);
        assert.ok(Number.isInteger(item.manualPdfPageNumber), `${item.title} has one exact PDF-page anchor`);
        assert.equal(
          manualPdfPageFromPrintedPage(item.manualPageNumber),
          item.manualPdfPageNumber,
          `${item.title} links to the matching physical PDF page`,
        );
      }
    }
  }
});

test('the expanded reference keeps all existing combat topics', () => {
  const newIds = new Set(allQuickRules().map(item => item.id));
  for (const item of QUICK_RULES) {
    assert.ok(newIds.has(item.id), `existing quick rule ${item.title} remains available`);
  }
});

test('manual index terms for rules and tables are discoverable through search', () => {
  const indexedTerms = [
    'acid damage', 'advancement', 'ammo loading', 'armor condition', 'armor equipping',
    'armor wearing', 'attacking', 'bartering', 'bestiary', 'blindness', 'burst mode',
    'streamlined burst mode', 'carrying objects', 'combat', 'changing positions',
    'chems withdrawal', 'cover modifiers', 'crashing', 'crippled limbs',
    'critical failure', 'critical hits', 'damage formula', 'non-conventional weapons',
    'death', 'deathclaw race', 'defending', 'double-shot weapons', 'dog race',
    'doors', 'explosives', 'fire damage', 'gas damage', 'ghoul race', 'healing',
    'healing in combat', 'human race', 'karma', 'karmic perks', 'knockdown',
    'laying mines', 'light modifiers', 'mines', 'movement in combat', 'pilot roll',
    'planting items', 'poison damage', 'radiation damage', 'random encounters',
    'range modifiers', 'rate of fire', 'reading books', 'repairing armor',
    'repairing weapons', 'robot healing', 'sequence', 'skill progression',
    'skill list', 'skills in combat', 'sneaking', 'stealing', 'swimming',
    'super-mutant race', 'tag skills', 'campaign time advancement',
  ];
  for (const term of indexedTerms) {
    assert.ok(
      searchQuickRuleSections(term).length > 0,
      `manual index term "${term}" should find a reference entry`,
    );
  }
});

test('search returns matching nested entries so results are visible under collapsed parents', () => {
  const armor = searchQuickRuleSections('armor condition');
  assert.ok(armor.some(result =>
    result.section.id === 'the-game' &&
    result.subsections.some(child =>
      child.rules.some(item => item.id === 'armor-condition-rule'),
    ),
  ));

  const crit = searchQuickRuleSections('critical hits 1d10');
  const critSection = crit.find(result => result.section.id === 'the-game');
  assert.ok(critSection?.subsections.some(child =>
    child.rules.some(item => item.id === 'criticals'),
  ));

  const ammo = searchQuickRuleSections('AP ammo');
  assert.ok(ammo.some(result => result.section.id === 'equipment-catalog'));
  assert.ok(countQuickRuleResults(ammo) >= 1);
  assert.equal(searchQuickRuleSections('zqvxnotaword').length, 0);
});

test('multiword manual search includes any matching word and filters unrelated rule entries', () => {
  const sections: QuickRuleSection[] = [{
    id: 'test-section',
    title: 'Radiation rules',
    manualPages: 'p. 1',
    description: 'A guide to the rules.',
    subsections: [
      {
        id: 'radiation-subsection',
        title: 'Radiation',
        manualPages: 'p. 2',
        keywords: [],
        rules: [
          searchFixtureRule('radiation-rule', 'Radiation resistance'),
          searchFixtureRule('unrelated-sibling', 'Armor repair'),
        ],
      },
      {
        id: 'weapons-subsection',
        title: 'Weapons',
        manualPages: 'p. 3',
        keywords: [],
        rules: [
          searchFixtureRule('plasma-rule', 'Plasma weapon'),
          searchFixtureRule('unrelated-weapon-sibling', 'Armor repair'),
        ],
      },
    ],
  }];

  const results = searchQuickRuleSections('radiation plasma', sections);
  const entries = results.flatMap(result => result.subsections.flatMap(child => child.rules));
  assert.deepEqual(entries.map(item => item.id), ['radiation-rule', 'plasma-rule']);
});

test('manual search highlighting marks each matching word and preserves surrounding text', () => {
  assert.deepEqual(
    highlightManualSearchText('Armor class reduces fire damage.', 'armor fire'),
    [
      { text: 'Armor', highlighted: true },
      { text: ' class reduces ', highlighted: false },
      { text: 'fire', highlighted: true },
      { text: ' damage.', highlighted: false },
    ],
  );
});

test('manual search recognizes the currently translated text as well as the English source', () => {
  const sections: QuickRuleSection[] = [{
    id: 'localized-section',
    title: 'Character rules',
    manualPages: 'p. 1',
    description: 'Character guide',
    subsections: [{
      id: 'localized-subsection',
      title: 'Radiation',
      manualPages: 'p. 2',
      keywords: [],
      rules: [searchFixtureRule('radiation-rule', 'Radiation resistance')],
    }],
  }];
  const translate = (value: string) => value === 'Radiation resistance'
    ? 'Resistencia a radiación'
    : value;

  const results = searchQuickRuleSections('radiación', sections, translate);
  assert.deepEqual(
    results.flatMap(result => result.subsections.flatMap(child => child.rules.map(item => item.id))),
    ['radiation-rule'],
  );
});

test('core manual tables retain the key rows and values', () => {
  const rules = allQuickRules();
  const tables = rules.flatMap(item => item.tables ?? []);
  const byTitle = (title: string) => tables.find(item => item.title === title);

  assert.equal(byTitle('Secondary statistic rules')?.rows.length, 10);
  assert.equal(byTitle('Starting skill formulas')?.rows.length, 19);
  assert.equal(byTitle('Armor condition modifier')?.rows.length, 11);
  assert.equal(byTitle('To-hit light modifiers')?.rows.length, 13);
  assert.equal(byTitle('Radiation poisoning thresholds')?.rows.length, 6);
  assert.equal(byTitle('XP required by level')?.rows.length, 22);
  assert.equal(byTitle('Skill-point cost per 1 percentage point')?.rows.length, 6);
  assert.equal(byTitle('Special unarmed techniques (manual pp. 19–20)')?.rows.length, 12);

  const armorRows = byTitle('Armor condition modifier')?.rows ?? [];
  assert.deepEqual(armorRows.slice(0, 5).map(row => row.values[0]), [
    'None', 'None', 'None', 'None', '5%',
  ]);
  assert.equal(armorRows.at(-1)?.values[0], '60%');
});

test('catalog topics remain useful app references without adding lore-only sections', () => {
  assert.ok(searchQuickRuleSections('Bestiary creature catalog').some(result =>
    result.section.id === 'bestiary',
  ));
  assert.ok(searchQuickRuleSections('equipment vehicle catalog').some(result =>
    result.section.id === 'equipment-catalog',
  ));
  assert.equal(searchQuickRuleSections('common things and places to visit').some(result =>
    result.section.id === 'universe-guide',
  ), false);
  assert.equal(searchQuickRuleSections('appendix sample adventure').some(result =>
    result.section.id === 'appendices',
  ), false);
});

test('manual links use printed page numbers but target the PDF viewer page index', () => {
  assert.equal(resolveManualPrintedPage('pp. 18, 33–34, 54'), 18);
  assert.equal(resolveManualPrintedPage('pp. 18, 33–34, 54', 33), 33);
  assert.equal(manualPdfPageFromPrintedPage(1), 2);
  assert.equal(
    manualPdfUrl(41, 'https://example.test'),
    'https://example.test/manual/fallout-pnp-2.0.pdf#page=42',
  );
  assert.throws(() => manualPdfPageFromPrintedPage(0), RangeError);
});

test('radiation and damage quick rules match campaign automation and armor resolution', () => {
  const rules = allQuickRules();
  const radiation = rules.find(item => item.id === 'radiation-rules');
  const radiationThresholds = rules.flatMap(item => item.tables ?? [])
    .find(item => item.title === 'Radiation poisoning thresholds');
  const damage = rules.find(item => item.id === 'damage');
  const campaignTime = rules.find(item => item.id === 'campaign-time-automation');

  assert.ok(radiation?.details.some(detail => /five minutes/.test(detail)));
  assert.ok(radiation?.details.some(detail => /persistent until treatment/.test(detail)));
  assert.ok(radiationThresholds?.rows.find(row => row.label === '1000 rads')?.values[0].includes('5 minutes'));
  assert.ok(damage?.details.some(detail => /round\(\(damage − DT\)/.test(detail)));
  assert.ok(damage?.details.some(detail => /nearest whole HP/.test(detail)));
  assert.ok(campaignTime?.details.some(detail => /do not advance it automatically/.test(detail)));
});
