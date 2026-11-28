// The game proper: one loop, the screens (title, playing, paused, won, lost),
// the HUD, the input map and the rules that turn blocks, embers and flips into
// score. The world, the flier, the renderer and the synth each live beside this
// file with one job of their own.

import {
  AIR, ANCHOR, BLOCKS, COLORS, CRYSTAL, DEPTH, DRIFT, EMBER, GRASS, HEAT,
  HEIGHT, HOTBAR, LUMEN, PHYSICS, SCORE, SPAWN, START_KIT, STORAGE, WIDTH,
} from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Renderer } from './render.js';
import { Audio } from './audio.js';
import { raycast } from './raycast.js';

const TITLE = 'SKYFLIP: Pulau Terbalik';
const SANS = 'system-ui, "Segoe UI", Roboto, sans-serif';
const MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
const HEART_TOTAL = 3;
const GOAL = 6;

const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed')) || 7;
const TEST = params.get('test') === '1';
const SHOT = params.get('shot');

function readBest() {
  let bestScore = 0;
  let bestTime = 0;
  try {
    bestScore = Number(localStorage.getItem(STORAGE.bestScore) || 0) || 0;
    bestTime = Number(localStorage.getItem(STORAGE.bestTime) || 0) || 0;
  } catch {
    // A browser with storage off just plays without a best line.
  }
  return { bestScore, bestTime };
}

function saveBest(score, time) {
  try {
    if (score > 0) localStorage.setItem(STORAGE.bestScore, String(Math.round(score)));
    if (time > 0) localStorage.setItem(STORAGE.bestTime, String(Math.round(time * 10) / 10));
  } catch {
    // Nothing to do: the run simply is not remembered.
  }
}

function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function plate(ctx, x, y, w, h, alpha = 0.5) {
  ctx.fillStyle = `rgba(8, 15, 28, ${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(143, 215, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ---- The HUD ------------------------------------------------------------

class Hud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.boxes = {
      score: { x: 24, y: 24, w: 300, h: 132 },
      hearts: { x: 1010, y: 24, w: 246, h: 64 },
      compass: { x: 570, y: 24, w: 140, h: 124 },
      hotbar: { x: 480, y: 596, w: 320, h: 110 },
      gravity: { x: 24, y: 596, w: 240, h: 110 },
    };
  }

  resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(320, Math.floor(window.innerWidth));
    const height = Math.max(180, Math.floor(window.innerHeight));
    if (this.canvas.width !== Math.floor(width * ratio) || this.canvas.height !== Math.floor(height * ratio)) {
      this.canvas.width = Math.floor(width * ratio);
      this.canvas.height = Math.floor(height * ratio);
    }
    this.width = width;
    this.height = height;
    this.dpr = ratio;
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.layout();
  }

  layout() {
    const w = this.width;
    const h = this.height;
    this.boxes = {
      score: { x: 24, y: 24, w: 300, h: 132 },
      hearts: { x: w - 270, y: 20, w: 246, h: 68 },
      compass: { x: Math.round(w / 2) - 70, y: 20, w: 140, h: 128 },
      hotbar: { x: Math.round(w / 2) - 160, y: h - 124, w: 320, h: 110 },
      gravity: { x: 24, y: h - 124, w: 240, h: 110 },
      overlay: { x: Math.round(w / 2) - 340, y: 240, w: 680, h: 240 },
    };
  }

  draw(game) {
    if (this.width !== Math.floor(window.innerWidth) || this.height !== Math.floor(window.innerHeight)) {
      this.resize();
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    if (game.mode === 'title') {
      this.titleScreen(game);
      return;
    }
    this.dashboard(game);
    if (game.mode === 'paused') this.card(game, 'PAUSED', COLORS.paper, 'ESC RESUMES · R RESTARTS · M MUTES');
    if (game.mode === 'won') this.card(game, 'SKY RESTORED', COLORS.gold, 'SIX STARS HOME · R FLIES AGAIN');
    if (game.mode === 'lost') this.card(game, 'GAME OVER', COLORS.rose, 'THE BALLAST RAN OUT · R RESTARTS');
  }

  titleScreen(game) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, 'rgba(9, 14, 34, 0.86)');
    sky.addColorStop(0.55, 'rgba(12, 24, 48, 0.62)');
    sky.addColorStop(1, 'rgba(28, 52, 84, 0.78)');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.teal;
    ctx.font = `600 13px ${MONO}`;
    ctx.letterSpacing = '6px';
    ctx.fillText('MAKE.FUN · MAKE MINECRAFT', w / 2, h * 0.2);
    ctx.letterSpacing = '0px';

    ctx.fillStyle = COLORS.paper;
    ctx.font = `800 ${Math.min(96, Math.round(w * 0.088))}px ${SANS}`;
    ctx.fillText('SKYFLIP', w / 2, h * 0.33);

    ctx.fillStyle = COLORS.gold;
    ctx.font = `600 ${Math.min(30, Math.round(w * 0.026))}px ${SANS}`;
    ctx.fillText('P U L A U   T E R B A L I K', w / 2, h * 0.4);

    ctx.fillStyle = 'rgba(233, 244, 255, 0.82)';
    ctx.font = `400 ${Math.min(17, Math.round(w * 0.0145))}px ${SANS}`;
    ctx.fillText('Two mirrored skies. Six Star Crystals. One flier who can fall upward.', w / 2, h * 0.47);

    const rows = [
      'WASD MOVE  ·  SPACE JUMP  ·  SHIFT RUN  ·  MOUSE LOOK',
      'LEFT MINE  ·  RIGHT BUILD  ·  1-4 OR WHEEL PICK A BLOCK',
      'G FLIP GRAVITY  ·  ESC PAUSE  ·  M MUTE  ·  R RESTART',
    ];
    ctx.font = `500 ${Math.min(15, Math.round(w * 0.0125))}px ${MONO}`;
    rows.forEach((row, index) => {
      ctx.fillStyle = index === 2 ? COLORS.teal : 'rgba(226, 240, 255, 0.78)';
      ctx.fillText(row, w / 2, h * 0.57 + index * 26);
    });

    const pulse = 0.55 + 0.45 * Math.sin(game.now * 3.2);
    ctx.fillStyle = `rgba(255, 210, 87, ${0.55 + pulse * 0.45})`;
    ctx.font = `700 ${Math.min(22, Math.round(w * 0.019))}px ${SANS}`;
    ctx.fillText('PRESS ENTER OR CLICK TO FLY', w / 2, h * 0.74);

    if (game.run.bestScore > 0 || game.run.bestTime > 0) {
      ctx.fillStyle = 'rgba(200, 222, 244, 0.7)';
      ctx.font = `500 13px ${MONO}`;
      ctx.fillText(
        `BEST  ${Math.round(game.run.bestScore)} PTS  ·  ${formatTime(game.run.bestTime)}`,
        w / 2,
        h * 0.79,
      );
    }
    ctx.textAlign = 'left';
  }

  dashboard(game) {
    const ctx = this.ctx;
    const b = this.boxes;
    const run = game.run;

    plate(ctx, b.score.x, b.score.y, b.score.w, b.score.h, 0.46);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(150, 190, 225, 0.85)';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillText('SCORE', b.score.x + 18, b.score.y + 24);
    ctx.fillStyle = COLORS.gold;
    ctx.font = `800 34px ${SANS}`;
    ctx.fillText(`${Math.round(run.score)}`, b.score.x + 18, b.score.y + 60);
    ctx.fillStyle = 'rgba(200, 222, 244, 0.72)';
    ctx.font = `500 12px ${MONO}`;
    ctx.fillText(`BEST ${Math.max(run.bestScore, Math.round(run.score))}`, b.score.x + 18, b.score.y + 84);
    ctx.fillStyle = COLORS.teal;
    ctx.fillText(`TIME ${formatTime(run.time)}`, b.score.x + 18, b.score.y + 104);
    ctx.fillStyle = 'rgba(200, 222, 244, 0.6)';
    ctx.fillText(`FLIPS ${run.flips}`, b.score.x + 150, b.score.y + 104);

    // Ballast hearts, right-aligned.
    for (let i = 0; i < HEART_TOTAL; i += 1) {
      const x = b.hearts.x + b.hearts.w - 34 - i * 46;
      const y = b.hearts.y + 16;
      this.heart(x + 15, y, 30, i < run.hearts);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.paper;
    ctx.font = `700 15px ${MONO}`;
    ctx.fillText(`STARS ${run.crystals} / ${GOAL}`, b.hearts.x + b.hearts.w, b.hearts.y + 60);
    ctx.textAlign = 'left';

    this.compass(game);
    this.hotbar(game);
    this.gravityBadge(game);

    if (game.mode === 'play' || game.mode === 'paused') {
      const cx = this.width / 2;
      const cy = this.height / 2;
      ctx.strokeStyle = 'rgba(255, 246, 214, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy);
      ctx.lineTo(cx - 3, cy);
      ctx.moveTo(cx + 3, cy);
      ctx.lineTo(cx + 9, cy);
      ctx.moveTo(cx, cy - 9);
      ctx.lineTo(cx, cy - 3);
      ctx.moveTo(cx, cy + 3);
      ctx.lineTo(cx, cy + 9);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 246, 214, 0.9)';
      ctx.fillRect(cx - 1, cy - 1, 2, 2);
    }

    if (game.heatCooldown > 0 && game.mode === 'play') {
      const strength = Math.min(0.42, game.heatCooldown * 0.3);
      const edge = ctx.createRadialGradient(
        this.width / 2, this.height / 2, this.height * 0.28,
        this.width / 2, this.height / 2, this.height * 0.78,
      );
      edge.addColorStop(0, 'rgba(255, 90, 60, 0)');
      edge.addColorStop(1, `rgba(255, 90, 60, ${strength})`);
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (game.messageTime > 0 && game.message) {
      ctx.textAlign = 'center';
      const alpha = Math.min(1, game.messageTime * 1.4);
      ctx.fillStyle = `rgba(255, 226, 160, ${alpha})`;
      ctx.font = `700 17px ${MONO}`;
      ctx.fillText(game.message, this.width / 2, this.boxes.hotbar.y - 26);
      ctx.textAlign = 'left';
    }
  }

  heart(x, y, size, filled) {
    const ctx = this.ctx;
    const s = size;
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.3);
    ctx.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.04, x - s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x - s * 0.5, y + s * 0.62, x - s * 0.16, y + s * 0.82, x, y + s);
    ctx.bezierCurveTo(x + s * 0.16, y + s * 0.82, x + s * 0.5, y + s * 0.62, x + s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x + s * 0.5, y - s * 0.04, x, y, x, y + s * 0.3);
    ctx.closePath();
    if (filled) {
      ctx.fillStyle = COLORS.rose;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 220, 220, 0.9)';
    } else {
      ctx.fillStyle = 'rgba(255, 107, 107, 0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 107, 107, 0.45)';
    }
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  compass(game) {
    const ctx = this.ctx;
    const box = this.boxes.compass;
    const cx = box.x + box.w / 2;
    const cy = box.y + 46;
    const radius = 32;

    ctx.fillStyle = 'rgba(8, 15, 28, 0.46)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(143, 215, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const nearest = game.nearestCrystal();
    let distance = 0;
    let angle = 0;
    if (nearest) {
      const cam = game.player.camera();
      const dx = nearest.x + 0.5 - cam.eye[0];
      const dy = nearest.y + 0.5 - cam.eye[1];
      const dz = nearest.z + 0.5 - cam.eye[2];
      distance = Math.hypot(dx, dy, dz);
      const sx = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
      const sz = dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2];
      angle = Math.atan2(sx, sz);
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(9, -4);
    ctx.lineTo(0, -9);
    ctx.lineTo(-9, -4);
    ctx.closePath();
    ctx.fillStyle = nearest ? COLORS.gold : 'rgba(255, 210, 87, 0.35)';
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200, 222, 244, 0.8)';
    ctx.font = `600 10px ${MONO}`;
    ctx.fillText(nearest ? `STAR ${Math.round(distance)}m` : 'STAR CLEAR', cx, cy + radius + 26);
    ctx.textAlign = 'left';
  }

  hotbar(game) {
    const ctx = this.ctx;
    const box = this.boxes.hotbar;
    const run = game.run;
    const size = 64;
    const gap = 8;
    const total = HOTBAR.length * size + (HOTBAR.length - 1) * gap;
    const x0 = box.x + (box.w - total) / 2;
    const y0 = box.y + 8;

    for (let i = 0; i < HOTBAR.length; i += 1) {
      const kind = HOTBAR[i];
      const block = BLOCKS[kind];
      const x = x0 + i * (size + gap);
      const selected = i === run.slot;
      ctx.fillStyle = selected ? 'rgba(30, 58, 92, 0.92)' : 'rgba(10, 18, 32, 0.72)';
      ctx.beginPath();
      ctx.roundRect(x, y0, size, size, 8);
      ctx.fill();
      ctx.strokeStyle = selected ? COLORS.gold : 'rgba(143, 215, 255, 0.28)';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.stroke();

      const swatch = COLORS[kindColor(kind)];
      ctx.fillStyle = swatch;
      ctx.beginPath();
      ctx.roundRect(x + 14, y0 + 10, size - 28, 22, 4);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(x + 14, y0 + 10, size - 28, 7);

      ctx.textAlign = 'center';
      ctx.fillStyle = selected ? COLORS.paper : 'rgba(214, 232, 248, 0.78)';
      ctx.font = `600 10px ${MONO}`;
      ctx.fillText(block ? block.name.toUpperCase().slice(0, 9) : 'BLOCK', x + size / 2, y0 + 47);
      const carried = run.carried[kind] || 0;
      ctx.fillStyle = carried > 0 ? COLORS.teal : 'rgba(255, 107, 107, 0.8)';
      ctx.font = `700 13px ${MONO}`;
      ctx.fillText(String(carried), x + size / 2, y0 + 61);

      ctx.fillStyle = 'rgba(150, 190, 225, 0.7)';
      ctx.font = `600 9px ${MONO}`;
      ctx.fillText(String(i + 1), x + 10, y0 + 13);
    }
    ctx.textAlign = 'left';
  }

  gravityBadge(game) {
    const ctx = this.ctx;
    const box = this.boxes.gravity;
    plate(ctx, box.x, box.y, box.w, box.h, 0.46);
    const flipped = game.player.gravityDir === 1;
    ctx.fillStyle = 'rgba(150, 190, 225, 0.85)';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillText('GRAVITY', box.x + 18, box.y + 24);

    const cx = box.x + 46;
    const cy = box.y + 58;
    ctx.strokeStyle = flipped ? COLORS.rose : COLORS.teal;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 16);
    ctx.lineTo(cx, cy - 16);
    ctx.stroke();
    ctx.beginPath();
    if (flipped) {
      ctx.moveTo(cx, cy + 22);
      ctx.lineTo(cx - 8, cy + 10);
      ctx.lineTo(cx + 8, cy + 10);
    } else {
      ctx.moveTo(cx, cy - 22);
      ctx.lineTo(cx - 8, cy - 10);
      ctx.lineTo(cx + 8, cy - 10);
    }
    ctx.closePath();
    ctx.fillStyle = flipped ? COLORS.rose : COLORS.teal;
    ctx.fill();

    ctx.fillStyle = flipped ? COLORS.rose : COLORS.teal;
    ctx.font = `700 14px ${MONO}`;
    ctx.fillText(flipped ? 'UP — CEILING' : 'DOWN — CROWN', box.x + 78, box.y + 56);
    ctx.fillStyle = 'rgba(200, 222, 244, 0.62)';
    ctx.font = `500 10px ${MONO}`;
    ctx.fillText(flipped ? 'G FLIPS BACK DOWN' : 'G FLIPS UP', box.x + 78, box.y + 76);
  }

  card(game, text, color, hint) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.fillStyle = 'rgba(6, 10, 20, 0.62)';
    ctx.fillRect(0, 0, w, h);

    const panel = this.boxes.overlay;
    plate(ctx, panel.x, panel.y, panel.w, panel.h, 0.82);
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = `800 ${Math.min(64, Math.round(w * 0.055))}px ${SANS}`;
    ctx.fillText(text, w / 2, panel.y + 88);

    ctx.fillStyle = COLORS.paper;
    ctx.font = `700 18px ${MONO}`;
    ctx.fillText(
      `STARS ${game.run.crystals} / ${GOAL}   ·   SCORE ${Math.round(game.run.score)}   ·   TIME ${formatTime(game.run.time)}`,
      w / 2,
      panel.y + 138,
    );
    ctx.fillStyle = 'rgba(200, 222, 244, 0.72)';
    ctx.font = `500 12px ${MONO}`;
    ctx.fillText(hint, w / 2, panel.y + 176);
    if (game.run.bestScore > 0) {
      ctx.fillStyle = COLORS.gold;
      ctx.font = `600 13px ${MONO}`;
      ctx.fillText(
        `BEST ${Math.round(game.run.bestScore)} PTS · ${formatTime(game.run.bestTime)}`,
        w / 2,
        panel.y + 204,
      );
    }
    ctx.textAlign = 'left';
  }
}

function kindColor(kind) {
  return {
    [GRASS]: 'skyLow',
    [ANCHOR]: 'slate',
    [DRIFT]: 'gold',
    [LUMEN]: 'sun',
  }[kind] || 'slate';
}

// ---- The game -----------------------------------------------------------

class Game {
  constructor(canvas, hudCanvas) {
    this.seed = SEED;
    this.mode = 'title';
    this.now = 0;
    this.world = new World(this.seed);
    this.player = new Player(this.world);
    this.player.spawn(this.world, this.world.spawn, -1);
    this.renderer = new Renderer(canvas);
    this.renderer.setWorld(this.world);
    this.audio = new Audio();
    this.hud = new Hud(hudCanvas);
    this.hud.resize();

    const best = readBest();
    this.run = this.freshRun(best.bestScore, best.bestTime);
    this.target = null;
    this.message = '';
    this.messageTime = 0;
    this.heatCooldown = 0;
    this.shake = 0;
    this.held = { mine: false, place: false };
    this.holdClock = { mine: 0, place: 0 };
    this.input = { forward: false, backward: false, left: false, right: false, run: false, jump: false };
    this.keys = new Set();
  }

  freshRun(bestScore, bestTime) {
    return {
      score: 0,
      time: 0,
      hearts: HEART_TOTAL,
      crystals: 0,
      slot: 0,
      carried: { ...START_KIT },
      flips: 0,
      bestScore,
      bestTime,
    };
  }

  start() {
    if (this.mode !== 'title') return;
    this.audio.unlock();
    this.player.spawn(this.world, this.world.spawn, -1);
    this.run = this.freshRun(this.run.bestScore, this.run.bestTime);
    this.mode = 'play';
    this.message = 'MINE THE STARS · G FLIPS THE SKY';
    this.messageTime = 4;
  }

  reset() {
    const best = readBest();
    this.world = new World(this.seed);
    this.renderer.setWorld(this.world);
    this.player.spawn(this.world, this.world.spawn, -1);
    this.run = this.freshRun(Math.max(best.bestScore, this.run.bestScore), Math.max(best.bestTime, this.run.bestTime));
    this.mode = 'play';
    this.target = null;
    this.message = 'NEW FLIGHT';
    this.messageTime = 1.6;
    this.heatCooldown = 0;
    this.shake = 0;
    this.held = { mine: false, place: false };
    this.holdClock = { mine: 0, place: 0 };
  }

  pause() {
    if (this.mode === 'play') this.mode = 'paused';
    else if (this.mode === 'paused') this.mode = 'play';
  }

  toggleMute() {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.message = muted ? 'SOUND OFF' : 'SOUND ON';
    this.messageTime = 1.4;
  }

  flipGravity() {
    if (this.mode !== 'play' && this.mode !== 'paused') return;
    this.player.gravityDir *= -1;
    this.player.flipT = 1;
    this.player.onGround = false;
    this.player.vel.y = -this.player.gravityDir * 2.4;
    this.run.flips += 1;
    this.run.score += SCORE.flip;
    this.audio.flip();
    this.message = this.player.gravityDir === 1 ? 'FALLING UP' : 'FALLING DOWN';
    this.messageTime = 1.5;
    this.settleDrift();
  }

  settleDrift() {
    this.world.settle(this.player.gravityDir);
  }

  // ---- simulation ----

  update(dt) {
    this.now += dt;
    if (this.messageTime > 0) this.messageTime = Math.max(0, this.messageTime - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.4);
    if (this.mode !== 'play') return;

    this.run.time += dt;
    this.player.update(dt, this.input);
    this.target = this.aim();
    this.heatCooldown = Math.max(0, this.heatCooldown - dt);

    for (const action of ['mine', 'place']) {
      if (!this.held[action]) {
        this.holdClock[action] = 0;
        continue;
      }
      this.holdClock[action] -= dt;
      if (this.holdClock[action] <= 0) {
        this.holdClock[action] = action === 'mine' ? 0.24 : 0.3;
        if (action === 'mine') this.mine();
        else this.place();
      }
    }

    this.hazards(dt);
    if (this.run.crystals >= GOAL) this.win();
  }

  aim() {
    const camera = this.player.camera();
    const maxDistance = PHYSICS.reach;
    return raycast(this.world, camera.eye, camera.forward, maxDistance);
  }

  nearestCrystal() {
    const cells = this.world.crystalCells;
    if (!cells.length) return null;
    const eye = this.player.camera().eye;
    let best = cells[0];
    let bestDistance = Infinity;
    for (const cell of cells) {
      const d = (cell.x + 0.5 - eye[0]) ** 2 + (cell.y + 0.5 - eye[1]) ** 2 + (cell.z + 0.5 - eye[2]) ** 2;
      if (d < bestDistance) {
        bestDistance = d;
        best = cell;
      }
    }
    return best;
  }

  count(kind) {
    let total = 0;
    for (let i = 0; i < this.world.cells.length; i += 1) if (this.world.cells[i] === kind) total += 1;
    return total;
  }

  // ---- blocks ----

  mine() {
    const target = this.target;
    if (!target) return false;
    return this.mineCell(target.x, target.y, target.z);
  }

  mineCell(x, y, z) {
    const kind = this.world.get(x, y, z);
    if (kind === AIR) return false;
    this.world.set(x, y, z, AIR);
    if (kind === CRYSTAL) {
      this.run.crystals += 1;
      this.run.score += SCORE.crystal;
      this.audio.chime();
      this.message = this.run.crystals >= GOAL ? 'THE LAST STAR' : `STARCRYSTAL ${this.run.crystals} / ${GOAL}`;
      this.messageTime = 2.2;
    } else {
      const carried = this.run.carried;
      carried[kind] = (carried[kind] || 0) + 1;
      const bonus = kind === ANCHOR ? SCORE.mineAnchor : kind === LUMEN ? SCORE.mineLumen : SCORE.mine;
      this.run.score += bonus;
      this.audio.mine(kind);
    }
    if (kind === DRIFT) this.settleDrift();
    return true;
  }

  place() {
    const target = this.target;
    if (!target) return false;
    const cell = {
      x: target.x + target.normal[0],
      y: target.y + target.normal[1],
      z: target.z + target.normal[2],
    };
    return this.placeCell(cell.x, cell.y, cell.z);
  }

  placeCell(x, y, z) {
    if (!this.world.inside(x, y, z)) return false;
    if (this.world.solid(x, y, z)) return false;
    const kind = HOTBAR[this.run.slot];
    if (!kind) return false;
    if ((this.run.carried[kind] || 0) <= 0) {
      this.message = 'NO BLOCKS LEFT IN THAT SLOT';
      this.messageTime = 1.4;
      return false;
    }
    if (this.player.intersects({ x, y, z })) return false;
    this.world.set(x, y, z, kind);
    this.run.carried[kind] -= 1;
    this.audio.place();
    return true;
  }

  // ---- hazards and score ----

  hazards() {
    const pos = this.player.pos;
    if (
      pos.y < -4 || pos.y > HEIGHT + 4 ||
      pos.x < -2 || pos.x > WIDTH + 2 || pos.z < -2 || pos.z > DEPTH + 2
    ) {
      this.damage('void');
      return;
    }
    if (this.heatCooldown > 0) return;
    if (this.nearEmber()) this.damage('ember');
  }

  // Heat is a property of the ember blocks themselves, so a bank dug into the
  // ceiling burns the same as one lying on a mirrored crown.
  nearEmber() {
    const cx = this.player.pos.x;
    const cy = this.player.pos.y + this.player.height / 2;
    const cz = this.player.pos.z;
    const reach = HEAT.radius;
    const x0 = Math.floor(cx - reach);
    const x1 = Math.floor(cx + reach);
    const y0 = Math.floor(cy - reach);
    const y1 = Math.floor(cy + reach);
    const z0 = Math.floor(cz - reach);
    const z1 = Math.floor(cz + reach);
    for (let y = y0; y <= y1; y += 1) {
      for (let z = z0; z <= z1; z += 1) {
        for (let x = x0; x <= x1; x += 1) {
          if (this.world.get(x, y, z) !== EMBER) continue;
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const dz = z + 0.5 - cz;
          if (dx * dx + dy * dy + dz * dz < reach * reach) return true;
        }
      }
    }
    return false;
  }

  damage(reason) {
    this.run.hearts -= 1;
    this.audio.hurt();
    this.shake = 1;
    this.message = reason === 'ember' ? 'THE EMBER BURNED A BALLOON' : 'THE VOID TOOK A BALLOON';
    this.messageTime = 2.4;
    this.heatCooldown = HEAT.cooldown;
    if (this.run.hearts <= 0) {
      this.lose();
      return;
    }
    this.player.spawn(this.world, this.world.spawn, -1);
  }

  lose() {
    this.mode = 'lost';
    const bestScore = Math.max(this.run.bestScore, Math.round(this.run.score));
    this.run.bestScore = bestScore;
    saveBest(bestScore, this.run.bestTime);
  }

  win() {
    if (this.mode !== 'play') return;
    this.mode = 'won';
    this.run.score += SCORE.win;
    const bestScore = Math.max(this.run.bestScore, Math.round(this.run.score));
    const bestTime = this.run.bestTime > 0 ? Math.min(this.run.bestTime, this.run.time) : this.run.time;
    this.run.bestScore = bestScore;
    this.run.bestTime = bestTime;
    saveBest(bestScore, bestTime);
    this.audio.win();
  }

  // ---- frame ----

  paint() {
    const camera = this.player.camera();
    if (this.shake > 0) {
      const amount = this.shake * 0.08;
      camera.eye[0] += Math.sin(this.now * 61) * amount;
      camera.eye[1] += Math.cos(this.now * 47) * amount;
    }
    const target = this.mode === 'play' || this.mode === 'paused' ? this.target : null;
    this.renderer.draw(this.world, camera, target);
  }

  frame(dt) {
    this.update(dt);
    this.renderer.update(this.world, 2);
    this.paint();
    this.hud.draw(this);
  }
}

// ---- boot ---------------------------------------------------------------

const scene = document.getElementById('scene');
const hudCanvas = document.getElementById('hud');
const boot = document.getElementById('boot');
const game = new Game(scene, hudCanvas);

const KEYMAP = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  ShiftLeft: 'run',
  ShiftRight: 'run',
  Space: 'jump',
};

function syncInput() {
  const input = game.input;
  input.forward = game.keys.has('KeyW');
  input.backward = game.keys.has('KeyS');
  input.left = game.keys.has('KeyA');
  input.right = game.keys.has('KeyD');
  input.run = game.keys.has('ShiftLeft') || game.keys.has('ShiftRight');
  input.jump = game.keys.has('Space');
}

function step(dt) {
  game.update(dt);
  syncInput();
}

window.addEventListener('keydown', (event) => {
  if (event.code === 'Tab') event.preventDefault();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.repeat) {
    game.keys.add(event.code);
    return;
  }
  game.keys.add(event.code);
  syncInput();

  if (event.code === 'Enter' && game.mode === 'title') {
    game.start();
    return;
  }
  if (event.code === 'KeyG' || event.code === 'KeyF') {
    game.flipGravity();
    return;
  }
  if (event.code === 'KeyM') {
    game.toggleMute();
    return;
  }
  if (event.code === 'Escape' || event.code === 'KeyP') {
    if (game.mode === 'play' || game.mode === 'paused') game.pause();
    return;
  }
  if (event.code === 'KeyR' && game.mode !== 'title') {
    game.reset();
    return;
  }
  if (/^Digit[1-4]$/.test(event.code)) {
    game.run.slot = Number(event.code.slice(5)) - 1;
    return;
  }
});

window.addEventListener('keyup', (event) => {
  game.keys.delete(event.code);
  syncInput();
});

window.addEventListener('blur', () => {
  game.keys.clear();
  syncInput();
  game.held.mine = false;
  game.held.place = false;
});

function lockPointer() {
  if (TEST) return;
  if (document.pointerLockElement !== scene) scene.requestPointerLock?.();
}

scene.addEventListener('mousedown', (event) => {
  if (game.mode === 'title') {
    game.start();
    lockPointer();
    return;
  }
  if (game.mode !== 'play') return;
  lockPointer();
  game.audio.unlock();
  if (event.button === 0) {
    game.held.mine = true;
    game.holdClock.mine = 0;
    game.mine();
  } else if (event.button === 2) {
    game.held.place = true;
    game.holdClock.place = 0;
    game.place();
  }
});

window.addEventListener('mouseup', (event) => {
  if (event.button === 0) game.held.mine = false;
  if (event.button === 2) game.held.place = false;
});

scene.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('mousemove', (event) => {
  if (game.mode === 'paused') return;
  if (!TEST && document.pointerLockElement !== scene) return;
  game.player.look(event.movementX || 0, event.movementY || 0);
});

window.addEventListener('wheel', (event) => {
  if (game.mode !== 'play') return;
  const step = event.deltaY > 0 ? 1 : -1;
  const total = HOTBAR.length;
  game.run.slot = (game.run.slot + step + total) % total;
}, { passive: true });

window.addEventListener('resize', () => game.hud.resize());
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== scene && game.mode === 'play' && !TEST) game.pause();
});

// ---- the checks' and screenshots' handle on the game --------------------

window.__skyflip = {
  get mode() { return game.mode; },
  // Live getters: a reset swaps in a fresh grid and a fresh run object, and the
  // checks must see the new ones rather than a boot-time snapshot.
  get world() { return game.world; },
  get run() { return game.run; },
  get boxes() { return game.hud.boxes; },
  player: game.player,
  audio: game.audio,
  hud: game.hud,
  stats: () => game.renderer.stats,
  count: (kind) => game.count(kind),
  worldHash: () => game.world.hash(),
  reset: () => game.reset(),
  flip: () => game.flipGravity(),
  look: (dx, dy) => game.player.look(dx, dy),
  settle: (seconds) => {
    const ticks = Math.max(1, Math.round((seconds || 0.5) / (1 / 60)));
    for (let i = 0; i < ticks; i += 1) game.world.settle(game.player.gravityDir);
  },
  step: (dt = 1 / 60) => step(dt),
  mineCell: (x, y, z) => game.mineCell(x, y, z),
  placeCell: (x, y, z) => game.placeCell(x, y, z),
  paint: () => game.paint(),
  colorVariety: () => game.renderer.colorVariety(),
  start: () => game.start(),
};

// ---- screenshot scenes --------------------------------------------------

function groundAt(x, z, from = HEIGHT - 1) {
  for (let y = from; y > 0; y -= 1) if (game.world.solid(x, y, z)) return y + 1;
  return null;
}

// The lowest block of a sky layer overhead: the canopy's underside.
function ceilingAt(x, z, floor = 50, top = 80) {
  for (let y = floor; y < top; y += 1) if (game.world.solid(x, y, z)) return y;
  return null;
}

function idleSettle(seconds) {
  const ticks = Math.round(seconds / (1 / 60));
  const saved = { ...game.input };
  game.input = { forward: false, backward: false, left: false, right: false, run: false, jump: false };
  for (let i = 0; i < ticks; i += 1) game.update(1 / 60);
  game.input = saved;
}

function stageShot(name) {
  game.mode = 'play';
  game.run = game.freshRun(0, 0);
  const player = game.player;
  const world = game.world;

  if (name === 'title') {
    game.mode = 'title';
    player.spawn(world, { x: 57.5, y: 42.4, z: 52.5 }, -1);
    player.yaw = 2.7;
    player.pitch = 0.3;
    game.renderer.flush(world);
    game.paint();
    game.hud.draw(game);
    game.frame(1 / 60);
    return;
  }

  if (name === 'play') {
    // On the spawn isle's rim, looking down into the mirrored sky: the north
    // island hangs upside down over the void, its trees pointing at nothing.
    const beacon = world.beacon;
    const px = beacon.x + 6.5;
    const pz = beacon.z + 0.5;
    // Read the isle's own surface, not the canopy roof far above it.
    const ground = groundAt(Math.floor(px), Math.floor(pz), world.spawn.y + 2) || world.spawn.y;
    player.spawn(world, { x: px, y: ground + 0.01, z: pz }, -1);
    player.teleport({ x: px, y: ground + 0.01, z: pz }, -1);
    player.yaw = -0.73;
    player.pitch = -0.58;
    game.run.crystals = 3;
    game.run.score = 2570;
    game.run.time = 168;
    game.run.flips = 4;
    game.run.slot = 1;
    game.run.carried = { [GRASS]: 12, [ANCHOR]: 5, [DRIFT]: 9, [LUMEN]: 2 };
    idleSettle(0.4);
    game.message = 'STARCRYSTAL 3 / 6';
    game.messageTime = 4;
    game.renderer.flush(world);
    game.paint();
    game.hud.draw(game);
    game.frame(1 / 60);
    return;
  }

  if (name === 'flipped') {
    // Caught mid-flip on the canopy's underside: the sky rolls over, the
    // ceiling underfoot slants across the frame and an island hangs above it.
    const island = { x: 48, z: 48 };
    const low = ceilingAt(island.x + 4, island.z + 2) ?? 61;
    player.teleport({ x: island.x + 4.5, y: low - 1.74, z: island.z - 0.5 }, 1);
    player.onGround = true;
    // The ceiling's Star Crystal (52, 61, 50) glows along the floor ahead.
    player.yaw = Math.PI * 0.86;
    player.pitch = -0.30;
    player.flipT = 0.39;
    game.run.crystals = 5;
    game.run.score = 4310;
    game.run.time = 246;
    game.run.flips = 6;
    game.run.hearts = 2;
    game.run.slot = 2;
    game.message = 'THE SKY TURNS OVER';
    game.messageTime = 4;
    game.renderer.flush(world);
    game.paint();
    game.hud.draw(game);
    game.frame(1 / 60);
    return;
  }

  // building: a low Anchorstone wall with Lumen lamps and Driftdust on top,
  // seen head-on across the grass so the built blocks fill the frame.
  const px = 48.5;
  const pz = 38.5;
  const ground = groundAt(Math.floor(px), Math.floor(pz)) || world.spawn.y;
  player.spawn(world, { x: px, y: ground + 0.01, z: pz }, -1);
  player.teleport({ x: px, y: ground + 0.01, z: pz }, -1);
  player.yaw = Math.PI;
  player.pitch = -0.02;
  const wallX = Math.round(px) - 1;
  const wallZ = Math.floor(pz) + 10;
  for (let i = 0; i < 4; i += 1) {
    for (let h = 0; h < 3; h += 1) {
      if (i === 3 && h === 2) continue;
      world.set(wallX + i, ground + h, wallZ, ANCHOR);
    }
  }
  world.set(wallX + 1, ground, wallZ, LUMEN);
  world.set(wallX + 2, ground + 1, wallZ, LUMEN);
  world.set(wallX, ground + 3, wallZ, DRIFT);
  world.set(wallX + 3, ground + 2, wallZ, DRIFT);
  world.set(wallX + 3, ground, wallZ + 1, ANCHOR);
  world.set(wallX + 3, ground + 1, wallZ + 1, ANCHOR);
  game.run.crystals = 2;
  game.run.score = 1490;
  game.run.time = 96;
  game.run.flips = 2;
  game.run.slot = 1;
  game.run.carried = { [GRASS]: 17, [ANCHOR]: 8, [DRIFT]: 14, [LUMEN]: 4 };
  idleSettle(0.3);
  game.renderer.flush(world);
  game.paint();
  game.hud.draw(game);
  game.frame(1 / 60);
}

if (SHOT) {
  // A shot is only honest once the boot overlay is gone and the staged scene
  // has actually been presented: paint, then wait a full frame before saying
  // the capture can start.
  boot?.classList.add('done');
  stageShot(SHOT);
  requestAnimationFrame(() => {
    game.paint();
    game.hud.draw(game);
    requestAnimationFrame(() => {
      window.__shotReady = true;
    });
  });
} else {
  let last = performance.now();
  let frames = 0;
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0.0005, (now - last) / 1000));
    last = now;
    game.frame(dt);
    frames += 1;
    if (frames === 3) boot?.classList.add('done');
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

console.log(`SKYFLIP ready — ${TITLE}`);
