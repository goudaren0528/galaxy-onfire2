/* =========================================================================
 * render.js — all canvas drawing: title scene, space, ships, FX, overlays
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  const { clamp, lerp, TAU } = GOF.util;
  const art = GOF.art;
  const E = GOF.Engine.prototype;
  const PI = Math.PI;
  const VIS = 1.15; // visual multiplier on ship sprite box

  const spriteCache = {};
  function enemySprite(key, white) {
    const ck = key + (white ? '|w' : '');
    if (!spriteCache[ck]) spriteCache[ck] = art.getShip(key, white ? { white: true } : {});
    return spriteCache[ck];
  }
  function glow(ctx, color, x, y, size, alpha) {
    const g = art.getGlow(color);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.drawImage(g, x - size / 2, y - size / 2, size, size);
    ctx.globalAlpha = 1;
  }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  /* =====================================================================
   * OBJECTIVE INFO (used by HUD + off-screen marker)
   * =================================================================== */
  E.getObjectiveInfo = function () {
    const s = this.currentStory();
    const sysId = this.system ? this.system.id : null;
    if (this.event) {
      const alive = this.entities.enemies.filter((e) => e.eventId === this.event.id && !e.dead);
      const t = alive[0];
      return {
        kicker: 'EMERGENCY · 求救信号', label: `击退${this.event.name}劫掠者`,
        progress: `${alive.length} 目标 · ${Math.max(0, this.event.timer).toFixed(0)}s`,
        target: t ? { x: t.pos.x, y: t.pos.y, kind: 'combat' } : null, targetSysId: sysId, inSys: true,
        hint: '限时击退全部劫掠者，可获得额外赏金与补给货箱', tone: 'warn',
      };
    }
    if (!s) {
      if (sysId === 'rift' && this.state.gameComplete) {
        return {
          kicker: 'ENDGAME · 虚空裂隙', label: `无尽试炼 · 第 ${Math.max(1, this.rift.wave)} 波`,
          progress: this.rift.active ? '肃清当前波次' : '下一波即将抵达', target: null, targetSysId: 'rift', inSys: true,
          hint: `最佳纪录：第 ${this.state.riftBest} 波。每波清除后恢复部分装甲与护盾，每 5 波出现首领。`, tone: 'endgame',
        };
      }
      return {
        kicker: '自由航行', label: '星域已恢复和平', progress: null, target: null, targetSysId: null, inSys: true,
        hint: this.state.gameComplete ? '可前往「虚空裂隙」挑战无尽试炼，或在空间站承接合同、收集战舰与武器。' : '自由探索、贸易与接受合同。',
        tone: 'free',
      };
    }
    const step = s.step, rt = this.stepRt;
    const targetSysId = step.system || (step.station ? GOF.STATIONS[step.station].system : null);
    const inSys = targetSysId === sysId;
    let label = step.label, progress = '', target = null, hint = '';
    if (step.type === 'kill') {
      progress = `${Math.min(rt.kills || 0, step.need)} / ${step.need}`;
      if (inSys) target = { x: step.encounter.at.x, y: step.encounter.at.y, kind: 'combat' };
    } else if (step.type === 'waves') {
      const wi = rt.wave >= 0 ? rt.wave : 0;
      label = (step.waveLabels && step.waveLabels[wi]) || step.label;
      progress = rt.wave >= 0 ? `第 ${Math.min(rt.wave + 1, step.waves.length)} / ${step.waves.length} 波` : `第 1 / ${step.waves.length} 波`;
      if (inSys) target = { x: step.at.x, y: step.at.y, kind: 'combat' };
    } else if (step.type === 'dock') {
      const st = GOF.STATIONS[step.station];
      target = { x: 0, y: -1200, kind: 'dock', station: st };
      hint = inSys ? '飞抵空间站泊位后按 E 停靠' : `目标位于「${GOF.SYSTEMS[targetSysId].name}」· 按 Tab 打开星图跃迁`;
    } else if (step.type === 'interact') {
      target = { x: step.marker.x, y: step.marker.y, kind: 'interact', name: step.marker.name };
      hint = inSys ? '靠近信标后按 E 互动' : `目标位于「${GOF.SYSTEMS[targetSysId].name}」· 按 Tab 打开星图跃迁`;
    }
    if (!inSys && !hint) hint = `目标位于「${GOF.SYSTEMS[targetSysId].name}」· 按 Tab 打开星图跃迁`;
    return {
      kicker: `${s.chapter.kicker} · ${s.chapter.title}`, label, progress, target: inSys ? target : null,
      targetSysId, inSys, hint, tone: 'story', chapterIndex: s.chIndex, stepIndex: s.stepIndex, stepType: step.type,
    };
  };

  /* =====================================================================
   * MAIN RENDER
   * =================================================================== */
  E.render = function () {
    const ctx = this.ctx, W = this.W, H = this.H, dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (this.mode === 'title' || !this.system || !this.player) {
      this.drawTitle(ctx);
      return;
    }
    this.drawBackground(ctx);
    if (this.mode === 'warp' && this.warp) {
      this.drawWarpScene(ctx);
      return;
    }
    const cam = this.cam, z = cam.zoom;
    ctx.save();
    ctx.translate(W / 2 + cam.shx, H / 2 + cam.shy);
    ctx.scale(z, z);
    ctx.translate(-cam.x, -cam.y);
    this.vx0 = cam.x - (W / 2) / z; this.vy0 = cam.y - (H / 2) / z; this.vx1 = cam.x + (W / 2) / z; this.vy1 = cam.y + (H / 2) / z;
    const pad = 120;
    const visible = (x, y) => x > this.vx0 - pad && x < this.vx1 + pad && y > this.vy0 - pad && y < this.vy1 + pad;

    this.drawWorldBoundary(ctx);
    if (this.station) this.drawStation(ctx, visible);
    this.drawMarkers(ctx);
    this.drawAsteroids(ctx, visible);
    this.drawNpcs(ctx, visible);
    this.drawPickups(ctx, visible);
    this.drawParticles(ctx, 'under', visible);
    this.drawAllies(ctx, visible);
    this.drawEnemies(ctx, visible);
    if (!this.player.dead) this.drawPlayer(ctx);
    this.drawMissiles(ctx);
    this.drawBullets(ctx);
    this.drawParticles(ctx, 'over', visible);
    this.drawTarget(ctx);
    this.drawTexts(ctx);
    ctx.restore();

    this.drawScreenFx(ctx);
    this.drawCursor(ctx);
  };

  /* =====================================================================
   * TITLE SCENE
   * =================================================================== */
  E.initTitle = function () {
    const pal = GOF.SYSTEMS.cinder.palette;
    this.titleRes = {
      nebula: art.getNebula('cinder', pal), planet: art.getPlanet(pal.planet), starCfg: art.makeStars('title'),
      station: art.getStation('frontier'), pal,
      ships: [
        { key: 'phoenix', x: 0.18, y: 0.74, vx: 1, vy: -0.22, s: 74, ph: 0 },
        { key: 'kestrel', x: 0.62, y: 0.58, vx: 1, vy: -0.26, s: 58, ph: 2.1 },
        { key: 'wraith', x: 0.85, y: 0.84, vx: 1, vy: -0.3, s: 66, ph: 4.2 },
        { key: 'void_stinger', x: 0.3, y: 0.18, vx: -0.9, vy: 0.3, s: 54, ph: 1.2 },
        { key: 'aegis', x: 0.5, y: 0.92, vx: 1, vy: -0.16, s: 96, ph: 3.3 },
      ],
    };
  };
  E.drawTitle = function (ctx) {
    const W = this.W, H = this.H, t = this.titleT;
    if (!this.titleRes) this.initTitle();
    const R = this.titleRes, pal = R.pal;
    ctx.fillStyle = pal.bg[0]; ctx.fillRect(0, 0, W, H);
    // nebula backdrop, slow breathing drift
    const nw = Math.max(W, H * 1.25) * 1.28, nh = nw;
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.drawImage(R.nebula, (W - nw) / 2 + Math.sin(t * 0.05) * 26, (H - nh) / 2 + Math.cos(t * 0.04) * 18, nw, nh);
    ctx.restore();
    // stars
    for (const s of R.starCfg) {
      const span = W + 60, spanY = H + 60;
      let sx = (s.x * span + t * (2 + s.layer * 5) * (s.layer === 0 ? 0.5 : 1)) % span; if (sx < 0) sx += span; sx -= 30;
      let sy = (s.y * spanY + Math.sin(t * 0.15 + s.ph) * 4) % spanY; if (sy < 0) sy += spanY; sy -= 30;
      const tw = 0.6 + 0.4 * Math.sin(t * s.tw + s.ph);
      ctx.globalAlpha = clamp(s.a * tw, 0, 1); ctx.fillStyle = s.color;
      ctx.beginPath(); ctx.arc(sx, sy, s.r * 1.15, 0, TAU); ctx.fill();
      if (s.bright) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(ctx, '#cfe8ff', sx, sy, 26, 0.35 * tw); ctx.restore(); }
    }
    ctx.globalAlpha = 1;
    // planet on the right
    const ps = Math.max(H * 1.02, 620);
    const px = W * 0.8 + Math.sin(t * 0.03) * 12, py = H * 0.36 + Math.cos(t * 0.025) * 8;
    ctx.save(); ctx.globalAlpha = 0.96; ctx.drawImage(R.planet, px - ps / 2, py - ps / 2, ps, ps); ctx.restore();
    // distant station bottom right
    const stS = Math.max(H * 0.62, 420);
    const sx = W * 0.86 + Math.sin(t * 0.04) * 10, sy = H * 0.94;
    ctx.save(); ctx.globalAlpha = 0.5; ctx.translate(sx, sy);
    ctx.save(); ctx.rotate(t * 0.03); ctx.drawImage(R.station.ring, -stS / 2, -stS / 2, stS, stS); ctx.restore();
    ctx.drawImage(R.station.core, -stS / 2, -stS / 2, stS, stS);
    ctx.restore();
    // cruising ships
    for (const sh of R.ships) {
      const span = 1.5;
      const u = ((t * 0.035 * Math.hypot(sh.vx, sh.vy) + sh.ph * 0.3) % span) / span;
      const bx = lerp(-0.15, 1.15, u), by = sh.y + Math.sin(t * 0.4 + sh.ph) * 0.03;
      const x = (sh.vx > 0 ? bx : 1 - bx) * W, y = by * H;
      const alpha = Math.min(1, u * 5) * Math.min(1, (1 - u) * 5) * 0.9;
      const dir = Math.atan2(sh.vy * H * 0.55, sh.vx * W);
      const img = enemySprite(sh.key, false);
      // engine trail
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const meta = art.SHIP_META[sh.key];
      for (let i = 0; i < 9; i++) {
        const d = i * sh.s * 0.22;
        const ex = x - Math.cos(dir) * (sh.s * 0.36 + d), ey = y - Math.sin(dir) * (sh.s * 0.36 + d);
        glow(ctx, meta.hot, ex, ey, sh.s * (0.5 - i * 0.04), alpha * (0.42 - i * 0.04));
      }
      ctx.restore();
      ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(dir + PI / 2);
      ctx.drawImage(img, -sh.s * VIS / 2, -sh.s * VIS / 2, sh.s * VIS, sh.s * VIS);
      ctx.restore();
    }
    // drifting dust motes
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const seed = i * 137.5;
      const x = ((Math.sin(seed) * 0.5 + 0.5) * W + t * (8 + (i % 5) * 4)) % W;
      const y = ((Math.cos(seed * 1.3) * 0.5 + 0.5) * H + Math.sin(t * 0.2 + i) * 16 + H) % H;
      glow(ctx, i % 3 === 0 ? '#ffb86a' : '#6fd8ff', x, y, 14 + (i % 4) * 7, 0.18 + 0.1 * Math.sin(t + i));
    }
    ctx.restore();
    // vignette + subtle scanline gradient
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.3, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,6,0.72)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    const lg = ctx.createLinearGradient(0, 0, W * 0.62, 0);
    lg.addColorStop(0, 'rgba(2,5,12,0.82)'); lg.addColorStop(0.7, 'rgba(2,5,12,0.35)'); lg.addColorStop(1, 'rgba(2,5,12,0)');
    ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  };
  E.tickTitle = function (dt) {
    // warm up background caches lazily so the first flight frame is smooth
  };

  /* =====================================================================
   * BACKGROUND
   * =================================================================== */
  E.drawBackground = function (ctx) {
    const sys = this.system, W = this.W, H = this.H, t = this.time, pal = sys.palette, cam = this.cam;
    if (!this.bg) return;
    ctx.fillStyle = pal.bg[0]; ctx.fillRect(0, 0, W, H);
    const nw = Math.max(W, H * 1.2) * 1.3, nh = nw;
    const ox = clamp(-cam.x * 0.03, -240, 240), oy = clamp(-cam.y * 0.03, -170, 170);
    ctx.save(); ctx.globalAlpha = 0.94;
    ctx.drawImage(this.bg.nebula, (W - nw) / 2 + ox, (H - nh) / 2 + oy, nw, nh);
    ctx.restore();
    // stars (3 parallax layers, wrapped)
    const stars = this.bg.stars;
    const spanX = W + 80, spanY = H + 80;
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const f = s.layer === 0 ? 0.05 : s.layer === 1 ? 0.1 : 0.17;
      let sx = (s.x * spanX - cam.x * f) % spanX; if (sx < 0) sx += spanX; sx -= 40;
      let sy = (s.y * spanY - cam.y * f) % spanY; if (sy < 0) sy += spanY; sy -= 40;
      const tw = 0.62 + 0.38 * Math.sin(t * s.tw + s.ph);
      ctx.globalAlpha = clamp(s.a * tw, 0, 1);
      ctx.fillStyle = s.color;
      const rr = s.r * (s.layer === 2 ? 1.2 : 0.95);
      ctx.beginPath(); ctx.arc(sx, sy, rr, 0, TAU); ctx.fill();
      if (s.bright) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        glow(ctx, '#cfe8ff', sx, sy, 22, 0.32 * tw);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // planet (screen anchored with faint parallax)
    const pl = pal.planet, size = pl.r * 4;
    const px = pl.anchor[0] * W - cam.x * 0.012 + Math.sin(t * 0.02) * 8;
    const py = pl.anchor[1] * H - cam.y * 0.012 + Math.cos(t * 0.017) * 6;
    ctx.save(); ctx.globalAlpha = 0.96;
    ctx.drawImage(this.bg.planet, px - size / 2, py - size / 2, size, size);
    ctx.restore();
    // subtle drifting haze
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    glow(ctx, pal.neb[1], W * 0.2 + Math.sin(t * 0.05) * 60, H * 0.75, 520, 0.07 + 0.02 * Math.sin(t * 0.3));
    glow(ctx, pal.neb[0], W * 0.78 + Math.cos(t * 0.04) * 70, H * 0.22, 620, 0.06);
    ctx.restore();
  };

  E.drawWorldBoundary = function (ctx) {
    const d = Math.hypot(this.player.pos.x, this.player.pos.y);
    if (d < 2500) return;
    const a = clamp((d - 2500) / 700, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(255,120,90,${0.25 + a * 0.35})`;
    ctx.lineWidth = 5; ctx.setLineDash([26, 22]); ctx.lineDashOffset = -this.time * 30;
    ctx.beginPath(); ctx.arc(0, 0, 3300, 0, TAU); ctx.stroke();
    ctx.restore();
  };

  /* =====================================================================
   * STATION
   * =================================================================== */
  E.drawStation = function (ctx, visible) {
    const s = this.station;
    if (!visible(s.x, s.y + 250)) return;
    const a = s.art, t = this.time;
    const pal = a.pal;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, pal.accent, s.x, s.y, 900, 0.1 + 0.03 * Math.sin(t * 0.8));
    ctx.restore();
    // docking ring indicator
    const distP = Math.hypot(this.player.pos.x - s.x, this.player.pos.y - s.y);
    ctx.save();
    if (distP < 1000) {
      ctx.globalAlpha = clamp((1000 - distP) / 600, 0, 1) * 0.6;
      ctx.strokeStyle = pal.accent; ctx.lineWidth = 2.5; ctx.setLineDash([18, 14]); ctx.lineDashOffset = t * 24;
      ctx.beginPath(); ctx.arc(s.x, s.y, 315, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha *= 0.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, 330 + Math.sin(t * 2) * 5, 0, TAU); ctx.stroke();
    }
    ctx.restore();
    // main structure (spins its outer ring)
    const S = 590;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.save(); ctx.rotate(s.ringAngle + t * 0.06);
    ctx.drawImage(a.ring, -S / 2, -S / 2, S, S);
    ctx.restore();
    ctx.drawImage(a.core, -S / 2, -S / 2, S, S);
    // blinking lights
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) {
      const ang = i / 8 * TAU + t * 0.25;
      const rx = Math.cos(ang) * 228, ry = Math.sin(ang) * 228;
      const blink = 0.45 + 0.45 * Math.sin(t * 2.6 + i * 1.7);
      glow(ctx, i % 2 ? pal.accent : '#ffffff', rx, ry, 26, blink * 0.8);
    }
    glow(ctx, pal.accent, 0, 0, 180, 0.35 + 0.1 * Math.sin(t * 3));
    ctx.restore();
    ctx.restore();
    // label
    ctx.save();
    ctx.font = '600 22px Bahnschrift, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(235,245,255,0.92)';
    ctx.shadowColor = pal.accent; ctx.shadowBlur = 12;
    ctx.fillText(s.name, s.x, s.y + 345);
    ctx.font = '500 13px Bahnschrift, sans-serif'; ctx.fillStyle = `rgba(200,225,245,${0.55})`;
    ctx.fillText('STATION · 按 E 停靠', s.x, s.y + 368);
    ctx.restore();
  };

  /* =====================================================================
   * MARKERS (relic beacon / ancient gate)
   * ===================================================================== */
  E.drawMarkers = function (ctx) {
    for (const m of this.markers) {
      if (!m.active) continue;
      const t = this.time;
      const isGate = m.icon === 'gate';
      const col = isGate ? '#c08cff' : '#5fe8ff';
      const col2 = isGate ? '#ff6ad5' : '#ffd47a';
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, col, 0, 0, 300, 0.28 + 0.08 * Math.sin(t * 2));
      ctx.globalCompositeOperation = 'source-over';
      // light pillar
      const beam = ctx.createLinearGradient(0, -40, 0, -520);
      beam.addColorStop(0, art.rgba(col, 0.4)); beam.addColorStop(1, art.rgba(col, 0));
      ctx.fillStyle = beam; ctx.fillRect(-7, -520, 14, 500);
      // rotating rings
      for (let i = 0; i < 3; i++) {
        ctx.save(); ctx.rotate(t * (i % 2 ? -0.4 : 0.32) + i * 0.9);
        ctx.strokeStyle = art.rgba(i === 1 ? col2 : col, 0.75); ctx.lineWidth = 3;
        ctx.setLineDash(isGate ? [34, 18] : [14, 12]);
        ctx.beginPath(); ctx.ellipse(0, 0, 86 - i * 15, 40 - i * 7, 0, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      ctx.setLineDash([]);
      // core object
      ctx.save(); ctx.rotate(Math.sin(t * 0.8) * 0.2);
      if (isGate) {
        const g = ctx.createLinearGradient(-46, 0, 46, 0);
        g.addColorStop(0, col); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, col2);
        ctx.strokeStyle = g; ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.ellipse(0, 0, 48, 78, 0, 0, TAU); ctx.stroke();
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath(); ctx.ellipse(0, 0, 34, 60, 0, 0, TAU); ctx.stroke();
        glow(ctx, '#ffffff', 0, 0, 70, 0.6 + 0.25 * Math.sin(t * 4));
      } else {
        const g = ctx.createLinearGradient(-28, -38, 28, 38);
        g.addColorStop(0, '#e9fbff'); g.addColorStop(0.5, col); g.addColorStop(1, '#1c6c8a');
        ctx.fillStyle = g; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, -44); ctx.lineTo(27, 0); ctx.lineTo(0, 44); ctx.lineTo(-27, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(6,22,36,0.65)';
        ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(14, 0); ctx.lineTo(0, 24); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill();
        glow(ctx, '#ffffff', 0, 0, 48, 0.65 + 0.25 * Math.sin(t * 3.4));
      }
      ctx.restore();
      // name
      ctx.font = '600 20px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(240,248,255,0.95)'; ctx.shadowColor = col; ctx.shadowBlur = 14;
      ctx.fillText(m.name, 0, 122);
      ctx.shadowBlur = 0; ctx.font = '500 13px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.fillStyle = 'rgba(210,232,250,0.75)';
      ctx.fillText('靠近后按 E 互动', 0, 144);
      ctx.restore();
    }
  };

  /* =====================================================================
   * ASTEROIDS / NPCS / PICKUPS
   * =================================================================== */
  E.drawAsteroids = function (ctx, visible) {
    for (const a of this.asteroids) {
      if (!a.alive || !visible(a.x, a.y)) continue;
      const sz = a.r * 2.6;
      if (a.crystal) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        glow(ctx, '#a98cff', a.x, a.y, a.r * 4.2, 0.2 + 0.08 * Math.sin(this.time * 2 + a.x * 0.01));
        ctx.restore();
      }
      ctx.save();
      ctx.translate(a.x, a.y); ctx.rotate(a.rot);
      ctx.drawImage(a.sprite, -sz / 2, -sz / 2, sz, sz);
      if (a.flash > 0) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, a.flash / 0.1) * 0.55;
        const g = art.getGlow(a.crystal ? '#d8c8ff' : '#ffe0b8');
        ctx.drawImage(g, -sz * 0.42, -sz * 0.42, sz * 0.84, sz * 0.84);
      }
      ctx.restore();
      if (a.hp < a.maxHp) {
        const w = Math.max(30, a.r * 1.4), x = a.x - w / 2, y = a.y - a.r - 14;
        ctx.fillStyle = 'rgba(4,8,16,0.65)'; ctx.fillRect(x - 1, y - 1, w + 2, 6);
        ctx.fillStyle = a.crystal ? '#b99cff' : '#ffcf8a';
        ctx.fillRect(x, y, w * clamp(a.hp / a.maxHp, 0, 1), 4);
      }
    }
  };
  E.drawNpcs = function (ctx, visible) {
    for (const n of this.npcs) {
      if (!visible(n.pos.x, n.pos.y)) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const bx = n.pos.x - Math.cos(n.angle) * n.size * 0.35, by = n.pos.y - Math.sin(n.angle) * n.size * 0.35;
      glow(ctx, n.hot, bx, by, n.size * 0.9, 0.32 + 0.1 * Math.sin(this.time * 6 + n.orbitA * 3));
      ctx.restore();
      ctx.save();
      ctx.translate(n.pos.x, n.pos.y); ctx.rotate(n.angle + PI / 2);
      const sz = n.size * VIS;
      ctx.globalAlpha = 0.92;
      ctx.drawImage(n.sprite, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
      ctx.save();
      ctx.font = '500 12px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(220,235,250,0.55)';
      ctx.fillText(n.name, n.pos.x, n.pos.y - n.size * 0.72 - 8);
      ctx.restore();
    }
  };
  const PICKUP_COLORS = { '矿产': '#ffc27a', '稀有': '#b99cff', '科技': '#6fe8ff', '能源': '#ff9d4d', '民生': '#8ef0b0', '工业': '#b8c8d8', '奢侈品': '#ffd47a', '违禁': '#ff6ad5', '秘宝': '#ffe9a8' };
  E.drawPickups = function (ctx, visible) {
    const t = this.time;
    for (const k of this.entities.pickups) {
      if (k.dead || !visible(k.x, k.y)) continue;
      if (k.life < 4 && Math.sin(t * 16) < 0) continue;
      let col = '#ffcf6e';
      if (k.kind === 'cargo') col = PICKUP_COLORS[(GOF.COMMODITIES[k.commodity] || {}).cat] || '#ffcf6e';
      else if (k.kind === 'heal') col = '#6effb0';
      else if (k.kind === 'missile') col = '#ffb25c';
      const pulse = 1 + 0.12 * Math.sin(t * 5 + k.uid);
      ctx.save();
      ctx.translate(k.x, k.y + Math.sin(t * 2.4 + k.uid) * 3);
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, col, 0, 0, 54 * pulse, 0.55);
      ctx.globalCompositeOperation = 'source-over';
      ctx.rotate(t * 0.9 + k.uid);
      ctx.strokeStyle = art.rgba(col, 0.9); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(14, 0); ctx.lineTo(0, 14); ctx.lineTo(-14, 0); ctx.closePath(); ctx.stroke();
      ctx.rotate(-(t * 0.9 + k.uid));
      ctx.fillStyle = col;
      if (k.kind === 'cargo') {
        ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(6, -2.5); ctx.lineTo(6, 3.5); ctx.lineTo(0, 7); ctx.lineTo(-6, 3.5); ctx.lineTo(-6, -2.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(-1.4, -4, 2.8, 8);
      } else if (k.kind === 'heal') {
        ctx.fillRect(-2.6, -7, 5.2, 14); ctx.fillRect(-7, -2.6, 14, 5.2);
      } else if (k.kind === 'missile') {
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(4, 2); ctx.lineTo(0, 8); ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  };

  /* =====================================================================
   * SHIPS
   * =================================================================== */
  E.drawAllies = function (ctx, visible) {
    const t = this.time;
    for (const a of this.allies) {
      if (!visible(a.pos.x, a.pos.y)) continue;
      const warping = a.warpIn > 0;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, '#7fd8ff', a.pos.x - Math.cos(a.angle) * a.size * 0.35, a.pos.y - Math.sin(a.angle) * a.size * 0.35, a.size * 0.85, warping ? 0.5 : 0.34 + 0.08 * Math.sin(t * 6 + a.offX));
      ctx.restore();
      ctx.save();
      ctx.translate(a.pos.x, a.pos.y);
      if (warping) { ctx.globalAlpha = clamp(1 - a.warpIn / 0.7, 0.25, 1); ctx.scale(1 + a.warpIn * 0.8, 1 + a.warpIn * 0.8); }
      ctx.rotate(a.angle + PI / 2);
      const sz = a.size * VIS;
      ctx.drawImage(a.sprite, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
      if (!warping) {
        // friendly marker chevron
        ctx.save(); ctx.strokeStyle = a.wingman ? 'rgba(110,255,176,0.7)' : 'rgba(127,216,255,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(a.pos.x - 5, a.pos.y - a.size * 0.62 - 10); ctx.lineTo(a.pos.x, a.pos.y - a.size * 0.62 - 16); ctx.lineTo(a.pos.x + 5, a.pos.y - a.size * 0.62 - 10); ctx.stroke();
        ctx.restore();
        if (a.wingman) {
          ctx.save();
          ctx.font = '600 11px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(170,240,215,0.8)'; ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 4;
          ctx.fillText(a.name, a.pos.x, a.pos.y + a.size * 0.62 + 14);
          ctx.restore();
        }
      }
    }
  };
  E.drawEnemies = function (ctx, visible) {
    const t = this.time;
    for (const e of this.entities.enemies) {
      if (e.dead || !visible(e.pos.x, e.pos.y)) continue;
      const sz = e.size * VIS;
      const warping = e.warpIn > 0;
      // boss aura under
      if (e.boss) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const ph = e.bossState.phase;
        glow(ctx, e.color, e.pos.x, e.pos.y, e.radius * 5.5, 0.22 + ph * 0.05 + 0.05 * Math.sin(t * 2.4));
        if (e.bossState.charge && e.bossState.charge.mode === 'tele') {
          const c = e.bossState.charge;
          ctx.strokeStyle = `rgba(255,80,80,${0.35 + 0.35 * Math.sin(t * 26)})`;
          ctx.lineWidth = 3; ctx.setLineDash([22, 16]); ctx.lineDashOffset = -t * 80;
          ctx.beginPath(); ctx.moveTo(e.pos.x, e.pos.y); ctx.lineTo(e.pos.x + c.dx * 950, e.pos.y + c.dy * 950); ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = `rgba(255,60,60,${0.16 + 0.08 * Math.sin(t * 26)})`; ctx.lineWidth = e.radius * 1.4;
          ctx.beginPath(); ctx.moveTo(e.pos.x, e.pos.y); ctx.lineTo(e.pos.x + c.dx * 950, e.pos.y + c.dy * 950); ctx.stroke();
        }
        ctx.restore();
      }
      // elite aura
      if (e.elite && !warping) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        glow(ctx, '#ffd47a', e.pos.x, e.pos.y, e.radius * 3.8, 0.26 + 0.1 * Math.sin(t * 4 + e.uid));
        ctx.strokeStyle = `rgba(255,212,122,${0.55 + 0.25 * Math.sin(t * 5 + e.uid)})`;
        ctx.lineWidth = 1.8; ctx.setLineDash([7, 6]); ctx.lineDashOffset = t * 26;
        ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, e.radius * 1.55, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        ctx.save();
        ctx.font = '700 11px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,228,160,0.95)'; ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
        ctx.fillText(e.name, e.pos.x, e.pos.y - e.size * 0.58 - 25);
        ctx.restore();
      }
      // warp-in portal
      if (warping) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const k = clamp(e.warpIn / (e.boss ? 1.1 : 0.75), 0, 1);
        ctx.strokeStyle = art.rgba(e.color, 0.6 * k); ctx.lineWidth = 2 + k * 3;
        ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, e.radius * (0.6 + (1 - k) * 2.2), 0, TAU); ctx.stroke();
        ctx.restore();
      }
      // sniper telegraph
      if (e.chargeShot) {
        const c = e.chargeShot, prog = 1 - clamp(c.t / c.dur, 0, 1);
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const ex = e.pos.x + Math.cos(c.angle) * c.len, ey = e.pos.y + Math.sin(c.angle) * c.len;
        const lg = ctx.createLinearGradient(e.pos.x, e.pos.y, ex, ey);
        lg.addColorStop(0, art.rgba(e.color, 0.15 + prog * 0.4)); lg.addColorStop(1, art.rgba(e.color, 0.02));
        ctx.strokeStyle = lg; ctx.lineWidth = 1.5 + prog * 2;
        ctx.beginPath(); ctx.moveTo(e.pos.x, e.pos.y); ctx.lineTo(ex, ey); ctx.stroke();
        glow(ctx, e.color, e.pos.x + Math.cos(c.angle) * e.radius * 0.6, e.pos.y + Math.sin(c.angle) * e.radius * 0.6, 20 + prog * 40, 0.5 + prog * 0.5);
        ctx.restore();
      }
      // engine glow
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const hot = (art.SHIP_META[e.art] || {}).hot || e.color;
      glow(ctx, hot, e.pos.x - Math.cos(e.angle) * e.size * 0.36, e.pos.y - Math.sin(e.angle) * e.size * 0.36, e.size * 0.68, warping ? 0.2 : 0.3);
      ctx.restore();
      // sprite
      ctx.save();
      ctx.translate(e.pos.x, e.pos.y);
      if (warping) { const k = clamp(e.warpIn / (e.boss ? 1.1 : 0.75), 0, 1); ctx.globalAlpha = clamp(1 - k * 0.75, 0.2, 1); ctx.scale(0.55 + (1 - k) * 0.45 + k * 0.4, 0.55 + (1 - k) * 0.45 + k * 0.4); }
      ctx.rotate(e.angle + PI / 2);
      const img = e.hitFlash > 0 ? enemySprite(e.art, true) : enemySprite(e.art, false);
      ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
      // shield hit flash
      if (e.shieldFlash > 0) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(120,230,255,${clamp(e.shieldFlash / 0.12, 0, 1) * 0.8})`; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(e.pos.x, e.pos.y, e.radius * 1.35, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      // enemy health bar
      if (!e.boss && !warping && (e.hp < e.maxHp || e.shield < e.maxShield || e === this.target)) {
        const w = Math.max(36, e.radius * 2.3), x = e.pos.x - w / 2, y = e.pos.y - e.size * 0.58 - 13;
        ctx.save();
        ctx.fillStyle = 'rgba(4,8,16,0.72)'; roundRect(ctx, x - 2, y - 2, w + 4, 8, 3); ctx.fill();
        if (e.maxShield > 0 && e.shield > 0) { ctx.fillStyle = '#5fd8ff'; ctx.fillRect(x, y, w * clamp(e.shield / e.maxShield, 0, 1), 4); }
        ctx.fillStyle = e === this.target ? '#ffd47a' : '#ff5a5a';
        ctx.fillRect(x, y, w * clamp(e.hp / e.maxHp, 0, 1), 4);
        ctx.restore();
      }
      if (e.boss && !warping) {
        // phase pips
        ctx.save(); ctx.font = '600 12px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,220,230,0.85)';
        ctx.fillText(e.bossState.phase > 0 ? `阶段 ${e.bossState.phase + 1}` : (e.def.title || ''), e.pos.x, e.pos.y + e.size * 0.55 + 22);
        ctx.restore();
      }
    }
  };

  E.drawPlayer = function (ctx) {
    const p = this.player, st = this.stats, t = this.time;
    const meta = art.SHIP_META[this.state.ship] || art.SHIP_META.phoenix;
    const boosting = (this.keys.ShiftLeft || this.keys.ShiftRight) && this.boostEnergy > 1 && !p.dead;
    const sz = st.size * VIS;
    // engine flame (world coords, behind ship)
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const flick = 0.8 + 0.25 * Math.sin(t * 42 + p.pos.x * 0.1);
    for (const ex of (meta.exhaust || [[0, 92, 10]])) {
      const w = this.engineWorldPos(p, ex[0], ex[1], ex[2]);
      const ww = ex[2] * w.sc * 2.4;
      const fl = boosting ? 3.2 : 1.25;
      glow(ctx, meta.hot, w.x + w.dirX * ww * 0.4 * fl, w.y + w.dirY * ww * 0.4 * fl, ww * 3.2 * fl * flick, boosting ? 0.95 : 0.85);
      glow(ctx, '#ffffff', w.x + w.dirX * ww * 0.2 * fl, w.y + w.dirY * ww * 0.2 * fl, ww * 1.5 * flick, 0.8);
    }
    // soft ship aura
    if (p.shield > 0) glow(ctx, '#5fe8ff', p.pos.x, p.pos.y, p.radius * 5, 0.08 + (this.invuln > 1.2 ? 0.14 : 0));
    ctx.restore();
    // shield bubble
    if (this.invuln > 0 && !p.dead) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const a = clamp(this.invuln / 1.5, 0, 1);
      ctx.strokeStyle = `rgba(120,235,255,${0.25 + 0.5 * a})`; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, p.radius * 1.9 + Math.sin(t * 10) * 2, 0, TAU); ctx.stroke();
      ctx.fillStyle = `rgba(95,232,255,${0.06 + 0.06 * a})`; ctx.fill();
      ctx.restore();
    }
    if (this.shieldFlash > 0 && p.shield > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(140,240,255,${clamp(this.shieldFlash / 0.16, 0, 1) * 0.7})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.pos.x, p.pos.y, p.radius * 2.1, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    // sprite
    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);
    ctx.rotate(p.angle + PI / 2);
    const img = art.getShip(this.state.ship);
    ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
    ctx.restore();
    // hull hit flash
    if (this.hitFlash > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      glow(ctx, '#ff5a4a', p.pos.x, p.pos.y, p.radius * 4.5, clamp(this.hitFlash / 0.2, 0, 1) * 0.55);
      ctx.restore();
    }
    // pulse ring
    if (this.pulseRing) {
      const pr = this.pulseRing, k = pr.t / pr.dur;
      const r = 14 + (1 - Math.pow(1 - k, 2.4)) * 280;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(120,240,255,${(1 - k) * 0.85})`; ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.5})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r * 0.86, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  };

  E.drawMissiles = function (ctx) {
    for (const m of this.missiles) {
      if (m.dead) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, '#ffb25c', m.x, m.y, 42, 0.75);
      ctx.globalCompositeOperation = 'source-over';
      ctx.translate(m.x, m.y); ctx.rotate(m.angle + PI / 2);
      ctx.fillStyle = '#e8eef6';
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(4.5, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-4.5, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff9d4d'; ctx.beginPath(); ctx.moveTo(-3.5, 5); ctx.lineTo(0, 12); ctx.lineTo(3.5, 5); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  };

  /* =====================================================================
   * BULLETS / TARGET / TEXTS
   * =================================================================== */
  E.drawBullets = function (ctx) {
    const t = this.time;
    // player + ally bullets
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const b of this.entities.bullets) {
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const nx = b.vx / sp, ny = b.vy / sp;
      const len = b.weapon === 'rail' ? 76 : b.weapon === 'plasma' ? 16 : b.weapon === 'scatter' ? 14 : b.weapon === 'pulse' ? 24 : b.weapon === 'nova' ? 30 : 20;
      const w = b.weapon === 'rail' ? 5.5 : b.size * 1.5;
      ctx.strokeStyle = b.color; ctx.globalAlpha = 0.85;
      ctx.lineWidth = w * 0.55; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - nx * len, b.y - ny * len); ctx.stroke();
      ctx.globalAlpha = 1; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, w * 0.25);
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - nx * len * 0.55, b.y - ny * len * 0.55); ctx.stroke();
      glow(ctx, b.color, b.x, b.y, b.size * (b.crit ? 9 : 6.5), 0.9);
      if (b.weapon === 'rail') glow(ctx, '#ffffff', b.x, b.y, 26, 0.8);
    }
    ctx.restore();
    // enemy bullets
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const b of this.entities.ebullets) {
      const sp = Math.hypot(b.vx, b.vy) || 1, nx = b.vx / sp, ny = b.vy / sp;
      if (b.kind === 'rail') {
        ctx.strokeStyle = b.color; ctx.globalAlpha = 0.9; ctx.lineWidth = b.size * 1.1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - nx * 64, b.y - ny * 64); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = b.size * 0.45;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - nx * 42, b.y - ny * 42); ctx.stroke();
        glow(ctx, b.color, b.x, b.y, b.size * 6, 0.9); ctx.globalAlpha = 1;
      } else {
        const pulse = 1 + 0.1 * Math.sin(t * 14 + b.x * 0.05);
        glow(ctx, b.color, b.x, b.y, b.size * 5.2 * pulse, 0.85);
        ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.95;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.size * 0.52, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  };
  E.drawTarget = function (ctx) {
    const e = this.target;
    if (!e || e.dead) return;
    if (e.warpIn > 0.3) return;
    const t = this.time, r = e.radius * 1.55 + 12;
    ctx.save();
    ctx.translate(e.pos.x, e.pos.y);
    ctx.strokeStyle = e.boss ? 'rgba(255,150,160,0.9)' : 'rgba(255,220,130,0.92)';
    ctx.lineWidth = 2.2; ctx.shadowColor = e.boss ? '#ff6a7a' : '#ffd47a'; ctx.shadowBlur = 8;
    const spin = t * 0.5, seg = 0.42;
    for (let i = 0; i < 4; i++) {
      const a0 = spin + i * PI / 2 + 0.35;
      ctx.beginPath(); ctx.arc(0, 0, r, a0, a0 + seg); ctx.stroke();
    }
    // ticks
    ctx.beginPath();
    ctx.moveTo(0, -r - 6); ctx.lineTo(0, -r - 15); ctx.moveTo(0, r + 6); ctx.lineTo(0, r + 15);
    ctx.stroke();
    ctx.restore();
    // name plate
    const nm = e.boss ? `${e.name}` : `${e.name}`;
    ctx.save();
    ctx.font = '600 13px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,236,190,0.95)'; ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 5;
    ctx.fillText(nm, e.pos.x, e.pos.y - e.size * 0.58 - 22);
    ctx.restore();
  };
  E.drawTexts = function (ctx) {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of this.entities.texts) {
      const a = clamp(t.life / t.maxLife * 1.6, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = `700 ${t.size}px Bahnschrift, "Microsoft YaHei", sans-serif`;
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(4,8,16,0.8)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  };

  /* =====================================================================
   * PARTICLES
   * =================================================================== */
  E.drawParticles = function (ctx, layer, visible) {
    const arr = this.entities.particles;
    // under layer (smoke, rock)
    if (layer === 'under') {
      for (const p of arr) {
        if (p.layer !== 'under' || p.life <= 0) continue;
        if (!visible(p.x, p.y)) continue;
        const k = clamp(p.life / p.maxLife, 0, 1);
        if (p.type === 'smoke') {
          const sz = p.size * (1 + (1 - k) * (p.grow || 1.5) * 0.6);
          ctx.globalAlpha = k * (p.alpha || 0.45);
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, sz * 0.5, 0, TAU); ctx.fill();
        } else if (p.type === 'rock') {
          ctx.globalAlpha = k;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
          ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.75);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
      return;
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of arr) {
      if (p.layer !== 'add' || p.life <= 0) continue;
      if (!visible(p.x, p.y)) continue;
      const k = clamp(p.life / p.maxLife, 0, 1);
      if (p.type === 'glow') {
        const sz = p.size * (1 + (1 - k) * (p.grow || 1) * 0.55);
        glow(ctx, p.color, p.x, p.y, sz, k * (p.alpha || 0.9));
      } else if (p.type === 'spark') {
        ctx.globalAlpha = k; ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(0.6, p.size * (0.4 + k * 0.6)); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - (p.vx || 0) * 0.04, p.y - (p.vy || 0) * 0.04); ctx.stroke();
      } else if (p.type === 'streak') {
        ctx.globalAlpha = k * 0.7; ctx.strokeStyle = p.color; ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - Math.cos(p.angle || 0) * 46, p.y - Math.sin(p.angle || 0) * 46); ctx.stroke();
      } else if (p.type === 'ring') {
        const s = p.startSize || p.size || 10, e = p.grow || s * 4;
        const r = s + (1 - k) * (e - s);
        ctx.globalAlpha = k * 0.85; ctx.strokeStyle = p.color; ctx.lineWidth = 1.5 + k * 3.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
        ctx.globalAlpha = k * 0.35; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.06, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  };

  /* =====================================================================
   * SCREEN-SPACE FX
   * =================================================================== */
  E.drawScreenFx = function (ctx) {
    const W = this.W, H = this.H, p = this.player, t = this.time;
    // low hull pulsing vignette + damage flash
    let danger = 0;
    if (p && !p.dead) {
      const hr = p.hull / this.stats.maxHull;
      if (hr < 0.3) danger = (0.3 - hr) / 0.3 * (0.55 + 0.25 * Math.sin(t * 7));
    }
    const red = clamp(this.damageFlash * 0.55 + danger * 0.5, 0, 0.75);
    if (red > 0.01) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(255,40,40,0)'); g.addColorStop(1, `rgba(255,30,30,${red})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (this.shieldFlash > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, 'rgba(80,220,255,0)'); g.addColorStop(1, `rgba(80,220,255,${clamp(this.shieldFlash * 1.2, 0, 0.36)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (this.slowmoT > 0 && p && !p.dead) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(0,20,50,0)'); g.addColorStop(1, 'rgba(0,10,30,0.45)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    // off-screen objective indicator
    const info = this.getObjectiveInfo();
    if (info.target) {
      const s = this.toScreen(info.target.x, info.target.y);
      const margin = 64;
      const inside = s.x > margin && s.x < W - margin && s.y > margin && s.y < H - margin;
      if (!inside) {
        const cx = W / 2, cy = H / 2;
        let dx = s.x - cx, dy = s.y - cy;
        const kx = (W / 2 - margin) / Math.max(1, Math.abs(dx)), ky = (H / 2 - margin) / Math.max(1, Math.abs(dy));
        const k = Math.min(kx, ky);
        const ex = cx + dx * k, ey = cy + dy * k;
        const ang = Math.atan2(dy, dx);
        let col = '#ffd47a';
        if (info.target.kind === 'dock') col = '#5fe8ff';
        else if (info.target.kind === 'interact') col = '#c08cff';
        else if (info.targetSysId === 'rift') col = '#ff6ad5';
        const distM = Math.round(Math.hypot(info.target.x - p.pos.x, info.target.y - p.pos.y) / 8);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.globalCompositeOperation = 'lighter';
        glow(ctx, col, 0, 0, 70 + 8 * Math.sin(t * 4), 0.5);
        ctx.globalCompositeOperation = 'source-over';
        ctx.rotate(ang);
        ctx.fillStyle = col; ctx.strokeStyle = 'rgba(10,16,26,0.85)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(17, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.rotate(-ang);
        ctx.font = '600 12px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(235,245,255,0.9)'; ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 5;
        ctx.fillText(`${distM > 999 ? (distM / 1000).toFixed(1) + 'k' : distM}m`, 0, 28);
        ctx.restore();
      }
    }
  };
  E.drawCursor = function (ctx) {
    if (this.mode !== 'flight') return;
    const m = this.mouse, t = this.time;
    const locked = this.target && !this.target.dead;
    const col = locked ? '#ffd47a' : '#bfeaff';
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.55; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, 17, t * 0.8, t * 0.8 + PI * 0.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 17, t * 0.8 + PI, t * 0.8 + PI * 1.6); ctx.stroke();
    ctx.globalAlpha = 0.95; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-22, 0); ctx.lineTo(-14, 0); ctx.moveTo(22, 0); ctx.lineTo(14, 0);
    ctx.moveTo(0, -22); ctx.lineTo(0, -14); ctx.moveTo(0, 22); ctx.lineTo(0, 14);
    ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, TAU); ctx.fill();
    ctx.restore();
  };

  /* =====================================================================
   * WARP SEQUENCE
   * =================================================================== */
  E.drawWarpScene = function (ctx) {
    const W = this.W, H = this.H, w = this.warp, t = this.time;
    if (!w) return;
    // draw frozen-ish world behind
    const cam = this.cam, z = cam.zoom;
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-cam.x, -cam.y);
    this.drawParticles(ctx, 'add', () => true);
    ctx.restore();
    const k = clamp(w.t / w.dur, 0, 1);
    const flash = Math.max(0, 1 - Math.abs(w.t - 1.05) / 0.28);
    // tunnel fade
    const dark = clamp(Math.sin(Math.min(1, w.t / 0.55) * PI * 0.5), 0, 1) * (1 - clamp((w.t - 1.7) / 0.5, 0, 1) * 0.7);
    ctx.fillStyle = `rgba(2,6,16,${0.55 * dark})`; ctx.fillRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const alpha = clamp(dark * 1.1, 0, 1);
    // radial vortex glow
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.62);
    g.addColorStop(0, `rgba(220,245,255,${0.9 * alpha * (0.5 + flash)})`);
    g.addColorStop(0.12, `rgba(95,200,255,${0.5 * alpha})`);
    g.addColorStop(0.45, `rgba(70,90,255,${0.22 * alpha})`);
    g.addColorStop(1, 'rgba(20,10,60,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // streaks flying outward
    const maxR = Math.hypot(W, H) * 0.6;
    const n = 120;
    for (let i = 0; i < n; i++) {
      const seed = i * 97.13;
      const ang = (i / n) * TAU + Math.sin(seed) * 0.25;
      const speed = 0.55 + ((i * 37) % 50) / 60;
      const u = ((t * speed * 0.9 + (i % 17) * 0.11) % 1);
      const r0 = u * u * maxR, r1 = r0 + 26 + u * 150;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const a = alpha * u;
      ctx.strokeStyle = i % 5 === 0 ? `rgba(255,255,255,${a})` : i % 3 === 0 ? `rgba(120,225,255,${a * 0.9})` : `rgba(150,120,255,${a * 0.75})`;
      ctx.lineWidth = 1 + u * 2.6;
      ctx.beginPath(); ctx.moveTo(cx + ca * (r0 + 40), cy + sa * (r0 + 40)); ctx.lineTo(cx + ca * (r1 + 60), cy + sa * (r1 + 60)); ctx.stroke();
    }
    ctx.restore();
    if (flash > 0.01) { ctx.fillStyle = `rgba(225,245,255,${flash * 0.92})`; ctx.fillRect(0, 0, W, H); }
    // destination label
    const target = GOF.SYSTEMS[w.target];
    const la = clamp(Math.sin(Math.min(1, k * 1.15) * PI), 0, 1);
    ctx.save();
    ctx.globalAlpha = la; ctx.textAlign = 'center';
    ctx.font = '600 14px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.fillStyle = 'rgba(140,225,255,0.85)';
    ctx.fillText('WARP DRIVE // 曲率跃迁', cx, cy - 44);
    ctx.font = '700 46px Bahnschrift, "Microsoft YaHei", sans-serif'; ctx.fillStyle = '#f2fbff';
    ctx.shadowColor = '#5fe8ff'; ctx.shadowBlur = 24;
    ctx.fillText(target.name, cx, cy + 18);
    ctx.shadowBlur = 0;
    ctx.font = '500 15px Bahnschrift, sans-serif'; ctx.fillStyle = 'rgba(170,215,240,0.8)';
    ctx.fillText(target.en, cx, cy + 48);
    ctx.restore();
  };
})();
