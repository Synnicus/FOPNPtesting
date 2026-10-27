import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const mainScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const visualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');

test('visualizer attack popup shows the to-hit modifiers and resolved hit or miss', () => {
  assert.match(mainScreen, /testID="combat-visualizer-to-hit-breakdown"/);
  for (const modifier of [
    'Base skill',
    'ammoAccuracyModifier.adjustmentText',
    'rangeMod',
    'effectiveLightPenalty',
    'defenderAC',
    'vehicleMotionPenalty',
    'crewAttackPenalty',
    'coverPenalty',
    'weaponBonus',
    'modBonuses.toHit',
    'conditionPenalty',
    'positionBonus',
    'targetedPenalty',
    'perkBonuses.toHit',
    'traitEffects.toHitBonus',
    'strReqPenalty',
    'burstPenalties',
  ]) {
    assert.ok(mainScreen.includes(modifier), `attack breakdown should include ${modifier}`);
  }
  assert.match(mainScreen, /testID="combat-visualizer-attack-outcome"/);
  assert.match(mainScreen, /shot\.isCritFail \? 'CRITICAL FAILURE' : shot\.hit \?/);
  assert.match(mainScreen, /Roll \$\{String\(shot\.roll\)\.padStart\(2, '0'\)\} vs \$\{shot\.chanceToHit\}%/);
});

test('a confirmed hit opens the shared damage calculation in the visualizer popup', () => {
  assert.match(mainScreen, /damageReady=\{attackResolved && shotResults\.some\(shot => shot\.hit\)/);
  assert.match(mainScreen, /damagePopup=\{damageCalculationPanel\}/);
  assert.match(mainScreen, /testID="combat-visualizer-damage-panel"/);
  assert.match(mainScreen, /testID="combat-visualizer-roll-damage"/);
  assert.match(visualizer, /damageReady && \(/);
  assert.match(visualizer, /onPress=\{\(\) => setPopup\('damage'\)\}/);
  assert.match(visualizer, /popup === 'damage' \? p\.damagePopup/);
  assert.match(visualizer, /popup === 'damage' \? 'ROLL FOR DAMAGE'/);
});
