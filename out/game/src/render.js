// The WebGL side of the game: sky dome, one mesh per voxel column, a wireframe
// around the aimed block, and the pixel readback the self-check uses.

import { CHUNK, COLORS, DEPTH, HEIGHT, WIDTH } from './config.js';
import { boxInFrustum, frustumPlanes, lookAt, multiply, perspective } from './mat4.js';
import { createContext, program, uniforms, uploadTexture } from './gl.js';
import { buildChunk as meshChunk } from './mesher.js';
import { paintAtlas } from './textures.js';

const BLOCK_VERT = `
attribute vec3 aPos;
attribute vec2 aUV;
attribute float aLight;
uniform mat4 uMVP;
uniform vec3 uEye;
varying vec2 vUV;
varying float vLight;
varying float vDist;
void main() {
  vUV = aUV;
  vLight = aLight;
  vDist = distance(aPos, uEye);
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;

const BLOCK_FRAG = `
precision mediump float;
uniform sampler2D uAtlas;
uniform vec3 uFog;
uniform float uNear;
uniform float uFar;
varying vec2 vUV;
varying float vLight;
varying float vDist;
void main() {
  vec3 tex = texture2D(uAtlas, vUV).rgb;
  vec3 color = tex * vLight;
  float f = clamp((vDist - uNear) / (uFar - uNear), 0.0, 1.0);
  f = f * f;
  color = mix(color, uFog, f);
  gl_FragColor = vec4(color, 1.0);
}`;

const SKY_VERT = `
attribute vec2 aNdc;
varying vec2 vNdc;
void main() {
  vNdc = aNdc;
  gl_Position = vec4(aNdc, 1.0, 1.0);
}`;

const SKY_FRAG = `
precision mediump float;
varying vec2 vNdc;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
uniform float uTan;
uniform float uAspect;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uLow;
uniform vec3 uSun;
void main() {
  vec3 dir = normalize(uFwd + uRight * (vNdc.x * uTan * uAspect) + uUp * (vNdc.y * uTan));
  float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 color = mix(uLow, uMid, smoothstep(0.40, 0.62, h));
  color = mix(color, uTop, smoothstep(0.58, 0.98, h));
  color += vec3(0.07, 0.05, 0.03) * exp(-abs(dir.y) * 16.0);
  vec3 sunDir = normalize(vec3(0.42, 0.58, -0.70));
  float disc = pow(max(dot(dir, sunDir), 0.0), 300.0);
  float halo = pow(max(dot(dir, sunDir), 0.0), 10.0);
  color += uSun * disc * 1.1;
  color += uSun * halo * 0.14;
  float grain = fract(sin(dot(dir.xz, vec2(12.9898, 78.233))) * 43758.5453);
  color += (grain - 0.5) * 0.012;
  gl_FragColor = vec4(color, 1.0);
}`;

const LINE_VERT = `
attribute vec3 aPos;
uniform mat4 uMVP;
void main() { gl_Position = uMVP * vec4(aPos, 1.0); }`;

const LINE_FRAG = `
precision mediump float;
uniform vec4 uColor;
void main() { gl_FragColor = uColor; }`;

const CUBE_EDGES = [
  [0, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 1], [1, 0, 1, 0, 0, 1], [0, 0, 1, 0, 0, 0],
  [0, 1, 0, 1, 1, 0], [1, 1, 0, 1, 1, 1], [1, 1, 1, 0, 1, 1], [0, 1, 1, 0, 1, 0],
  [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 1, 1, 1, 1], [0, 0, 1, 0, 1, 1],
];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = createContext(canvas);
    const gl = this.gl;
    this.blockProgram = program(gl, BLOCK_VERT, BLOCK_FRAG);
    this.blockUniforms = uniforms(gl, this.blockProgram, ['uMVP', 'uEye', 'uAtlas', 'uFog', 'uNear', 'uFar']);
    this.skyProgram = program(gl, SKY_VERT, SKY_FRAG);
    this.skyUniforms = uniforms(gl, this.skyProgram, [
      'uRight', 'uUp', 'uFwd', 'uTan', 'uAspect', 'uTop', 'uMid', 'uLow', 'uSun',
    ]);
    this.lineProgram = program(gl, LINE_VERT, LINE_FRAG);
    this.lineUniforms = uniforms(gl, this.lineProgram, ['uMVP', 'uColor']);

    this.atlas = uploadTexture(gl, paintAtlas());

    this.skyBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.lineBuffer = gl.createBuffer();
    this.selection = new Float32Array(24 * 3);
    for (let i = 0; i < 12; i += 1) {
      const edge = CUBE_EDGES[i];
      for (let p = 0; p < 2; p += 1) {
        this.selection[i * 6 + p * 3] = edge[p * 3];
        this.selection[i * 6 + p * 3 + 1] = edge[p * 3 + 1];
        this.selection[i * 6 + p * 3 + 2] = edge[p * 3 + 2];
      }
    }

    this.projection = new Float32Array(16);
    this.view = new Float32Array(16);
    this.viewProjection = new Float32Array(16);
    this.planes = Array.from({ length: 6 }, () => new Float32Array(4));
    this.chunks = [];
    this.stats = { cursor: 0, keys: 0 };
    this.worldRef = null;
    this.colorBuffer = null;
    this.cols = WIDTH / CHUNK;
    this.rows = DEPTH / CHUNK;
    this.resize();
  }

  resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(320, Math.floor(this.canvas.clientWidth * ratio));
    const height = Math.max(180, Math.floor(this.canvas.clientHeight * ratio));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
  }

  setWorld(world) {
    const gl = this.gl;
    for (const chunk of this.chunks) {
      gl.deleteBuffer(chunk.buffer);
      gl.deleteBuffer(chunk.indexBuffer);
    }
    this.worldRef = world;
    this.chunks = [];
    this.stats.cursor = 0;
    for (let cz = 0; cz < this.rows; cz += 1) {
      for (let cx = 0; cx < this.cols; cx += 1) {
        this.chunks.push({
          cx, cz, dirty: true, buffer: gl.createBuffer(), indexBuffer: gl.createBuffer(),
          count: 0, built: false,
        });
      }
    }
    this.stats.keys = this.chunks.length;
  }

  buildChunk(chunk) {
    const gl = this.gl;
    const mesh = meshChunk(this.worldRef, chunk.cx, chunk.cz, this.worldRef.lamps);
    gl.bindBuffer(gl.ARRAY_BUFFER, chunk.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.DYNAMIC_DRAW);
    chunk.count = mesh.count;
    chunk.built = true;
    chunk.dirty = false;
  }

  // Builds at most `budget` stale columns; returns how many were built.
  update(world, budget = 2) {
    if (!this.worldRef) this.setWorld(world);
    let built = 0;
    if (this.stats.cursor < this.stats.keys) {
      for (const chunk of this.chunks) {
        if (chunk.built) continue;
        this.buildChunk(chunk);
        this.stats.cursor += 1;
        built += 1;
        if (built >= budget) break;
      }
      return built;
    }
    const dirty = world.dirty;
    if (!dirty.size) return 0;
    for (const key of dirty) {
      const cx = Math.floor(key / 1000);
      const cz = key % 1000;
      if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) continue;
      const chunk = this.chunks[cz * this.cols + cx];
      if (!chunk || !chunk.built) continue;
      this.buildChunk(chunk);
      built += 1;
      if (built >= budget) break;
    }
    // Rebuild any skipped keys next frame.
    for (const key of dirty) {
      const cx = Math.floor(key / 1000);
      const cz = key % 1000;
      if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) continue;
      const chunk = this.chunks[cz * this.cols + cx];
      if (chunk && chunk.built) dirty.delete(key);
    }
    return built;
  }

  flush(world) {
    if (!this.worldRef) this.setWorld(world);
    for (const chunk of this.chunks) if (!chunk.built) this.buildChunk(chunk);
    this.stats.cursor = this.stats.keys;
    for (const key of [...world.dirty]) {
      const cx = Math.floor(key / 1000);
      const cz = key % 1000;
      if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) { world.dirty.delete(key); continue; }
      this.buildChunk(this.chunks[cz * this.cols + cx]);
      world.dirty.delete(key);
    }
  }

  draw(world, camera, target) {
    const gl = this.gl;
    this.resize();
    const width = this.canvas.width;
    const height = this.canvas.height;
    const aspect = width / height;

    perspective(this.projection, (72 * Math.PI) / 180, aspect, 0.06, 340);
    lookAt(this.view, camera.eye, camera.target, camera.up);
    multiply(this.viewProjection, this.projection, this.view);
    frustumPlanes(this.viewProjection, this.planes);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky first, filling the depth buffer's far end.
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.skyProgram);
    const fwd = camera.forward;
    const right = camera.right;
    const up = camera.up;
    const tan = Math.tan((72 * Math.PI) / 180 / 2);
    gl.uniform3fv(this.skyUniforms.uRight, right);
    gl.uniform3fv(this.skyUniforms.uUp, up);
    gl.uniform3fv(this.skyUniforms.uFwd, fwd);
    gl.uniform1f(this.skyUniforms.uTan, tan);
    gl.uniform1f(this.skyUniforms.uAspect, aspect);
    gl.uniform3fv(this.skyUniforms.uTop, hexToRgb(COLORS.skyTop));
    gl.uniform3fv(this.skyUniforms.uMid, hexToRgb(COLORS.skyMid));
    gl.uniform3fv(this.skyUniforms.uLow, hexToRgb(COLORS.skyLow));
    gl.uniform3fv(this.skyUniforms.uSun, hexToRgb(COLORS.sun));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuffer);
    const skyPos = gl.getAttribLocation(this.skyProgram, 'aNdc');
    gl.enableVertexAttribArray(skyPos);
    gl.vertexAttribPointer(skyPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(skyPos);
    gl.enable(gl.DEPTH_TEST);

    // Blocks.
    gl.useProgram(this.blockProgram);
    gl.uniformMatrix4fv(this.blockUniforms.uMVP, false, this.viewProjection);
    gl.uniform3fv(this.blockUniforms.uEye, camera.eye);
    gl.uniform3fv(this.blockUniforms.uFog, hexToRgb(COLORS.fog));
    gl.uniform1f(this.blockUniforms.uNear, 70);
    gl.uniform1f(this.blockUniforms.uFar, 210);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.uniform1i(this.blockUniforms.uAtlas, 0);

    const posLoc = gl.getAttribLocation(this.blockProgram, 'aPos');
    const uvLoc = gl.getAttribLocation(this.blockProgram, 'aUV');
    const lightLoc = gl.getAttribLocation(this.blockProgram, 'aLight');
    const stride = 6 * 4;

    for (const chunk of this.chunks) {
      if (!chunk.built || chunk.count === 0) continue;
      const x0 = chunk.cx * CHUNK;
      const z0 = chunk.cz * CHUNK;
      if (!boxInFrustum(this.planes, x0, 0, z0, x0 + CHUNK, HEIGHT, z0 + CHUNK)) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, chunk.buffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(uvLoc);
      gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(lightLoc);
      gl.vertexAttribPointer(lightLoc, 1, gl.FLOAT, false, stride, 20);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.indexBuffer);
      gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_INT, 0);
    }

    if (target) {
      gl.useProgram(this.lineProgram);
      gl.uniformMatrix4fv(this.lineUniforms.uMVP, false, this.viewProjection);
      gl.uniform4fv(this.lineUniforms.uColor, new Float32Array([1.0, 0.93, 0.6, 0.95]));
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
      const pad = 0.004;
      const verts = new Float32Array(this.selection);
      for (let i = 0; i < 24; i += 1) {
        verts[i * 3] = target.x + (this.selection[i * 3] === 1 ? 1 + pad : -pad);
        verts[i * 3 + 1] = target.y + (this.selection[i * 3 + 1] === 1 ? 1 + pad : -pad);
        verts[i * 3 + 2] = target.z + (this.selection[i * 3 + 2] === 1 ? 1 + pad : -pad);
      }
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
      const linePos = gl.getAttribLocation(this.lineProgram, 'aPos');
      gl.enableVertexAttribArray(linePos);
      gl.vertexAttribPointer(linePos, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, 24);
      gl.disableVertexAttribArray(linePos);
    }
  }

  // Distinct colours on screen, sampled coarsely: a cheap "is anything drawn" probe.
  colorVariety() {
    const gl = this.gl;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const seen = new Set();
    for (let i = 0; i < pixels.length; i += 4 * 5) {
      seen.add((pixels[i] >> 3) << 10 | (pixels[i + 1] >> 3) << 5 | (pixels[i + 2] >> 3));
    }
    return seen.size;
  }
}

function hexToRgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return new Float32Array([((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255]);
}
