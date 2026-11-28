// The game's fixed numbers: world size, block kinds, the sky layout, physics feel,
// scoring and the palette every other module draws from.

export const WIDTH = 96;
export const DEPTH = 96;
export const HEIGHT = 96;
export const CHUNK = 16;

// Block kinds. The world is one flat array of these bytes.
export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const ANCHOR = 4;
export const DRIFT = 5;
export const CRYSTAL = 6;
export const EMBER = 7;
export const WOOD = 8;
export const LEAVES = 9;
export const LUMEN = 10;

// One entry per kind: the name shown to the player, the atlas tiles used for its
// top/side/bottom faces, and whether the kind glows (its faces skip the shading).
export const BLOCKS = [
  null,
  { name: 'Grass', tiles: [0, 1, 2], glow: 0 },
  { name: 'Dirt', tiles: [2, 2, 2], glow: 0 },
  { name: 'Stone', tiles: [3, 3, 3], glow: 0 },
  { name: 'Anchorstone', tiles: [4, 4, 4], glow: 0 },
  { name: 'Driftdust', tiles: [5, 5, 5], glow: 0 },
  { name: 'Star Crystal', tiles: [6, 6, 6], glow: 1.15 },
  { name: 'Ember', tiles: [7, 7, 7], glow: 1.0 },
  { name: 'Wood', tiles: [9, 8, 9], glow: 0 },
  { name: 'Leaves', tiles: [10, 10, 10], glow: 0 },
  { name: 'Lumen', tiles: [11, 11, 11], glow: 1.25 },
];

// Blocks the player can put down, in hotbar order (keys 1-4 and the mouse wheel).
export const HOTBAR = [GRASS, ANCHOR, DRIFT, LUMEN];
export const START_KIT = { [GRASS]: 26, [ANCHOR]: 12, [DRIFT]: 20, [LUMEN]: 8 };

// The mirror seam: upper-layer cell y is echoed at MIRROR_Y - y.
export const MIRROR_Y = 89;

// The island the flier wakes up on, floating between the two mirrored layers.
export const SPAWN_ISLAND = { x: 48, z: 48, r: 7, top: 41, depth: 8 };
export const SPAWN = { x: 52.6, y: 42.4, z: 48.5 };
export const BEACON = { x: 48, y: 44, z: 48 };

// Upper-layer islands. Each is copied through the mirror seam to make its
// upside-down twin below, so the sky always holds two sides of the same place.
export const ISLANDS = [
  { x: 48, z: 48, r: 13, top: 74, depth: 14, trees: 0, lamps: 2, tag: 'canopy' },
  { x: 24, z: 31, r: 8.5, top: 68, depth: 10, trees: 1, lamps: 1, tag: 'west' },
  { x: 73, z: 27, r: 8, top: 71, depth: 10, trees: 1, lamps: 1, tag: 'north' },
  { x: 21, z: 69, r: 8, top: 66, depth: 9, trees: 2, lamps: 1, tag: 'southwest' },
  { x: 76, z: 72, r: 7.5, top: 70, depth: 9, trees: 1, lamps: 1, tag: 'southeast' },
  { x: 47, z: 14, r: 6, top: 63, depth: 7, trees: 0, lamps: 1, tag: 'far' },
  { x: 84, z: 50, r: 5.5, top: 62, depth: 6, trees: 1, lamps: 0, tag: 'east' },
  { x: 12, z: 48, r: 6, top: 63, depth: 7, trees: 1, lamps: 0, tag: 'westfar' },
];

// Physics, in voxels and seconds.
export const PHYSICS = {
  gravity: 30,
  walk: 5.0,
  run: 8.2,
  accel: 46,
  airControl: 0.32,
  jump: 8.9,
  maxFall: 38,
  height: 1.72,
  radius: 0.32,
  eye: 1.56,
  reach: 6.5,
  flipTime: 0.48,
};

export const SCORE = {
  mine: 10,
  mineAnchor: 18,
  mineLumen: 22,
  crystal: 350,
  flip: 15,
  win: 1200,
};

export const HEAT = { radius: 2.9, cooldown: 1.9 };

export const STORAGE = {
  bestTime: 'skyflip-best',
  bestScore: 'skyflip-score',
};

export const COLORS = {
  skyTop: '#1b2b5e',
  skyMid: '#3f6ba8',
  skyLow: '#8fb8d8',
  fog: '#9dc4dd',
  sun: '#ffe9b0',
  ink: '#0b1220',
  paper: '#e9f4ff',
  gold: '#ffd257',
  teal: '#7ff2e0',
  rose: '#ff6b6b',
  violet: '#c79bff',
  slate: '#233249',
};
