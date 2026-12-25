import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { URL } from 'node:url';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as ts from 'typescript';
import { BUILT_IN_RULE_TAGS } from './customRules.ts';
import { APP_TOUR_TOPICS } from './appTour.ts';

const localeIds = [
  'fr', 'it', 'de', 'es-ES', 'es-MX', 'ja', 'pl', 'pt-BR', 'ru', 'zh-Hans', 'zh-Hant',
];
const localeDirectory = new URL('./locales/', import.meta.url);
const localizationSource = readFileSync(new URL('./localization.ts', import.meta.url), 'utf8');
const appTourTranslationData = JSON.parse(
  readFileSync(new URL('app-tour.json', localeDirectory), 'utf8'),
) as { keys: string[] } & Record<string, string[]>;
const combatVisualizer3dTranslationData = JSON.parse(
  readFileSync(new URL('combat-visualizer-3d.json', localeDirectory), 'utf8'),
) as { keys: string[] } & Record<string, string[]>;
const obstacleLibraryEditorTranslationData = JSON.parse(
  readFileSync(new URL('obstacle-library-editor.json', localeDirectory), 'utf8'),
) as { keys: string[] } & Record<string, string[]>;
const combatVisualizer3dRenderedSource = [
  readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/BoardArtworkManagerModal.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/ModelColorPicker.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/modelAssetPicker.ts', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/tactical/SettingsPanel.tsx', import.meta.url), 'utf8'),
].join('\n');
const appTourSourceFiles = [
  '../data/appTour.ts',
  '../components/AboutThisAppModal.tsx',
  '../components/AppTourOverlay.tsx',
  '../app/index.tsx',
];
const appTourRenderedSource = appTourSourceFiles
  .map(path => readFileSync(new URL(path, import.meta.url), 'utf8'))
  .join('\n');
const localizedAppTourUpdates = [
  'START HERE: CAMPAIGN & TABS',
  'Continue returns to the active campaign and opens its Combat tab.',
  'New Campaign starts a blank campaign. Confirming it replaces the currently loaded campaign.',
  'Enter a campaign name, or keep My Campaign. Then confirm to start the new campaign.',
  'Confirm only when you are ready to replace the current campaign. After it opens, the tour will guide you through every tab.',
  'Load Campaign opens your saved campaign library. Choose a saved campaign there to load it.',
  'Choose a saved campaign to load it. If the library is empty, return and start a new campaign.',
  'Options contains app settings and optional gameplay rules.',
  'About This App has credits and a way to start this tutorial. Use the flag to change the interface language.',
  'The flag selector changes the interface language. Campaign data and device settings stay separate.',
  'Choose Continue, Load Campaign, or New Campaign. After a campaign opens, the tour will guide you through every tab.',
  'Combat is where you choose attackers, defenders, weapon modes, and resolve attacks. The initiative tracker manages turns and action points.',
  'The Characters tab holds player characters, NPCs, and vehicles. Open a character to edit its stats, inventory, conditions, and reputation.',
  'The Bestiary is the catalog for built-in and custom NPCs. Search, inspect an entry, then spawn it into the campaign.',
  'Equipment organizes weapons, armor, ammunition, consumables, traps, tools, and vehicles, including campaign-made assets.',
  'Campaign contains saving and export tools, campaign assets, configurable loot and encounter tables, maps, rules, and options.',
  'BEFORE THIS COMBAT TOUR',
  'This section is complete. Continue to the next tutorial or return to all tutorials.',
];
const uiSupplemental = JSON.parse(
  readFileSync(new URL('ui-supplemental.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const customRulesTranslations = JSON.parse(
  readFileSync(new URL('custom-rules.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const customEditorsTranslations = JSON.parse(
  readFileSync(new URL('custom-editors.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const equipmentTagTranslations = JSON.parse(
  readFileSync(new URL('equipment-tags.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const catalogImagesTranslations = JSON.parse(
  readFileSync(new URL('catalog-images.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const consumablesTranslations = JSON.parse(
  readFileSync(new URL('consumables-ui.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const campaignToolChestTranslationData = JSON.parse(
  readFileSync(new URL('campaign-tool-chest.json', localeDirectory), 'utf8'),
) as { keys: string[] } & Record<string, string[]>;
const radioStationsTranslations = JSON.parse(
  readFileSync(new URL('radio-stations.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const ammoDeleteTranslations = JSON.parse(
  readFileSync(new URL('ammo-delete.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const customChemDeleteTranslations = JSON.parse(
  readFileSync(new URL('custom-chem-delete.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const radioStationsRenderedSource = [
  readFileSync(new URL('../components/RadioStationsModal.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/CampaignOptionsModal.tsx', import.meta.url), 'utf8'),
].join('\n');
const campaignToolChestRenderedSource = [
  readFileSync(new URL('../components/CampaignToolsPanel.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL('../components/CampaignMapEditorModal.tsx', import.meta.url), 'utf8'),
  readFileSync(new URL("../app/(tabs)/campaign.tsx", import.meta.url), 'utf8'),
].join('\n');
const factionReputationTranslations = JSON.parse(
  readFileSync(new URL('faction-reputation.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const factionReputationHelpTranslations = JSON.parse(
  readFileSync(new URL('faction-reputation-help.json', localeDirectory), 'utf8'),
) as Record<string, Record<string, string>>;
const localizationFilePath = fileURLToPath(new URL('./localization.ts', import.meta.url));
const nodeModule = createRequire(import.meta.url)('node:module') as any;
const localizationRuntime = new nodeModule.Module(localizationFilePath);
localizationRuntime.filename = localizationFilePath;
localizationRuntime.paths = nodeModule.Module._nodeModulePaths(dirname(localizationFilePath));
localizationRuntime._compile(ts.transpileModule(localizationSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
  fileName: localizationFilePath,
}).outputText, localizationFilePath);
const runtimeTranslateText = localizationRuntime.exports.translateText as (
  value: string,
  locale: string,
) => string;
const runtimeAppLanguages = localizationRuntime.exports.APP_LANGUAGES as Array<{ locale: string }>;
const statusCleanupTranslationSource = localizationSource.slice(
  localizationSource.indexOf('const statusCleanupLabels:'),
  localizationSource.indexOf('function translateStatusCleanupLabel'),
);

function getStatusCleanupLocaleBlock(locale: string): string {
  const escapedLocale = locale.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const localeMatch = statusCleanupTranslationSource.match(new RegExp(
    `(?:^|\\n)  (?:'${escapedLocale}'|${escapedLocale}): \\{([\\s\\S]*?)(?=\\n  (?:'[^']+'|[a-z-]+): \\{|\\n\\};)`,
  ));
  assert.ok(localeMatch, `${locale} has status-cleanup translations`);
  return localeMatch[1];
}

test('every supported non-English locale bundles app UI and built-in content translations', () => {
  const requiredStrings = [
    'CAMPAIGN OPTIONS',
    'Search the Fallout PnP manual',
  ];

  for (const locale of localeIds) {
    const translations = JSON.parse(
      readFileSync(new URL(`${locale}.json`, localeDirectory), 'utf8'),
    ) as Record<string, string>;
    assert.ok(Object.keys(translations).length >= 1600, `${locale} has the full string catalog`);

    for (const source of requiredStrings) {
      assert.ok(translations[source]?.trim(), `${locale} includes “${source}”`);
      assert.notEqual(translations[source], source, `${locale} translates “${source}”`);
    }
  }
});

test('every built-in equipment tag has a localized label in every supported language', () => {
  for (const locale of localeIds) {
    const translations = equipmentTagTranslations[locale] ?? {};

    for (const { label } of BUILT_IN_RULE_TAGS) {
      assert.ok(translations[label]?.trim(), `${locale} translates built-in equipment tag “${label}”`);
      assert.notEqual(translations[label], label, `${locale} does not show English for equipment tag “${label}”`);
      const displayedLabel = runtimeTranslateText(label, locale);
      assert.ok(displayedLabel.trim(), `${locale} displays a localized equipment tag label “${label}”`);
      assert.notEqual(displayedLabel, label, `${locale} does not display English for equipment tag “${label}”`);
    }
  }
});

test('dynamic translations preserve every interpolation token', () => {
  const tokenPattern = /\{\d+\}/g;
  for (const locale of localeIds) {
    const patterns = JSON.parse(
      readFileSync(new URL(`patterns-${locale}.json`, localeDirectory), 'utf8'),
    ) as Record<string, string>;
    assert.ok(Object.keys(patterns).length >= 200, `${locale} includes dynamic text patterns`);

    for (const [source, translated] of Object.entries(patterns)) {
      assert.deepEqual(
        [...source.matchAll(tokenPattern)].map(match => match[0]).sort(),
        [...translated.matchAll(tokenPattern)].map(match => match[0]).sort(),
        `${locale} preserves placeholders in “${source}”`,
      );
    }
  }
});

test('obstacle library preview, support controls, footprint, and errors are translated in every supported locale', () => {
  for (const locale of localeIds) {
    const values = obstacleLibraryEditorTranslationData[locale];
    assert.ok(values, `${locale} has obstacle-library editor translations`);
    assert.equal(values.length, obstacleLibraryEditorTranslationData.keys.length, `${locale} has a value for every obstacle UI string`);

    for (const [index, source] of obstacleLibraryEditorTranslationData.keys.entries()) {
      const translated = values[index];
      assert.ok(translated.trim(), `${locale} translates “${source}”`);
      assert.notEqual(translated, source, `${locale} does not leave “${source}” in English`);

      const sourceTokens = [...source.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
      const translatedTokens = [...translated.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
      assert.deepEqual(translatedTokens, sourceTokens, `${locale} preserves placeholders in “${source}”`);

      const sample = source.replace(/\{0\}/g, '3').replace(/\{1\}/g, '2').replace(/\{2\}/g, '4');
      const expected = translated.replace(/\{0\}/g, '3').replace(/\{1\}/g, '2').replace(/\{2\}/g, '4');
      assert.equal(runtimeTranslateText(sample, locale), expected, `${locale} renders “${source}” through the shared localization layer`);
    }
  }
});

test('nested interface actions and prompts are translated in every locale', () => {
  const requiredUiSources = [
    'ROLL FOR ATTACK',
    'BACK TO TOP',
    'PREPARING CAMPAIGN…',
    'LOAD JSON FILE',
    'EDIT CHARACTER',
    'Save changes before leaving?',
    'You have unsaved character changes. Save them before leaving?',
    'SAVE CHANGES',
    'DISCARD CHANGES',
    'KEEP EDITING',
    'A character name is required before it can be saved.',
    'Close character editor',
    'Save changes',
    'Discard changes',
    'Keep editing',
    'ADD SKILL',
    'APPLY RESISTANCE',
    'REFUND PERK?',
    'Enter a positive or negative  number. Add an explanation. The total is Limited to −1000 to +1000.',
    'EDIT ENTRY',
    'REMOVE ENTRY',
    'EDIT PRE-MADE NPC',
    'Edit built-in NPC?',
    'Editing this built-in NPC will override its default data. You can restore the default roster in Campaign Options.',
    'Remove built-in NPC?',
    'This hides the NPC from the Bestiary. You can restore the default roster in Campaign Options.',
    'Restore default Bestiary?',
    'This restores the current built-in NPC roster and removes its edits and removals. Custom NPCs and catalog photos are kept.',
    'Restore built-in NPCs hidden or edited in the Bestiary. Custom NPCs and catalog photos are kept.',
    'RESTORE DEFAULT BESTIARY',
    'AOE ATTACK',
    'Heal Character?',
    'Restore {0} to full HP and clear unconsciousness?',
    'Store Character?',
    'Find {0} in the storage chest below.',
    'Return Character?',
    'Move {0} from the storage chest back to the active character list?',
    'Copy Character?',
    'Create a copy of {0} with the same stats and equipment?',
    'Move Character Up?',
    'Move {0} one position up in the list?',
    'Move Character Down?',
    'Move {0} one position down in the list?',
    'Delete Character?',
    'Permanently remove {0} from the campaign? This cannot be undone.',
    'SELECT ATTACKER',
    'SELECT DEFENDER',
    'ROLL & APPLY',
    'REPAIR ARMOR',
    'REPAIR WEAPON (-2 BOXES)',
    'Swipe or drag horizontally, or use the arrow buttons to see more tabs.',
    'CUSTOM WEAPON MODS',
    'WEAPON TAGS',
    'ELIGIBLE WEAPON TAGS',
    'SELECT WEAPON TAGS',
    'SELECT ARMOR TAGS',
    'SEARCH TAGS',
    'CLEAR SEARCH',
    'NO TAGS FOUND',
    '+ CUSTOM WEAPON TAG',
    '+ CUSTOM ARMOR TAG',
    'CANCEL',
    'All',
    'Custom',
    'ADD TAG',
    '+ CUSTOM MOD',
    '+ CUSTOM PERK',
    'Create direct weapon adjustments or description-only modifications.',
    'Create perks with automatic effects or roleplay-only descriptions. Conditions are checked when the perk applies.',
    'Natural Attack',
    'Mines & Traps',
    'Battle Rifle',
    'Carbine',
    'Grenade Launcher',
    'Missile/Rocket Launcher',
    'Mortar',
    'Cannon',
    'Flamethrower',
    'Bow',
    'Crossbow',
    'Blowgun',
    'Sling',
    'Grenade',
    'Mine',
    'Trap',
    'Armor',
    'Body Armor',
    'Leather Armor',
    'Metal Armor',
    'Chitin Armor',
    'Environmental Armor',
    'Clothing',
    'Pistol',
    'Revolver',
    'Shotgun',
    'Submachine Gun',
    'Rifle',
    'Single-shot Rifle',
    'Assault Rifle',
    'Sniper Rifle',
    'Launcher',
    'Heavy Weapon',
    'Energy Pistol',
    'Energy Rifle',
    'Burst-capable',
    'Explosive',
    'Helmet',
  ];

  for (const locale of localeIds) {
    const translations = JSON.parse(
      readFileSync(new URL(`${locale}.json`, localeDirectory), 'utf8'),
    ) as Record<string, string>;
    const supplemental = {
      ...(uiSupplemental[locale] ?? {}),
      ...(customRulesTranslations[locale] ?? {}),
      ...(customEditorsTranslations[locale] ?? {}),
      ...(equipmentTagTranslations[locale] ?? {}),
      ...(catalogImagesTranslations[locale] ?? {}),
      ...(consumablesTranslations[locale] ?? {}),
    };
    assert.ok(Object.keys(supplemental).length > 350, `${locale} includes supplemental interface translations`);

    for (const source of requiredUiSources) {
      const translated = supplemental[source] ?? translations[source];
      assert.ok(translated?.trim(), `${locale} translates nested interface text “${source}”`);
      assert.notEqual(translated, source, `${locale} does not show English for “${source}”`);
    }

    for (const [source, translated] of Object.entries(supplemental)) {
      assert.ok(translated.trim(), `${locale} has a non-empty supplemental translation for “${source}”`);
      assert.notEqual(translated, source, `${locale} does not leave supplemental text in English: “${source}”`);
      assert.deepEqual(
        [...source.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
        [...translated.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
        `${locale} preserves placeholders in “${source}”`,
      );
    }
  }
});

test('consumable catalog and custom editor text is translated in every locale', () => {
  const required = [
    'CONSUMABLES',
    'CUSTOM CONSUMABLE',
    'EDIT CUSTOM CONSUMABLE',
    'CREATE CUSTOM CONSUMABLE',
    'Consumable name*',
    'Enter a valid name, category, caps value, description, and effect notes.',
    'A built-in consumable already uses this name.',
    'A consumable with this name already exists.',
    'A consumable with this id already exists.',
    'CHEM',
    'MEDICAL',
    'FOOD',
    'DRINK',
    'OTHER',
    'VALUE (CAPS)',
    'NO LISTED VALUE',
    'Description (optional)',
    'Effects / use notes (optional)',
    'Custom effect notes are descriptive for now; they do not automatically change character stats or combat.',
    'Close consumable editor',
    'CREATE CONSUMABLE',
    'Consumable filters',
    'Built-in chems and alcohol, plus campaign-specific consumables. Custom effect notes are reference-only.',
    'Copy {0} as a custom consumable',
    'Edit {0}',
    'Delete {0}',
  ];

  for (const locale of localeIds) {
    const translations = consumablesTranslations[locale];
    assert.ok(translations, `${locale} has consumable translations`);
    for (const source of required) {
      assert.ok(translations[source]?.trim(), `${locale} translates “${source}”`);
      assert.notEqual(translations[source], source, `${locale} does not display English for “${source}”`);
    }
  }
});

test('Campaign Tool Chest headings, controls, prompts, and placeholders are translated in every locale', () => {
  assert.equal(new Set(campaignToolChestTranslationData.keys).size, campaignToolChestTranslationData.keys.length);
  const untranslatedByDesign = new Set(['table', 'tables', 'JSON']);
  for (const locale of localeIds) {
    const values = campaignToolChestTranslationData[locale];
    assert.ok(values, `${locale} has Campaign Tool Chest translations`);
    assert.equal(values.length, campaignToolChestTranslationData.keys.length, `${locale} has one value per Tool Chest phrase`);

    campaignToolChestTranslationData.keys.forEach((source, index) => {
      const translated = values[index];
      assert.ok(translated?.trim(), `${locale} translates “${source}”`);
      if (!untranslatedByDesign.has(source)) {
        assert.notEqual(translated, source, `${locale} does not show English for “${source}”`);
      }
      assert.deepEqual(
        [...source.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
        [...translated.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
        `${locale} preserves placeholders in “${source}”`,
      );

      const hasPlaceholders = /\{\d+\}/.test(source);
      if (!hasPlaceholders) {
        // Retain runtime coverage for archived phrases, including the retired party UI.
        assert.equal(runtimeTranslateText(source, locale), translated, `${locale} resolves “${source}” at runtime`);
        return;
      }

      const sampleSource = source.replace('{0}', 'Sample').replace('{1}', '3');
      const expected = translated.replace('{0}', 'Sample').replace('{1}', '3');
      assert.equal(runtimeTranslateText(sampleSource, locale), expected, `${locale} resolves “${source}” with values`);
    });
  }
});

test('Campaign Tool Chest keeps long localized labels and hints readable on narrow screens', () => {
  const panelStart = campaignToolChestRenderedSource.indexOf('export default function CampaignToolsPanel');
  const sectionStart = campaignToolChestRenderedSource.indexOf('const renderTableSection', panelStart);
  const workspaceStart = campaignToolChestRenderedSource.indexOf('const renderTableWorkspace', sectionStart);
  const sectionSource = campaignToolChestRenderedSource.slice(sectionStart, workspaceStart);

  assert.ok(panelStart >= 0, 'Campaign Tool Chest panel source is available');
  assert.match(campaignToolChestRenderedSource, /minHeight: 44/, 'buttons retain a comfortable tap target');
  assert.match(campaignToolChestRenderedSource, /flexShrink: 1/, 'button labels can wrap instead of clipping');
  assert.match(campaignToolChestRenderedSource, /windowWidth < 400/, 'map actions use a narrow-screen layout');
  assert.doesNotMatch(sectionSource, /numberOfLines/, 'translated category hints are not line-clamped');
});

test('faction reputation UI, threshold guide, and every automated title are translated in every locale', () => {
  const required = [
    'Karma & Reputation',
    'FACTION REPUTATION',
    'Track Fame and Infamy separately. Both use the same thresholds to determine the reputation title.',
    'Reputation threshold help',
    'Shows how Fame and Infamy points map to reputation tiers',
    'REPUTATION THRESHOLDS',
    'Fame and Infamy each use these point ranges. Their combined tiers determine the automated reputation title.',
    'FAME OR INFAMY POINTS',
    'TIER',
    'Fame and Infamy are measured separately. Use the resulting tiers together to look up the New Vegas-style reputation title.',
    'Close',
    'ADD A FACTION',
    'Add faction',
    'Faction name',
    'Enter a faction name.',
    'The faction tracker is full.',
    'A faction with that name is already being tracked.',
    'FACTION',
    'Current faction reputation',
    'FAME',
    'INFAMY',
    'AUTOMATED REPUTATION TITLE',
    'CUSTOM TITLE (OPTIONAL)',
    'Custom title, e.g. Paladin',
    'RECORD REPUTATION CHANGE',
    'Add Fame or Infamy points with an explanation. Negative changes reduce that total.',
    'Change, e.g. +5 or -2',
    'Why did reputation change?',
    'Enter a non-zero whole number and an explanation.',
    'No points in this category are available to remove.',
    'Some points were not applied because the total cannot go below zero.',
    'Record reputation change',
    'ADD TO REPUTATION LOG',
    'REPUTATION HISTORY',
    'No reputation changes recorded yet.',
    'Delete reputation entry',
    'Delete faction',
    'Delete this reputation entry? The total will be recalculated from remaining entries.',
    'Delete this faction and its entire reputation history? This cannot be undone.',
    'Current faction reputation',
    'No factions tracked yet. Add one above to begin recording Fame and Infamy.',
    'Neutral', 'Accepted', 'Liked', 'Idolized',
    'Shunned', 'Mixed', 'Smiling Troublemaker', 'Good-Natured Rascal',
    'Hated', 'Sneering Punk', 'Unpredictable', 'Dark Hero',
    'Vilified', 'Merciful Thug', 'Soft-Hearted Devil', 'Wild Child',
  ];

  for (const locale of localeIds) {
    const translations = {
      ...(factionReputationTranslations[locale] ?? {}),
      ...(factionReputationHelpTranslations[locale] ?? {}),
    };
    for (const source of required) {
      assert.ok(translations[source]?.trim(), `${locale} translates faction UI text “${source}”`);
      if (source !== 'Neutral') {
        assert.notEqual(translations[source], source, `${locale} does not show English for “${source}”`);
      }
    }
  }

  const tracker = readFileSync(new URL('../components/FactionReputationTracker.tsx', import.meta.url), 'utf8');
  assert.match(tracker, /testID="faction-threshold-help"/);
  assert.match(tracker, /testID="faction-threshold-help-modal"/);
  assert.doesNotMatch(tracker, /THRESHOLD PROFILE|faction-threshold-profile-picker/);
});

test('translated interface fallbacks override English identity entries and match dynamic prompts', () => {
  assert.equal(runtimeTranslateText('SPAWN', 'it'), 'GENERA');
  assert.equal(runtimeTranslateText('SPAWN', 'de'), 'ERSTELLEN');
  assert.equal(runtimeTranslateText('% Gas ·', 'ja'), '% ガス ·');
  assert.notEqual(runtimeTranslateText('ROLL FOR ATTACK', 'fr'), 'ROLL FOR ATTACK');
  assert.notEqual(runtimeTranslateText('Wild Child', 'fr'), 'Wild Child');
  assert.notEqual(runtimeTranslateText('FACTION REPUTATION', 'ja'), 'FACTION REPUTATION');
  for (const locale of Object.keys(uiSupplemental)) {
    assert.notEqual(runtimeTranslateText('Hardcore Radiation Penalties', locale), 'Hardcore Radiation Penalties', locale);
    assert.notEqual(runtimeTranslateText('5m Blast Radius for Explosive Ammo', locale), '5m Blast Radius for Explosive Ammo', locale);
    assert.notEqual(
      runtimeTranslateText(
        'House rule: built-in explosive ammo without a manual blast range gets one 5-meter zone, matching a standard mine. Turn this off to restore the original profiles; printed blast zones are unchanged.',
        locale,
      ),
      'House rule: built-in explosive ammo without a manual blast range gets one 5-meter zone, matching a standard mine. Turn this off to restore the original profiles; printed blast zones are unchanged.',
      locale,
    );
    assert.notEqual(runtimeTranslateText('CUSTOM ARMOR', locale), 'CUSTOM ARMOR', locale);
    assert.notEqual(runtimeTranslateText('CUSTOM AMMO', locale), 'CUSTOM AMMO', locale);
    assert.notEqual(runtimeTranslateText('Public Domain 1920s', locale), 'Public Domain 1920s', locale);
    for (const source of [
      'NOW PLAYING',
      'Previous track',
      'Next track',
      'Loading track…',
      'No track playing',
      'Unknown artist',
    ]) {
      assert.notEqual(runtimeTranslateText(source, locale), source, `${locale} translates ${source}`);
    }
  }
  assert.notEqual(
    runtimeTranslateText('Move Alex one position up in the list?', 'ja'),
    'Move Alex one position up in the list?',
  );
});

test('campaign import failure explanations are translated for every supported locale', () => {
  const messages = [
    'This file is not valid JSON.',
    'This file is missing required campaign data.',
    'This campaign file contains invalid data.',
    'Campaign could not be saved. Your current campaign was kept.',
    'This campaign file uses an unsupported format version.',
    'Choose a campaign export, not an individual asset file.',
    'This campaign export is incomplete or damaged.',
    'This campaign contains too much portrait data to import safely.',
    'Browser campaign storage is unavailable.',
    'Campaign library storage is full. Free up storage space and try again.',
    'Campaign could not be added to the library. Your saved campaigns were kept.',
  ];
  for (const locale of localeIds) {
    for (const message of messages) {
      assert.notEqual(
        runtimeTranslateText(message, locale),
        message,
        `${locale} translates campaign-library upload failure message “${message}”`,
      );
    }
  }
});

test('language setting copy is available for every locale without translating user-entered text', () => {
  const languageSettings = JSON.parse(
    readFileSync(new URL('language-settings.json', localeDirectory), 'utf8'),
  ) as Record<string, Record<string, string>>;

  for (const locale of localeIds) {
    assert.ok(languageSettings[locale]?.Language);
    assert.ok(languageSettings[locale]?.['Names and notes you enter stay in the language you wrote them.']);
    assert.ok(languageSettings[locale]?.['rank']);
    assert.ok(languageSettings[locale]?.['perk points']);
  }
});

test('healed injury marker is translated in every supported non-English locale', () => {
  const nonEnglishLocales = runtimeAppLanguages.filter(({ locale }) => locale !== 'en');
  assert.ok(nonEnglishLocales.length > 0, 'the app has supported non-English locales');

  for (const { locale } of nonEnglishLocales) {
    const translated = runtimeTranslateText('Healed', locale);
    assert.ok(translated.trim(), `${locale} has a non-empty healed-injury label`);
    assert.notEqual(translated, 'Healed', `${locale} does not fall back to the English healed-injury label`);
  }
});

test('open character injury cards receive locale changes without changing saved injury data', () => {
  const characterEditorSource = readFileSync(new URL("../app/(tabs)/characters.tsx", import.meta.url), 'utf8');
  const injuryCardStart = characterEditorSource.indexOf('const renderInjuryCard = (inj: Injury) => {');
  const injuryCardEnd = characterEditorSource.indexOf('const hasUnsavedChanges =', injuryCardStart);
  const injuryCard = characterEditorSource.slice(injuryCardStart, injuryCardEnd);

  assert.match(characterEditorSource, /const \{ locale \} = useLocalization\(\)/);
  assert.match(injuryCard, /<HealedInjuryMarker injury=\{inj\} locale=\{locale\} colors=\{colors\} \/>/);
  assert.match(characterEditorSource, /char\.injuries\.filter\(inj => !inj\.isActive\)\.map\(renderInjuryCard\)/);
  assert.doesNotMatch(injuryCard, /locale[\s\S]{0,100}(?:setChar|updateInjuryCause)/);
});

test('status-cleanup prompt text is translated for every supported non-English locale', () => {
  const promptText = [
    'Remove All Status Effects',
    'Also Heal Injuries?',
    'Should injuries such as broken limbs also be healed? Their entries will be kept but marked inactive.',
    'KEEP INJURIES',
    'HEAL INJURIES',
    'Are you sure?',
    'This clears temporary effects (poison, unconsciousness, drug effects, withdrawal, and ongoing hazards) from all active characters. Stored characters, HP, radiation, armor, and perk effects are unchanged.',
    'This clears temporary effects and marks all injuries inactive for all active characters. Stored characters, HP, radiation, armor, and perk effects are unchanged.',
    'CANCEL',
    'REMOVE ALL EFFECTS',
  ];

  for (const locale of localeIds) {
    const localeBlock = getStatusCleanupLocaleBlock(locale);
    for (const source of promptText) {
      const escapedSource = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const translation = localeBlock.match(new RegExp(`^\\s*'${escapedSource}': '([^']*)'`, 'm'));
      assert.ok(translation, `${locale} translates status-cleanup prompt text “${source}”`);
      assert.ok(translation[1].trim(), `${locale} has a non-empty translation for “${source}”`);
      assert.notEqual(translation[1], source, `${locale} does not show English for “${source}”`);
    }
  }
});

test('About and guided-tour copy is translated and wired for every supported locale', () => {
  assert.equal(new Set(appTourTranslationData.keys).size, appTourTranslationData.keys.length);
  for (const locale of localeIds) {
    const values = appTourTranslationData[locale];
    assert.ok(values, `${locale} has app-tour translations`);
    assert.equal(values.length, appTourTranslationData.keys.length, `${locale} has one value for each app-tour string`);
    appTourTranslationData.keys.forEach((source, index) => {
      if (!source.includes('{0}') && !source.includes('{1}')) {
        assert.ok(appTourRenderedSource.includes(source), `app-tour source contains “${source}”`);
      }
      const translated = values[index];
      assert.ok(translated?.trim(), `${locale} translates “${source}”`);
      assert.notEqual(translated, source, `${locale} does not show English for “${source}”`);
      const sample = source
        .replace('{0}', '2')
        .replace('{1}', '5');
      const runtimeValue = runtimeTranslateText(sample, locale);
      assert.notEqual(runtimeValue, sample, `${locale} resolves “${source}” at runtime`);
      if (source.includes('{0}') || source.includes('{1}')) {
        assert.equal(runtimeValue, translated.replace('{0}', '2').replace('{1}', '5'));
      }
    });
  }
});

test('Campaign & Tabs and section-transition copy is translated with matching placeholders', () => {
  for (const source of localizedAppTourUpdates) {
    const keyIndex = appTourTranslationData.keys.indexOf(source);
    assert.notEqual(keyIndex, -1, `app-tour translation data includes “${source}”`);
    assert.ok(appTourRenderedSource.includes(source), `app-tour source contains “${source}”`);

    for (const locale of localeIds) {
      const translated = appTourTranslationData[locale][keyIndex];
      assert.ok(translated?.trim(), `${locale} translates “${source}”`);
      assert.notEqual(translated, source, `${locale} does not fall back to English for “${source}”`);
      const sourcePlaceholders = source.match(/\{\d+\}/g) ?? [];
      const translatedPlaceholders = translated.match(/\{\d+\}/g) ?? [];
      assert.deepEqual(translatedPlaceholders, sourcePlaceholders, `${locale} preserves placeholders for “${source}”`);
    }
  }
});

test('guided tours preserve route targets and invoke highlighted control actions from Next', () => {
  const startHere = APP_TOUR_TOPICS.find(topic => topic.id === 'start-here');
  assert.ok(startHere, 'Campaign & Tabs tutorial exists');
  assert.equal(startHere.steps[0]?.target, 'main.continue');
  for (const target of [
    'main.newCampaign',
    'main.loadCampaign',
    'main.options',
    'main.about',
    'main.language',
  ]) {
    assert.ok(startHere.steps.some(step => step.target === target), `Campaign & Tabs explains ${target}`);
  }
  assert.deepEqual(
    startHere.steps.filter(step => step.target?.startsWith('navigation.')).map(step => step.target),
    ['navigation.combat', 'navigation.characters', 'navigation.bestiary', 'navigation.equipment', 'navigation.campaign', 'navigation.multiplayer'],
  );
  assert.equal(APP_TOUR_TOPICS[1]?.title, 'Character Creation & Combat');
  assert.ok(startHere.steps.some(step => step.targets?.includes('campaign-library.load')));

  const overlay = readFileSync(new URL('../components/AppTourOverlay.tsx', import.meta.url), 'utf8');
  const target = readFileSync(new URL('../components/AppTourTarget.tsx', import.meta.url), 'utf8');
  const provider = readFileSync(new URL('../context/AppTourContext.tsx', import.meta.url), 'utf8');
  assert.ok(!target.includes('onTourPress'));
  assert.ok(overlay.includes('nextStep(displayedTargetIds[0])'), 'Next invokes the current highlighted target action');
  assert.ok(target.includes('findPressHandler'), 'interactive wrapped controls expose their existing press handler');
  assert.ok(provider.includes('targetActions.current[id]'), 'the tutorial provider invokes registered target actions');
  assert.ok(provider.includes("setScreen('section-complete')"), 'finishing a topic shows its transition screen');
  assert.ok(overlay.includes('onMoveShouldSetPanResponderCapture'), 'the tutorial panel can be dragged from its content');
  assert.ok(overlay.includes('bottom: panelBottomOffset'), 'the tutorial panel defaults above the bottom tab bar');
  assert.ok(!overlay.includes('Drag tutorial tips') && !overlay.includes('name="move"'), 'the dedicated drag handle is removed');
});

test('multiplayer tutorial copy is translated and wired in every supported locale', () => {
  const catalog = JSON.parse(
    readFileSync(new URL('app-tour-multiplayer.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  for (const locale of localeIds) {
    const translations = catalog[locale];
    assert.equal(translations?.length, catalog.keys.length, `${locale} includes every multiplayer tutorial key`);
    catalog.keys.forEach((key, index) => {
      assert.ok(translations[index]?.trim(), `${locale} has a non-empty translation for ${key}`);
      assert.notEqual(translations[index], key, `${locale} does not fall back to English for ${key}`);
    });
  }
  assert.ok(localizationSource.includes("import appTourMultiplayerUi from './locales/app-tour-multiplayer.json'"));
  assert.ok(localizationSource.includes('...(appTourMultiplayerUiTranslations[locale] ?? {})'));
});

test('3D combat-board controls and upload messages are translated for every supported locale', () => {
  const modelManagerSources = [
    '3D MODEL',
    'Close 3D model manager',
    'Drag the preview to orbit. Pinch or scroll to zoom.',
    'MODEL FILE',
    'No 3D model selected. Choose a GLB or STL file to preview it here.',
    'MODEL TRANSFORM',
    'POSITION (HEX UNITS)',
    'OFFSET',
    'ROTATION (DEGREES)',
    'ROTATION',
    'RESET ORIENTATION',
    'Position offsets use board-world units. Rotate and orbit the model on each axis, then review the preview before saving.',
    'STL MODEL COLOR',
    'MODEL COLOR',
    'GLB materials keep their original colors. Model color controls apply to STL files.',
    'MINIATURE BASE COLOR',
    'BASE COLOR',
    'Upload a model to adjust its orientation, position, size, and colors.',
    'SAVE MODEL SETTINGS',
    '{0} custom hex color',
    'Color option {0}: {1}',
  ];
  assert.equal(new Set(combatVisualizer3dTranslationData.keys).size, combatVisualizer3dTranslationData.keys.length);
  for (const source of modelManagerSources) {
    assert.ok(combatVisualizer3dTranslationData.keys.includes(source), `3D locale catalog includes model-manager text “${source}”`);
  }
  for (const locale of localeIds) {
    const values = combatVisualizer3dTranslationData[locale];
    assert.ok(values, `${locale} has 3D-board translations`);
    assert.equal(values.length, combatVisualizer3dTranslationData.keys.length, `${locale} has one translation per 3D-board string`);
    combatVisualizer3dTranslationData.keys.forEach((source, index) => {
      assert.ok(combatVisualizer3dRenderedSource.includes(source), `3D-board UI uses “${source}”`);
      assert.ok(values[index]?.trim(), `${locale} translates “${source}”`);
      assert.notEqual(values[index], source, `${locale} does not show English for “${source}”`);
      const sample = source.replace(/\{(\d+)\}/g, (_match, index: string) =>
        index === '0' ? 'pan camera' : 'sample value');
      const runtimeValue = runtimeTranslateText(sample, locale);
      assert.notEqual(runtimeValue, sample, `${locale} resolves “${source}” at runtime`);
      if (/\{\d+\}/.test(source)) {
        const expected = values[index].replace(/\{(\d+)\}/g, (_match, placeholder: string) =>
          placeholder === '0' ? 'pan camera' : 'sample value');
        assert.equal(runtimeValue, expected);
      }
    });
    assert.notEqual(runtimeTranslateText('Board asset budget 1 / 18 MB', locale), 'Board asset budget 1 / 18 MB');
  }
});

test('radio station controls, prompts, and audio metadata labels are translated for every supported locale', () => {
  const sources = Object.keys(radioStationsTranslations.fr ?? {});
  const unchangedByDesign = new Set(['Description']);
  assert.ok(sources.length > 0, 'radio station strings are registered');
  assert.equal(new Set(sources).size, sources.length);
  for (const locale of localeIds) {
    const translations = radioStationsTranslations[locale];
    assert.ok(translations, `${locale} has radio station translations`);
    for (const source of sources) {
      assert.ok(radioStationsRenderedSource.includes(source), `radio station UI includes “${source}”`);
      assert.ok(translations[source]?.trim(), `${locale} translates “${source}”`);
      if (!unchangedByDesign.has(source)) {
        assert.notEqual(translations[source], source, `${locale} does not show English for “${source}”`);
        assert.notEqual(runtimeTranslateText(source, locale), source, `${locale} resolves “${source}” at runtime`);
      }
    }
  }
});

test('custom-ammo deletion confirmations translate loaded and reserve round counts for every supported locale', () => {
  const source = 'Deleting this round will remove it from any custom weapons that list it as compatible, reset any saved character ammo selections that use it, and discard 4 loaded rounds and 12 carried reserve rounds. Continue?';
  const translationKey = 'Deleting this round will remove it from any custom weapons that list it as compatible, reset any saved character ammo selections that use it, and discard {0} loaded rounds and {1} carried reserve rounds. Continue?';

  for (const locale of localeIds) {
    assert.ok(ammoDeleteTranslations[locale]?.[translationKey], `${locale} has the loaded- and reserve-round confirmation`);
    const translated = runtimeTranslateText(source, locale);
    assert.notEqual(translated, source, `${locale} translates the deletion confirmation`);
    assert.match(translated, /4/, `${locale} preserves the loaded-round count`);
    assert.match(translated, /12/, `${locale} preserves the number of discarded rounds`);
  }
});

test('custom-chem deletion warnings translate while preserving chem and campaign tag names', () => {
  const translationKey = 'Deleting {0} will remove this custom chem. It is used by these campaign chem tags: {1} The tags and their chem IDs will remain unchanged. Continue?';
  const source = 'Deleting Battle Serum will remove this custom chem. It is used by these campaign chem tags:\n• Combat (ID: chem-tag-combat)\n• Focus (ID: chem-tag-focus)\nThe tags and their chem IDs will remain unchanged. Continue?';

  for (const locale of localeIds) {
    assert.ok(customChemDeleteTranslations[locale]?.[translationKey], `${locale} has the custom-chem deletion warning`);
    const translated = runtimeTranslateText(source, locale);
    assert.notEqual(translated, source, `${locale} translates the deletion warning`);
    assert.ok(translated.includes('Battle Serum'), `${locale} keeps the chem name`);
    assert.ok(translated.includes('Combat (ID: chem-tag-combat)'), `${locale} keeps the first tag label and ID`);
    assert.ok(translated.includes('Focus (ID: chem-tag-focus)'), `${locale} keeps the second tag label and ID`);
  }
});

test('radio playback uses its own toggle and station changes remain a separate action', () => {
  assert.match(
    radioStationsRenderedSource,
    /<PreferenceSwitchRow\s+label=\{followsGmRadio \? 'Synced with GM Radio' : 'Enable Radio'\}\s+description=\{followsGmRadio/,
  );
  assert.match(radioStationsRenderedSource, /onValueChange=\{setMusicEnabled\}/);
  assert.match(radioStationsRenderedSource, /const isSelected = activeRadioStationId === station.id;/);
  assert.match(radioStationsRenderedSource, /const isPlaying = musicEnabled && isSelected && isRadioPlaying;/);
  assert.match(radioStationsRenderedSource, /isPlaying \? 'Currently playing' : isSelected \? 'Paused' : 'Songs available'/);
  assert.match(radioStationsRenderedSource, /\{musicEnabled && \(\s*<>\s*<VaultRadioNowPlaying/);
  assert.match(radioStationsRenderedSource, /testID="radio-station-change"/);
  assert.match(radioStationsRenderedSource, /onPress=\{\(\) => setShowRadioStations\(true\)\}/);
});
