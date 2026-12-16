/* =========================================================================
 * r3-models.js — procedural low-poly 3D ship / station / asteroid meshes
 * Pure CPU geometry builders (no GL dependency); render3d.js uploads them.
 * Convention: model nose points toward -Z, up +Y, right +X.
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  const TAU = Math.PI * 2;

  const hexCache = {};
  function hex(c) {
    if (Array.isArray(c)) return c;
    if (hexCache[c]) return hexCache[c];
    const h = c.replace('#', '');
    const n = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    const out = [parseInt(n.slice(0, 2), 16) / 255, parseInt(n.slice(2, 4), 16) / 255, parseInt(n.slice(4, 6), 16) / 255];
    hexCache[c] = out;
    return out;
  }
  function shade(c, f) {
    const a = hex(c);
    return [Math.min(1, a[0] * f), Math.min(1, a[1] * f), Math.min(1, a[2] * f)];
  }
  function mixc(a, b, t) {
    const x = hex(a), y = hex(b);
    return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  }

  class MB {
    constructor() { this.v = []; }
    tri(a, b, c, col, em) {
      em = em || 0;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const cc = hex(col);
      const v = this.v;
      v.push(a[0], a[1], a[2], nx, ny, nz, cc[0], cc[1], cc[2], em);
      v.push(b[0], b[1], b[2], nx, ny, nz, cc[0], cc[1], cc[2], em);
      v.push(c[0], c[1], c[2], nx, ny, nz, cc[0], cc[1], cc[2], em);
    }
    quad(a, b, c, d, col, em) { this.tri(a, b, c, col, em); this.tri(a, c, d, col, em); }
    box(cx, cy, cz, sx, sy, sz, col, em) {
      const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
      this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], col, em);
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], col, em);
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], col, em);
      this.quad([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], col, em);
      this.quad([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], col, em);
      this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], col, em);
    }
  }

  /* ------------------------------ primitives ---------------------------- */
  function loft(b, secs, cTop, cSide, cBot, em) {
    const ring = (s) => ({
      tl: [-s.w, s.y + s.h, s.z], tr: [s.w, s.y + s.h, s.z],
      br: [s.w, s.y - s.h, s.z], bl: [-s.w, s.y - s.h, s.z],
    });
    for (let i = 0; i < secs.length - 1; i++) {
      const a = ring(secs[i]), c = ring(secs[i + 1]);
      b.quad(a.tl, a.tr, c.tr, c.tl, cTop, em);
      b.quad(a.br, a.bl, c.bl, c.br, cBot || cSide, em);
      b.quad(a.tr, a.br, c.br, c.tr, cSide, em);
      b.quad(a.bl, a.tl, c.tl, c.bl, cSide, em);
    }
    const f = ring(secs[0]), l = ring(secs[secs.length - 1]);
    b.quad(f.tl, f.bl, f.br, f.tr, cSide, em);
    b.quad(l.tl, l.tr, l.br, l.bl, cSide, em);
  }
  function plateXZ(b, pts, yTop, yBot, cTop, cBot, cEdge, em) {
    const n = pts.length;
    const top = pts.map((p) => [p[0], yTop, p[1]]);
    const bot = pts.map((p) => [p[0], yBot, p[1]]);
    for (let i = 1; i < n - 1; i++) {
      b.tri(top[0], top[i], top[i + 1], cTop, em);
      b.tri(bot[0], bot[i + 1], bot[i], cBot || cTop, em);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.quad(top[i], bot[i], bot[j], top[j], cEdge || cTop, em);
    }
  }
  function plateYZ(b, pts, x0, x1, cA, cB, cEdge, em) {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    const n = pts.length;
    const a = pts.map((p) => [x0, p[0], p[1]]);
    const c = pts.map((p) => [x1, p[0], p[1]]);
    for (let i = 1; i < n - 1; i++) {
      b.tri(a[0], a[i + 1], a[i], cA, em);
      b.tri(c[0], c[i], c[i + 1], cB || cA, em);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.quad(a[i], c[i], c[j], a[j], cEdge || cA, em);
    }
  }
  function plateXY(b, pts, z0, z1, cFront, cBack, cEdge, em) {
    if (z0 > z1) { const t = z0; z0 = z1; z1 = t; }
    const n = pts.length;
    const f = pts.map((p) => [p[0], p[1], z0]);
    const k = pts.map((p) => [p[0], p[1], z1]);
    for (let i = 1; i < n - 1; i++) {
      b.tri(f[0], f[i], f[i + 1], cFront, em);
      b.tri(k[0], k[i + 1], k[i], cBack || cFront, em);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.quad(f[i], k[i], k[j], f[j], cEdge || cFront, em);
    }
  }
  function cylZ(b, cx, cy, z0, z1, r0, r1, sides, col, em, cap0, cap1, colCap) {
    const ring0 = [], ring1 = [];
    for (let i = 0; i < sides; i++) {
      const a = i / sides * TAU;
      ring0.push([cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, z0]);
      ring1.push([cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, z1]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      b.quad(ring0[i], ring0[j], ring1[j], ring1[i], col, em);
    }
    if (cap0) for (let i = 1; i < sides - 1; i++) b.tri(ring0[0], ring0[i + 1], ring0[i], colCap || col, em);
    if (cap1) for (let i = 1; i < sides - 1; i++) b.tri(ring1[0], ring1[i], ring1[i + 1], colCap || col, em);
  }
  function sphere(b, cx, cy, cz, rx, ry, rz, col, em, seg, rings2) {
    seg = seg || 10; rings2 = rings2 || 6;
    const pts = [];
    for (let r = 0; r <= rings2; r++) {
      const th = r / rings2 * Math.PI;
      const row = [];
      for (let s = 0; s < seg; s++) {
        const ph = s / seg * TAU;
        row.push([cx + Math.sin(th) * Math.cos(ph) * rx, cy + Math.cos(th) * ry, cz + Math.sin(th) * Math.sin(ph) * rz]);
      }
      pts.push(row);
    }
    for (let r = 0; r < rings2; r++) {
      for (let s = 0; s < seg; s++) {
        const s2 = (s + 1) % seg;
        b.quad(pts[r][s], pts[r][s2], pts[r + 1][s2], pts[r + 1][s], col, em);
      }
    }
  }
  function octa(b, cx, cy, cz, rx, ry, rz, col, em) {
    const T = [cx, cy + ry, cz], B = [cx, cy - ry, cz];
    const ringPts = [[cx + rx, cy, cz], [cx, cy, cz + rz], [cx - rx, cy, cz], [cx, cy, cz - rz]];
    for (let i = 0; i < 4; i++) {
      const a = ringPts[i], c = ringPts[(i + 1) % 4];
      b.tri(T, a, c, col, em);
      b.tri(B, c, a, col, em);
    }
  }
  function torusZ(b, R, r, seg, sides, col, em) {
    seg = seg || 24; sides = sides || 6;
    const ringPts = [];
    for (let i = 0; i < seg; i++) {
      const a = i / seg * TAU, row = [];
      for (let j = 0; j < sides; j++) {
        const t = j / sides * TAU;
        const rr = R + Math.cos(t) * r;
        row.push([Math.cos(a) * rr, Math.sin(a) * rr, Math.sin(t) * r]);
      }
      ringPts.push(row);
    }
    for (let i = 0; i < seg; i++) {
      const i2 = (i + 1) % seg;
      for (let j = 0; j < sides; j++) {
        const j2 = (j + 1) % sides;
        b.quad(ringPts[i][j], ringPts[i2][j], ringPts[i2][j2], ringPts[i][j2], col, em);
      }
    }
  }

  /* ------------------------------ palettes ------------------------------ */
  const PAL = {
    phoenix:  { body: '#e8f3fc', mid: '#7fa8c4', dark: '#244058', accent: '#ff9a3d', cockpit: '#9ff2ff', glow: '#5fe8ff' },
    kestrel:  { body: '#e2fffb', mid: '#4fb8bc', dark: '#123a4a', accent: '#7ff5e8', cockpit: '#c8ffff', glow: '#5ff0e0' },
    anvil:    { body: '#d8e0e8', mid: '#6c7e92', dark: '#1e2a38', accent: '#ffb25c', cockpit: '#ffe6c8', glow: '#ffb25c' },
    wraith:   { body: '#cbb6f2', mid: '#4a3580', dark: '#140c28', accent: '#c08cff', cockpit: '#ff9df0', glow: '#c08cff' },
    aegis:    { body: '#eef8f4', mid: '#4ea8a8', dark: '#12343a', accent: '#ffcf6e', cockpit: '#8ff8f0', glow: '#63f5e0' },
    eternal:  { body: '#ffffff', mid: '#c8d8e8', dark: '#3a4e64', accent: '#ffcf6e', cockpit: '#e0fdff', glow: '#ffe2a0' },
    void:     { body: '#4a2088', mid: '#6a2ab0', dark: '#140828', accent: '#ff6ae0', cockpit: '#ffd0ff', glow: '#ff4fd8', core: '#ff8af0' },
    void_dk:  { body: '#3a166e', mid: '#4a1e8a', dark: '#0e051e', accent: '#ff4fd8', cockpit: '#ffb0f4', glow: '#c05cff', core: '#ff4fd8' },
    void_lord:{ body: '#3a166e', mid: '#5a2298', dark: '#0c0418', accent: '#ff3d6e', cockpit: '#ffd0d8', glow: '#ff3d6e', core: '#ff9ab0' },
    redfang:  { body: '#e8a078', mid: '#a04a2c', dark: '#3a160e', accent: '#ff8a4d', cockpit: '#fff0c0', glow: '#ff7a3c' },
    boss:     { body: '#e0b090', mid: '#8a3a22', dark: '#2a0e0a', accent: '#ffb04d', cockpit: '#ffe6b0', glow: '#ff7a3c' },
    corsair:  { body: '#e2eaf0', mid: '#7a8a98', dark: '#1a242e', accent: '#ffb04d', cockpit: '#fff0c8', glow: '#ffb04d' },
    npc_gold: { body: '#e8dcc0', mid: '#a08050', dark: '#3a2e1a', accent: '#ffcf6e', cockpit: '#ffe8b0', glow: '#ffb25c' },
    npc_blue: { body: '#d8e8f8', mid: '#5878a0', dark: '#14243a', accent: '#7fb6ff', cockpit: '#c8f0ff', glow: '#7fb6ff' },
  };

  /* ------------------------------ ship builders ------------------------- */
  function engines(b, p, list) {
    for (const e of list) {
      cylZ(b, e[0], e[1], e[2] - 0.24, e[2], e[3], e[3] * 1.18, 10, p.dark, 0, false, false);
      cylZ(b, e[0], e[1], e[2] - 0.06, e[2] + 0.015, e[3] * 0.82, e[3] * 0.7, 10, p.glow, 0.85, false, true, p.glow);
    }
  }
  function cockpit(b, p, x, y, z, w, h, l) {
    // frame-less canopy with layered glass facets and a dark rim
    b.box(x, y, z, w * 1.06, h * 0.62, l * 1.04, p.dark, 0);
    b.box(x, y + h * 0.1, z, w, h, l, p.cockpit, 0.85);
    b.box(x, y + h * 0.62, z + l * 0.1, w * 0.55, h * 0.35, l * 0.5, shade(p.cockpit, 0.7), 0.55);
    b.box(x, y - h * 0.05, z - l * 0.46, w * 0.5, h * 0.28, l * 0.16, shade(p.cockpit, 1.08), 1.05);
    for (const s of [-1, 1]) b.box(x + s * w * 0.56, y + h * 0.2, z, w * 0.07, h * 0.95, l * 0.86, p.mid, 0);
  }
  // Mk-III detail helpers: every ship gets layered plating, vents, barrels and running lights
  function symPair(b, fn) { for (const s of [-1, 1]) fn(s); }
  function barrel(b, p, x, y, z0, z1, r, col) {
    cylZ(b, x, y, z0, z1, r, r, 8, col || p.dark, 0, true, true, shade(col || p.dark, 0.8));
    cylZ(b, x, y, z0 + 0.06, z0 + 0.11, r * 1.18, r * 1.18, 8, col || p.dark, 0, false, false);
    cylZ(b, x, y, z1 - 0.015, z1 + 0.005, r * 0.72, r * 0.6, 8, p.glow, 0.95, false, true, p.glow);
  }
  function vents(b, p, x, y, z, n, dx, col) {
    for (let i = 0; i < n; i++) b.box(x + i * dx, y, z, Math.abs(dx) * 0.55, 0.02, 0.11, col || p.dark, 0);
  }
  function strip(b, p, x, y, z, sx, sz, em) { b.box(x, y, z, sx, 0.016, sz, p.accent, em == null ? 0.35 : em); }
  function antenna(b, p, x, y0, y1, z) {
    cylZ(b, x, y0, z, z + 0.005, 0.014, 0.008, 6, p.dark, 0, false, true);
    b.box(x, (y0 + y1) / 2, z, 0.014, y1 - y0, 0.014, p.dark, 0);
    b.box(x, y1, z, 0.035, 0.035, 0.035, p.glow, 1.0);
  }
  function pod(b, p, x, y, z, sx, sy, sz, glow) {
    b.box(x, y, z, sx, sy, sz, p.dark, 0);
    b.box(x, y, z - sz * 0.5 - 0.02, sx * 0.72, sy * 0.72, 0.06, p.mid, 0);
    b.box(x, y + sy * 0.52, z, sx * 0.5, 0.018, sz * 0.6, p.accent, 0.3);
    if (glow) b.box(x, y, z + sz * 0.5 + 0.01, sx * 0.5, sy * 0.5, 0.02, p.glow, glow);
  }

  function buildPhoenix(b) {
    const p = PAL.phoenix;
    loft(b, [
      { z: -1.16, w: 0.012, h: 0.012, y: 0.005 }, { z: -0.92, w: 0.06, h: 0.04, y: 0.02 }, { z: -0.68, w: 0.12, h: 0.07, y: 0.03 },
      { z: -0.44, w: 0.17, h: 0.115, y: 0.038 }, { z: -0.2, w: 0.19, h: 0.14, y: 0.04 },
      { z: 0.12, w: 0.21, h: 0.145, y: 0.04 }, { z: 0.36, w: 0.22, h: 0.13, y: 0.03 },
      { z: 0.62, w: 0.2, h: 0.115, y: 0.025 }, { z: 0.82, w: 0.17, h: 0.1, y: 0.02 }, { z: 0.98, w: 0.14, h: 0.08, y: 0.01 },
    ], p.body, p.mid, p.dark);
    for (const s of [-1, 1]) {
      // main wing + outer accent tip
      plateXZ(b, [[0.13 * s, -0.18], [0.93 * s, 0.2], [0.8 * s, 0.58], [0.18 * s, 0.44]], 0.055, -0.02, p.mid, p.dark, p.body);
      plateXZ(b, [[0.76 * s, 0.22], [0.93 * s, 0.2], [0.8 * s, 0.58], [0.68 * s, 0.49]], 0.06, 0.05, p.accent, p.accent, p.accent, 0.25);
      // layered upper wing plates / leading-edge canard
      plateXZ(b, [[0.3 * s, 0.0], [0.62 * s, 0.16], [0.55 * s, 0.4], [0.26 * s, 0.3]], 0.07, 0.052, shade(p.body, 0.92), p.dark, p.body);
      plateXZ(b, [[0.1 * s, -0.64], [0.42 * s, -0.42], [0.35 * s, -0.22], [0.12 * s, -0.34]], 0.05, 0.01, p.mid, p.dark, p.body);
      // canard stripe, wing panel lines
      strip(b, p, 0.33 * s, 0.055, 0.26, 0.34, 0.035, 0.15);
      strip(b, p, 0.5 * s, 0.072, 0.36, 0.42, 0.042, 0.38);
      strip(b, p, 0.17 * s, 0.062, -0.42, 0.22, 0.03, 0.25);
      // wingtip rail cannons with glow muzzle
      barrel(b, p, 0.88 * s, 0.075, -0.36, 0.34, 0.032, p.dark);
      // intake scoops
      b.box(0.31 * s, 0.075, -0.1, 0.15, 0.09, 0.34, p.dark, 0);
      b.box(0.31 * s, 0.122, -0.2, 0.11, 0.02, 0.1, p.accent, 0.3);
      b.box(0.36 * s, 0.08, -0.29, 0.06, 0.05, 0.02, p.glow, 0.9);
      // under-wing missile pylon
      pod(b, p, 0.42 * s, -0.045, 0.22, 0.1, 0.075, 0.42, 0.35);
      // twin tail fins (inner tall + outer canted)
      plateYZ(b, [[0.08, 0.4], [0.3, 0.78], [0.09, 0.88]], 0.17 * s, 0.2 * s, p.mid, p.dark, p.accent, 0.1);
      plateYZ(b, [[0.2, 0.74], [0.46, 1.04], [0.22, 1.09]], 0.25 * s, 0.275 * s, p.body, p.dark, p.accent);
      plateYZ(b, [[0.28, 0.82], [0.4, 1.0], [0.3, 1.02]], 0.27 * s, 0.283 * s, p.accent, p.accent, p.accent, 0.4);
      // engine nacelle armor
      b.box(0.14 * s, 0.02, 0.86, 0.22, 0.15, 0.26, p.mid, 0);
      b.box(0.14 * s, 0.105, 0.84, 0.16, 0.02, 0.2, p.accent, 0.28);
      vents(b, p, 0.2 * s, 0.09, 0.55, 3, 0.045, p.dark);
    }
    // dorsal spine + cockpit + nose sensor
    b.box(0, 0.2, 0.16, 0.075, 0.035, 1.02, p.mid, 0);
    b.box(0, 0.225, 0.2, 0.05, 0.014, 0.62, p.body, 0.1);
    for (let i = 0; i < 4; i++) b.box(0, 0.232, 0.0 + i * 0.14, 0.03, 0.012, 0.06, p.glow, 0.45);
    cockpit(b, p, 0, 0.175, -0.33, 0.13, 0.06, 0.42);
    b.box(0, 0.1, -1.02, 0.045, 0.05, 0.2, p.mid, 0);
    b.box(0, 0.1, -1.13, 0.03, 0.03, 0.05, p.glow, 1.0);
    engines(b, p, [[-0.13, 0.02, 1.0, 0.085], [0.13, 0.02, 1.0, 0.085]]);
    for (let i = 0; i < 5; i++) b.box(0, -0.085, -0.35 + i * 0.24, 0.16, 0.02, 0.12, p.dark, 0);
  }
  function buildKestrel(b, p) {
    p = p || PAL.kestrel;
    loft(b, [
      { z: -1.2, w: 0.012, h: 0.012, y: 0 }, { z: -0.9, w: 0.055, h: 0.03, y: 0.012 }, { z: -0.62, w: 0.09, h: 0.05, y: 0.02 },
      { z: -0.32, w: 0.13, h: 0.09, y: 0.028 }, { z: -0.1, w: 0.155, h: 0.115, y: 0.03 },
      { z: 0.22, w: 0.175, h: 0.115, y: 0.025 }, { z: 0.5, w: 0.18, h: 0.1, y: 0.02 },
      { z: 0.76, w: 0.15, h: 0.09, y: 0.015 }, { z: 0.95, w: 0.12, h: 0.08, y: 0.01 },
    ], p.body, p.mid, p.dark);
    for (const s of [-1, 1]) {
      // forward-swept blades with layered inner blade
      plateXZ(b, [[0.1 * s, -0.55], [0.98 * s, -0.78], [0.88 * s, -0.36], [0.32 * s, 0.32], [0.16 * s, 0.36]], 0.045, -0.015, p.mid, p.dark, p.body);
      plateXZ(b, [[0.72 * s, -0.68], [0.98 * s, -0.78], [0.9 * s, -0.48], [0.72 * s, -0.5]], 0.05, 0.04, p.accent, p.accent, p.accent, 0.3);
      plateXZ(b, [[0.34 * s, -0.38], [0.7 * s, -0.5], [0.66 * s, -0.22], [0.4 * s, 0.1]], 0.062, 0.042, shade(p.body, 0.9), p.dark, p.body);
      plateXZ(b, [[0.24 * s, 0.06], [0.72 * s, 0.24], [0.84 * s, 0.5], [0.32 * s, 0.4]], 0.03, -0.01, p.mid, p.dark, p.accent, 0.15);
      strip(b, p, 0.5 * s, 0.057, 0.18, 0.4, 0.035, 0.3);
      strip(b, p, 0.6 * s, 0.052, -0.38, 0.28, 0.03, 0.4);
      plateYZ(b, [[0.06, 0.4], [0.26, 0.82], [0.07, 0.92]], 0.14 * s, 0.17 * s, p.mid, p.dark, p.body);
      plateYZ(b, [[0.18, 0.72], [0.42, 1.02], [0.2, 1.06]], 0.24 * s, 0.265 * s, p.mid, p.dark, p.accent);
      b.box(0.45 * s, 0.05, 0.35, 0.5, 0.012, 0.04, p.accent, 0.3);
      // blade tip rail guns
      barrel(b, p, 0.94 * s, 0.04, -0.78, -0.25, 0.026, p.dark);
      b.box(0.44 * s, 0.06, 0.04, 0.1, 0.07, 0.42, p.dark, 0);
      b.box(0.44 * s, 0.1, -0.1, 0.07, 0.015, 0.18, p.glow, 0.65);
      pod(b, p, 0.4 * s, -0.035, 0.38, 0.08, 0.06, 0.34, 0.3);
      b.box(0.11 * s, 0.02, 0.86, 0.2, 0.14, 0.22, p.mid, 0);
    }
    cockpit(b, p, 0, 0.14, -0.38, 0.1, 0.05, 0.44);
    b.box(0, 0.19, 0.1, 0.055, 0.03, 0.72, p.mid, 0);
    b.box(0, 0.09, -1.06, 0.035, 0.035, 0.18, p.mid, 0);
    b.box(0, 0.09, -1.16, 0.024, 0.024, 0.04, p.glow, 1.0);
    for (let i = 0; i < 3; i++) b.box(0, 0.208, 0.0 + i * 0.16, 0.028, 0.01, 0.06, p.glow, 0.5);
    engines(b, p, [[-0.11, 0.02, 0.97, 0.075], [0.11, 0.02, 0.97, 0.075]]);
  }
  function buildAnvil(b, p) {
    p = p || PAL.anvil;
    loft(b, [
      { z: -1.06, w: 0.34, h: 0.08, y: 0 }, { z: -0.88, w: 0.44, h: 0.13, y: 0.01 }, { z: -0.72, w: 0.5, h: 0.19, y: 0.02 },
      { z: -0.2, w: 0.54, h: 0.22, y: 0.025 }, { z: 0.25, w: 0.56, h: 0.23, y: 0.03 }, { z: 0.56, w: 0.54, h: 0.22, y: 0.025 },
      { z: 0.84, w: 0.5, h: 0.2, y: 0.02 }, { z: 1.0, w: 0.46, h: 0.17, y: 0.02 },
    ], p.body, p.mid, p.dark);
    b.box(0, 0.255, -0.18, 0.72, 0.1, 0.7, shade(p.mid, 0.85), 0);
    b.box(0, 0.31, -0.16, 0.2, 0.05, 0.36, p.cockpit, 0.8);
    // top deck armor + turret + sensor mast
    b.box(0, 0.34, 0.26, 0.86, 0.035, 0.6, p.body, 0.05);
    b.box(0, 0.365, 0.34, 0.42, 0.03, 0.3, p.mid, 0);
    cylZ(b, 0, 0.38, 0.34, 0.42, 0.09, 0.07, 10, p.dark, 0, true, true);
    barrel(b, p, 0, 0.39, -0.9, 0.12, 0.032, p.dark);
    antenna(b, p, -0.34, 0.36, 0.72, 0.6);
    antenna(b, p, 0.34, 0.36, 0.62, 0.52);
    for (let i = 0; i < 4; i++) b.box(0, 0.3, 0.06 + i * 0.14, 0.3, 0.014, 0.07, p.dark, 0);
    strip(b, p, 0, 0.36, -0.52, 0.52, 0.05, 0.35);
    for (const s of [-1, 1]) {
      // heavy side pods with layered armor and hazard vents
      b.box(0.74 * s, 0.02, 0.24, 0.34, 0.34, 1.1, p.mid, 0);
      b.box(0.76 * s, 0.2, 0.24, 0.28, 0.05, 0.86, shade(p.body, 0.92), 0.05);
      b.box(0.78 * s, 0.12, -0.06, 0.24, 0.1, 0.46, p.accent, 0.3);
      b.box(0.86 * s, 0.02, 0.68, 0.2, 0.24, 0.32, p.dark, 0);
      b.box(0.74 * s, -0.16, 0.24, 0.24, 0.03, 0.8, p.dark, 0);
      for (let i = 0; i < 4; i++) b.box(0.93 * s, 0.08, 0.0 + i * 0.16, 0.02, 0.1, 0.08, p.dark, 0);
      // twin bow cannons (now true cylinders + muzzle brake)
      b.box(0.3 * s, 0.19, -0.78, 0.12, 0.12, 0.38, p.dark, 0);
      barrel(b, p, 0.3 * s, 0.19, -1.24, -0.86, 0.044, p.dark);
      b.box(0.3 * s, 0.19, -1.13, 0.17, 0.17, 0.08, p.accent, 0.5);
      b.box(0.3 * s, 0.255, -0.8, 0.09, 0.02, 0.3, p.accent, 0.25);
      plateYZ(b, [[0.08, 0.5], [0.32, 0.86], [0.1, 0.94]], 0.3 * s, 0.35 * s, p.mid, p.dark, p.body);
      plateYZ(b, [[0.12, 0.54], [0.26, 0.8], [0.14, 0.86]], 0.345 * s, 0.36 * s, p.accent, p.accent, p.accent, 0.3);
      pod(b, p, 0.88 * s, -0.05, 0.24, 0.16, 0.12, 0.5, 0.35);
    }
    engines(b, p, [[-0.74, 0.02, 0.9, 0.15], [0.74, 0.02, 0.9, 0.15], [0, 0.02, 1.05, 0.16]]);
  }
  function buildWraith(b) {
    const p = PAL.wraith;
    loft(b, [
      { z: -1.26, w: 0.012, h: 0.012, y: 0 }, { z: -0.94, w: 0.055, h: 0.032, y: 0.01 }, { z: -0.62, w: 0.1, h: 0.055, y: 0.02 },
      { z: -0.36, w: 0.15, h: 0.09, y: 0.028 }, { z: -0.1, w: 0.19, h: 0.12, y: 0.03 }, { z: 0.2, w: 0.22, h: 0.12, y: 0.025 },
      { z: 0.52, w: 0.23, h: 0.11, y: 0.02 }, { z: 0.78, w: 0.2, h: 0.1, y: 0.015 }, { z: 0.98, w: 0.18, h: 0.09, y: 0.01 },
    ], p.body, p.mid, p.dark);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.12 * s, -0.36], [1.0 * s, 0.34], [0.86 * s, 0.78], [0.16 * s, 0.52]], 0.04, -0.02, p.mid, p.dark, p.body);
      plateXZ(b, [[0.2 * s, -0.46], [0.72 * s, -0.14], [0.96 * s, 0.32], [0.3 * s, 0.02]], 0.05, 0.03, shade(p.body, 0.75), p.dark, p.accent, 0.12);
      plateXZ(b, [[0.78 * s, 0.38], [1.0 * s, 0.34], [0.86 * s, 0.78], [0.7 * s, 0.7]], 0.06, 0.04, p.accent, p.accent, p.accent, 0.6);
      // layered upper blade + jagged trailing blade
      plateXZ(b, [[0.46 * s, -0.02], [0.84 * s, 0.2], [0.8 * s, 0.56], [0.5 * s, 0.4]], 0.065, 0.045, shade(p.body, 0.82), p.dark, p.accent, 0.2);
      plateXZ(b, [[0.5 * s, 0.6], [0.9 * s, 0.88], [0.66 * s, 0.94], [0.3 * s, 0.74]], 0.035, -0.005, p.mid, p.dark, p.accent, 0.3);
      strip(b, p, 0.56 * s, 0.06, 0.34, 0.44, 0.035, 0.55);
      strip(b, p, 0.58 * s, 0.055, -0.16, 0.3, 0.03, 0.35);
      plateYZ(b, [[0.08, 0.46], [0.26, 0.86], [0.08, 0.94]], 0.16 * s, 0.2 * s, p.mid, p.dark, p.accent);
      plateYZ(b, [[0.22, 0.76], [0.52, 1.1], [0.24, 1.14]], 0.27 * s, 0.3 * s, p.mid, p.dark, p.accent, 0.2);
      b.box(0.48 * s, 0.06, 0.42, 0.36, 0.02, 0.045, p.accent, 0.7);
      // blade emitters
      barrel(b, p, 0.92 * s, 0.04, -0.12, 0.46, 0.024, p.dark);
      pod(b, p, 0.42 * s, -0.02, 0.74, 0.09, 0.07, 0.34, 0.45);
      b.box(0.2 * s, 0.08, -0.3, 0.1, 0.06, 0.28, p.dark, 0);
      b.box(0.2 * s, 0.115, -0.4, 0.06, 0.015, 0.08, p.glow, 0.8);
    }
    cockpit(b, p, 0, 0.145, -0.42, 0.1, 0.05, 0.42);
    b.box(0, 0.2, 0.16, 0.06, 0.035, 0.88, p.mid, 0);
    for (let i = 0; i < 4; i++) b.box(0, 0.222, -0.08 + i * 0.14, 0.032, 0.012, 0.06, p.accent, 0.55);
    engines(b, p, [[-0.14, 0.02, 1.0, 0.07], [0.14, 0.02, 1.0, 0.07], [-0.42, 0.02, 0.78, 0.05], [0.42, 0.02, 0.78, 0.05]]);
  }
  function buildAegis(b, p) {
    p = p || PAL.aegis;
    // central hull
    loft(b, [
      { z: -1.1, w: 0.1, h: 0.08, y: 0.035 }, { z: -0.8, w: 0.2, h: 0.13, y: 0.04 }, { z: -0.5, w: 0.3, h: 0.2, y: 0.05 },
      { z: -0.05, w: 0.35, h: 0.23, y: 0.045 }, { z: 0.4, w: 0.36, h: 0.24, y: 0.04 }, { z: 0.7, w: 0.34, h: 0.21, y: 0.03 },
      { z: 0.95, w: 0.3, h: 0.18, y: 0.02 }, { z: 1.04, w: 0.26, h: 0.15, y: 0.02 },
    ], p.body, p.mid, p.dark);
    // bridge tower, mast, command windows
    b.box(0, 0.31, -0.22, 0.28, 0.09, 0.5, p.cockpit, 0.8);
    b.box(0, 0.37, 0.16, 0.36, 0.1, 0.52, shade(p.mid, 0.9), 0);
    b.box(0, 0.44, 0.08, 0.24, 0.045, 0.3, p.body, 0.05);
    for (let i = -2; i <= 2; i++) b.box(i * 0.055, 0.415, -0.02, 0.03, 0.03, 0.02, p.glow, 0.85);
    b.box(0, 0.47, 0.2, 0.08, 0.07, 0.16, p.dark, 0);
    antenna(b, p, -0.16, 0.4, 0.96, 0.2);
    antenna(b, p, 0.16, 0.4, 0.82, 0.16);
    strip(b, p, 0, 0.285, -0.56, 0.36, 0.06, 0.35);
    strip(b, p, 0, 0.27, 0.44, 0.44, 0.05, 0.3);
    for (const s of [-1, 1]) {
      // twin side hulls (more sections)
      loft(b, [
        { z: -0.84, w: 0.03, h: 0.05, y: 0.0 }, { z: -0.58, w: 0.15, h: 0.13, y: 0.0 }, { z: -0.35, w: 0.2, h: 0.17, y: 0.0 },
        { z: 0.06, w: 0.23, h: 0.19, y: 0.0 }, { z: 0.45, w: 0.24, h: 0.19, y: 0.0 }, { z: 0.72, w: 0.21, h: 0.17, y: 0.0 },
        { z: 0.92, w: 0.18, h: 0.14, y: 0.0 }, { z: 1.0, w: 0.15, h: 0.11, y: 0.0 },
      ], p.body, p.mid, p.dark);
      // bridge wing connectors + layered armor
      b.box(0.5 * s, 0.06, 0.1, 0.5, 0.12, 0.56, p.mid, 0);
      b.box(0.52 * s, 0.13, 0.12, 0.34, 0.025, 0.32, p.accent, 0.25);
      b.box(0.52 * s, 0.15, 0.12, 0.24, 0.02, 0.2, shade(p.body, 0.95), 0.05);
      // missile cells
      for (let i = 0; i < 3; i++) b.box(0.58 * s, 0.19, 0.22 + i * 0.1, 0.09, 0.025, 0.07, p.dark, 0);
      // bow rail cannons
      b.box(0.52 * s, 0.02, -0.7, 0.11, 0.11, 0.44, p.dark, 0);
      barrel(b, p, 0.52 * s, 0.02, -1.34, -0.86, 0.036, p.dark);
      b.box(0.52 * s, 0.02, -1.22, 0.1, 0.1, 0.1, p.glow, 0.8);
      b.box(0.78 * s, 0.06, 0.72, 0.16, 0.12, 0.28, p.dark, 0);
      // side portholes
      for (let i = 0; i < 5; i++) b.box(0.77 * s, 0.08, -0.2 + i * 0.16, 0.02, 0.035, 0.06, p.glow, 0.55);
      plateYZ(b, [[0.1, 0.25], [0.36, 0.62], [0.12, 0.72]], 0.28 * s, 0.32 * s, p.mid, p.dark, p.accent);
      plateYZ(b, [[0.14, 0.34], [0.32, 0.68], [0.3, 0.8], [0.12, 0.82]], 0.4 * s, 0.44 * s, p.mid, p.dark, p.accent, 0.15);
    }
    engines(b, p, [[-0.52, 0.02, 0.96, 0.12], [0.52, 0.02, 0.96, 0.12], [0, 0.02, 1.06, 0.14]]);
  }
  function buildEternal(b) {
    const p = PAL.eternal;
    loft(b, [
      { z: -1.26, w: 0.015, h: 0.015, y: 0.02 }, { z: -0.94, w: 0.07, h: 0.05, y: 0.03 }, { z: -0.68, w: 0.13, h: 0.09, y: 0.04 },
      { z: -0.4, w: 0.2, h: 0.14, y: 0.045 }, { z: -0.1, w: 0.24, h: 0.17, y: 0.05 }, { z: 0.2, w: 0.27, h: 0.17, y: 0.04 },
      { z: 0.52, w: 0.26, h: 0.15, y: 0.03 }, { z: 0.8, w: 0.24, h: 0.13, y: 0.025 }, { z: 1.02, w: 0.2, h: 0.1, y: 0.02 },
    ], p.body, p.mid, p.dark);
    b.box(0, 0.17, 0.12, 0.08, 0.03, 1.6, p.accent, 0.2);
    b.box(0, 0.225, -0.28, 0.11, 0.05, 0.42, p.cockpit, 0.9);
    // halo ring segments above the hull
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.14 * s, -0.28], [1.02 * s, 0.14], [0.9 * s, 0.72], [0.22 * s, 0.55]], 0.06, -0.025, p.body, p.mid, p.dark);
      plateXZ(b, [[0.24 * s, -0.52], [0.82 * s, -0.26], [1.02 * s, 0.14], [0.4 * s, 0.02]], 0.075, 0.03, p.accent, shade(p.accent, 0.7), p.accent, 0.25);
      plateXZ(b, [[0.8 * s, 0.3], [1.02 * s, 0.14], [0.9 * s, 0.72], [0.72 * s, 0.62]], 0.08, 0.05, p.accent, p.accent, p.accent, 0.45);
      plateXZ(b, [[0.34 * s, 0.06], [0.72 * s, 0.16], [0.68 * s, 0.52], [0.42 * s, 0.42]], 0.095, 0.07, shade(p.body, 0.94), p.mid, p.accent, 0.2);
      plateYZ(b, [[0.08, 0.38], [0.38, 0.88], [0.1, 0.96]], 0.19 * s, 0.23 * s, p.body, p.mid, p.accent);
      plateYZ(b, [[0.08, 0.5], [0.2, 0.78], [0.09, 0.84]], 0.62 * s, 0.65 * s, p.mid, p.dark, p.accent);
      plateYZ(b, [[0.3, 0.8], [0.6, 1.12], [0.32, 1.16]], 0.3 * s, 0.34 * s, p.body, p.mid, p.accent, 0.3);
      b.box(0.5 * s, 0.085, 0.36, 0.44, 0.02, 0.06, p.cockpit, 0.8);
      strip(b, p, 0.56 * s, 0.1, 0.32, 0.42, 0.035, 0.5);
      strip(b, p, 0.5 * s, 0.08, -0.14, 0.3, 0.03, 0.3);
      barrel(b, p, 0.94 * s, 0.06, -0.16, 0.42, 0.026, p.dark);
      // golden wing emitters
      for (let i = 0; i < 3; i++) b.box(0.66 * s + i * 0.08 * s, 0.092, 0.38 - i * 0.08, 0.04, 0.016, 0.1, p.glow, 0.75);
      pod(b, p, 0.5 * s, -0.03, 0.76, 0.09, 0.07, 0.32, 0.4);
    }
    b.box(0, 0.235, 0.02, 0.03, 0.018, 0.24, p.glow, 0.85);
    b.box(0, 0.24, 0.66, 0.05, 0.03, 0.36, p.mid, 0);
    antenna(b, p, 0, 0.2, 0.52, -0.74);
    engines(b, p, [[-0.15, 0.02, 1.04, 0.08], [0.15, 0.02, 1.04, 0.08], [0, 0.02, 1.1, 0.09], [-0.62, 0.02, 0.86, 0.07], [0.62, 0.02, 0.86, 0.07]]);
  }

  function buildVoidScout(b) {
    const p = PAL.void;
    loft(b, [
      { z: -1.08, w: 0.012, h: 0.012, y: 0 }, { z: -0.72, w: 0.07, h: 0.045, y: 0.01 }, { z: -0.45, w: 0.16, h: 0.09, y: 0.02 },
      { z: -0.15, w: 0.25, h: 0.135, y: 0.025 }, { z: 0.1, w: 0.3, h: 0.15, y: 0.02 }, { z: 0.38, w: 0.26, h: 0.13, y: 0.015 },
      { z: 0.62, w: 0.22, h: 0.11, y: 0.01 }, { z: 0.92, w: 0.14, h: 0.07, y: 0 },
    ], p.body, p.mid, p.dark);
    octa(b, 0, 0.02, -0.16, 0.12, 0.12, 0.32, p.core, 1.1);
    octa(b, 0, 0.02, 0.36, 0.06, 0.08, 0.18, p.glow, 0.9);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.2 * s, -0.1], [0.98 * s, 0.42], [0.66 * s, 0.56], [0.24 * s, 0.3]], 0.04, -0.03, p.accent, p.dark, p.mid, 0.35);
      plateXZ(b, [[0.28 * s, 0.2], [0.7 * s, 0.44], [0.56 * s, 0.74], [0.28 * s, 0.56]], 0.02, -0.02, p.dark, p.mid, p.accent, 0.2);
      plateXZ(b, [[0.5 * s, 0.16], [0.86 * s, 0.42], [0.66 * s, 0.6], [0.46 * s, 0.4]], 0.055, 0.03, p.dark, p.mid, p.accent, 0.45);
      // void shard spikes along wings
      plateYZ(b, [[0.05, 0.35], [0.32, 0.66], [0.06, 0.74]], 0.56 * s, 0.6 * s, p.mid, p.dark, p.accent, 0.3);
      plateYZ(b, [[0.12, 0.5], [0.6, 0.94], [0.14, 0.92]], 0.7 * s, 0.735 * s, p.dark, p.mid, p.accent, 0.4);
      for (let i = 0; i < 3; i++) b.box((0.34 + i * 0.12) * s, 0.052, 0.16 + i * 0.1, 0.05, 0.02, 0.05, p.glow, 0.65);
      b.box(0.2 * s, 0.03, 0.72, 0.08, 0.08, 0.2, p.dark, 0);
    }
    engines(b, p, [[0, 0.01, 0.94, 0.09], [-0.44, 0.01, 0.56, 0.06], [0.44, 0.01, 0.56, 0.06]]);
  }
  function buildVoidStinger(b) {
    const p = PAL.void;
    loft(b, [
      { z: -1.2, w: 0.01, h: 0.01, y: 0 }, { z: -0.82, w: 0.06, h: 0.04, y: 0.01 }, { z: -0.5, w: 0.12, h: 0.08, y: 0.02 },
      { z: -0.2, w: 0.17, h: 0.1, y: 0.022 }, { z: 0.1, w: 0.2, h: 0.12, y: 0.02 }, { z: 0.42, w: 0.18, h: 0.1, y: 0.015 },
      { z: 0.7, w: 0.16, h: 0.09, y: 0.01 }, { z: 0.96, w: 0.11, h: 0.07, y: 0 },
    ], p.body, p.mid, p.dark);
    octa(b, 0, 0.03, -0.2, 0.08, 0.1, 0.26, p.core, 1.1);
    octa(b, 0, 0.03, 0.14, 0.05, 0.07, 0.16, p.glow, 0.95);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.1 * s, -0.5], [0.66 * s, -0.92], [0.86 * s, 0.1], [0.3 * s, 0.44], [0.14 * s, 0.3]], 0.035, -0.025, p.mid, p.dark, p.accent, 0.22);
      plateXZ(b, [[0.68 * s, -0.88], [0.78 * s, -0.74], [0.86 * s, 0.06], [0.74 * s, 0.02]], 0.045, 0.03, p.accent, p.accent, p.accent, 0.5);
      plateXZ(b, [[0.34 * s, -0.56], [0.62 * s, -0.7], [0.72 * s, -0.1], [0.46 * s, 0.12]], 0.055, 0.032, p.dark, p.mid, p.accent, 0.35);
      plateYZ(b, [[0.06, 0.42], [0.24, 0.76], [0.07, 0.84]], 0.16 * s, 0.19 * s, p.mid, p.dark, p.accent, 0.2);
      plateYZ(b, [[0.1, 0.5], [0.42, 0.9], [0.12, 0.88]], 0.34 * s, 0.37 * s, p.dark, p.mid, p.accent, 0.4);
      for (let i = 0; i < 3; i++) b.box((0.32 + i * 0.1) * s, 0.05, -0.32 + i * 0.2, 0.04, 0.018, 0.06, p.glow, 0.7);
      barrel(b, p, 0.8 * s, 0.03, -0.5, 0.18, 0.02, p.dark);
    }
    engines(b, p, [[0, 0.01, 0.98, 0.08], [-0.17, 0.01, 0.9, 0.055], [0.17, 0.01, 0.9, 0.055]]);
  }
  function buildVoidWeaver(b) {
    const p = PAL.void_dk;
    loft(b, [
      { z: -0.5, w: 0.12, h: 0.1, y: 0.02 }, { z: -0.3, w: 0.2, h: 0.16, y: 0.02 }, { z: -0.05, w: 0.36, h: 0.19, y: 0.02 },
      { z: 0.2, w: 0.5, h: 0.2, y: 0.02 }, { z: 0.46, w: 0.46, h: 0.18, y: 0.015 }, { z: 0.7, w: 0.36, h: 0.14, y: 0.01 }, { z: 0.82, w: 0.28, h: 0.1, y: 0.01 },
    ], p.body, p.mid, p.dark);
    octa(b, 0, 0.06, 0.04, 0.2, 0.16, 0.42, p.core, 1.0);
    // floating spine shards
    for (let i = 0; i < 4; i++) octa(b, 0, 0.26 + (i % 2) * 0.06, -0.24 + i * 0.18, 0.04, 0.12, 0.07, p.glow, 0.85);
    for (const s of [-1, 1]) {
      // side pods with glowing cores
      sphere(b, 1.02 * s, 0.02, 0.06, 0.2, 0.15, 0.3, p.mid, 0.05, 10, 6);
      sphere(b, 1.02 * s, 0.02, 0.06, 0.1, 0.1, 0.16, p.glow, 1.15, 8, 4);
      sphere(b, 1.02 * s, 0.02, 0.06, 0.21, 0.16, 0.31, p.accent, 0.15, 10, 6);
      plateXZ(b, [[0.38 * s, -0.14], [1.1 * s, -0.52], [1.02 * s, 0.5], [0.4 * s, 0.46]], 0.05, -0.04, p.mid, p.dark, p.accent, 0.25);
      plateXZ(b, [[0.56 * s, -0.28], [1.06 * s, -0.5], [1.02 * s, 0.1], [0.62 * s, 0.16]], 0.065, 0.04, p.dark, p.mid, p.accent, 0.4);
      plateYZ(b, [[0.05, 0.35], [0.26, 0.62], [0.06, 0.75]], 0.42 * s, 0.46 * s, p.mid, p.dark, p.accent, 0.25);
      plateYZ(b, [[0.14, 0.56], [0.5, 0.98], [0.16, 0.94]], 0.72 * s, 0.75 * s, p.dark, p.mid, p.accent, 0.45);
      plateXZ(b, [[0.7 * s, 0.2], [1.12 * s, 0.16], [0.98 * s, 0.6], [0.68 * s, 0.5]], 0.03, -0.02, p.dark, p.mid, p.accent, 0.25);
      for (let i = 0; i < 4; i++) b.box((0.58 + i * 0.1) * s, 0.072, -0.26 + i * 0.12, 0.045, 0.018, 0.05, p.glow, 0.7);
      b.box(0.9 * s, 0.02, 0.64, 0.14, 0.12, 0.24, p.dark, 0);
    }
    engines(b, p, [[0, 0.01, 0.76, 0.1], [-0.62, 0.01, 0.58, 0.08], [0.62, 0.01, 0.58, 0.08]]);
  }
  function buildVoidWarden(b) {
    const p = PAL.void_dk;
    loft(b, [
      { z: -1.04, w: 0.2, h: 0.12, y: 0.02 }, { z: -0.72, w: 0.38, h: 0.22, y: 0.025 }, { z: -0.3, w: 0.5, h: 0.28, y: 0.03 },
      { z: 0.06, w: 0.55, h: 0.3, y: 0.025 }, { z: 0.36, w: 0.56, h: 0.3, y: 0.02 }, { z: 0.66, w: 0.5, h: 0.26, y: 0.015 },
      { z: 0.9, w: 0.44, h: 0.22, y: 0.01 }, { z: 1.02, w: 0.36, h: 0.16, y: 0.01 },
    ], p.body, p.mid, p.dark);
    sphere(b, 0, 0.05, 0.0, 0.22, 0.22, 0.38, p.glow, 1.1, 12, 7);
    sphere(b, 0, 0.05, 0.0, 0.11, 0.12, 0.2, '#2a0410', 0.2, 8, 4);
    // broken halo ring above hull
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; b.box(Math.cos(a) * 0.36, 0.36, Math.sin(a) * 0.36 - 0.06, 0.12, 0.03, 0.07, p.accent, 0.55); }
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.3 * s, -0.55], [1.02 * s, -0.62], [1.14 * s, 0.08], [0.94 * s, 0.66], [0.42 * s, 0.56]], 0.08, -0.07, p.mid, p.dark, p.accent, 0.22);
      plateXZ(b, [[0.82 * s, -0.36], [1.06 * s, -0.5], [1.12 * s, 0.06], [0.92 * s, 0.22]], 0.1, 0.07, p.accent, p.accent, p.accent, 0.45);
      plateXZ(b, [[0.46 * s, -0.36], [0.86 * s, -0.44], [0.98 * s, 0.08], [0.5 * s, 0.24]], 0.1, 0.07, p.dark, p.mid, p.accent, 0.35);
      plateYZ(b, [[0.06, 0.35], [0.34, 0.78], [0.08, 0.86]], 0.5 * s, 0.55 * s, p.mid, p.dark, p.accent, 0.25);
      plateYZ(b, [[0.14, 0.5], [0.52, 0.98], [0.16, 0.94]], 0.68 * s, 0.72 * s, p.dark, p.mid, p.accent, 0.4);
      // shoulder pods + turret barrels
      b.box(0.68 * s, 0.26, 0.16, 0.3, 0.16, 0.5, p.dark, 0.05);
      b.box(0.68 * s, 0.35, 0.16, 0.18, 0.04, 0.3, p.accent, 0.5);
      barrel(b, p, 0.68 * s, 0.26, -0.5, 0.06, 0.03, p.dark);
      for (let i = 0; i < 4; i++) b.box(0.68 * s, 0.255, -0.14 + i * 0.12, 0.26, 0.022, 0.05, p.dark, 0);
      b.box(1.08 * s, 0.08, 0.24, 0.1, 0.08, 0.24, p.dark, 0);
      octa(b, 1.08 * s, 0.08, 0.06, 0.05, 0.05, 0.12, p.glow, 0.95);
      for (let i = 0; i < 4; i++) b.box((0.44 + i * 0.1) * s, 0.1, -0.4 + i * 0.18, 0.045, 0.02, 0.05, p.glow, 0.7);
    }
    engines(b, p, [[0, 0.01, 0.96, 0.14], [-0.25, 0.01, 0.88, 0.1], [0.25, 0.01, 0.88, 0.1], [-0.68, 0.01, 0.78, 0.08], [0.68, 0.01, 0.78, 0.08]]);
  }
  function buildVoidSpawn(b) {
    const p = PAL.void;
    octa(b, 0, 0, 0, 0.34, 0.26, 0.6, p.mid, 0.05);
    octa(b, 0, 0.03, -0.05, 0.14, 0.14, 0.26, p.core, 1.3);
    octa(b, 0, 0.03, 0.3, 0.07, 0.09, 0.16, p.glow, 1.0);
    // satellite shards orbiting the core
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; octa(b, Math.cos(a) * 0.64, Math.sin(a * 2) * 0.16, 0.14 + Math.sin(a) * 0.3, 0.055, 0.075, 0.13, i % 2 ? p.accent : p.mid, 0.45); }
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.12 * s, 0.1], [0.72 * s, 0.44], [0.5 * s, 0.72], [0.1 * s, 0.5]], 0.02, -0.03, p.dark, p.mid, p.accent, 0.3);
      plateXZ(b, [[0.3 * s, 0.22], [0.62 * s, 0.4], [0.48 * s, 0.6], [0.28 * s, 0.46]], 0.04, 0.018, p.mid, p.dark, p.accent, 0.5);
      plateYZ(b, [[0.04, 0.4], [0.24, 0.64], [0.05, 0.72]], 0.22 * s, 0.25 * s, p.mid, p.dark, p.accent, 0.3);
      plateYZ(b, [[0.1, 0.5], [0.4, 0.86], [0.12, 0.82]], 0.38 * s, 0.41 * s, p.dark, p.mid, p.accent, 0.4);
    }
    engines(b, p, [[0, 0.0, 0.62, 0.07]]);
  }
  function buildRedfangRaider(b) {
    const p = PAL.redfang;
    loft(b, [
      { z: -1.14, w: 0.012, h: 0.012, y: 0 }, { z: -0.82, w: 0.06, h: 0.035, y: 0.015 }, { z: -0.55, w: 0.13, h: 0.075, y: 0.03 },
      { z: -0.3, w: 0.18, h: 0.11, y: 0.035 }, { z: -0.05, w: 0.22, h: 0.14, y: 0.04 }, { z: 0.22, w: 0.22, h: 0.135, y: 0.03 },
      { z: 0.5, w: 0.2, h: 0.12, y: 0.02 }, { z: 0.74, w: 0.17, h: 0.1, y: 0.015 }, { z: 0.94, w: 0.15, h: 0.09, y: 0.01 },
    ], p.body, p.mid, p.dark);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.14 * s, -0.28], [0.94 * s, 0.12], [0.9 * s, 0.64], [0.24 * s, 0.5]], 0.04, -0.025, p.mid, p.dark, p.body);
      plateXZ(b, [[0.76 * s, 0.14], [0.94 * s, 0.12], [0.9 * s, 0.64], [0.72 * s, 0.52]], 0.05, 0.035, p.accent, p.accent, p.accent, 0.3);
      plateXZ(b, [[0.34 * s, -0.08], [0.68 * s, 0.08], [0.64 * s, 0.4], [0.36 * s, 0.3]], 0.058, 0.038, p.dark, p.mid, p.accent, 0.4);
      // jagged side blade + secondary teeth
      plateXZ(b, [[0.78 * s, 0.18], [1.12 * s, 0.04], [1.03 * s, 0.38], [0.84 * s, 0.5]], 0.025, -0.015, p.dark, p.mid, p.body);
      plateXZ(b, [[0.86 * s, 0.16], [1.06 * s, 0.1], [1.0 * s, 0.3], [0.88 * s, 0.28]], 0.032, 0.02, p.accent, p.accent, p.accent, 0.5);
      plateYZ(b, [[0.07, 0.42], [0.3, 0.78], [0.08, 0.86]], 0.17 * s, 0.21 * s, p.mid, p.dark, p.accent);
      plateYZ(b, [[0.18, 0.76], [0.46, 1.06], [0.2, 1.08]], 0.25 * s, 0.28 * s, p.mid, p.dark, p.accent, 0.2);
      b.box(0.46 * s, 0.062, 0.34, 0.34, 0.02, 0.05, p.accent, 0.45);
      strip(b, p, 0.5 * s, 0.064, 0.1, 0.3, 0.035, 0.3);
      barrel(b, p, 0.86 * s, 0.06, -0.3, 0.12, 0.025, p.dark);
      pod(b, p, 0.36 * s, -0.035, 0.55, 0.09, 0.07, 0.32, 0.3);
      for (let i = 0; i < 3; i++) b.box((0.24 + i * 0.08) * s, 0.07, 0.06 + i * 0.1, 0.045, 0.018, 0.05, p.accent, 0.55);
    }
    cockpit(b, p, 0, 0.16, -0.32, 0.12, 0.055, 0.4);
    b.box(0, 0.215, 0.18, 0.055, 0.03, 0.72, p.mid, 0);
    b.box(0, 0.14, -0.98, 0.04, 0.04, 0.2, p.dark, 0);
    engines(b, p, [[-0.12, 0.02, 0.96, 0.08], [0.12, 0.02, 0.96, 0.08], [-0.62, 0.02, 0.5, 0.05]]);
  }
  function buildRedfangGunship(b) {
    const p = PAL.redfang;
    loft(b, [
      { z: -1.12, w: 0.24, h: 0.1, y: 0.02 }, { z: -0.86, w: 0.36, h: 0.15, y: 0.03 }, { z: -0.62, w: 0.44, h: 0.2, y: 0.04 },
      { z: -0.16, w: 0.47, h: 0.23, y: 0.04 }, { z: 0.3, w: 0.48, h: 0.24, y: 0.04 }, { z: 0.62, w: 0.45, h: 0.22, y: 0.03 },
      { z: 0.88, w: 0.4, h: 0.2, y: 0.02 }, { z: 1.0, w: 0.34, h: 0.16, y: 0.02 },
    ], p.body, p.mid, p.dark);
    b.box(0, 0.27, -0.25, 0.56, 0.12, 0.6, shade(p.mid, 0.9), 0);
    b.box(0, 0.34, -0.22, 0.18, 0.05, 0.34, p.cockpit, 0.75);
    // dorsal missile rack + antenna
    b.box(0, 0.36, 0.3, 0.42, 0.06, 0.46, p.dark, 0);
    for (let i = 0; i < 4; i++) b.box(-0.15 + i * 0.1, 0.4, 0.3, 0.065, 0.035, 0.34, p.mid, 0);
    for (let i = 0; i < 4; i++) b.box(-0.15 + i * 0.1, 0.4, 0.12, 0.04, 0.032, 0.03, p.glow, 0.8);
    antenna(b, p, 0.28, 0.3, 0.7, 0.62);
    strip(b, p, 0, 0.25, -0.62, 0.5, 0.06, 0.35);
    for (const s of [-1, 1]) {
      b.box(0.68 * s, 0.02, 0.16, 0.34, 0.3, 1.0, p.mid, 0);
      b.box(0.68 * s, 0.2, 0.16, 0.28, 0.045, 0.84, shade(p.body, 0.85), 0.05);
      b.box(0.72 * s, 0.16, -0.02, 0.22, 0.08, 0.44, p.accent, 0.35);
      // rocket pods (6-tube front faces)
      cylZ(b, 0.84 * s, 0.14, -0.6, -0.08, 0.13, 0.13, 10, p.dark, 0, true, true, p.accent);
      for (let i = 0; i < 3; i++) cylZ(b, 0.84 * s + (i - 1) * 0.07, 0.14 + (i === 1 ? 0.06 : -0.03), -0.66, -0.58, 0.035, 0.035, 8, p.glow, 0.75, true, true);
      b.box(0.74 * s, 0.18, 0.66, 0.2, 0.2, 0.3, p.dark, 0);
      b.box(0.74 * s, 0.3, 0.66, 0.12, 0.03, 0.16, p.glow, 0.7);
      plateYZ(b, [[0.07, 0.46], [0.3, 0.86], [0.09, 0.94]], 0.26 * s, 0.31 * s, p.mid, p.dark, p.accent);
      plateYZ(b, [[0.2, 0.8], [0.5, 1.12], [0.22, 1.14]], 0.36 * s, 0.39 * s, p.mid, p.dark, p.accent, 0.2);
      // front cannons + side armor teeth
      barrel(b, p, 0.24 * s, 0.14, -1.2, -0.74, 0.036, p.dark);
      b.box(0.24 * s, 0.14, -0.94, 0.14, 0.14, 0.12, p.accent, 0.4);
      for (let i = 0; i < 4; i++) b.box(0.86 * s, 0.04, -0.32 + i * 0.16, 0.02, 0.12, 0.07, p.dark, 0);
      pod(b, p, 0.82 * s, -0.08, 0.42, 0.12, 0.1, 0.4, 0.35);
    }
    engines(b, p, [[-0.68, 0.02, 0.86, 0.13], [0.68, 0.02, 0.86, 0.13], [-0.26, 0.02, 0.98, 0.1], [0.26, 0.02, 0.98, 0.1], [0, 0.02, 1.04, 0.12]]);
  }
  function buildRedfangSniper(b) {
    const p = PAL.redfang;
    loft(b, [
      { z: -1.3, w: 0.01, h: 0.01, y: 0 }, { z: -0.96, w: 0.05, h: 0.035, y: 0.01 }, { z: -0.7, w: 0.08, h: 0.06, y: 0.02 },
      { z: -0.42, w: 0.125, h: 0.09, y: 0.026 }, { z: -0.1, w: 0.16, h: 0.11, y: 0.03 }, { z: 0.24, w: 0.185, h: 0.11, y: 0.025 },
      { z: 0.55, w: 0.19, h: 0.1, y: 0.02 }, { z: 0.8, w: 0.16, h: 0.09, y: 0.015 }, { z: 0.96, w: 0.14, h: 0.08, y: 0.01 },
    ], p.body, p.mid, p.dark);
    // long rail barrel with cooling fins and scope
    b.box(0, 0.02, -1.15, 0.06, 0.06, 0.85, p.dark, 0);
    for (let i = 0; i < 4; i++) b.box(0, 0.02, -0.86 - i * 0.14, 0.1, 0.1, 0.03, p.mid, 0);
    b.box(0, 0.02, -1.62, 0.09, 0.09, 0.08, p.accent, 0.7);
    b.box(0, 0.02, -1.7, 0.045, 0.045, 0.1, p.glow, 0.95);
    b.box(0, 0.12, -0.62, 0.09, 0.06, 0.5, p.cockpit, 0.8);
    b.box(0, 0.19, -0.24, 0.05, 0.04, 0.3, p.dark, 0);
    b.box(0, 0.21, -0.38, 0.04, 0.03, 0.05, p.glow, 0.9);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.12 * s, 0.1], [0.78 * s, 0.66], [0.62 * s, 0.9], [0.14 * s, 0.72]], 0.035, -0.025, p.mid, p.dark, p.body);
      plateXZ(b, [[0.6 * s, 0.66], [0.78 * s, 0.66], [0.66 * s, 0.9], [0.54 * s, 0.86]], 0.045, 0.03, p.accent, p.accent, p.accent, 0.35);
      plateXZ(b, [[0.26 * s, 0.2], [0.54 * s, 0.46], [0.46 * s, 0.68], [0.26 * s, 0.54]], 0.05, 0.03, p.dark, p.mid, p.accent, 0.3);
      plateYZ(b, [[0.06, 0.45], [0.26, 0.84], [0.07, 0.92]], 0.17 * s, 0.2 * s, p.mid, p.dark, p.accent);
      plateYZ(b, [[0.16, 0.78], [0.48, 1.08], [0.18, 1.1]], 0.23 * s, 0.26 * s, p.mid, p.dark, p.accent, 0.25);
      b.box(0.32 * s, 0.09, -0.4, 0.1, 0.06, 0.34, p.mid, 0);
      strip(b, p, 0.4 * s, 0.06, 0.32, 0.26, 0.03, 0.4);
      barrel(b, p, 0.66 * s, 0.03, 0.28, 0.78, 0.024, p.dark);
      pod(b, p, 0.4 * s, -0.03, 0.62, 0.08, 0.06, 0.32, 0.3);
    }
    engines(b, p, [[-0.1, 0.02, 0.96, 0.075], [0.1, 0.02, 0.96, 0.075]]);
  }
  function buildRedfangBoss(b) {
    const p = PAL.boss;
    loft(b, [
      { z: -1.0, w: 0.22, h: 0.14, y: 0.04 }, { z: -0.55, w: 0.42, h: 0.26, y: 0.06 },
      { z: 0.2, w: 0.52, h: 0.32, y: 0.05 }, { z: 0.78, w: 0.46, h: 0.26, y: 0.03 }, { z: 1.0, w: 0.36, h: 0.2, y: 0.02 },
    ], p.body, p.mid, p.dark);
    // giant axe blades
    // Mk-III: layered hull armor, core halo, secondary gun turrets
    b.box(0, 0.3, 0.12, 0.76, 0.06, 0.9, p.dark, 0);
    b.box(0, 0.35, 0.12, 0.56, 0.035, 0.7, shade(p.body, 0.9), 0.05);
    for (let i = 0; i < 5; i++) b.box(0, 0.37, -0.14 + i * 0.14, 0.36, 0.02, 0.06, p.accent, 0.45);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; b.box(Math.cos(a) * 0.62, 0.12, Math.sin(a) * 0.62 - 0.2, 0.14, 0.04, 0.08, p.dark, 0); b.box(Math.cos(a) * 0.62, 0.15, Math.sin(a) * 0.62 - 0.2, 0.07, 0.022, 0.05, p.glow, 0.75); }
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.22 * s, -0.72], [0.6 * s, -0.5], [0.64 * s, 0.1], [0.26 * s, 0.36]], 0.22, 0.14, shade(p.body, 0.92), p.dark, p.accent, 0.15);
      strip(b, p, 0.42 * s, 0.23, -0.16, 0.34, 0.05, 0.5);
      barrel(b, p, 0.62 * s, 0.3, -0.74, 0.24, 0.045, p.dark);
      b.box(0.62 * s, 0.3, 0.34, 0.2, 0.2, 0.28, p.dark, 0);
      b.box(0.62 * s, 0.3, 0.46, 0.12, 0.12, 0.06, p.glow, 0.8);
      plateYZ(b, [[0.3, 0.66], [0.78, 1.06], [0.34, 1.1]], 0.52 * s, 0.56 * s, p.mid, p.dark, p.accent, 0.3);
      plateXZ(b, [[1.12 * s, -0.76], [1.6 * s, -0.66], [1.42 * s, -0.38], [1.0 * s, -0.48]], 0.12, 0.08, p.accent, p.accent, p.accent, 0.4);
      // secondary jagged blade
      plateXZ(b, [[0.88 * s, -0.42], [1.56 * s, -0.3], [1.28 * s, 0.16], [0.86 * s, 0.22]], 0.06, -0.04, p.dark, p.mid, p.accent, 0.15);
      // side pods
      b.box(1.02 * s, 0.02, 0.44, 0.42, 0.42, 1.0, p.mid, 0);
      b.box(1.04 * s, 0.24, 0.34, 0.28, 0.1, 0.42, p.accent, 0.45);
      b.box(1.04 * s, -0.02, 0.9, 0.24, 0.26, 0.3, p.dark, 0);
      plateYZ(b, [[0.1, 0.3], [0.42, 0.78], [0.12, 0.88]], 0.42 * s, 0.48 * s, p.mid, p.dark, p.accent, 0.2);
    }
    // central axe emblem core
    plateXY(b, [[0, 0.42], [-0.3, 0.04], [-0.38, -0.34], [-0.18, -0.62], [0, -0.78], [0.18, -0.62], [0.38, -0.34], [0.3, 0.04]], -0.9, -0.98, p.accent, p.accent, p.accent, 0.45);
    octa(b, 0, 0.05, -0.5, 0.22, 0.22, 0.42, p.glow, 0.7);
    b.box(0, 0.35, -0.25, 0.3, 0.1, 0.52, p.cockpit, 0.75);
    engines(b, p, [[0, 0.02, 1.04, 0.18], [-0.42, 0.02, 0.94, 0.14], [0.42, 0.02, 0.94, 0.14], [-0.86, 0.02, 0.84, 0.11], [0.86, 0.02, 0.84, 0.11]]);
  }
  function buildCorsairElite(b) {
    const p = PAL.corsair;
    loft(b, [
      { z: -1.0, w: 0.32, h: 0.2, y: 0.03 }, { z: -0.45, w: 0.56, h: 0.34, y: 0.04 },
      { z: 0.35, w: 0.62, h: 0.38, y: 0.03 }, { z: 0.9, w: 0.5, h: 0.28, y: 0.02 }, { z: 1.04, w: 0.4, h: 0.22, y: 0.01 },
    ], p.body, p.mid, p.dark);
    // giant steel tusks
    b.box(0, 0.36, 0.18, 0.86, 0.06, 0.8, p.dark, 0);
    b.box(0, 0.41, 0.18, 0.64, 0.03, 0.62, shade(p.body, 0.92), 0.05);
    for (let i = 0; i < 4; i++) b.box(0, 0.43, -0.02 + i * 0.12, 0.42, 0.02, 0.05, p.accent, 0.4);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.26 * s, -0.74], [0.62 * s, -0.6], [0.7 * s, 0.16], [0.3 * s, 0.42]], 0.24, 0.15, shade(p.body, 0.9), p.dark, p.accent, 0.15);
      barrel(b, p, 0.58 * s, 0.33, -0.68, 0.28, 0.04, p.dark);
      b.box(0.58 * s, 0.33, 0.4, 0.2, 0.2, 0.26, p.dark, 0);
      b.box(0.58 * s, 0.33, 0.52, 0.1, 0.1, 0.05, p.glow, 0.8);
      plateYZ(b, [[0.32, 0.68], [0.76, 1.04], [0.36, 1.08]], 0.56 * s, 0.6 * s, p.mid, p.dark, p.accent, 0.3);
      plateXZ(b, [[1.05 * s, -0.86], [1.68 * s, -0.78], [1.5 * s, -0.5], [0.98 * s, -0.58]], 0.12, 0.08, p.accent, p.accent, p.accent, 0.4);
      b.box(1.02 * s, 0.12, 0.1, 0.36, 0.46, 0.86, p.mid, 0);
      b.box(1.04 * s, 0.34, 0.06, 0.2, 0.08, 0.5, p.accent, 0.35);
      b.box(1.04 * s, 0.1, 0.66, 0.24, 0.28, 0.3, p.dark, 0);
    }
    // jaw mouth with teeth
    for (let i = -2; i <= 2; i++) {
      plateXY(b, [[i * 0.13 - 0.05, -0.42], [i * 0.13, -0.1], [i * 0.13 + 0.05, -0.42]], -0.95, -1.02, '#e8eef2', '#b8c4ce', '#ffffff', 0.15);
      plateXY(b, [[i * 0.13 - 0.05, -0.92], [i * 0.13, -0.62], [i * 0.13 + 0.05, -0.92]], -0.95, -1.02, '#e8eef2', '#b8c4ce', '#ffffff', 0.15);
    }
    octa(b, 0, 0.06, -0.52, 0.24, 0.24, 0.5, p.glow, 0.9);
    b.box(0, 0.37, -0.4, 0.3, 0.1, 0.48, p.cockpit, 0.8);
    engines(b, p, [[0, 0.02, 1.08, 0.2], [-0.44, 0.02, 0.98, 0.14], [0.44, 0.02, 0.98, 0.14], [-0.88, 0.02, 0.86, 0.11], [0.88, 0.02, 0.86, 0.11]]);
  }
  function buildVoidHerald(b) {
    const p = PAL.void;
    loft(b, [
      { z: -1.0, w: 0.18, h: 0.14, y: 0.04 }, { z: -0.5, w: 0.42, h: 0.28, y: 0.05 },
      { z: 0.25, w: 0.54, h: 0.34, y: 0.04 }, { z: 0.78, w: 0.46, h: 0.26, y: 0.02 }, { z: 1.0, w: 0.32, h: 0.18, y: 0.02 },
    ], p.body, p.mid, p.dark);
    // wide crescent wings + eye pods
    // Mk-III: crown shard halo + layered mantle plates
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; octa(b, Math.cos(a) * 1.28, 0.1 + Math.sin(a * 2) * 0.12, Math.sin(a) * 0.9 + 0.06, 0.06, 0.1, 0.08, i % 2 ? p.accent : p.glow, 0.7); }
    b.box(0, 0.3, 0.2, 0.8, 0.06, 0.7, p.dark, 0);
    b.box(0, 0.35, 0.2, 0.52, 0.03, 0.5, p.mid, 0);
    for (let i = 0; i < 4; i++) b.box(0, 0.37, 0.02 + i * 0.11, 0.34, 0.018, 0.05, p.glow, 0.6);
    for (const s of [-1, 1]) {
      plateXZ(b, [[0.3 * s, -0.2], [1.5 * s, -0.84], [1.82 * s, -0.42], [1.46 * s, 0.26], [0.82 * s, 0.68], [0.42 * s, 0.36]], 0.1, -0.07, p.mid, p.dark, p.accent, 0.28);
      plateXZ(b, [[1.18 * s, -0.72], [1.82 * s, -0.42], [1.56 * s, -0.24], [1.02 * s, -0.52]], 0.12, 0.08, p.accent, p.accent, p.accent, 0.55);
      plateXZ(b, [[0.64 * s, -0.3], [1.16 * s, -0.5], [1.2 * s, 0.04], [0.68 * s, 0.2]], 0.13, 0.09, p.dark, p.mid, p.accent, 0.35);
      sphere(b, 1.12 * s, 0.02, -0.04, 0.2, 0.2, 0.32, p.glow, 1.15, 10, 5);
      sphere(b, 1.12 * s, 0.02, -0.04, 0.1, 0.11, 0.18, '#160a38', 0.1, 8, 4);
      sphere(b, 0.74 * s, 0.22, 0.3, 0.12, 0.1, 0.2, p.core, 0.95, 8, 4);
      b.box(0.72 * s, 0.28, 0.18, 0.28, 0.22, 0.5, p.dark, 0.05);
      barrel(b, p, 0.72 * s, -0.02, -0.42, 0.06, 0.032, p.dark);
      for (let i = 0; i < 4; i++) b.box((0.78 + i * 0.1) * s, 0.13, -0.34 + i * 0.14, 0.045, 0.02, 0.05, p.glow, 0.65);
    }
    // central giant eye
    sphere(b, 0, 0.06, -0.42, 0.28, 0.28, 0.52, p.core, 1.25, 12, 6);
    sphere(b, 0, 0.06, -0.5, 0.14, 0.1, 0.28, '#22062e', 0.1, 8, 4);
    plateYZ(b, [[0.5, 0.45], [0.8, 0.72], [0.46, 0.86]], 0.42, 0.5, p.mid, p.dark, p.accent, 0.3);
    engines(b, p, [[0, 0.02, 1.04, 0.17], [-0.3, 0.02, 0.92, 0.12], [0.3, 0.02, 0.92, 0.12], [-1.18, 0.02, 0.38, 0.1], [1.18, 0.02, 0.38, 0.1]]);
  }
  function buildVoidLord(b) {
    const p = PAL.void_lord;
    loft(b, [
      { z: -1.0, w: 0.24, h: 0.18, y: 0.05 }, { z: -0.5, w: 0.54, h: 0.36, y: 0.06 },
      { z: 0.25, w: 0.68, h: 0.42, y: 0.05 }, { z: 0.8, w: 0.58, h: 0.32, y: 0.04 }, { z: 1.04, w: 0.42, h: 0.22, y: 0.02 },
    ], p.body, p.mid, p.dark);
    for (const s of [-1, 1]) {
      // giant crown blades
      plateXZ(b, [[0.42 * s, -0.32], [1.56 * s, -1.02], [1.98 * s, -0.68], [1.5 * s, -0.16], [1.0 * s, 0.5], [0.56 * s, 0.28]], 0.12, -0.08, p.mid, p.dark, p.accent, 0.28);
      plateXZ(b, [[1.28 * s, -0.92], [1.98 * s, -0.68], [1.78 * s, -0.44], [1.16 * s, -0.66]], 0.14, 0.1, p.accent, p.accent, p.accent, 0.55);
      // lower scythes
      plateXZ(b, [[0.62 * s, 0.3], [1.56 * s, 0.62], [1.34 * s, 1.02], [0.68 * s, 0.84], [0.36 * s, 0.9]], 0.08, -0.06, p.dark, p.mid, p.accent, 0.22);
      plateXZ(b, [[1.22 * s, 0.64], [1.52 * s, 0.96], [1.18 * s, 0.92], [0.98 * s, 0.68]], 0.09, 0.06, p.accent, p.accent, p.accent, 0.5);
      // Mk-III crown tips / mantle / guns
      plateXZ(b, [[1.4 * s, -0.98], [2.24 * s, -0.94], [1.94 * s, -0.62], [1.5 * s, -0.72]], 0.16, 0.1, p.accent, p.accent, p.accent, 0.6);
      plateXZ(b, [[0.3 * s, -0.66], [0.72 * s, -0.48], [0.8 * s, 0.2], [0.34 * s, 0.44]], 0.26, 0.16, shade(p.body, 0.9), p.dark, p.accent, 0.2);
      strip(b, p, 0.52 * s, 0.27, 0.04, 0.42, 0.05, 0.6);
      barrel(b, p, 0.72 * s, 0.32, -0.74, 0.3, 0.045, p.dark);
      b.box(0.72 * s, 0.32, 0.42, 0.22, 0.2, 0.28, p.dark, 0);
      b.box(0.72 * s, 0.32, 0.56, 0.12, 0.12, 0.06, p.glow, 0.85);
      for (let i = 0; i < 4; i++) b.box((0.92 + i * 0.1) * s, 0.17, -0.3 + i * 0.16, 0.045, 0.022, 0.06, p.glow, 0.7);
      b.box(0.88 * s, 0.24, 0.1, 0.32, 0.32, 0.82, p.mid, 0);
      b.box(0.9 * s, 0.44, 0.1, 0.2, 0.08, 0.44, p.accent, 0.45);
      plateYZ(b, [[0.36, 0.82], [0.86, 1.22], [0.4, 1.24]], 0.7 * s, 0.74 * s, p.mid, p.dark, p.accent, 0.35);
    }
    // orbiting crown shards
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; octa(b, Math.cos(a) * 1.66, 0.2 + Math.sin(a * 3) * 0.16, Math.sin(a) * 1.2 + 0.04, 0.07, 0.13, 0.09, i % 3 === 0 ? p.core : p.accent, 0.85); }
    b.box(0, 0.34, 0.24, 0.86, 0.06, 0.76, p.dark, 0);
    b.box(0, 0.4, 0.24, 0.56, 0.03, 0.56, shade(p.body, 0.9), 0.05);
    for (let i = 0; i < 5; i++) b.box(0, 0.42, 0.0 + i * 0.11, 0.36, 0.018, 0.05, p.glow, 0.6);
    // great eye core
    sphere(b, 0, 0.08, -0.44, 0.32, 0.32, 0.56, p.core, 1.25, 12, 6);
    sphere(b, 0, 0.08, -0.54, 0.16, 0.12, 0.3, '#20040c', 0.1, 8, 4);
    // crown horns
    for (const s of [-1, 1]) plateYZ(b, [[0.48, -0.2], [0.96, -0.78], [0.44, -0.62]], 0.24 * s, 0.3 * s, p.mid, p.dark, p.accent, 0.3);
    // secondary node
    sphere(b, 0, 0.34, 0.42, 0.2, 0.16, 0.34, p.glow, 1.05, 10, 5);
    engines(b, p, [[0, 0.02, 1.08, 0.2], [-0.42, 0.02, 0.96, 0.14], [0.42, 0.02, 0.96, 0.14], [-1.02, 0.02, 0.86, 0.11], [1.02, 0.02, 0.86, 0.11]]);
  }

  const SHIP_BUILDERS = {
    phoenix: buildPhoenix, kestrel: buildKestrel, anvil: (b) => buildAnvil(b, PAL.anvil), wraith: buildWraith,
    aegis: (b) => buildAegis(b, PAL.aegis), eternal: buildEternal,
    npc_trader: (b) => buildAnvil(b, PAL.npc_gold), npc_patrol: (b) => buildKestrel(b), npc_miner: (b) => buildAnvil(b, PAL.npc_gold),
    ally_fighter: () => {}, federation_cruiser: (b) => buildAegis(b, PAL.npc_blue),
    void_scout: buildVoidScout, void_stinger: buildVoidStinger, void_weaver: buildVoidWeaver, void_warden: buildVoidWarden,
    void_spawn: buildVoidSpawn, void_herald: buildVoidHerald, void_lord: buildVoidLord,
    redfang_raider: buildRedfangRaider, redfang_gunship: buildRedfangGunship, redfang_sniper: buildRedfangSniper,
    redfang_boss: buildRedfangBoss, corsair_elite: buildCorsairElite,
  };
  // aliases get distinct palettes via wrapper
  SHIP_BUILDERS.ally_fighter = (b) => buildKestrel(b, PAL.kestrel);
  SHIP_BUILDERS.npc_patrol = (b) => buildKestrel(b, PAL.npc_blue);

  const EXHAUST = {
    phoenix: [[-0.13, 0.02, 1.03], [0.13, 0.02, 1.03]],
    kestrel: [[-0.11, 0.02, 1.0], [0.11, 0.02, 1.0]],
    anvil: [[-0.74, 0.02, 0.92], [0.74, 0.02, 0.92], [0, 0.02, 1.08]],
    wraith: [[-0.14, 0.02, 1.03], [0.14, 0.02, 1.03], [-0.42, 0.02, 0.8], [0.42, 0.02, 0.8]],
    aegis: [[-0.52, 0.02, 0.99], [0.52, 0.02, 0.99], [0, 0.02, 1.09]],
    eternal: [[-0.15, 0.02, 1.07], [0.15, 0.02, 1.07], [0, 0.02, 1.13], [-0.62, 0.02, 0.89], [0.62, 0.02, 0.89]],
    void_scout: [[0, 0.01, 0.97]],
    void_stinger: [[0, 0.01, 1.0], [-0.17, 0.01, 0.92], [0.17, 0.01, 0.92]],
    void_weaver: [[0, 0.01, 0.79], [-0.62, 0.01, 0.61], [0.62, 0.01, 0.61]],
    void_warden: [[0, 0.01, 0.99], [-0.25, 0.01, 0.91], [0.25, 0.01, 0.91], [-0.68, 0.01, 0.81], [0.68, 0.01, 0.81]],
    void_spawn: [[0, 0, 0.64]],
    void_herald: [[0, 0.02, 1.07], [-0.3, 0.02, 0.95], [0.3, 0.02, 0.95], [-1.18, 0.02, 0.4], [1.18, 0.02, 0.4]],
    void_lord: [[0, 0.02, 1.11], [-0.42, 0.02, 0.99], [0.42, 0.02, 0.99], [-1.02, 0.02, 0.89], [1.02, 0.02, 0.89]],
    redfang_raider: [[-0.12, 0.02, 0.99], [0.12, 0.02, 0.99]],
    redfang_gunship: [[-0.68, 0.02, 0.89], [0.68, 0.02, 0.89], [-0.26, 0.02, 1.01], [0.26, 0.02, 1.01], [0, 0.02, 1.07]],
    redfang_sniper: [[-0.1, 0.02, 0.99], [0.1, 0.02, 0.99]],
    redfang_boss: [[0, 0.02, 1.07], [-0.42, 0.02, 0.97], [0.42, 0.02, 0.97], [-0.86, 0.02, 0.87], [0.86, 0.02, 0.87]],
    corsair_elite: [[0, 0.02, 1.11], [-0.44, 0.02, 1.01], [0.44, 0.02, 1.01], [-0.88, 0.02, 0.89], [0.88, 0.02, 0.89]],
  };
  const SHIP_COLORS = {
    phoenix: '#66e8ff', kestrel: '#5ff0e0', anvil: '#ffb25c', wraith: '#c08cff', aegis: '#63f5e0', eternal: '#ffe2a0',
    npc_trader: '#ffcf6e', npc_patrol: '#7fb6ff', npc_miner: '#ffb25c', ally_fighter: '#6fe8ff', federation_cruiser: '#7fd8ff',
    void_scout: '#ff4fd8', void_stinger: '#ff5ae0', void_weaver: '#b95cff', void_warden: '#ff4d8a', void_spawn: '#ff7ae0',
    void_herald: '#ff4fd8', void_lord: '#ff3d6e', redfang_raider: '#ff7a3c', redfang_gunship: '#ff8a4d',
    redfang_sniper: '#ffcc4d', redfang_boss: '#ff7a3c', corsair_elite: '#ffb04d',
  };

  /* ------------------------------ asteroids ----------------------------- */
  function buildAsteroid(variant, crystal) {
    const b = new MB();
    const rnd = GOF.util.mulberry(variant * 977 + (crystal ? 31 : 13));
    const lat = 8, lon = 13;
    // multi-octave radial noise for craggy silhouettes
    const n1 = rnd() * 6.28, n2 = rnd() * 6.28, n3 = rnd() * 6.28;
    const squash = 0.78 + rnd() * 0.4, tilt = rnd() * TAU;
    const P = [];
    for (let r = 0; r <= lat; r++) {
      const th = r / lat * Math.PI, row = [];
      for (let s = 0; s < lon; s++) {
        const ph = s / lon * TAU;
        const wob = 0.74
          + 0.1 * Math.sin(ph * 3 + n1) * Math.sin(th * 2.3 + n2)
          + 0.07 * Math.sin(ph * 5 + n3) * Math.cos(th * 3.1 + n1)
          + 0.16 * (rnd() - 0.5) * 1.6;
        const stretch = 0.88 + 0.16 * Math.sin(ph * 2 + tilt);
        row.push([
          Math.sin(th) * Math.cos(ph) * wob * stretch,
          Math.cos(th) * wob * squash + 0.06 * Math.sin(ph * 2 + th * 3 + n1),
          Math.sin(th) * Math.sin(ph) * wob,
        ]);
      }
      P.push(row);
    }
    const rock = ['#8a7f70', '#6a6258', '#3a342e', '#b0a08c', '#524a42', '#75695c'];
    const cry = ['#6a5ad8', '#3a2a7a', '#1a1440', '#b9a4f2', '#d8c8ff', '#4e3fb0'];
    const pool = crystal ? cry : rock;
    for (let r = 0; r < lat; r++) {
      for (let s = 0; s < lon; s++) {
        const s2 = (s + 1) % lon;
        const a = P[r][s], b2 = P[r][s2], c = P[r + 1][s2], d = P[r + 1][s];
        // colour bands by latitude + random facets
        const band = Math.sin((r / lat) * 9 + n1) * 0.5 + 0.5;
        const col = pool[Math.floor((band * 0.55 + rnd() * 0.55) * (pool.length - 0.01)) % pool.length] || pool[0];
        const em = crystal && rnd() < 0.3 ? 0.55 : (rnd() < 0.05 ? 0.04 : 0);
        if (r === 0) b.tri(a, c, d, col, em);
        else if (r === lat - 1) b.tri(a, b2, c, col, em);
        else { b.tri(a, b2, c, col, em); b.tri(a, c, d, col, em); }
      }
    }
    // crystal shards jutting from the rock
    if (crystal) {
      for (let i = 0; i < 9; i++) {
        const a = rnd() * TAU, el = (rnd() - 0.3) * 1.1, rad = 0.72 + rnd() * 0.16;
        const cx = Math.cos(a) * Math.cos(el) * rad, cy = Math.sin(el) * rad * 0.7, cz = Math.sin(a) * Math.cos(el) * rad;
        const h = 0.2 + rnd() * 0.26, w = 0.055 + rnd() * 0.05;
        octa(b, cx, cy, cz, w, h, w, i % 3 === 0 ? '#e8dcff' : '#8f7aff', 0.72);
      }
    }
    return b;
  }

  /* ------------------------------ station ------------------------------- */
  function buildStationCore(pal) {
    const b = new MB();
    const metal = pal.metal, dark = pal.dark, light = pal.light, accent = pal.accent, glowc = pal.glow;
    // Mk-III multi-shell core: outer armor dome, inner lattice, reactor eye
    sphere(b, 0, 0, 0, 0.46, 0.46, 0.46, shade(metal, 0.82), 0.02, 16, 10);
    sphere(b, 0, 0, 0, 0.38, 0.38, 0.38, metal, 0.03, 14, 8);
    sphere(b, 0, 0, 0, 0.28, 0.28, 0.28, light, 0.02, 12, 7);
    sphere(b, 0, 0, 0, 0.17, 0.17, 0.17, shade(dark, 1.2), 0.05, 10, 6);
    sphere(b, 0, 0, 0, 0.12, 0.12, 0.12, glowc, 1.15, 10, 5);
    // equatorial habitat belt with lit windows
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * TAU, x = Math.cos(a) * 0.48, z = Math.sin(a) * 0.48;
      b.box(x, 0, z, 0.1, 0.14, 0.1, i % 4 === 0 ? light : i % 2 ? metal : dark, 0);
      if (i % 3 === 0) b.box(x * 0.97, 0.06, z * 0.97, 0.035, 0.03, 0.035, glowc, 0.85);
      b.box(x * 1.02, 0.1, z * 1.02, 0.04, 0.022, 0.04, accent, 0.55);
    }
    // spokes (4) with trusses and support cables
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * TAU + Math.PI / 4;
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let j = 0; j < 6; j++) {
        const d = 0.46 + j * 0.12;
        b.box(ca * d, 0, sa * d, 0.11, 0.1, 0.11, j % 2 ? metal : dark, 0);
        if (j % 2 === 0) b.box(ca * d, 0.075, sa * d, 0.06, 0.025, 0.06, accent, 0.45);
      }
      for (const s of [-1, 1]) b.box(ca * 0.72, s * 0.14, sa * 0.72, 0.03, 0.03, 0.03, dark, 0);
      // solar panel arrays (double-sided grid)
      b.box(ca * 0.66, 0, sa * 0.66, 0.12, 0.03, 0.42, accent, 0.25);
      b.box(ca * 0.66, 0.026, sa * 0.66, 0.07, 0.012, 0.34, '#2a4a7a', 0.35);
      b.box(ca * 0.66 + 0.05, 0, sa * 0.66 - 0.04, 0.04, 0.02, 0.38, glowc, 0.5);
    }
    // towers / spires with sensor rings
    for (const s of [-1, 1]) {
      b.box(0, s * 0.62, 0, 0.12, 0.5, 0.12, metal, 0);
      b.box(0, s * 0.86, 0, 0.09, 0.14, 0.09, dark, 0);
      b.box(0, s * 0.94, 0, 0.06, 0.24, 0.06, light, 0);
      b.box(0, s * 1.06, 0, 0.035, 0.1, 0.035, accent, 0.8);
      b.box(0, s * 1.13, 0, 0.02, 0.06, 0.02, glowc, 1.0);
      cylZ(b, 0, s * 0.34, 0, 0.02, 0.09, 0.09, 10, dark, 0, false, false);
    }
    // comm dish + beacon mast
    cylZ(b, 0.3, 0.42, 0.36, 0.4, 0.16, 0.16, 12, light, 0.05, true, true, dark);
    cylZ(b, 0.3, 0.42, 0.4, 0.44, 0.06, 0.04, 8, accent, 0.4, false, true);
    antenna(b, { dark, glow: glowc }, -0.32, 0.42, 0.92, 0.24);
    // docking bay (front, lower) with bay lights and guide struts
    b.box(0, -0.3, -0.4, 0.4, 0.2, 0.24, dark, 0);
    b.box(0, -0.3, -0.52, 0.3, 0.12, 0.04, shade(metal, 0.7), 0);
    b.box(0, -0.3, -0.545, 0.24, 0.09, 0.03, glowc, 1.0);
    for (let i = -2; i <= 2; i++) b.box(i * 0.07, -0.3, -0.57, 0.025, 0.07, 0.02, accent, 0.75);
    for (const s of [-1, 1]) {
      b.box(0.24 * s, -0.3, -0.44, 0.04, 0.04, 0.22, metal, 0);
      b.box(0.12 * s, -0.42, -0.5, 0.03, 0.02, 0.03, '#ff6a5a', 0.9);
    }
    // outer rim light pods
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU;
      b.box(Math.cos(a) * 1.03, 0.02, Math.sin(a) * 1.03, 0.07, 0.12, 0.07, i % 2 ? accent : light, 0.45);
      if (i % 2 === 0) b.box(Math.cos(a) * 1.03, 0.1, Math.sin(a) * 1.03, 0.035, 0.03, 0.035, glowc, 0.9);
    }
    return b;
  }
  function buildStationRing(pal) {
    const b = new MB();
    const segs = 32, R0 = 0.96, R1 = 1.18, h = 0.11;
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * TAU, a1 = (i + 1) / segs * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const outer0 = [c0 * R1, s0 * R1], outer1 = [c1 * R1, s1 * R1], inner0 = [c0 * R0, s0 * R0], inner1 = [c1 * R0, s1 * R0];
      const col = i % 7 === 0 ? pal.light : i % 2 === 0 ? pal.metal : shade(pal.metal, 0.76);
      b.quad([outer0[0], h, outer0[1]], [outer1[0], h, outer1[1]], [inner1[0], h, inner1[1]], [inner0[0], h, inner0[1]], col, 0);
      b.quad([inner0[0], -h, inner0[1]], [inner1[0], -h, inner1[1]], [outer1[0], -h, outer1[1]], [outer0[0], -h, outer0[1]], shade(col, 0.7), 0);
      b.quad([outer0[0], h, outer0[1]], [outer0[0], -h, outer0[1]], [outer1[0], -h, outer1[1]], [outer1[0], h, outer1[1]], col, 0);
      b.quad([inner0[0], -h, inner0[1]], [inner0[0], h, inner0[1]], [inner1[0], h, inner1[1]], [inner1[0], -h, inner1[1]], shade(col, 0.8), 0);
      // hull trim bands along outer face
      const am = (a0 + a1) / 2;
      b.box(Math.cos(am) * R1, 0, Math.sin(am) * R1, 0.03, 0.06, 0.03, shade(pal.dark, 1.1), 0);
      if (i % 2 === 0) b.box(Math.cos(am) * (R0 + 0.05), 0.135, Math.sin(am) * (R0 + 0.05), 0.05, 0.035, 0.07, pal.light, 0);
      if (i % 3 === 0) {
        b.box(Math.cos(am) * 1.07, 0.14, Math.sin(am) * 1.07, 0.05, 0.04, 0.12, pal.accent, 0.7);
        b.box(Math.cos(am) * 1.07, -0.14, Math.sin(am) * 1.07, 0.045, 0.035, 0.1, pal.glow, 0.55);
      }
      if (i % 8 === 0) { // docking clamps
        b.box(Math.cos(am) * 1.14, 0, Math.sin(am) * 1.14, 0.09, 0.18, 0.09, pal.dark, 0);
        b.box(Math.cos(am) * 1.19, 0.02, Math.sin(am) * 1.19, 0.05, 0.05, 0.05, pal.glow, 0.9);
      }
    }
    return b;
  }
  // counter-rotating inner habitat ring (Mk-III)
  function buildStationRing2(pal) {
    const b = new MB();
    const segs = 24, R0 = 0.56, R1 = 0.7, h = 0.07;
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * TAU, a1 = (i + 1) / segs * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const col = i % 5 === 0 ? pal.accent : i % 2 ? pal.dark : shade(pal.metal, 0.85);
      b.box(Math.cos((a0 + a1) / 2) * (R0 + R1) / 2, 0, Math.sin((a0 + a1) / 2) * (R0 + R1) / 2, 0.1, h * 1.6, 0.08, col, i % 5 === 0 ? 0.25 : 0);
      if (i % 2 === 0) b.box(Math.cos((a0 + a1) / 2) * R1, 0.06, Math.sin((a0 + a1) / 2) * R1, 0.035, 0.03, 0.055, pal.glow, 0.8);
      if (i % 4 === 0) b.box(Math.cos(a0) * 0.63, 0, Math.sin(a0) * 0.63, 0.05, 0.16, 0.05, pal.metal, 0);
    }
    return b;
  }

  /* --------------------------- markers / pickups ------------------------ */
  function buildGate() {
    const b = new MB();
    torusZ(b, 0.78, 0.11, 36, 10, '#7a4ad8', 0.25);
    torusZ(b, 0.68, 0.045, 36, 8, '#9a6aff', 0.4);
    torusZ(b, 0.6, 0.035, 36, 6, '#ff6ad5', 0.8);
    torusZ(b, 0.95, 0.025, 36, 6, '#5fe8ff', 0.5);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      b.box(Math.cos(a) * 0.78, Math.sin(a) * 0.78, 0, 0.16, 0.16, 0.22, i % 2 ? '#c08cff' : '#5fe8ff', 0.65);
      b.box(Math.cos(a) * 0.78, Math.sin(a) * 0.78, 0.14, 0.08, 0.08, 0.08, '#ffe9ff', 0.9);
    }
    // Mk-III: inner lattice shards + energy vanes
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + 0.13;
      octa(b, Math.cos(a) * 0.46, Math.sin(a) * 0.46, 0.04 * Math.sin(i * 2), 0.05, 0.09, 0.045, i % 2 ? '#ff6ad5' : '#5fe8ff', 0.85);
    }
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * TAU + PI / 4;
      b.box(Math.cos(a) * 0.78, Math.sin(a) * 0.78, 0, 0.05, 0.34, 0.06, '#2a1848', 0);
      b.box(Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0, 0.03, 0.2, 0.04, '#5fe8ff', 0.7);
    }
    return b;
  }
  function buildRelic() {
    const b = new MB();
    octa(b, 0, 0, 0, 0.36, 0.52, 0.36, '#5fe8ff', 0.55);
    octa(b, 0, 0, 0, 0.18, 0.26, 0.18, '#ffffff', 1.1);
    torusZ(b, 0.62, 0.025, 28, 6, '#ffd47a', 0.7);
    torusZ(b, 0.44, 0.018, 24, 5, '#5fe8ff', 0.8);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; octa(b, Math.cos(a) * 0.52, Math.sin(a * 2) * 0.18, Math.sin(a) * 0.52, 0.07, 0.12, 0.07, '#ffe0a0', 0.85); }
    return b;
  }
  function buildPickup(color) {
    const b = new MB();
    octa(b, 0, 0, 0, 0.62, 0.92, 0.62, shade(color, 0.8), 0.55);
    octa(b, 0, 0, 0, 0.28, 0.46, 0.28, '#ffffff', 0.7);
    return b;
  }
  function buildSunDisc() { return new MB(); }

  const cache = {};
  function finish(key, b) {
    if (!b) return null;
    const data = new Float32Array(b.v);
    const out = { data, verts: data.length / 10 };
    cache[key] = out;
    return out;
  }
  function getMeshData(kind, arg1, arg2) {
    const key = kind + '|' + (arg1 || '') + '|' + (arg2 || '');
    if (cache[key]) return cache[key];
    let b = null;
    if (kind === 'ship') {
      const fn = SHIP_BUILDERS[arg1];
      if (fn) { b = new MB(); fn(b); }
    } else if (kind === 'asteroid') b = buildAsteroid(arg1, arg2);
    else if (kind === 'gate') b = buildGate();
    else if (kind === 'relic') b = buildRelic();
    else if (kind === 'pickup') b = buildPickup(arg1);
    return finish(key, b);
  }
  function getStationMeshData(part, paletteName, pal) {
    const key = 'station_' + part + '|' + paletteName;
    if (cache[key]) return cache[key];
    const b = part === 'ring' ? buildStationRing(pal) : part === 'ring2' ? buildStationRing2(pal) : buildStationCore(pal);
    return finish(key, b);
  }

  GOF.R3Models = { getMeshData, getStationMeshData, EXHAUST, SHIP_COLORS, hex, shade, SPHERE_PAL: PAL };
})();
