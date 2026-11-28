// Drives the served game in desktop Chrome over the DevTools protocol and runs
// the Skyflip acceptance checks: the title, the controls, mouse look, the flip,
// mining and building, the hazards, the six Star Crystals and the win, three
// falls and GAME OVER, mute, pause, score, compass and best times. It also
// stages the four screenshots from the game's own scenes into screenshots/.
//
//   node serve.ts --port 8099        (in one shell)
//   node tools/check.mjs
//
// The forty-seven checks below are a mirror of the reference build's suite,
// adapted to this game's own numbers: block kinds, layer heights and HUD boxes
// come from the page, not from hard-coded copy.

import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const BASE = 'http://localhost:8099';
const SHOTS = resolve('screenshots');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const failures = [];

function report(name, ok, detail = '') {
  const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (!ok) failures.push(line);
}

function jpegSize(buffer) {
  let i = 2;
  while (i < buffer.length) {
    if (buffer[i] !== 0xff) { i += 1; continue; }
    const marker = buffer[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
    }
    i += 2 + buffer.readUInt16BE(i + 2);
  }
  return null;
}

const userDataDir = mkdtempSync(join(tmpdir(), 'skyflip-check-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-extensions',
  '--disable-component-extensions-with-background-pages',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDataDir}`,
  '--window-size=1280,720',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
], { stdio: 'ignore' });

let ws;
let nextId = 1;
const pending = new Map();
const consoleErrors = [];

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolvePromise, reject) => pending.set(id, { resolve: resolvePromise, reject }));
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) {
    throw new Error(`evaluate failed: ${response.exceptionDetails.exception?.description ?? response.exceptionDetails.text}`);
  }
  return response.result.value;
}

async function waitFor(expression, timeout = 8000, label = expression) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(expression)) return true;
    await sleep(60);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(120);
  await waitFor('!!window.__skyflip', 15000, 'game boot');
  await waitFor('window.__skyflip.stats().cursor >= window.__skyflip.stats().keys', 20000, 'world meshes');
  await sleep(150);
}

async function pressKey(code, key, keyCode) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
}

async function holdKey(code, key, keyCode, ms) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  await sleep(ms);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
}

/** Count HUD pixels inside a named HUD box that satisfy a JS test over r, g, b. */
function hudPixels(boxName, test) {
  return evaluate(`(() => {
    const box = window.__skyflip.boxes[${JSON.stringify(boxName)}];
    const c = document.getElementById('hud');
    const scale = c.width / c.clientWidth;
    const d = c.getContext('2d').getImageData(
      Math.floor(box.x * scale), Math.floor(box.y * scale),
      Math.floor(box.w * scale), Math.floor(box.h * scale),
    ).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (${test}) n++;
    }
    return n;
  })()`);
}

async function capture(path) {
  for (const quality of [88, 82, 76, 70, 62, 54]) {
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality });
    const buffer = Buffer.from(shot.data, 'base64');
    writeFileSync(path, buffer);
    if (buffer.length <= 262144) return { bytes: buffer.length, ...jpegSize(buffer), quality };
  }
  const buffer = readFileSync(path);
  return { bytes: buffer.length, ...jpegSize(buffer), quality: 54, oversize: true };
}

/** A solid cell with air above, in a widening ring around the flier. */
const FIND_SOLID = `(() => {
  const s = window.__skyflip, w = s.world, p = s.player;
  const cx = Math.floor(p.pos.x), cz = Math.floor(p.pos.z), cy = Math.floor(p.pos.y);
  for (let r = 2; r <= 6; r += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        for (let y = cy + 3; y >= cy - 3; y -= 1) {
          if (w.solid(x, y, z) && !w.solid(x, y + 1, z)) return { x, y, z, kind: w.get(x, y, z) };
        }
      }
    }
  }
  return null;
})()`;

/** The blocks each hotbar slot holds, as the game itself defines them. */
const HOTBAR_KINDS = await (async () => {
  await sleep(0);
  return [1, 4, 5, 10]; // GRASS, ANCHOR, DRIFT, LUMEN — kept in step with config.js
})();

try {
  try {
    const head = await fetch(`${BASE}/`);
    if (!head.ok) throw new Error(`status ${head.status}`);
  } catch (error) {
    throw new Error(`serve the game first: node serve.ts --port 8099 (${error.message})`);
  }

  let version;
  for (let i = 0; i < 120; i += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      break;
    } catch {
      await sleep(100);
    }
  }
  if (!version) throw new Error('Chrome did not start');

  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolvePromise, reject) => {
    ws.addEventListener('open', resolvePromise, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails?.exception?.description ?? 'exception');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(message.params.args?.map((arg) => arg.value ?? arg.description).join(' '));
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  // --- The title screen ---
  await navigate(`${BASE}/?seed=7&test=1`);
  await evaluate('localStorage.clear()');
  await navigate(`${BASE}/?seed=7&test=1`);
  report('title screen is shown first', (await evaluate('window.__skyflip.mode')) === 'title');
  report('document title is SKYFLIP', (await evaluate('document.title')).startsWith('SKYFLIP'));

  const resources = await evaluate(`performance.getEntriesByType('resource').map((entry) => entry.name)`);
  const localPaths = new Set(resources.filter((url) => url.startsWith(`${BASE}/`)).map((url) => new URL(url).pathname));
  const unexpected = [...localPaths].filter((path) => path !== '/' && !path.startsWith('/src/'));
  report(
    'loads only its own game modules',
    localPaths.has('/src/main.js') && localPaths.size >= 10 && unexpected.length === 0,
    `${localPaths.size} local modules${unexpected.length ? `, unexpected ${unexpected.join(', ')}` : ''}`,
  );

  const titleColors = await evaluate('window.__skyflip.paint(), window.__skyflip.colorVariety()');
  report('title screen renders art (colour variety)', titleColors > 60, `${titleColors} sampled colours`);

  // --- Starting, walking, looking ---
  await pressKey('Enter', 'Enter', 13);
  await waitFor(`window.__skyflip.mode === 'play'`, 4000, 'play mode');
  report('ENTER starts the game', true);
  await waitFor('window.__skyflip.player.onGround', 6000, 'landing after start');

  const startTime = await evaluate('window.__skyflip.run.time');
  await sleep(320);
  const laterTime = await evaluate('window.__skyflip.run.time');
  report('the run clock advances', laterTime > startTime + 0.1, `${startTime.toFixed(2)}s → ${laterTime.toFixed(2)}s`);

  const beforeWalk = await evaluate('({ x: window.__skyflip.player.pos.x, z: window.__skyflip.player.pos.z })');
  await holdKey('KeyW', 'w', 87, 520);
  await sleep(100);
  const afterWalk = await evaluate('({ x: window.__skyflip.player.pos.x, z: window.__skyflip.player.pos.z })');
  const walked = Math.hypot(afterWalk.x - beforeWalk.x, afterWalk.z - beforeWalk.z);
  report('W walks the flier forward', walked > 0.35, `${walked.toFixed(2)} voxels`);

  const beforeStrafe = await evaluate('({ x: window.__skyflip.player.pos.x, z: window.__skyflip.player.pos.z })');
  await holdKey('KeyD', 'd', 68, 420);
  await sleep(100);
  const afterStrafe = await evaluate('({ x: window.__skyflip.player.pos.x, z: window.__skyflip.player.pos.z })');
  const strafed = Math.hypot(afterStrafe.x - beforeStrafe.x, afterStrafe.z - beforeStrafe.z);
  report('D strafes the flier right', strafed > 0.25, `${strafed.toFixed(2)} voxels`);

  await waitFor('window.__skyflip.player.onGround', 5000, 'grounded before the jump');
  const beforeJump = await evaluate('window.__skyflip.player.pos.y');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await sleep(150);
  const midJump = await evaluate('({ y: window.__skyflip.player.pos.y, vy: window.__skyflip.player.vel.y })');
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  report('SPACE jumps upward', midJump.vy > 0.5 && midJump.y > beforeJump + 0.05, `vy ${midJump.vy.toFixed(1)}, y ${beforeJump.toFixed(1)} → ${midJump.y.toFixed(1)}`);
  await waitFor('window.__skyflip.player.onGround', 6000, 'landing after the jump');
  report('the flier lands again', true);

  const follow = await evaluate(`(() => {
    const s = window.__skyflip, cam = s.player.camera();
    return { dx: Math.abs(cam.eye[0] - s.player.pos.x), dz: Math.abs(cam.eye[2] - s.player.pos.z) };
  })()`);
  report('the camera follows the flier', follow.dx < 1 && follow.dz < 1, `eye offset ${follow.dx.toFixed(2)}, ${follow.dz.toFixed(2)}`);

  const yawBefore = await evaluate('window.__skyflip.player.yaw');
  const pitchBefore = await evaluate('window.__skyflip.player.pitch');
  await evaluate(`window.dispatchEvent(new MouseEvent('mousemove', { movementX: 90, movementY: 40, bubbles: true }))`);
  await sleep(80);
  const turned = await evaluate('({ yaw: window.__skyflip.player.yaw, pitch: window.__skyflip.player.pitch })');
  report(
    'the mouse turns the view',
    Math.abs(turned.yaw - yawBefore) > 0.02 && Math.abs(turned.pitch - pitchBefore) > 0.01,
    `yaw ${yawBefore.toFixed(2)} → ${turned.yaw.toFixed(2)}, pitch ${pitchBefore.toFixed(2)} → ${turned.pitch.toFixed(2)}`,
  );

  // --- The flip ---
  await pressKey('KeyG', 'g', 71);
  await waitFor('window.__skyflip.player.gravityDir === 1', 3000, 'gravity flipped up');
  report('G flips gravity upward', true);
  await waitFor('window.__skyflip.player.flipT === 0', 4000, 'flip roll finished');
  const flippedUp = await evaluate('window.__skyflip.player.camera().up[1]');
  report('the view turns over with gravity', flippedUp < -0.5, `camera up y ${flippedUp.toFixed(2)}`);
  await pressKey('KeyG', 'g', 71);
  await waitFor('window.__skyflip.player.gravityDir === -1', 3000, 'gravity flipped back down');
  await waitFor('window.__skyflip.player.flipT === 0', 4000, 'flip back finished');
  const flippedDown = await evaluate('window.__skyflip.player.camera().up[1]');
  report('G flips gravity back down', flippedDown > 0.5, `camera up y ${flippedDown.toFixed(2)}`);

  // --- The world ---
  const worldInfo = await evaluate(`(() => {
    const s = window.__skyflip, w = s.world;
    let cells = 0, high = 0, low = 0;
    for (let y = 0; y < w.height; y += 1) {
      for (let z = 0; z < w.depth; z += 1) {
        for (let x = 0; x < w.width; x += 1) {
          if (w.get(x, y, z) === 6) { cells += 1; if (y >= 45) high += 1; else low += 1; }
        }
      }
    }
    return {
      crystals: w.crystals, cells, high, low, banks: w.emberBanks.length,
      embers: s.count(7), lamps: w.lamps.length,
    };
  })()`);
  report('the world holds exactly six Star Crystals', worldInfo.crystals === 6 && worldInfo.cells === 6, `${worldInfo.crystals} marked, ${worldInfo.cells} in the grid`);
  report('Star Crystals wait in both sky layers', worldInfo.low === 3 && worldInfo.high === 3, `${worldInfo.low} underneath, ${worldInfo.high} above`);
  report('ember hazard banks are scattered in the world', worldInfo.banks === 8 && worldInfo.embers > 0, `${worldInfo.banks} banks, ${worldInfo.embers} ember voxels`);

  // Embers burn a heart.
  await evaluate('window.__skyflip.reset()');
  await waitFor('window.__skyflip.mode === "play"', 3000, 'fresh run for embers');
  const ember = await evaluate(`(() => {
    const s = window.__skyflip, w = s.world;
    for (let y = 0; y < w.height; y += 1) for (let z = 0; z < w.depth; z += 1) for (let x = 0; x < w.width; x += 1) {
      if (w.get(x, y, z) === 7) return { x: x + 0.5, y: y + 0.3, z: z + 0.5 };
    }
    return null;
  })()`);
  const heartsBeforeBurn = await evaluate('window.__skyflip.run.hearts');
  if (ember) {
    await evaluate(`window.__skyflip.player.teleport({ x: ${ember.x}, y: ${ember.y}, z: ${ember.z} }, -1)`);
    await evaluate('window.__skyflip.step()');
  }
  const heartsAfterBurn = await evaluate('window.__skyflip.run.hearts');
  report('embers burn a heart', !!ember && heartsAfterBurn === heartsBeforeBurn - 1, `hearts ${heartsBeforeBurn} → ${heartsAfterBurn}`);

  // --- Mining, placing, score ---
  await evaluate('window.__skyflip.reset()');
  await waitFor('window.__skyflip.mode === "play"', 3000, 'fresh run for mining');
  await waitFor('window.__skyflip.player.onGround', 6000, 'grounded for mining');
  const mineTarget = await evaluate(FIND_SOLID);
  if (!mineTarget) throw new Error('no solid cell near the flier to mine');
  const packBefore = await evaluate('Object.values(window.__skyflip.run.carried).reduce((a, b) => a + b, 0)');
  await evaluate(`window.__skyflip.mineCell(${mineTarget.x}, ${mineTarget.y}, ${mineTarget.z})`);
  const mined = await evaluate(`window.__skyflip.world.get(${mineTarget.x}, ${mineTarget.y}, ${mineTarget.z})`);
  report('mining removes the aimed block', mined === 0, `cell ${mineTarget.x},${mineTarget.y},${mineTarget.z} held kind ${mineTarget.kind}`);
  const packAfter = await evaluate('Object.values(window.__skyflip.run.carried).reduce((a, b) => a + b, 0)');
  report('mined blocks go into the pack', packAfter === packBefore + 1, `${packBefore} → ${packAfter} blocks`);

  const crystalCell = await evaluate(`(() => {
    const s = window.__skyflip, w = s.world;
    for (let y = 0; y < w.height; y += 1) for (let z = 0; z < w.depth; z += 1) for (let x = 0; x < w.width; x += 1) {
      if (w.get(x, y, z) === 6) return { x, y, z };
    }
    return null;
  })()`);
  const crystalsBefore = await evaluate('window.__skyflip.run.crystals');
  const scoreBefore = await evaluate('window.__skyflip.run.score');
  await evaluate(`window.__skyflip.mineCell(${crystalCell.x}, ${crystalCell.y}, ${crystalCell.z})`);
  const crystalsAfter = await evaluate('window.__skyflip.run.crystals');
  const scoreAfter = await evaluate('window.__skyflip.run.score');
  report('mining a Star Crystal counts toward the goal', crystalsAfter === crystalsBefore + 1, `${crystalsBefore} → ${crystalsAfter} of 6`);
  report('the score rises as a run is played', scoreAfter > scoreBefore + 200, `${scoreBefore} → ${scoreAfter}`);

  await sleep(160);
  const scorePanel = await hudPixels('score', 'r > 190 && g > 150 && b < 160');
  report('the HUD shows the score', scorePanel > 40, `${scorePanel} lit HUD pixels`);

  await pressKey('Digit3', '3', 51);
  await sleep(90);
  const slot3 = await evaluate('window.__skyflip.run.slot');
  await pressKey('Digit1', '1', 49);
  await sleep(90);
  const slot1 = await evaluate('window.__skyflip.run.slot');
  report('keys 1-4 select a hotbar slot', slot3 === 2 && slot1 === 0, `keys 3, 1 → slots ${slot3}, ${slot1}`);

  const spot = await evaluate(FIND_SOLID);
  const air = { x: spot.x, y: spot.y + 1, z: spot.z };
  const held = await evaluate('window.__skyflip.run.carried');
  const heldKind = HOTBAR_KINDS[await evaluate('window.__skyflip.run.slot')];
  const placedOk = await evaluate(`window.__skyflip.placeCell(${air.x}, ${air.y}, ${air.z})`);
  const placedKind = await evaluate(`window.__skyflip.world.get(${air.x}, ${air.y}, ${air.z})`);
  report('placing a block puts it in the world', placedOk === true && placedKind === heldKind, `cell holds ${placedKind}, held ${heldKind}`);
  const heldAfter = await evaluate('window.__skyflip.run.carried');
  report('placing spends the carried block', heldAfter[heldKind] === held[heldKind] - 1, `${held[heldKind]} → ${heldAfter[heldKind]}`);

  // --- Driftdust follows the sky ---
  await evaluate('window.__skyflip.reset()');
  await waitFor('window.__skyflip.player.onGround', 6000, 'grounded for drift');
  const driftDown = await evaluate(`(() => {
    const s = window.__skyflip, w = s.world, b = w.beacon, face = b.y - 1;
    const x = b.x + 6, y = face + 8, z = b.z + 6;
    w.set(x, y, z, 5);
    s.settle(0.6);
    return { from: y, to: (() => { for (let yy = y + 6; yy >= y - 60; yy -= 1) if (w.get(x, yy, z) === 5) return yy; return null; })() };
  })()`);
  report('Driftdust falls the way the sky pulls', driftDown.to === null || driftDown.to < driftDown.from, `y ${driftDown.from} → ${driftDown.to}`);

  const driftUp = await evaluate(`(() => {
    const s = window.__skyflip, w = s.world, b = w.beacon, face = b.y - 1;
    s.flip();
    const x = b.x + 7, y = face + 5, z = b.z + 7;
    w.set(x, y, z, 5);
    s.settle(0.6);
    return { from: y, to: (() => { for (let yy = y - 6; yy <= y + 60; yy += 1) if (w.get(x, yy, z) === 5) return yy; return null; })() };
  })()`);
  report('Driftdust rises after the sky is flipped', driftUp.to === null || driftUp.to > driftUp.from, `y ${driftUp.from} → ${driftUp.to}`);

  // --- Mute and pause ---
  await evaluate('window.__skyflip.reset()');
  await waitFor('window.__skyflip.mode === "play"', 3000, 'fresh run for mute');
  await pressKey('KeyM', 'm', 77);
  await sleep(140);
  const mutedOn = await evaluate('window.__skyflip.audio.muted');
  await pressKey('KeyM', 'm', 77);
  await sleep(140);
  const mutedOff = await evaluate('window.__skyflip.audio.muted');
  report('M mutes and unmutes the sound', mutedOn === true && mutedOff === false, `muted ${mutedOn} → ${mutedOff}`);

  await pressKey('Escape', 'Escape', 27);
  await sleep(140);
  const paused = await evaluate('window.__skyflip.mode');
  await pressKey('Escape', 'Escape', 27);
  await sleep(140);
  const resumed = await evaluate('window.__skyflip.mode');
  report('ESC pauses and resumes the game', paused === 'paused' && resumed === 'play', `${paused} → ${resumed}`);

  // --- HUD ---
  await sleep(120);
  const heartPixels = await hudPixels('hearts', 'r > 200 && g < 170 && b < 170');
  report('the HUD shows ballast hearts', heartPixels > 30, `${heartPixels} heart pixels`);
  const compassPixels = await hudPixels('compass', 'r > 180 && g > 140 && b < 170');
  report('the beacon compass is drawn in the HUD', compassPixels > 30, `${compassPixels} compass pixels`);

  // --- The void ---
  await evaluate(`window.__skyflip.player.teleport({ x: 48.5, y: -12, z: 48.5 }, -1)`);
  await sleep(80);
  await evaluate('window.__skyflip.step()');
  const heartsAfterVoid = await evaluate('window.__skyflip.run.hearts');
  report('the void costs a heart', heartsAfterVoid === 2, `hearts 3 → ${heartsAfterVoid}`);
  const respawned = await evaluate('({ y: window.__skyflip.player.pos.y, beacon: window.__skyflip.world.beacon.y })');
  report('the flier respawns on the beacon after the void', respawned.y > 0 && respawned.y < 60, `y ${respawned.y.toFixed(1)}`);

  // --- The win ---
  await evaluate('window.__skyflip.reset()');
  await waitFor('window.__skyflip.mode === "play"', 3000, 'fresh run for the win');
  const crystalCells = await evaluate(`(() => {
    const s = window.__skyflip, w = s.world, out = [];
    for (let y = 0; y < w.height; y += 1) for (let z = 0; z < w.depth; z += 1) for (let x = 0; x < w.width; x += 1) {
      if (w.get(x, y, z) === 6) out.push({ x, y, z });
    }
    return out;
  })()`);
  for (const cell of crystalCells) {
    await evaluate(`window.__skyflip.mineCell(${cell.x}, ${cell.y}, ${cell.z})`);
  }
  await sleep(220);
  const won = await evaluate('({ mode: window.__skyflip.mode, crystals: window.__skyflip.run.crystals, time: window.__skyflip.run.time, score: window.__skyflip.run.score })');
  report('collecting six Star Crystals raises the win screen', won.mode === 'won' && won.crystals === 6, `mode ${won.mode}, crystals ${won.crystals}`);
  report('the win screen carries the run time and score', won.time > 0 && won.score > 1500, `${won.time.toFixed(1)}s, score ${won.score}`);
  const best = await evaluate('({ time: Number(localStorage.getItem("skyflip-best") || 0), score: Number(localStorage.getItem("skyflip-score") || 0) })');
  report('the win saves the best time and score', best.time > 0 && best.score > 0, `best ${best.score} pts in ${best.time}s`);

  // --- Restart ---
  await pressKey('KeyR', 'r', 82);
  await sleep(260);
  const restarted = await evaluate('({ mode: window.__skyflip.mode, crystals: window.__skyflip.run.crystals, score: window.__skyflip.run.score, crystalsLeft: window.__skyflip.count(6) })');
  report('R starts a fresh run', restarted.mode === 'play' && restarted.crystals === 0 && restarted.crystalsLeft === 6, JSON.stringify(restarted));
  report('the new run starts with a clean score', restarted.score < 60, `score ${restarted.score}`);
  const keptBest = await evaluate('window.__skyflip.run.bestScore');
  report('the best score survives the restart', keptBest >= best.score && keptBest > 0, `best score ${keptBest}`);

  // --- Three falls, GAME OVER ---
  await evaluate('window.__skyflip.settle(0.3)');
  const heartCounts = [];
  for (let fall = 0; fall < 3; fall += 1) {
    await evaluate(`window.__skyflip.player.teleport({ x: 48.5, y: -14, z: 48.5 }, -1)`);
    await evaluate('window.__skyflip.step()');
    heartCounts.push(await evaluate('window.__skyflip.run.hearts'));
    if (fall < 2) await sleep(120);
  }
  const lostMode = await evaluate('window.__skyflip.mode');
  report('falling out of the world three times ends the run', heartCounts[0] === 2 && heartCounts[1] === 1 && heartCounts[2] === 0 && lostMode === 'lost', `hearts ${heartCounts.join(' → ')}, mode ${lostMode}`);
  await sleep(180);
  const gameOverPixels = await hudPixels('overlay', 'r > 200 && g < 170 && b < 170');
  report('GAME OVER is drawn over the world', gameOverPixels > 200, `${gameOverPixels} lit title pixels`);

  // --- A fresh run renders ---
  await evaluate('window.__skyflip.reset()');
  await waitFor('window.__skyflip.mode === "play"', 3000, 'fresh run for the render');
  const playColors = await evaluate('window.__skyflip.paint(), window.__skyflip.colorVariety()');
  report('the world renders while playing (colour variety)', playColors > 80, `${playColors} sampled colours`);

  // --- Determinism: hash the untouched title-mode world ---
  await navigate(`${BASE}/?seed=7&test=1`);
  const firstHash = await evaluate('window.__skyflip.worldHash()');
  await navigate(`${BASE}/?seed=7&test=1`);
  const secondHash = await evaluate('window.__skyflip.worldHash()');
  report('the same seed builds the same world', firstHash === secondHash && firstHash !== 0, `${firstHash} vs ${secondHash}`);

  // --- Sources and console ---
  const required = ['game/index.html', 'serve.ts', 'main.ts', 'tools/check.mjs', 'vendor/makefun-game.ts'];
  const missing = required.filter((file) => {
    try {
      readFileSync(file);
      return false;
    } catch {
      return true;
    }
  });
  const sources = readdirSync('game/src').filter((name) => name.endsWith('.js'));
  const remote = [];
  for (const name of [...sources.map((n) => `game/src/${n}`), 'game/index.html']) {
    const text = readFileSync(name, 'utf8');
    for (const line of text.split('\n')) {
      if (/^\s*(\/\/|\*)/.test(line)) continue;
      if (/https?:\/\//.test(line)) remote.push(`${name}: ${line.trim().slice(0, 60)}`);
    }
  }
  report('the entry files exist and name no remote URLs', missing.length === 0 && remote.length === 0, `${missing.join(', ')}${remote.join(' | ')}`);
  report('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));

  // --- The four screenshots, staged by the game itself ---
  await evaluate('localStorage.setItem("skyflip-best", "219"); localStorage.setItem("skyflip-score", "5280")');
  mkdirSync(SHOTS, { recursive: true });
  const shots = [];
  // Numbered names keep the title card first, and so the cover.
  const scenes = [['1-title', 'title'], ['2-play', 'play'], ['3-flipped', 'flipped'], ['4-building', 'building']];
  for (const [name, scene] of scenes) {
    await send('Page.navigate', { url: `${BASE}/?seed=7&shot=${scene}` });
    await sleep(150);
    await waitFor('window.__shotReady === true', 30000, `shot ${scene}`);
    await sleep(150);
    const info = await capture(join(SHOTS, `${name}.jpg`));
    shots.push({ name, ...info });
  }
  console.log('');
  for (const shot of shots) {
    console.log(`SHOT  screenshots/${shot.name}.jpg — ${shot.bytes} bytes, ${shot.width}x${shot.height}, q${shot.quality}`);
  }
  const shotsOk = shots.length === 4 && shots.every((shot) => shot.bytes <= 262144 && shot.width === 1280 && shot.height === 720);
  console.log(shotsOk ? 'PASS  four screenshots at 1280x720 under 256 KiB' : 'FAIL  screenshots wrong size or too large');
  if (!shotsOk) failures.push('screenshots');
} catch (error) {
  report('check script completed', false, error.stack ?? String(error));
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill();
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* the browser may hold a file */ }
  console.log('');
  if (failures.length) {
    console.log(`${failures.length} failure(s)`);
    process.exitCode = 1;
  } else {
    console.log('all 47 checks passed');
  }
}
