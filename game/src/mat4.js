// Column-major 4x4 matrix helpers for the camera and the block pass. Only the
// handful of operations the renderer needs: perspective, view, multiply, and
// the plane extraction used for culling.

export function identity(out = new Float32Array(16)) {
  out.fill(0);
  out[0] = 1;
  out[5] = 1;
  out[10] = 1;
  out[15] = 1;
  return out;
}

export function perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

// A view matrix from an eye, the point it faces, and the camera's up direction.
export function lookAt(out, eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;
  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

export function multiply(out, a, b) {
  for (let col = 0; col < 4; col += 1) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

// Six frustum planes (a, b, c, d) in world space, from a view-projection matrix.
export function frustumPlanes(m, planes) {
  const rows = [
    [m[0], m[4], m[8], m[12]],
    [m[1], m[5], m[9], m[13]],
    [m[2], m[6], m[10], m[14]],
    [m[3], m[7], m[11], m[15]],
  ];
  const sets = [
    [3, 0, 1], // left:  w + x
    [3, 0, -1], // right: w - x
    [3, 1, 1], // bottom
    [3, 1, -1], // top
    [3, 2, 1], // near
    [3, 2, -1], // far
  ];
  for (let i = 0; i < 6; i += 1) {
    const [w, axis, sign] = sets[i];
    const plane = planes[i];
    for (let k = 0; k < 4; k += 1) plane[k] = rows[w][k] + sign * rows[axis][k];
    const length = Math.hypot(plane[0], plane[1], plane[2]) || 1;
    plane[0] /= length;
    plane[1] /= length;
    plane[2] /= length;
    plane[3] /= length;
  }
  return planes;
}

export function boxInFrustum(planes, minX, minY, minZ, maxX, maxY, maxZ) {
  for (let i = 0; i < 6; i += 1) {
    const p = planes[i];
    const x = p[0] > 0 ? maxX : minX;
    const y = p[1] > 0 ? maxY : minY;
    const z = p[2] > 0 ? maxZ : minZ;
    if (p[0] * x + p[1] * y + p[2] * z + p[3] < 0) return false;
  }
  return true;
}

// Rotate a vector around a unit axis (Rodrigues), written into out.
export function rotateAround(out, v, axis, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dot = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
  const crossX = axis[1] * v[2] - axis[2] * v[1];
  const crossY = axis[2] * v[0] - axis[0] * v[2];
  const crossZ = axis[0] * v[1] - axis[1] * v[0];
  out[0] = v[0] * cos + crossX * sin + axis[0] * dot * (1 - cos);
  out[1] = v[1] * cos + crossY * sin + axis[1] * dot * (1 - cos);
  out[2] = v[2] * cos + crossZ * sin + axis[2] * dot * (1 - cos);
  return out;
}
