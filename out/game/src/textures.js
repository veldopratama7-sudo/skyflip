// Paints the voxel atlas at runtime: sixteen 32x32 pixel-art tiles on one 128px
// canvas, so the game ships no image files at all. Every tile is built from its
// own little recipe of base colour, speckle and a hand-placed accent.

import { mulberry32 } from './random.js';

const TILE = 32;
const COLS = 4;
const ATLAS = TILE * COLS;

function tilePainter(ctx, index) {
  const originX = (index % COLS) * TILE;
  const originY = Math.floor(index / COLS) * TILE;
  const rand = mulberry32(0x9e3779b9 ^ (index * 2654435761));
  const put = (x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(originX + x, originY + y, 1, 1);
  };
  const noisy = (palette, chance = 0.4) => {
    for (let y = 0; y < TILE; y += 1) {
      for (let x = 0; x < TILE; x += 1) {
        const roll = rand();
        const color = roll < chance ? palette[2] : roll < chance + 0.25 ? palette[1] : palette[0];
        put(x, y, color);
      }
    }
  };
  return { put, noisy, rand, originX, originY };
}

function grassTop(p) {
  p.noisy(['#4f9e54', '#5cb161', '#3f8a48'], 0.34);
  for (let i = 0; i < 26; i += 1) {
    const x = Math.floor(p.rand() * TILE);
    const y = Math.floor(p.rand() * TILE);
    p.put(x, y, p.rand() < 0.5 ? '#79c47a' : '#357a3f');
  }
}

function grassSide(p) {
  p.noisy(['#7a5b3a', '#6b4e30', '#5d4329'], 0.42);
  for (let x = 0; x < TILE; x += 1) {
    const drip = 5 + Math.floor(p.rand() * 5);
    for (let y = 0; y < drip; y += 1) p.put(x, y, y < drip - 2 ? '#5cb161' : '#4a9450');
  }
}

function dirt(p) {
  p.noisy(['#7a5b3a', '#6b4e30', '#5d4329'], 0.42);
  for (let i = 0; i < 20; i += 1) {
    p.put(Math.floor(p.rand() * TILE), Math.floor(p.rand() * TILE), p.rand() < 0.5 ? '#8b6a45' : '#4e3822');
  }
}

function stone(p) {
  p.noisy(['#7d8794', '#6f7986', '#616a77'], 0.4);
  for (let i = 0; i < 5; i += 1) {
    let x = Math.floor(p.rand() * TILE);
    let y = Math.floor(p.rand() * TILE);
    const length = 4 + Math.floor(p.rand() * 7);
    for (let s = 0; s < length; s += 1) {
      p.put((x + s) % TILE, y, '#525a66');
      if (p.rand() < 0.4) y = (y + 1) % TILE;
    }
  }
}

function anchorstone(p) {
  p.noisy(['#2f3f5c', '#293751', '#223047'], 0.36);
  // Pale anchor rune: a vertical stave with two arms.
  for (let y = 8; y < 26; y += 1) p.put(16, y, '#8fd7ff');
  for (let x = 10; x <= 22; x += 1) p.put(x, 12, '#8fd7ff');
  for (let x = 7; x <= 25; x += 1) if ((x - 7) % 3 !== 2) p.put(x, 20, '#79c4ef');
  for (let y = 13; y < 20; y += 1) {
    p.put(9, y, '#6fa9d8');
    p.put(23, y, '#6fa9d8');
  }
}

function driftdust(p) {
  p.noisy(['#c9b07a', '#bda168', '#a98d57'], 0.44);
  for (let i = 0; i < 34; i += 1) {
    const x = Math.floor(p.rand() * TILE);
    const y = Math.floor(p.rand() * TILE);
    p.put(x, y, p.rand() < 0.5 ? '#f0dfa8' : '#8f7444');
  }
}

function crystal(p) {
  p.noisy(['#2b6fb0', '#3fb6d8', '#8ff2ff'], 0.3);
  // Diamond facet.
  for (let y = 0; y < 16; y += 1) {
    const half = y;
    for (let x = 16 - half; x <= 16 + half; x += 1) {
      if (x < 0 || x >= TILE) continue;
      p.put(x, y + 4, y < 6 ? '#d6fbff' : '#7fe6fa');
    }
  }
  for (let y = 16; y < 28; y += 1) {
    const half = 28 - y;
    for (let x = 16 - half; x <= 16 + half; x += 1) {
      if (x < 0 || x >= TILE) continue;
      p.put(x, y, y > 22 ? '#b9f6ff' : '#4ec8e8');
    }
  }
  p.put(16, 16, '#ffffff');
  p.put(13, 20, '#e9ffff');
}

function ember(p) {
  p.noisy(['#3a2420', '#2c1a17', '#4a2a22'], 0.4);
  for (let i = 0; i < 7; i += 1) {
    let x = Math.floor(6 + p.rand() * 20);
    let y = Math.floor(6 + p.rand() * 20);
    for (let s = 0; s < 8; s += 1) {
      p.put(x, y, s < 3 ? '#ffd36b' : '#ff8a3c');
      x = Math.max(0, Math.min(TILE - 1, x + (p.rand() < 0.5 ? 1 : -1)));
      y = Math.max(0, Math.min(TILE - 1, y + (p.rand() < 0.6 ? 1 : -1)));
    }
  }
  p.put(16, 16, '#fff2b0');
}

function woodSide(p) {
  p.noisy(['#6b4a2c', '#5d3f25', '#50341d'], 0.4);
  for (let x = 3; x < TILE; x += 6) {
    for (let y = 0; y < TILE; y += 1) if ((y + x) % 7 !== 0) p.put(x, y, '#452c19');
  }
}

function woodTop(p) {
  p.noisy(['#a07a4c', '#8f6c42', '#7d5d38'], 0.4);
  for (let r = 4; r < 15; r += 4) {
    for (let a = 0; a < 48; a += 1) {
      const angle = (a / 48) * Math.PI * 2;
      p.put(Math.round(16 + Math.cos(angle) * r), Math.round(16 + Math.sin(angle) * r), '#6d4f2f');
    }
  }
}

function leaves(p) {
  p.noisy(['#3f8a48', '#347a3e', '#2a6834'], 0.45);
  for (let i = 0; i < 40; i += 1) {
    p.put(Math.floor(p.rand() * TILE), Math.floor(p.rand() * TILE), p.rand() < 0.5 ? '#5cb161' : '#215528');
  }
}

function lumen(p) {
  p.noisy(['#f2c14e', '#e8ab3c', '#d4942f'], 0.35);
  for (let y = 5; y < 27; y += 1) {
    for (let x = 5; x < 27; x += 1) {
      const edge = x === 5 || y === 5 || x === 26 || y === 26;
      if (edge) p.put(x, y, '#8a5d1c');
    }
  }
  for (let y = 9; y < 23; y += 1) for (let x = 9; x < 23; x += 1) p.put(x, y, '#ffe9a6');
  for (let y = 13; y < 19; y += 1) for (let x = 13; x < 19; x += 1) p.put(x, y, '#fffbe6');
}

const RECIPES = [
  grassTop, grassSide, dirt, stone, anchorstone, driftdust,
  crystal, ember, woodSide, woodTop, leaves, lumen,
  stone, stone, stone, stone,
];

export function paintAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = ATLAS;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ATLAS, ATLAS);
  RECIPES.forEach((recipe, index) => {
    const painter = tilePainter(ctx, index);
    recipe(painter);
    // A soft inner shadow around each tile gives the voxels a little depth
    // without a second texture pass.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(painter.originX + 0.5, painter.originY + 0.5, TILE - 1, TILE - 1);
  });
  return canvas;
}
