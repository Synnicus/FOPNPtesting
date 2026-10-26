import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createVehiclePilotCharacter } from './vehiclePilots.ts';

const spawnPanelPath = new URL('../components/tactical/SpawnPanel.tsx', import.meta.url).pathname;
const spawnPanel = readFileSync(spawnPanelPath, 'utf8');

test('vehicle pilot creation applies the selected race, canonical tags, and driving skill', () => {
  const pilot = createVehiclePilotCharacter({
    id: 'pilot-1',
    name: 'Highwayman Pilot',
    race: 'human',
    drivingSkill: 65,
  });

  assert.equal(pilot.name, 'Highwayman Pilot');
  assert.equal(pilot.type, 'npc');
  assert.equal(pilot.race, 'human');
  assert.deepEqual(pilot.raceTags, ['race-human']);
  assert.equal(pilot.skills.pilot, 65);
  assert.equal(pilot.currentHp, pilot.maxHp);
  assert.equal(pilot.currentAP, pilot.maxAP);
});

test('race-specific pilot protections and natural weapons follow their selected race', () => {
  const ghoul = createVehiclePilotCharacter({
    id: 'ghoul-pilot',
    name: 'Ghoul Driver',
    race: 'ghoul',
    drivingSkill: 50,
  });
  assert.deepEqual(ghoul.raceTags, ['race-ghoul']);
  assert.equal(ghoul.radiationResistance, 60);

  const deathclaw = createVehiclePilotCharacter({
    id: 'deathclaw-pilot',
    name: 'Claw Driver',
    race: 'deathclaw',
    drivingSkill: 80,
  });
  assert.ok(deathclaw.raceTags?.includes('race-deathclaw'));
  assert.ok(deathclaw.raceNaturalWeaponIds?.length);
  assert.ok(deathclaw.naturalProtection);
});

test('vehicle pilot creation rejects invalid names, driving skills, and custom race placeholders', () => {
  const base = { id: 'pilot', name: 'Pilot', race: 'human' as const, drivingSkill: 50 };
  assert.throws(() => createVehiclePilotCharacter({ ...base, name: '  ' }), /pilot name/i);
  assert.throws(() => createVehiclePilotCharacter({ ...base, drivingSkill: 200.5 }), /driving skill/i);
  assert.throws(() => createVehiclePilotCharacter({ ...base, drivingSkill: 0 }), /driving skill/i);
  assert.throws(() => createVehiclePilotCharacter({
    ...base,
    race: 'customRace' as never,
  }), /supported playable race/i);
});

test('vehicle spawn asks about a pilot and only shows the new-pilot form on request', () => {
  assert.doesNotMatch(spawnPanel, /QUICK PILOT/);
  assert.match(spawnPanel, /setPilotName\(`\$\{v\.name\} Pilot`\)/);
  assert.match(spawnPanel, /CREATE NEW PILOT/);
  assert.match(spawnPanel, /DRIVING SKILL 1-200/);
  assert.match(spawnPanel, /pilotRaceOptions\.map/);
  assert.match(spawnPanel, /createVehiclePilotCharacter\(/);
  assert.match(spawnPanel, /assignCrewExclusive\(/);
});
