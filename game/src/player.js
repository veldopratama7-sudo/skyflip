// The flier: a capsule-ish AABB that walks, jumps and falls whichever way the
// sky pulls, plus the camera it carries (which rolls over on a flip).

import { PHYSICS } from './config.js';
import { clamp } from './random.js';
import { rotateAround } from './mat4.js';

const EPS = 1e-4;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.12;
    this.gravityDir = -1;
    this.onGround = false;
    this.flipT = 0;
    this.jumpLatch = false;
    this.height = PHYSICS.height;
    this.radius = PHYSICS.radius;
    this.bob = 0;
  }

  spawn(world, at, gravityDir = -1) {
    this.world = world;
    this.pos = { x: at.x, y: at.y, z: at.z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.gravityDir = gravityDir;
    this.flipT = 0;
    this.onGround = false;
    this.bob = 0;
  }

  teleport(at, gravityDir = this.gravityDir) {
    this.pos = { x: at.x, y: at.y, z: at.z };
    this.vel = { x: 0, y: 0, z: 0 };
    if (gravityDir !== this.gravityDir) this.flipT = 0;
    this.gravityDir = gravityDir;
    this.onGround = false;
  }

  look(dx, dy, sensitivity = 0.0022) {
    this.yaw += dx * sensitivity * -this.gravityDir;
    // The camera hangs upside down while gravity does, so vertical mouse
    // movement has to turn the same way round as the view.
    this.pitch = clamp(this.pitch + dy * sensitivity * this.gravityDir, -1.52, 1.52);
  }

  center() {
    return {
      x: this.pos.x,
      y: this.pos.y + this.height / 2,
      z: this.pos.z,
    };
  }

  // The cell the crosshair is on, or null.
  targetRange(world = this.world) {
    const camera = this.camera();
    return camera;
  }

  camera() {
    const eye = [this.pos.x, this.pos.y + PHYSICS.eye, this.pos.z];
    const cosPitch = Math.cos(this.pitch);
    const forward = [
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosPitch,
    ];
    const up = [0, -this.gravityDir, 0];
    const roll = Math.PI * this.flipT;
    if (roll > 0.0001) rotateAround(up, up, forward, roll);
    // Right-handed camera basis, normalised against float drift.
    let rx = forward[1] * up[2] - forward[2] * up[1];
    let ry = forward[2] * up[0] - forward[0] * up[2];
    let rz = forward[0] * up[1] - forward[1] * up[0];
    const len = Math.hypot(rx, ry, rz) || 1;
    rx /= len;
    ry /= len;
    rz /= len;
    return {
      eye,
      forward,
      up,
      right: [rx, ry, rz],
      target: [eye[0] + forward[0] * 4, eye[1] + forward[1] * 4, eye[2] + forward[2] * 4],
      yaw: this.yaw,
      pitch: this.pitch,
    };
  }

  update(dt, input) {
    this.flipT = Math.max(0, this.flipT - dt / PHYSICS.flipTime);
    const steps = Math.max(1, Math.ceil(dt / 0.016));
    const slice = dt / steps;
    for (let i = 0; i < steps; i += 1) this.tick(slice, input);
    if (this.onGround && (Math.abs(this.vel.x) + Math.abs(this.vel.z)) > 0.4) {
      this.bob = (this.bob + dt * 9) % (Math.PI * 2);
    }
  }

  tick(dt, input) {
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let ix = 0;
    let iz = 0;
    if (input.forward) { ix += forwardX; iz += forwardZ; }
    if (input.backward) { ix -= forwardX; iz -= forwardZ; }
    if (input.right) { ix += rightX; iz += rightZ; }
    if (input.left) { ix -= rightX; iz -= rightZ; }
    const length = Math.hypot(ix, iz);
    if (length > 0.001) { ix /= length; iz /= length; }

    const speed = input.run ? PHYSICS.run : PHYSICS.walk;
    const control = this.onGround ? 1 : PHYSICS.airControl;
    const maxDelta = PHYSICS.accel * control * dt;
    this.vel.x += clamp(ix * speed - this.vel.x, -maxDelta, maxDelta);
    this.vel.z += clamp(iz * speed - this.vel.z, -maxDelta, maxDelta);

    this.vel.y += this.gravityDir * PHYSICS.gravity * dt;
    this.vel.y = clamp(this.vel.y, -PHYSICS.maxFall, PHYSICS.maxFall);

    if (input.jump && this.onGround && !this.jumpLatch) {
      this.vel.y = -this.gravityDir * PHYSICS.jump;
      this.onGround = false;
      this.jumpLatch = true;
    }
    if (!input.jump) this.jumpLatch = false;

    this.onGround = false;
    this.moveAxis('x', this.vel.x * dt);
    this.moveAxis('z', this.vel.z * dt);
    this.moveAxis('y', this.vel.y * dt);
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    this.pos[axis] += amount;
    const world = this.world;
    const r = this.radius;
    const h = this.height;
    const minX = Math.floor(this.pos.x - r + EPS);
    const maxX = Math.floor(this.pos.x + r - EPS);
    const minY = Math.floor(this.pos.y + EPS);
    const maxY = Math.floor(this.pos.y + h - EPS);
    const minZ = Math.floor(this.pos.z - r + EPS);
    const maxZ = Math.floor(this.pos.z + r - EPS);

    let limitDown = Infinity;
    let limitUp = -Infinity;
    let hit = false;

    for (let y = minY; y <= maxY; y += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          if (!world.solid(x, y, z)) continue;
          hit = true;
          if (axis === 'x') {
            if (amount > 0) limitDown = Math.min(limitDown, x - r - EPS);
            else limitUp = Math.max(limitUp, x + 1 + r + EPS);
          } else if (axis === 'z') {
            if (amount > 0) limitDown = Math.min(limitDown, z - r - EPS);
            else limitUp = Math.max(limitUp, z + 1 + r + EPS);
          } else if (amount > 0) {
            limitDown = Math.min(limitDown, y - h - EPS);
          } else {
            limitUp = Math.max(limitUp, y + 1 + EPS);
          }
        }
      }
    }

    if (!hit) return;
    if (axis === 'y') {
      if (amount < 0) {
        this.pos.y = Math.max(this.pos.y, limitUp);
        if (this.gravityDir === -1) this.onGround = true;
        this.vel.y = 0;
      } else {
        this.pos.y = Math.min(this.pos.y, limitDown);
        if (this.gravityDir === 1) this.onGround = true;
        this.vel.y = 0;
      }
      return;
    }
    if (amount > 0) this.pos[axis] = Math.min(this.pos[axis], limitDown);
    else this.pos[axis] = Math.max(this.pos[axis], limitUp);
    this.vel[axis] = 0;
  }

  box() {
    return {
      minX: this.pos.x - this.radius,
      maxX: this.pos.x + this.radius,
      minY: this.pos.y,
      maxY: this.pos.y + this.height,
      minZ: this.pos.z - this.radius,
      maxZ: this.pos.z + this.radius,
    };
  }

  intersects(cell) {
    const box = this.box();
    return (
      box.maxX > cell.x && box.minX < cell.x + 1 &&
      box.maxY > cell.y && box.minY < cell.y + 1 &&
      box.maxZ > cell.z && box.minZ < cell.z + 1
    );
  }
}
