// Turns a 16-wide column of voxels into one interleaved triangle mesh: only
// faces that meet air are emitted, each vertex carries an atlas coordinate and a
// light value (face shading plus the falloff of nearby Lumen lamps).

import { AIR, BLOCKS, CHUNK, HEIGHT } from './config.js';

// pos(3) + uv(2) + light(1)
export const STRIDE = 6;
export const FLOATS_PER_VERTEX = STRIDE;

const ATLAS_COLS = 4;
const INSET = 0.012;

// Corner order per face, in block-local space. Culling stays off, so the only
// thing that matters is that the two triangles cover the quad.
const FACES = [
  { dir: [1, 0, 0], corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]], shade: 0.82, slot: 1 },
  { dir: [-1, 0, 0], corners: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]], shade: 0.82, slot: 1 },
  { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0, slot: 0 },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.5, slot: 2 },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.7, slot: 1 },
  { dir: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.7, slot: 1 },
];

function tileUv(tile) {
  const col = tile % ATLAS_COLS;
  const row = Math.floor(tile / ATLAS_COLS);
  const u0 = (col + INSET) / ATLAS_COLS;
  const v0 = 1 - (row + 1) / ATLAS_COLS + INSET / ATLAS_COLS;
  const span = (1 - INSET * 2) / ATLAS_COLS;
  return { u0, v0, span };
}

function lampLight(x, y, z, base, lamps) {
  let light = base;
  for (let i = 0; i < lamps.length; i += 1) {
    const lamp = lamps[i];
    const dx = x - lamp.x;
    const dy = y - lamp.y;
    const dz = z - lamp.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > 150) continue;
    light += 0.95 / (1 + d2 * 0.26);
  }
  return Math.min(1.8, light);
}

export function buildChunk(world, cx, cz, lamps) {
  const positions = [];
  const uvs = [];
  const lights = [];
  const indices = [];
  let vertex = 0;

  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;
  const near = [];
  for (const lamp of lamps) {
    if (
      lamp.x >= x0 - 13 && lamp.x <= x0 + CHUNK + 13 &&
      lamp.z >= z0 - 13 && lamp.z <= z0 + CHUNK + 13
    ) {
      near.push(lamp);
      if (near.length >= 24) break;
    }
  }

  for (let y = 0; y < HEIGHT; y += 1) {
    for (let z = z0; z < z0 + CHUNK; z += 1) {
      for (let x = x0; x < x0 + CHUNK; x += 1) {
        const kind = world.get(x, y, z);
        if (kind === AIR) continue;
        const block = BLOCKS[kind];
        if (!block) continue;
        for (let f = 0; f < 6; f += 1) {
          const face = FACES[f];
          const nx = x + face.dir[0];
          const ny = y + face.dir[1];
          const nz = z + face.dir[2];
          if (world.solid(nx, ny, nz)) continue;
          const tile = block.tiles[face.slot];
          const { u0, v0, span } = tileUv(tile);
          const base = face.shade;
          for (let c = 0; c < 4; c += 1) {
            const corner = face.corners[c];
            const vx = x + corner[0];
            const vy = y + corner[1];
            const vz = z + corner[2];
            let light = lampLight(vx, vy, vz, base * 0.62 + 0.16, near);
            if (block.glow > 0) light = Math.max(light, block.glow * (0.86 + base * 0.14));
            positions.push(vx, vy, vz);
            const uu = c === 1 || c === 2 ? u0 + span : u0;
            const vv = c >= 2 ? v0 + span : v0;
            uvs.push(uu, vv);
            lights.push(light);
          }
          indices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
          vertex += 4;
        }
      }
    }
  }

  const data = new Float32Array(vertex * STRIDE);
  for (let i = 0; i < vertex; i += 1) {
    const at = i * STRIDE;
    data[at] = positions[i * 3];
    data[at + 1] = positions[i * 3 + 1];
    data[at + 2] = positions[i * 3 + 2];
    data[at + 3] = uvs[i * 2];
    data[at + 4] = uvs[i * 2 + 1];
    data[at + 5] = lights[i];
  }

  return {
    data,
    indices: new Uint32Array(indices),
    count: indices.length,
    vertexCount: vertex,
  };
}
