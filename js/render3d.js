/* =========================================================================
 * render3d.js — WebGL2 3D renderer for Galaxy on Fire 2: Reforged
 * Zero external dependencies. Keeps the existing 2D simulation untouched:
 * logic plane (x, y) maps to world (X = x, Y = 0, Z = y), with a 3D chase
 * camera, procedural meshes, sky/planet textures, additive FX batch and
 * a projected 2D HUD overlay drawn on the original #game canvas.
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  if (!GOF || !window.WebGL2RenderingContext) return;
  const glCanvas = document.getElementById('gl');
  if (!glCanvas) return;
  const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return;

  const E = GOF.Engine.prototype;
  const M = GOF.R3Models;
  const { clamp, TAU, hashStr, mulberry } = GOF.util;
  const PI = Math.PI;
  GOF.renderMode = '3d';

  const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > PI) d -= TAU; else if (d < -PI) d += TAU; return d; };
  const hexRgb = (c) => M.hex(c);
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vlen = (a) => Math.hypot(a[0], a[1], a[2]) || 1;
  const vnorm = (a) => { const l = vlen(a); return [a[0] / l, a[1] / l, a[2] / l]; };

  /* ------------------------------ matrix math --------------------------- */

  function m4Mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function rotMat(yaw, pitch, roll, s) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    // R = Ry(yaw) * Rx(pitch) * Rz(roll); columns in column-major order
    const m00 = cy * cr + sy * sp * sr, m10 = cp * sr, m20 = -sy * cr + cy * sp * sr;
    const m01 = -cy * sr + sy * sp * cr, m11 = cp * cr, m21 = sy * sr + cy * sp * cr;
    const m02 = sy * cp, m12 = -sp, m22 = cy * cp;
    return [m00 * s, m10 * s, m20 * s, 0, m01 * s, m11 * s, m21 * s, 0, m02 * s, m12 * s, m22 * s, 0, 0, 0, 0, 1];
  }
  function modelMat(x, y, z, yaw, roll, pitch, s) {
    const r = rotMat(yaw, pitch || 0, roll || 0, s);
    r[12] = x; r[13] = y; r[14] = z;
    return r;
  }
  function localToWorld(x, y, z, yaw, roll, pitch, s, p) {
    const r = rotMat(yaw, pitch || 0, roll || 0, s);
    return [x + r[0] * p[0] + r[4] * p[1] + r[8] * p[2], y + r[1] * p[0] + r[5] * p[1] + r[9] * p[2], z + r[2] * p[0] + r[6] * p[1] + r[10] * p[2]];
  }

  /* ------------------------------ camera -------------------------------- */
  function makeCam(eye, look, up, fov, aspect, near, far) {
    const fwd = vnorm(vsub(look, eye));
    let right = vnorm(vcross(fwd, up));
    let up2 = vcross(right, fwd);
    if (!isFinite(right[0]) || vlen(vcross(fwd, up)) < 1e-4) { right = [1, 0, 0]; up2 = [0, 1, 0]; }
    const view = new Float32Array([
      right[0], up2[0], -fwd[0], 0,
      right[1], up2[1], -fwd[1], 0,
      right[2], up2[2], -fwd[2], 0,
      -vdot(right, eye), -vdot(up2, eye), vdot(fwd, eye), 1,
    ]);
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    const proj = new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
    return { eye, look, fwd, right, up: up2, view, proj, viewProj: m4Mul(proj, view), fov, aspect, near, far };
  }

  /* ------------------------------ GL setup ------------------------------ */
  const glState = {
    ready: false, W: 0, H: 0, hdr: false, samples: 0,
    scene: null, sceneTex: null, msFbo: null, msColor: null, msDepth: null, resolveFbo: null,
    bl1: null, bl2: null, bw: 0, bh: 0,
    post: { ok: false, hdr: false, samples: 0, scene: false },
    dynVbo: null, dynVao: null, dynCap: 0,
    curProg: null,
  };

  function glErrReset() { while (gl.getError() !== gl.NO_ERROR) {} }

  function compileProgram(vsSrc, fsSrc) {
    const mk = (type, src) => {
      const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        console.error('[GOF3D] shader compile failed:', log, '\n', src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n'));
        throw new Error('shader compile: ' + log);
      }
      return sh;
    };
    const vs = mk(gl.VERTEX_SHADER, vsSrc), fs = mk(gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { throw new Error('program link: ' + gl.getProgramInfoLog(p)); }
    gl.deleteShader(vs); gl.deleteShader(fs);
    const uni = {};
    return { p, u(name) { if (!(name in uni)) uni[name] = gl.getUniformLocation(p, name); return uni[name]; } };
  }

  const VS_MESH = `#version 300 es
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aNrm;
  layout(location=2) in vec3 aCol;
  layout(location=3) in float aEm;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  out vec3 vN; out vec3 vCol; out float vEm; out vec3 vPos; out vec2 vUvw;
  void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vPos = wp.xyz;
    vN = mat3(uModel) * aNrm;
    vCol = aCol; vEm = aEm;
    vUvw = aPos.xy + aPos.z * 0.37;
    gl_Position = uViewProj * wp;
  }`;
  const FS_MESH = `#version 300 es
  precision highp float;
  in vec3 vN; in vec3 vCol; in float vEm; in vec3 vPos; in vec2 vUvw;
  uniform vec3 uCamPos; uniform vec3 uSunDir; uniform vec3 uSunColor;
  uniform vec3 uTint; uniform float uEmBoost; uniform float uFlash; uniform vec3 uFlashColor;
  uniform float uFogK; uniform vec3 uFogColor;
  out vec4 o;
  void main() {
    vec3 n = normalize(vN);
    vec3 L = normalize(uSunDir);
    float ndl = max(dot(n, L), 0.0);
    float wrap = max(dot(n, normalize(L + vec3(0.0, 0.45, 0.0))), 0.0) * 0.35;
    float back = max(dot(n, -L), 0.0) * 0.22;
    vec3 V = normalize(uCamPos - vPos);
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(n, H), 0.0), 26.0) * 0.32;
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
    vec3 lit = vCol * uTint * (0.26 + 0.78 * ndl + wrap + back);
    lit += uSunColor * spec * (0.6 + 0.4 * ndl);
    lit += vCol * uTint * vEm * (1.4 + uEmBoost);
    lit += uTint * rim * 0.14;
    lit = mix(lit, uFlashColor, clamp(uFlash, 0.0, 1.0));
    float dist = length(uCamPos - vPos);
    float fog = clamp((dist - 1800.0) * 0.00022, 0.0, 1.0) * uFogK;
    lit = mix(lit, uFogColor, fog);
    o = vec4(lit, 1.0);
  }`;

  const VS_FX = `#version 300 es
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec2 aUv;
  layout(location=2) in vec4 aCol;
  layout(location=3) in float aShape;
  uniform mat4 uViewProj;
  out vec2 vUv; out vec4 vCol; out float vShape;
  void main() {
    vUv = aUv; vCol = aCol; vShape = aShape;
    gl_Position = uViewProj * vec4(aPos, 1.0);
  }`;
  const FS_FX = `#version 300 es
  precision highp float;
  in vec2 vUv; in vec4 vCol; in float vShape;
  uniform float uTime;
  out vec4 o;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec2 d = vUv * 2.0 - 1.0;
    float r = length(d);
    float a = 0.0;
    vec3 col = vCol.rgb;
    if (vShape < 0.5) {
      // soft glow disc
      a = pow(max(1.0 - r, 0.0), 2.2);
      col = col * (0.85 + 0.5 * pow(max(1.0 - r, 0.0), 4.0));
    } else if (vShape < 1.5) {
      // ring
      float w = 0.075;
      float k = smoothstep(1.0 - w, 1.0 - w * 0.25, r) * (1.0 - smoothstep(1.0 - w * 0.25, 1.0, r));
      float halo = pow(max(1.0 - abs(r - 0.92) * 2.6, 0.0), 3.0);
      a = k + halo * 0.45;
    } else if (vShape < 2.5) {
      // streak: vUv.x along the streak (0 tail .. 1 head), vUv.y across
      float v = vUv.y;
      float across = smoothstep(0.0, 0.42, v) * smoothstep(1.0, 0.58, v);
      float along = smoothstep(0.0, 0.55, vUv.x) * (0.55 + 0.45 * smoothstep(0.75, 1.0, vUv.x));
      a = across * along;
      col = col * (0.8 + 0.6 * smoothstep(0.5, 1.0, vUv.x));
    } else if (vShape < 3.5) {
      // hexagon ring (camera facing) with rotating energy
      float ang = atan(d.y, d.x);
      float seg = 6.2831853 / 6.0;
      float hexR = cos(seg * 0.5) / max(cos(mod(ang + seg * 0.5, seg) - seg * 0.5), 0.0001);
      float edge = smoothstep(0.86, 0.98, r / max(hexR, 0.0001)) * (1.0 - smoothstep(1.0, 1.06, r / max(hexR, 0.0001)));
      a = edge * 0.85 + pow(max(1.0 - r, 0.0), 5.0) * 0.2;
      col = col * (0.75 + 0.25 * sin(ang * 3.0 + uTime * 3.0));
    } else {
      // flare: 4-point star + core
      float star = pow(max(1.0 - abs(d.x), 0.0), 9.0) * pow(max(1.0 - abs(d.y) * 3.2, 0.0), 1.6)
                 + pow(max(1.0 - abs(d.y), 0.0), 9.0) * pow(max(1.0 - abs(d.x) * 3.2, 0.0), 1.6);
      a = clamp(star * 1.4 + pow(max(1.0 - r, 0.0), 3.5) * 0.5, 0.0, 1.5);
    }
    o = vec4(col * a * vCol.a, 1.0);
  }`;

  const VS_QUAD = `#version 300 es
  layout(location=0) in vec2 aPos;
  out vec2 vUv;
  void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
  const VS_TRI = `#version 300 es
  layout(location=0) in vec2 aPos;
  out vec2 vUv;
  out vec2 vNdc;
  void main() { vNdc = aPos; vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 1.0, 1.0); }`;

  const FS_SKY = `#version 300 es
  precision highp float;
  in vec2 vNdc;
  uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd;
  uniform float uTanHalf; uniform float uAspect; uniform float uTime;
  uniform vec3 uBg0; uniform vec3 uBg1; uniform vec3 uNeb0; uniform vec3 uNeb1; uniform vec3 uNeb2; uniform vec3 uNeb3;
  uniform vec3 uStarCol; uniform vec3 uSunDir; uniform float uSunSize;
  out vec4 o;
  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123); }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n = mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                  mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
    return n;
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec3(1.7, -1.3, 0.9); a *= 0.5; } return s; }
  float stars(vec3 dir, float scale, float thresh, float t) {
    vec3 p = dir * scale; vec3 c = floor(p); vec3 f = fract(p) - 0.5;
    float h = hash3(c);
    if (h < thresh) return 0.0;
    vec3 off = (vec3(hash3(c + 1.7), hash3(c + 3.1), hash3(c + 5.3)) - 0.5) * 0.7;
    float d = length(f - off);
    float tw = 0.75 + 0.25 * sin(t * (1.5 + h * 3.0) + h * 40.0);
    return smoothstep(0.055, 0.0, d) * (0.35 + 0.65 * hash3(c + 9.1)) * tw;
  }
  void main() {
    vec3 dir = normalize(uFwd + uRight * (vNdc.x * uTanHalf * uAspect) + uUp * (vNdc.y * uTanHalf));
    vec3 col = mix(uBg1, uBg0, smoothstep(-0.7, 0.6, dir.y));
    // nebula clouds
    float n1 = fbm(dir * 2.1 + vec3(3.1, 0.4, -1.2));
    float n2 = fbm(dir * 3.4 + vec3(-4.0, 2.0, 5.5));
    float band = exp(-abs(dir.y * 1.6 + dir.x * 0.35 - 0.08) * 2.2);
    vec3 neb = mix(uNeb0, uNeb1, smoothstep(0.25, 0.75, n1));
    col += neb * band * (0.10 + 0.22 * smoothstep(0.35, 0.85, n1));
    col += mix(uNeb2, uNeb3, smoothstep(0.3, 0.7, n2)) * smoothstep(0.52, 0.92, n1 * n2 * 2.2) * 0.27;
    col += neb * pow(max(n2 - 0.45, 0.0), 2.0) * 0.32 * band;
    // stars
    float st = 0.0;
    st += stars(dir, 190.0, 0.965, uTime) * 1.4;
    st += stars(dir, 310.0, 0.975, uTime) * 0.8;
    st += stars(dir, 90.0, 0.988, uTime) * 2.0;
    st *= 0.55 + 0.9 * band;
    col += uStarCol * st * 1.35;
    // sun disc + halo
    vec3 sd = normalize(uSunDir);
    float ang = acos(clamp(dot(dir, sd), -1.0, 1.0));
    float disc = smoothstep(uSunSize, uSunSize * 0.72, ang);
    col += uStarCol * disc * 4.0;
    col += uStarCol * pow(max(1.0 - ang / 0.45, 0.0), 3.2) * 0.75;
    col += uStarCol * pow(max(1.0 - ang / 1.5, 0.0), 6.0) * 0.14;
    o = vec4(col, 1.0);
  }`;

  const FS_PLANET = `#version 300 es
  precision highp float;
  in vec3 vN; in vec3 vCol; in float vEm; in vec3 vPos; in vec2 vUvw;
  uniform vec3 uCamPos; uniform vec3 uSunDir; uniform vec3 uSunColor;
  uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform vec3 uC4;
  uniform float uStyle; uniform float uSeed; uniform float uTime;
  out vec4 o;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123); }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    vec3 p = normalize(vN);
    // slow axial rotation of surface features
    float rot = uTime * 0.012;
    float ca = cos(rot), sa = sin(rot);
    vec3 q = vec3(p.x * ca - p.z * sa, p.y, p.x * sa + p.z * ca);
    vec3 col;
    if (uStyle < 0.5) {
      // gas giant: latitude bands with turbulence
      float warp = vn(q * 3.0 + uSeed) * 0.55 + sin(q.x * 2.6 + uSeed) * 0.22;
      float bands = sin((q.y * 11.0 + warp * 3.2 + uSeed) * 1.0) * 0.5 + 0.5;
      float fine = sin(q.y * 31.0 + warp * 9.0) * 0.5 + 0.5;
      col = mix(uC0, uC1, bands);
      col = mix(col, uC3, smoothstep(0.62, 0.95, fine) * 0.55);
      col = mix(col, uC2, smoothstep(0.7, 1.0, bands) * 0.45);
      float storm = smoothstep(0.78, 0.95, vn(q * 5.5 + vec3(uSeed, 2.0, -1.0)));
      col = mix(col, uC2, storm * 0.7);
    } else {
      // rocky: continents / craters from fbm noise
      float n = vn(q * 3.2 + uSeed) * 0.6 + vn(q * 7.1 - uSeed * 0.7) * 0.3 + vn(q * 15.0) * 0.1;
      float land = smoothstep(0.46, 0.58, n);
      col = mix(uC1, uC0, land);
      col = mix(col, uC2, smoothstep(0.62, 0.78, n) * 0.75);
      float ice = smoothstep(0.78, 0.95, abs(q.y) + vn(q * 9.0) * 0.1);
      col = mix(col, mix(uC3, vec3(1.0), 0.45), ice * 0.55);
      float cr = smoothstep(0.75, 0.9, vn(q * 12.0 + 4.0));
      col = mix(col, uC4, cr * 0.35);
    }
    vec3 n = normalize(vN);
    vec3 L = normalize(uSunDir);
    float ndl = dot(n, L);
    float day = smoothstep(-0.12, 0.45, ndl);
    float spec = uStyle < 0.5 ? 0.0 : pow(max(dot(reflect(-L, n), normalize(uCamPos - vPos)), 0.0), 40.0) * 0.12;
    vec3 lit = col * (0.03 + day * 0.64) * (uSunColor * 0.65 + 0.42);
    // night side city/volcano glimmers
    float night = smoothstep(0.15, -0.25, ndl);
    float glint = uStyle < 0.5 ? 0.0 : smoothstep(0.86, 0.97, vn(q * 20.0 + 3.0)) * night;
    lit += uC3 * glint * 1.4;
    lit += uC3 * spec * day;
    // atmosphere rim
    vec3 V = normalize(uCamPos - vPos);
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.4);
    lit += uC3 * rim * (0.35 + 0.8 * day) * 1.15;
    lit += uC3 * pow(max(ndl + 0.1, 0.0), 3.0) * 0.16 * (0.3 + 0.7 * rim);
    o = vec4(lit * 1.15, 1.0);
  }`;

  const FS_RING = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform vec4 uColA; uniform vec4 uColB; uniform float uTime;
  out vec4 o;
  void main() {
    float r = vUv.x;
    float bands = 0.5 + 0.5 * sin(r * 46.0 + sin(r * 13.0) * 2.0);
    float fine = 0.5 + 0.5 * sin(r * 170.0);
    float gap = smoothstep(0.42, 0.46, r) * smoothstep(0.56, 0.5, r) + smoothstep(0.78, 0.8, r) * smoothstep(0.86, 0.82, r);
    float edge = smoothstep(0.0, 0.07, r) * smoothstep(1.0, 0.9, r);
    float a = clamp((0.42 + 0.4 * bands + 0.18 * fine) * (1.0 - gap * 0.92) * edge, 0.0, 1.0);
    vec3 col = mix(uColA.rgb, uColB.rgb, bands);
    o = vec4(col, a * 0.5);
  }`;
  const VS_RING = `#version 300 es
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec2 aUv;
  uniform mat4 uViewProj; uniform mat4 uModel;
  out vec2 vUv;
  void main() { vUv = aUv; gl_Position = uViewProj * uModel * vec4(aPos, 1.0); }`;

  const FS_BRIGHT = `#version 300 es
  precision highp float;
  in vec2 vUv; uniform sampler2D uTex; out vec4 o;
  void main() {
    vec3 c = texture(uTex, vUv).rgb;
    float l = max(c.r, max(c.g, c.b));
    float k = max(l - 1.0, 0.0) / max(l, 0.0001);
    o = vec4(c * k, 1.0);
  }`;
  const FS_BLUR = `#version 300 es
  precision highp float;
  in vec2 vUv; uniform sampler2D uTex; uniform vec2 uDir; out vec4 o;
  void main() {
    vec3 s = texture(uTex, vUv).rgb * 0.227;
    s += (texture(uTex, vUv + uDir * 1.3846).rgb + texture(uTex, vUv - uDir * 1.3846).rgb) * 0.316;
    s += (texture(uTex, vUv + uDir * 3.2308).rgb + texture(uTex, vUv - uDir * 3.2308).rgb) * 0.0702;
    o = vec4(s, 1.0);
  }`;
  const FS_COMPOSITE = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uScene; uniform sampler2D uBloom;
  uniform float uTime; uniform float uBloomK; uniform float uDamage; uniform float uShieldFlash; uniform float uSlow;
  uniform float uExposure; uniform float uWarp; uniform float uTitle;
  out vec4 o;
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec2 uv = vUv;
    vec2 d = uv - 0.5;
    float r2 = dot(d, d);
    // subtle chromatic aberration + warp radial blur
    float ca = 0.0012 + r2 * 0.0035 + uSlow * 0.004 + uWarp * 0.006;
    vec3 col;
    col.r = texture(uScene, uv + d * ca).r;
    col.g = texture(uScene, uv).g;
    col.b = texture(uScene, uv - d * ca).b;
    if (uWarp > 0.01) {
      vec3 acc = col;
      for (int i = 1; i < 6; i++) {
        float k = 1.0 + float(i) * 0.035 * uWarp * (0.4 + r2 * 3.5);
        acc += texture(uScene, 0.5 + d * k).rgb;
      }
      col = acc / 6.0;
    }
    vec3 bloom = texture(uBloom, uv).rgb;
    col += bloom * uBloomK;
    col *= uExposure;
    col = aces(col);
    // vignette
    float vig = smoothstep(0.85, 0.22, r2 * 1.55);
    col *= mix(0.66, 1.0, vig);
    // damage / shield flash tints
    col = mix(col, vec3(0.55, 0.06, 0.04), clamp(uDamage, 0.0, 1.0) * 0.32 * smoothstep(0.25, 0.85, r2 * 2.2));
    col = mix(col, vec3(0.32, 0.62, 0.72), clamp(uShieldFlash, 0.0, 1.0) * 0.16 * smoothstep(0.25, 0.85, r2 * 2.2));
    // film grain + scanline hint
    float grain = fract(sin(dot(uv * vec2(uTime * 60.0, uTime * 37.0), vec2(12.9898, 78.233))) * 43758.5453);
    col += (grain - 0.5) * 0.018;
    col *= 0.985 + 0.015 * sin(vUv.y * 900.0);
    // gamma
    col = pow(max(col, 0.0), vec3(1.0 / 1.35));
    o = vec4(col, 1.0);
  }`;

  let P = {};
  function initGL() {
    glErrReset();
    const extF = gl.getExtension('EXT_color_buffer_float');
    const extL = gl.getExtension('OES_texture_float_linear');
    P.mesh = compileProgram(VS_MESH, FS_MESH);
    P.fx = compileProgram(VS_FX, FS_FX);
    P.sky = compileProgram(VS_TRI, FS_SKY);
    P.planet = compileProgram(VS_MESH, FS_PLANET);
    P.ring = compileProgram(VS_RING, FS_RING);
    P.quad = compileProgram(VS_QUAD, FS_BRIGHT);
    P.bright = P.quad;
    P.blur = compileProgram(VS_QUAD, FS_BLUR);
    P.composite = compileProgram(VS_QUAD, FS_COMPOSITE);

    // fullscreen triangle VAO
    const tv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    glState.triVao = gl.createVertexArray(); gl.bindVertexArray(glState.triVao);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // quad VAO
    const qv = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    glState.quadVao = gl.createVertexArray(); gl.bindVertexArray(glState.quadVao);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // dynamic FX buffer
    glState.dynVao = gl.createVertexArray();
    glState.dynVbo = gl.createBuffer();
    gl.bindVertexArray(glState.dynVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, glState.dynVbo);
    gl.bufferData(gl.ARRAY_BUFFER, 10 * 6 * 10 * 4, gl.DYNAMIC_DRAW); // 60 verts
    glState.dynCap = 60 * 10;
    const stride = 40;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
    gl.bindVertexArray(null);

    // unit sphere geometry (planet)
    glState.sphere = makeSphere(1, 56, 36);
    glState.ringMesh = makeRing(1.36, 2.26, 96, 6);
    glState.hdr = !!(extF);
    glState.ready = true;
  }

  function makeSphere(r, seg, rings) {
    const pos = [], idx = [];
    for (let y = 0; y <= rings; y++) {
      const v = y / rings, phi = v * PI, sp = Math.sin(phi), cp = Math.cos(phi);
      for (let x = 0; x <= seg; x++) {
        const u = x / seg, th = u * TAU;
        pos.push(Math.cos(th) * sp * r, cp * r, Math.sin(th) * sp * r);
      }
    }
    for (let y = 0; y < rings; y++) for (let x = 0; x < seg; x++) {
      const a = y * (seg + 1) + x, b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return uploadIndexed(new Float32Array(pos), new Uint32Array(idx));
  }
  function makeRing(r0, r1, seg, sub) {
    const pos = [], idx = [], uv = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU;
      for (let j = 0; j <= sub; j++) {
        const r = r0 + (r1 - r0) * (j / sub);
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
        uv.push(j / sub, 0);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < sub; j++) {
      const a = i * (sub + 1) + j, b = a + sub + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    return uploadIndexedUV(new Float32Array(pos), new Float32Array(uv), new Uint32Array(idx));
  }
  function uploadIndexed(pos, idx) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }
  function uploadIndexedUV(pos, uv, idx) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const ub = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ub); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createTarget(w, h, filter) {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    const ifmt = glState.hdr ? gl.RGBA16F : gl.RGBA8;
    const type = glState.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  function resizeTargets(w, h) {
    if (glState.W === w && glState.H === h && glState.sceneTex) return;
    const del = (t) => { if (!t) return; if (t.fbo) gl.deleteFramebuffer(t.fbo); if (t.tex) gl.deleteTexture(t.tex); if (t.rb) gl.deleteRenderbuffer(t.rb); };
    del(glState.scene); del(glState.bl1); del(glState.bl2);
    if (glState.msFbo) gl.deleteFramebuffer(glState.msFbo);
    if (glState.msColor) gl.deleteRenderbuffer(glState.msColor);
    if (glState.msDepth) gl.deleteRenderbuffer(glState.msDepth);
    glState.W = w; glState.H = h;
    glState.scene = createTarget(w, h);
    glState.sceneTex = glState.scene.tex;
    glState.bl1 = createTarget(Math.max(2, w >> 2), Math.max(2, h >> 2));
    glState.bl2 = createTarget(Math.max(2, w >> 2), Math.max(2, h >> 2));
    // MSAA scene FBO
    glState.samples = 0;
    const maxS = gl.getParameter(gl.MAX_SAMPLES) || 0;
    if (maxS >= 2) {
      glErrReset();
      const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const color = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      const ifmt = glState.hdr ? gl.RGBA16F : gl.RGBA8;
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 2, ifmt, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      const depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 2, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); // checked in beginScene
      glState.msFbo = fbo; glState.msColor = color; glState.msDepth = depth;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) glState.samples = 2;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!glState.samples) { gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(color); gl.deleteRenderbuffer(depth); glState.msFbo = null; }
    }
    R3.post = { ok: true, hdr: glState.hdr, samples: glState.samples, scene: !!glState.scene, bloom: !!glState.bl1, w, h };
    glState.post = R3.post;
  }

  /* --------------------------- mesh cache -------------------------------- */
  const meshCache = new Map();
  function uploadMesh(data) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = 40;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
    gl.bindVertexArray(null);
    return { vao, count: data.length / 10 };
  }
  function meshFromData(key, data) {
    if (!data) return null;
    let m = meshCache.get(key);
    if (!m) { m = uploadMesh(data.data || data); meshCache.set(key, m); }
    return m;
  }
  function shipMesh(art) {
    if (!art) art = 'phoenix';
    return meshFromData('ship|' + art, M.getMeshData('ship', art));
  }
  function stationMesh(part, palName, pal) {
    return meshFromData('station|' + part + '|' + palName, M.getStationMeshData(part, palName, pal));
  }
  function asteroidMesh(variant, crystal) {
    return meshFromData('ast|' + variant + '|' + (crystal ? 1 : 0), M.getMeshData('asteroid', variant, crystal));
  }
  function pickupMesh(color) {
    return meshFromData('pick|' + color, M.getMeshData('pickup', color));
  }
  function staticMesh(kind) {
    return meshFromData('stat|' + kind, M.getMeshData(kind));
  }

  /* ------------------------------ renderer state ------------------------ */
  const R3 = {
    flightCam: { init: false, sys: null, yaw: 0, pitch: 0, x: 0, z: 0, alt: 0, roll: 0, prevAngle: 0, turnVel: 0 },
    cam: null,
    post: { ok: false, hdr: false, samples: 0, scene: false },
    stats: { frames: 0, calls: 0, verts: 0, ms: 0 },
    pixelScale: 1,
    sunDir: [-0.35, 0.45, -0.78],
    sunColor: [1.0, 0.86, 0.68],
    labelQueue: [],
    time: 0,
    dt: 0.016,
    lastNow: 0,
  };
  GOF.R3 = R3;
  GOF.glStats = R3.stats;

  function projectPoint(x, y, z, cam) {
    const m = (cam || R3.cam).viewProj;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.01) return null;
    const g = GOF.game;
    const W = g ? g.W : window.innerWidth, H = g ? g.H : window.innerHeight;
    return { x: (cx / cw * 0.5 + 0.5) * W, y: (1 - (cy / cw * 0.5 + 0.5)) * H, w: cw, ndcX: cx / cw, ndcY: cy / cw };
  }
  GOF.project3d = function (x, y, z) { return projectPoint(x, y, z, null); };

  function curPalette(e) {
    if (e && e.system && e.system.palette) return e.system.palette;
    if (GOF.SYSTEMS && GOF.SYSTEMS.cinder) return GOF.SYSTEMS.cinder.palette;
    const first = GOF.SYSTEMS && Object.keys(GOF.SYSTEMS).map((k) => GOF.SYSTEMS[k])[0];
    return (first && first.palette) || {
      bg: ['#050811', '#101a2c'], neb: ['#1d4e7a', '#0f6f6a', '#ff7a3d', '#2a3c7a'], star: '#ffd2a0', sunAnchor: [0.18, 0.2], sunSize: 150,
      planet: { anchor: [0.8, 0.3], r: 235, style: 'rock', colors: ['#6a5a52', '#3b2f2e', '#c78a5f', '#ffb27a', '#10131e'], ring: false, seed: 11 },
    };
  }
  function rgb(c) { if (Array.isArray(c)) return c; if (typeof c === 'string' && c.indexOf('rgb') === 0) { const m = c.match(/[\d.]+/g) || []; return [+m[0] / 255 || 0, +m[1] / 255 || 0, +m[2] / 255 || 0]; } return M.hex(c); }
  function rgbMul(c, k) { const a = rgb(c); return [a[0] * k, a[1] * k, a[2] * k]; }
  function rgbMix(a, b, t) { const x = rgb(a), y = rgb(b); return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]; }
  function rgbStr(c, a) { const x = rgb(c); return `rgba(${Math.round(x[0] * 255)},${Math.round(x[1] * 255)},${Math.round(x[2] * 255)},${a})`; }

  function setPaletteUniforms(pal) {
    const p = P.mesh;
    gl.useProgram(p.p);
    const c = (k) => { const v = rgb(k); return [v[0], v[1], v[2]]; };
    gl.uniform3fv(p.u('uSunColor'), new Float32Array(c(pal.star)));
  }

  /* ------------------------------ FX batch ------------------------------ */
  class FxBatch {
    constructor(cam) {
      this.cam = cam;
      this.data = [];
      this.n = 0;
      this.r = cam.right;
      this.u = cam.up;
      this.w = 0;
      this.h = 0;
    }
    _quad(p0, p1, p2, p3, u0, u1, v0, v1, col, alpha, shape) {
      const d = this.data;
      const push = (p, u, v) => {
        d.push(p[0], p[1], p[2], u, v, col[0], col[1], col[2], alpha, shape);
      };
      push(p0, u0, v0); push(p1, u1, v0); push(p2, u1, v1);
      push(p0, u0, v0); push(p2, u1, v1); push(p3, u0, v1);
      this.n += 6;
    }
    _billboard(cx, cy, cz, size, col, alpha, shape) {
      const r = this.r, u = this.u;
      const x0 = cx - r[0] * size - u[0] * size, y0 = cy - r[1] * size - u[1] * size, z0 = cz - r[2] * size - u[2] * size;
      const x1 = cx + r[0] * size - u[0] * size, y1 = cy + r[1] * size - u[1] * size, z1 = cz + r[2] * size - u[2] * size;
      const x2 = cx + r[0] * size + u[0] * size, y2 = cy + r[1] * size + u[1] * size, z2 = cz + r[2] * size + u[2] * size;
      const x3 = cx - r[0] * size + u[0] * size, y3 = cy - r[1] * size + u[1] * size, z3 = cz - r[2] * size + u[2] * size;
      this._quad([x0, y0, z0], [x1, y1, z1], [x2, y2, z2], [x3, y3, z3], 0, 1, 0, 1, col, alpha, shape);
    }
    glow(x, y, z, size, color, alpha, cam) {
      if (alpha <= 0.004) return;
      if (cam) { this.r = cam.right; this.u = cam.up; }
      this._billboard(x, y, z, size, rgb(color), alpha, 0);
    }
    ring(x, y, z, radius, color, alpha, cam) {
      if (alpha <= 0.004) return;
      if (cam) { this.r = cam.right; this.u = cam.up; }
      this._billboard(x, y, z, radius, rgb(color), alpha, 1);
    }
    hex(x, y, z, radius, color, alpha, cam) {
      if (alpha <= 0.004) return;
      if (cam) { this.r = cam.right; this.u = cam.up; }
      this._billboard(x, y, z, radius, rgb(color), alpha, 3);
    }
    flare(x, y, z, size, color, alpha, cam) {
      if (alpha <= 0.004) return;
      if (cam) { this.r = cam.right; this.u = cam.up; }
      this._billboard(x, y, z, size, rgb(color), alpha, 4);
    }
    streak(x0, y0, z0, x1, y1, z1, width, color, alpha, cam, shape) {
      if (alpha <= 0.004) return;
      const c = rgb(color);
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      const dl = Math.hypot(dx, dy, dz) || 1;
      const mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5, mz = (z0 + z1) * 0.5;
      const viewX = mx - this.cam.eye[0], viewY = my - this.cam.eye[1], viewZ = mz - this.cam.eye[2];
      let sx = dy * viewZ - dz * viewY, sy = dz * viewX - dx * viewZ, sz = dx * viewY - dy * viewX;
      let sl = Math.hypot(sx, sy, sz);
      if (sl < dl * 0.02) {
        sx = this.r[0]; sy = this.r[1]; sz = this.r[2]; sl = 1;
        const d2 = Math.hypot(sx, sy, sz) || 1; sx /= d2; sy /= d2; sz /= d2;
        sl = 1;
      } else { sx /= sl; sy /= sl; sz /= sl; }
      const hw = width * 0.5;
      const ax = x0 - sx * hw, ay = y0 - sy * hw, az = z0 - sz * hw;
      const bx = x0 + sx * hw, by = y0 + sy * hw, bz = z0 + sz * hw;
      const cx = x1 + sx * hw, cy = y1 + sy * hw, cz = z1 + sz * hw;
      const dx2 = x1 - sx * hw, dy2 = y1 - sy * hw, dz2 = z1 - sz * hw;
      this._quad([ax, ay, az], [bx, by, bz], [cx, cy, cz], [dx2, dy2, dz2], 0, 1, 0, 1, c, alpha, shape == null ? 2 : shape);
    }
  }
  function beginFx(cam) {
    gl.useProgram(P.fx.p);
    gl.uniformMatrix4fv(P.fx.u('uViewProj'), false, cam.viewProj);
    gl.uniform1f(P.fx.u('uTime'), R3.time);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(glState.dynVao);
  }
  function flushFx(fx) {
    if (!fx.n) { gl.bindVertexArray(null); gl.depthMask(true); gl.disable(gl.BLEND); return; }
    gl.bindVertexArray(glState.dynVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, glState.dynVbo);
    const arr = new Float32Array(fx.data);
    if (arr.length > glState.dynCap) {
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
      glState.dynCap = arr.length;
    } else {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr);
    }
    gl.drawArrays(gl.TRIANGLES, 0, fx.n);
    R3.stats.calls++;
    R3.stats.verts += fx.n;
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /* --------------------------- mesh program state ----------------------- */
  function beginMeshes(cam, sunDir, sunColor, tint, fogColor) {
    gl.useProgram(P.mesh.p);
    const p = P.mesh;
    gl.uniformMatrix4fv(p.u('uViewProj'), false, cam.viewProj);
    gl.uniform3fv(p.u('uCamPos'), new Float32Array(cam.eye));
    gl.uniform3fv(p.u('uSunDir'), new Float32Array(sunDir));
    gl.uniform3fv(p.u('uSunColor'), new Float32Array(sunColor));
    gl.uniform3fv(p.u('uTint'), new Float32Array(tint || [1, 1, 1]));
    gl.uniform1f(p.u('uEmBoost'), 0);
    gl.uniform1f(p.u('uFlash'), 0);
    gl.uniform3fv(p.u('uFlashColor'), new Float32Array([1, 1, 1]));
    gl.uniform1f(p.u('uFogK'), 1);
    gl.uniform3fv(p.u('uFogColor'), new Float32Array(fogColor || [0.02, 0.04, 0.08]));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }
  function drawMesh(mesh, mat, opts) {
    if (!mesh) return;
    const p = P.mesh;
    gl.uniformMatrix4fv(p.u('uModel'), false, mat);
    if (opts) {
      gl.uniform3fv(p.u('uTint'), new Float32Array(opts.tint || [1, 1, 1]));
      gl.uniform1f(p.u('uEmBoost'), opts.em || 0);
      gl.uniform1f(p.u('uFlash'), opts.flash || 0);
      gl.uniform3fv(p.u('uFlashColor'), new Float32Array(opts.flashColor || [1, 1, 1]));
    } else {
      gl.uniform3fv(p.u('uTint'), new Float32Array([1, 1, 1]));
      gl.uniform1f(p.u('uEmBoost'), 0);
      gl.uniform1f(p.u('uFlash'), 0);
    }
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    R3.stats.calls++; R3.stats.verts += mesh.count;
  }
  function drawIndexed(mesh) {
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    R3.stats.calls++; R3.stats.verts += mesh.count;
  }

  /* ------------------------------ sky / planet -------------------------- */
  function sunDirection(cam, pal) {
    const a = pal.sunAnchor || [0.18, 0.2];
    const th = Math.tan(cam.fov / 2);
    const nx = (a[0] * 2 - 1) * th * cam.aspect;
    const ny = (1 - a[1] * 2) * th;
    return vnorm([
      cam.fwd[0] + cam.right[0] * nx + cam.up[0] * ny,
      cam.fwd[1] + cam.right[1] * nx + cam.up[1] * ny,
      cam.fwd[2] + cam.right[2] * nx + cam.up[2] * ny,
    ]);
  }
  function drawSky(cam, pal, sunDir, t) {
    gl.useProgram(P.sky.p);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    const p = P.sky;
    gl.uniform3fv(p.u('uRight'), new Float32Array(cam.right));
    gl.uniform3fv(p.u('uUp'), new Float32Array(cam.up));
    gl.uniform3fv(p.u('uFwd'), new Float32Array(cam.fwd));
    gl.uniform1f(p.u('uTanHalf'), Math.tan(cam.fov / 2));
    gl.uniform1f(p.u('uAspect'), cam.aspect);
    gl.uniform1f(p.u('uTime'), t);
    const bg0 = rgb(pal.bg[0]), bg1 = rgb(pal.bg[1]);
    gl.uniform3fv(p.u('uBg0'), new Float32Array([bg0[0] * 0.28, bg0[1] * 0.28, bg0[2] * 0.28]));
    gl.uniform3fv(p.u('uBg1'), new Float32Array([bg1[0] * 0.35, bg1[1] * 0.35, bg1[2] * 0.35]));
    for (let i = 0; i < 4; i++) {
      const c = rgb(pal.neb[i % pal.neb.length]);
      gl.uniform3fv(p.u('uNeb' + i), new Float32Array([c[0] * 0.75, c[1] * 0.75, c[2] * 0.75]));
    }
    const st = rgb(pal.star);
    gl.uniform3fv(p.u('uStarCol'), new Float32Array(st));
    gl.uniform3fv(p.u('uSunDir'), new Float32Array(sunDir));
    gl.uniform1f(p.u('uSunSize'), 0.014 + (pal.sunSize || 150) * 0.00009);
    gl.bindVertexArray(glState.triVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    R3.stats.calls++;
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }
  function drawPlanet(cam, pal, sunDir, t) {
    const pc = pal.planet;
    if (!pc) return;
    const a = pc.anchor || [0.8, 0.3];
    const th = Math.tan(cam.fov / 2);
    const nx = (a[0] * 2 - 1) * th * cam.aspect;
    const ny = (1 - a[1] * 2) * th;
    const dir = vnorm([
      cam.fwd[0] + cam.right[0] * nx + cam.up[0] * ny,
      cam.fwd[1] + cam.right[1] * nx + cam.up[1] * ny,
      cam.fwd[2] + cam.right[2] * nx + cam.up[2] * ny,
    ]);
    const dist = 7200;
    // tiny parallax tied to camera travel
    const px = cam.eye[0] * 0.00002, py = cam.eye[1] * 0.00002, pz = cam.eye[2] * 0.00002;
    const cx = cam.eye[0] + dir[0] * dist + px, cy = cam.eye[1] + dir[1] * dist, cz = cam.eye[2] + dir[2] * dist + pz;
    const H = glState.H || 900;
    const radPx = (pc.r || 235) * (H / 900);
    const radius = dist * radPx * th / (H * 0.5);
    const p = P.planet;
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u('uViewProj'), false, cam.viewProj);
    gl.uniform3fv(p.u('uCamPos'), new Float32Array(cam.eye));
    gl.uniform3fv(p.u('uSunDir'), new Float32Array(sunDir));
    const sc = rgb(pal.star);
    gl.uniform3fv(p.u('uSunColor'), new Float32Array([sc[0], sc[1], sc[2]]));
    gl.uniform1f(p.u('uEmBoost'), 0);
    const cs = pc.colors;
    for (let i = 0; i < 5; i++) {
      const c = rgb(cs[i] || cs[cs.length - 1]);
      gl.uniform3fv(p.u('uC' + i), new Float32Array(c));
    }
    gl.uniform1f(p.u('uStyle'), pc.style === 'gas' ? 0.0 : 1.0);
    gl.uniform1f(p.u('uSeed'), (pc.seed || 1) * 0.37);
    gl.uniform1f(p.u('uTime'), t);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    if (pc.ring) {
      // ring drawn first, alpha blended, no depth write
      const r = P.ring;
      gl.useProgram(r.p);
      gl.uniformMatrix4fv(r.u('uViewProj'), false, cam.viewProj);
      gl.uniformMatrix4fv(r.u('uModel'), false, modelMat(cx, cy, cz, 0.25, 0.24, -0.52, radius));
      const c2 = rgb(cs[2] || '#c78a5f'), c3 = rgb(cs[3] || '#ffb27a');
      gl.uniform4fv(r.u('uColA'), new Float32Array([c2[0], c2[1], c2[2], 1]));
      gl.uniform4fv(r.u('uColB'), new Float32Array([c3[0], c3[1], c3[2], 1]));
      gl.uniform1f(r.u('uTime'), t);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      drawIndexed(glState.ringMesh);
      gl.depthMask(true); gl.disable(gl.BLEND);
      gl.useProgram(p.p);
    }
    gl.uniformMatrix4fv(p.u('uModel'), false, modelMat(cx, cy, cz, 0, 0, 0, radius));
    gl.uniform1f(p.u('uEmBoost'), 0);
    drawIndexed(glState.sphere);
  }

  /* ------------------------------ entity draws -------------------------- */
  function drawStation(e, cam, t) {
    const st = e.station;
    if (!st) return;
    const palName = (e.system && e.system.station && e.system.station.palette) || 'frontier';
    const artPal = (st.art && st.art.pal) || (GOF.art.getStation ? GOF.art.getStation(palName).pal : null) || (GOF.art.STATION_PALETTES && GOF.art.STATION_PALETTES[palName]);
    const S = st.radius || 255;
    const core = stationMesh('core', palName, artPal);
    const ring = stationMesh('ring', palName, artPal);
    const ring2 = stationMesh('ring2', palName, artPal);
    const stx = st.x, stz = st.y;
    const palAccent = (artPal && artPal.accent) || '#ff9a4d';
    const yawRing = st.ringAngle + t * 0.06;
    const a = rgb(palAccent);
    // ambient accent halo so the station reads as a light source
    drawMesh(core, modelMat(stx, 0, stz, t * 0.02, 0, -0.10, S), { tint: [1.05, 1.05, 1.08], em: 0.35 });
    drawMesh(ring, modelMat(stx, 0, stz, yawRing, 0, -0.10, S), { tint: [1, 1, 1], em: 0.25 });
    if (ring2) drawMesh(ring2, modelMat(stx, 0, stz, -yawRing * 0.7 + 1.2, Math.sin(t * 0.11) * 0.16, 0.25 + Math.sin(t * 0.09) * 0.1, S * 0.92), { tint: [1, 1, 1], em: 0.3 });
    // distance halo (seen from afar)
    const distP = e.player ? Math.hypot(e.player.pos.x - stx, e.player.pos.y - stz, e.player.pos.z || 0) : 1200;
    R3.labelQueue.push({ kind: 'beacon', x: stx, y: 120, z: stz, color: rgbStr(palAccent, 1), size: 620 + Math.sin(t * 0.8) * 20, alpha: 0.12 + clamp(1 - distP / 3200, 0, 1) * 0.14 });
  }

  function drawMarkers(e, cam, t) {
    for (const m of e.markers) {
      const kind = m.icon === 'gate' ? 'gate' : 'relic';
      const mesh = staticMesh(kind);
      const sc = kind === 'gate' ? 130 : 72;
      const rotY = t * 0.45 + (m.rot || 0);
      if (mesh) drawMesh(mesh, modelMat(m.x, 0, m.y, rotY, 0, kind === 'gate' ? 0 : Math.sin(t * 0.7) * 0.2, sc), { em: 0.55 + 0.25 * Math.sin(t * 2.1), tint: [1.1, 1.1, 1.15] });
      const col = m.type === 'story' ? '#ffd47a' : '#7ff0ff';
      R3.labelQueue.push({ kind: 'marker', x: m.x, y: 0, z: m.y, color: col, size: kind === 'gate' ? 230 : 130, alpha: 0.5 + 0.18 * Math.sin(t * 2.2), marker: m });
    }
  }

  function drawAsteroids(e, cam, t) {
    for (const a of e.asteroids) {
      if (!a.alive) continue;
      const dx = a.x - cam.eye[0], dz = a.y - cam.eye[2];
      if (dx * dx + dz * dz > 5500 * 5500) continue;
      const variant = a.variant || (1 + (Math.floor(Math.abs(a.x * 0.137 + a.y * 0.291) * 13 + (a.crystal ? 3 : 0)) % 6));
      const mesh = asteroidMesh(variant, a.crystal);
      if (!mesh) continue;
      const s = a.r * 1.28;
      const yaw = a.rot + (a.spin || 0.2) * t;
      const pitch = (a.crystal ? 0.35 : 0.2) + Math.sin(yaw * 0.7 + variant) * 0.25;
      const flash = a.flash > 0 ? clamp(a.flash / 0.16, 0, 1) : 0;
      drawMesh(mesh, modelMat(a.x, 0, a.y, yaw, yaw * 0.4, pitch, s), { em: a.crystal ? 0.55 : 0.08, flash, flashColor: [1, 0.82, 0.55] });
    }
  }

  function pickupColor(k) {
    if (k.kind === 'cargo') {
      const cat = (GOF.COMMODITIES && GOF.COMMODITIES[k.commodity] && GOF.COMMODITIES[k.commodity].cat) || '';
      if (cat === '违禁') return '#ff8ad8';
      if (cat === '秘宝') return '#ffd47a';
      return '#7ff0ff';
    }
    if (k.kind === 'heal') return '#6effb0';
    if (k.kind === 'missile') return '#ffb25c';
    return '#ffcf6e';
  }
  function drawPickups(e, cam, t) {
    for (const k of e.entities.pickups) {
      if (k.dead) continue;
      if (k.life < 4 && Math.sin(t * 16 + k.uid) < 0) continue;
      const col = pickupColor(k);
      const mesh = pickupMesh(col);
      const y = (k.z || 0) + Math.sin(t * 2.4 + k.uid) * 6;
      const s = (k.r || 13) * 1.35;
      if (mesh) drawMesh(mesh, modelMat(k.x, y, k.y, t * 1.1 + k.uid, t * 0.6, 0.4, s), { em: 1.4 + 0.4 * Math.sin(t * 5 + k.uid), tint: [1.15, 1.15, 1.15] });
      R3.labelQueue.push({ kind: 'pickup', x: k.x, y, z: k.y, color: col, size: 48 * (1 + 0.12 * Math.sin(t * 5 + k.uid)), alpha: 0.5 });
    }
  }

  /* ------------------------------ ships --------------------------------- */
  function drawNpcs(e, cam, t) {
    for (const n of e.npcs) {
      const art = n.kind === 'patrol' ? 'npc_patrol' : n.kind === 'miner' ? 'npc_miner' : 'npc_trader';
      const mesh = shipMesh(art) || shipMesh('npc_trader');
      if (!mesh) continue;
      const yaw = PI / 2 - n.angle;
      const s = (n.size || 40) * 0.58;
      const bob = Math.sin(t * 0.9 + n.orbitA * 3) * 0.08;
      drawMesh(mesh, modelMat(n.pos.x, (n.z || 0) + Math.sin(t * 1.3 + n.orbitA) * 8, n.pos.y, yaw, bob, 0.06 * Math.sin(t * 0.8 + n.orbitA * 2), s), { em: 0.15 });
    }
  }

  function drawAllies(e, cam, t) {
    for (const a of e.allies) {
      const mesh = shipMesh(a.kind) || shipMesh('ally_fighter');
      if (!mesh) continue;
      const warping = a.warpIn > 0;
      const kw = warping ? clamp(1 - a.warpIn / 0.7, 0.25, 1.2) : 1;
      const s = (a.size || 40) * 0.6 * kw;
      const yaw = PI / 2 - a.angle;
      const roll = clamp((a.bank || 0) + Math.sin(t * 1.4 + (a.offX || 0)) * 0.12, -0.5, 0.5);
      const az = a.pos.z || 0;
      drawMesh(mesh, modelMat(a.pos.x, az, a.pos.y, yaw, roll, 0, s), {
        em: warping ? 1.8 : 0.22, tint: warping ? [0.8, 0.95, 1.25] : [1, 1, 1], flash: warping ? clamp(a.warpIn / 0.7, 0, 1) * 0.55 : 0, flashColor: [0.55, 0.85, 1.0],
      });
    }
  }

  function drawEnemies(e, cam, t) {
    for (const en of e.entities.enemies) {
      if (en.dead) continue;
      const mesh = shipMesh(en.art) || shipMesh('void_scout');
      if (!mesh) continue;
      const pz = en.pos.z || 0;
      const warping = en.warpIn > 0;
      const kw = warping ? clamp(1 - en.warpIn / (en.boss ? 1.1 : 0.75), 0.12, 1) : 1;
      const s = (en.size || 42) * 0.66 * kw;
      const yaw = PI / 2 - en.angle;
      const roll = clamp((en.bank || 0) + Math.sin(t * 1.1 + en.uid * 1.7) * 0.14, -0.55, 0.55);
      const pitch = -(en.pitch || 0) - Math.sin(t * 0.8 + en.uid) * 0.05;
      const hit = en.hitFlash > 0 ? clamp(en.hitFlash / 0.12, 0, 1) : 0;
      const phase2 = en.boss && en.bossState && en.bossState.phase >= 1;
      if (!(window.__R3DBG && window.__R3DBG.enemyMesh)) drawMesh(mesh, modelMat(en.pos.x, pz, en.pos.y, yaw, roll, pitch, s), {
        em: warping ? 2.2 : (phase2 ? 0.6 : 0.28),
        tint: warping ? [0.75, 0.9, 1.25] : (phase2 ? [1.18, 0.9, 0.82] : [1, 1, 1]),
        flash: Math.max(hit * 0.75, warping ? clamp(en.warpIn / 0.75, 0, 1) * 0.5 : 0),
        flashColor: hit > 0 ? [1, 0.92, 0.85] : [0.55, 0.85, 1.0],
      });
      if (warping && !(window.__R3DBG && window.__R3DBG.enemyGlow)) R3.labelQueue.push({ kind: 'beacon', x: en.pos.x, y: pz, z: en.pos.y, color: rgbStr(en.color || '#ff4fd8', 1), size: (en.size || 40) * 3.2 * (en.warpIn > 0.2 ? 1 : 0.4), alpha: 0.45 });
    }
  }

  /* ------------------------------ world FX ------------------------------- */
  function buildWorldFx(e, cam, fx, t) {
    // queued halos from mesh draws (station beacon, markers, pickups, warp-ins)
    for (const q of R3.labelQueue) {
      if (q.kind === 'beacon') fx.glow(q.x, q.y, q.z, q.size, q.color, q.alpha, cam);
      else if (q.kind === 'pickup') fx.glow(q.x, q.y, q.z, q.size, q.color, q.alpha, cam);
      else if (q.kind === 'marker') {
        fx.glow(q.x, 0, q.z, q.size * 1.5, q.color, q.alpha * 0.7, cam);
        fx.ring(q.x, 0, q.z, q.size, q.color, q.alpha, cam);
        fx.hex(q.x, 0, q.z, q.size * 0.9, '#ffffff', q.alpha * 0.35, cam);
      }
    }
    R3.labelQueue.length = 0;
    // station dock rings + blinking pods
    const st = e.station;
    if (st) {
      const artPal = (st.art && st.art.pal) || {};
      const accent = artPal.accent || '#ff9a4d', glowc = artPal.glow || '#ffb85c';
      const S = st.radius || 255;
      const distP = e.player ? Math.hypot(e.player.pos.x - st.x, e.player.pos.y - st.y, e.player.pos.z || 0) : 2000;
      const near = clamp((1500 - distP) / 800, 0, 1);
      const ringY = 0.018 - 0.018;
      fx.ring(st.x, 0, st.y, S * 1.02, accent, 0.16 + 0.05 * Math.sin(t * 1.1), cam);
      if (near > 0.01) {
        fx.ring(st.x, 0, st.y, S * 1.38, accent, 0.45 * near, cam);
        fx.hex(st.x, 0, st.y, S * 1.32, accent, 0.3 * near, cam);
        fx.ring(st.x, 0, st.y, S * 1.44 + Math.sin(t * 2) * 6, '#ffffff', 0.16 * near, cam);
      }
      for (let i = 0; i < 8; i++) {
        const ang = i / 8 * TAU + t * 0.25;
        const blink = 0.4 + 0.5 * Math.sin(t * 2.6 + i * 1.7);
        fx.glow(st.x + Math.cos(ang) * S * 1.03, 0.02 * S, st.y + Math.sin(ang) * S * 1.03, S * 0.14, i % 2 ? accent : '#ffffff', blink * 0.6, cam);
      }
      fx.glow(st.x, 0, st.y, S * 0.75, glowc, 0.28 + 0.08 * Math.sin(t * 3), cam);
      // reactor core pulse
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.7);
      fx.hex(st.x, 0, st.y, S * 0.46 + pulse * S * 0.03, glowc, 0.22 + pulse * 0.15, cam);
    }
    // enemies: engines, shields, boss cues
    for (const en of e.entities.enemies) {
      if (en.dead) continue;
      const pz = en.pos.z || 0;
      const warping = en.warpIn > 0;
      const kw = warping ? clamp(1 - en.warpIn / (en.boss ? 1.1 : 0.75), 0.12, 1) : 1;
      const s = (en.size || 42) * 0.66 * kw;
      const yaw = PI / 2 - en.angle;
      const col = en.color || '#ff5ae0';
      const back = [Math.cos(en.angle), 0, Math.sin(en.angle)];
      // engine glow at tail
      if (!warping) {
        const exits = (M.EXHAUST[en.art] || [[0, 0, 1]]).slice(0, en.boss ? 5 : 2);
        for (let i = 0; i < exits.length; i++) {
          const w = localToWorld(en.pos.x, pz, en.pos.y, yaw, 0, 0, s, exits[i]);
          const fl = 0.75 + 0.25 * Math.sin(t * 30 + i * 1.7 + en.uid);
          fx.glow(w[0], w[1], w[2], s * 0.42 * fl, col, 0.34, cam);
          fx.streak(w[0], w[1], w[2], w[0] - back[0] * s * 0.9, w[1], w[2] - back[2] * s * 0.9, s * 0.28, col, 0.28, cam, 2);
        }
      }
      // shield bubble
      if (en.shield > 0) {
        const shK = clamp(en.shield / Math.max(1, en.maxShield || 1), 0, 1);
        fx.ring(en.pos.x, pz, en.pos.y, (en.radius || 20) * 2.5 + s * 0.35, '#5fc8ff', 0.05 + 0.05 * shK + 0.02 * Math.sin(t * 3 + en.uid), cam);
      }
      if (en.shieldFlash > 0) {
        const k = clamp(en.shieldFlash / 0.16, 0, 1);
        fx.ring(en.pos.x, pz, en.pos.y, (en.radius || 20) * 2.7 + s * 0.35, '#8cf0ff', k * 0.7, cam);
        fx.hex(en.pos.x, pz, en.pos.y, (en.radius || 20) * 2.4 + s * 0.35, '#bff6ff', k * 0.65, cam);
      }
      if (en.hitFlash > 0) fx.glow(en.pos.x, pz, en.pos.y, s * 1.3, '#ffd6a0', clamp(en.hitFlash / 0.12, 0, 1) * 0.4, cam);
      if (en.invuln > 0 && !warping) fx.ring(en.pos.x, pz, en.pos.y, (en.radius || 20) * 2.9, '#ffffff', 0.12, cam);
      if (en.chargeShot) {
        const cs = en.chargeShot, k = clamp(cs.t / Math.max(0.01, cs.dur || 0.8), 0, 1);
        const nx = en.pos.x + Math.cos(en.angle) * s * 1.2, nz = en.pos.y + Math.sin(en.angle) * s * 1.2;
        fx.glow(nx, pz, nz, s * (0.25 + k * 0.55), '#ff8a5c', 0.45 + k * 0.4, cam);
        fx.ring(nx, pz, nz, s * (0.5 - k * 0.3), '#ffffff', 0.3 + k * 0.35, cam);
      }
      if (en.boss) {
        const bcol = en.color || '#ff5a3c';
        const phase2 = en.bossState && en.bossState.phase >= 1;
        fx.ring(en.pos.x, pz, en.pos.y, (en.radius || 60) * 3.1 + Math.sin(t * 2.2) * 10, bcol, 0.16 + 0.07 * Math.sin(t * 3), cam);
        fx.hex(en.pos.x, pz, en.pos.y, (en.radius || 60) * 2.7, phase2 ? '#ff4d3a' : bcol, phase2 ? 0.36 + 0.12 * Math.sin(t * 6) : 0.14, cam);
        if (phase2) {
          fx.ring(en.pos.x, pz, en.pos.y, (en.radius || 60) * 3.7 + Math.sin(t * 5) * 12, '#ff3d2e', 0.2, cam);
          for (let i = 0; i < 4; i++) {
            const a = t * 1.8 + i * PI / 2;
            fx.glow(en.pos.x + Math.cos(a) * (en.radius || 60) * 3.0, pz + Math.sin(t * 3 + i) * 20, en.pos.y + Math.sin(a) * (en.radius || 60) * 3.0, 46, '#ff6a3c', 0.45, cam);
          }
        }
      }
      // enemy id marker glow when aiming
      if (e.aimTarget === en) fx.hex(en.pos.x, pz, en.pos.y, (en.radius || 20) * 3.2, '#ffffff', 0.18, cam);
    }
    // npc / ally engine glows
    for (const n of e.npcs) {
      const yaw = PI / 2 - n.angle;
      const s = (n.size || 40) * 0.58;
      const w = localToWorld(n.pos.x, n.z || 0, n.pos.y, yaw, 0, 0, s, [0, 0, 1.02]);
      fx.glow(w[0], w[1], w[2], s * 0.5, n.hot || '#ffcf6e', 0.32, cam);
    }
    for (const a of e.allies) {
      const az = a.pos.z || 0;
      const yaw = PI / 2 - a.angle;
      const s = (a.size || 40) * 0.6;
      const w = localToWorld(a.pos.x, az, a.pos.y, yaw, 0, 0, s, [0, 0, 1.05]);
      fx.glow(w[0], w[1], w[2], s * 0.6, '#7fd8ff', 0.34 + 0.06 * Math.sin(t * 8 + (a.offX || 0)), cam);
      if (a.warpIn > 0) fx.ring(a.pos.x, az, a.pos.y, 140, '#7fd8ff', clamp(a.warpIn / 0.7, 0, 1) * 0.5, cam);
    }
    // markers extra halo pulse
    for (const m of e.markers) {
      const col = m.type === 'story' ? '#ffd47a' : '#7ff0ff';
      fx.ring(m.x, 0, m.y, 150 + Math.sin(t * 1.8) * 8, col, 0.22, cam);
      fx.glow(m.x, 0, m.y, 120, col, 0.3, cam);
    }
    // pickups halo
    for (const k of e.entities.pickups) {
      if (k.dead) continue;
      if (k.life < 4 && Math.sin(t * 16 + k.uid) < 0) continue;
      const col = pickupColor(k);
      fx.ring(k.x, (k.z || 0) + Math.sin(t * 2.4 + k.uid) * 6, k.y, 26, col, 0.45, cam);
    }
    // asteroid crystal glints
    for (const a of e.asteroids) {
      if (!a.alive || !a.crystal) continue;
      const dx = a.x - cam.eye[0], dz = a.y - cam.eye[2];
      if (dx * dx + dz * dz > 3600 * 3600) continue;
      fx.glow(a.x, 0, a.y, a.r * 2.2, '#8f7aff', 0.12 + 0.05 * Math.sin(t * 2 + a.x * 0.01), cam);
    }
    // objective pulse at kind 'combat'/'interact' handled in overlay only
  }

  /* ------------------------------ post pipeline -------------------------- */
  function beginScene() {
    const w = glState.W, h = glState.H;
    gl.bindFramebuffer(gl.FRAMEBUFFER, glState.samples ? glState.msFbo : glState.scene.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  function resolveScene() {
    const w = glState.W, h = glState.H;
    if (glState.samples) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, glState.msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, glState.scene.fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function passQuad(prog, target, setup) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    const w = target ? target.w : glState.W, h = target ? target.h : glState.H;
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog.p);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    setup(prog);
    gl.bindVertexArray(glState.triVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    R3.stats.calls++;
    gl.bindVertexArray(null);
  }
  function postPresent(e, t, slowK, warpK) {
    const s = glState;
    // bright extract scene -> bl1
    passQuad(P.bright, s.bl1, (p) => {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.sceneTex);
      gl.uniform1i(p.u('uTex'), 0);
    });
    // separable blur ping-pong
    for (let it = 0; it < 2; it++) {
      passQuad(P.blur, s.bl2, (p) => {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.bl1.tex);
        gl.uniform1i(p.u('uTex'), 0);
        gl.uniform2f(p.u('uDir'), 1.15 / s.bl1.w, 0);
      });
      passQuad(P.blur, s.bl1, (p) => {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.bl2.tex);
        gl.uniform1i(p.u('uTex'), 0);
        gl.uniform2f(p.u('uDir'), 0, 1.15 / s.bl2.h);
      });
    }
    passQuad(P.composite, null, (p) => {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.sceneTex);
      gl.uniform1i(p.u('uScene'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s.bl1.tex);
      gl.uniform1i(p.u('uBloom'), 1);
      gl.uniform1f(p.u('uTime'), t);
      gl.uniform1f(p.u('uBloomK'), 0.34);
      gl.uniform1f(p.u('uDamage'), e ? clamp(e.damageFlash || 0, 0, 1) : 0);
      gl.uniform1f(p.u('uShieldFlash'), e ? clamp((e.shieldFlash || 0) * 0.6, 0, 1) : 0);
      gl.uniform1f(p.u('uSlow'), slowK || 0);
      gl.uniform1f(p.u('uWarp'), warpK || 0);
      gl.uniform1f(p.u('uExposure'), 0.98);
      gl.uniform1f(p.u('uTitle'), 0);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.depthMask(true);
  }

  /* ------------------------------ player + FX ---------------------------- */
  const YAW0 = Math.PI / 2;

  function drawPlayer(e, cam, fx, t) {
    const p = e.player;
    if (!p || p.dead) return;
    const mesh = shipMesh(e.state.ship) || shipMesh('phoenix');
    const pz = p.pos.z || 0;
    const s = (e.stats.size || 40) * 0.62;
    const yaw = YAW0 - p.angle;
    const pitch = -(p.pitch || 0);
    const roll = (p.roll || 0);
    const boost = clamp(e.boostVis || 0, 0, 1);
    const inv = (p.invuln || 0) > 0;
    const fl = inv ? (0.35 + 0.3 * Math.sin(t * 34)) : 0;
    drawMesh(mesh, modelMat(p.pos.x, pz, p.pos.y, yaw, roll, pitch, s), {
      em: 0.34 + boost * 0.35, tint: [1.04, 1.04, 1.06], flash: fl, flashColor: [0.6, 0.9, 1.0],
    });
    // engines
    const hot = (M.SHIP_COLORS && M.SHIP_COLORS[e.state.ship]) || '#66e8ff';
    const exits = (M.EXHAUST && M.EXHAUST[e.state.ship]) || [[-0.13, 0.02, 1.03], [0.13, 0.02, 1.03]];
    const fwd = e.noseDir();
    for (let i = 0; i < exits.length; i++) {
      const w = localToWorld(p.pos.x, pz, p.pos.y, yaw, roll, pitch, s, exits[i]);
      const fl2 = 0.85 + 0.15 * Math.sin(t * 40 + i * 2.1);
      fx.glow(w[0], w[1], w[2], s * (0.42 + boost * 0.42) * fl2, hot, 0.55 + boost * 0.25, cam);
      const len = s * (1.2 + boost * 3.2 + 0.12 * Math.sin(t * 28 + i));
      fx.streak(w[0] - fwd.x * len, w[1] - fwd.y * len, w[2] - fwd.z * len, w[0], w[1], w[2], s * (0.26 + boost * 0.26), boost > 0.4 ? '#d8f4ff' : hot, 0.5 + boost * 0.4, cam, 2);
      if (boost > 0.35) fx.flare(w[0] - fwd.x * s * 0.2, w[1] - fwd.y * s * 0.2, w[2] - fwd.z * s * 0.2, s * (0.5 + 0.35 * boost), '#bff0ff', 0.35 + 0.25 * boost, cam);
    }
    // shield bubble & invuln ring
    if (p.shield > 0) {
      const sk = clamp(p.shield / Math.max(1, e.stats.maxShield), 0, 1);
      fx.ring(p.pos.x, pz, p.pos.y, s * 2.35 + Math.sin(t * 2.3) * 2, '#63d8ff', 0.035 + 0.05 * sk + (e.shieldFlash > 0 ? clamp(e.shieldFlash, 0, 1) * 0.35 : 0), cam);
    }
    if (inv) fx.ring(p.pos.x, pz, p.pos.y, s * 2.5, '#bfefff', 0.22, cam);
    if (e.pulseRing) {
      const pr = e.pulseRing, k = clamp(pr.t / pr.dur, 0, 1);
      const rad = 60 + k * 760;
      fx.ring(p.pos.x, pz, p.pos.y, rad, '#bff4ff', (1 - k) * 0.65, cam);
      fx.ring(p.pos.x, pz, p.pos.y, rad * 0.86, '#5fd8ff', (1 - k) * 0.4, cam);
      fx.hex(p.pos.x, pz, p.pos.y, rad * 0.94, '#e8fbff', (1 - k) * 0.3, cam);
    }
  }

  function fxWorldBullet(b, fx, cam, isEnemy) {
    const z = b.z || 0;
    const vx = b.vx || 0, vy = b.vy || 0, vz = b.vz || 0;
    const sp = Math.hypot(vx, vy, vz) || 1;
    const nx = vx / sp, ny = vy / sp, nz = vz / sp;
    const head = isEnemy ? b : 1;
    const len = isEnemy ? 46 : Math.max(52, sp * 0.032);
    const col = b.color || (isEnemy ? '#ff5ae0' : '#9fe8ff');
    const sz = b.size || (isEnemy ? 4 : 3);
    fx.streak(b.x - nx * len, z - nz * len, b.y - ny * len, b.x, z, b.y, sz * (isEnemy ? 1.7 : 1.9), col, isEnemy ? 0.7 : 0.88, cam, 2);
    fx.glow(b.x, z, b.y, sz * (isEnemy ? 3.0 : 3.4), isEnemy ? col : '#e8fbff', isEnemy ? 0.65 : 0.75, cam);
    if (!isEnemy) fx.flare(b.x, z, b.y, sz * 4.2, col, 0.4, cam);
    else if (b.kind === 'orb' || b.kind === 'lance') fx.ring(b.x, z, b.y, sz * 4, col, 0.45, cam);
  }

  function buildBulletsFx(e, cam, fx, t) {
    for (const b of e.entities.bullets) {
      if (b.dead) continue;
      fxWorldBullet(b, fx, cam, false);
    }
    for (const b of (e.entities && e.entities.ebullets) || []) {
      if (b.dead) continue;
      fxWorldBullet(b, fx, cam, true);
    }
  }
  function buildMissilesFx(e, cam, fx, t) {
    for (const m of e.missiles || []) {
      if (m.dead) continue;
      const z = m.z || 0;
      const sp = Math.hypot(m.dx || 0, m.dy || 0, m.dz || 0) || 1;
      const nx = (m.dx || 0) / sp, ny = (m.dy || 0) / sp, nz = (m.dz || 0) / sp;
      fx.streak(m.x - nx * 60, z - nz * 60, m.y - ny * 60, m.x, z, m.y, 7, '#ffb25c', 0.8, cam, 2);
      fx.glow(m.x, z, m.y, 17, '#ffd08a', 0.85, cam);
      fx.ring(m.x, z, m.y, 12 + 2 * Math.sin(t * 20 + m.x), '#ff8a3c', 0.35, cam);
    }
  }
  function buildParticlesFx(e, cam, fx, t) {
    for (const p of e.entities.particles || []) {
      const life = p.life || 0, maxLife = p.maxLife || Math.max(0.001, life + 0.001);
      const k = clamp(life / maxLife, 0, 1);
      const z = p.z || 0;
      const col = p.color || '#ffffff';
      const baseA = (p.alpha == null ? 1 : p.alpha) * Math.min(1, k * 1.6);
      if (p.type === 'ring') {
        const grow = 1 + (p.grow || 3) * (1 - k);
        fx.ring(p.x, z, p.y, (p.size || 20) * grow, col, baseA * 0.8, cam);
      } else if (p.type === 'hex') {
        fx.hex(p.x, z, p.y, (p.size || 20) * (1 + (p.grow || 2) * (1 - k)), col, baseA * 0.8, cam);
      } else if (p.type === 'streak' || p.type === 'spark') {
        const sp = Math.hypot(p.vx || 0, p.vy || 0, p.vz || 0);
        if (sp < 1) continue;
        const len = Math.min(70, sp * (p.type === 'streak' ? 0.05 : 0.03));
        const nx = p.vx / sp, ny = p.vy / sp, nz = (p.vz || 0) / sp;
        fx.streak(p.x - nx * len, z - nz * len, p.y - ny * len, p.x, z, p.y, p.size || 3, col, baseA * 0.85, cam, 2);
      } else if (p.type === 'smoke') {
        const grow = 1 + (p.grow || 2) * (1 - k);
        fx.glow(p.x, z, p.y, (p.size || 5) * grow * 2.2, col, baseA * 0.16, cam);
      } else if (p.type === 'rock') {
        fx.glow(p.x, z, p.y, (p.size || 4) * 1.6, col, baseA * 0.6, cam);
      } else if (p.type === 'circle') {
        fx.ring(p.x, z, p.y, (p.size || 20), col, baseA * 0.7, cam);
      } else {
        const grow = 1 + (p.grow || 1) * (1 - k) * 0.6;
        fx.glow(p.x, z, p.y, (p.size || 6) * grow * 1.9, col, baseA * 0.7, cam);
      }
    }
  }
  function buildSpeedFx(e, cam, fx, t) {
    const p = e.player;
    if (!p) return;
    const sp = Math.hypot(p.vel.x || 0, p.vel.y || 0, p.vel.z || 0);
    const k = clamp((sp - 200) / 620, 0, 1) * 0.7 + clamp(e.boostVis || 0, 0, 1) * 0.5;
    if (k < 0.06) return;
    const fwd = cam.fwd;
    const n = 26;
    for (let i = 0; i < n; i++) {
      const h1 = Math.sin(i * 91.7) * 43758.5, h2 = Math.sin(i * 37.3 + 1.7) * 1271.1;
      const a = ((h1 - Math.floor(h1)) * 0.9857) * TAU;
      const rr = 70 + (i % 5) * 26 + ((h2 - Math.floor(h2)) * 30);
      const u = 1 - ((t * (1.1 + (i % 4) * 0.35) + i * 0.37) % 1);
      const along = 90 + u * 420;
      const ox = fx.r[0], oz = fx.r[2];
      const sx = cam.eye[0] + fwd[0] * along + (fx.r[0] * Math.cos(a) + cam.up[0] * Math.sin(a)) * rr;
      const sy = cam.eye[1] + fwd[1] * along + (fx.r[1] * Math.cos(a) + cam.up[1] * Math.sin(a)) * rr;
      const sz = cam.eye[2] + fwd[2] * along + (fx.r[2] * Math.cos(a) + cam.up[2] * Math.sin(a)) * rr;
      const len = 18 + 70 * k;
      fx.streak(sx, sy, sz, sx + fwd[0] * len, sy + fwd[1] * len, sz + fwd[2] * len, 1.4 + 1.4 * k, '#cfefff', 0.12 * k * (1 - u * 0.5), cam, 2);
    }
  }

  /* ------------------------------ camera --------------------------------- */
  function updateFlightCamera(e, dt) {
    const p = e.player, fc = R3.flightCam;
    const sysId = e.system ? e.system.id : '';
    if (!fc.init || fc.sys !== sysId || !p) {
      fc.init = true; fc.sys = sysId;
      fc.yaw = p ? p.angle : 0; fc.pitch = p ? (p.pitch || 0) * 0.5 : 0;
      fc.x = p ? p.pos.x : 0; fc.y = p ? (p.pos.z || 0) : 0; fc.z = p ? p.pos.y : -1200;
      fc.roll = 0; fc.turnVel = 0; fc.dist = 78;
    }
    const ky = 1 - Math.exp(-10.5 * dt), kp = 1 - Math.exp(-9.0 * dt), kpos = 1 - Math.exp(-13 * dt);
    fc.prevAngle = p.angle;
    const wrap = (d) => { while (d > PI) d -= TAU; while (d < -PI) d += TAU; return d; };
    const dy = wrap(p.angle - fc.yaw) * ky;
    fc.yaw = wrap(fc.yaw + dy);
    fc.turnVel += ((p.yawVel || 0) - fc.turnVel) * ky;
    fc.pitch += ((p.pitch || 0) * 0.9 - fc.pitch) * kp;
    fc.x += (p.pos.x - fc.x) * kpos;
    fc.y += ((p.pos.z || 0) - fc.y) * kpos;
    fc.z += (p.pos.y - fc.z) * kpos;
    fc.alt = p.pos.z || 0;
    fc.roll += ((p.roll || 0) * 0.78 - fc.roll) * (1 - Math.exp(-8 * dt));
    const boost = clamp(e.boostVis || 0, 0, 1);
    const slowK = e.slowmoT > 0 ? clamp(e.slowmoT / 1.2, 0, 1) : 0;
    const sz = e.stats.size || 40;
    const targetDist = 74 + (sz - 40) * 0.5 + boost * 16 + slowK * 14 + clamp((Math.hypot(p.vel.x, p.vel.y, p.vel.z) - e.stats.speed) / 600, 0, 1) * 10;
    fc.dist += (targetDist - fc.dist) * (1 - Math.exp(-4 * dt));
    const cp = Math.cos(fc.pitch), sp = Math.sin(fc.pitch);
    const dir = [Math.cos(fc.yaw) * cp, sp, Math.sin(fc.yaw) * cp];
    const upW = [0, 1, 0];
    let eye = [
      fc.x - dir[0] * fc.dist,
      fc.y - dir[1] * fc.dist + 16 + slowK * 6,
      fc.z - dir[2] * fc.dist,
    ];
    const lookAhead = 150 + boost * 70;
    let look = [
      fc.x + dir[0] * lookAhead - dir[0] * 40,
      fc.y + dir[1] * lookAhead + 7,
      fc.z + dir[2] * lookAhead - dir[2] * 40,
    ];
    // roll the horizon with bank
    const cr = Math.cos(fc.roll), sr = Math.sin(fc.roll);
    const rx = dir[1] * upW[2] - dir[2] * upW[1], ry = dir[2] * upW[0] - dir[0] * upW[2], rz = dir[0] * upW[1] - dir[1] * upW[0];
    const rl = Math.hypot(rx, ry, rz) || 1;
    const rgt = [rx / rl, ry / rl, rz / rl];
    const upBase = [
      rgt[1] * dir[2] - rgt[2] * dir[1],
      rgt[2] * dir[0] - rgt[0] * dir[2],
      rgt[0] * dir[1] - rgt[1] * dir[0],
    ];
    let up = [
      upBase[0] * cr + rgt[0] * sr,
      upBase[1] * cr + rgt[1] * sr,
      upBase[2] * cr + rgt[2] * sr,
    ];
    // camera shake
    const sh = e.cam ? (e.cam.shake || 0) : 0;
    if (sh > 0.05) {
      const sx = ((e.cam.shx || 0) * 0.055), sy = ((e.cam.shy || 0) * 0.055);
      eye = [eye[0] + rgt[0] * sx + up[0] * sy, eye[1] + rgt[1] * sx + up[1] * sy, eye[2] + rgt[2] * sx + up[2] * sy];
    }
    // --- boss phase transition cinematic camera: orbit sweep around the boss ---
    const cb = e.bossCine;
    let cbW = 0;
    if (cb && cb.boss && !cb.boss.dead) {
      const u = clamp(cb.t / cb.dur, 0, 1);
      const sm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
      cbW = sm(0.05, 0.22, u) * (1 - sm(0.80, 0.97, u));
      if (cbW > 0.002) {
        const b = cb.boss, rad = b.radius || 90;
        const B = [b.pos.x, b.pos.z || 0, b.pos.y];
        const dist = rad * 3.4 + 190;
        const baseA = Math.atan2(eye[0] - B[0], eye[2] - B[2]);
        const ang = baseA + (u - 0.5) * 1.25 + Math.sin(u * PI) * 0.12;
        const elev = 0.26 + 0.08 * Math.sin(u * PI);
        const ce = [B[0] + Math.sin(ang) * Math.cos(elev) * dist, B[1] + Math.sin(elev) * dist, B[2] + Math.cos(ang) * Math.cos(elev) * dist];
        const cl = [B[0] - Math.sin(ang) * rad * 0.18, B[1] + rad * 0.05, B[2] - Math.cos(ang) * rad * 0.18];
        let f = [cl[0] - ce[0], cl[1] - ce[1], cl[2] - ce[2]];
        const fl = Math.hypot(f[0], f[1], f[2]) || 1; f = [f[0] / fl, f[1] / fl, f[2] / fl];
        let rg = [-f[2], 0, f[0]];
        const rl = Math.hypot(rg[0], rg[1], rg[2]) || 1; rg = [rg[0] / rl, rg[1] / rl, rg[2] / rl];
        const cu = [rg[1] * f[2] - rg[2] * f[1], rg[2] * f[0] - rg[0] * f[2], rg[0] * f[1] - rg[1] * f[0]];
        const rollC = Math.sin(u * PI) * 0.16;
        const cr2 = Math.cos(rollC), sr2 = Math.sin(rollC);
        const upC = [cu[0] * cr2 + rg[0] * sr2, cu[1] * cr2 + rg[1] * sr2, cu[2] * cr2 + rg[2] * sr2];
        const bl = (a0, b0) => a0 * (1 - cbW) + b0 * cbW;
        eye = [bl(eye[0], ce[0]), bl(eye[1], ce[1]), bl(eye[2], ce[2])];
        look = [bl(look[0], cl[0]), bl(look[1], cl[1]), bl(look[2], cl[2])];
        up = [bl(up[0], upC[0]), bl(up[1], upC[1]), bl(up[2], upC[2])];
      }
    }
    const speedK = clamp(Math.hypot(p.vel.x, p.vel.y, p.vel.z) / Math.max(1, e.stats.speed), 0, 2.4);
    let fov = 1.02 + boost * 0.075 + clamp((speedK - 1) * 0.02, 0, 0.05) - slowK * 0.03;
    if (cbW > 0.002) fov = fov * (1 - cbW) + 0.88 * cbW;
    const cam = makeCam(eye, look, up, fov, e.W / Math.max(1, e.H), 1.5, 16000);
    R3.cam = cam;
    R3.flightCam.x = eye[0]; R3.flightCam.y = eye[1]; R3.flightCam.z = eye[2];
    return cam;
  }

  /* ------------------------------ frame ---------------------------------- */
  function clearGL(r, g, b) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, glState.W, glState.H);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  function renderFlight(e, dt) {
    const t = e.time || 0;
    R3.time = t;
    const pal = curPalette(e);
    const cam = updateFlightCamera(e, dt);
    const sunDir = sunDirection(cam, pal);
    const sc = rgb(pal.star);
    const DG = window.__R3DBG || {};
    beginScene();
    R3.labelQueue.length = 0;
    if (!DG.nosky) drawSky(cam, pal, sunDir, t);
    if (!DG.noplanet) drawPlanet(cam, pal, sunDir, t);
    if (!DG.models) {
      beginMeshes(cam, sunDir, sc, [1, 1, 1], [0.014, 0.024, 0.05]);
      if (!DG.Station) drawStation(e, cam, t);
      if (!DG.Markers) drawMarkers(e, cam, t);
      if (!DG.Asteroids) drawAsteroids(e, cam, t);
      if (!DG.Pickups) drawPickups(e, cam, t);
      if (!DG.Npcs) drawNpcs(e, cam, t);
      if (!DG.Allies) drawAllies(e, cam, t);
      if (!DG.Enemies) drawEnemies(e, cam, t);
    }
    if (!DG.fx) {
      const fx = new FxBatch(cam);
      if (!DG.worldfx) buildWorldFx(e, cam, fx, t);
      if (!DG.player) drawPlayer(e, cam, fx, t);
      if (!DG.otherfx) {
        buildBulletsFx(e, cam, fx, t);
        buildMissilesFx(e, cam, fx, t);
        buildParticlesFx(e, cam, fx, t);
        buildSpeedFx(e, cam, fx, t);
      }
      beginFx(cam);
      flushFx(fx);
    }
    resolveScene();
    if (!DG.nopost) {
      const slowK = e.slowmoT > 0 ? clamp(e.slowmoT / 1.4, 0, 1) : 0;
      postPresent(e, t, slowK, 0);
    }
  }

  function renderTitle(e) {
    const pal = (GOF.SYSTEMS && GOF.SYSTEMS.cinder) ? GOF.SYSTEMS.cinder.palette : curPalette(null);
    const t = (e.titleT || 0) + (performance.now() / 1000) % 1000;
    const yy = 165;
    const eye = [-760, 210 + Math.sin(t * 0.1) * 30, -520 + Math.cos(t * 0.08) * 40];
    const look = [-40, 30, -1190];
    const cam = makeCam(eye, look, [0, 1, 0], 0.95, e.W / Math.max(1, e.H), 1.5, 16000);
    R3.cam = cam;
    const sunDir = sunDirection(cam, pal);
    beginScene();
    drawSky(cam, pal, sunDir, t);
    drawPlanet(cam, pal, sunDir, t);
    const sc = rgb(pal.star);
    beginMeshes(cam, sunDir, sc, [1, 1, 1], [0.014, 0.024, 0.05]);
    const spanel = (GOF.art.getStation ? GOF.art.getStation('frontier').pal : null) || (GOF.art.STATION_PALETTES && GOF.art.STATION_PALETTES.frontier);
    const core = stationMesh('core', 'frontier', spanel), ring = stationMesh('ring', 'frontier', spanel), ring2 = stationMesh('ring2', 'frontier', spanel);
    drawMesh(core, modelMat(0, 0, -1200, t * 0.03, 0, -0.1, 255), { em: 0.42 });
    drawMesh(ring, modelMat(0, 0, -1200, t * 0.09, 0, -0.1, 255), { em: 0.32 });
    if (ring2) drawMesh(ring2, modelMat(0, 0, -1200, -t * 0.06 + 1.2, Math.sin(t * 0.11) * 0.16, 0.25, 234), { em: 0.32 });
    const hero = shipMesh('phoenix') || shipMesh('kestrel');
    if (hero) drawMesh(hero, modelMat(-160 + Math.sin(t * 0.1) * 30, 60 + Math.sin(t * 0.3) * 8, -820, YAW0 - 0.6, 0.15, -0.05, 34), { em: 0.5 });
    const foe = shipMesh('redfang_raider');
    if (foe) drawMesh(foe, modelMat(120 + Math.cos(t * 0.12) * 30, 90 + Math.sin(t * 0.26) * 10, -960, YAW0 + 2.4, -0.2, 0.05, 28), { em: 0.4 });
    const fx = new FxBatch(cam);
    beginFx(cam);
    // station halo
    fx.glow(0, 0, -1200, 280, '#ff8a3c', 0.14 + 0.04 * Math.sin(t * 1.2), cam);
    fx.ring(0, 0, -1200, 290, '#ff9a4d', 0.18, cam);
    fx.ring(0, 0, -1200, 360 + Math.sin(t * 0.9) * 8, '#ffb86a', 0.12, cam);
    fx.hex(0, 0, -1200, 120, '#ffcf8a', 0.3, cam);
    // ship engines
    if (hero) {
      const hp = localToWorld(-160 + Math.sin(t * 0.1) * 30, 60 + Math.sin(t * 0.3) * 8, -820, YAW0 - 0.6, 0.15, -0.05, 34, [0.13, 0.02, 1.04]);
      const dirh = [Math.sin(YAW0 - 0.6), 0, Math.cos(YAW0 - 0.6)];
      fx.glow(hp[0], hp[1], hp[2], 16, '#66e8ff', 0.65, cam);
      fx.streak(hp[0] - dirh[0] * 60, hp[1], hp[2] - dirh[2] * 60, hp[0], hp[1], hp[2], 8, '#aef4ff', 0.5, cam, 2);
    }
    if (foe) {
      const fp = localToWorld(120 + Math.cos(t * 0.12) * 30, 90 + Math.sin(t * 0.26) * 10, -960, YAW0 + 2.4, -0.2, 0.05, 28, [0.12, 0.02, 0.99]);
      fx.glow(fp[0], fp[1], fp[2], 13, '#ff7a3c', 0.6, cam);
    }
    flushFx(fx);
    resolveScene();
    postPresent(null, t, 0, 0.12);
    // clear the 2D overlay layer so the DOM title sits over the 3D scene
    if (e.ctx) {
      const c = e.ctx;
      c.setTransform(e.dpr || 1, 0, 0, e.dpr || 1, 0, 0);
      c.clearRect(0, 0, e.W, e.H);
    }
  }

  /* ------------------------------ overlay -------------------------------- */
  function drawWarpOverlay(e) {
    const c = e.ctx, W = e.W, H = e.H, dpr = e.dpr || 1, w = e.warp, t = e.time || 0;
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, k = clamp(w.t / w.dur, 0, 1);
    const flash = Math.max(0, 1 - Math.abs(w.t - 1.05) / 0.28);
    const dark = clamp(Math.sin(Math.min(1, w.t / 0.55) * PI * 0.5), 0, 1) * (1 - clamp((w.t - 1.7) / 0.5, 0, 1) * 0.7);
    c.save(); c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.62);
    g.addColorStop(0, `rgba(220,245,255,${0.9 * dark * (0.5 + flash)})`);
    g.addColorStop(0.12, `rgba(95,200,255,${0.5 * dark})`);
    g.addColorStop(0.45, `rgba(70,90,255,${0.22 * dark})`);
    g.addColorStop(1, 'rgba(20,10,60,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const maxR = Math.hypot(W, H) * 0.6, n = 130;
    for (let i = 0; i < n; i++) {
      const seed = i * 97.13;
      const ang = (i / n) * TAU + Math.sin(seed) * 0.25;
      const speed = 0.55 + ((i * 37) % 50) / 60;
      const u = ((t * speed * 0.9 + (i % 17) * 0.11) % 1);
      const r0 = u * u * maxR, r1 = r0 + 26 + u * 150;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const a = dark * u;
      c.strokeStyle = i % 5 === 0 ? `rgba(255,255,255,${a})` : i % 3 === 0 ? `rgba(120,225,255,${a * 0.9})` : `rgba(150,120,255,${a * 0.75})`;
      c.lineWidth = 1 + u * 2.6;
      c.beginPath(); c.moveTo(cx + ca * (r0 + 40), cy + sa * (r0 + 40)); c.lineTo(cx + ca * (r1 + 60), cy + sa * (r1 + 60)); c.stroke();
    }
    c.restore();
    if (flash > 0.01) { c.fillStyle = `rgba(225,245,255,${flash * 0.85})`; c.fillRect(0, 0, W, H); }
    const target = GOF.SYSTEMS[w.target];
    if (!target) return;
    const la = clamp(Math.sin(Math.min(1, k * 1.15) * PI), 0, 1);
    c.save(); c.globalAlpha = la; c.textAlign = 'center';
    c.font = '600 14px Bahnschrift, "Microsoft YaHei", sans-serif'; c.fillStyle = 'rgba(140,225,255,0.85)';
    c.fillText('WARP DRIVE // 曲率跃迁', cx, cy - 44);
    c.font = '700 46px Bahnschrift, "Microsoft YaHei", sans-serif'; c.fillStyle = '#f2fbff';
    c.shadowColor = '#5fe8ff'; c.shadowBlur = 24;
    c.fillText(target.name, cx, cy + 18);
    c.shadowBlur = 0;
    c.font = '500 15px Bahnschrift, sans-serif'; c.fillStyle = 'rgba(170,215,240,0.8)';
    c.fillText(target.en || '', cx, cy + 48);
    c.restore();
  }

  function drawFlightOverlay(e) {
    const c = e.ctx, cam = R3.cam;
    if (!c || !cam) return;
    const W = e.W, H = e.H, dpr = e.dpr || 1, p = e.player, t = e.time || 0;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!p) return;
    const cx = W / 2, cy = H / 2;
    const proj = (x, y, z) => projectPoint(x, y, z, cam);
    // --- world-space markers (story targets, gates, enemies) ---
    if (!p.dead) {
      const mark = (x, y, z, color, label, dist, locked) => {
        const s = proj(x, y, z);
        if (s && s.w > 1 && Math.abs(s.ndcX) < 1.06 && Math.abs(s.ndcY) < 1.06) {
          c.save(); c.translate(s.x, s.y);
          c.strokeStyle = color; c.lineWidth = 1.6; c.globalAlpha = 0.85; c.shadowColor = color; c.shadowBlur = 6;
          c.save(); c.rotate(t * 0.8);
          c.beginPath(); c.moveTo(0, -12); c.lineTo(12, 0); c.lineTo(0, 12); c.lineTo(-12, 0); c.closePath(); c.stroke();
          c.restore();
          c.shadowBlur = 0;
          c.globalAlpha = 0.78; c.fillStyle = color; c.textAlign = 'center';
          c.font = '500 11px Bahnschrift, "Microsoft YaHei", sans-serif';
          if (label) c.fillText(label, 0, 26);
          c.font = '600 11px Bahnschrift, monospace';
          c.fillStyle = 'rgba(220,240,255,0.8)';
          c.fillText(Math.round(dist) + 'm', 0, 40);
          c.restore();
        } else {
          // edge arrow for off-screen target
          let dx = s ? s.x - cx : Math.cos(t) * 100, dy = s ? s.y - cy : Math.sin(t) * 100;
          const dl = Math.hypot(dx, dy) || 1;
          const edge = Math.min(W, H) * 0.42;
          const ax = cx + dx / dl * edge, ay = cy + dy / dl * edge;
          c.save(); c.translate(ax, ay); c.rotate(Math.atan2(dy, dx));
          c.fillStyle = color; c.globalAlpha = 0.65 + 0.25 * Math.sin(t * 4);
          c.beginPath(); c.moveTo(11, 0); c.lineTo(-6, -6); c.lineTo(-2, 0); c.lineTo(-6, 6); c.closePath(); c.fill();
          c.restore();
          c.save(); c.textAlign = 'center'; c.fillStyle = 'rgba(210,235,255,0.72)';
          c.font = '600 10px Bahnschrift, monospace';
          c.fillText(Math.round(dist) + 'm', ax, ay + 22);
          if (label) c.fillText(label, ax, ay - 16);
          c.restore();
        }
      };
      const info = e.getObjectiveInfo ? e.getObjectiveInfo() : null;
      if (info && info.target && info.inSys) {
        const tg = info.target;
        const tt = proj(tg.x, tg.kind === 'dock' ? 0 : (tg.z || 0), tg.y);
        if (tt) {
          const d = Math.hypot(tg.x - p.pos.x, tg.y - p.pos.y, (tg.z || 0) - (p.pos.z || 0));
          mark(tg.x, tg.kind === 'dock' ? 0 : (tg.z || 0), tg.y, tg.kind === 'combat' ? '#ff9a6a' : '#ffd47a', info.title || '', d, false);
        }
      }
      // enemy brackets
      for (const en of e.entities.enemies) {
        if (en.dead || en.warpIn > 0) continue;
        const s = proj(en.pos.x, en.pos.z || 0, en.pos.y);
        if (!s || s.w < 1 || s.w > 1700) continue;
        if (Math.abs(s.ndcX) > 1.12 || Math.abs(s.ndcY) > 1.12) continue;
        const d = s.w;
        const distPx = Math.max(10, (en.radius || 20) * (H * 0.5) / (Math.max(d, 30) * Math.tan(cam.fov * 0.5)));
        const locked = e.aimTarget === en;
        const col = en.boss ? '#ff7a5c' : (en.faction === 'crimson' || en.color === '#ff7a3c' ? '#ff9a5c' : '#ff6ad8');
        c.save(); c.translate(s.x, s.y);
        c.globalAlpha = locked ? 1 : 0.5;
        c.strokeStyle = locked ? '#ffd47a' : col; c.lineWidth = locked ? 1.8 : 1.2;
        if (locked) { c.shadowColor = '#ffcf70'; c.shadowBlur = 8; }
        const r = distPx * 1.25 + 6;
        for (let i = 0; i < 4; i++) {
          const a0 = t * (locked ? 0.7 : 0.25) + i * PI / 2 + 0.38;
          c.beginPath(); c.arc(0, 0, r, a0, a0 + 0.56); c.stroke();
        }
        c.shadowBlur = 0;
        // health bar
        if (d < 1300) {
          const bw = clamp(r * 1.15, 22, 80), bh = 3.5;
          const hpK = clamp(en.hp / Math.max(1, en.maxHp), 0, 1);
          const shK = clamp(en.shield / Math.max(1, en.maxShield || 1), 0, 1);
          const by = -r - 12;
          c.fillStyle = 'rgba(4,10,20,0.55)'; c.fillRect(-bw / 2, by, bw, bh);
          c.fillStyle = locked ? '#ffd47a' : '#ff6a6a'; c.fillRect(-bw / 2, by, bw * hpK, bh);
          if (en.shield > 0) { c.fillStyle = '#6cd8ff'; c.fillRect(-bw / 2, by - 4, bw * shK, 2.4); }
          if (d < 600) {
            c.fillStyle = 'rgba(225,240,255,0.82)'; c.textAlign = 'center';
            c.font = '600 10px Bahnschrift, "Microsoft YaHei", sans-serif';
            c.fillText(en.name || '', 0, by - 8);
          }
        }
        c.restore();
      }
      // floating world texts
      for (const tx of e.entities.texts || []) {
        const life = tx.life || 0, maxL = tx.maxLife || 1;
        const s = proj(tx.x, tx.z || 0, tx.y);
        if (!s || s.w < 1) continue;
        const k = clamp(life / maxL, 0, 1);
        c.save(); c.globalAlpha = Math.min(1, k * 2.2); c.textAlign = 'center';
        c.font = `700 ${Math.round(tx.size || 13)}px Bahnschrift, "Microsoft YaHei", sans-serif`;
        c.fillStyle = tx.color || '#ffe6a8'; c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 4;
        c.fillText(tx.text || '', s.x, s.y);
        c.restore();
      }
      // lead indicator on lock target
      const at = e.aimTarget;
      if (at && !at.dead) {
        const s = proj(at.pos.x, at.pos.z || 0, at.pos.y);
        if (s && s.w > 1) {
          const rr = clamp((at.radius || 20) * (H * 0.5) / (Math.max(s.w, 30) * Math.tan(cam.fov * 0.5)) * 1.9, 16, 120) + 8;
          c.save(); c.translate(s.x, s.y);
          c.strokeStyle = 'rgba(255,214,130,0.95)'; c.lineWidth = 1.8; c.shadowColor = '#ffcf70'; c.shadowBlur = 6;
          for (let i = 0; i < 4; i++) {
            const a0 = t * 0.6 + i * PI / 2 + 0.42;
            c.beginPath(); c.arc(0, 0, rr, a0, a0 + 0.52); c.stroke();
          }
          c.beginPath(); c.moveTo(0, -rr - 4); c.lineTo(0, -rr - 11); c.moveTo(0, rr + 4); c.lineTo(0, rr + 11);
          c.moveTo(-rr - 4, 0); c.lineTo(-rr - 11, 0); c.moveTo(rr + 4, 0); c.lineTo(rr + 11, 0); c.stroke();
          c.restore();
          c.save(); c.textAlign = 'left'; c.font = '500 11px Bahnschrift, "Microsoft YaHei", sans-serif';
          c.fillStyle = 'rgba(255,228,170,0.85)'; c.fillText('LOCK', s.x + rr + 12, s.y - rr - 2); c.restore();
        }
      }
    }
    if (p.dead) return;
    // --- Ace Combat attitude gauge: bank scale, horizon bar, G / throttle ---
    {
      const bank = p.roll || 0;
      const gy = H - 92;
      const keys = e.keys || {};
      const ab = !!e._boostingNow;
      const mode = ab ? 'AB 加力' : (keys.KeyW ? 'MIL 推进' : (keys.KeyS ? 'BRK 减速' : 'COAST 惯性'));
      const mcol = ab ? '#9fe8ff' : (keys.KeyW ? '#bfe8ff' : 'rgba(170,205,230,0.72)');
      c.save(); c.translate(cx, gy);
      // bank scale arc (fixed)
      c.strokeStyle = 'rgba(150,210,240,0.28)'; c.lineWidth = 1.2;
      c.beginPath(); c.arc(0, 0, 48, Math.PI * 1.22, Math.PI * 1.78); c.stroke();
      for (let i = -3; i <= 3; i++) {
        const aa = -Math.PI / 2 + i * 0.30;
        const r0 = 48, r1 = i % 3 === 0 ? 40 : 44;
        c.beginPath(); c.moveTo(Math.cos(aa) * r0, Math.sin(aa) * r0); c.lineTo(Math.cos(aa) * r1, Math.sin(aa) * r1); c.stroke();
      }
      // horizon bar rotates opposite to bank (world horizon relative to ship)
      c.save(); c.rotate(-bank);
      c.strokeStyle = 'rgba(170,225,255,0.55)'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-60, 0); c.lineTo(-20, 0); c.moveTo(20, 0); c.lineTo(60, 0); c.stroke();
      c.beginPath(); c.moveTo(-44, 0); c.lineTo(-44, 5); c.moveTo(44, 0); c.lineTo(44, 5); c.stroke();
      c.restore();
      // fixed ship symbol
      c.strokeStyle = 'rgba(228,247,255,0.92)'; c.lineWidth = 2; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(-34, 6); c.lineTo(-11, 6); c.lineTo(0, -1); c.lineTo(11, 6); c.lineTo(34, 6); c.stroke();
      c.fillStyle = 'rgba(228,247,255,0.95)'; c.beginPath(); c.arc(0, -2, 1.8, 0, TAU); c.fill();
      // bank pointer
      c.save(); c.rotate(bank);
      c.strokeStyle = '#ffd47a'; c.shadowColor = '#ffcf70'; c.shadowBlur = 7; c.lineWidth = 2;
      c.beginPath(); c.moveTo(0, -52); c.lineTo(0, -42); c.stroke();
      c.restore();
      c.shadowBlur = 0; c.textAlign = 'center';
      c.font = '600 10.5px Bahnschrift, "Microsoft YaHei", sans-serif';
      c.fillStyle = 'rgba(205,236,255,0.86)';
      c.fillText('BANK ' + (bank >= 0 ? '+' : '−') + Math.abs(Math.round(bank * 180 / PI)) + '°', 0, 24);
      c.font = '700 11px Bahnschrift, "Microsoft YaHei", sans-serif';
      c.fillStyle = mcol;
      c.fillText(mode, 0, 42);
      c.font = '600 10.5px Bahnschrift, "Microsoft YaHei", sans-serif';
      c.fillStyle = (e.gLoad || 1) > 3.2 ? '#ffb35c' : 'rgba(255,214,130,0.85)';
      c.fillText('G ' + (e.gLoad || 1).toFixed(1), 76, 8);
      c.restore();
    }
    // --- boss phase transition cinematic (letterbox + sweep banner + shock rings) ---
    const cb = e.bossCine;
    if (cb && cb.t < cb.dur) {
      const u = clamp(cb.t / cb.dur, 0, 1);
      const inK = clamp(u / 0.12, 0, 1), outK = clamp((1 - u) / 0.16, 0, 1);
      const a = Math.min(inK, outK);
      if (a > 0.01) {
        // cinematic letterbox bars
        const bh = Math.round(H * 0.075 * a);
        c.save(); c.fillStyle = 'rgba(2,4,10,0.94)'; c.fillRect(0, 0, W, bh); c.fillRect(0, H - bh, W, bh);
        c.fillStyle = 'rgba(255,120,70,' + (0.55 * a) + ')'; c.fillRect(0, bh, W, 1.5); c.fillRect(0, H - bh - 1.5, W, 1.5);
        c.restore();
        // shock rings expanding from boss world position
        if (cb.boss && !cb.boss.dead) {
          const s = proj(cb.boss.pos.x, cb.boss.pos.z || 0, cb.boss.pos.y);
          if (s && s.w > 1) {
            for (let k = 0; k < 2; k++) {
              const rr = ((u * 1.5 + k * 0.5) % 1);
              c.save(); c.globalAlpha = (1 - rr) * 0.55 * a; c.strokeStyle = k ? '#ffd47a' : '#ff6a4a';
              c.lineWidth = 3 - k; c.shadowColor = '#ff6a4a'; c.shadowBlur = 18;
              c.beginPath(); c.arc(s.x, s.y, 30 + rr * Math.min(W, H) * 0.72, 0, TAU); c.stroke(); c.restore();
            }
            // boss lock reticle during cinematic
            c.save(); c.globalAlpha = 0.75 * a; c.translate(s.x, s.y); c.strokeStyle = '#ff9a5c'; c.lineWidth = 2;
            const rr2 = clamp((cb.boss.radius || 90) * (H * 0.5) / (Math.max(s.w, 30) * Math.tan(cam.fov * 0.5)) * 1.5, 34, 220);
            c.rotate(t * 0.9);
            for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(0, 0, rr2 + 10, i * PI / 2 + 0.3, i * PI / 2 + 0.72); c.stroke(); }
            c.restore();
          }
        }
        // phase banner panel
        c.save(); c.globalAlpha = a; c.textAlign = 'center';
        const slide = (1 - inK) * -60;
        const yy = H * 0.175 + slide;
        c.fillStyle = 'rgba(4,8,18,0.68)'; c.fillRect(0, yy - 52, W, 102);
        c.fillStyle = '#ff6a4a'; c.fillRect(cx - 220, yy - 53, 440, 2); c.fillRect(cx - 220, yy + 49, 440, 2);
        c.font = '700 11px Bahnschrift, "Microsoft YaHei", sans-serif'; c.fillStyle = 'rgba(255,180,140,0.9)';
        c.fillText('PHASE ' + (cb.phase || 2) + ' // 阶段转换', cx, yy - 30);
        c.fillStyle = '#ffd47a'; c.font = '700 32px Bahnschrift, "Microsoft YaHei", sans-serif';
        c.shadowColor = '#ff7a3c'; c.shadowBlur = 18;
        c.fillText(cb.title || '阶段转换', cx, yy + 4);
        c.shadowBlur = 0;
        c.font = '500 13px Bahnschrift, "Microsoft YaHei", sans-serif'; c.fillStyle = 'rgba(255,220,180,0.85)';
        c.fillText(cb.sub || '', cx, yy + 30);
        c.restore();
      }
    }
  }

  /* ------------------------------ init / loop ---------------------------- */
  function resizeGL(e) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round((e.W || window.innerWidth) * dpr));
    const h = Math.max(2, Math.round((e.H || window.innerHeight) * dpr));
    if (glCanvas.width !== w || glCanvas.height !== h) {
      glCanvas.width = w; glCanvas.height = h;
      glCanvas.style.width = (e.W || window.innerWidth) + 'px';
      glCanvas.style.height = (e.H || window.innerHeight) + 'px';
    }
  }

  E.render = function () {
    const e = this;
    if (!glState.ready) {
      try { initGL(); } catch (err) { console.error('[GOF3D] init failed', err); return; }
    }
    resizeGL(e);
    resizeTargets(glCanvas.width, glCanvas.height);
    const now = performance.now();
    let dt = R3.lastFrame ? (now - R3.lastFrame) / 1000 : 0.016;
    R3.lastFrame = now;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.05) dt = 0.05;
    if (e.mode !== 'flight') dt = 0;
    R3.stats.calls = 0; R3.stats.tris = 0;
    R3.stats.dt = dt;
    if (e.mode === 'title' || !e.system || !e.player) {
      if (e.mode === 'title' || !e.system) renderTitle(e);
      else clearGL(0.008, 0.012, 0.025);
      if (e.ctx && e.mode !== 'title' && e.ctx) {
        e.ctx.setTransform(e.dpr || 1, 0, 0, e.dpr || 1, 0, 0);
        e.ctx.clearRect(0, 0, e.W, e.H);
      }
    } else if (e.mode === 'warp' && e.warp) {
      clearGL(0.008, 0.012, 0.025);
      drawWarpOverlay(e);
    } else {
      renderFlight(e, dt);
      drawFlightOverlay(e);
    }
    R3.stats.frames++;
    R3.stats.mode = e.mode;
  };

  document.body.dataset.renderer = '3d';
})();
