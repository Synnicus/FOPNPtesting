import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { computeInjuryEffects, getEffectiveCripplingInjuries } from './injuries.ts';

const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const combatSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const healedMarkerSource = readFileSync(new URL('../components/HealedInjuryMarker.tsx', import.meta.url), 'utf8');

const special = {
  strength: 5,
  perception: 5,
  endurance: 5,
  charisma: 5,
  intelligence: 5,
  agility: 6,
  luck: 5,
};

const injury = (
  location: 'eyes' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg',
  isActive = true,
) => ({
  id: location,
  location,
  severity: 'crippled' as const,
  description: `crippled ${location}`,
  toHitPenalty: 0,
  skillPenalty: {},
  movementPenalty: 0,
  isActive,
});

const injuries = [
  injury('leftArm'),
  injury('rightArm'),
  injury('leftLeg'),
  injury('rightLeg'),
  injury('eyes'),
];

test('Rabid limb injuries stay out of character-editor hand restrictions and duplicate effect summaries', () => {
  const character = { special, traits: ['rabid'], injuries };
  const effectiveInjuries = getEffectiveCripplingInjuries(character);
  const effects = computeInjuryEffects(character);

  assert.deepEqual(effectiveInjuries.map(({ location }) => location), ['eyes']);
  assert.equal(effects.crippledArms, 0);
  assert.equal(effects.crippledLegs, 0);
  assert.equal(effects.effectiveAgility, special.agility);
  assert.equal(effects.cannotUseWeapons, false);
  assert.equal(effects.cannotUseTwoHanded, false);
  assert.equal(effects.movementApMultiplier, 1);
  assert.equal(effects.oneHexPerRound, false);
  assert.deepEqual(effects.notes, ['Blind: PE 1, attacks at total-darkness penalty']);

  const armStatus = characterSource.slice(
    characterSource.indexOf('const armStatus = useMemo'),
    characterSource.indexOf('// Is a weapon legal for a given hand'),
  );
  assert.match(armStatus, /getEffectiveCripplingInjuries\(char\)/);
  assert.match(armStatus, /crippling\.some\(i => i\.location === 'leftArm'\)/);
  assert.match(armStatus, /crippling\.some\(i => i\.location === 'rightArm'\)/);
  assert.match(armStatus, /\[char\.injuries, char\.traits\]/);

  const weaponPicker = characterSource.slice(
    characterSource.indexOf('{/* Hand picker:'),
    characterSource.indexOf('{/* Equipment selection modals */', characterSource.indexOf('{/* Hand picker:')),
  );
  assert.match(weaponPicker, /weaponLegalForHand\(w, handPick\)/);
  assert.match(weaponPicker, /onSelect=\{w => \{ if \(handPick\) equipHand\(handPick, w\); \}\}/);

  const activeEffectsStart = characterSource.indexOf('>ACTIVE EFFECTS</Text>');
  const activeEffectsEnd = characterSource.indexOf('No active effects.', activeEffectsStart);
  const injuryCards = characterSource.slice(activeEffectsStart, activeEffectsEnd);
  assert.ok(activeEffectsStart >= 0 && activeEffectsEnd > activeEffectsStart);
  assert.match(injuryCards, /char\.injuries\.filter\(inj => inj\.isActive\)\.map\(renderInjuryCard\)/);
  assert.doesNotMatch(injuryCards, /filter\(inj => !inj\.isActive\)/);
  const injuryCard = characterSource.slice(
    characterSource.indexOf('const renderInjuryCard = (inj: Injury) => {'),
    characterSource.indexOf('const hasUnsavedChanges =', characterSource.indexOf('const renderInjuryCard = (inj: Injury) => {')),
  );
  assert.match(injuryCard, /info\.effectText/);
  assert.match(characterSource, />INJURY HISTORY<\/Text>/);
});

test('combat uses shared injury results for Rabid attacks, defender stats, and blindness penalties', () => {
  const character = { special, traits: ['rabid'], injuries };
  const effects = computeInjuryEffects(character);

  assert.equal(effects.cannotUseWeapons, false);
  assert.equal(effects.cannotUseTwoHanded, false);
  assert.equal(effects.effectiveAgility, special.agility);
  assert.equal(effects.blind, true);
  assert.equal(effects.effectivePerception, 1);

  assert.match(combatSource, /const attackerInjury = attackActor \? computeInjuryEffects\(attackActor\) : null/);
  assert.match(combatSource, /const defenderInjury = defender \? computeInjuryEffects\(defender\) : null/);
  assert.match(combatSource, /const cannotUseWeapons = !!attackerInjury\?\.cannotUseWeapons/);
  assert.match(combatSource, /const twoHandedBlocked = !!attackerInjury\?\.cannotUseTwoHanded/);
  assert.match(combatSource, /const attackBlocked = critFailPending \|\| cannotUseWeapons \|\| twoHandedBlocked/);
  assert.match(combatSource, /disabled=\{!canRoll \|\| !!attackBlocked \|\| !attackRollReady\}/);
  assert.match(combatSource, /const injuredAgi = defenderInjury\?\.effectiveAgility/);
  assert.match(combatSource, /const blindDarknessPenalty = attackerInjury\?\.blind \? TOTAL_DARKNESS_PENALTY : 0/);
  assert.match(combatSource, /const activeLightPenalty = tacticalAttackLightPenalty\(\{/);
  assert.match(combatSource, /mappedAttacker: mapLightingApplies/);
  assert.match(combatSource, /const rawLightPenalty = Math\.max\(activeLightPenalty, blindDarknessPenalty\)/);
  assert.match(combatSource, /Math\.round\(rawLightPenalty \* \(1 - perkBonuses\.lightReduction \/ 100\)\)/);
});

test('healed limb records stay inactive in editor and combat while remaining in history', () => {
  const healedInjuries = [
    injury('leftArm', false),
    injury('rightArm', false),
    injury('leftLeg', false),
    injury('rightLeg', false),
  ];

  for (const traits of [[], ['rabid']]) {
    const character = { special, traits, injuries: healedInjuries };
    const effectiveInjuries = getEffectiveCripplingInjuries(character);
    const effects = computeInjuryEffects(character);

    assert.deepEqual(effectiveInjuries, []);
    assert.equal(effects.cannotUseWeapons, false);
    assert.equal(effects.cannotUseTwoHanded, false);
    assert.equal(effects.effectiveAgility, special.agility);
    assert.equal(effects.movementApMultiplier, 1);
    assert.equal(effects.oneHexPerRound, false);

    const armStatus = characterSource.slice(
      characterSource.indexOf('const armStatus = useMemo'),
      characterSource.indexOf('// Is a weapon legal for a given hand'),
    );
    assert.match(armStatus, /getEffectiveCripplingInjuries\(char\)/);
    assert.match(armStatus, /crippling\.some\(i => i\.location === 'leftArm'\)/);
    assert.match(armStatus, /crippling\.some\(i => i\.location === 'rightArm'\)/);

    const attackBlockRules = combatSource.slice(
      combatSource.indexOf('const cannotUseWeapons ='),
      combatSource.indexOf('// Prone attacker cannot make melee/unarmed attacks'),
    );
    assert.match(attackBlockRules, /attackerInjury\?\.cannotUseWeapons/);
    assert.match(attackBlockRules, /attackerInjury\?\.cannotUseTwoHanded/);
    assert.equal(effects.cannotUseWeapons || effects.cannotUseTwoHanded, false);

    assert.equal(character.injuries.length, 4);
    assert.ok(character.injuries.every(injury => !injury.isActive));
  }

  const activeEffectsStart = characterSource.indexOf('>ACTIVE EFFECTS</Text>');
  const activeEffectsEnd = characterSource.indexOf('No active effects.', activeEffectsStart);
  const injuryCards = characterSource.slice(activeEffectsStart, activeEffectsEnd);
  assert.match(injuryCards, /char\.injuries\.filter\(inj => inj\.isActive\)\.map\(renderInjuryCard\)/);
  const historyStart = characterSource.indexOf('testID="character-injury-history"');
  const historyEnd = characterSource.indexOf('</View>', historyStart);
  const injuryHistory = characterSource.slice(historyStart, historyEnd);
  assert.ok(historyStart >= 0 && historyEnd > historyStart);
  assert.match(injuryHistory, /char\.injuries\.filter\(inj => !inj\.isActive\)\.map\(renderInjuryCard\)/);
});

test('healed eye records stay in character history without reducing Perception or attack accuracy', () => {
  const healedEye = injury('eyes', false);

  for (const traits of [[], ['rabid']]) {
    const character = { special, traits, injuries: [healedEye] };
    const effects = computeInjuryEffects(character);

    assert.deepEqual(getEffectiveCripplingInjuries(character), []);
    assert.equal(effects.blind, false);
    assert.equal(effects.effectivePerception, special.perception);
    assert.deepEqual(effects.notes, []);
    assert.equal(character.injuries.length, 1);
    assert.equal(character.injuries[0].location, 'eyes');
    assert.equal(character.injuries[0].isActive, false);

    const blindPenalty = effects.blind ? 200 : 0;
    assert.equal(blindPenalty, 0, 'a healed eye injury does not add the total-darkness attack penalty');
  }

  const activeEffects = computeInjuryEffects({
    special,
    traits: [],
    injuries: [injury('eyes')],
  });
  assert.equal(activeEffects.blind, true);
  assert.equal(activeEffects.effectivePerception, 1);
  assert.match(combatSource, /const blindDarknessPenalty = attackerInjury\?\.blind \? TOTAL_DARKNESS_PENALTY : 0/);
  assert.match(combatSource, /const rawLightPenalty = Math\.max\(activeLightPenalty, blindDarknessPenalty\)/);

  const activeEffectsStart = characterSource.indexOf('>ACTIVE EFFECTS</Text>');
  const activeEffectsEnd = characterSource.indexOf('No active effects.', activeEffectsStart);
  const injuryCards = characterSource.slice(activeEffectsStart, activeEffectsEnd);
  assert.ok(activeEffectsStart >= 0 && activeEffectsEnd > activeEffectsStart);
  assert.match(injuryCards, /char\.injuries\.filter\(inj => inj\.isActive\)\.map\(renderInjuryCard\)/);
  const historyStart = characterSource.indexOf('testID="character-injury-history"');
  const historyEnd = characterSource.indexOf('</View>', historyStart);
  const injuryHistory = characterSource.slice(historyStart, historyEnd);
  assert.ok(historyStart >= 0 && historyEnd > historyStart);
  assert.match(injuryHistory, /char\.injuries\.filter\(inj => !inj\.isActive\)\.map\(renderInjuryCard\)/);
});

test('injury status toggle retains cause text and pairs inactive status with healed marker', () => {
  const injuryCardStart = characterSource.indexOf('const renderInjuryCard = (inj: Injury) => {');
  const injuryCardEnd = characterSource.indexOf('const hasUnsavedChanges =', injuryCardStart);
  const injuryCard = characterSource.slice(injuryCardStart, injuryCardEnd);

  assert.ok(injuryCardStart >= 0 && injuryCardEnd > injuryCardStart);
  assert.match(injuryCard, /item\.id === inj\.id \? \{ \.\.\.item, isActive: !item\.isActive \} : item/);
  assert.match(injuryCard, /<HealedInjuryMarker injury=\{inj\} locale=\{locale\} colors=\{colors\} \/>/);
  assert.match(healedMarkerSource, /if \(injury\.isActive\) return null/);
  assert.match(healedMarkerSource, /translateText\('Healed', locale\)/);
  assert.match(injuryCard, /const causeText = getInjuryCauseText\(inj\.source\)/);
  assert.match(injuryCard, /inj\.description/);
  assert.match(injuryCard, /causeText && \([\s\S]*?character-injury-cause-\$\{inj\.id\}/);
  assert.match(injuryCard, /character-injury-cause-edit-\$\{inj\.id\}/);
});

test('injury cause save and clear update attribution without replacing injury state', () => {
  const saveCauseStart = characterSource.indexOf('const saveInjuryCause = (injuryId: string, cause: string) => {');
  const saveCauseEnd = characterSource.indexOf('const renderInjuryCard = (inj: Injury) => {', saveCauseStart);
  const saveCauseHandler = characterSource.slice(saveCauseStart, saveCauseEnd);
  const injuryCardStart = characterSource.indexOf('const renderInjuryCard = (inj: Injury) => {');
  const injuryCardEnd = characterSource.indexOf('const hasUnsavedChanges =', injuryCardStart);
  const injuryCard = characterSource.slice(injuryCardStart, injuryCardEnd);

  assert.ok(saveCauseStart >= 0 && saveCauseEnd > saveCauseStart);
  assert.match(saveCauseHandler, /setChar\(current => \(\{[\s\S]*?injuries: updateInjuryCause\(current\.injuries, injuryId, cause\)/);
  assert.match(injuryCard, /onPress=\{\(\) => saveInjuryCause\(inj\.id, injuryCauseDraft\)\}/);
  assert.match(injuryCard, /onPress=\{\(\) => saveInjuryCause\(inj\.id, ''\)\}/);
});

test('non-Rabid characters retain normal arm, leg, and weapon restrictions in both screens', () => {
  const character = { special, traits: [], injuries };
  const effects = computeInjuryEffects(character);
  const effectiveInjuries = getEffectiveCripplingInjuries(character);

  assert.equal(effectiveInjuries.length, 5);
  assert.equal(effects.crippledArms, 2);
  assert.equal(effects.crippledLegs, 2);
  assert.equal(effects.effectiveAgility, 1);
  assert.equal(effects.cannotUseWeapons, true);
  assert.equal(effects.cannotUseTwoHanded, true);
  assert.equal(effects.oneHexPerRound, true);
  assert.ok(effects.notes.includes('Both arms crippled: cannot use weapons'));

  const editorRestrictions = characterSource.slice(
    characterSource.indexOf('// Is a weapon legal for a given hand'),
    characterSource.indexOf('// Sync equippedWeaponId to primary'),
  );
  assert.match(editorRestrictions, /if \(bothCrippled\) return false/);
  assert.match(editorRestrictions, /const thisArmCrippled = hand === 'left' \? armStatus\.left : armStatus\.right/);
});
