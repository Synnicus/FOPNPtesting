import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const baseUrl = process.env.COMBAT_MULTIPLAYER_SYNC_TEST_BASE_URL;
if (!baseUrl) {
  throw new Error(
    'Set COMBAT_MULTIPLAYER_SYNC_TEST_BASE_URL to the running Fallout PnP web preview before running this multiplayer regression.',
  );
}
const chromium = process.env.CHROMIUM_BIN
  ?? (spawnSync('which', ['chromium'], { encoding: 'utf8' }).stdout.trim() || '/repl/tools/bin/chromium');
const browsers = [];

async function openBrowser(label) {
  const profile = await mkdtemp(path.join(tmpdir(), `fallout-combat-sync-${label}-`));
  const child = spawn(chromium, [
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
      if (child.exitCode !== null) throw new Error(`Chromium ${label} exited with code ${child.exitCode}`);
      await delay(100);
    }
  }
  assert.ok(debugPort, `Chromium ${label} did not start its DevTools endpoint`);
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  assert.ok(targetResponse.ok, `Could not create the Chromium ${label} page: HTTP ${targetResponse.status}`);
  const target = await targetResponse.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  const browserOutput = [];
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
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const cdp = (method, params = {}) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  };
  const evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.result?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  };
  const browser = {
    label,
    child,
    profile,
    socket,
    cdp,
    evaluate,
    async waitFor(expression, description, timeoutMs = 30_000) {
      const deadline = Date.now() + timeoutMs;
      let lastValue;
      while (Date.now() < deadline) {
        try {
          lastValue = await evaluate(expression);
        } catch {}
        if (lastValue) return lastValue;
        let appError = null;
        try {
          appError = await evaluate(`document.body.innerText.includes('Something went wrong')
            ? document.body.innerText.slice(-1000)
            : null`);
        } catch {}
        if (appError) throw new Error(`${label} app error while waiting for ${description}: ${appError}\n${browserOutput.slice(-18).join('\n')}`);
        await delay(75);
      }
      throw new Error(`Timed out waiting for ${label} ${description}; last value: ${JSON.stringify(lastValue)}\n${browserOutput.slice(-18).join('\n')}`);
    },
    async state() {
      return evaluate('window.__combatMultiplayerSyncTest?.state() ?? null');
    },
    async setMode(mode) {
      await evaluate(`window.__combatMultiplayerSyncTest.setMode(${JSON.stringify(mode)})`);
      if (mode === '3D') {
        await waitFor3d(this);
      } else {
        await this.waitFor(
          `!!document.querySelector('[data-testid="tactical-board-surface"]')`,
          '2D board to render',
        );
      }
    },
    async emitAttack(input) {
      await evaluate(`window.__combatMultiplayerSyncTest.emitAttack(${JSON.stringify(input)})`);
    },
  };
  browsers.push(browser);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp('Page.navigate', { url: `${baseUrl}/combat-multiplayer-sync-test?platform=web` });
  try {
    await browser.waitFor(
      `!!window.__combatMultiplayerSyncTest
        && document.body.innerText.includes('board ready')`,
      'test fixture to mount',
      25_000,
    );
  } catch (error) {
    const diagnostic = await evaluate(`JSON.stringify({
      url: location.href,
      hook: !!window.__combatMultiplayerSyncTest,
      body: document.body.innerText.slice(0, 1200),
      error: document.body.innerText.includes('Something went wrong'),
    })`);
    throw new Error(`${error.message}\nPage: ${diagnostic}`);
  }
  return browser;
}

async function waitFor3d(browser) {
  await browser.waitFor(
    `!!document.querySelector('[data-testid="combat-sync-test-board-viewport"] canvas')
      && document.querySelector('[data-testid="combat-sync-test-board-viewport"] canvas').width > 0`,
    '3D WebGL board to initialize',
    30_000,
  );
}

async function stopBrowser(browser) {
  if (browser.socket.readyState === WebSocket.OPEN) browser.socket.close();
  if (browser.child.exitCode === null && browser.child.signalCode === null) {
    await new Promise(resolve => {
      const forceKill = setTimeout(() => browser.child.kill('SIGKILL'), 2_000);
      browser.child.once('exit', () => {
        clearTimeout(forceKill);
        resolve();
      });
      browser.child.kill('SIGTERM');
    });
  }
  await rm(browser.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function tokenTransformExpression(characterId) {
  return `document.querySelector('[data-testid="tactical-board-token-${characterId}"]')?.getAttribute('transform') ?? null`;
}

async function captureBaseline(browser, mode, attackerId, defenderId) {
  if (mode === '2D') {
    return {
      attackerTransform: await browser.evaluate(tokenTransformExpression(attackerId)),
      defenderTransform: await browser.evaluate(tokenTransformExpression(defenderId)),
    };
  }
  return browser.evaluate(`JSON.stringify({
    historyLength: (window.__combatMultiplayerSyncMotionHistory ?? []).length,
    positions: Object.fromEntries(
      (window.__combatMultiplayerSyncMotionFrames ?? []).map(frame => [frame.characterId, { x: frame.x, z: frame.z }]),
    ),
  })`).then(JSON.parse);
}

async function assertAttackOnBrowser(browser, eventId, expectedHit, mode, baseline, attackerId, defenderId) {
  const eventState = await browser.waitFor(
    `(() => {
      const matches = window.__combatMultiplayerSyncTest.state().eventIds.filter(event => event.id === ${JSON.stringify(eventId)});
      return matches.length === 1 && matches[0].hit === ${JSON.stringify(expectedHit)}
        && matches[0].outcome === ${JSON.stringify(expectedHit ? 'hit' : 'miss')}
        ? JSON.stringify(matches[0])
        : null;
    })()`,
    `the ${expectedHit ? 'hit' : 'miss'} event ${eventId} exactly once`,
  );
  assert.equal(JSON.parse(eventState).hit, expectedHit);

  const framesJson = await browser.waitFor(
    `(() => {
      const frame = (window.__combatMultiplayerSyncShotFrames ?? [])
        .find(candidate => candidate.id === ${JSON.stringify(`${eventId}-0`)});
      return frame && frame.hit === ${JSON.stringify(expectedHit)} && (frame.projectileVisible || frame.beamVisible)
        ? JSON.stringify(frame)
        : null;
    })()`,
    `${mode} projectile frame for ${eventId}`,
  );
  const frame = JSON.parse(framesJson);
  assert.equal(frame.hit, expectedHit, `${browser.label} ${mode} frame kept the event outcome`);
  assert.ok(frame.progress >= 0 && frame.progress < 1, `${browser.label} ${mode} projectile is in flight`);

  if (mode === '2D') {
    await browser.waitFor(
      `!!document.querySelector('[data-testid="tactical-shot-projectile-${eventId}-0"]')`,
      `2D projectile SVG for ${eventId}`,
    );
    const movedToken = await browser.waitFor(
      `(() => {
        const attacker = document.querySelector('[data-testid="tactical-board-token-${attackerId}"]');
        return attacker && attacker.getAttribute('transform') !== ${JSON.stringify(baseline.attackerTransform)}
          ? attacker.getAttribute('transform')
          : null;
      })()`,
      `2D recoil from ${eventId}`,
    );
    assert.notEqual(movedToken, baseline.attackerTransform);
  } else {
    const motionInputJson = await browser.waitFor(
      `(() => {
        const input = (window.__combatMultiplayerSyncMotionInputs ?? []).find(item =>
          item.id === ${JSON.stringify(`${eventId}-ranged-0`)});
        return input ? JSON.stringify(input) : null;
      })()`,
      `3D motion input for ${eventId}`,
    );
    const motionInput = JSON.parse(motionInputJson);
    let motionResult;
    try {
      motionResult = await browser.waitFor(
        `(() => {
        const history = (window.__combatMultiplayerSyncMotionHistory ?? []).slice(${baseline.historyLength});
        const start = ${JSON.stringify(baseline.positions)};
        const attackerId = ${JSON.stringify(attackerId)};
        const defenderId = ${JSON.stringify(defenderId)};
        const startedAt = ${motionInput.startedAt};
        const travelMs = ${motionInput.travelMs};
        let recoil = false;
        let impact = false;
        for (const snapshot of history) {
          const age = snapshot.at - startedAt;
          for (const frame of snapshot.frames) {
            const before = start[frame.characterId] ?? { x: 0, z: 0 };
            const moved = Math.hypot(frame.x - before.x, frame.z - before.z) > 0.001;
            if (moved && frame.characterId === attackerId && age >= 0 && age < 210) recoil = true;
            if (moved && frame.characterId === defenderId && age >= travelMs && age < travelMs + 240) impact = true;
          }
        }
        return recoil || (${JSON.stringify(expectedHit)} && impact)
          ? JSON.stringify({ recoil, impact })
          : null;
        })()`,
        `3D recoil${expectedHit ? ' or impact' : ''} motion for ${eventId}`,
        Math.max(1_500, motionInput.travelMs + 1_000),
      );
    } catch (error) {
      const debug = await browser.evaluate(`JSON.stringify({
        input: ${JSON.stringify(motionInput)},
        now: Date.now(),
        history: (window.__combatMultiplayerSyncMotionHistory ?? []).slice(${baseline.historyLength}),
        shots: (window.__combatMultiplayerSyncShotFrames ?? []).filter(frame => frame.id.startsWith(${JSON.stringify(eventId)})),
      })`);
      throw new Error(`${error.message}\nMotion trace: ${debug}`);
    }
    const motion = JSON.parse(motionResult);
    assert.ok(motion.recoil || (expectedHit && motion.impact),
      `${browser.label} 3D event should animate recoil or impact: ${motionResult}`);
  }
}

async function runAttack({ gm, player, sender, attacker, hit, mode, serial }) {
  await Promise.all([gm.setMode(mode), player.setMode(mode)]);
  const attackerId = attacker === 'player' ? 'combat-sync-player' : 'combat-sync-gm';
  const defenderId = attacker === 'player' ? 'combat-sync-gm' : 'combat-sync-player';
  const gmBaseline = await captureBaseline(gm, mode, attackerId, defenderId);
  const playerBaseline = await captureBaseline(player, mode, attackerId, defenderId);
  const id = `sync-${serial}-${attacker}-${hit ? 'hit' : 'miss'}-${mode.toLowerCase()}`;
  await sender.emitAttack({ id, attacker, hit, startedAt: Date.now() + 120 });
  await Promise.all([
    assertAttackOnBrowser(gm, id, hit, mode, gmBaseline, attackerId, defenderId),
    assertAttackOnBrowser(player, id, hit, mode, playerBaseline, attackerId, defenderId),
  ]);
  // Ballistic hit flashes and impact motion end before the next event. This catches stale
  // hit feedback being reused when the next independently identified shot is a miss.
  await delay(900);
  if (!hit) {
    const missFrames = await Promise.all([gm, player].map(browser => browser.evaluate(`(() => {
      const frames = window.__combatMultiplayerSyncShotFrames ?? [];
      const frame = frames.find(candidate => candidate.id === ${JSON.stringify(`${id}-0`)});
      return {
        current: frame ? { hit: frame.hit, flashOpacity: frame.flashOpacity } : null,
        activeFlashes: frames.filter(candidate => candidate.flashOpacity > 0).length,
      };
    })()`)));
    assert.ok(missFrames.every(result => (!result.current || (result.current.hit === false && result.current.flashOpacity === 0))
      && result.activeFlashes === 0),
      `A miss must not inherit hit feedback: ${JSON.stringify(missFrames)}`);
  }
}

try {
  const response = await fetch(`${baseUrl}/combat-multiplayer-sync-test?platform=web`);
  assert.ok(response.ok, `The multiplayer sync test route returned HTTP ${response.status}`);
  const [gm, player] = await Promise.all([openBrowser('gm'), openBrowser('player')]);
  const passphrase = `sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await gm.evaluate(`window.__combatMultiplayerSyncTest.startHost(${JSON.stringify(passphrase)})`);
  await gm.waitFor(
    `window.__combatMultiplayerSyncTest.state().role === 'host'
      && window.__combatMultiplayerSyncTest.state().status === 'hosting'`,
    'GM to host the real peer-to-peer session',
    30_000,
  );
  await player.evaluate(`window.__combatMultiplayerSyncTest.startPlayer(${JSON.stringify(passphrase)})`);
  await Promise.all([
    gm.waitFor(
      `window.__combatMultiplayerSyncTest.state().peers.some(peer => peer.roles.includes('admin') === false)`,
      'GM to see the player peer',
      45_000,
    ),
    player.waitFor(
      `window.__combatMultiplayerSyncTest.state().role === 'player'
        && window.__combatMultiplayerSyncTest.state().status === 'connected'`,
      'player to connect to the GM',
      45_000,
    ),
    player.waitFor(
      `window.__combatMultiplayerSyncTest.state().hasBoard`,
      'player to receive the host tactical board',
      45_000,
    ),
  ]);
  const assigned = await gm.evaluate('window.__combatMultiplayerSyncTest.assignPlayer()');
  assert.equal(assigned, true, 'The host should assign the online player to the test character.');
  await player.waitFor(
    `window.__combatMultiplayerSyncTest.state().assignedCharacterId === 'combat-sync-player'`,
    'player character assignment to reach the online player',
  );

  let serial = 0;
  for (const mode of ['2D', '3D']) {
    await runAttack({ gm, player, sender: player, attacker: 'player', hit: true, mode, serial: ++serial });
    await runAttack({ gm, player, sender: player, attacker: 'player', hit: false, mode, serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hit: true, mode, serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hit: false, mode, serial: ++serial });
  }

  await player.setMode('2D');
  await gm.setMode('2D');
  await runAttack({
    gm, player, sender: player, attacker: 'player', hit: true, mode: '2D', serial: ++serial,
  });
  const staleEventId = `sync-${serial}-player-hit-2d`;
  const hostEventsBeforeReconnect = (await gm.state()).eventIds;
  assert.equal(hostEventsBeforeReconnect.filter(event => event.id === staleEventId).length, 1);
  await player.evaluate('window.__combatMultiplayerSyncTest.disconnect()');
  await player.waitFor(
    `window.__combatMultiplayerSyncTest.state().role === null
      && window.__combatMultiplayerSyncTest.state().status === 'offline'`,
    'player session to disconnect before rejoining',
  );
  await player.evaluate(`window.__combatMultiplayerSyncTest.startPlayer(${JSON.stringify(passphrase)})`);
  await Promise.all([
    gm.waitFor(
      `window.__combatMultiplayerSyncTest.state().peers.some(peer => !peer.roles.includes('admin'))`,
      'GM to see the rejoined player',
      45_000,
    ),
    player.waitFor(
      `window.__combatMultiplayerSyncTest.state().role === 'player'
        && window.__combatMultiplayerSyncTest.state().status === 'connected'
        && window.__combatMultiplayerSyncTest.state().hasBoard`,
      'player to reconnect and receive the board',
      45_000,
    ),
  ]);
  assert.deepEqual((await player.state()).eventIds, [], 'Old attacks must not replay after rejoining.');
  assert.equal(
    (await gm.state()).eventIds.filter(event => event.id === staleEventId).length,
    1,
    'The host must retain exactly one copy of the attack sent before disconnect.',
  );
  assert.equal(await gm.evaluate('window.__combatMultiplayerSyncTest.assignPlayer()'), true);
  await player.waitFor(
    `window.__combatMultiplayerSyncTest.state().assignedCharacterId === 'combat-sync-player'`,
    'player character assignment to reach the rejoined player',
  );

  await runAttack({ gm, player, sender: player, attacker: 'player', hit: true, mode: '2D', serial: ++serial });
  await runAttack({ gm, player, sender: gm, attacker: 'gm', hit: true, mode: '2D', serial: ++serial });
  await runAttack({ gm, player, sender: player, attacker: 'player', hit: true, mode: '3D', serial: ++serial });
  await runAttack({ gm, player, sender: gm, attacker: 'gm', hit: true, mode: '3D', serial: ++serial });
  assert.equal(
    (await gm.state()).eventIds.filter(event => event.id === staleEventId).length,
    1,
    'The pre-reconnect event must not be appended again during later attacks.',
  );
  assert.ok(
    (await player.state()).eventIds.every(event => event.id !== staleEventId),
    'The rejoined player must not receive the pre-reconnect event as a new animation.',
  );
  console.log('Two-browser multiplayer attack sync passed: fresh player and GM attacks rendered before and after reconnect in 2D and 3D, without replaying old events.');
} finally {
  await Promise.all(browsers.map(stopBrowser));
}
