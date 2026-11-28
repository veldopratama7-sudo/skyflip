// The voxel grid and its one-time generation: a spawn isle between two mirrored
// sky layers, eight hazard banks, six Star Crystals, trees, lamps and the
// Anchorstone beacon. Also the small mutators the rest of the game edits with.

import {
  AIR, ANCHOR, BEACON, CHUNK, CRYSTAL, DEPTH, DIRT, DRIFT, EMBER, GRASS, HEIGHT,
  ISLANDS, LEAVES, LUMEN, MIRROR_Y, SPAWN, SPAWN_ISLAND, STONE, WIDTH, WOOD,
} from './config.js';
import { hash2, mulberry32, valueNoise } from './random.js';

export class World {
  constructor(seed = 7) {
    this.seed = seed | 0;
    this.width = WIDTH;
    this.depth = DEPTH;
    this.height = HEIGHT;
    this.cells = new Uint8Array(WIDTH * DEPTH * HEIGHT);
    this.crystals = 0;
    this.crystalCells = [];
    this.emberBanks = [];
    this.lamps = [];
    this.beacon = { x: BEACON.x, y: BEACON.y, z: BEACON.z };
    this.spawn = { ...SPAWN };
    this.version = 0;
    this.dirty = new Set();
    this.generate();
  }

  index(x, y, z) {
    return (y * DEPTH + z) * WIDTH + x;
  }

  inside(x, y, z) {
    return x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT && z >= 0 && z < DEPTH;
  }

  get(x, y, z) {
    return this.inside(x, y, z) ? this.cells[this.index(x, y, z)] : AIR;
  }

  solid(x, y, z) {
    return this.get(x, y, z) !== AIR;
  }

  // Raw write for generation: no dirtiness bookkeeping, because every cell is
  // new at that point.
  write(x, y, z, kind) {
    // Columns must land on whole cells; a fractional coordinate would be
    // dropped by the typed array instead of stored.
    const wx = Math.round(x);
    const wy = Math.round(y);
    const wz = Math.round(z);
    if (!this.inside(wx, wy, wz)) return;
    this.cells[this.index(wx, wy, wz)] = kind;
  }

  set(x, y, z, kind) {
    if (!this.inside(x, y, z)) return false;
    const at = this.index(x, y, z);
    const previous = this.cells[at];
    if (previous === kind) return false;
    this.cells[at] = kind;
    if (previous === LUMEN) {
      const spot = this.lamps.findIndex((lamp) => lamp.x === x && lamp.y === y && lamp.z === z);
      if (spot !== -1) this.lamps.splice(spot, 1);
    }
    if (kind === LUMEN && this.lamps.length < 512) this.lamps.push({ x, y, z });
    if (previous === CRYSTAL) this.crystalCells = this.crystalCells.filter((cell) => cell.x !== x || cell.y !== y || cell.z !== z);
    this.version += 1;
    this.touch(x, y, z);
    return true;
  }

  // A changed cell dirties its own chunk column and any column it touches at a
  // seam, so neighbouring meshes get rebuilt too.
  touch(x, y, z) {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    this.dirty.add(cx * 1000 + cz);
    if (x % CHUNK === 0) this.dirty.add((cx - 1) * 1000 + cz);
    if (x % CHUNK === CHUNK - 1) this.dirty.add((cx + 1) * 1000 + cz);
    if (z % CHUNK === 0) this.dirty.add(cx * 1000 + (cz - 1));
    if (z % CHUNK === CHUNK - 1) this.dirty.add(cx * 1000 + (cz + 1));
  }

  touchAll() {
    for (let cx = 0; cx < WIDTH / CHUNK; cx += 1) {
      for (let cz = 0; cz < DEPTH / CHUNK; cz += 1) this.dirty.add(cx * 1000 + cz);
    }
  }

  // ---- Generation -------------------------------------------------------

  generate() {
    this.cells.fill(AIR);
    this.lamps = [];
    this.crystalCells = [];
    this.emberBanks = [];
    const rand = mulberry32((this.seed * 2654435761) >>> 0);
    this.buildSpawnIsle(rand);

    const columns = new Map();
    for (const island of ISLANDS) {
      const list = this.buildIsland(island, rand);
      this.decorate(island, list, rand);
      // The twin: every block copied through the seam, upside down.
      for (const column of list) {
        for (let y = column.low; y <= island.top; y += 1) {
          const kind = this.get(column.x, y, column.z);
          if (kind !== AIR) this.write(column.x, MIRROR_Y - y, column.z, kind);
        }
      }
      columns.set(island.tag, list);
    }

    // Trees and lamps were mirrored with their islands; recollect them.
    this.lamps = [];
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let z = 0; z < DEPTH; z += 1) {
        for (let x = 0; x < WIDTH; x += 1) {
          if (this.cells[this.index(x, y, z)] === LUMEN) this.lamps.push({ x, y, z });
        }
      }
    }

    this.placeCrystals(columns);
    this.placeEmbers(columns, rand);
    this.crystals = this.crystalCells.length;
    this.touchAll();
    this.version += 1;
  }

  buildSpawnIsle(rand) {
    const isle = SPAWN_ISLAND;
    const reach = Math.ceil(isle.r);
    for (let dz = -reach; dz <= reach; dz += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const d = Math.hypot(dx, dz) / isle.r;
        const n = valueNoise(this.seed + 11, (isle.x + dx) * 0.24, (isle.z + dz) * 0.24);
        if (d > 0.78 + 0.22 * n) continue;
        const thick = Math.max(4, isle.depth - Math.round(2 * d * d));
        const low = isle.top - thick + 1;
        for (let y = low; y <= isle.top; y += 1) {
          const rel = isle.top - y;
          this.write(isle.x + dx, y, isle.z + dz, rel === 0 ? GRASS : rel <= 2 ? DIRT : STONE);
        }
      }
    }
    // The beacon: two Anchorstone blocks under a Lumen lamp, straight up from
    // the isle's crown.
    this.write(BEACON.x, BEACON.y - 2, BEACON.z, ANCHOR);
    this.write(BEACON.x, BEACON.y - 1, BEACON.z, ANCHOR);
    this.write(BEACON.x, BEACON.y, BEACON.z, LUMEN);
    // A little ring of Anchorstone seats around the beacon crown.
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (rand() < 0.6) this.write(BEACON.x + dx, isle.top, BEACON.z + dz, ANCHOR);
    }
  }

  buildIsland(island, rand) {
    const columns = [];
    const noiseSeed = hash2(this.seed, island.x, island.z) % 100000;
    // The radius may be fractional (8.5, 7.5, 5.5); step over whole cells or
    // every other column would land between cells and vanish.
    const reach = Math.ceil(island.r);
    for (let dz = -reach; dz <= reach; dz += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const d = Math.hypot(dx, dz) / island.r;
        if (d > 1.05) continue;
        const n = valueNoise(noiseSeed, (island.x + dx) * 0.19, (island.z + dz) * 0.19);
        if (d > 0.74 + 0.26 * n) continue;
        const thick = Math.max(4, island.depth - Math.round(2 * d * d));
        const low = island.top - thick + 1;
        for (let y = low; y <= island.top; y += 1) {
          const rel = island.top - y;
          this.write(island.x + dx, y, island.z + dz, rel === 0 ? GRASS : rel <= 2 ? DIRT : STONE);
        }
        columns.push({ x: island.x + dx, z: island.z + dz, low, top: island.top, d });
      }
    }
    return columns;
  }

  decorate(island, columns, rand) {
    const inner = columns.filter((column) => column.d <= 0.55);
    if (!inner.length) return;
    // Lumen lamps set into the underside layer, which the mirror also lights.
    for (let i = 0; i < island.lamps; i += 1) {
      const column = inner[Math.floor(rand() * inner.length)];
      if (!this.solid(column.x, column.low, column.z)) continue;
      this.write(column.x, column.low, column.z, LUMEN);
    }
    // A few crystals of rock: Anchorstone cores in the deepest layer.
    if (island.tag === 'canopy') {
      for (let i = 0; i < 14; i += 1) {
        const column = inner[Math.floor(rand() * inner.length)];
        this.write(column.x, column.low, column.z, ANCHOR);
      }
    }
    // Trees, grown up from the crown (the mirror hangs them down).
    for (let i = 0; i < island.trees; i += 1) {
      const column = inner[Math.floor(rand() * inner.length)];
      this.growTree(column.x, island.top + 1, column.z);
    }
  }

  growTree(x, baseY, z) {
    const trunk = 3 + (hash2(this.seed, x, z) % 3);
    for (let i = 0; i < trunk; i += 1) this.write(x, baseY + i, z, WOOD);
    const crown = baseY + trunk;
    for (let dy = -1; dy <= 2; dy += 1) {
      const radius = dy <= 0 ? 2 : 1;
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (Math.abs(dx) === radius && Math.abs(dz) === radius && radius === 2) continue;
          if (dx === 0 && dz === 0 && dy < 2) continue;
          const y = crown + dy;
          if (!this.solid(x + dx, y, z + dz)) this.write(x + dx, y, z + dz, LEAVES);
        }
      }
    }
    this.write(x, crown + 2, z, LEAVES);
  }

  placeCrystals(columns) {
    const chosen = ['canopy', 'west', 'north'];
    const spots = [
      [0.36, 0.18],
      [-0.34, 0.26],
      [0.16, -0.4],
    ];
    chosen.forEach((tag, i) => {
      const list = columns.get(tag) || [];
      const island = ISLANDS.find((entry) => entry.tag === tag);
      if (!island || !list.length) return;
      const want = spots[i];
      let best = list[0];
      let bestScore = Infinity;
      for (const column of list) {
        const nx = (column.x - island.x) / island.r;
        const nz = (column.z - island.z) / island.r;
        const score = (nx - want[0]) ** 2 + (nz - want[1]) ** 2 + column.d * 0.2;
        if (score < bestScore) {
          bestScore = score;
          best = column;
        }
      }
      // Under-side crystal, flush with the ceiling the flipped flier stands on.
      this.write(best.x, best.low, best.z, CRYSTAL);
      // Its twin, resting on the mirrored isle's stone crown far below.
      const lowTop = MIRROR_Y - best.low;
      this.write(best.x, lowTop + 1, best.z, CRYSTAL);
      this.crystalCells.push(
        { x: best.x, y: best.low, z: best.z, layer: 'high' },
        { x: best.x, y: lowTop + 1, z: best.z, layer: 'low' },
      );
    });
  }

  placeEmbers(columns, rand) {
    const chosen = ['southwest', 'southeast', 'far', 'east'];
    const spots = [
      [0.3, 0.22],
      [-0.3, -0.2],
      [0.2, -0.3],
      [-0.22, 0.28],
    ];
    chosen.forEach((tag, i) => {
      const list = columns.get(tag) || [];
      const island = ISLANDS.find((entry) => entry.tag === tag);
      if (!island || !list.length) return;
      const want = spots[i];
      let best = list[0];
      let bestScore = Infinity;
      for (const column of list) {
        const nx = (column.x - island.x) / island.r;
        const nz = (column.z - island.z) / island.r;
        const score = (nx - want[0]) ** 2 + (nz - want[1]) ** 2 + column.d * 0.2;
        if (score < bestScore) {
          bestScore = score;
          best = column;
        }
      }
      // High bank: a cross of Ember set into the ceiling.
      const high = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of high) {
        const x = best.x + dx;
        const z = best.z + dz;
        const column = list.find((entry) => entry.x === x && entry.z === z);
        if (!column) continue;
        this.write(x, column.low, z, EMBER);
        this.write(x, column.low + 1, z, EMBER);
      }
      this.emberBanks.push({ x: best.x + 0.5, y: best.low + 0.5, z: best.z + 0.5, layer: 'high' });

      // Low bank: the same shape on the mirrored isle's crown, at a nearby spot.
      const lowColumn = list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
      const lowTop = MIRROR_Y - lowColumn.low;
      for (const [dx, dz] of high) {
        const x = lowColumn.x + dx;
        const z = lowColumn.z + dz;
        const column = list.find((entry) => entry.x === x && entry.z === z);
        if (!column) continue;
        const y = MIRROR_Y - column.low + 1;
        this.write(x, y, z, EMBER);
        if (this.solid(x, y - 1, z)) this.write(x, y - 1, z, EMBER);
      }
      this.emberBanks.push({ x: lowColumn.x + 0.5, y: lowTop + 1.5, z: lowColumn.z + 0.5, layer: 'low' });
    });
  }

  // ---- Driftdust --------------------------------------------------------
  // Sand-like blocks that fall whichever way the sky pulls. Called with the
  // current gravity direction; returns how many blocks moved.
  settle(gravityDir = -1, limit = 4000) {
    let moved = 0;
    if (gravityDir < 0) {
      for (let y = 1; y < HEIGHT; y += 1) {
        for (let z = 0; z < DEPTH; z += 1) {
          for (let x = 0; x < WIDTH; x += 1) {
            if (this.cells[this.index(x, y, z)] !== DRIFT) continue;
            let current = y;
            while (current - 1 >= 0 && this.get(x, current - 1, z) === AIR && moved < limit) {
              this.set(x, current - 1, z, DRIFT);
              this.set(x, current, z, AIR);
              current -= 1;
              moved += 1;
            }
          }
        }
      }
    } else {
      for (let y = HEIGHT - 2; y >= 0; y -= 1) {
        for (let z = 0; z < DEPTH; z += 1) {
          for (let x = 0; x < WIDTH; x += 1) {
            if (this.cells[this.index(x, y, z)] !== DRIFT) continue;
            let current = y;
            while (current + 1 < HEIGHT && this.get(x, current + 1, z) === AIR && moved < limit) {
              this.set(x, current + 1, z, DRIFT);
              this.set(x, current, z, AIR);
              current += 1;
              moved += 1;
            }
          }
        }
      }
    }
    return moved;
  }

  // Stable hash of the block grid, for the determinism check.
  hash() {
    let h = 2166136261;
    const cells = this.cells;
    for (let i = 0; i < cells.length; i += 1) {
      h ^= cells[i];
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
}
