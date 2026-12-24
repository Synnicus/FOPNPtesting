import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_TACTICAL_LIGHTING_CONDITION, DEFAULT_TACTICAL_MOON_PHASE,
  isTacticalLightingCondition, isTacticalMoonPhase, tacticalAttackLightPenalty, tacticalLightingPenalty,
} from './combatLighting.ts';
import { createTacticalBoard, isTacticalBoard } from './tacticalBoard.ts';

test('new tactical boards default to clear sunny conditions with no moon penalty', () => {
  const board = createTacticalBoard();
  assert.equal(board.lightingCondition, DEFAULT_TACTICAL_LIGHTING_CONDITION);
  assert.equal(board.moonPhase, DEFAULT_TACTICAL_MOON_PHASE);
  assert.equal(board.weatherPresetId, 'clear_sunny');
  assert.equal(tacticalLightingPenalty(board.lightingCondition, board.moonPhase), 0);
});

test('manual condition penalties and additional moon penalties compose', () => {
  assert.equal(tacticalLightingPenalty('light_clouds', 'none'), 5);
  assert.equal(tacticalLightingPenalty('heavy_rain_dust', 'crescent'), 80);
  assert.equal(tacticalLightingPenalty('total_cave_darkness', 'new'), 240);
});

test('mapped attackers use the map condition while off-map attacks keep their manual setting', () => {
  assert.equal(tacticalAttackLightPenalty({
    mappedAttacker: true,
    manualPenalty: 15,
    condition: 'heavy_rain_dust',
    moonPhase: 'full',
  }), 70);
  assert.equal(tacticalAttackLightPenalty({
    mappedAttacker: false,
    manualPenalty: 35,
    condition: 'heavy_rain_dust',
    moonPhase: 'full',
  }), 35);
});

test('legacy boards and validated weather values remain portable', () => {
  const board = createTacticalBoard();
  const legacyBoard = { ...board };
  delete legacyBoard.lightingCondition;
  delete legacyBoard.moonPhase;
  delete legacyBoard.weatherPresetId;
  assert.equal(isTacticalBoard(legacyBoard), true);

  assert.equal(isTacticalBoard({ ...board, lightingCondition: 'heavy_rain_dust', moonPhase: 'full' }), true);
  assert.equal(isTacticalLightingCondition('heavy_rain_dust'), true);
  assert.equal(isTacticalMoonPhase('full'), true);
  assert.equal(isTacticalBoard({ ...board, lightingCondition: 'monsoon' }), false);
  assert.equal(isTacticalBoard({ ...board, moonPhase: 'eclipse' }), false);
});
