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
    async setNetworkOffline(offline) {
      await cdp('Network.enable');
      await cdp('Network.emulateNetworkConditions', {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
      if (offline) {
        await evaluate('window.__combatSyncTransportTest?.interrupt() ?? 0');
      }
    },
  };
  browsers.push(browser);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  // CDP's offline emulation does not sever an established local WebRTC path,
  // so close the player's data transport too and exercise real room recovery.
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const NativePeerConnection = window.RTCPeerConnection;
      if (!NativePeerConnection) return;
      const peerConnections = new Set();
      function TrackedPeerConnection(...args) {
        const connection = new NativePeerConnection(...args);
        peerConnections.add(connection);
        return connection;
      }
      TrackedPeerConnection.prototype = NativePeerConnection.prototype;
      Object.setPrototypeOf(TrackedPeerConnection, NativePeerConnection);
      window.RTCPeerConnection = TrackedPeerConnection;
      window.__combatSyncTransportTest = {
        interrupt() {
          let interrupted = 0;
          for (const connection of peerConnections) {
            if (connection.connectionState === 'closed') continue;
            connection.close();
            interrupted += 1;
          }
          return interrupted;
        },
      };
    })();`,
  });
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
  const shotHistoryLength = await browser.evaluate(
    '(window.__combatMultiplayerSyncShotHistory ?? []).length',
  );
  if (mode === '2D') {
    return {
      attackerTransform: await browser.evaluate(tokenTransformExpression(attackerId)),
      defenderTransform: await browser.evaluate(tokenTransformExpression(defenderId)),
      shotHistoryLength,
    };
  }
  return browser.evaluate(`JSON.stringify({
    historyLength: (window.__combatMultiplayerSyncMotionHistory ?? []).length,
    shotHistoryLength: ${shotHistoryLength},
    positions: Object.fromEntries(
      (window.__combatMultiplayerSyncMotionFrames ?? []).map(frame => [frame.characterId, { x: frame.x, z: frame.z }]),
    ),
  })`).then(JSON.parse);
}

async function assertAttackOnBrowser(browser, eventId, expectedHits, mode, baseline, attackerId, defenderId) {
  const expectedOutcome = expectedHits.length === 1
    ? expectedHits[0] ? 'hit' : 'miss'
    : undefined;
  const eventState = await browser.waitFor(
    `(() => {
      const matches = window.__combatMultiplayerSyncTest.state().eventIds.filter(event => event.id === ${JSON.stringify(eventId)});
      return matches.length === 1 && JSON.stringify(matches[0].hits) === ${JSON.stringify(JSON.stringify(expectedHits))}
        && matches[0].outcome === ${JSON.stringify(expectedOutcome)}
        ? JSON.stringify(matches[0])
        : null;
    })()`,
    `the ${expectedHits.map(hit => hit ? 'hit' : 'miss').join('/')} event ${eventId} exactly once`,
  );
  assert.deepEqual(JSON.parse(eventState).hits, expectedHits);

  const sequenceJson = await browser.waitFor(
    `(() => {
      const inputs = (window.__combatMultiplayerSyncMotionInputs ?? [])
        .filter(item => item.id.startsWith(${JSON.stringify(`${eventId}-ranged-`)}))
        .sort((a, b) => a.id.localeCompare(b.id));
      return inputs.length === ${expectedHits.length} ? JSON.stringify(inputs.map(item => ({
        id: item.id, hit: item.hit, delayMs: item.delayMs, travelMs: item.travelMs,
        startedAt: item.startedAt,
      }))) : null;
    })()`,
    `${mode} per-shot animation inputs for ${eventId}`,
  );
  const inputs = JSON.parse(sequenceJson);
  assert.deepEqual(inputs.map(item => item.id), expectedHits.map((_, index) => `${eventId}-ranged-${index}`));
  assert.deepEqual(inputs.map(item => item.hit), expectedHits,
    `${browser.label} ${mode} retained each shot's hit or miss`);
  assert.deepEqual(inputs.map(item => item.delayMs), expectedHits.map((_, index) => index * 70),
    `${browser.label} ${mode} retained burst order and spacing`);

  for (let index = 0; index < expectedHits.length; index += 1) {
    const shotId = `${eventId}-${index}`;
    const expectedHit = expectedHits[index];
    const frameJson = await browser.waitFor(
      `(() => {
        const frame = (window.__combatMultiplayerSyncShotFrames ?? [])
          .find(candidate => candidate.id === ${JSON.stringify(shotId)});
        return frame && frame.hit === ${JSON.stringify(expectedHit)}
          && (frame.projectileVisible || frame.beamVisible)
          ? JSON.stringify(frame)
          : null;
      })()`,
      `${mode} projectile frame for ${shotId}`,
    );
    const frame = JSON.parse(frameJson);
    assert.equal(frame.hit, expectedHit, `${browser.label} ${mode} shot ${index + 1} kept its result`);
    assert.ok(frame.progress >= 0 && frame.progress < 1,
      `${browser.label} ${mode} shot ${index + 1} is in flight`);
    if (mode === '2D') {
      await browser.waitFor(
        `!!document.querySelector('[data-testid="tactical-shot-projectile-${shotId}"]')`,
        `2D projectile SVG for ${shotId}`,
      );
    }
  }

  if (mode === '2D') {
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
  }

  for (let index = 0; index < expectedHits.length; index += 1) {
    const shotId = `${eventId}-${index}`;
    const expectedHit = expectedHits[index];
    const feedbackMatch = expectedHit
      ? 'frame.flashOpacity > 0'
      : 'frame.progress === 1 && ((frame.position.x - frame.target.x) * (frame.end.x - frame.target.x) + (frame.position.y - frame.target.y) * (frame.end.y - frame.target.y)) > 0';
    let feedbackJson;
    try {
      feedbackJson = await browser.waitFor(
        `(() => {
        const history = (window.__combatMultiplayerSyncShotHistory ?? []).slice(${baseline.shotHistoryLength});
        const frames = history.flatMap(entry => entry.frames).filter(frame => frame.id === ${JSON.stringify(shotId)});
        const matched = frames.find(frame => ${feedbackMatch});
        return matched ? JSON.stringify({
          hit: matched.hit, flashOpacity: matched.flashOpacity,
          missFeedbackOpacity: matched.missFeedbackOpacity ?? 0,
          progress: matched.progress,
        }) : null;
      })()`,
        `${mode} ${expectedHit ? 'hit flash' : 'miss overshoot'} for ${shotId}`,
        10_000,
      );
    } catch (error) {
      const trace = await browser.evaluate(`(() => {
        const history = (window.__combatMultiplayerSyncShotHistory ?? []).slice(${baseline.shotHistoryLength});
        const frames = history.flatMap(entry => entry.frames).filter(frame => frame.id === ${JSON.stringify(shotId)});
        return JSON.stringify({
          historyLength: history.length,
          frameCount: frames.length,
          hitValues: [...new Set(frames.map(frame => frame.hit))],
          maxFlash: Math.max(0, ...frames.map(frame => frame.flashOpacity ?? 0)),
          maxMissFeedback: Math.max(0, ...frames.map(frame => frame.missFeedbackOpacity ?? 0)),
          first: frames[0] ?? null,
          last: frames.at(-1) ?? null,
        });
      })()`);
      throw new Error(`${error.message}\nShot feedback trace: ${trace}`);
    }
    const feedback = JSON.parse(feedbackJson);
    assert.equal(feedback.hit, expectedHit, `${browser.label} ${mode} feedback stayed attached to ${shotId}`);
    if (expectedHit) {
      assert.ok(feedback.flashOpacity > 0, `${browser.label} ${mode} hit ${shotId} showed hit feedback`);
    } else {
      assert.equal(feedback.progress, 1, `${browser.label} ${mode} miss ${shotId} passed the target`);
    }
  }

  if (mode === '3D') {
    for (let index = 0; index < expectedHits.length; index += 1) {
      const motionInput = inputs[index];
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
            const delayMs = ${motionInput.delayMs};
            let recoil = false;
            let impact = false;
            for (const snapshot of history) {
              const age = snapshot.at - startedAt - delayMs;
              for (const frame of snapshot.frames) {
                const before = start[frame.characterId] ?? { x: 0, z: 0 };
                const moved = Math.hypot(frame.x - before.x, frame.z - before.z) > 0.001;
                if (frame.characterId === attackerId && age >= 0 && age < 210) recoil ||= moved;
                if (frame.characterId === defenderId && age >= travelMs && age < travelMs + 240) {
                  impact ||= moved;
                }
              }
            }
            return recoil || (${JSON.stringify(expectedHits[index])} && impact)
              ? JSON.stringify({ recoil, impact })
              : null;
          })()`,
          `3D recoil${expectedHits[index] ? ' or impact' : ''} motion for ${eventId}-${index}`,
          Math.max(1_500, motionInput.travelMs + motionInput.delayMs + 1_000),
        );
      } catch (error) {
        const debug = await browser.evaluate(`JSON.stringify({
          input: ${JSON.stringify(motionInput)},
          now: Date.now(),
          history: (window.__combatMultiplayerSyncMotionHistory ?? []).slice(${baseline.historyLength}),
          shots: (window.__combatMultiplayerSyncShotHistory ?? []).slice(${baseline.shotHistoryLength})
            .flatMap(entry => entry.frames).filter(frame => frame.id === ${JSON.stringify(`${eventId}-${index}`)}),
        })`);
        throw new Error(`${error.message}\nMotion trace: ${debug}`);
      }
      const motion = JSON.parse(motionResult);
      assert.ok(motion.recoil || (expectedHits[index] && motion.impact),
        `${browser.label} 3D shot ${index + 1} should animate recoil or impact: ${motionResult}`);
    }
  }
}

async function runAttack({ gm, player, sender, attacker, hits, mode, serial }) {
  await Promise.all([gm.setMode(mode), player.setMode(mode)]);
  const attackerId = attacker === 'player' ? 'combat-sync-player' : 'combat-sync-gm';
  const defenderId = attacker === 'player' ? 'combat-sync-gm' : 'combat-sync-player';
  const gmBaseline = await captureBaseline(gm, mode, attackerId, defenderId);
  const playerBaseline = await captureBaseline(player, mode, attackerId, defenderId);
  const resultLabel = hits.map(hit => hit ? 'h' : 'm').join('');
  const id = `sync-${serial}-${attacker}-${resultLabel}-${mode.toLowerCase()}`;
  await sender.emitAttack({ id, attacker, hits, startedAt: Date.now() + 120 });
  await Promise.all([
    assertAttackOnBrowser(gm, id, hits, mode, gmBaseline, attackerId, defenderId),
    assertAttackOnBrowser(player, id, hits, mode, playerBaseline, attackerId, defenderId),
  ]);
  const peerSequences = await Promise.all([gm, player].map(browser => browser.evaluate(`(() => {
    const event = window.__combatMultiplayerSyncTest.state().eventIds.find(item => item.id === ${JSON.stringify(id)});
    const inputs = (window.__combatMultiplayerSyncMotionInputs ?? [])
      .filter(item => item.id.startsWith(${JSON.stringify(`${id}-ranged-`)}))
      .sort((a, b) => a.id.localeCompare(b.id));
    return {
      hits: event?.hits,
      sequence: inputs.map(item => ({ id: item.id, hit: item.hit, delayMs: item.delayMs })),
    };
  })()`)));
  assert.deepEqual(peerSequences[0], peerSequences[1],
    `GM and player must retain the same per-shot ${mode} sequence`);
  // Ballistic hit flashes and impact motion end before the next event. This catches stale
  // hit feedback being reused when the next independently identified shot is a miss.
  await delay(900);
  if (hits.every(hit => !hit)) {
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
    await runAttack({ gm, player, sender: player, attacker: 'player', hits: [true], mode, serial: ++serial });
    await runAttack({ gm, player, sender: player, attacker: 'player', hits: [false], mode, serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hits: [true], mode, serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hits: [false], mode, serial: ++serial });
  }
  await runAttack({
    gm, player, sender: player, attacker: 'player', hits: [true, false, false, true],
    mode: '2D', serial: ++serial,
  });
  await runAttack({
    gm, player, sender: gm, attacker: 'gm', hits: [false, true, true, false],
    mode: '3D', serial: ++serial,
  });

  if (process.env.COMBAT_MULTIPLAYER_SYNC_BURSTS_ONLY === '1') {
    console.log('Two-browser burst sync passed: mixed hit/miss sequences matched on both peers in 2D and 3D.');
  } else {
    const beforeTransportLossId = `sync-${++serial}-player-h-2d`;
    await runAttack({
      gm, player, sender: player, attacker: 'player', hits: [true], mode: '2D', serial,
    });
    const beforeTransportLoss = await Promise.all([gm, player].map(browser => browser.evaluate(`JSON.stringify({
      timeOrigin: performance.timeOrigin,
      eventIds: window.__combatMultiplayerSyncTest.state().eventIds,
      motionInputIds: (window.__combatMultiplayerSyncMotionInputs ?? []).map(item => item.id),
    })`).then(JSON.parse)));
    assert.ok(beforeTransportLoss.every(state => state.eventIds.some(event => event.id === beforeTransportLossId)),
      'Both peers must receive the attack before the temporary interruption.');
    await player.setNetworkOffline(true);
    await player.waitFor('navigator.onLine === false', 'player browser network to go offline');
    await gm.waitFor(
      '!window.__combatMultiplayerSyncTest.state().peers.some(peer => !peer.roles.includes("admin"))',
      'GM to detect the player transport loss',
      20_000,
    );
    await player.setNetworkOffline(false);
    await player.waitFor('navigator.onLine === true', 'player browser network to return');
    try {
      await Promise.all([
        gm.waitFor(
          'window.__combatMultiplayerSyncTest.state().peers.some(peer => !peer.roles.includes("admin"))',
          'GM to see the player after transport recovery',
          45_000,
        ),
        player.waitFor(
          `window.__combatMultiplayerSyncTest.state().role === 'player'
            && window.__combatMultiplayerSyncTest.state().status === 'connected'
            && window.__combatMultiplayerSyncTest.state().hasBoard`,
          'player to reconnect and receive the board without reloading',
          45_000,
        ),
      ]);
    } catch (error) {
      const reconnectState = await Promise.all([gm, player].map(browser => browser.state()));
      throw new Error(`${error.message}\nTransport recovery state: ${JSON.stringify(reconnectState)}`);
    }
    const afterTransportRecovery = await Promise.all([gm, player].map(browser => browser.evaluate(`JSON.stringify({
      timeOrigin: performance.timeOrigin,
      eventIds: window.__combatMultiplayerSyncTest.state().eventIds,
      motionInputIds: (window.__combatMultiplayerSyncMotionInputs ?? []).map(item => item.id),
    })`).then(JSON.parse)));
    for (let index = 0; index < afterTransportRecovery.length; index += 1) {
      assert.equal(afterTransportRecovery[index].timeOrigin, beforeTransportLoss[index].timeOrigin,
        `${browsers[index].label} must recover in the same tab without a page reload.`);
      assert.deepEqual(afterTransportRecovery[index].eventIds, beforeTransportLoss[index].eventIds,
        `${browsers[index].label} must not replay pre-recovery attacks as new events.`);
      assert.deepEqual(afterTransportRecovery[index].motionInputIds, beforeTransportLoss[index].motionInputIds,
        `${browsers[index].label} must not create new animations from pre-recovery attacks.`);
    }
    await runAttack({ gm, player, sender: player, attacker: 'player', hits: [true], mode: '2D', serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hits: [true], mode: '2D', serial: ++serial });
    await runAttack({ gm, player, sender: player, attacker: 'player', hits: [true], mode: '3D', serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hits: [true], mode: '3D', serial: ++serial });

    await player.setMode('2D');
    await gm.setMode('2D');
    await runAttack({
      gm, player, sender: player, attacker: 'player', hits: [true], mode: '2D', serial: ++serial,
    });
    const staleEventId = `sync-${serial + 1}-player-h-2d-pending-ack`;
    await gm.evaluate(`window.__combatMultiplayerSyncTest.suppressHostEcho(${JSON.stringify(staleEventId)}, true)`);
    await player.evaluate(`window.__combatMultiplayerSyncTest.emitAttack(${JSON.stringify({
      id: staleEventId,
      attacker: 'player',
      hits: [true],
      startedAt: Date.now() + 120,
    })})`);
    await gm.waitFor(
      `window.__combatMultiplayerSyncTest.state().eventIds.filter(event => event.id === ${JSON.stringify(staleEventId)}).length === 1`,
      'host to receive the attack while its acknowledgement is held',
    );
    assert.equal(
      (await gm.state()).eventIds.filter(event => event.id === staleEventId).length,
      1,
      'The host must deduplicate retries while the acknowledgement is pending.',
    );
    await gm.waitFor(
      `window.__combatMultiplayerSyncTest.hostEchoRetryCount(${JSON.stringify(staleEventId)}) >= 1`,
      'host to observe a retry while the acknowledgement is pending',
    );
    await player.evaluate('window.__combatMultiplayerSyncTest.disconnect()');
    await player.waitFor(
      `window.__combatMultiplayerSyncTest.state().role === null
        && window.__combatMultiplayerSyncTest.state().status === 'offline'`,
      'player session to disconnect before rejoining',
    );
    await gm.evaluate(`window.__combatMultiplayerSyncTest.suppressHostEcho(${JSON.stringify(staleEventId)}, false)`);
    await player.evaluate(`window.__combatMultiplayerSyncTest.startPlayer(${JSON.stringify(passphrase)})`);
    try {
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
    } catch (error) {
      const reconnectState = await Promise.all([gm, player].map(browser => browser.state()));
      throw new Error(`${error.message}\nReconnect state: ${JSON.stringify(reconnectState)}`);
    }
    assert.deepEqual((await player.state()).eventIds, [], 'Old attacks must not replay after rejoining.');
    assert.equal(
      (await gm.state()).eventIds.filter(event => event.id === staleEventId).length,
      1,
      'The host must retain one copy of the attack received before disconnect.',
    );
    assert.equal(await gm.evaluate('window.__combatMultiplayerSyncTest.assignPlayer()'), true);
    await player.waitFor(
      `window.__combatMultiplayerSyncTest.state().assignedCharacterId === 'combat-sync-player'`,
      'player character assignment to reach the rejoined player',
    );

    await delay(3_300);
    assert.ok(
      (await player.state()).eventIds.every(event => event.id !== staleEventId),
      'A retry from the previous connection must not surface on the rejoined player.',
    );
    assert.equal(
      (await gm.state()).eventIds.filter(event => event.id === staleEventId).length,
      1,
      'The previous connection must not append another copy on the host.',
    );
    await runAttack({ gm, player, sender: player, attacker: 'player', hits: [true], mode: '2D', serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hits: [true], mode: '2D', serial: ++serial });
    await runAttack({ gm, player, sender: player, attacker: 'player', hits: [true], mode: '3D', serial: ++serial });
    await runAttack({ gm, player, sender: gm, attacker: 'gm', hits: [true], mode: '3D', serial: ++serial });
    assert.equal(
      (await gm.state()).eventIds.filter(event => event.id === staleEventId).length,
      1,
      'The pre-reconnect event must not be appended again during later attacks.',
    );
    assert.ok(
      (await player.state()).eventIds.every(event => event.id !== staleEventId),
      'The rejoined player must not receive the pre-reconnect event as a new animation.',
    );
    console.log('Two-browser multiplayer attack sync passed: single shots and mixed-result bursts rendered in 2D and 3D before and after reconnect, without replaying old events.');
  }
} finally {
  await Promise.all(browsers.map(stopBrowser));
}
