import assert from 'node:assert/strict';
import test from 'node:test';
import { CRITICAL_HIT_TABLE, resolveVehicleCriticalHit } from './criticals.ts';
import { resolveDamagePipeline, resolveDamageProtection } from './attackResolution.ts';
import {
  applyVehicleSystemDamage,
  BUILT_IN_VEHICLES,
  resolveVehiclePerformance,
  resolveVehicleRepairAttempt,
  spawnVehicleCharacter,
  VEHICLE_REPAIR_HOURS,
} from './vehicles.ts';

const repairInput = (overrides: Partial<Parameters<typeof resolveVehicleRepairAttempt>[1]> = {}) => ({
  id: 'repair-attempt-1',
  systemId: 'engine',
  mechanicCharacterId: 'mechanic-1',
  mechanicName: 'Mechanic',
  repairSkill: 75,
  checkRoll: 42,
  repairDice: [4, 5, 6],
  createdAt: '2026-10-19T12:00:00.000Z',
  ...overrides,
});

test('vehicle repair follows the manual: 8 hours, Repair check, and 3d10 capped to one section', () => {
  const vehicle = BUILT_IN_VEHICLES[0];
  const damaged = applyVehicleSystemDamage(vehicle, 'engine', 20);
  const engineBefore = damaged.systems.find(system => system.id === 'engine')!;
  const otherSystemBefore = damaged.systems.find(system => system.id === 'controls')!;

  const result = resolveVehicleRepairAttempt(damaged, repairInput());
  assert.ok(result);
  assert.equal(VEHICLE_REPAIR_HOURS, 8);
  assert.equal(result.record.succeeded, true);
  assert.equal(result.record.rolledRepairHp, 15);
  assert.equal(result.record.restoredHp, 15);
  assert.equal(result.vehicle.systems.find(system => system.id === 'engine')?.currentHp, engineBefore.currentHp + 15);
  assert.deepEqual(result.vehicle.systems.find(system => system.id === 'controls'), otherSystemBefore);
  assert.equal(result.vehicle.repairHistory?.length, 1);
  assert.deepEqual(damaged.systems.find(system => system.id === 'engine'), engineBefore, 'input profile remains unchanged');
});

test('failed vehicle repair checks are logged without restoring HP', () => {
  const damaged = applyVehicleSystemDamage(BUILT_IN_VEHICLES[0], 'engine', 20);
  const hpBefore = damaged.systems.find(system => system.id === 'engine')?.currentHp;
  const result = resolveVehicleRepairAttempt(damaged, repairInput({
    repairSkill: 25,
    checkRoll: 80,
    repairDice: [],
  }));

  assert.ok(result);
  assert.equal(result.record.succeeded, false);
  assert.equal(result.record.restoredHp, 0);
  assert.deepEqual(result.record.repairDice, []);
  assert.equal(result.vehicle.systems.find(system => system.id === 'engine')?.currentHp, hpBefore);
  assert.equal(result.vehicle.repairHistory?.[0]?.checkRoll, 80);
});

test('manual repair dice are applied and recorded without rerolling', () => {
  const damaged = applyVehicleSystemDamage(BUILT_IN_VEHICLES[0], 'engine', 20);
  const result = resolveVehicleRepairAttempt(damaged, repairInput({
    checkRoll: 75,
    repairDice: [2, 8, 10],
  }));

  assert.ok(result);
  assert.equal(result.record.checkRoll, 75);
  assert.deepEqual(result.record.repairDice, [2, 8, 10]);
  assert.equal(result.record.rolledRepairHp, 20);
  assert.deepEqual(result.vehicle.repairHistory?.[0]?.repairDice, [2, 8, 10]);
});

test('vehicle repair respects the Slicks tire HP cap and changes no other system', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const damagedBeforeSlicks = applyVehicleSystemDamage(base, 'tire-1', 6);
  assert.equal(damagedBeforeSlicks.systems.find(system => system.id === 'tire-1')?.currentHp, 4);
  const slicksVehicle = { ...damagedBeforeSlicks, enhancements: ['Slicks'] };
  const tireId = 'tire-1';
  const otherSystemsBefore = slicksVehicle.systems.filter(system => system.id !== tireId);
  const tireBefore = slicksVehicle.systems.find(system => system.id === tireId);
  assert.ok(tireBefore);
  assert.equal(tireBefore.maxHp, 10, 'saved tire retains its base maximum after installing Slicks');
  const resolvedTire = resolveVehiclePerformance(slicksVehicle).systems.find(system => system.id === tireId);
  assert.equal(resolvedTire?.currentHp, 4, 'pre-existing tire damage remains after the cap is lowered');
  assert.equal(resolvedTire?.maxHp, 5, 'Slicks applies its active tire HP cap');

  const result = resolveVehicleRepairAttempt(slicksVehicle, repairInput({
    systemId: tireId,
    repairDice: [10, 10, 10],
  }));

  assert.ok(result);
  assert.equal(result.record.rolledRepairHp, 30);
  assert.equal(result.record.restoredHp, 1, 'restoration stops at the active Slicks tire cap');
  assert.equal(result.vehicle.systems.find(system => system.id === tireId)?.currentHp, 5);
  assert.equal(
    resolveVehiclePerformance(result.vehicle).systems.find(system => system.id === tireId)?.currentHp,
    5,
    'repaired pre-damaged tire stops at the Slicks-adjusted maximum',
  );
  const slicksRemoved = {
    ...result.vehicle,
    enhancements: result.vehicle.enhancements.filter(name => name !== 'Slicks'),
  };
  const restoredTire = resolveVehiclePerformance(slicksRemoved).systems.find(system => system.id === tireId);
  assert.equal(restoredTire?.currentHp, 5, 'removing Slicks preserves the tire HP restored under its cap');
  assert.equal(restoredTire?.maxHp, 10, 'removing Slicks restores the tire base maximum');
  assert.equal(slicksRemoved.systems.find(system => system.id === tireId)?.maxHp, 10, 'repair keeps the saved base maximum');
  assert.deepEqual(
    slicksRemoved.systems.filter(system => system.id !== tireId),
    otherSystemsBefore,
    'removing Slicks leaves every other system unchanged',
  );
  assert.deepEqual(
    result.vehicle.systems.filter(system => system.id !== tireId),
    otherSystemsBefore,
    'all other systems, including Structure, remain unchanged',
  );
  assert.deepEqual(slicksVehicle.systems.find(system => system.id === tireId), tireBefore, 'input profile remains unchanged');
});

test('vehicle repair rejects fractional d100 checks and invalid successful d10 results', () => {
  const damaged = applyVehicleSystemDamage(BUILT_IN_VEHICLES[0], 'engine', 20);

  assert.equal(resolveVehicleRepairAttempt(damaged, repairInput({ checkRoll: 42.5 })), null);
  assert.equal(resolveVehicleRepairAttempt(damaged, repairInput({ repairDice: [4, 5, 11] })), null);
});

test('destroyed or fully repaired vehicle sections cannot be repaired', () => {
  const vehicle = BUILT_IN_VEHICLES[0];
  assert.equal(resolveVehicleRepairAttempt(vehicle, repairInput()), null);
  const destroyed = applyVehicleSystemDamage(vehicle, 'engine', 10_000);
  assert.equal(resolveVehicleRepairAttempt(destroyed, repairInput()), null);
});

test('vehicle critical resolution skips character-only effects but retains damage and armor-bypass rules', () => {
  const defender = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'critical-defender');

  for (const roll of [1, 2, 6, 8, 9]) {
    const entry = CRITICAL_HIT_TABLE.find(candidate => candidate.roll === roll)!;
    const result = resolveVehicleCriticalHit(defender, entry, 'engine');
    assert.ok(result);
    assert.equal(result.character, defender, `${entry.title} does not modify vehicle condition by itself`);
    assert.deepEqual(result.character.vehicle?.systems, defender.vehicle?.systems, `${entry.title} leaves system HP unchanged`);
    assert.equal(result.ignoreCharacterOnlyEffects, true, entry.title);
    assert.deepEqual(result.character.injuries, defender.injuries, entry.title);
    assert.equal(result.character.position, defender.position, entry.title);
    assert.equal(result.character.isKnockedOut, defender.isKnockedOut, entry.title);
    assert.deepEqual(result.character.conditions, defender.conditions, entry.title);
  }

  const tripleDamage = resolveVehicleCriticalHit(
    defender, CRITICAL_HIT_TABLE.find(entry => entry.roll === 3)!, 'engine',
  );
  assert.equal(tripleDamage?.damageMultiplier, 3);
  const scaledDamage = resolveDamagePipeline({
    initialDiceDamage: 10,
    flatDamageBonus: 0,
    criticalMultiplier: tripleDamage?.damageMultiplier ?? 1,
    damageThreshold: 2,
    damageResistance: 50,
  });
  assert.equal(scaledDamage.finalDamage, 14);

  const armorBypass = resolveVehicleCriticalHit(
    defender, CRITICAL_HIT_TABLE.find(entry => entry.roll === 7)!, 'engine',
  );
  assert.equal(armorBypass?.character, defender, 'Bypasses Armor changes damage protection, not vehicle condition');
  assert.deepEqual(armorBypass?.character.vehicle?.systems, defender.vehicle?.systems);
  assert.equal(armorBypass?.bypassesArmor, true);
  assert.equal(armorBypass?.targetSystem.id, 'engine');
  const bypassProtection = resolveDamageProtection({
    baseDT: 5,
    baseDR: 50,
    bypassesArmor: armorBypass?.bypassesArmor,
  });
  assert.deepEqual(
    bypassProtection,
    {
      baseDT: 5,
      baseDR: 50,
      ammoIgnoresDT: false,
      ammoDRModifier: 0,
      ignoredDT: 0,
      defenderDRModifier: 0,
      effectiveDT: 0,
      effectiveDR: 0,
      bypassesArmor: true,
    },
  );
  const bypassDamage = resolveDamagePipeline({
    initialDiceDamage: 10,
    flatDamageBonus: 0,
    criticalMultiplier: 1,
    damageThreshold: bypassProtection.effectiveDT,
    damageResistance: bypassProtection.effectiveDR,
  }).finalDamage;
  const bypassDamagedVehicle = applyVehicleSystemDamage(
    armorBypass!.character.vehicle!, armorBypass!.targetSystem.id, bypassDamage,
  );
  assert.equal(
    bypassDamagedVehicle.systems.find(system => system.id === armorBypass!.targetSystem.id)?.currentHp,
    armorBypass!.targetSystem.currentHp - bypassDamage,
  );
  assert.deepEqual(
    bypassDamagedVehicle.systems.filter(system => system.id !== armorBypass!.targetSystem.id),
    defender.vehicle!.systems.filter(system => system.id !== armorBypass!.targetSystem.id),
    'armor bypass applies its damage only to the selected system, including leaving Structure unchanged',
  );
});

test('vehicle instant death zeros only the selected system in the saved combatant', () => {
  const slicksVehicle = { ...BUILT_IN_VEHICLES[0], enhancements: ['Slicks'] };
  const defender = spawnVehicleCharacter(slicksVehicle, 'critical-instant-death');
  const selectedTire = resolveVehiclePerformance(defender.vehicle!).systems.find(system => system.id === 'tire-1')!;
  const nonTargetSystemsBefore = defender.vehicle!.systems.filter(system => system.id !== selectedTire.id);
  const instantDeath = CRITICAL_HIT_TABLE.find(entry => entry.roll === 10)!;
  const result = resolveVehicleCriticalHit(defender, instantDeath, selectedTire.id);

  assert.ok(result);
  assert.notEqual(result.character, defender, 'the resolver returns an updated combatant to persist');
  assert.deepEqual(result.targetSystem, selectedTire, 'the critical targets the performance-resolved system selected by combat');
  assert.equal(result.targetSystem.currentHp, 5, 'Slicks lowers the tire system HP used for the critical');
  assert.equal(result.targetSystem.maxHp, 5);
  assert.equal(result.character.vehicle?.systems.find(system => system.id === selectedTire.id)?.currentHp, 0);
  assert.deepEqual(
    result.character.vehicle?.systems.filter(system => system.id !== selectedTire.id),
    nonTargetSystemsBefore,
  );
  assert.deepEqual(
    result.character.vehicle?.systems.find(system => system.kind === 'structure'),
    defender.vehicle?.systems.find(system => system.kind === 'structure'),
    'destroying a performance-modified tire does not change vehicle structure',
  );
  assert.equal(result.character.currentHp, defender.currentHp, 'destroying a tire does not destroy vehicle structure');
  assert.equal(result.character.maxHp, defender.maxHp);
  assert.match(result.notes.join(' '), /Tire 1 destroyed by the critical hit/);

  const structureResult = resolveVehicleCriticalHit(defender, instantDeath, 'structure');
  assert.ok(structureResult);
  assert.equal(structureResult.character.currentHp, 0);
  assert.equal(structureResult.character.vehicle?.systems.find(system => system.id === 'structure')?.currentHp, 0);
  assert.equal(
    structureResult.character.vehicle?.systems.find(system => system.id === 'engine')?.currentHp,
    defender.vehicle?.systems.find(system => system.id === 'engine')?.currentHp,
  );
  assert.deepEqual(
    structureResult.character.vehicle?.systems.filter(system => system.id !== 'structure'),
    defender.vehicle?.systems.filter(system => system.id !== 'structure'),
    'destroying Structure leaves every performance-modified subsystem unchanged',
  );
});

test('vehicle instant death on Controls disables steering while leaving Engine operational', () => {
  const defender = spawnVehicleCharacter(
    BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman')!,
    'critical-controls-instant-death',
  );
  const controlsBefore = defender.vehicle!.systems.find(system => system.kind === 'controls')!;
  const engineBefore = defender.vehicle!.systems.find(system => system.kind === 'engine')!;
  const otherSystemsBefore = defender.vehicle!.systems.filter(system => system.id !== controlsBefore.id);
  const instantDeath = CRITICAL_HIT_TABLE.find(entry => entry.roll === 10)!;
  const result = resolveVehicleCriticalHit(defender, instantDeath, controlsBefore.id);

  assert.ok(result);
  assert.equal(result.targetSystem.id, controlsBefore.id);
  assert.equal(result.character.vehicle?.systems.find(system => system.id === controlsBefore.id)?.currentHp, 0);
  assert.deepEqual(
    result.character.vehicle?.systems.filter(system => system.id !== controlsBefore.id),
    otherSystemsBefore,
    'Engine, Structure, and unrelated systems are unchanged',
  );
  assert.deepEqual(
    result.character.vehicle?.systems.find(system => system.kind === 'engine'),
    engineBefore,
    'Engine remains operational after Controls is destroyed',
  );
});

test('vehicle instant death on a tread stops the vehicle and preserves every other system', () => {
  const profile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'm60a2');
  assert.ok(profile, 'the tracked tank test profile exists');
  const movingProfile = { ...profile, inMotion: true };
  const defender = spawnVehicleCharacter(movingProfile, 'critical-tread-instant-death');
  const selectedTread = defender.vehicle!.systems.find(system => system.id === 'tread-1')!;
  const otherSystemsBefore = defender.vehicle!.systems.filter(system => system.id !== selectedTread.id);
  const instantDeath = CRITICAL_HIT_TABLE.find(entry => entry.roll === 10)!;
  const result = resolveVehicleCriticalHit(defender, instantDeath, selectedTread.id);

  assert.ok(result);
  assert.equal(result.character.vehicle?.systems.find(system => system.id === selectedTread.id)?.currentHp, 0);
  assert.equal(result.character.vehicle?.inMotion, false, 'destroying a tread immediately stops a moving vehicle');
  assert.deepEqual(
    result.character.vehicle?.systems.filter(system => system.id !== selectedTread.id),
    otherSystemsBefore,
    'the critical does not alter Structure, Engine, Controls, Drive, or the other tread',
  );
  assert.match(result.notes.join(' '), /Tread 1 destroyed by the critical hit/);
});

test('nonfatal vehicle critical damage is applied only to the combat-selected system', () => {
  const slicksVehicle = { ...BUILT_IN_VEHICLES[0], enhancements: ['Slicks'] };
  const defender = spawnVehicleCharacter(slicksVehicle, 'critical-nonfatal');
  const selectedSystem = resolveVehiclePerformance(defender.vehicle!).systems.find(system => system.id === 'tire-1')!;
  const otherSystemsBefore = defender.vehicle!.systems.filter(system => system.id !== selectedSystem.id);
  const critical = resolveVehicleCriticalHit(
    defender, CRITICAL_HIT_TABLE.find(entry => entry.roll === 3)!, selectedSystem.id,
  );

  assert.ok(critical);
  assert.equal(critical.targetSystem.id, selectedSystem.id, 'the critical uses combat’s performance-resolved system selection');
  assert.equal(critical.damageMultiplier, 3);
  assert.equal(critical.character, defender, 'a nonfatal damage critical does not directly mutate the vehicle');

  const damage = resolveDamagePipeline({
    initialDiceDamage: 1,
    flatDamageBonus: 0,
    criticalMultiplier: critical.damageMultiplier ?? 1,
    damageThreshold: 0,
    damageResistance: 0,
  }).finalDamage;
  const damagedVehicle = applyVehicleSystemDamage(
    critical.character.vehicle!, selectedSystem.id, damage,
  );

  assert.equal(
    resolveVehiclePerformance(damagedVehicle).systems.find(system => system.id === selectedSystem.id)?.currentHp,
    selectedSystem.currentHp - damage,
    'the rolled critical damage is applied to the selected system',
  );
  assert.deepEqual(
    damagedVehicle.systems.filter(system => system.id !== selectedSystem.id),
    otherSystemsBefore,
    'all unselected systems, including Structure, remain unchanged',
  );
});

test('Better Criticals applies its multiplied vehicle damage only to the selected system', () => {
  const defender = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'critical-better-criticals');
  const selectedSystem = resolveVehiclePerformance(defender.vehicle!).systems.find(system => system.id === 'engine')!;
  const unselectedSystemsBefore = defender.vehicle!.systems.filter(system => system.id !== selectedSystem.id);
  const critical = resolveVehicleCriticalHit(
    defender, CRITICAL_HIT_TABLE.find(entry => entry.roll === 3)!, selectedSystem.id,
  );

  assert.ok(critical);
  assert.equal(critical.targetSystem.id, selectedSystem.id, 'the critical retains combat’s selected vehicle system');
  assert.equal(critical.damageMultiplier, 3);

  const damage = resolveDamagePipeline({
    initialDiceDamage: 4,
    flatDamageBonus: 0,
    criticalMultiplier: critical.damageMultiplier * 1.5,
    damageThreshold: 0,
    damageResistance: 0,
  }).finalDamage;
  assert.equal(damage, 18, 'Better Criticals multiplies the nonfatal critical damage by ×1.5');

  const damagedVehicle = applyVehicleSystemDamage(
    critical.character.vehicle!, selectedSystem.id, damage,
  );

  assert.equal(
    damagedVehicle.systems.find(system => system.id === selectedSystem.id)?.currentHp,
    selectedSystem.currentHp - damage,
    'the selected system receives the final Better Criticals damage',
  );
  assert.deepEqual(
    damagedVehicle.systems.filter(system => system.id !== selectedSystem.id),
    unselectedSystemsBefore,
    'every unselected system, including Structure, retains its prior HP',
  );
});

test('nonfatal vehicle critical damage changes Structure only when Structure is selected', () => {
  const defender = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'critical-selected-structure');
  const selectedStructure = resolveVehiclePerformance(defender.vehicle!).systems.find(system => system.kind === 'structure')!;
  const otherSystemsBefore = defender.vehicle!.systems.filter(system => system.id !== selectedStructure.id);
  const critical = resolveVehicleCriticalHit(
    defender, CRITICAL_HIT_TABLE.find(entry => entry.roll === 4)!, selectedStructure.id,
  );

  assert.ok(critical);
  assert.equal(critical.targetSystem.id, selectedStructure.id);
  assert.equal(critical.damageMultiplier, 2);

  const damage = resolveDamagePipeline({
    initialDiceDamage: 1,
    flatDamageBonus: 0,
    criticalMultiplier: critical.damageMultiplier ?? 1,
    damageThreshold: 0,
    damageResistance: 0,
  }).finalDamage;
  const damagedVehicle = applyVehicleSystemDamage(
    critical.character.vehicle!, selectedStructure.id, damage,
  );

  assert.equal(
    resolveVehiclePerformance(damagedVehicle).systems.find(system => system.id === selectedStructure.id)?.currentHp,
    selectedStructure.currentHp - damage,
    'selected Structure receives the critical damage',
  );
  assert.deepEqual(
    damagedVehicle.systems.filter(system => system.id !== selectedStructure.id),
    otherSystemsBefore,
    'selecting Structure does not damage any subsystem',
  );
});

test('vehicle critical resolver leaves non-vehicle combatants for the human critical effects path', () => {
  const vehicleCharacter = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'human-critical-defender');
  const humanCharacter = { ...vehicleCharacter, vehicle: undefined, currentHp: 25 };
  const instantDeath = CRITICAL_HIT_TABLE.find(entry => entry.roll === 10)!;

  assert.equal(resolveVehicleCriticalHit(humanCharacter, instantDeath, 'engine'), null);
});
