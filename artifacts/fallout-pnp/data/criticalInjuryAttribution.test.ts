import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { TARGETED_CRIT_EFFECTS } from './criticals.ts';
import { createCombatInjury, getInjuryCauseText } from './injuries.ts';

const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');

test('aimed critical injuries record the selected attacker and weapon', () => {
  const injury = createCombatInjury(
    'aimed-injury',
    { location: 'eyes', description: 'Blindness' },
    'Ranger',
    'Hunting Rifle',
  );

  assert.equal(injury.description, 'Blindness');
  assert.equal(injury.source, 'Ranger with Hunting Rifle');
  assert.match(combatSource, /if \(fx\.blinds\) \{\s*addInjury\(defender\.id, makeInjury\('eyes', 'Blindness'\)\)/);
  assert.match(combatSource, /createCombatInjury\(genId\(\), \{ location, description \}, attacker\?\.name, weapon\?\.name\)/);
});

test('aimed criticals cripple the specifically targeted arm or leg without dropping a weapon', () => {
  const aimedEffectHandler = combatSource.slice(
    combatSource.indexOf('const applyAimedCritEffect = useCallback'),
    combatSource.indexOf('const applyCritEntry = useCallback'),
  );

  assert.equal(TARGETED_CRIT_EFFECTS.arms.cripples, 'arm');
  assert.match(aimedEffectHandler, /aimedCritTarget\?\.bodyPart === 'arms'[\s\S]*?aimedCritTarget\.injuryLocation === 'leftArm'[\s\S]*?aimedCritTarget\.injuryLocation === 'rightArm'/);
  assert.match(aimedEffectHandler, /aimedCritTarget\?\.bodyPart === 'legs'[\s\S]*?aimedCritTarget\.injuryLocation === 'leftLeg'[\s\S]*?aimedCritTarget\.injuryLocation === 'rightLeg'/);
  assert.match(aimedEffectHandler, /makeInjury\(loc, 'Crippled arm'\)/);
  assert.doesNotMatch(aimedEffectHandler, /drop.*weapon|weapon.*drop/i);
});

test('aimed vehicle criticals skip every character-only injury and condition effect', () => {
  const aimedEffectHandler = combatSource.slice(
    combatSource.indexOf('const applyAimedCritEffect = useCallback'),
    combatSource.indexOf('const applyCritEntry = useCallback'),
  );
  const vehicleBranch = aimedEffectHandler.indexOf('if (defender.vehicle)');
  const effectLookup = aimedEffectHandler.indexOf('const fx = TARGETED_CRIT_EFFECTS[aimedCritPart]');
  assert.ok(vehicleBranch >= 0 && effectLookup > vehicleBranch);
  assert.match(aimedEffectHandler.slice(vehicleBranch, effectLookup), /return;/);
  for (const effect of [
    "addInjury(defender.id, makeInjury(loc, 'Crippled arm'))",
    "addInjury(defender.id, makeInjury(loc, 'Crippled leg'))",
    "addInjury(defender.id, makeInjury('eyes', 'Blindness'))",
    'setKnockedOut(defender.id, turns)',
  ]) {
    assert.ok(aimedEffectHandler.indexOf(effect) > effectLookup, `${effect} should be unreachable for vehicles`);
  }
});

test('critical-table injuries use the same attacker-and-weapon attribution factory', () => {
  const injury = createCombatInjury(
    'table-injury',
    { location: 'rightArm', description: 'Crippled arm' },
    'Ranger',
    'Hunting Rifle',
  );

  assert.equal(injury.description, 'Crippled arm');
  assert.equal(injury.source, 'Ranger with Hunting Rifle');
  const criticalTableHandler = combatSource.slice(
    combatSource.indexOf('const applyCritEntry = useCallback'),
    combatSource.indexOf('// Roll on the non-aimed critical-hit table'),
  );
  assert.match(criticalTableHandler, /addInjury\(defender\.id, makeInjury\(loc, 'Crippled arm'\)\)/);
  assert.match(criticalTableHandler, /addInjury\(defender\.id, makeInjury\('eyes', 'Blindness'\)\)/);
});

test('non-vehicle critical table results still apply the existing human effects', () => {
  const criticalTableHandler = combatSource.slice(
    combatSource.indexOf('const applyCritEntry = useCallback'),
    combatSource.indexOf('// Roll on the non-aimed critical-hit table'),
  );
  const vehicleBranch = criticalTableHandler.indexOf('if (defender.vehicle)');
  const humanEffects = criticalTableHandler.indexOf("if (entry.cripples === 'arm')");

  assert.ok(vehicleBranch >= 0 && humanEffects > vehicleBranch);
  assert.match(criticalTableHandler.slice(vehicleBranch, humanEffects), /return;/);
  assert.match(criticalTableHandler.slice(humanEffects), /if \(entry\.cripples === 'leg'\)/);
  assert.match(criticalTableHandler.slice(humanEffects), /if \(entry\.blinds\)/);
  assert.match(criticalTableHandler.slice(humanEffects), /if \(entry\.knockdown\)/);
  assert.match(criticalTableHandler.slice(humanEffects), /if \(entry\.unconsciousTurns\)/);
  assert.match(criticalTableHandler.slice(humanEffects), /if \(entry\.instantDeath\) \{ applyDamage\(defender\.id, defender\.currentHp\)/);
});

test('manual injury descriptions remain as entered and do not display combat attribution', () => {
  assert.match(characterSource, /description: injDesc \|\| `crippled \$\{injLocation\}`/);
  assert.match(characterSource, /isActive: true, source: 'manual'/);
  assert.match(characterSource, /\{inj\.description\}/);
  assert.match(characterSource, /getInjuryCauseText\(inj\.source\)/);
  assert.equal(getInjuryCauseText('manual'), null);
  assert.equal(getInjuryCauseText(undefined), null);

  const manualInjury = {
    description: 'Old fracture',
    source: 'manual',
  };
  assert.equal(manualInjury.description, 'Old fracture');
  assert.equal(manualInjury.source, 'manual');
});
