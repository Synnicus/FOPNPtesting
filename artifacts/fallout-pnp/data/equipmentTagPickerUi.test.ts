import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const modPanelSource = readFileSync(resolve(testDirectory, '../components/CustomRulesPanel.tsx'), 'utf8');
const typesSource = readFileSync(resolve(testDirectory, '../context/types.ts'), 'utf8');
const equipmentSource = readFileSync(resolve(testDirectory, '../app/(tabs)/equipment.tsx'), 'utf8');
const campaignSource = readFileSync(resolve(testDirectory, '../app/(tabs)/campaign.tsx'), 'utf8');
const tagMenuSource = readFileSync(resolve(testDirectory, '../components/SelectableTagMenu.tsx'), 'utf8');
const equipmentTagTranslations = JSON.parse(
  readFileSync(resolve(testDirectory, 'locales/equipment-tags.json'), 'utf8'),
) as Record<string, Record<string, string>>;

const tagMenuStubModules: Record<string, string> = {
  'test:tag-menu-localized': `
    const React = globalThis.__tagMenuTestReact;
    export const LocalizedText = ({ children, ...props }) => React.createElement('Text', props, children);
    export const LocalizedTextInput = props => React.createElement('TextInput', props);
    export const LocalizedTouchableOpacity = ({ children, ...props }) =>
      React.createElement('TouchableOpacity', props, children);
  `,
  'test:tag-menu-localization': `
    export const translateText = (value, locale) =>
      globalThis.__tagMenuTranslations?.[locale]?.[value] ?? value;
  `,
  'test:tag-menu-context': `
    export const useLocalization = () => ({ locale: globalThis.__tagMenuLocale ?? 'en' });
  `,
  'test:tag-menu-colors': `
    export const useColors = () => ({
      primary: '#0f0', primaryForeground: '#000', mutedForeground: '#888',
      foreground: '#fff', background: '#111', border: '#555', secondary: '#222', radius: 6,
    });
  `,
  'test:tag-menu-native': `
    const React = globalThis.__tagMenuTestReact;
    const Host = name => ({ children, ...props }) => React.createElement(name, props, children);
    export const ScrollView = Host('ScrollView');
    export const View = Host('View');
  `,
};

let tagMenuComponentPromise: Promise<typeof import('../components/SelectableTagMenu.tsx')> | undefined;

async function loadTagMenuComponent() {
  if (!tagMenuComponentPromise) {
    const globals = globalThis as typeof globalThis & {
      __tagMenuTestReact?: typeof React;
      __tagMenuTranslations?: typeof equipmentTagTranslations;
      __tagMenuLocale?: string;
    };
    globals.__tagMenuTestReact = React;
    globals.__tagMenuTranslations = equipmentTagTranslations;
    const hooks = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier in tagMenuStubModules) return { url: specifier, shortCircuit: true };
        if (specifier === 'react-native') return { url: 'test:tag-menu-native', shortCircuit: true };
        if (specifier === '@/components/LocalizedText') return { url: 'test:tag-menu-localized', shortCircuit: true };
        if (specifier === '@/data/localization') return { url: 'test:tag-menu-localization', shortCircuit: true };
        if (specifier === '@/context/LocalizationContext') return { url: 'test:tag-menu-context', shortCircuit: true };
        if (specifier === '@/hooks/useColors') return { url: 'test:tag-menu-colors', shortCircuit: true };
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url in tagMenuStubModules) {
          return { format: 'module', shortCircuit: true, source: tagMenuStubModules[url] };
        }
        if (url === new URL('../components/SelectableTagMenu.tsx', import.meta.url).href) {
          return {
            format: 'module',
            shortCircuit: true,
            source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
              compilerOptions: {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.React,
              },
            }).outputText,
          };
        }
        return nextLoad(url, context);
      },
    });
    try {
      tagMenuComponentPromise = import('../components/SelectableTagMenu.tsx');
      await tagMenuComponentPromise;
    } finally {
      hooks.deregister();
    }
  }
  return tagMenuComponentPromise;
}

async function renderTagMenu(locale: string, options: Array<{ id: string; label: string; appliesTo: 'weapon' | 'armor' }>) {
  const { SelectableTagMenu } = await loadTagMenuComponent();
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __tagMenuLocale?: string;
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.__tagMenuLocale = locale;
  let renderer: ReactTestRenderer | undefined;
  const toggledTagIds: string[] = [];
  const renderMenu = () => React.createElement(SelectableTagMenu, {
    title: 'Equipment tags',
    buttonLabel: 'Select tags',
    customTagButtonLabel: 'Add custom tag',
    testID: 'tag-search-test',
    options,
    selectedTagIds: [],
    onToggle: (tagId: string) => toggledTagIds.push(tagId),
    onAddCustomTag: () => {},
    searchable: true,
  });

  await act(async () => {
    renderer = create(renderMenu());
  });
  await act(async () => {
    const toggle = renderer!.root.findAll(
      node => node.props.testID === 'tag-search-test' && typeof node.props.onPress === 'function',
    )[0];
    assert.ok(toggle, 'menu toggle renders a press handler');
    toggle.props.onPress();
  });

  return {
    async search(query: string) {
      await act(async () => {
        renderer!.root.findByProps({ testID: 'tag-search-test-search' }).props.onChangeText(query);
      });
    },
    async changeLocale(nextLocale: string) {
      globals.__tagMenuLocale = nextLocale;
      await act(async () => {
        renderer!.update(renderMenu());
      });
    },
    getOptionIds() {
      return renderer!.root
        .findAll(node => typeof node.type === 'string'
          && typeof node.props.testID === 'string'
          && node.props.testID.startsWith('tag-search-test-option-'))
        .map(node => String(node.props.testID).slice('tag-search-test-option-'.length));
    },
    async select(tagId: string) {
      await act(async () => {
        renderer!.root.findByProps({ testID: `tag-search-test-option-${tagId}` }).props.onPress();
      });
    },
    getToggledTagIds() {
      return [...toggledTagIds];
    },
    async close() {
      await act(async () => renderer!.unmount());
      globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    },
    get renderer() {
      return renderer!;
    },
  };
}

test('custom weapon mods select registered and campaign weapon tags from a button menu', () => {
  assert.match(modPanelSource, /testID="custom-mod-weapon-tag-menu-toggle"/);
  assert.match(modPanelSource, /getSelectableWeaponTags\(campaignRuleTags, modAppliesToTags, modAppliesToTagLabels\)/);
  assert.match(modPanelSource, /selectedTagIds=\{modAppliesToTags\}/);
  assert.match(modPanelSource, /appliesToTags: modAppliesToTags/);
  assert.match(modPanelSource, /addCustomModWeaponTag/);
  assert.match(modPanelSource, /getUniqueCampaignRuleTagId\(baseTagId, campaignRuleTags, referencedTagIds\)/);
  assert.match(modPanelSource, /custom-perk-weapon-tag-menu/);
  assert.match(modPanelSource, /custom-perk-armor-tag-menu/);
  assert.match(modPanelSource, /options=\{visiblePerkWeaponTags\}/);
  assert.match(modPanelSource, /selectedTagIds=\{perkWeaponTags\}/);
  assert.match(modPanelSource, /getSelectableArmorTags\(campaignRuleTags, perkArmorTags, perkArmorTagLabels\)/);
  assert.match(modPanelSource, /options=\{visiblePerkArmorTags\}/);
  assert.match(modPanelSource, /selectedTagIds=\{perkArmorTags\}/);
  assert.match(modPanelSource, /onAddCustomTag={addCustomPerkWeaponTag}/);
  assert.match(modPanelSource, /onAddCustomTag={addCustomPerkArmorTag}/);
  assert.match(modPanelSource, /weaponTags,\s+weaponTagLabels:/);
  assert.match(modPanelSource, /armorTags,\s+armorTagLabels:/);
  assert.doesNotMatch(modPanelSource, /ELIGIBLE WEAPON TAGS \(COMMA-SEPARATED; BLANK = ANY\)/);
});

test('custom gear editors let campaign weapon and armor tags be assigned to gear', () => {
  assert.match(equipmentSource, /onAddCustomTag={addCustomWeaponTag}/);
  assert.match(equipmentSource, /testID="custom-armor-tag-menu"/);
  assert.match(equipmentSource, /getSelectableArmorTags\(\s*campaignRuleTags, selectedArmorTagIds, editArmor\?\.tagLabels/);
  assert.match(equipmentSource, /onAddCustomTag={addCustomArmorTag}/);
  assert.match(equipmentSource, /tags: parseRuleTagList\(tagText\)/);
  assert.match(equipmentSource, /tagLabels: snapshotSelectedRuleTagLabels\(/);
  assert.match(equipmentSource, /getCampaignRuleTagDisplayLabel\(tagId, campaignRuleTags, weapon\.tagLabels\)/);
  assert.match(equipmentSource, /getCampaignRuleTagDisplayLabel\(tagId, campaignRuleTags, armor\.tagLabels\)/);
});

test('selectable tag menus expose tag buttons and custom tag creation inside the expanded menu', () => {
  assert.match(tagMenuSource, /accessibilityState=\{\{ expanded \}\}/);
  assert.match(tagMenuSource, /visibleOptions\.map\(tag =>/);
  assert.match(tagMenuSource, /onPress=\{\(\) => onToggle\(tag\.id\)\}/);
  assert.match(tagMenuSource, /customTagButtonLabel/);
  assert.match(tagMenuSource, /onAddCustomTag\(customTagLabel\)/);
  assert.match(tagMenuSource, /placeholder="SEARCH TAGS"/);
  assert.match(tagMenuSource, /onPress=\{\(\) => setSearchQuery\(''\)\}/);
  assert.match(tagMenuSource, /NO TAGS FOUND/);
  assert.match(tagMenuSource, /searchable && normalizedQuery && visibleOptions\.length === 0/);
  assert.match(tagMenuSource, /translateText\(tag\.label, locale\)/);
  assert.match(modPanelSource, /selectedTagIds=\{perkWeaponTags\}\s+searchable/);
  assert.match(modPanelSource, /selectedTagIds=\{perkArmorTags\}\s+searchable/);
});

test('search matches both translated and original built-in tag labels', async () => {
  const options = [
    { id: 'pistol', label: 'Pistol', appliesTo: 'weapon' as const },
    { id: 'revolver', label: 'Revolver', appliesTo: 'weapon' as const },
    { id: 'shotgun', label: 'Shotgun', appliesTo: 'weapon' as const },
  ];
  const ui = await renderTagMenu('fr', options);
  try {
    await ui.search('Fusil à pompe');
    assert.deepEqual(ui.getOptionIds(), ['shotgun']);

    await ui.search('Shotgun');
    assert.deepEqual(ui.getOptionIds(), ['shotgun']);

    await ui.search('PISTOLET A BARILLET');
    assert.deepEqual(ui.getOptionIds(), ['revolver']);
  } finally {
    await ui.close();
  }
});

test('open tag search follows locale changes without retaining stale translated matches', async () => {
  const ui = await renderTagMenu('fr', [
    { id: 'shotgun', label: 'Shotgun', appliesTo: 'weapon' as const },
    { id: 'campaign-tag-relic', label: 'Reliquia personale', appliesTo: 'weapon' as const },
  ]);
  try {
    await ui.search('Fusil à pompe');
    assert.deepEqual(ui.getOptionIds(), ['shotgun']);

    await ui.changeLocale('it');
    assert.deepEqual(ui.getOptionIds(), [], 'the old French translation must stop matching');

    await ui.search('Fucile a pompa');
    assert.deepEqual(ui.getOptionIds(), ['shotgun'], 'the Italian translation should match');

    await ui.search('Shotgun');
    assert.deepEqual(ui.getOptionIds(), ['shotgun'], 'the original label should remain searchable');

    await ui.search('Reliquia personale');
    assert.deepEqual(ui.getOptionIds(), ['campaign-tag-relic'], 'custom campaign names should remain searchable');
  } finally {
    await ui.close();
  }
});

test('search matches custom campaign tag names without accent or case sensitivity', async () => {
  const ui = await renderTagMenu('fr', [
    { id: 'campaign-tag-special', label: 'Équipement spécial', appliesTo: 'weapon' },
    { id: 'pistol', label: 'Pistol', appliesTo: 'weapon' },
  ]);
  try {
    await ui.search('EQUIPEMENT SPECIAL');
    assert.deepEqual(ui.getOptionIds(), ['campaign-tag-special']);

    await ui.search('campaign-tag-special');
    assert.deepEqual(ui.getOptionIds(), ['campaign-tag-special']);
  } finally {
    await ui.close();
  }
});

test('same-name campaign tags stay individually searchable and selectable by ID', async () => {
  const ui = await renderTagMenu('en', [
    { id: 'campaign-tag-alpha', label: 'Field Gear', appliesTo: 'weapon' },
    { id: 'campaign-tag-beta', label: 'Field Gear', appliesTo: 'weapon' },
  ]);
  try {
    await ui.search('Field Gear');
    assert.deepEqual(ui.getOptionIds(), ['campaign-tag-alpha', 'campaign-tag-beta']);

    await ui.select('campaign-tag-alpha');
    assert.deepEqual(ui.getToggledTagIds(), ['campaign-tag-alpha']);

    await ui.select('campaign-tag-beta');
    assert.deepEqual(ui.getToggledTagIds(), ['campaign-tag-alpha', 'campaign-tag-beta']);

    await ui.search('campaign-tag-alpha');
    assert.deepEqual(ui.getOptionIds(), ['campaign-tag-alpha']);

    await ui.search('campaign-tag-beta');
    assert.deepEqual(ui.getOptionIds(), ['campaign-tag-beta']);
  } finally {
    await ui.close();
  }
});

test('an empty tag search shows every option and an unmatched search shows none', async () => {
  const options = [
    { id: 'pistol', label: 'Pistol', appliesTo: 'weapon' as const },
    { id: 'campaign-tag-custom', label: 'Équipement spécial', appliesTo: 'weapon' as const },
  ];
  const ui = await renderTagMenu('fr', options);
  try {
    assert.deepEqual(ui.getOptionIds(), options.map(option => option.id));

    await ui.search('no matching tag');
    assert.deepEqual(ui.getOptionIds(), []);
    assert.ok(ui.renderer.root.findAllByProps({ testID: 'tag-search-test-empty' }).length > 0);
  } finally {
    await ui.close();
  }
});

test('campaign tag managers share one campaign-page entry and retain stable tag management', () => {
  assert.doesNotMatch(equipmentSource, /equipment-manage-campaign-tags|equipment-manage-campaign-chem-tags|section="tags"|section="chems"/);
  assert.match(campaignSource, /testID="campaign-manage-tags-open"/);
  assert.match(campaignSource, /section="campaign-tags"/);
  const toolChest = campaignSource.indexOf('testID="campaign-tool-chest-open"');
  const managerButton = campaignSource.indexOf('testID="campaign-manage-tags-open"');
  assert.ok(toolChest >= 0 && managerButton > toolChest, 'campaign tag manager should appear below Campaign Tool Chest');
  assert.match(modPanelSource, /testID: 'campaign-tag-manager-equipment-tab'/);
  assert.match(modPanelSource, /testID: 'campaign-tag-manager-chem-tab'/);
  assert.match(
    modPanelSource,
    /section === 'campaign-tags'\s*\? campaignTagManagerTab\s*:\s*statusManagerPanelOverride \?\? section/,
  );
  assert.match(modPanelSource, /CAMPAIGN EQUIPMENT TAG MANAGER/);
  assert.match(modPanelSource, /campaignRuleTags\.map\(tag =>\s*tag\.id === editingRuleTagId \? \{ \.\.\.tag, label \}/);
  assert.match(modPanelSource, /testID=\{`campaign-rule-tag-retire-\$\{tag\.id\}`\}/);
  assert.match(modPanelSource, /testID=\{`campaign-rule-tag-usage-\$\{tag\.id\}`\}/);
  assert.match(modPanelSource, /getCampaignRuleTagUsageItems\(\s+tagId,\s+customWeapons,\s+customArmor,\s+customWeaponMods,\s+customPerks,/);
  assert.match(modPanelSource, /campaign-rule-tag-usage-category-\$\{tag\.id\}-\$\{category\.key\}/);
  assert.match(modPanelSource, /disabled=\{!available\}/);
  assert.match(modPanelSource, /campaign-rule-tag-usage-items-\$\{tag\.id\}-\$\{expandedCategory\}/);
  assert.match(modPanelSource, /No items currently reference this tag\./);
  assert.match(modPanelSource, /const retireCampaignRuleTag = \(tag: CampaignRuleTag\)/);
  assert.match(modPanelSource, /if \(!usage\.weapons && !usage\.armor && !usage\.weaponMods && !usage\.perkConditions\)/);
  assert.match(modPanelSource, /Weapons: \$\{usage\.weapons\}\\nArmor: \$\{usage\.armor\}\\nMods: \$\{usage\.weaponMods\}\\nPerk conditions: \$\{usage\.perkConditions\}/);
  assert.match(modPanelSource, /pipBoyDialog\.confirm\(translateText\('Retire campaign equipment tag\?'\)/);
  assert.match(modPanelSource, /\{ text: 'CANCEL', style: 'cancel' \}/);
  assert.match(modPanelSource, /: retireCampaignRuleTag\(tag\)/);
  assert.match(modPanelSource, /tag\.retired \? 'RESTORE' : 'RETIRE'/);
  assert.match(tagMenuSource, /tag\.retired \? ' · RETIRED' : ''/);
});

test('campaign chem tags can be retired and saved perk conditions stay labeled and editable', () => {
  assert.match(modPanelSource, /testID=\{`campaign-chem-tag-retire-\$\{tag\.id\}`\}/);
  assert.match(modPanelSource, /tag\.retired \? 'RESTORE' : 'RETIRE'/);
  assert.match(modPanelSource, /Existing perk conditions still match this tag/);
  assert.match(modPanelSource, /perk\.conditions\?\.defenderChemTagLabels\?\.\[tagId\]/);
  assert.match(modPanelSource, /setPerkDefenderChemTagLabels\(\{ \.\.\.\(perk\.conditions\?\.defenderChemTagLabels \?\? \{\}\) \}\)/);
  assert.match(modPanelSource, /testID="custom-perk-name"/);
  assert.match(modPanelSource, /testID=\{editingPerkId \? 'custom-perk-save' : 'custom-perk-create'\}/);
  assert.match(modPanelSource, /testID=\{`custom-perk-edit-\$\{perk\.id\}`\}/);
});

test('campaign chem tag editor labels and removes missing custom profiles', () => {
  assert.match(typesSource, /chemLabels\?: Record<string, string>/);
  assert.match(modPanelSource, /Missing profile:/);
  assert.match(modPanelSource, /chemTagChemLabels\[chemId\] \?\? chemId/);
  assert.match(modPanelSource, /testID=\{`campaign-chem-tag-missing-remove-\$\{chemId\}`\}/);
  assert.match(modPanelSource, /chemTagChemIds\.filter\(chemId => chemProfileChoices\.some/);
  assert.match(modPanelSource, /const label = currentName \?\? chemTagChemLabels\[chemId\]/);
});

test('weapon and armor catalog filters include a final custom-only option', () => {
  assert.match(equipmentSource, /testID="custom-weapon-tag-menu"/);
  assert.match(equipmentSource, /buttonLabel="SELECT WEAPON TAGS"/);
  assert.match(equipmentSource, /\['all', \.\.\.WEAPON_CATEGORY_ORDER\.filter\(category => category !== 'minesTraps'\), 'custom'\]/);
  assert.match(equipmentSource, /key: 'traps', label: `TRAPS/);
  assert.match(equipmentSource, /categoryFilter === 'custom' \? !!w\.isCustom/);
  assert.match(equipmentSource, /\['all', 'custom'\] as const/);
  assert.match(equipmentSource, /armorFilter === 'all' \|\| !!a\.isCustom/);
});
