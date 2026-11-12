import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { AP_COSTS, AP_COST_LIST } from './apCosts.ts';

test('Lay Mine costs six AP in the action catalog', () => {
  assert.equal(AP_COSTS.LAYING_MINE, 6);
  assert.equal(AP_COST_LIST.find(action => action.id === 'lay_mine')?.cost, 6);
});

test('placement confirmation shows effective Traps and delegates the roll to the GM', () => {
  const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const modal = source.slice(source.indexOf('function MineTrapPlacementModal'), source.indexOf('function AreaAttackModal'));
  const placement = source.slice(source.indexOf('const resolveLayDeviceAttempt'), source.indexOf('const setVehicleMoving'));
  assert.match(modal, /effectiveTraps/);
  assert.match(modal, /Roll Traps yourself/);
  assert.match(modal, /A successful check opens a movable placement preview/);
  assert.match(modal, /CHECK SUCCEEDED — PLACE DEVICE/);
  assert.match(modal, /CHECK FAILED — SPEND AP, PLACE DISARMED DEVICE/);
  assert.match(placement, /spendAP\(placementActor\.id, AP_COSTS\.LAYING_MINE\)/);
  assert.match(placement, /if \(succeeded \|\| !gmPlacement\) \{/);
  assert.doesNotMatch(modal, /Math\.random|rollDie|rollD10/);
  assert.match(source, /label: 'LAY MINE'.*onPress: handleLayMine/);
  assert.match(modal, /gmPlacement\s*\?\s*'GM placement: the GM confirms the Traps check/);
  assert.match(modal, /gmPlacement \? 'CHECK FAILED — PLACE NOTHING'/);
  assert.match(placement, /if \(placementActor && !spendAP/);
  assert.match(placement, /deviceOwnerCharacterId = placementActor\?\.id \?\? `gm-placement:\$\{id\}`/);
  assert.match(placement, /ownerCharacterId: deviceOwnerCharacterId/);
  assert.match(placement, /setPendingTrapBoardPlacement\(\{\s*character: deviceCharacter,\s*initialCell: pendingLayPlacementCell/);
  assert.match(placement, /setCombatActionMenuDismissRequest\(request => request \+ 1\)/);
  assert.match(placement, /setShowApActions\(false\)/);
});

test('canceling staged Lay Mine placement keeps AP spent but saves no device or token', () => {
  const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const resolveStart = source.indexOf('const resolveLayDeviceAttempt');
  const resolveEnd = source.indexOf('// ─── Injury helpers for crit effects', resolveStart);
  const placement = source.slice(resolveStart, resolveEnd);
  const cancelStart = source.indexOf('onCancelTrapPlacement={() => {');
  const cancelEnd = source.indexOf('onTrapPlacementRequest={', cancelStart);
  const cancellation = source.slice(cancelStart, cancelEnd);

  assert.ok(resolveStart >= 0 && resolveEnd > resolveStart, 'Lay Mine resolution handler should exist');
  assert.ok(cancelStart >= 0 && cancelEnd > cancelStart, 'board placement cancel handler should exist');
  assert.ok(
    placement.indexOf('spendAP(placementActor.id, AP_COSTS.LAYING_MINE)')
      < placement.indexOf('setPendingTrapBoardPlacement({'),
    'the character AP cost must be committed before placement is staged',
  );
  assert.match(placement, /setCombatActionMenuDismissRequest\(request => request \+ 1\)/);
  assert.match(placement, /setShowApActions\(false\)/);
  assert.match(cancellation, /setPendingTrapBoardPlacement\(null\)/);
  assert.doesNotMatch(
    cancellation,
    /app\.addCharacter|app\.updateTacticalBoard|spendAP|restoreAP/,
    'canceling the preview must not save a device or token or refund AP',
  );
});

test('custom editor preserves profile references and supports profile-free legacy damage', () => {
  const source = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
  assert.match(source, /setAreaAttackProfileId\(w\.areaAttackProfileId\)/);
  assert.match(source, /Custom profile/);
  assert.match(source, /category === 'minesTraps' \? 'traps'/);
});