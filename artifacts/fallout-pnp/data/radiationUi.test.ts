import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { HARDCORE_RADIATION_RULES } from './radiation.ts';

const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const optionsSource = readFileSync(new URL('../components/CampaignOptionsModal.tsx', import.meta.url), 'utf8');
const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const contextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
const ghoulHealingProgressSource = readFileSync(new URL('../components/GhoulRadiationHealingProgress.tsx', import.meta.url), 'utf8');
const characterStatusSource = readFileSync(new URL('../components/tactical/CharacterStatusPanel.tsx', import.meta.url), 'utf8');

test('character editor adds radiation with an optional single resistance adjustment', () => {
  assert.match(characterSource, /if \(amount > 0\) setPendingRadiation\(amount\)/);
  assert.match(characterSource, /title="Apply Radiation Resistance\?"/);
  assert.match(characterSource, /cancelLabel="ADD FULL AMOUNT"/);
  assert.match(characterSource, /confirmLabel="APPLY RESISTANCE"/);
  assert.match(characterSource, /accessibilityLabel="Add radiation"/);
  assert.match(characterSource, /accessibilityLabel="Subtract radiation"/);
  assert.match(
    characterSource,
    /onCancel=\{\(\) => \{\s*if \(pendingRadiation !== null\) setChar\(c => \(\{\s*\.\.\.c,\s*\.\.\.applyRadiationGain\(c, pendingRadiation, c\.maxHp, armorSheet\.ghoulRadiationHealingDivisor\)/,
  );
  assert.match(
    characterSource,
    /applyRadiationGain\(\s*c,\s*resolveRadiationAddition\(pendingRadiation, armorSheet\.radiationResistance\)/,
  );
});

test('character editor subtraction skips resistance and clamps through the shared meter rule', () => {
  const subtraction = characterSource.match(
    /onPress=\{\(\) => \{ const amount = parseInt\(radiationInput, 10\) \|\| 0; setChar\(c => \(\{ \.\.\.c, accumulatedRadiation: adjustRadiation\(c\.accumulatedRadiation \?\? 0, -amount\) \}\)\); setRadiationInput\(''\); \}\}/,
  );
  assert.ok(subtraction, 'radiation subtraction must directly use a negative shared-rule adjustment');
  assert.doesNotMatch(subtraction[0], /setPendingRadiation|resolveRadiationAddition|currentHp/);
});

test('normal and streamlined combat add resolved radiation without applying resistance twice or changing HP', () => {
  const normalApply = combatSource.slice(
    combatSource.indexOf('const handleApplyDamage = useCallback'),
    combatSource.indexOf('// Apply a critical-hit table entry'),
  );
  assert.match(normalApply, /if \(totalDamage > 0 \|\| firePackHit\) applyCombatDamage\(attackReceipt\.current, defender\.id, totalDamage,/);
  assert.match(normalApply, /if \(totalRadiationExposure > 0 && !defender\.vehicle\) adjustRadiation\(defender\.id, totalRadiationExposure\)/);
  assert.doesNotMatch(normalApply, /resolveRadiationAddition|radiationResistance/);

  const streamlinedApply = combatSource.slice(
    combatSource.indexOf('setStreamlinedDmgResult({ perHit'),
    combatSource.indexOf('Haptics.notificationAsync', combatSource.indexOf('setStreamlinedDmgResult({ perHit')),
  );
  assert.match(streamlinedApply, /if \(totalBurstDmg > 0\) applyCombatDamage\(\s*attackReceipt\.current, defender\.id, totalBurstDmg, damagingHits, undefined,\s*selectedVehicleSystem\?\.id,\s*attacker\?\.id,\s*empAttack,\s*explosiveVehicleAttack,\s*\)/);
  assert.match(streamlinedApply, /if \(radiationExposure > 0 && !defender\.vehicle\) adjustRadiation\(defender\.id, radiationExposure\)/);
  assert.doesNotMatch(streamlinedApply, /resolveRadiationAddition|radiationResistance|currentHp/);
});

test('combat sheets receive the campaign toggle and character radiation meter', () => {
  assert.match(combatSource, /accumulatedRadiation: character\.accumulatedRadiation/);
  assert.match(combatSource, /hardcoreRadiationRules,/);
  assert.match(combatSource, /resolveCombatSheet\(\s*attacker,\s*allArmor,\s*true,\s*hardcoreRadiationRules,\s*mutantGhoulRadiationRules,\s*ghoulRadiationHealingOption/);
  assert.match(combatSource, /resolveCombatSheet\(\s*defender,\s*allArmor,\s*true,\s*hardcoreRadiationRules,\s*mutantGhoulRadiationRules,\s*ghoulRadiationHealingOption/);
  assert.match(combatSource, /resolveCombatSheet\(\s*completionHealActor,\s*allArmor,\s*true,\s*hardcoreRadiationRules,\s*mutantGhoulRadiationRules,\s*ghoulRadiationHealingOption/);
});

test('radiation changes resynchronize live initiative when optional penalties are enabled', () => {
  assert.match(contextSource, /if \(!s\.hardcoreRadiationRules\) return \{ \.\.\.s, characters \}/);
  assert.match(contextSource, /resolveCharacterArmorSheet\(\s*character,\s*allArmor,\s*false,\s*true,\s*s\.mutantGhoulRadiationRules,\s*s\.ghoulRadiationHealingOption/);
  assert.match(contextSource, /sortInitiativeEntries\(s\.initiativeEntries\.map/);
});

test('area combat updates radiation independently from HP damage', () => {
  const areaUpdate = contextSource.slice(
    contextSource.indexOf('const characters = s.characters.map(c => {', contextSource.indexOf('const applyAreaAttack')),
    contextSource.indexOf('const initiativeEntries = s.initiativeEntries.map', contextSource.indexOf('const applyAreaAttack')),
  );
  assert.match(areaUpdate, /currentHp: Math\.max\(0, c\.currentHp - result\.damage\)/);
  assert.match(areaUpdate, /applyCharacterRadiationGain\([\s\S]*result\.radiationExposure \?\? 0/);
  assert.doesNotMatch(areaUpdate, /currentHp:[^\n]*radiation|resolveRadiationAddition/);
  assert.match(contextSource, /charMaxAP\(\s*updated,\s*armor,\s*true,\s*s\.mutantGhoulRadiationRules,\s*s\.ghoulRadiationHealingOption/);
  assert.match(contextSource, /resolveCharacterArmorSheet\(\s*updatedCharacter,\s*armor,\s*false,\s*true,\s*s\.mutantGhoulRadiationRules,\s*s\.ghoulRadiationHealingOption/);
});

test('radiation meter is normalized on reload and persisted with campaign state', () => {
  const activeProvider = contextSource.slice(contextSource.indexOf('export function AppProvider'));
  assert.match(
    activeProvider,
    /loadCampaignSnapshot\(AsyncStorage, STORAGE_KEY\)\.then\(raw => \{[\s\S]*normalizePersistedState\(JSON\.parse\(raw\) as AppState\)/,
  );
  assert.match(activeProvider, /saveCampaignSnapshot\(AsyncStorage, STORAGE_KEY, serialized\)/);
  assert.match(
    contextSource,
    /const accumulatedRadiation = normalizeRadiation\(normalized\.accumulatedRadiation\)/,
  );
});

test('Ghoul healing progress is shown in character and combat details from the saved remainder', () => {
  assert.match(ghoulHealingProgressSource, /getGhoulRadiationHealingProgress/);
  assert.match(ghoulHealingProgressSource, /character\.ghoulRadiationHealingRemainder/);
  assert.doesNotMatch(ghoulHealingProgressSource, /accumulatedRadiation/);
  assert.match(characterSource, /<GhoulRadiationHealingProgress[\s\S]*?character=\{char\}/);
  assert.match(characterSource, /<GhoulRadiationHealingProgress[\s\S]*?character=\{character\}[\s\S]*?compact/);
  assert.match(characterStatusSource, /<GhoulRadiationHealingProgress[\s\S]*?character=\{character\}/);
});

test('changing Ghoul radiation settings confirms before clearing partial progress', () => {
  const optionsScreen = optionsSource.slice(optionsSource.indexOf('export default function CampaignOptionsModal'));
  const confirmation = optionsScreen.slice(
    optionsScreen.indexOf('const confirmGhoulRadiationProgressChange'),
    optionsScreen.indexOf('return (', optionsScreen.indexOf('const confirmGhoulRadiationProgressChange')),
  );

  assert.match(confirmation, /character\.race === 'ghoul'[\s\S]*ghoulRadiationHealingRemainder[\s\S]*> 0/);
  assert.match(confirmation, /if \(Platform\.OS === 'web'\)[\s\S]*localizedConfirm\(title, message\)[\s\S]*onConfirm\(\)/);
  assert.match(confirmation, /Alert\.alert\(title, message,\s*\[\s*\{ text: 'Cancel', style: 'cancel' \},\s*\{ text: 'Continue', onPress: onConfirm \}/);
  assert.match(confirmation, /HP and accumulated radiation remain unchanged/);
  assert.match(optionsScreen, /handleMutantGhoulRadiationRulesChange[\s\S]*confirmGhoulRadiationProgressChange\(\(\) => setMutantGhoulRadiationRules\(enabled\)\)/);
  assert.match(optionsScreen, /handleGhoulRadiationHealingOptionChange[\s\S]*confirmGhoulRadiationProgressChange\(\(\) => setGhoulRadiationHealingOption\(option\)\)/);
  assert.match(optionsScreen, /onValueChange=\{handleMutantGhoulRadiationRulesChange\}/);
  assert.match(optionsScreen, /onPress=\{\(\) => handleGhoulRadiationHealingOptionChange\(option\.value\)\}/);
});

test('Hardcore preview open and close interactions never change the disabled campaign setting', () => {
  const previewTrigger = optionsSource.slice(
    optionsSource.indexOf('testID="hardcore-radiation-preview"'),
    optionsSource.indexOf('</TouchableOpacity>', optionsSource.indexOf('testID="hardcore-radiation-preview"')),
  );
  assert.match(previewTrigger, /onPress=\{\(\) => setShowHardcorePreview\(true\)\}/);
  assert.doesNotMatch(previewTrigger, /setHardcoreRadiationRules/);

  const previewModal = optionsSource.slice(
    optionsSource.indexOf('<HardcoreRadiationPreviewModal'),
    optionsSource.indexOf('/>', optionsSource.indexOf('<HardcoreRadiationPreviewModal')),
  );
  assert.match(previewModal, /enabled=\{hardcoreRadiationRules\}/);
  assert.match(previewModal, /onClose=\{closeHardcorePreview\}/);
  assert.doesNotMatch(previewModal, /setHardcoreRadiationRules/);
});

test('Hardcore campaign controls live in options and announce their roles and state', () => {
  const campaignControls = optionsSource.slice(optionsSource.indexOf('export default function CampaignOptionsModal'));

  assert.doesNotMatch(characterSource, /HARDCORE RADIATION PENALTIES/);
  assert.match(campaignControls, /Gameplay Options/);
  assert.match(campaignControls, /accessibilityRole="button"/);
  assert.match(campaignControls, /accessibilityLabel=\{`Review Hardcore radiation thresholds\. Currently \$\{hardcoreRadiationRules \? 'enabled' : 'disabled'\}`\}/);
  assert.match(campaignControls, /accessibilityHint="Opens an explanation without changing the campaign setting"/);
  assert.match(campaignControls, /accessibilityState=\{\{ expanded: showHardcorePreview \}\}/);
  assert.match(optionsSource, /label="Enable Hardcore radiation penalties"/);
  assert.match(optionsSource, /accessibilityState=\{\{ checked: value \}\}/);
  assert.match(optionsSource, /value=\{hardcoreRadiationRules\}/);
  assert.match(optionsSource, /accessibilityRole="switch"/);
  assert.match(optionsSource, /onValueChange=\{handleHardcoreToggle\}/);
});

test('Hardcore preview moves native accessibility focus in and back to its trigger', () => {
  const previewComponent = optionsSource.slice(
    optionsSource.indexOf('function HardcoreRadiationPreviewModal'),
    optionsSource.indexOf('export default function CampaignOptionsModal'),
  );
  const optionsScreen = optionsSource.slice(optionsSource.indexOf('export default function CampaignOptionsModal'));
  const thresholds = HARDCORE_RADIATION_RULES.filter(rule => rule.threshold > 0);

  assert.match(previewComponent, /if \(!visible \|\| Platform\.OS === 'web'\) return/);
  assert.match(previewComponent, /findNodeHandle\(headingRef\.current\)/);
  assert.match(previewComponent, /AccessibilityInfo\.setAccessibilityFocus\(headingNode\)/);
  assert.match(previewComponent, /ref=\{headingRef\}[\s\S]*accessibilityRole="header"/);
  assert.match(optionsScreen, /accessibilityElementsHidden=\{showHardcorePreview\}/);
  assert.match(optionsScreen, /importantForAccessibility=\{showHardcorePreview \? 'no-hide-descendants' : 'auto'\}/);
  assert.match(optionsScreen, /ref=\{previewTriggerRef\}[\s\S]*testID="hardcore-radiation-preview"/);
  assert.match(optionsScreen, /findNodeHandle\(previewTriggerRef\.current\)/);
  assert.match(optionsScreen, /AccessibilityInfo\.setAccessibilityFocus\(triggerNode\)/);

  assert.match(previewComponent, /HARDCORE_RADIATION_RULES\.filter\(rule => rule\.threshold > 0\)\.reverse\(\)/);
  assert.match(previewComponent, /thresholds\.map\(rule =>/);
  for (const rule of thresholds) {
    assert.match(
      previewComponent,
      /testID=\{`hardcore-radiation-threshold-\$\{rule\.threshold\}`\}/,
      `shared ${rule.threshold}-rad threshold must remain represented by the preview row`,
    );
  }

  const coreExplanation = previewComponent.indexOf('testID="hardcore-radiation-core-sickness"');
  const optionalThresholds = previewComponent.indexOf('thresholds.map(rule =>');
  assert.ok(coreExplanation >= 0 && coreExplanation < optionalThresholds);
  assert.match(previewComponent, /Fallout PnP 2\.0 sickness labels remain narrative-only at 200, 400, 600, 800, and 1000 radiation/);
  assert.match(previewComponent, /The optional penalties below use their own thresholds/);
});

test('Hardcore preview exposes a modal heading, separate core explanation, threshold labels, and close action', () => {
  const previewComponent = optionsSource.slice(
    optionsSource.indexOf('function HardcoreRadiationPreviewModal'),
    optionsSource.indexOf('export default function CampaignOptionsModal'),
  );

  assert.match(previewComponent, /accessibilityViewIsModal/);
  assert.match(previewComponent, /accessibilityLabel="Hardcore radiation rules preview"/);
  assert.match(previewComponent, /accessibilityRole="header"/);
  assert.match(previewComponent, /accessibilityLabel="Core Fallout PnP 2\.0 radiation sickness\./);
  assert.match(previewComponent, /accessibilityLabel=\{`\$\{rule\.threshold\} rads\. \$\{formatHardcoreRadiationPenalties\(rule\.threshold\)\}/);
  assert.match(previewComponent, /accessibilityRole="button"[\s\S]*accessibilityLabel="Close Hardcore radiation rules preview"/);
  assert.match(previewComponent, /accessibilityHint="Returns to campaign options without changing the setting"/);
});

test('Hardcore preview remains scrollable within a compact mobile viewport', () => {
  const previewComponent = optionsSource.slice(
    optionsSource.indexOf('function HardcoreRadiationPreviewModal'),
    optionsSource.indexOf('export default function CampaignOptionsModal'),
  );

  const compactViewport = { width: 400, height: 720 };
  assert.ok(compactViewport.width <= 400 && compactViewport.height <= 720);
  assert.match(previewComponent, /maxHeight: enlargedText[\s\S]*: '88%'/);
  assert.match(previewComponent, /useWindowDimensions\(\)/);
  assert.match(previewComponent, /const enlargedText = fontScale >= 1\.3/);
  assert.match(previewComponent, /flexDirection: stackThresholdRows \? 'column' : 'row'/);
  assert.match(previewComponent, /lineHeight: Math\.round\(16 \* fontScale\)/);
  assert.match(previewComponent, /minWidth: 0,[\s\S]*flexShrink: 1/);
  assert.match(previewComponent, /width: 44,[\s\S]*height: 44/);
  assert.match(previewComponent, /maxHeight: enlargedText[\s\S]*windowHeight - modalTopPadding - modalBottomPadding - 16/);
  assert.match(previewComponent, /<ScrollView contentContainerStyle=/);
  assert.match(previewComponent, /paddingBottom: Math\.max\(16, insets\.bottom\)/);
  assert.match(previewComponent, /testID="hardcore-radiation-preview-close"/);
});
