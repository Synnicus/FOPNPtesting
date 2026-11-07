import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

test('area chooser lists built-in and custom explosives without unrelated traps', () => {
  assert.match(source, /MINE_TRAP_PROFILES,[\s\S]*?from '@\/data\/areaEffects'/);
  assert.match(source, /getBuiltInAreaDamageProfiles\(missingExplosiveBlastZoneHouseRule\)/);
  assert.match(source, /profiles\.map\(profile =>/);
  assert.match(source, /testID=\{`aoe-profile-choice-/);
  assert.match(source, /SELECT A CONFIGURED BLAST PROFILE/);
  assert.match(source, /Only profiles with saved zone ranges are shown/);
  assert.match(source, /createCustomAmmoAreaDamageProfiles\(allAmmo\)/);
  assert.match(source, /createCustomWeaponAreaDamageProfiles\(allWeapons\)/);
  assert.match(source, /Blast ranges and damage components cannot be edited during combat/);
  assert.doesNotMatch(source, /aoe-save-ranges|aoe-range-/);
});

test('equipment exposes a dedicated trap tab and profile-owned blast radius editors', () => {
  const equipment = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
  assert.match(equipment, /key: 'traps', label: `TRAPS/);
  assert.match(equipment, /openNewTrap/);
  assert.match(equipment, /CREATE CUSTOM TRAP/);
  assert.match(equipment, /BLAST RADIUS/i);
  assert.match(equipment, /CustomAreaEffectsEditor/);
  assert.match(equipment, /initialCategory=\{initialWeaponCategory\}/);
});

test('custom traps have one basic form with only hands selection from weapon configuration', () => {
  const equipment = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
  assert.match(equipment, /const isTrapForm = category === 'minesTraps'/);
  assert.match(equipment, /!isTrapForm && \(\s*<View style=\{\{ flexDirection: 'row', borderBottomWidth: 1/);
  assert.match(equipment, /\(isTrapForm \|\| tab === 'basic'\)/);
  assert.match(equipment, /isTrapForm && \(\s*<>\s*<Text[^>]*>HANDS REQUIRED<\/Text>[\s\S]*?ONE-HANDED \(1H\)[\s\S]*?TWO-HANDED \(2H\)/);
  assert.match(equipment, /!isTrapForm && tab === 'advanced'/);
  assert.match(equipment, /!isTrapForm && tab === 'mods'/);
  assert.match(equipment, /mods: isTrapForm \? \[\] : selectedMods/);
  assert.match(equipment, /attackModes: isTrapForm\s*\? \{ single: false, targeted: false, burst: false \}/);
});

test('area profiles provide per-target blast zones and a single resolver payload', () => {
  assert.match(source, /profileParts = areaProfile\s*\?/);
  assert.match(source, /testID=\{`aoe-profile-\$\{part\.key\}`\}/);
  assert.match(source, /testID=\{`aoe-zone-\$\{c\.id\}-/);
  assert.match(source, /const attackToApply: AreaAttack = areaProfile && selectedComponent/);
  assert.match(source, /onApply\(\{\s*\.\.\.attackToApply,\s*vehicleSystemTargets:\s*vehicleSystemTargetsForApply,\s*\}, applyTargetIds\)/);
});

test('device placement waits for the GM to confirm the Traps check', () => {
  assert.match(source, /GM rolls Traps/);
  assert.match(source, /CHECK SUCCEEDED — PLACE DEVICE/);
  assert.match(source, /CHECK FAILED — SPEND AP, PLACE NOTHING/);
  assert.match(source, /if \(succeeded\) \{/);
  assert.match(source, /combatDevice:\s*\{/);
});

test('legacy custom mines/traps keep their normal custom-dice path', () => {
  assert.match(source, /const isMineTrap = weapon\?\.category === 'minesTraps' \|\| \(!!weaponAreaAttack && !isVehicleCannonAreaAttack\)/);
  assert.match(source, /const usesAreaAttackProfile = !!weaponAreaAttack && !isVehicleCannonAreaAttack/);
  assert.match(source, /\{canConfigureAttack && !usesAreaAttackProfile && \(/);
  assert.doesNotMatch(source, /missing a catalog area profile yet/);
});

test('placed mine and trap attackers use the blast manager instead of character AP actions', () => {
  assert.match(source, /testID="device-blast-profile-manager"/);
  assert.match(source, /testID="open-device-blast-profile-manager"/);
  assert.match(source, /Only the selected defender is the direct-hit point/);
  assert.match(source, /attacker && !attacker\.vehicle && !attacker\.combatDevice/);
  assert.match(source, /\(\(isVehicleCannonAreaAttack \|\| attacker\?\.combatDevice\) && defender \? \{ directHitTargetId: defender\.id \} : \{\}\)/);
});

test('vehicle target systems and modifiers appear before rolling is unlocked', () => {
  assert.match(source, /const canConfigureAttack = !!\(/);
  assert.match(source, /const canRoll = canConfigureAttack && vehicleSystemSelectionValid/);
  assert.match(source, /\{canConfigureAttack && \(\s*<View[\s\S]*?CHANCE TO HIT/);
  assert.match(source, /\{canConfigureAttack && \(\s*<View[\s\S]*?MODIFIERS/);
  assert.match(source, /VEHICLE SYSTEM TARGET/);
  assert.match(source, /defenderVehiclePerformance\?\.systems \?\? defender\.vehicle\.systems/);
  assert.match(source, /testID=\{`vehicle-target-system-\$\{system\.id\}`\}/);
  assert.match(source, /Select a vehicle system in Modifiers before spending AP or rolling/);
});

test('vehicle cannon hits resolve blast zones instead of applying a second direct damage roll', () => {
  assert.match(source, /weaponAreaAttack\?\.profileId\?\.startsWith\('vehicle-cannon:'\)/);
  assert.match(source, /testID="resolve-vehicle-cannon-area"/);
  assert.match(source, /directHitTargetId: defender\.id/);
  assert.match(source, /!isVehicleCannonAreaAttack && shotResults\.some\(s => s\.hit\)/);
  assert.match(source, /Apply the BLAST once, plus any in-range CONCUSSION/);
  assert.match(source, /vehicleCannonMissingEffects/);
  assert.match(source, /Roll or enter positive damage for both BLAST and CONCUSSION/);
});

test('visualizer stages successful trap placements for adjustment before confirmation', () => {
  const visualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  const blastPanel = readFileSync(new URL('../components/tactical/BlastPanel.tsx', import.meta.url), 'utf8');
  const vehicleButton = visualizer.indexOf("{ t: 'spawn', icon: 'car'");
  const trapButton = visualizer.indexOf("{ t: 'blast', icon: 'target'");

  assert.ok(vehicleButton >= 0 && trapButton > vehicleButton);
  assert.match(blastPanel, /PLACE MINES & TRAPS/);
  assert.match(blastPanel, /Search mines and traps/);
  assert.match(blastPanel, /AOE DAMAGE/);
  assert.match(blastPanel, /OPEN AOE DAMAGE/);
  assert.match(visualizer, /traps=\{app\.allWeapons\.filter\(weapon => weapon\.category === 'minesTraps'\)\}/);
  assert.match(visualizer, /onTrapPlacementRequest\(pendingTrapPlacementId, cell\)/);
  assert.match(source, /setPendingLayPlacementCell\(cell\)/);
  assert.match(source, /CHECK SUCCEEDED — PLACE DEVICE/);
  assert.match(source, /initialCell: pendingLayPlacementCell/);
  assert.match(visualizer, /stagePlacement\(pending\.character, false, pending\.initialCell \?\? undefined\)/);
  assert.match(visualizer, /testID="combat-visualizer-confirm-placement"/);
  assert.match(visualizer, /testID="combat-visualizer-cancel-placement"/);
  assert.match(source, /onConfirmTrapPlacement=\{\(character, token\) =>/);
  assert.match(source, /app\.addCharacter\(character\)/);
  assert.match(source, /current\.tokens\.filter\(existing => existing\.characterId !== character\.id\), token/);
});

test('visualizer trap placement is a GM action with no selected-character or AP requirement', () => {
  const visualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  const tapStart = visualizer.indexOf("if (tab === 'blast' && pendingTrapPlacementId)");
  const tapEnd = visualizer.indexOf("if (gm && !targetingStep && hit?.kind === 'token')", tapStart);
  const trapTap = visualizer.slice(tapStart, tapEnd);
  const placementStart = source.indexOf('const resolveLayDeviceAttempt');
  const placementEnd = source.indexOf('// Defend:', placementStart);
  const placement = source.slice(placementStart, placementEnd);

  assert.ok(tapStart >= 0 && tapEnd > tapStart);
  assert.doesNotMatch(trapTap, /p\.attackerId|Select the character placing/);
  assert.match(source, /setPendingLayDeviceIsGmPlacement\(true\)/);
  assert.match(placement, /const gmPlacement = pendingLayDeviceIsGmPlacement/);
  assert.match(placement, /if \(placementActor && !spendAP/);
  assert.match(placement, /deviceOwnerCharacterId = placementActor\?\.id \?\? `gm-placement:\$\{id\}`/);
  assert.match(placement, /ownerCharacterId: deviceOwnerCharacterId/);
  assert.match(source, /GM placement: the GM confirms the Traps check/);
});

test('AOE resolver opens with a configured profile even without an impact or automatic targets', () => {
  const blastPanel = readFileSync(new URL('../components/tactical/BlastPanel.tsx', import.meta.url), 'utf8');
  assert.match(blastPanel, /label="OPEN AOE DAMAGE"[\s\S]*?onPress=\{\(\) => props\.onConfirm\(profile\.id, final\)\}/);
  assert.doesNotMatch(blastPanel, /disabled=\{!props\.impact \|\| !Object\.keys\(final\)\.length\}/);
  assert.match(blastPanel, /choose blast zones there/);
  assert.match(source, /setAreaAttackPreset\(\{ kind: profile\.effects\[0\]\.kind, rawDamage: 0, profileId, targetZones: assignments/);
  assert.match(source, /setShowAreaAttack\(true\)/);
});