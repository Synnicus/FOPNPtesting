import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const baseUrl = process.env.COMBAT_SHOT_TRACERS_TEST_BASE_URL;
if (!baseUrl) {
  throw new Error(
    'Set COMBAT_SHOT_TRACERS_TEST_BASE_URL to the running Fallout PnP web preview before running this browser regression.',
  );
}
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const profile = await mkdtemp(path.join(tmpdir(), 'fallout-shot-tracers-'));
let chrome;
let socket;
let nextId = 1;
const pending = new Map();
const browserOutput = [];

function connectCdp(url) {
  socket = new WebSocket(url);
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.consoleAPICalled') {
      browserOutput.push(`${message.params.type}: ${message.params.args
        .map(arg => arg.value ?? arg.description ?? '').join(' ')}`);
    } else if (message.method === 'Runtime.exceptionThrown') {
      browserOutput.push(`exception: ${message.params.exceptionDetails.text}`);
    }
    if (!message.id) return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
}

function cdp(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, description, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(expression);
      if (lastValue) return lastValue;
    } catch {}
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${JSON.stringify(lastValue)}`);
}

async function click(testID) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="${testID}"]');
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected ${testID} to exist`);
}

async function canvasHash() {
  const rect = await evaluate(`(() => {
    const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
    if (!canvas) return null;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return { x: left, y: top, width, height, pixelWidth: canvas.width, pixelHeight: canvas.height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0 && rect.pixelWidth > 0 && rect.pixelHeight > 0,
    `Expected an initialized WebGL board: ${JSON.stringify(rect)}`);
  const screenshot = await cdp('Page.captureScreenshot', {
    format: 'png',
    clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
  });
  return createHash('sha256').update(Buffer.from(screenshot.data, 'base64')).digest('hex');
}

async function closePopup() {
  await click('combat-visualizer-popup-close');
  await waitFor(
    `!document.querySelector('[data-testid="combat-shot-test-attack-popup"]')`,
    'the attack popup to close',
  );
}

async function dragBoard(dx, dy) {
  const rect = await evaluate(`(() => {
    const element = document.querySelector('[data-testid="tactical-3d-board-input"]');
    if (!element) return null;
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  })()`);
  assert.ok(rect && rect.width > 0 && rect.height > 0, 'Expected the rendered 3D board input to be visible');
  const x = rect.left + rect.width * 0.16;
  const y = rect.top + rect.height * 0.82;
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: x + dx, y: y + dy, button: 'left', buttons: 1,
  });
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function runCase(kind, hits, boardMode, index, targetVehicle = false, source = 'local', forceSceneRebuild = false) {
  const targetType = targetVehicle ? 'vehicle' : 'character';
  const id = `shot-${boardMode}-${kind}-${targetType}-${index}`;
  const shotNow = await evaluate('Date.now()');
  await click('combat-hud-attack');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-shot-test-attack-popup"]')`,
    'the real combat visualizer attack popup to open',
  );
  const sceneBuildsBeforeShot = boardMode === '3D'
    ? await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0')
    : null;
  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-scenario', {
    detail: {
      id: ${JSON.stringify(id)},
      kind: ${JSON.stringify(kind)},
      hits: ${JSON.stringify(hits)},
      boardMode: ${JSON.stringify(boardMode)},
      targetVehicle: ${targetVehicle},
      source: ${JSON.stringify(source)},
      forceSceneRebuild: ${forceSceneRebuild},
      now: ${shotNow},
    },
  }))`);
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes(${JSON.stringify(id)})`,
    `${kind} ${boardMode} test attack to update the popup`,
  );
  if (boardMode === '2D') {
    const floatingLabel = await waitFor(
      `(() => {
        const overlay = document.querySelector('[data-testid="tactical-floating-combat-text-browser-floating-${id}"]');
        const text = overlay?.querySelector('*');
        if (!overlay || !text) return null;
        const style = getComputedStyle(text);
        return JSON.stringify({
          text: overlay.textContent,
          fontSize: style.fontSize,
          backgroundColor: style.backgroundColor,
          fontFamily: style.fontFamily,
        });
      })()`,
      'the 2D floating combat text to render in its readable screen-space style',
    );
    const label = JSON.parse(floatingLabel);
    assert.equal(label.fontSize, '12px', '2D floating text should keep the 3D renderer font size');
    assert.notEqual(label.backgroundColor, 'rgba(0, 0, 0, 0)', '2D floating text should have a solid backing');
    assert.match(label.fontFamily, /Inter_700Bold/);
  }
  if (boardMode === '3D') {
    const expectedBuildCount = sceneBuildsBeforeShot + (forceSceneRebuild ? 1 : 0);
    await waitFor(
      `(globalThis.__falloutPnp3dSceneBuildCount ?? 0) === ${expectedBuildCount}`,
      'the 3D scene to settle after the attack update',
    );
    const sceneBuildsAfterShot = await evaluate('globalThis.__falloutPnp3dSceneBuildCount ?? 0');
    assert.equal(
      sceneBuildsAfterShot,
      expectedBuildCount,
      forceSceneRebuild
        ? 'the requested scene reset should happen once without losing the active shot'
        : 'an attack result and target change must not rebuild the 3D map scene',
    );
  }
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-defender-is-vehicle"]')?.textContent === ${JSON.stringify(String(targetVehicle))}`,
    `${targetType} defender to be selected`,
  );
  const defenderId = await evaluate(
    `document.querySelector('[data-testid="combat-shot-test-defender-id"]').textContent`,
  );

  for (let shot = 0; shot < hits.length; shot += 1) {
    const outcome = await waitFor(
      `document.querySelector('[data-testid="combat-shot-test-outcome-${shot + 1}"]')?.textContent.includes(${JSON.stringify(hits[shot] ? 'HIT' : 'MISS')})`,
      `attack popup to show shot ${shot + 1} as ${hits[shot] ? 'HIT' : 'MISS'}`,
    );
    assert.equal(outcome, true);
  }

  const expectedFrames = hits.map((_, shot) => `${id}-${shot}`);
  const frameExpression = `(() => {
    const frames = ${JSON.stringify(expectedFrames)}.map(id =>
      (window.__combatShotFrames ?? []).find(item => item.id === id),
    );
    const ready = frames.every((frame, index) => !!frame && (${JSON.stringify(hits)}[index]
      ? frame.flashOpacity > 0
      : (frame.projectileVisible || frame.beamVisible) && frame.progress >= 1));
    return ready ? JSON.stringify(frames) : null;
  })()`;
  const frameSnapshot = await waitFor(
    frameExpression,
    `${boardMode} renderer to show the ${kind} hit or miss effect`,
  ).catch(async error => {
    if (boardMode === '3D') {
      console.error(`Last 3D frames: ${JSON.stringify(await evaluate('window.__combatShotFrames ?? null'))}`);
      console.error(`Recent browser output: ${browserOutput.slice(-20).join('\n')}`);
    }
    throw error;
  });
  let frames = JSON.parse(frameSnapshot);
  for (let shot = 0; shot < hits.length; shot += 1) {
    const frame = frames.find(item => item.id === expectedFrames[shot]);
    assert.equal(frame.hit, hits[shot], `${boardMode} ${kind} shot ${shot + 1}: outcome should reach the board`);
    if (hits[shot]) {
      assert.ok(frame.flashOpacity > 0,
        `${boardMode} ${kind} hit should flash the defender red; frame=${JSON.stringify(frame)}`);
      assert.ok(frame.beamVisible || frame.projectileVisible || frame.progress >= 1,
        `${boardMode} ${kind} hit should reach the defender`);
      if (boardMode === '3D') {
        assert.equal(frame.flashVisible, true, `3D ${kind} hit flash mesh should be rendered`);
        assert.ok(frame.flashMeshOpacity > 0, `3D ${kind} hit flash mesh should have visible opacity`);
        assert.deepEqual(frame.position, frame.target, `3D ${kind} hit should stop at the defender`);
        const canvasSize = await evaluate(`(() => {
          const canvas = document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas');
          const bounds = canvas?.getBoundingClientRect();
          return bounds ? { width: bounds.width, height: bounds.height } : null;
        })()`);
        assert.ok(frame.targetScreen && canvasSize
          && frame.targetScreen.x >= 0 && frame.targetScreen.x <= canvasSize.width
          && frame.targetScreen.y >= 0 && frame.targetScreen.y <= canvasSize.height,
        `3D ${kind} hit flash should project onto the visible board`);
        assert.ok(frame.flashScreen
          && Math.hypot(frame.flashScreen.x - frame.targetScreen.x, frame.flashScreen.y - frame.targetScreen.y) < 1,
        `3D ${targetType} ${kind} hit flash should be centered on its defender`);
      }
    } else {
      const along = (frame.position.x - frame.target.x) * (frame.end.x - frame.target.x)
        + (frame.position.y - frame.target.y) * (frame.end.y - frame.target.y)
        + (frame.position.z - frame.target.z) * (frame.end.z - frame.target.z);
      assert.ok(along > 0, `${boardMode} ${kind} miss should pass behind the defender`);
      assert.ok(frame.projectileVisible || frame.beamVisible,
        `${boardMode} ${kind} miss should remain visible while overshooting`);
      if (boardMode === '3D') {
        assert.ok(frame.positionScreen?.x >= 0 && frame.positionScreen?.y >= 0,
          `3D ${kind} miss should project to a visible board position`);
      }
    }
  }

  if (boardMode === '2D') {
    for (let shotIndex = 0; shotIndex < expectedFrames.length; shotIndex += 1) {
      if (hits[shotIndex]) continue;
      const shot = expectedFrames[shotIndex];
      const found = await evaluate(`(() => {
        const effect = document.querySelector('[data-testid="tactical-shot-${shot}"]');
        return !!effect && !!effect.querySelector('path, circle');
      })()`);
      assert.equal(found, true, `2D ${kind} shot ${shot} should have an SVG tracer or beam`);
    }
    if (hits.some(Boolean)) {
      const flashDetails = await evaluate(`(() => {
        const flash = document.querySelector('[data-testid="tactical-hit-flash-${defenderId}"]');
        return flash ? { tag: flash.tagName.toLowerCase(), fill: flash.getAttribute('fill'),
          opacity: flash.getAttribute('fill-opacity') } : null;
      })()`);
      assert.ok(flashDetails, `2D ${targetType} ${kind} hit should render a defender flash`);
      if (targetVehicle) {
        assert.equal(flashDetails.tag, 'rect', '2D vehicle hits should use the vehicle-shaped flash');
      }
      assert.equal(flashDetails.fill, '#ff3038', `2D ${targetType} ${kind} hit flash should be red`);
      const opacity = flashDetails.opacity;
      assert.ok(Number(opacity) > 0, `2D ${kind} hit should show a red flash on the defender`);
    }
  }
  await closePopup();
  if (boardMode === '3D') {
    const effectHash = await canvasHash();
    const blankHash = await evaluate('window.__combatShotBlankCanvasHash');
    assert.notEqual(effectHash, blankHash,
      `3D ${kind} ${hits.map(hit => hit ? 'hit' : 'miss').join('/')} should change the rendered board`);
  }

  // Let each miss complete its overshoot fade, then verify the renderer removes
  // the projectile instead of leaving a tracer stuck on the board.
  if (hits.some(hit => !hit)) {
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${shotNow + 300} },
    }))`);
    const cleanupExpression = boardMode === '3D'
      ? `(${JSON.stringify(expectedFrames)}).every((id, index) =>
          ${JSON.stringify(hits)}[index]
            || !(window.__combatShotFrames ?? []).some(frame => frame.id === id))`
      : `(${JSON.stringify(expectedFrames)}).every((id, index) =>
          ${JSON.stringify(hits)}[index]
            || (window.__combatShotFrames ?? []).some(frame =>
              frame.id === id && !frame.projectileVisible && !frame.beamVisible && frame.opacity === 0))`;
    await waitFor(
      cleanupExpression,
      `${boardMode} misses to finish their fade`,
    );
    frames = await evaluate('window.__combatShotFrames');
    for (let shot = 0; shot < hits.length; shot += 1) {
      if (hits[shot]) continue;
      if (boardMode === '2D') {
        const frame = frames.find(item => item.id === expectedFrames[shot]);
        assert.ok(frame && !frame.projectileVisible && !frame.beamVisible && frame.opacity === 0,
          `${boardMode} ${kind} miss should disappear after passing the defender`);
        const lingering = await evaluate(
          `!!document.querySelector('[data-testid="tactical-shot-${expectedFrames[shot]}"]')`,
        );
        assert.equal(lingering, false, `2D ${kind} miss should be removed after its fade`);
      } else {
        assert.equal(frames.some(item => item.id === expectedFrames[shot]), false,
          `3D ${targetType} ${kind} miss effect should be removed after its fade`);
      }
    }
  }

  console.log(`${boardMode}: ${kind} ${hits.map(hit => hit ? 'hit' : 'miss').join('/')} passed`);
}

async function readTokenMotion(characterId, boardMode) {
  const snapshot = await evaluate(`(() => {
    if (${JSON.stringify(boardMode)} === '3D') {
      const frame = (window.__combatMotionFrames ?? []).find(item =>
        item.characterId === ${JSON.stringify(characterId)});
      return frame ? { x: frame.x, y: frame.z } : null;
    }
    const token = document.querySelector('[data-testid="tactical-board-token-' + ${JSON.stringify(characterId)} + '"]');
    const transform = token?.getAttribute('transform') ?? '';
    const match = transform.match(/translate\\(([-\\d.e]+)[,\\s]+([-\\d.e]+)\\)/);
    return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
  })()`);
  assert.ok(snapshot && Number.isFinite(snapshot.x) && Number.isFinite(snapshot.y),
    `Expected rendered ${boardMode} token motion for ${characterId}; got ${JSON.stringify(snapshot)}`);
  return snapshot;
}

function motionDelta(before, after) {
  return { x: after.x - before.x, y: after.y - before.y };
}

async function runCombatMotionCase(boardMode, attackType, hit, source = 'local', motionOnly = false) {
  const id = `motion-${boardMode}-${attackType}-${hit ? 'hit' : 'miss'}-${source}${motionOnly ? '-motion-only' : ''}`;
  await click('combat-hud-attack');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-shot-test-attack-popup"]')`,
    `${boardMode} ${attackType} attack popup to open`,
  );
  const now = await evaluate('Date.now()');
  const defenderId = await evaluate(
    `document.querySelector('[data-testid="combat-shot-test-defender-id"]').textContent`,
  );
  const attackerStart = await readTokenMotion(attackerId, boardMode);
  const defenderStart = await readTokenMotion(defenderId, boardMode);
  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-scenario', {
    detail: {
      id: ${JSON.stringify(id)},
      attackType: ${JSON.stringify(attackType)},
      kind: 'ballistic',
      hits: [${hit}],
      boardMode: ${JSON.stringify(boardMode)},
      now: ${now},
      motionTiming: true,
      source: ${JSON.stringify(source)},
      motionOnly: ${JSON.stringify(motionOnly)},
    },
  }))`);
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes(${JSON.stringify(id)})`,
    `${boardMode} ${attackType} ${hit ? 'hit' : 'miss'} scenario to load`,
  );
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-outcome-1"]')?.textContent.includes(${JSON.stringify(hit ? 'HIT' : 'MISS')})`,
    `${attackType} attack result to appear`,
  );

  const epsilon = boardMode === '3D' ? 0.01 : 0.25;
  if (attackType === 'ranged') {
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${now + 30} },
    }))`);
    const recoilSnapshot = await waitFor(
      `(() => {
        const id = ${JSON.stringify(attackerId)};
        const threshold = ${epsilon};
        if (${JSON.stringify(boardMode)} === '3D') {
          const frame = (window.__combatMotionFrames ?? []).find(item => item.characterId === id);
          return frame && Math.hypot(frame.x, frame.z) > threshold ? JSON.stringify({ x: frame.x, y: frame.z }) : null;
        }
        const token = document.querySelector('[data-testid="tactical-board-token-' + id + '"]');
        const match = (token?.getAttribute('transform') ?? '').match(/translate\\(([-\\d.e]+)[,\\s]+([-\\d.e]+)\\)/);
        if (!match) return null;
        const dx = Number(match[1]) - ${attackerStart.x};
        const dy = Number(match[2]) - ${attackerStart.y};
        return Math.hypot(dx, dy) > threshold ? JSON.stringify({ x: dx, y: dy }) : null;
      })()`,
      `${boardMode} ranged ${hit ? 'hit' : 'miss'} recoil`,
    );
    const recoil = JSON.parse(recoilSnapshot);
    assert.ok(recoil.x < -epsilon,
      `${boardMode} ranged recoil should move the attacker away from the defender: ${JSON.stringify(recoil)}`);

    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${now + 180} },
    }))`);
    await delay(100);
    const beforeImpact = motionDelta(defenderStart, await readTokenMotion(defenderId, boardMode));
    assert.ok(Math.hypot(beforeImpact.x, beforeImpact.y) <= epsilon,
      `${boardMode} ranged defender should not shake before projectile impact: ${JSON.stringify(beforeImpact)}`);

    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${now + 250} },
    }))`);
  } else {
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${now + 80} },
    }))`);
    const lungeSnapshot = await waitFor(
      `(() => {
        const id = ${JSON.stringify(attackerId)};
        const threshold = ${epsilon};
        if (${JSON.stringify(boardMode)} === '3D') {
          const frame = (window.__combatMotionFrames ?? []).find(item => item.characterId === id);
          return frame && frame.x > threshold ? JSON.stringify({ x: frame.x, y: frame.z }) : null;
        }
        const token = document.querySelector('[data-testid="tactical-board-token-' + id + '"]');
        const match = (token?.getAttribute('transform') ?? '').match(/translate\\(([-\\d.e]+)[,\\s]+([-\\d.e]+)\\)/);
        if (!match) return null;
        const dx = Number(match[1]) - ${attackerStart.x};
        const dy = Number(match[2]) - ${attackerStart.y};
        return dx > threshold ? JSON.stringify({ x: dx, y: dy }) : null;
      })()`,
      `${boardMode} melee ${hit ? 'hit' : 'miss'} lunge`,
    );
    const lunge = JSON.parse(lungeSnapshot);
    assert.ok(lunge.x > epsilon,
      `${boardMode} melee lunge should move toward the defender: ${JSON.stringify(lunge)}`);
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${now + 150} },
    }))`);
    await delay(100);
    const beforeImpact = motionDelta(defenderStart, await readTokenMotion(defenderId, boardMode));
    assert.ok(Math.hypot(beforeImpact.x, beforeImpact.y) <= epsilon,
      `${boardMode} melee defender should not shake before impact: ${JSON.stringify(beforeImpact)}`);
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${now + 200} },
    }))`);
  }

  if (hit) {
    const shakeSnapshot = await waitFor(
      `(() => {
        const id = ${JSON.stringify(defenderId)};
        const threshold = ${epsilon};
        if (${JSON.stringify(boardMode)} === '3D') {
          const frame = (window.__combatMotionFrames ?? []).find(item => item.characterId === id);
          return frame && Math.hypot(frame.x, frame.z) > threshold ? JSON.stringify({ x: frame.x, y: frame.z }) : null;
        }
        const token = document.querySelector('[data-testid="tactical-board-token-' + id + '"]');
        const match = (token?.getAttribute('transform') ?? '').match(/translate\\(([-\\d.e]+)[,\\s]+([-\\d.e]+)\\)/);
        if (!match) return null;
        const dx = Number(match[1]) - ${defenderStart.x};
        const dy = Number(match[2]) - ${defenderStart.y};
        return Math.hypot(dx, dy) > threshold ? JSON.stringify({ x: dx, y: dy }) : null;
      })()`,
      `${boardMode} ${attackType} hit impact shake`,
    );
    const shake = JSON.parse(shakeSnapshot);
    assert.ok(Math.abs(shake.x) <= epsilon * 2 && Math.abs(shake.y) > epsilon,
      `${boardMode} defender shake should follow its 90-degree facing: ${JSON.stringify(shake)}`);
  } else {
    await delay(100);
    const shake = motionDelta(defenderStart, await readTokenMotion(defenderId, boardMode));
    assert.ok(Math.hypot(shake.x, shake.y) <= epsilon,
      `${boardMode} ${attackType} miss must not shake the defender: ${JSON.stringify(shake)}`);
  }

  await closePopup();
  await evaluate(`window.dispatchEvent(new Event('combat-shot-tracers-test-clear'))`);
  await delay(100);
  console.log(`${boardMode}: ${attackType} ${hit ? 'hit' : 'miss'} motion and impact timing passed`);
}

async function runRemoteMeleeHitMissSequence() {
  const boardMode = '3D';
  const epsilon = 0.01;
  await click('combat-hud-attack');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-shot-test-attack-popup"]')`,
    'the attack popup to open for consecutive remote melee events',
  );
  const attackerId = await evaluate(
    `document.querySelector('[data-testid="combat-shot-test-attacker-id"]').textContent`,
  );
  const defenderId = await evaluate(
    `document.querySelector('[data-testid="combat-shot-test-defender-id"]').textContent`,
  );
  const defenderStart = await readTokenMotion(defenderId, boardMode);
  const startedAt = await evaluate('Date.now()');
  const dispatchMelee = (id, hit, now, appendRemoteMelee = false) => evaluate(`window.dispatchEvent(
    new CustomEvent('combat-shot-tracers-test-scenario', {
      detail: {
        id: ${JSON.stringify(id)},
        attackType: 'melee',
        kind: 'ballistic',
        hits: [${hit}],
        boardMode: '3D',
        now: ${now},
        motionTiming: true,
        source: 'remote',
        appendRemoteMelee: ${appendRemoteMelee},
      },
    }),
  )`);
  await dispatchMelee('remote-melee-sequence-hit', true, startedAt);
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes('remote-melee-sequence-hit')`,
    'the remote melee hit to load',
  );
  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
    detail: { now: ${startedAt + 200} },
  }))`);
  const hitShake = await waitFor(
    `(() => {
      const frame = (window.__combatMotionFrames ?? []).find(item =>
        item.characterId === ${JSON.stringify(defenderId)});
      return frame && Math.hypot(frame.x, frame.z) > ${epsilon}
        ? JSON.stringify({ x: frame.x, z: frame.z })
        : null;
    })()`,
    'the remote melee hit to shake its defender',
  );
  assert.ok(Math.hypot(JSON.parse(hitShake).x, JSON.parse(hitShake).z) > epsilon,
    `The first remote melee hit should shake its defender: ${hitShake}`);

  await dispatchMelee('remote-melee-sequence-miss', false, startedAt + 200, true);
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes('remote-melee-sequence-miss')`,
    'the remote melee miss to replace the previous attack',
  );
  await delay(100);
  const missShake = motionDelta(defenderStart, await readTokenMotion(defenderId, boardMode));
  assert.ok(Math.hypot(missShake.x, missShake.y) <= epsilon,
    `A newer remote melee miss must clear the previous hit shake: ${JSON.stringify(missShake)}`);

  await closePopup();
  await evaluate(`window.dispatchEvent(new Event('combat-shot-tracers-test-clear'))`);
  await delay(100);
  console.log('3D: consecutive remote melee hit/miss events replace the previous defender shake');
}

async function runCameraMovementCase() {
  const id = 'shot-camera-motion-3d';
  const shotNow = await evaluate('Date.now()');
  await click('combat-hud-attack');
  await waitFor(
    `!!document.querySelector('[data-testid="combat-shot-test-attack-popup"]')`,
    'the attack popup to open for the moving-camera shots',
  );
  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-scenario', {
    detail: {
      id: ${JSON.stringify(id)},
      kind: 'ballistic',
      hits: [true, false],
      boardMode: '3D',
      now: ${shotNow},
      inFlight: true,
    },
  }))`);
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes(${JSON.stringify(id)})`,
    'the moving-camera attack to load',
  );
  await waitFor(
    `(() => {
      const frames = ['${id}-0', '${id}-1'].map(id =>
        (window.__combatShotFrames ?? []).find(frame => frame.id === id),
      );
      return frames.every(frame => frame?.progress > 0 && frame.progress < 1
        && (frame.projectileVisible || frame.beamVisible))
        ? JSON.stringify(frames)
        : null;
    })()`,
    'both shots to be in flight before moving the camera',
  );
  await closePopup();

  const beforeMove = JSON.parse(await evaluate(`JSON.stringify(
    (window.__combatShotFrames ?? []).filter(frame => frame.id.startsWith('${id}-')),
  )`));
  const beforeTarget = beforeMove[0].targetScreen;
  assert.ok(beforeTarget, 'The active shot should have a projected defender position');

  await click('combat-visualizer-camera-orbit');
  await dragBoard(75, 28);
  const orbitPose = await waitFor(
    `(() => {
      const pose = window.__combatShotCameraPose;
      return pose && Math.abs(pose.theta - 0.65) > 0.2 ? JSON.stringify(pose) : null;
    })()`,
    'the 3D camera to orbit while both shots are in flight',
  ).then(JSON.parse);
  assert.ok(
    await evaluate(`['${id}-0', '${id}-1'].every(id => {
      const frame = (window.__combatShotFrames ?? []).find(item => item.id === id);
      return frame && frame.progress > 0 && frame.progress < 1;
    })`),
    'Both shots should remain in flight after the orbit',
  );

  await click('combat-visualizer-camera-pan');
  await dragBoard(-58, 34);
  await waitFor(
    `(() => {
      const pose = window.__combatShotCameraPose;
      return pose && (Math.abs(pose.x - ${orbitPose.x}) > 0.0001
        || Math.abs(pose.z - ${orbitPose.z}) > 0.0001) ? JSON.stringify(pose) : null;
    })()`,
    'the 3D camera to pan while both shots are in flight',
  );
  const movedFramesJson = await waitFor(
    `(() => {
      const frames = ['${id}-0', '${id}-1'].map(id =>
        (window.__combatShotFrames ?? []).find(frame => frame.id === id),
      );
      return frames.every(frame => frame?.targetScreen
        && Math.hypot(frame.targetScreen.x - ${beforeTarget.x}, frame.targetScreen.y - ${beforeTarget.y}) > 5)
        ? JSON.stringify(frames)
        : null;
    })()`,
    'the shot projection to follow the moved camera',
  );
  const movedFrames = JSON.parse(movedFramesJson);
  assert.ok(movedFrames.every(frame => frame.progress > 0 && frame.progress < 1),
    'Both shots should still be in flight after the orbit and pan');

  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
    detail: { now: ${shotNow + 190 * 0.6} },
  }))`);
  const completedFramesJson = await waitFor(
    `(() => {
      const frames = ['${id}-0', '${id}-1'].map(id =>
        (window.__combatShotFrames ?? []).find(frame => frame.id === id),
      );
      return frames[0]?.flashOpacity > 0 && frames[1]?.progress >= 1
        && (frames[1]?.projectileVisible || frames[1]?.beamVisible)
        ? JSON.stringify(frames)
        : null;
    })()`,
    'the hit flash and miss overshoot to render after camera movement',
  );
  const completedFrames = JSON.parse(completedFramesJson);
  const hit = completedFrames[0];
  const miss = completedFrames[1];
  assert.equal(hit.flashVisible, true, 'The moved-camera hit should retain its defender flash');
  assert.ok(hit.flashMeshOpacity > 0, 'The moved-camera hit flash should remain visible');
  assert.ok(hit.flashScreen && hit.targetScreen
    && Math.hypot(hit.flashScreen.x - hit.targetScreen.x, hit.flashScreen.y - hit.targetScreen.y) < 1,
  `The hit flash should stay centered on the defender after camera movement: ${JSON.stringify(hit)}`);
  assert.deepEqual(hit.position, hit.target, 'The hit should stop at its defender after camera movement');
  const missAlong = (miss.position.x - miss.target.x) * (miss.end.x - miss.target.x)
    + (miss.position.y - miss.target.y) * (miss.end.y - miss.target.y)
    + (miss.position.z - miss.target.z) * (miss.end.z - miss.target.z);
  assert.ok(missAlong > 0, 'The moved-camera miss should continue behind its defender');
  assert.ok(miss.projectileVisible || miss.beamVisible,
    'The moved-camera miss should remain visible during its overshoot');

  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
    detail: { now: ${shotNow + 190 * 0.6 + 300} },
  }))`);
  await waitFor(
    `!(window.__combatShotFrames ?? []).some(frame => frame.id === '${id}-1')`,
    'the moved-camera miss tracer to fade and leave the scene',
  );
  console.log('3D: ballistic hit and miss stayed accurate through camera orbit and pan.');
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => {
    const forceKill = setTimeout(() => child.kill('SIGKILL'), 2_000);
    child.once('exit', () => {
      clearTimeout(forceKill);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

try {
  const response = await fetch(`${baseUrl}/combat-shot-tracers-test?platform=web`);
  assert.ok(response.ok, `The tracer browser-test route returned HTTP ${response.status}`);
  chrome = spawn(chromium, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--remote-allow-origins=*',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: 'ignore' });
  const devToolsFile = path.join(profile, 'DevToolsActivePort');
  let debugPort;
  const debugDeadline = Date.now() + 15_000;
  while (!debugPort && Date.now() < debugDeadline) {
    try {
      debugPort = Number((await readFile(devToolsFile, 'utf8')).split('\n')[0]);
    } catch {
      if (chrome.exitCode !== null) throw new Error(`Chromium exited with code ${chrome.exitCode}`);
      await delay(100);
    }
  }
  assert.ok(debugPort, 'Chromium did not start its DevTools endpoint');
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create Chromium page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  await connectCdp(target.webSocketDebuggerUrl);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/combat-shot-tracers-test?platform=web` });
  await waitFor(
    `!!document.querySelector('[data-testid="combat-shot-test-attacker-id"]')
      && !!document.querySelector('[data-testid="combat-shot-test-defender-id"]')
      && (() => {
        const id = document.querySelector('[data-testid="combat-shot-test-attacker-id"]')?.textContent;
        const vehicleId = document.querySelector('[data-testid="combat-shot-test-vehicle-id"]')?.textContent;
        return !!id && !!vehicleId
          && !!document.querySelector('[data-testid="tactical-board-token-' + id + '"]')
          && !!document.querySelector('[data-testid="tactical-board-token-' + vehicleId + '"]');
      })()`,
    'the test combatants and board tokens to load',
    90_000,
  );
  await waitFor(
    `document.querySelector('[data-testid="combat-hud-attack"]')?.disabled === false`,
    'the browser fixture attacker to be selected for the attack popup',
  );
  const kinds = ['ballistic', 'laser', 'plasma'];
  for (const mode of ['2D', '3D']) {
    if (mode === '3D') {
      await waitFor(
        `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas')
          && document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas').width > 0`,
        'the already selected 3D tactical board to remain rendered',
        20_000,
      ).catch(async error => {
        console.error(`3D view state: ${JSON.stringify(await evaluate(`(() => ({
          body: document.body.innerText.slice(-1200),
          canvasCount: document.querySelectorAll('canvas').length,
          boardInput: !!document.querySelector('[data-testid="tactical-3d-board-input"]'),
          toggleLabel: document.querySelector('[data-testid="combat-visualizer-toggle-3d"]')?.getAttribute('aria-label'),
        }))()`))}`);
        console.error(`Browser output: ${browserOutput.slice(-30).join('\n')}`);
        throw error;
      });
      const blankHash = await canvasHash();
      await evaluate(`window.__combatShotBlankCanvasHash = ${JSON.stringify(blankHash)}`);
    }
    for (const kind of kinds) {
      await runCase(kind, [true], mode, 1);
      await runCase(kind, [false], mode, 2);
      await runCase(kind, [true, false, true], mode, 3);
    }
    await runCase('ballistic', [true], mode, 4, false, 'remote', mode === '3D');
    await runCase('laser', [false], mode, 5, false, 'remote');
    for (const attackType of ['ranged', 'melee']) {
      await runCombatMotionCase(mode, attackType, true);
      await runCombatMotionCase(mode, attackType, false);
    }
    await runCombatMotionCase(mode, 'ranged', true, 'remote');
    await runCombatMotionCase(mode, 'ranged', true, 'remote', true);
    if (mode === '3D') await runRemoteMeleeHitMissSequence();
    for (const kind of kinds) {
      await runCase(kind, [true, false], mode, 1, true);
    }
    if (mode === '2D') {
      await evaluate(`window.dispatchEvent(new Event('combat-shot-tracers-test-clear'))`);
      await click('combat-visualizer-toggle-3d');
      await waitFor(
        `!!document.querySelector('[data-testid="combat-visualizer-map-viewport"] canvas')`,
        'the 3D tactical board to mount after switching views',
      );
    }
  }
  await runCameraMovementCase();
  await cdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await delay(100);
  const reducedMotionAttackNow = await evaluate('Date.now()');
  for (const attackType of ['ranged', 'melee']) {
    const motionId = `reduced-motion-${attackType}-motion`;
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-scenario', {
      detail: {
        id: ${JSON.stringify(motionId)},
        attackType: ${JSON.stringify(attackType)},
        kind: 'ballistic',
        hits: [true],
        boardMode: '3D',
        now: ${reducedMotionAttackNow},
        motionTiming: true,
      },
    }))`);
    await waitFor(
      `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes(${JSON.stringify(motionId)})`,
      `the reduced-motion ${attackType} case to load`,
    );
    const attackerId = await evaluate(
      `document.querySelector('[data-testid="combat-shot-test-attacker-id"]').textContent`,
    );
    const defenderId = await evaluate(
      `document.querySelector('[data-testid="combat-shot-test-defender-id"]').textContent`,
    );
    const assertNoCombatMotion = async (phase) => {
      await delay(100);
      const frames = await evaluate('window.__combatMotionFrames ?? []');
      const relevantFrames = frames.filter(frame =>
        frame.characterId === attackerId || frame.characterId === defenderId);
      assert.equal(relevantFrames.length, 2,
        `Reduced-motion ${attackType} ${phase} should report both combatants`);
      assert.ok(relevantFrames.every(frame => Math.hypot(frame.x, frame.z) <= 0.0001),
        `Reduced-motion ${attackType} ${phase} should suppress recoil, lunge, and defender shake: ${JSON.stringify(relevantFrames)}`);
    };
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${reducedMotionAttackNow + (attackType === 'ranged' ? 30 : 80)} },
    }))`);
    await assertNoCombatMotion('attacker movement');
    await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
      detail: { now: ${reducedMotionAttackNow + (attackType === 'ranged' ? 250 : 200)} },
    }))`);
    await assertNoCombatMotion('impact');
    await evaluate(`window.dispatchEvent(new Event('combat-shot-tracers-test-clear'))`);
    await delay(100);
  }
  const reducedId = 'shot-reduced-motion-laser';
  const reducedNow = await evaluate('Date.now()');
  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-scenario', {
    detail: {
      id: ${JSON.stringify(reducedId)},
      kind: 'laser',
      hits: [true, false],
      boardMode: '3D',
      now: ${reducedNow},
      reducedMotion: true,
    },
  }))`);
  await waitFor(
    `document.querySelector('[data-testid="combat-shot-test-case"]')?.textContent.includes(${JSON.stringify(reducedId)})`,
    'the reduced-motion laser case to load',
  );
  const reducedFramesJson = await waitFor(
    `(() => {
      const frames = ['${reducedId}-0', '${reducedId}-1'].map(id =>
        (window.__combatShotFrames ?? []).find(frame => frame.id === id),
      );
      return frames.every(frame => frame?.reducedMotion === true) ? JSON.stringify(frames) : null;
    })()`,
    'the 3D renderer to apply reduced motion',
  );
  const reducedFrames = JSON.parse(reducedFramesJson);
  const reducedHit = reducedFrames[0];
  const reducedMiss = reducedFrames[1];
  for (const frame of reducedFrames) {
    assert.equal(frame.projectileVisible, false, 'reduced motion should not show a traveling projectile');
    assert.equal(frame.beamVisible, false, 'reduced motion should not show a traveling laser beam');
    assert.equal(frame.progress, 1, 'reduced-motion shots should complete without travel');
  }
  assert.ok(reducedHit.flashOpacity > 0 && reducedHit.flashVisible && reducedHit.flashMeshOpacity > 0,
    `Reduced-motion hit should retain a brief visible flash: ${JSON.stringify(reducedHit)}`);
  assert.ok(reducedMiss.missFeedbackOpacity > 0,
    `Reduced-motion miss should show a brief stationary marker: ${JSON.stringify(reducedMiss)}`);
  await evaluate(`window.dispatchEvent(new CustomEvent('combat-shot-tracers-test-advance', {
    detail: { now: ${reducedNow + 250} },
  }))`);
  await waitFor(
    `!['${reducedId}-0', '${reducedId}-1'].some(id =>
      (window.__combatShotFrames ?? []).some(frame => frame.id === id))`,
    'reduced-motion hit and miss feedback to fade and leave the scene',
  );
  console.log('Browser hit/miss checks passed in both board views and reduced-motion 3D.');
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  await stopProcess(chrome);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
