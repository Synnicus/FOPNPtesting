import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const modPanelSource = readFileSync(resolve(testDirectory, '../components/CustomRulesPanel.tsx'), 'utf8');
const equipmentSource = readFileSync(resolve(testDirectory, '../app/(tabs)/equipment.tsx'), 'utf8');
const campaignSource = readFileSync(resolve(testDirectory, '../app/(tabs)/campaign.tsx'), 'utf8');
const tagMenuSource = readFileSync(resolve(testDirectory, '../components/SelectableTagMenu.tsx'), 'utf8');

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
  assert.match(equipmentSource, /getSelectableArmorTags\(campaignRuleTags, selectedArmorTagIds\)/);
  assert.match(equipmentSource, /onAddCustomTag={addCustomArmorTag}/);
  assert.match(equipmentSource, /tags: parseRuleTagList\(tagText\)/);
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

test('campaign tag managers share one campaign-page entry and retain stable tag management', () => {
  assert.doesNotMatch(equipmentSource, /equipment-manage-campaign-tags|equipment-manage-campaign-chem-tags|section="tags"|section="chems"/);
  assert.match(campaignSource, /testID="campaign-manage-tags-open"/);
  assert.match(campaignSource, /section="campaign-tags"/);
  const toolChest = campaignSource.indexOf('testID="campaign-tool-chest-open"');
  const managerButton = campaignSource.indexOf('testID="campaign-manage-tags-open"');
  assert.ok(toolChest >= 0 && managerButton > toolChest, 'campaign tag manager should appear below Campaign Tool Chest');
  assert.match(modPanelSource, /testID: 'campaign-tag-manager-equipment-tab'/);
  assert.match(modPanelSource, /testID: 'campaign-tag-manager-chem-tab'/);
  assert.match(modPanelSource, /section === 'campaign-tags' \? campaignTagManagerTab : section/);
  assert.match(modPanelSource, /CAMPAIGN EQUIPMENT TAG MANAGER/);
  assert.match(modPanelSource, /campaignRuleTags\.map\(tag =>\s*tag\.id === editingRuleTagId \? \{ \.\.\.tag, label \}/);
  assert.match(modPanelSource, /testID=\{`campaign-rule-tag-retire-\$\{tag\.id\}`\}/);
  assert.match(modPanelSource, /tag\.retired \? 'RESTORE' : 'RETIRE'/);
  assert.match(tagMenuSource, /tag\.retired \? ' · RETIRED' : ''/);
});

test('campaign chem tags can be retired and saved perk conditions stay labeled and editable', () => {
  assert.match(modPanelSource, /testID=\{`campaign-chem-tag-retire-\$\{tag\.id\}`\}/);
  assert.match(modPanelSource, /tag\.retired \? 'RESTORE' : 'RETIRE'/);
  assert.match(modPanelSource, /Existing perk conditions still match this tag/);
  assert.match(modPanelSource, /perk\.conditions\?\.defenderChemTagLabels\?\.\[tagId\]/);
  assert.match(modPanelSource, /setPerkDefenderChemTagLabels\(\{ \.\.\.\(perk\.conditions\?\.defenderChemTagLabels \?\? \{\}\) \}\)/);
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
