import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVehicleBlastDamage,
  applyVehicleSystemDamage,
  BUILT_IN_VEHICLES,
  isVehicleSystemElectronic,
  vehicleCanAttemptPilotCheck,
  vehicleCanStartMoving,
  vehicleMovementBlockReason,
  vehicleRequiresImmediatePilotCheck,
  vehicleSystemEffectDescription,
  vehicleSystemLimitations,
  resolveVehiclePerformance,
  spawnVehicleCharacter,
  builtInVehicleCatalogId,
  vehicleProtectionForDamageType,
  vehicleSystemStatus,
  vehicleTargetToHitPenalty,
  vehicleNozBoosterBlockReason,
  PILOT_TERRAINS,
  vehiclePilotTerrainModifier,
  vehicleUpgradeEffects,
  useVehicleNozBooster,
  resolveVehicleCrewAssignments,
  resolveVehicleRepairAttempt,
  vehicleCrashDamageDice,
  normalizePendingVehicleTreadCrashes,
  createUniqueVehicleWeaponSlotId,
  ensureUniqueVehicleWeaponSlotIds,
  getUnavailableVehicleWeaponSlots,
  mountedVehicleWeaponNames,
  resolveMountedVehicleWeaponChoices,
} from './vehicles.ts';
import { BUILT_IN_VEHICLE_WEAPONS } from './vehicleWeapons.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { getWeaponAreaAttack } from './weapons.ts';
import { DEFAULT_SKILLS } from '../context/types.ts';

test('manual vehicle catalog includes 24 profiles with AC defaulted to zero', () => {
  assert.equal(BUILT_IN_VEHICLES.length, 24);
  assert.ok(BUILT_IN_VEHICLES.every(vehicle => vehicle.armorClass === 0));
  assert.ok(BUILT_IN_VEHICLES.every(vehicle => vehicle.systems.length > 0));
});

test('vehicle hit systems are independent and structure HP backs the combatant HP', () => {
  const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  assert.ok(humvee);
  const character = spawnVehicleCharacter(humvee, 'combatant-1');
  assert.equal(character.currentHp, humvee.systems.find(system => system.kind === 'structure')?.maxHp);
  assert.equal(character.maxHp, character.currentHp);
  assert.equal(character.vehicle?.inMotion, true);

  const damaged = applyVehicleSystemDamage(humvee, 'tire-1', 7);
  assert.equal(damaged.systems.find(system => system.id === 'tire-1')?.currentHp, 33);
  assert.equal(damaged.systems.find(system => system.id === 'tire-2')?.currentHp, 40);
  assert.equal(damaged.systems.find(system => system.kind === 'structure')?.currentHp, 300);
});

test('pending tread crash details and original rolls survive a saved-state round trip', () => {
  const vehicle = spawnVehicleCharacter(
    BUILT_IN_VEHICLES.find(candidate => candidate.id === 'corvega_highwayman')!,
    'crash-vehicle',
  );
  const pilot = { id: 'crash-pilot' };
  const passenger = { id: 'crash-passenger' };
  const characters = [pilot, passenger, vehicle] as unknown as Parameters<typeof normalizePendingVehicleTreadCrashes>[1];
  const pending = [{
    id: 'manual-speed-crash',
    vehicleCharacterId: vehicle.id,
    vehicleName: vehicle.name,
    category: vehicle.vehicle!.category,
    speedKph: null,
    wasMoving: true,
    cause: 'tread-failure' as const,
    dismissed: true,
    resolution: {
      speedText: '26',
      occupantIds: [pilot.id, passenger.id],
      restrainedIds: [pilot.id],
      crashRolls: {
        [pilot.id]: {
          damageDice: [2, 7],
          limbCheck: 43,
          headWound: false,
          brokenLimb: true,
          brokenLimbRoll: 8,
          brokenLimbChance: 13,
        },
        [passenger.id]: {
          damageDice: [4, 9],
          limbCheck: 21,
          headWound: false,
          brokenLimb: false,
          brokenLimbRoll: 76,
          brokenLimbChance: 13,
        },
      },
      frameRolls: [3, 10],
      limbLocations: { [pilot.id]: 'leftArm' as const },
      sinkingGearIds: [],
    },
  }];

  const restored = normalizePendingVehicleTreadCrashes(
    JSON.parse(JSON.stringify([...pending, pending[0]])),
    characters,
  );

  assert.deepEqual(restored, pending, 'reload preserves speed, crew, restraint, all rolls, and dismissal');
  assert.equal(restored.length, 1, 'a repeated copy of the pending crash is not restored twice');
});

test('failed Pilot crashes preserve their captured speed and assigned occupants', () => {
  const vehicle = spawnVehicleCharacter(
    BUILT_IN_VEHICLES.find(candidate => candidate.id === 'corvega_highwayman')!,
    'pilot-failure-crash-vehicle',
  );
  const pilot = { id: 'pilot-failure-crash-pilot' };
  const characters = [pilot, vehicle] as unknown as Parameters<typeof normalizePendingVehicleTreadCrashes>[1];
  const [crash] = normalizePendingVehicleTreadCrashes([{
    id: 'failed-pilot-crash',
    vehicleCharacterId: vehicle.id,
    vehicleName: vehicle.name,
    category: vehicle.vehicle!.category,
    speedKph: 37,
    wasMoving: true,
    cause: 'pilot-failure',
    resolution: {
      speedText: '37',
      occupantIds: [pilot.id],
      restrainedIds: [],
      crashRolls: null,
      frameRolls: null,
      limbLocations: {},
      sinkingGearIds: [],
    },
  }], characters);

  assert.ok(crash);
  assert.equal(crash.cause, 'pilot-failure');
  assert.equal(crash.speedKph, 37);
  assert.deepEqual(crash.resolution?.occupantIds, [pilot.id]);
  assert.equal(crash.resolution?.speedText, '37');
});

test('automatic-success repair tools bypass the check but still roll the repair amount', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  assert.ok(base);
  const engine = base.systems.find(system => system.kind === 'engine');
  assert.ok(engine);
  const damaged = applyVehicleSystemDamage(base, engine.id, 8);
  const result = resolveVehicleRepairAttempt(damaged, {
    id: 'tool-repair-attempt',
    systemId: engine.id,
    mechanicCharacterId: 'mechanic-1',
    mechanicName: 'Mechanic',
    repairSkill: 0,
    checkRoll: 0,
    automaticSuccess: true,
    automaticSuccessToolName: 'Repair Token',
    repairDice: [3, 4, 5],
    createdAt: '2026-10-22T12:00:00.000Z',
  });

  assert.ok(result);
  assert.equal(result.record.succeeded, true);
  assert.equal(result.record.automaticSuccess, true);
  assert.equal(result.record.automaticSuccessToolName, 'Repair Token');
  assert.equal(result.record.rolledRepairHp, 12);
  assert.equal(
    result.vehicle.systems.find(system => system.id === engine.id)?.currentHp,
    Math.min(engine.maxHp, engine.currentHp - 8 + 12),
  );
  assert.equal(resolveVehicleRepairAttempt(damaged, {
    id: 'invalid-ordinary-check',
    systemId: engine.id,
    mechanicCharacterId: 'mechanic-1',
    mechanicName: 'Mechanic',
    repairSkill: 100,
    checkRoll: 0,
    repairDice: [3, 4, 5],
    createdAt: '2026-10-22T12:00:00.000Z',
  }), null);
});

test('vehicle blasts damage Structure plus the chosen system, while EMP only damages electronics', () => {
  const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  assert.ok(humvee);
  const structure = humvee.systems.find(system => system.kind === 'structure');
  const engine = humvee.systems.find(system => system.kind === 'engine');
  const tire = humvee.systems.find(system => system.kind === 'tire');
  const tread = humvee.systems.find(system => system.kind === 'tread');
  assert.ok(structure);
  assert.ok(engine);
  assert.ok(tire);

  assert.equal(isVehicleSystemElectronic(structure), false);
  assert.equal(isVehicleSystemElectronic(tire), false);
  if (tread) assert.equal(isVehicleSystemElectronic(tread), false);
  assert.equal(isVehicleSystemElectronic(engine), true);

  const blast = applyVehicleBlastDamage(humvee, 9, engine.id);
  assert.equal(blast.systems.find(system => system.kind === 'structure')?.currentHp, structure.currentHp - 9);
  assert.equal(blast.systems.find(system => system.kind === 'engine')?.currentHp, engine.currentHp - 9);

  const multiSystemBlast = applyVehicleBlastDamage(humvee, 9, [engine.id, tire.id, structure.id]);
  assert.equal(multiSystemBlast.systems.find(system => system.kind === 'structure')?.currentHp, structure.currentHp - 9);
  assert.equal(multiSystemBlast.systems.find(system => system.kind === 'engine')?.currentHp, engine.currentHp - 9);
  assert.equal(multiSystemBlast.systems.find(system => system.id === tire.id)?.currentHp, tire.currentHp - 9);

  const structureOnly = applyVehicleBlastDamage(humvee, 9, structure.id);
  assert.equal(structureOnly.systems.find(system => system.kind === 'structure')?.currentHp, structure.currentHp - 9);

  const empOnStructure = applyVehicleBlastDamage(humvee, 9, structure.id, true);
  const empOnTire = applyVehicleBlastDamage(humvee, 9, tire.id, true);
  assert.deepEqual(empOnStructure, humvee);
  assert.deepEqual(empOnTire, humvee);
  const empOnEngine = applyVehicleBlastDamage(humvee, 9, engine.id, true);
  assert.equal(empOnEngine.systems.find(system => system.kind === 'structure')?.currentHp, structure.currentHp);
  assert.equal(empOnEngine.systems.find(system => system.kind === 'engine')?.currentHp, engine.currentHp - 9);
});

test('spawned vehicles inherit their user-supplied catalog photo', () => {
  const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  assert.ok(humvee);
  const portrait = 'data:image/png;base64,AQID';
  const portraitOffset = { x: 0.4, y: 0.6 };
  const character = spawnVehicleCharacter({
    ...humvee,
    portrait,
    portraitFit: 'contain',
    portraitOffset,
  }, 'photo-test');
  assert.equal(character.portrait, portrait);
  assert.equal(character.vehicle?.portrait, portrait);
  assert.equal(character.portraitFit, 'contain');
  assert.deepEqual(character.portraitOffset, portraitOffset);
});

test('spawned and legacy built-in vehicles retain catalog artwork identity', () => {
  BUILT_IN_VEHICLES.forEach((profile, index) => {
    const spawned = spawnVehicleCharacter(profile, `identity-test-${index}`);
    assert.equal(spawned.vehicle?.builtInCatalogId, profile.id);
    assert.equal(builtInVehicleCatalogId(spawned.vehicle), profile.id);
    assert.equal(builtInVehicleCatalogId({
      ...spawned.vehicle!,
      id: `vehicle-legacy-combatant-${index}`,
      builtInCatalogId: undefined,
    }), profile.id);
    assert.equal(builtInVehicleCatalogId({ ...profile, isCustom: true }), undefined);
  });
});

test('custom copies of built-in vehicles retain source artwork when spawned', () => {
  const source = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(source);
  const copy = {
    ...source,
    id: 'corvega_custom_copy',
    name: `${source.name} (Copy)`,
    isCustom: true,
    builtInCatalogId: source.id,
  };
  const spawned = spawnVehicleCharacter(copy, 'custom-art-copy');
  assert.equal(spawned.vehicle?.isCustom, true);
  assert.equal(spawned.vehicle?.builtInCatalogId, source.id);
  assert.equal(builtInVehicleCatalogId(spawned.vehicle), undefined,
    'art identity must not make a custom copy behave like a built-in vehicle');
});

test('vehicle system is disabled only after losing more than 66 percent of its HP', () => {
  assert.equal(vehicleSystemStatus({ id: 'engine', name: 'Engine', kind: 'engine', currentHp: 34, maxHp: 100 }), 'operational');
  assert.equal(vehicleSystemStatus({ id: 'engine', name: 'Engine', kind: 'engine', currentHp: 33, maxHp: 100 }), 'disabled');
  assert.equal(vehicleSystemStatus({ id: 'engine', name: 'Engine', kind: 'engine', currentHp: 0, maxHp: 100 }), 'destroyed');
});

test('inoperative vehicle systems apply their manual movement and driving consequences', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const damageSystem = (kind: 'engine' | 'controls' | 'drive' | 'tire' | 'structure' | 'tread') => ({
    ...base,
    systems: base.systems.map(system => system.kind === kind
      ? { ...system, currentHp: Math.floor(system.maxHp * 0.33) }
      : system),
  });

  const engineOut = damageSystem('engine');
  assert.equal(resolveVehiclePerformance(engineOut).topSpeedKph, 0);
  assert.equal(resolveVehiclePerformance(engineOut).inMotion, false);
  assert.equal(vehicleCanStartMoving(engineOut), false);
  assert.match(vehicleMovementBlockReason(engineOut) ?? '', /Engine inoperative/);
  assert.match(vehicleSystemEffectDescription(resolveVehiclePerformance(engineOut).systems.find(system => system.kind === 'engine')!) ?? '', /coasts to a halt/);

  const controlsOut = damageSystem('controls');
  assert.equal(vehicleCanStartMoving(controlsOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(controlsOut), false);
  assert.match(vehicleMovementBlockReason(controlsOut) ?? '', /cannot steer/);

  const driveOut = damageSystem('drive');
  assert.equal(resolveVehiclePerformance(driveOut).accelerationKphPerRound, 0);
  assert.equal(resolveVehiclePerformance(driveOut).inMotion, true);
  assert.equal(vehicleCanStartMoving(driveOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(driveOut), true);
  assert.match(vehicleSystemEffectDescription(resolveVehiclePerformance(driveOut).systems.find(system => system.kind === 'drive')!) ?? '', /cannot accelerate/);

  const tireOut = damageSystem('tire');
  assert.equal(resolveVehiclePerformance(tireOut).topSpeedKph, base.topSpeedKph! * 0.25);
  assert.equal(vehicleRequiresImmediatePilotCheck(tireOut), true);
  assert.equal(vehicleCanAttemptPilotCheck(tireOut), true);
  assert.match(vehicleSystemEffectDescription(resolveVehiclePerformance(tireOut).systems.find(system => system.kind === 'tire')!) ?? '', /immediate Pilot roll/);

  const trackedBase = BUILT_IN_VEHICLES.find(vehicle => vehicle.systems.some(system => system.kind === 'tread'));
  assert.ok(trackedBase);
  const treadOut = {
    ...trackedBase,
    systems: trackedBase.systems.map(system => system.kind === 'tread'
      ? { ...system, currentHp: Math.floor(system.maxHp * 0.33) }
      : system),
  };
  assert.equal(resolveVehiclePerformance(treadOut).topSpeedKph, 0);
  assert.equal(resolveVehiclePerformance(treadOut).inMotion, false);
  assert.match(vehicleSystemEffectDescription(resolveVehiclePerformance(treadOut).systems.find(system => system.kind === 'tread')!) ?? '', /treat this as a crash/);

  const structureOut = damageSystem('structure');
  assert.equal(resolveVehiclePerformance(structureOut).topSpeedKph, base.topSpeedKph);
  assert.match(vehicleSystemEffectDescription(resolveVehiclePerformance(structureOut).systems.find(system => system.kind === 'structure')!) ?? '', /fall apart/);
});

test('damaged vehicle systems gate Pilot and NOz actions without hiding moving-target penalties', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const withNoz = { ...base, enhancements: ['NOz Booster'], nitrousTanksAvailable: true };
  const damageSystem = (vehicle: typeof withNoz, kind: 'engine' | 'controls' | 'drive' | 'tire') => ({
    ...vehicle,
    systems: vehicle.systems.map(system => system.kind === kind
      ? { ...system, currentHp: 0 }
      : system),
  });

  const engineOut = damageSystem(withNoz, 'engine');
  assert.equal(vehicleCanStartMoving(engineOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(engineOut), false);
  assert.match(vehicleNozBoosterBlockReason(engineOut) ?? '', /Engine inoperative/);
  assert.equal(resolveVehiclePerformance(engineOut).inMotion, false);
  assert.equal(vehicleTargetToHitPenalty(engineOut), 0);

  const controlsOut = damageSystem(withNoz, 'controls');
  assert.equal(vehicleCanStartMoving(controlsOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(controlsOut), false);
  assert.match(vehicleNozBoosterBlockReason(controlsOut) ?? '', /Controls inoperative/);

  const driveOut = damageSystem(withNoz, 'drive');
  assert.equal(vehicleCanStartMoving(driveOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(driveOut), true);
  assert.match(vehicleNozBoosterBlockReason(driveOut) ?? '', /Drive system inoperative/);
  assert.equal(resolveVehiclePerformance(driveOut).inMotion, true);
  assert.equal(vehicleTargetToHitPenalty(driveOut), -10);

  const tireOut = damageSystem(withNoz, 'tire');
  assert.equal(vehicleRequiresImmediatePilotCheck(tireOut), true);
  assert.equal(vehicleCanAttemptPilotCheck(tireOut), true);
  assert.equal(vehicleNozBoosterBlockReason(tireOut), null);
  assert.equal(vehicleTargetToHitPenalty(tireOut), -10);

  const trackedBase = BUILT_IN_VEHICLES.find(vehicle => vehicle.systems.some(system => system.kind === 'tread'));
  assert.ok(trackedBase);
  const trackedWithNoz = { ...trackedBase, enhancements: ['NOz Booster'], nitrousTanksAvailable: true };
  const treadOut = {
    ...trackedWithNoz,
    systems: trackedWithNoz.systems.map(system => system.kind === 'tread'
      ? { ...system, currentHp: 0 }
      : system),
  };
  assert.equal(vehicleCanStartMoving(treadOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(treadOut), false);
  assert.match(vehicleNozBoosterBlockReason(treadOut) ?? '', /Treads inoperative/);
  assert.equal(resolveVehiclePerformance(treadOut).inMotion, false);
  assert.equal(vehicleTargetToHitPenalty(treadOut), 0);
});

test('vehicle actions and warnings switch at the inoperative HP boundary and recover when repaired', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const engine = base.systems.find(system => system.kind === 'engine');
  assert.ok(engine);
  const withNoz = { ...base, enhancements: ['NOz Booster'], nitrousTanksAvailable: true };
  const setEngineHp = (currentHp: number) => ({
    ...withNoz,
    systems: withNoz.systems.map(system => system.id === engine.id ? { ...system, currentHp } : system),
  });

  const operational = setEngineHp(17); // 34% of the engine's 50 HP.
  assert.equal(vehicleSystemStatus(operational.systems.find(system => system.id === engine.id)!), 'operational');
  assert.equal(vehicleCanAttemptPilotCheck(operational), true);
  assert.equal(vehicleNozBoosterBlockReason(operational), null);
  assert.equal(vehicleSystemEffectDescription(operational.systems.find(system => system.id === engine.id)!), null);

  const inoperative = setEngineHp(16); // 32%: below the 34% operational boundary.
  assert.equal(vehicleSystemStatus(inoperative.systems.find(system => system.id === engine.id)!), 'disabled');
  assert.equal(vehicleCanAttemptPilotCheck(inoperative), false);
  assert.match(vehicleNozBoosterBlockReason(inoperative) ?? '', /Engine inoperative/);
  assert.equal(
    vehicleSystemEffectDescription(inoperative.systems.find(system => system.id === engine.id)!),
    'Vehicle coasts to a halt; it cannot be driven.',
  );

  const repaired = setEngineHp(17);
  assert.equal(vehicleCanAttemptPilotCheck(repaired), true);
  assert.equal(vehicleNozBoosterBlockReason(repaired), null);
  assert.equal(vehicleSystemEffectDescription(repaired.systems.find(system => system.id === engine.id)!), null);
});

test('controls and drive actions, warnings, and descriptions follow the inoperative HP boundary', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const withNoz = { ...base, enhancements: ['NOz Booster'], nitrousTanksAvailable: true };
  const setSystemHp = (kind: 'controls' | 'drive', currentHp: number) => ({
    ...withNoz,
    systems: withNoz.systems.map(system => system.kind === kind
      ? { ...system, currentHp, maxHp: 100 }
      : system),
  });

  const controlsAt34 = setSystemHp('controls', 34);
  const controls34System = controlsAt34.systems.find(system => system.kind === 'controls');
  assert.ok(controls34System);
  assert.equal(vehicleSystemStatus(controls34System), 'operational');
  assert.equal(vehicleCanAttemptPilotCheck(controlsAt34), true);
  assert.equal(vehicleNozBoosterBlockReason(controlsAt34), null);
  assert.equal(vehicleSystemEffectDescription(controls34System), null);

  const controlsBelowThreshold = setSystemHp('controls', 33);
  const controls33System = controlsBelowThreshold.systems.find(system => system.kind === 'controls');
  assert.ok(controls33System);
  assert.equal(vehicleSystemStatus(controls33System), 'disabled');
  assert.equal(vehicleCanAttemptPilotCheck(controlsBelowThreshold), false);
  assert.match(vehicleMovementBlockReason(controlsBelowThreshold) ?? '', /Controls inoperative/);
  assert.match(vehicleNozBoosterBlockReason(controlsBelowThreshold) ?? '', /Controls inoperative/);
  assert.equal(
    vehicleSystemEffectDescription(controls33System),
    'Driver cannot steer or control speed.',
  );

  const controlsRepaired = setSystemHp('controls', 34);
  assert.equal(vehicleCanAttemptPilotCheck(controlsRepaired), true);
  assert.equal(vehicleNozBoosterBlockReason(controlsRepaired), null);
  assert.equal(
    vehicleSystemEffectDescription(controlsRepaired.systems.find(system => system.kind === 'controls')!),
    null,
  );

  const driveAt34 = setSystemHp('drive', 34);
  const drive34System = driveAt34.systems.find(system => system.kind === 'drive');
  assert.ok(drive34System);
  assert.equal(vehicleSystemStatus(drive34System), 'operational');
  assert.equal(vehicleCanAttemptPilotCheck(driveAt34), true);
  assert.equal(vehicleNozBoosterBlockReason(driveAt34), null);
  assert.equal(vehicleSystemEffectDescription(drive34System), null);

  const driveBelowThreshold = setSystemHp('drive', 33);
  const drive33System = driveBelowThreshold.systems.find(system => system.kind === 'drive');
  assert.ok(drive33System);
  assert.equal(vehicleSystemStatus(drive33System), 'disabled');
  assert.equal(vehicleCanAttemptPilotCheck(driveBelowThreshold), true);
  assert.match(vehicleMovementBlockReason(driveBelowThreshold) ?? '', /Drive system inoperative/);
  assert.match(vehicleNozBoosterBlockReason(driveBelowThreshold) ?? '', /Drive system inoperative/);
  assert.equal(
    vehicleSystemEffectDescription(drive33System),
    'Engine still runs, but the vehicle cannot accelerate and begins to coast.',
  );

  const driveRepaired = setSystemHp('drive', 34);
  assert.equal(vehicleCanAttemptPilotCheck(driveRepaired), true);
  assert.equal(vehicleNozBoosterBlockReason(driveRepaired), null);
  assert.equal(
    vehicleSystemEffectDescription(driveRepaired.systems.find(system => system.kind === 'drive')!),
    null,
  );
});

test('stopped vehicles cannot restart with failed controls or drive, and repairs restore distinct actions', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const stoppedWithNoz = {
    ...base,
    enhancements: ['NOz Booster'],
    nitrousTanksAvailable: true,
    inMotion: false,
  };
  const setSystemHp = (vehicle: typeof stoppedWithNoz, kind: 'controls' | 'drive', currentHp: number) => ({
    ...vehicle,
    systems: vehicle.systems.map(system => system.kind === kind
      ? { ...system, currentHp, maxHp: 100 }
      : system),
  });

  const controlsOut = setSystemHp(stoppedWithNoz, 'controls', 33);
  assert.equal(vehicleCanStartMoving(controlsOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(controlsOut), false);
  assert.match(vehicleNozBoosterBlockReason(controlsOut) ?? '', /Controls inoperative/);
  assert.equal(useVehicleNozBooster(controlsOut), null);

  const controlsRepaired = setSystemHp(controlsOut, 'controls', 34);
  assert.equal(vehicleCanStartMoving(controlsRepaired), true);
  assert.equal(vehicleCanAttemptPilotCheck(controlsRepaired), true);
  assert.equal(vehicleNozBoosterBlockReason(controlsRepaired), null);
  const controlsNozStart = useVehicleNozBooster(controlsRepaired);
  assert.ok(controlsNozStart);
  assert.equal(controlsNozStart.inMotion, true);

  const driveOut = setSystemHp(stoppedWithNoz, 'drive', 33);
  assert.equal(vehicleCanStartMoving(driveOut), false);
  assert.equal(vehicleCanAttemptPilotCheck(driveOut), true);
  assert.match(vehicleNozBoosterBlockReason(driveOut) ?? '', /Drive system inoperative/);
  assert.equal(useVehicleNozBooster(driveOut), null);

  const driveRepaired = setSystemHp(driveOut, 'drive', 34);
  assert.equal(vehicleCanStartMoving(driveRepaired), true);
  assert.equal(vehicleCanAttemptPilotCheck(driveRepaired), true);
  assert.equal(vehicleNozBoosterBlockReason(driveRepaired), null);
  const driveNozStart = useVehicleNozBooster(driveRepaired);
  assert.ok(driveNozStart);
  assert.equal(driveNozStart.inMotion, true);
});

test('simultaneous controls and drive failures keep both warnings and restrictions until repaired', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const withNoz = { ...base, enhancements: ['NOz Booster'], nitrousTanksAvailable: true };
  const setSystemHp = (vehicle: typeof withNoz, kind: 'controls' | 'drive', currentHp: number) => ({
    ...vehicle,
    systems: vehicle.systems.map(system => system.kind === kind
      ? { ...system, currentHp, maxHp: 100 }
      : system),
  });

  const bothFailed = setSystemHp(setSystemHp(withNoz, 'controls', 33), 'drive', 33);
  assert.deepEqual(
    vehicleSystemLimitations(bothFailed).map(({ system }) => system.kind),
    ['controls', 'drive'],
  );
  assert.equal(vehicleCanAttemptPilotCheck(bothFailed), false);
  assert.equal(vehicleNozBoosterBlockReason(bothFailed), 'Controls inoperative: driver cannot steer or control speed.');

  const controlsRepaired = setSystemHp(bothFailed, 'controls', 34);
  assert.deepEqual(
    vehicleSystemLimitations(controlsRepaired).map(({ system }) => system.kind),
    ['drive'],
  );
  assert.equal(vehicleCanAttemptPilotCheck(controlsRepaired), true);
  assert.equal(vehicleNozBoosterBlockReason(controlsRepaired), 'Drive system inoperative: vehicle cannot accelerate from a stop.');

  const bothRepaired = setSystemHp(controlsRepaired, 'drive', 34);
  assert.deepEqual(vehicleSystemLimitations(bothRepaired), []);
  assert.equal(vehicleCanAttemptPilotCheck(bothRepaired), true);
  assert.equal(vehicleNozBoosterBlockReason(bothRepaired), null);
});

test('tire Pilot checks begin at the inoperative boundary and clear after repair without blocking NOz', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const tire = base.systems.find(system => system.kind === 'tire');
  assert.ok(tire);
  const withNoz = { ...base, enhancements: ['NOz Booster'], nitrousTanksAvailable: true };
  const setTireHp = (currentHp: number) => ({
    ...withNoz,
    systems: withNoz.systems.map(system => system.id === tire.id ? { ...system, currentHp } : system),
  });

  const justAboveThreshold = setTireHp(4); // 40% HP remains; 60% damage is operational.
  const operationalTire = justAboveThreshold.systems.find(system => system.id === tire.id);
  assert.ok(operationalTire);
  assert.equal(vehicleSystemStatus(operationalTire), 'operational');
  assert.equal(vehicleRequiresImmediatePilotCheck(justAboveThreshold), false);
  assert.equal(vehicleCanAttemptPilotCheck(justAboveThreshold), true);
  assert.equal(vehicleNozBoosterBlockReason(justAboveThreshold), null);
  assert.equal(vehicleSystemEffectDescription(operationalTire), null);

  const inoperative = setTireHp(3); // 70% damage crosses the inoperative boundary.
  const inoperativeTire = inoperative.systems.find(system => system.id === tire.id);
  assert.ok(inoperativeTire);
  assert.equal(vehicleSystemStatus(inoperativeTire), 'disabled');
  assert.equal(vehicleRequiresImmediatePilotCheck(inoperative), true);
  assert.equal(vehicleCanAttemptPilotCheck(inoperative), true);
  assert.equal(vehicleNozBoosterBlockReason(inoperative), null);
  assert.equal(
    vehicleSystemEffectDescription(inoperativeTire),
    'An immediate Pilot roll is required to avoid a crash; top speed is reduced to 25% of normal.',
  );

  const boosted = useVehicleNozBooster({ ...inoperative, inMotion: false });
  assert.ok(boosted);
  assert.equal(boosted.systems.find(system => system.kind === 'engine')?.currentHp, 45);
  assert.equal(boosted.inMotion, true);
  assert.equal(boosted.systems.find(system => system.id === tire.id)?.currentHp, 3);
  assert.equal(vehicleRequiresImmediatePilotCheck(boosted), true);
  assert.equal(
    vehicleSystemEffectDescription(boosted.systems.find(system => system.id === tire.id)!),
    'An immediate Pilot roll is required to avoid a crash; top speed is reduced to 25% of normal.',
  );
  assert.equal(resolveVehiclePerformance(boosted).topSpeedKph, base.topSpeedKph! * 0.25);

  const repaired = setTireHp(4);
  const repairedTire = repaired.systems.find(system => system.id === tire.id);
  assert.ok(repairedTire);
  assert.equal(vehicleRequiresImmediatePilotCheck(repaired), false);
  assert.equal(vehicleCanAttemptPilotCheck(repaired), true);
  assert.equal(vehicleNozBoosterBlockReason(repaired), null);
  assert.equal(vehicleSystemEffectDescription(repairedTire), null);
});

test('crash damage uses one d10 per full 10 KPH for each occupant', () => {
  assert.equal(vehicleCrashDamageDice(0), 0);
  assert.equal(vehicleCrashDamageDice(9), 0);
  assert.equal(vehicleCrashDamageDice(10), 1);
  assert.equal(vehicleCrashDamageDice(29), 2);
  assert.equal(vehicleCrashDamageDice(37), 3);
  assert.equal(vehicleCrashDamageDice(95), 9);
  assert.equal(vehicleCrashDamageDice(-10), 0);
});

test('engine or tread damage stops a moving vehicle, but drive damage allows it to coast', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const system = base.systems.find(candidate => candidate.kind === 'engine');
  const tread = BUILT_IN_VEHICLES.find(vehicle => vehicle.systems.some(candidate => candidate.kind === 'tread'));
  assert.ok(system);
  assert.ok(tread);

  const engineStopped = applyVehicleSystemDamage(base, system.id, system.currentHp);
  assert.equal(engineStopped.inMotion, false);
  assert.equal(vehicleTargetToHitPenalty(engineStopped), 0);

  const drive = base.systems.find(candidate => candidate.kind === 'drive');
  assert.ok(drive);
  const driveCoasting = applyVehicleSystemDamage(base, drive.id, drive.currentHp);
  assert.equal(driveCoasting.inMotion, true);
  assert.equal(resolveVehiclePerformance(driveCoasting).accelerationKphPerRound, 0);

  const damagedTread = tread.systems.find(candidate => candidate.kind === 'tread');
  assert.ok(damagedTread);
  const treadStopped = applyVehicleSystemDamage(tread, damagedTread.id, damagedTread.currentHp);
  assert.equal(treadStopped.inMotion, false);
});

test('vehicle protection has no DT and uses the profile DR for each damage type', () => {
  const vehicle = BUILT_IN_VEHICLES.find(candidate => candidate.id === 'humvee');
  assert.ok(vehicle);
  assert.deepEqual(vehicleProtectionForDamageType(vehicle, 'normal'), { dt: 0, dr: 50 });
  assert.deepEqual(vehicleProtectionForDamageType(vehicle, 'plasma'), { dt: 0, dr: 30 });
});

test('moving-target hit penalty is scoped to vehicle defenders and can be turned off', () => {
  const vehicle = BUILT_IN_VEHICLES.find(candidate => candidate.id === 'humvee');
  assert.ok(vehicle);
  assert.equal(vehicleTargetToHitPenalty(vehicle), -10);
  assert.equal(vehicleTargetToHitPenalty({ ...vehicle, inMotion: false }), 0);
  assert.equal(vehicleTargetToHitPenalty(undefined), 0);
});

test('installed upgrades resolve manual performance without changing the saved base profile', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const customized = {
    ...base,
    topSpeedKph: 100,
    accelerationKphPerRound: 30,
    brakingKphPerRound: 20,
    turningRadiusMeters: 4,
    rangeKm: 100,
    carryingWeightLb: '2,500',
    terrainPilotModifier: 0,
    systems: base.systems.map(system => system.kind === 'tire'
      ? { ...system, currentHp: 8, maxHp: 10 }
      : system),
    enhancements: ['Slicks', 'NOz Booster', 'Reinforced Struts', 'Fuel Cell Converter', 'Antigrav Plates'],
  };
  const performance = resolveVehiclePerformance(customized);

  assert.deepEqual({
    topSpeedKph: performance.topSpeedKph,
    accelerationKphPerRound: performance.accelerationKphPerRound,
    brakingKphPerRound: performance.brakingKphPerRound,
    turningRadiusMeters: performance.turningRadiusMeters,
    rangeKm: performance.rangeKm,
    carryingWeightLb: performance.carryingWeightLb,
    terrainPilotModifier: performance.terrainPilotModifier,
  }, {
    topSpeedKph: 200.5,
    accelerationKphPerRound: 40,
    brakingKphPerRound: 10,
    turningRadiusMeters: 9,
    rangeKm: 150,
    carryingWeightLb: '3,750',
    terrainPilotModifier: -10,
  });
  assert.ok(performance.systems.filter(system => system.kind === 'tire')
    .every(system => system.currentHp === 5 && system.maxHp === 5));
  assert.equal(customized.topSpeedKph, 100);
  assert.equal(customized.systems.find(system => system.kind === 'tire')?.maxHp, 10);

  const tireId = customized.systems.find(system => system.kind === 'tire')?.id;
  assert.ok(tireId);
  const damaged = applyVehicleSystemDamage(customized, tireId, 2);
  assert.equal(resolveVehiclePerformance(damaged).systems.find(system => system.id === tireId)?.currentHp, 3);
  assert.equal(resolveVehiclePerformance(damaged).systems.find(system => system.id === tireId)?.maxHp, 5);
  const slicksRemoved = {
    ...damaged,
    enhancements: damaged.enhancements.filter(name => name !== 'Slicks'),
  };
  assert.equal(resolveVehiclePerformance(slicksRemoved).systems.find(system => system.id === tireId)?.currentHp, 3);
  assert.equal(resolveVehiclePerformance(slicksRemoved).systems.find(system => system.id === tireId)?.maxHp, 10);
});

test('Slicks only affect cars and motorcycles, and antigrav gives no waterborne top-speed bonus', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const truck = { ...base, category: 'truck' as const, enhancements: ['Slicks'] };
  assert.equal(vehicleUpgradeEffects(truck).slicks, false);
  assert.equal(resolveVehiclePerformance(truck).topSpeedKph, truck.topSpeedKph);

  const boat = BUILT_IN_VEHICLES.find(vehicle => vehicle.category === 'boat');
  assert.ok(boat);
  const antigravBoat = { ...boat, enhancements: ['Antigrav Plates'] };
  assert.equal(vehicleUpgradeEffects(antigravBoat).antigravPlates, false);
  assert.equal(resolveVehiclePerformance(antigravBoat).topSpeedKph, boat.topSpeedKph);
});

test('vehicle Pilot checks combine terrain and vehicle modifiers, with Antigrav Plates excepting rockiest ground', () => {
  const humvee = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  const car = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(humvee);
  assert.ok(car);
  const terrain = (label: string) => {
    const entry = PILOT_TERRAINS.find(candidate => candidate.label === label);
    assert.ok(entry, `missing Pilot terrain ${label}`);
    return entry;
  };

  assert.equal(vehiclePilotTerrainModifier(humvee, terrain('Muddy ground')), -5);
  assert.equal(vehiclePilotTerrainModifier(car, terrain('Muddy ground')), -25);

  const antigrav = { ...car, enhancements: ['Antigrav Plates'] };
  assert.equal(vehiclePilotTerrainModifier(antigrav, terrain('Muddy ground')), 0);
  assert.equal(vehiclePilotTerrainModifier(antigrav, terrain('Unbroken road')), 30);
  assert.equal(vehiclePilotTerrainModifier(antigrav, terrain('Rockiest ground')), -30);

  const antigravBoat = { ...BUILT_IN_VEHICLES.find(vehicle => vehicle.category === 'boat')!, enhancements: ['Antigrav Plates'] };
  assert.equal(vehiclePilotTerrainModifier(antigravBoat, terrain('Rolling waves')), -5);
});

test('NOz requires available Nitrous tanks and damages the engine by 5 HP per use', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const withBooster = { ...base, enhancements: ['NOz Booster'] };
  assert.equal(vehicleNozBoosterBlockReason(withBooster), 'NOz Booster requires Nitrous tanks to be installed and available.');
  assert.equal(useVehicleNozBooster(withBooster), null);
  const withTanks = { ...withBooster, nitrousTanksAvailable: true };
  assert.equal(vehicleNozBoosterBlockReason(withTanks), null);
  let used = useVehicleNozBooster({ ...withTanks, inMotion: false });
  assert.ok(used);
  assert.equal(used.systems.find(system => system.kind === 'engine')?.currentHp, 45);
  assert.equal(used.inMotion, true);
  assert.equal(resolveVehiclePerformance(used).topSpeedKph, 160);
  assert.equal(vehicleCanStartMoving(used), true);

  const secondUse = useVehicleNozBooster(used);
  assert.ok(secondUse);
  assert.equal(secondUse.systems.find(system => system.kind === 'engine')?.currentHp, 40);
  assert.equal(secondUse.inMotion, true);
  assert.equal(vehicleCanStartMoving(secondUse), true);

  used = secondUse;
  const thirdUse = useVehicleNozBooster(used);
  assert.ok(thirdUse);
  assert.equal(thirdUse.systems.find(system => system.kind === 'engine')?.currentHp, 35);
  assert.equal(thirdUse.inMotion, true);
  assert.equal(vehicleCanStartMoving(thirdUse), true);
  assert.equal(withTanks.systems.find(system => system.kind === 'engine')?.currentHp, 50);
  const nearInoperative = useVehicleNozBooster({
    ...withTanks,
    inMotion: false,
    systems: withTanks.systems.map(system => system.kind === 'engine' ? { ...system, currentHp: 17 } : system),
  });
  assert.ok(nearInoperative);
  assert.equal(nearInoperative.systems.find(system => system.kind === 'engine')?.currentHp, 12);
  assert.equal(nearInoperative.inMotion, false);
  assert.equal(useVehicleNozBooster({
    ...withTanks,
    systems: withTanks.systems.map(system => system.kind === 'engine' ? { ...system, currentHp: 0 } : system),
  }), null);
  assert.equal(useVehicleNozBooster(base), null);
  assert.equal(vehicleNozBoosterBlockReason(base), 'NOz Booster is not installed.');
  const controls = withTanks.systems.find(system => system.kind === 'controls');
  assert.ok(controls);
  assert.equal(useVehicleNozBooster({
    ...withTanks,
    systems: withTanks.systems.map(system => system.id === controls.id ? { ...system, currentHp: 0 } : system),
  }), null);
});

test('NOz spending the final 5 engine HP stops the vehicle and blocks movement and another boost', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);
  const withNoz = {
    ...base,
    enhancements: ['NOz Booster'],
    nitrousTanksAvailable: true,
    inMotion: true,
    systems: base.systems.map(system => system.kind === 'engine'
      ? { ...system, currentHp: 5, maxHp: 10 }
      : system),
  };

  assert.equal(vehicleNozBoosterBlockReason(withNoz), null);
  assert.equal(vehicleCanStartMoving(withNoz), true);
  const stopped = useVehicleNozBooster(withNoz);
  assert.ok(stopped);
  assert.equal(stopped.systems.find(system => system.kind === 'engine')?.currentHp, 0);
  assert.equal(stopped.inMotion, false);
  assert.equal(vehicleCanStartMoving(stopped), false);
  assert.equal(vehicleNozBoosterBlockReason(stopped), 'Engine inoperative: vehicle cannot move.');
  assert.equal(useVehicleNozBooster(stopped), null);
});

test('mounted vehicle weapons resolve to combat weapons, including duplicate mounts', () => {
  const abrams = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'm1a1_abrams');
  assert.ok(abrams);
  const slots = abrams.weaponSlots ?? [];
  assert.deepEqual(
    slots.map(slot => [slot.weaponId, slot.quantity]),
    [
      ['rheinmetall_120mm_gun', 1],
      ['m2hb', 2],
      ['tow_ii_missile_defense_system', 1],
    ],
  );
  assert.ok(slots.every(slot =>
    BUILT_IN_VEHICLE_WEAPONS.some(weapon => weapon.id === slot.weaponId)
      || slot.weaponId === 'm2hb'
      || slot.weaponId === 'tow_ii_missile_defense_system'));
});

test('mounted weapon choices retain distinct mount labels, assignments, and quantities', () => {
  const vehicle = {
    mountedWeapons: [],
    weaponSlots: [
      { id: 'roof', name: 'Roof turret', weaponId: 'm2hb', quantity: 2 },
      { id: 'side', name: 'Passenger-side pintle', weaponId: 'm2hb', quantity: 1 },
    ],
  };
  const weapons = [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS];
  const choices = resolveMountedVehicleWeaponChoices(vehicle, weapons);

  assert.deepEqual(
    choices.map(({ mount, weapon }) => [mount.id, mount.name, weapon.id, mount.quantity]),
    [
      ['roof', 'Roof turret', 'm2hb', 2],
      ['side', 'Passenger-side pintle', 'm2hb', 1],
    ],
  );
  assert.deepEqual(
    resolveMountedVehicleWeaponChoices(vehicle, weapons, ['side'])
      .map(choice => choice.mount.id),
    ['side'],
  );
});

test('unavailable mounted weapon references are identified without changing mount settings', () => {
  const vehicle = {
    mountedWeapons: [],
    weaponSlots: [
      { id: 'roof', name: 'Roof turret', weaponId: 'deleted-custom-weapon', quantity: 2 },
      { id: 'side', name: 'Side mount', weaponId: 'm2hb', quantity: 1 },
      { id: 'spare', name: 'Spare mount', quantity: 3 },
    ],
  };
  const unavailable = getUnavailableVehicleWeaponSlots(vehicle, [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS]);

  assert.deepEqual(unavailable.map(({ id, name, weaponId, quantity }) => ({ id, name, weaponId, quantity })), [
    { id: 'roof', name: 'Roof turret', weaponId: 'deleted-custom-weapon', quantity: 2 },
  ]);
  const cleared = { ...unavailable[0], weaponId: undefined };
  const reassigned = { ...unavailable[0], weaponId: 'm2hb' };
  for (const repaired of [cleared, reassigned]) {
    assert.equal(repaired.id, 'roof');
    assert.equal(repaired.name, 'Roof turret');
    assert.equal(repaired.quantity, 2);
  }
});

test('cleared or unavailable mounts do not remain in the vehicle weapon summary', () => {
  const slots = [
    { id: 'roof', name: 'Roof turret', weaponId: 'deleted-custom-weapon', quantity: 2 },
    { id: 'side', name: 'Side mount', weaponId: 'm2hb', quantity: 2 },
    { id: 'spare', name: 'Spare mount', quantity: 1 },
  ];
  const weapons = [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS];

  assert.deepEqual(
    mountedVehicleWeaponNames(slots, weapons, new Set(['spare'])),
    ['M2HB ×2'],
  );
  assert.deepEqual(
    mountedVehicleWeaponNames([{ ...slots[0], weaponId: undefined }], weapons, new Set(['roof'])),
    [],
  );
});

test('repeated weapon mount additions receive unique IDs even when generated candidates collide', () => {
  const slots: Array<{ id: string; name: string; weaponId?: string; quantity: number }> = [
    { id: 'mount-1', name: 'Roof mount', weaponId: 'm2hb', quantity: 2 },
  ];
  const addedIds = Array.from({ length: 4 }, () => {
    const id = createUniqueVehicleWeaponSlotId(slots.map(slot => slot.id), 'mount-new');
    slots.push({ id, name: 'New mount', quantity: 1 });
    return id;
  });

  assert.deepEqual(addedIds, ['mount-new', 'mount-new-2', 'mount-new-3', 'mount-new-4']);
  assert.equal(new Set(slots.map(slot => slot.id)).size, slots.length);
});

test('copied weapon mounts get distinct IDs without changing labels, assignments, or quantities', () => {
  const original = { id: 'mount-shared', name: 'Roof mount', weaponId: 'm2hb', quantity: 2 };
  const copied = { ...original };
  const slots = ensureUniqueVehicleWeaponSlotIds([original, copied]);

  assert.notEqual(slots[0].id, slots[1].id);
  assert.deepEqual(
    slots.map(({ name, weaponId, quantity }) => ({ name, weaponId, quantity })),
    [
      { name: 'Roof mount', weaponId: 'm2hb', quantity: 2 },
      { name: 'Roof mount', weaponId: 'm2hb', quantity: 2 },
    ],
  );
});

test('vehicle crew resolution ignores missing, stored, vehicle, and combat-device references', () => {
  const pilot = {
    id: 'crew-pilot',
    name: 'Pilot',
    type: 'pc' as const,
    race: 'human' as const,
    level: 1,
    xp: 0,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    maxHp: 30, currentHp: 30, armorClass: 5, tempAC: 0, maxAP: 7, currentAP: 7,
    position: 'standing' as const, sequence: 10, skills: { ...DEFAULT_SKILLS },
    taggedSkills: [], unspentSkillPoints: 0, perks: [], weaponAmmoStates: [], injuries: [],
    isKnockedOut: false, knockOutRoundsLeft: 0, conditions: [],
    radiationResistance: 0, gasResistance: 0, electricityResistance: 0,
  };
  const storedGunner = { ...pilot, id: 'stored-gunner', inStorage: true };
  const combatDevice = { ...pilot, id: 'combat-device', combatDevice: {
    kind: 'mine' as const, weaponId: 'mine', ownerCharacterId: pilot.id, status: 'armed' as const,
  } };
  const vehicle = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'crew-resolution');
  const crew = resolveVehicleCrewAssignments({
    ...vehicle,
    vehicleCrew: { pilotCharacterId: pilot.id, gunnerCharacterId: storedGunner.id },
  }, [pilot, storedGunner, combatDevice]);

  assert.equal(crew.pilot?.id, pilot.id);
  assert.equal(crew.gunner, null, 'stored crew is not treated as an active gunner');
  assert.deepEqual(resolveVehicleCrewAssignments({
    ...vehicle,
    vehicleCrew: { pilotCharacterId: 'deleted-character', gunnerCharacterId: vehicle.id },
  }, [vehicle]), { pilot: null, gunner: null });
  assert.deepEqual(resolveVehicleCrewAssignments({
    ...vehicle,
    vehicleCrew: { pilotCharacterId: combatDevice.id, gunnerCharacterId: storedGunner.id },
  }, [combatDevice, storedGunner]), { pilot: null, gunner: null });
});

test('vehicle cannon weapon profiles follow the manual damage, range, and AP values', () => {
  const byId = new Map(BUILT_IN_VEHICLE_WEAPONS.map(weapon => [weapon.id, weapon]));
  assert.deepEqual(
    [
      'vehicle_20mm_cannon',
      'vehicle_25mm_cannon',
      'vehicle_m68_105mm_cannon',
      'rheinmetall_120mm_gun',
      'vehicle_152mm_shillelagh',
    ].map(id => {
      const weapon = byId.get(id);
      return [weapon?.damageDieCount, weapon?.damageDie, weapon?.damageBonus, weapon?.rangeNormal, weapon?.apSingle];
    }),
    [
      [8, 10, 40, 500, 4],
      [8, 10, 40, 500, 4],
      [15, 20, 30, 1000, 5],
      [20, 20, 50, 2000, 5],
      [20, 20, 50, 3000, 6],
    ],
  );
});

test('every built-in vehicle cannon resolves to its own blast and concussion profile', () => {
  for (const weapon of BUILT_IN_VEHICLE_WEAPONS) {
    assert.ok(weapon.areaAttackProfileId, `${weapon.name} should reference its area profile`);
    const profile = getWeaponAreaAttack(weapon);
    assert.equal(profile?.profileId, weapon.areaAttackProfileId);
    assert.equal(profile?.kind, 'explosion');
  }
});
