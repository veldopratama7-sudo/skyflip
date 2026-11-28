// Amanatides & Woo voxel traversal: walks the grid from the eye along the look
// direction and reports the first solid cell plus the face it entered through.

export function raycast(world, origin, direction, maxDistance) {
  let x = Math.floor(origin[0]);
  let y = Math.floor(origin[1]);
  let z = Math.floor(origin[2]);

  const dx = direction[0];
  const dy = direction[1];
  const dz = direction[2];
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  const stepZ = Math.sign(dz);

  const tDeltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
  const tDeltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
  const tDeltaZ = dz === 0 ? Infinity : Math.abs(1 / dz);

  const boundX = stepX > 0 ? x + 1 : x;
  const boundY = stepY > 0 ? y + 1 : y;
  const boundZ = stepZ > 0 ? z + 1 : z;

  let tMaxX = dx === 0 ? Infinity : (boundX - origin[0]) / dx;
  let tMaxY = dy === 0 ? Infinity : (boundY - origin[1]) / dy;
  let tMaxZ = dz === 0 ? Infinity : (boundZ - origin[2]) / dz;

  let normal = [0, 0, 0];
  let distance = 0;

  // Give the eye a cell of grace in case it starts inside a block.
  if (world.solid(x, y, z)) return { x, y, z, normal, distance: 0, kind: world.get(x, y, z) };

  for (let i = 0; i < 512; i += 1) {
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      distance = tMaxX;
      tMaxX += tDeltaX;
      normal = [-stepX, 0, 0];
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      distance = tMaxY;
      tMaxY += tDeltaY;
      normal = [0, -stepY, 0];
    } else {
      z += stepZ;
      distance = tMaxZ;
      tMaxZ += tDeltaZ;
      normal = [0, 0, -stepZ];
    }
    if (distance > maxDistance) return null;
    const kind = world.get(x, y, z);
    if (kind !== 0) return { x, y, z, normal, distance, kind };
  }
  return null;
}
