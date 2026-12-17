/* =========================================================================
 * game.js — core simulation: flight, combat, story, economy, persistence
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  const { clamp, lerp, TAU, fmtNum } = GOF.util;
  const U = () => GOF.util;
  const SAVE_KEY = 'gof2_reforged_save_v1';

  const angDiff = (a, b) => {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    return d;
  };
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const rnd = (a, b) => a + Math.random() * (b - a);

  class Engine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.W = window.innerWidth; this.H = window.innerHeight; this.dpr = 1;
      this.mode = 'title';
      this.time = 0; this.nowMs = 0; this.lastTs = 0;
      this.state = this.freshState();
      this.keys = {}; this.pressed = {};
      this.mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2, down: false, rdown: false };
      this.cam = { x: 0, y: 0, zoom: 1, shake: 0, shx: 0, shy: 0 };
      this.player = null; this.stats = null;
      this.system = null; this.station = null; this.bg = null;
      this.asteroids = []; this.npcs = []; this.allies = []; this.markers = []; this.missiles = [];
      this.entities = { enemies: [], bullets: [], ebullets: [], pickups: [], particles: [], texts: [] };
      this.target = null; this.timers = []; this.stepRt = this.makeStepRt();
      this.heat = 0; this.overheated = false; this.shootCd = 0; this.missileCd = 0; this.pulseCd = 0;
      this.pulseRing = null; this.boostEnergy = 100; this.sinceShot = 9; this.sinceHit = 9;
      this.invuln = 0; this.deathTimer = 0; this.damageFlash = 0; this.shieldFlash = 0;
      this.hitFlash = 0; this.slowmoT = 0; this.combo = { n: 0, t: 0 };
      this.pulseRecoil = 0; this.hitMarker = 0; this.hitMarkerCrit = false; this.killFlash = 0; this.hitStop = 0;
      this.boostVis = 0; this.aimBloom = 0; this.hitDir = null; this.hitDirT = 0; this._wasBoosting = false; this.critChain = 0;
      this.dodgeCd = 0; this.dodgeT = 0; this.dodgeDir = { x: 0, y: 1 }; this._boostingNow = false; this._shieldRegenOn = false;
      this.market = { stock: {}, stationId: null };
      this.rift = { wave: 0, active: false, timer: 2.2, inited: false };
      this.warp = null; this.deathInfo = null;
      this.event = null; this.eventTimer = 42 + Math.random() * 22; this._medalCheckT = 0;
      this.ambientTimer = 20; this.contractCd = 0; this.warnCd = 0; this.titleT = 0; this.titleReady = false;
      this.exitCooldown = 0; this.saveCooldown = 0;
      this.bindInput();
    }

    /* =====================================================================
     * STATE
     * =================================================================== */
    freshState() {
      return {
        version: 1, credits: 4000, xp: 0, level: 1,
        ship: 'phoenix', ownedShips: ['phoenix'], weapons: ['pulse'], weapon: 'pulse',
        upgrades: { weapon: 0, shield: 0, engine: 0, hull: 0 },
        cargo: {},
        chapter: 0, step: 0, flags: {},
        unlocked: { cinder: true, terra: true, redrock: true, frost: true, aurum: true },
        discovered: { cinder: true, terra: true, redrock: true, frost: true, aurum: true },
        shipUnlocked: ['phoenix', 'kestrel', 'anvil'],
        contracts: { available: [], active: [], nextId: 1 },
        lastStation: 'dawn', currentSystem: 'cinder',
        stats: { kills: 0, creditsEarned: 0, jumps: 0, playTime: 0, deaths: 0, missions: 0, contracts: 0, shots: 0, trades: 0 },
        marketStock: {}, medals: [], wingmen: [], repairKits: 1,
        gameComplete: false, riftBest: 0, missiles: 6, created: Date.now(),
      };
    }
    hasSave() { return !!this.loadSave(); }
    loadSave() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return null;
        const s = JSON.parse(raw);
        if (!s || s.version !== 1) return null;
        return s;
      } catch (e) { return null; }
    }
    saveGame() {
      if (!this.state) return;
      try {
        if (this.player && !this.player.dead) this.state.missiles = Math.max(0, this.state.missiles);
        localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
      } catch (e) { /* storage unavailable */ }
    }
    wipeSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }

    makeStepRt() {
      return { started: false, kills: 0, wave: -1, spawned: false, waveDelay: 0, awaitingDialogue: false, completeDelay: 0, done: false, triggered: false, marker: null, stepRef: '' };
    }

    /* =====================================================================
     * STATS
     * =================================================================== */
    calcStatsFor(shipId, level, upgrades) {
      const ship = GOF.SHIPS[shipId] || GOF.SHIPS.phoenix;
      const lv = (level != null ? level : this.state.level) - 1;
      const u = upgrades || this.state.upgrades;
      const lm = 1 + 0.04 * lv;
      return {
        ship,
        maxHull: Math.round(ship.hull * (1 + 0.15 * u.hull) * lm),
        maxShield: Math.round(ship.shield * (1 + 0.16 * u.shield) * lm),
        regen: ship.regen * (1 + 0.18 * u.shield) * lm,
        speed: ship.speed * (1 + 0.06 * u.engine),
        accel: ship.accel * (1 + 0.06 * u.engine),
        cargo: ship.cargo,
        maxMissiles: ship.missiles,
        dmgMult: ship.dmg * (1 + 0.1 * u.weapon) * lm,
        crit: 0.05 + (ship.crit || 0) + 0.02 * u.weapon,
        radius: { phoenix: 20, kestrel: 18, anvil: 24, wraith: 21, aegis: 26, eternal: 26 }[shipId] || 20,
        size: { phoenix: 48, kestrel: 46, anvil: 56, wraith: 49, aegis: 60, eternal: 60 }[shipId] || 48,
        range: { kestrel: 1, phoenix: 1, anvil: 1, wraith: 1.03, aegis: 1, eternal: 1.05 }[shipId] || 1,
      };
    }
    refreshStats(mode) {
      const old = this.stats;
      this.stats = this.calcStatsFor(this.state.ship);
      if (!this.player) return;
      if (mode === 'full') {
        this.player.hull = this.stats.maxHull;
        this.player.shield = this.stats.maxShield;
      } else if (mode === 'add' && old) {
        const dh = this.stats.maxHull - old.maxHull, ds = this.stats.maxShield - old.maxShield;
        this.player.hull = Math.min(this.stats.maxHull, this.player.hull + Math.max(0, dh));
        this.player.shield = Math.min(this.stats.maxShield, this.player.shield + Math.max(0, ds) + this.stats.maxShield * 0.15);
      }
      this.player.radius = this.stats.radius; this.player.size = this.stats.size;
    }
    xpNeed() { return GOF.xpForLevel(this.state.level); }
    rank() { return GOF.rankFor(this.state.level); }

    addCredits(n) {
      n = Math.round(n);
      this.state.credits += n;
      if (n > 0) this.state.stats.creditsEarned += n;
    }
    addXp(n) {
      if (!n) return;
      this.state.xp += n;
      let leveled = 0;
      while (this.state.xp >= this.xpNeed()) {
        this.state.xp -= this.xpNeed();
        this.state.level++;
        leveled++;
        if (this.state.level > 60) break;
      }
      if (leveled > 0) {
        this.refreshStats('add');
        if (this.mode === 'flight') {
          this.audio().sfx('levelUp');
          this.banner({ kicker: 'LEVEL UP // 等级提升', title: `Lv.${this.state.level} · ${this.rank()}`, sub: '全属性提升 · 护盾已部分回充', tone: 'level', duration: 2.6 });
          this.feed(`等级提升至 Lv.${this.state.level}（+${leveled}）`, 'reward', 4);
          if (this.player) this.ringAt(this.player.pos.x, this.player.pos.y, '#ffd47a', 120);
        }
      }
    }
    cargoUsed() { let n = 0; for (const k in this.state.cargo) n += this.state.cargo[k] || 0; return n; }
    cargoFree() { return (this.stats ? this.stats.cargo : this.calcStatsFor(this.state.ship).cargo) - this.cargoUsed(); }
    addCargo(id, qty) {
      if (!GOF.COMMODITIES[id]) return 0;
      const free = this.cargoFree();
      const n = Math.max(0, Math.min(qty, free));
      if (n > 0) this.state.cargo[id] = (this.state.cargo[id] || 0) + n;
      return n;
    }
    removeCargo(id, qty) {
      const cur = this.state.cargo[id] || 0;
      const n = Math.min(cur, qty);
      if (n <= 0) return 0;
      if (cur - n <= 0) delete this.state.cargo[id]; else this.state.cargo[id] = cur - n;
      return n;
    }
    reservedQty(id) {
      let n = 0;
      for (const c of this.state.contracts.active) if (c.type === 'delivery' && c.commodity === id) n += c.qty;
      return n;
    }
    sellableQty(id) { return Math.max(0, (this.state.cargo[id] || 0) - this.reservedQty(id)); }

    /* helper wrappers */
    audio() { return GOF.audio; }
    feed(text, kind, ttl) { if (GOF.UI) GOF.UI.feed(text, kind, ttl); }
    banner(opts) { if (GOF.UI) GOF.UI.banner(opts); }
    after(delay, fn) { this.timers.push({ t: delay, fn }); }

    /* =====================================================================
     * INPUT
     * =================================================================== */
    bindInput() {
      window.addEventListener('keydown', (e) => {
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
          if (this.mode === 'flight' || this.mode === 'warp') e.preventDefault();
        }
        if (e.repeat) return;
        this.keys[e.code] = true;
        if (this.mode === 'flight') {
          this.pressed[e.code] = true;
          if (e.code === 'Tab' || e.code === 'KeyM') { e.preventDefault(); if (GOF.UI) GOF.UI.openMap(); }
          else if (e.code === 'Escape' || e.code === 'KeyP') { if (GOF.UI) GOF.UI.openPause(); }
        }
      });
      window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
      window.addEventListener('blur', () => { this.keys = {}; this.mouse.down = false; this.mouse.rdown = false; });
      window.addEventListener('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; });
      window.addEventListener('mousedown', (e) => {
        if (this.mode !== 'flight') return;
        if (e.target && e.target.closest && e.target.closest('.overlay, .screen:not(.hidden), button, .modal')) return;
        if (e.button === 0) this.mouse.down = true;
        if (e.button === 2) { this.mouse.rdown = true; e.preventDefault(); }
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) this.mouse.down = false;
        if (e.button === 2) this.mouse.rdown = false;
      });
      window.addEventListener('contextmenu', (e) => { if (this.mode === 'flight') e.preventDefault(); });
      window.addEventListener('wheel', (e) => {
        if (this.mode !== 'flight') return;
        if (Math.abs(e.deltaY) > 8) this.cycleWeapon(e.deltaY > 0 ? 1 : -1);
      }, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.mode === 'flight' && GOF.UI) GOF.UI.openPause();
      });
    }
    clearInputs() { this.keys = {}; this.pressed = {}; this.mouse.down = false; this.mouse.rdown = false; }
    resize(w, h, dpr) {
      this.W = w; this.H = h; this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      if (this.stats) this.cam.zoom = this.zoomBase();
    }
    zoomBase() { return clamp(Math.min(this.W / 1440, this.H / 900), 0.72, 1.22); }
    worldMouse() {
      const p = this.player;
      if (!p) return { x: this.cam.x, y: this.cam.y, z: 0 };
      const nd = this.noseDir();
      return { x: p.pos.x + nd.x * 900, y: p.pos.y + nd.y * 900, z: (p.pos.z || 0) + nd.z * 900 };
    }
    toScreen(x, y) {
      return { x: (x - this.cam.x) * this.cam.zoom + this.W / 2, y: (y - this.cam.y) * this.cam.zoom + this.H / 2 };
    }

    /* =====================================================================
     * GAME START / CONTINUE
     * =================================================================== */
    ensurePlayer(x, y) {
      this.refreshStats('full');
      this.player = {
        pos: { x: x || 0, y: y != null ? y : 560, z: 0 }, vel: { x: 0, y: 0, z: 0 }, angle: -Math.PI / 2, pitch: 0, roll: 0,
        yawVel: 0, pitchVel: 0, hull: this.stats.maxHull, shield: this.stats.maxShield, radius: this.stats.radius, size: this.stats.size,
        dead: false, trailT: 0,
      };
      this.aimTarget = null;
    }
    startNewGame() {
      this.state = this.freshState();
      this.player = null; this.ensurePlayer(0, 620);
      this.state.missiles = this.stats.maxMissiles;
      this.stats = this.calcStatsFor(this.state.ship);
      this.mode = 'flight';
      this.bg = null; this.warp = null;
      if (GOF.UI) GOF.UI.hideTitle();
      this.audio().setMode('calm');
      this.loadSystem('cinder', { silent: false, skipStep: true });
      this.saveGame();
      const intro = GOF.DIALOGUES.intro;
      if (GOF.UI) GOF.UI.showDialogue(intro, () => { this.beginCurrentStepForSystem(true); this.saveGame(); });
    }
    continueGame() {
      const s = this.loadSave();
      if (!s) { this.startNewGame(); return; }
      const base = this.freshState();
      this.state = Object.assign(base, s);
      this.state.upgrades = Object.assign(base.upgrades, s.upgrades || {});
      this.state.stats = Object.assign(base.stats, s.stats || {});
      this.state.contracts = Object.assign(base.contracts, s.contracts || {});
      this.state.marketStock = s.marketStock || {};
      this.state.medals = Array.isArray(s.medals) ? s.medals : [];
      this.state.wingmen = Array.isArray(s.wingmen) ? s.wingmen : [];
      this.state.stats.trades = this.state.stats.trades || 0;
      if (this.state.repairKits == null) this.state.repairKits = 1;
      this.player = null;
      this.ensurePlayer(0, 620);
      this.state.missiles = Math.min(this.stats.maxMissiles, this.state.missiles != null ? this.state.missiles : this.stats.maxMissiles);
      this.mode = 'flight'; this.warp = null;
      if (GOF.UI) GOF.UI.hideTitle();
      const st = GOF.STATIONS[this.state.lastStation] || GOF.STATIONS.dawn;
      this.loadSystem(st.system, { silent: false });
      this.audio().setMode(this.hasBossAlive() ? 'boss' : (this.enemiesAlive() ? 'combat' : 'calm'));
      this.feed(`航行记录已载入 · 欢迎回来，${this.rank()}`, 'info', 4);
    }
    triggerEnding() {
      this.mode = 'ending';
      this.clearInputs();
      this.audio().setMode('ending');
      this.saveGame();
      if (GOF.UI) GOF.UI.showEnding(this.endingSummary());
    }
    endingSummary() {
      return {
        level: this.state.level, rank: this.rank(), credits: this.state.credits, creditsEarned: this.state.stats.creditsEarned,
        playTime: this.state.stats.playTime, kills: this.state.stats.kills, contracts: this.state.stats.contracts,
        jumps: this.state.stats.jumps, ships: this.state.ownedShips.length, weapons: this.state.weapons.length,
      };
    }

    /* =====================================================================
     * SYSTEM LOADING
     * =================================================================== */
    baseStockFor(sys, id) {
      return sys.produce.includes(id) ? 34 + sys.danger * 5 : sys.demand.includes(id) ? 14 : 22;
    }
    setupMarket() {
      const stationId = this.station ? this.station.id : ('wild_' + this.system.id);
      if (!this.state.marketStock) this.state.marketStock = {};
      if (!this.state.marketStock[stationId]) {
        const stock = {};
        for (const id of GOF.COMMODITY_ORDER) stock[id] = this.baseStockFor(this.system, id);
        this.state.marketStock[stationId] = stock;
      }
      this.market = { stock: this.state.marketStock[stationId], stationId };
    }
    stationStockFor(sys, id) {
      const sid = sys.station ? sys.station.id : ('wild_' + sys.id);
      const stockMap = this.state.marketStock || {};
      if (!stockMap[sid]) {
        stockMap[sid] = {};
        for (const cid of GOF.COMMODITY_ORDER) stockMap[sid][cid] = this.baseStockFor(sys, cid);
      }
      return stockMap[sid][id] != null ? stockMap[sid][id] : this.baseStockFor(sys, id);
    }
    stockFactor(sys, id) {
      const base = this.baseStockFor(sys, id);
      const cur = this.stationStockFor(sys, id);
      return clamp(1 + (base - cur) / base * 0.34, 0.76, 1.4);
    }
    makeAsteroids(sys) {
      const arr = [];
      const rnd = U().mulberry(GOF.util.hashStr(sys.id + '_ast'));
      const mine = sys.mine;
      const count = mine ? 56 + sys.danger * 3 : 14;
      let tries = 0;
      while (arr.length < count && tries++ < 600) {
        let x, y;
        if (mine) { const a = rnd() * TAU, d = 200 + rnd() * 640; x = 1040 + Math.cos(a) * d * 1.12; y = 480 + Math.sin(a) * d * 0.8; }
        else { x = (rnd() - 0.5) * 2600; y = (rnd() - 0.5) * 1900 + 200; }
        if (Math.hypot(x, y + 1200) < 460) continue; // station clear zone
        if (Math.hypot(x, y - 560) < 280) continue; // spawn clear zone
        const r = 25 + rnd() * 33;
        let overlap = false;
        for (const o of arr) if (Math.hypot(o.x - x, o.y - y) < o.r + r + 16) { overlap = true; break; }
        if (overlap) continue;
        const crystal = mine ? rnd() < (mine.rareChance || 0.12) : rnd() < 0.1;
        const kind = crystal ? (mine ? mine.rare : 'crystal') : (mine ? mine.common : 'ore');
        const hp = Math.round(r * (crystal ? 2.4 : 1.25));
        arr.push({ x, y, r, hp, maxHp: hp, rot: rnd() * TAU, spin: (rnd() - 0.5) * 0.4, sprite: GOF.art.getAsteroid(1 + Math.floor(rnd() * 6), crystal), crystal, kind, alive: true, flash: 0 });
      }
      return arr;
    }
    makeNpcs(sys) {
      const arr = [];
      const rnd = U().mulberry(GOF.util.hashStr(sys.id + '_npc'));
      const kinds = sys.danger >= 4 ? ['patrol', 'patrol', 'miner'] : ['trader', 'trader', 'patrol', 'miner'];
      const keyMap = { trader: 'npc_trader', patrol: 'npc_patrol', miner: 'npc_miner' };
      kinds.forEach((kind, i) => {
        const a = rnd() * TAU, r = 820 + rnd() * 900;
        const sp = kind === 'patrol' ? 130 : 75 + rnd() * 35;
        const dir = rnd() < 0.5 ? 1 : -1;
        arr.push({
          kind, pos: { x: Math.cos(a) * r, y: Math.sin(a) * r + 100 }, orbitR: r, orbitA: a, orbitW: (sp / r) * dir,
          angle: a + (dir > 0 ? Math.PI / 2 : -Math.PI / 2), size: kind === 'patrol' ? 34 : 44, sprite: GOF.art.getShipAny(keyMap[kind]).canvas,
          name: GOF.AMBIENT_NAMES[Math.floor(rnd() * GOF.AMBIENT_NAMES.length)], hot: kind === 'patrol' ? '#7fb6ff' : kind === 'trader' ? '#ffcf6e' : '#ffb25c',
        });
      });
      return arr;
    }

    loadSystem(id, opts) {
      opts = opts || {};
      const sys = GOF.SYSTEMS[id];
      if (!sys) return;
      this.system = sys;
      this.state.currentSystem = id;
      this.state.discovered[id] = true;
      const pal = sys.palette;
      if (!this.player) this.ensurePlayer(0, 560);
      this.stats = this.calcStatsFor(this.state.ship);
      this.bg = {
        nebula: GOF.art.getNebula(id, pal), stars: GOF.art.makeStars(id),
        planet: GOF.art.getPlanet(pal.planet), stationArt: sys.station ? GOF.art.getStation(sys.station.palette) : null,
      };
      this.station = sys.station ? { id: sys.station.id, name: sys.station.name, x: 0, y: -1200, radius: 255, art: this.bg.stationArt, ringAngle: Math.random() * TAU } : null;
      this.asteroids = this.makeAsteroids(sys);
      this.npcs = this.makeNpcs(sys);
      this.entities = { enemies: [], bullets: [], ebullets: [], pickups: [], particles: [], texts: [] };
      this.missiles = []; this.allies = []; this.markers = []; this.timers = [];
      this.pulseRing = null; this.target = null; this.nextId = 1;
      this.stepRt = this.makeStepRt();
      this.rift = { wave: 0, active: false, timer: 1.6, inited: false };
      this.ambientTimer = 14 + Math.random() * 10;
      this.event = null; this.eventTimer = 42 + Math.random() * 22;
      this.contractCd = 0.8; this.combo = { n: 0, t: 0 }; this.slowmoT = 0; this.hitFlash = 0; this.damageFlash = 0; this.shieldFlash = 0; this.bossCine = null;
      this.pulseRecoil = 0; this.hitMarker = 0; this.hitMarkerCrit = false; this.killFlash = 0; this.hitStop = 0;
      this.boostVis = 0; this.aimBloom = 0; this.hitDir = null; this.hitDirT = 0; this._wasBoosting = false; this.critChain = 0;
      this.dodgeCd = 0; this.dodgeT = 0; this.dodgeDir = { x: 0, y: 1 }; this._boostingNow = false; this._shieldRegenOn = false;
      this.heat = 0; this.overheated = false; this.shootCd = 0; this.missileCd = 0; this.pulseCd = 0; this.boostEnergy = 100;
      this.setupMarket();
      // player placement
      this.player.pos.x = 0; this.player.pos.y = 560; this.player.pos.z = 0; this.player.vel.x = 0; this.player.vel.y = 0; this.player.vel.z = 0; this.player.angle = -Math.PI / 2; this.player.pitch = 0; this.player.roll = 0; this.player.rollVel = 0; this.player.airSpeed = 0; this.player.yawVel = 0; this.player.pitchVel = 0; this.player.pitch = 0; this.player.dead = false;
      this.invuln = 1.4;
      this.cam.zoom = this.zoomBase(); this.cam.shake = 0;
      this.cam.x = 0; this.cam.y = 560 - 150;
      this.state.currentSystem = id;
      this.ensureContracts(GOF.STATIONS[this.state.lastStation] ? this.state.lastStation : 'dawn');
      if (!opts.skipStep) this.beginCurrentStepForSystem(true);
      this.spawnWingmen();
      this.ensureContractSpawns(true);
      if (id === 'rift') this.rift.inited = true;
    }

    /* =====================================================================
     * STORY ENGINE
     * =================================================================== */
    currentStory() {
      const ch = this.state.chapter, st = this.state.step;
      if (ch < 0 || ch >= GOF.STORY.length) return null;
      const chapter = GOF.STORY[ch];
      if (!chapter || st >= chapter.steps.length) return null;
      return { chapter, step: chapter.steps[st], chIndex: ch, stepIndex: st, ref: ch + ':' + st };
    }
    playDialogueKey(key, cb) {
      const lines = key ? GOF.DIALOGUES[key] : null;
      if (!lines || !lines.length) { if (cb) cb(); return; }
      if (GOF.UI) GOF.UI.showDialogue(lines, cb); else if (cb) cb();
    }
    clearStoryEnemies() {
      for (const e of this.entities.enemies) if (e.source === 'story' || e.source === 'adds') e.dead = true;
      this.entities.enemies = this.entities.enemies.filter((e) => !e.dead);
      this.entities.ebullets.length = 0;
    }
    beginCurrentStepForSystem(fromLoad) {
      const s = this.currentStory();
      this.markers = this.markers.filter((m) => m.type !== 'story');
      const keepTimerStuff = this.stepRt;
      this.stepRt = this.makeStepRt();
      if (!s) return;
      const step = s.step;
      const sysId = step.system || (step.station ? GOF.STATIONS[step.station].system : null);
      this.stepRt.stepRef = s.ref;
      this.stepRt.sysId = sysId;
      if (sysId !== this.system.id) return;
      if (step.type === 'kill') {
        this.stepRt.started = true;
        const at = step.encounter.at || { x: 0, y: 0 };
        this.spawnFormation(step.encounter.ids, at.x, at.y, { source: 'story', stepRef: s.ref });
      } else if (step.type === 'waves') {
        this.stepRt.started = true; this.stepRt.wave = -1; this.stepRt.spawned = false; this.stepRt.waveDelay = 1.15;
      } else if (step.type === 'interact') {
        const m = step.marker;
        const mk = { type: 'story', x: m.x, y: m.y, name: m.name, prompt: m.prompt, icon: m.icon || 'relic', active: true, rot: 0 };
        this.stepRt.marker = mk; this.markers.push(mk);
      }
    }
    applyReward(reward) {
      if (!reward) return;
      const msgs = [];
      if (reward.credits) { this.addCredits(reward.credits); msgs.push(`+${fmtNum(reward.credits)} CR`); }
      if (reward.xp) { this.addXp(reward.xp); msgs.push(`+${fmtNum(reward.xp)} XP`); }
      if (reward.giftWeapons) reward.giftWeapons.forEach((id) => {
        if (!this.state.weapons.includes(id)) { this.state.weapons.push(id); this.state.weapon = id; msgs.push(`获得主武器「${GOF.WEAPONS[id].name}」`); }
      });
      if (reward.unlockSystems) reward.unlockSystems.forEach((id) => {
        if (!this.state.unlocked[id]) { this.state.unlocked[id] = true; this.state.discovered[id] = true; msgs.push(`新航线「${GOF.SYSTEMS[id].name}」`); }
      });
      if (reward.unlockShips) reward.unlockShips.forEach((id) => {
        if (!this.state.shipUnlocked.includes(id)) { this.state.shipUnlocked.push(id); msgs.push(`新战舰「${GOF.SHIPS[id].name}」可购买`); }
      });
      if (reward.giftShips) reward.giftShips.forEach((id) => {
        if (!this.state.shipUnlocked.includes(id)) this.state.shipUnlocked.push(id);
        if (!this.state.ownedShips.includes(id)) { this.state.ownedShips.push(id); msgs.push(`获得旗舰「${GOF.SHIPS[id].name}」`); }
      });
      if (msgs.length && !reward.ending) this.feed('任务奖励：' + msgs.join(' · '), 'reward', 6);
    }
    completeStep(opts) {
      opts = opts || {};
      const s = this.currentStory();
      if (!s || this.stepRt.done) return;
      this.stepRt.done = true;
      const step = s.step, chapter = s.chapter;
      const stepRefBefore = s.ref;
      // remove leftover story hostiles
      this.entities.enemies.forEach((e) => { if ((e.source === 'story' || e.source === 'adds') && !e.dead) { e.dead = true; } });
      this.entities.enemies = this.entities.enemies.filter((e) => !e.dead);
      this.entities.ebullets.length = 0;
      this.applyReward(step.reward || {});
      const lastOfChapter = this.state.step + 1 >= chapter.steps.length;
      if (!lastOfChapter) {
        this.state.step++;
      } else {
        this.state.flags[chapter.flag] = true;
        this.state.stats.missions++;
        this.state.chapter++; this.state.step = 0;
        if (this.state.chapter >= GOF.STORY.length) this.state.gameComplete = true;
        this.feed(`章节完成：${chapter.kicker} · ${chapter.title}`, 'reward', 6);
      }
      this.checkMedals();
      this.saveGame();
      const reward = step.reward || {};
      const after = () => {
        if (reward.warpTo) {
          this.state.unlocked[reward.warpTo] = true; this.state.discovered[reward.warpTo] = true;
          this.startWarp(reward.warpTo, { fromGate: true });
        } else if (reward.ending) {
          this.triggerEnding();
        } else {
          // reset runtime for next step
          if (this.mode === 'flight' || this.mode === 'station' || this.mode === 'dialogue') this.beginCurrentStepForSystem(false);
        }
        if (opts.onFinished) opts.onFinished();
      };
      const dkey = !opts.skipDialogue ? step.dialogueAfter : null;
      if (dkey) this.playDialogueKey(dkey, after); else after();
    }
    triggerStepInteract() {
      const s = this.currentStory();
      if (!s || s.step.type !== 'interact' || this.stepRt.triggered) return;
      this.stepRt.triggered = true;
      if (this.stepRt.marker) this.stepRt.marker.active = false;
      this.audio().sfx('gate', { vol: 0.8 });
      const key = s.step.dialogueAfter;
      this.playDialogueKey(key, () => { this.completeStep({ skipDialogue: true }); });
    }
    updateStepRt(dt) {
      const s = this.currentStory();
      if (!s) { this.updateRift(dt); return; }
      const step = s.step, rt = this.stepRt;
      if (!rt.started || rt.sysId !== this.system.id || rt.stepRef !== s.ref) return;
      if (rt.completeDelay > 0) {
        rt.completeDelay -= dt;
        if (rt.completeDelay <= 0 && !rt.done) this.completeStep();
        return;
      }
      if (step.type === 'kill') {
        if (rt.kills >= step.need && rt.completeDelay <= 0 && !rt.done) rt.completeDelay = 0.7;
        return;
      }
      if (step.type === 'waves') {
        if (rt.awaitingDialogue) return;
        if (rt.waveDelay > 0) {
          rt.waveDelay -= dt;
          if (rt.waveDelay <= 0) {
            const next = rt.wave + 1;
            if (next < step.waves.length) { rt.wave = next; rt.spawned = true; this.spawnStoryWave(step, next); }
          }
          return;
        }
        if (rt.spawned) {
          const alive = this.entities.enemies.some((e) => (e.source === 'story' || e.source === 'adds') && !e.dead);
          if (!alive) {
            rt.spawned = false;
            if (rt.wave < step.waves.length - 1) {
              const dkey = step.waveDialogues && step.waveDialogues[rt.wave];
              if (dkey) {
                rt.awaitingDialogue = true;
                this.after(0.85, () => {
                  this.playDialogueKey(dkey, () => { rt.awaitingDialogue = false; rt.waveDelay = 0.8; });
                });
              } else {
                rt.waveDelay = 2.0;
              }
            } else {
              rt.completeDelay = 1.15;
            }
          }
        }
      }
    }
    spawnStoryWave(step, idx) {
      const ids = step.waves[idx];
      const at = step.at || { x: 0, y: 0 };
      this.spawnFormation(ids, at.x, at.y, { source: 'story', stepRef: this.stepRt.stepRef });
      const bossId = ids.find((id) => GOF.ENEMIES[id] && GOF.ENEMIES[id].boss);
      const bannerText = (step.waveBanners && step.waveBanners[idx]) || `第 ${idx + 1} 波敌军跃迁抵达`;
      if (bossId) {
        const bd = GOF.ENEMIES[bossId];
        this.banner({ kicker: 'WARNING // 巨型跃迁信号', title: bd.name, sub: bd.title || '高危目标', tone: 'boss', duration: 3.2 });
        this.audio().sfx('bossWarn');
        this.audio().setMode('boss');
      } else {
        this.banner({ kicker: 'HOSTILE SIGNAL // 敌对信号', title: bannerText, sub: `第 ${idx + 1} / ${step.waves.length} 波`, tone: 'warn', duration: 2.2 });
        this.audio().setMode('combat');
        this.audio().sfx('alarm');
      }
      if (step.allies && step.alliesFromWave === idx && !this.allies.some((a) => a.storyAlly)) this.spawnAllies(step.allies, at.x, at.y);
    }

    /* =====================================================================
     * MARKET
     * =================================================================== */
    marketTagInfo(id) {
      const sys = this.system, base = GOF.COMMODITIES[id].base;
      let mult = 1.0, tag = '常规';
      if (sys.produce.includes(id)) { mult = 0.62; tag = '产地'; }
      else if (sys.demand.includes(id)) { mult = 1.5; tag = '热销'; }
      const factor = this.stockFactor(sys, id);
      const fair = base * mult * factor;
      return { buy: Math.max(1, Math.round(fair * 1.04)), sell: Math.max(1, Math.round(fair * 0.94)), tag, mult, factor };
    }
    sellPriceAt(sys, id) {
      const base = GOF.COMMODITIES[id].base;
      let mult = 1.0;
      if (sys.produce.includes(id)) mult = 0.62; else if (sys.demand.includes(id)) mult = 1.5;
      return Math.max(1, Math.round(base * mult * this.stockFactor(sys, id) * 0.94));
    }
    bestRoute(id) {
      const cur = this.marketTagInfo(id).sell;
      let best = null;
      for (const sid of GOF.SYSTEM_ORDER) {
        if (sid === this.system.id) continue;
        const sys = GOF.SYSTEMS[sid];
        if (!sys.station || !this.state.unlocked[sid]) continue;
        const p = this.sellPriceAt(sys, id);
        if (!best || p > best.price) best = { sysId: sid, price: p, gain: p - cur, pct: Math.round((p / cur - 1) * 100) };
      }
      return best && best.gain > 0 ? best : null;
    }
    marketStock(id) { return this.market.stock[id] || 0; }
    buyCommodity(id, qty) {
      if (!GOF.COMMODITIES[id]) return { ok: false, msg: '未知商品' };
      const price = this.marketTagInfo(id).buy;
      const maxByStock = this.marketStock(id), maxByCargo = this.cargoFree(), maxByCash = Math.floor(this.state.credits / price);
      const n = Math.max(0, Math.min(qty, maxByStock, maxByCargo, maxByCash));
      if (n <= 0) {
        let msg = '无法买入';
        if (maxByStock <= 0) msg = '该商品已售罄';
        else if (maxByCargo <= 0) msg = '货舱空间不足';
        else if (maxByCash <= 0) msg = '信用点不足';
        if (GOF.UI) GOF.UI.stationMsg(msg, 'error');
        this.audio().sfx('uiError'); return { ok: false, msg };
      }
      const cost = price * n;
      this.state.credits -= cost; this.market.stock[id] -= n;
      this.state.cargo[id] = (this.state.cargo[id] || 0) + n;
      this.state.stats.trades = (this.state.stats.trades || 0) + 1;
      this.feed(`买入 ${GOF.COMMODITIES[id].name} ×${n}  -${fmtNum(cost)} CR`, 'trade', 3);
      this.audio().sfx('uiBuy');
      this.checkMedals();
      if (GOF.UI) GOF.UI.refreshStation('market');
      return { ok: true, qty: n, cost };
    }
    sellCommodity(id, qty) {
      if (!GOF.COMMODITIES[id]) return { ok: false, msg: '未知商品' };
      const sellable = this.sellableQty(id);
      const n = Math.max(0, Math.min(qty, sellable));
      if (n <= 0) {
        const msg = (this.state.cargo[id] || 0) > 0 ? '该货物已被合同预留' : '没有可出售的货物';
        if (GOF.UI) GOF.UI.stationMsg(msg, 'error');
        this.audio().sfx('uiError'); return { ok: false, msg };
      }
      const price = this.marketTagInfo(id).sell, gain = price * n;
      this.state.credits += gain;
      this.state.stats.trades = (this.state.stats.trades || 0) + 1;
      this.market.stock[id] = (this.market.stock[id] || 0) + n;
      this.removeCargo(id, n);
      this.feed(`卖出 ${GOF.COMMODITIES[id].name} ×${n}  +${fmtNum(gain)} CR`, 'trade', 3);
      this.audio().sfx('uiBuy');
      this.checkMedals();
      if (GOF.UI) GOF.UI.refreshStation('market');
      return { ok: true, qty: n, gain };
    }

    /* =====================================================================
     * CONTRACTS
     * =================================================================== */
    ensureContracts(stationId) {
      const st = GOF.STATIONS[stationId];
      if (!st) return;
      let avail = this.state.contracts.available.filter((c) => c.station === stationId);
      let guard = 0;
      while (avail.length < 3 && guard++ < 10) {
        const c = this.makeContract(stationId, st.system);
        if (c) avail.push(c);
      }
      this.state.contracts.available = this.state.contracts.available.filter((c) => c.station !== stationId).concat(avail);
    }
    makeContract(stationId, sysId) {
      const sys = GOF.SYSTEMS[sysId], st = GOF.STATIONS[stationId];
      const unlocked = GOF.SYSTEM_ORDER.filter((id) => this.state.unlocked[id] && GOF.SYSTEMS[id].station);
      const others = unlocked.filter((id) => id !== sysId);
      const id = 'ct' + (this.state.contracts.nextId++);
      const roll = Math.random();
      const danger = sys.danger || 1;
      if (roll < 0.46) {
        const faction = sys.enemyFaction || 'redfang';
        const fd = GOF.FACTIONS[faction];
        const need = clamp(3 + Math.floor(danger / 2) + Math.floor(Math.random() * 2), 3, 6);
        const reward = Math.round((820 + need * 360 + danger * 150) * (0.9 + Math.random() * 0.25) / 10) * 10;
        return {
          id, type: 'bounty', station: stationId, stationName: st.name, targetSystem: sysId, targetSystemName: sys.name,
          faction, need, progress: 0, reward, xp: 65 * need,
          title: `清剿 ${fd.name} · ${sys.name}`,
          desc: `在「${sys.name}」击落 ${need} 艘${fd.name}舰船。目标会主动跃迁至你的航线附近。`,
        };
      }
      const pool = others.length ? others : unlocked;
      const targetSysId = pool[Math.floor(Math.random() * pool.length)];
      const targetSys = GOF.SYSTEMS[targetSysId], targetSt = targetSys.station;
      if (roll < 0.76) {
        const demandPool = targetSys.demand.length ? targetSys.demand : targetSys.produce;
        const commodity = demandPool[Math.floor(Math.random() * demandPool.length)];
        const qty = 6 + Math.floor(Math.random() * 7);
        const unit = GOF.COMMODITIES[commodity].base;
        const reward = Math.round((650 + qty * unit * 1.12) * (0.9 + Math.random() * 0.2) / 10) * 10;
        return {
          id, type: 'delivery', station: stationId, stationName: st.name, targetSystem: targetSysId, targetSystemName: targetSys.name,
          targetStation: targetSt.id, targetStationName: targetSt.name, commodity, qty, progress: 0, reward, xp: 120 + qty * 10,
          title: `紧急货运 · ${targetSys.name}`,
          desc: `将 ${qty} 单位「${GOF.COMMODITIES[commodity].name}」（签约后立即装船）运送至「${targetSys.name}」的${targetSt.name}。`,
        };
      }
      const demandPool = targetSys.demand.length ? targetSys.demand : targetSys.produce;
      const commodity = demandPool[Math.floor(Math.random() * demandPool.length)];
      const qty = 6 + Math.floor(Math.random() * 6);
      const unit = GOF.COMMODITIES[commodity].base;
      const reward = Math.round((520 + qty * unit * 1.08) * (0.9 + Math.random() * 0.2) / 10) * 10;
      return {
        id, type: 'resource', station: stationId, stationName: st.name, targetSystem: targetSysId, targetSystemName: targetSys.name,
        targetStation: targetSt.id, targetStationName: targetSt.name, commodity, qty, progress: 0, reward, xp: 100 + qty * 10,
        title: `物资采购 · ${GOF.COMMODITIES[commodity].name}`,
        desc: `自行采购 ${qty} 单位「${GOF.COMMODITIES[commodity].name}」，交付至「${targetSys.name}」的${targetSt.name}。`,
      };
    }
    acceptContract(id) {
      const c = this.state.contracts.available.find((x) => x.id === id);
      if (!c) return false;
      const err = (msg) => { if (GOF.UI) GOF.UI.stationMsg(msg, 'error'); this.audio().sfx('uiError'); return false; };
      if (this.state.contracts.active.length >= 3) return err('同时最多承接 3 份合同');
      if (c.type === 'delivery') {
        if (this.cargoFree() < c.qty) return err('货舱空间不足，无法装载合同货物');
        this.addCargo(c.commodity, c.qty);
      }
      this.state.contracts.available = this.state.contracts.available.filter((x) => x.id !== id);
      c.progress = 0;
      this.state.contracts.active.push(c);
      this.feed(`已承接合同：${c.title}`, 'info', 4);
      this.audio().sfx('uiEquip');
      if (c.type === 'bounty' && c.targetSystem === this.system.id) this.ensureContractSpawns(true);
      this.saveGame();
      if (GOF.UI) GOF.UI.refreshStation('contracts');
      return true;
    }
    abandonContract(id) {
      const c = this.state.contracts.active.find((x) => x.id === id);
      if (!c) return;
      if (c.type === 'delivery') this.removeCargo(c.commodity, c.qty);
      this.state.contracts.active = this.state.contracts.active.filter((x) => x.id !== id);
      this.feed(`已放弃合同：${c.title}`, 'dim', 3);
      this.ensureContracts(this.station ? this.station.id : this.state.lastStation);
      this.saveGame();
      if (GOF.UI) GOF.UI.refreshStation('contracts');
    }
    completeContract(c) {
      this.state.contracts.active = this.state.contracts.active.filter((x) => x.id !== c.id);
      this.addCredits(c.reward); this.addXp(c.xp); this.state.stats.contracts++;
      this.feed(`合同完成：${c.title}  +${fmtNum(c.reward)} CR`, 'reward', 5);
      if (this.mode === 'flight') this.audio().sfx('mission', { vol: 0.8 });
      this.ensureContracts(c.station);
      this.checkMedals();
      this.saveGame();
    }
    completeDockContracts(stationId) {
      const completed = [];
      for (const c of this.state.contracts.active.slice()) {
        if (c.type === 'bounty') continue;
        if (c.targetStation !== stationId) continue;
        if ((this.state.cargo[c.commodity] || 0) >= c.qty) {
          this.removeCargo(c.commodity, c.qty);
          this.completeContract(c);
          completed.push(c);
        }
      }
      return completed;
    }
    ensureContractSpawns() {
      if (!this.player || this.player.dead || !this.system) return;
      for (const c of this.state.contracts.active) {
        if (c.type !== 'bounty' || c.targetSystem !== this.system.id) continue;
        if (c.progress >= c.need) continue;
        const alive = this.entities.enemies.some((e) => e.contractId === c.id && !e.dead);
        const storyBusy = this.entities.enemies.some((e) => (e.source === 'story') && !e.dead);
        if (alive || storyBusy) continue;
        this.spawnBountyWave(c);
      }
    }
    spawnBountyWave(c) {
      const remaining = c.need - c.progress;
      if (remaining <= 0) return;
      const faction = c.faction;
      const n = Math.min(remaining, 3);
      const ids = [];
      const danger = this.system.danger || 1;
      for (let i = 0; i < n; i++) {
        if (faction === 'void') ids.push(['void_scout', 'void_stinger', 'void_stinger', 'void_weaver', 'void_warden'][Math.floor(Math.random() * (danger >= 3 ? 5 : 3))]);
        else ids.push(['redfang_raider', 'redfang_raider', 'redfang_gunship', 'redfang_sniper'][Math.floor(Math.random() * (danger >= 3 ? 4 : 3))]);
      }
      const ang = Math.random() * TAU, d = 980 + Math.random() * 260;
      const at = { x: clamp(this.player.pos.x + Math.cos(ang) * d, -2800, 2800), y: clamp(this.player.pos.y + Math.sin(ang) * d, -2800, 2800) };
      const before = this.entities.enemies.length;
      this.spawnFormation(ids, at.x, at.y, { source: 'contract', contractId: c.id });
      const fresh = this.entities.enemies.slice(before).filter((e) => !e.boss);
      if (fresh.length && danger >= 2 && Math.random() < 0.55) this.makeElite(fresh[0]);
      this.contractCd = 1.8;
    }
    makeElite(e) {
      if (!e || e.elite || e.boss) return;
      e.elite = true;
      e.name = '精英·' + (e.def.name || e.name);
      e.maxHp = Math.round(e.maxHp * 1.55); e.hp = e.maxHp;
      e.maxShield = Math.round(e.maxShield * 1.45); e.shield = e.maxShield;
      e.xp = Math.round(e.def.xp * 2.2); e.credits = Math.round(e.def.credits * 2.2);
      e.drop = Math.max(e.def.drop || 0, 0.9);
      e.radius *= 1.12; e.size *= 1.12;
      e.color = '#ffd47a';
    }
    updateContractSpawns(dt) {
      this.contractCd = Math.max(0, this.contractCd - dt);
      if (this.contractCd > 0) return;
      if (this.warp || !this.player || this.player.dead) return;
      for (const c of this.state.contracts.active) {
        if (c.type !== 'bounty' || c.targetSystem !== this.system.id) continue;
        if (c.progress >= c.need) continue;
        const alive = this.entities.enemies.some((e) => e.contractId === c.id && !e.dead);
        const storyBusy = this.entities.enemies.some((e) => (e.source === 'story') && !e.dead);
        if (alive || storyBusy) continue;
        this.spawnBountyWave(c);
        break;
      }
    }
    updateEvents(dt) {
      if (this.warp || !this.player || this.player.dead) return;
      if (this.event) {
        this.event.timer -= dt;
        const alive = this.entities.enemies.filter((e) => e.eventId === this.event.id && !e.dead);
        if (!alive.length) {
          const ev = this.event; this.event = null; this.eventTimer = 55 + Math.random() * 35;
          if (ev.timer > 0) {
            const bonus = 600 + (this.system.danger || 1) * 260 + Math.floor(Math.random() * 4) * 150;
            this.addCredits(bonus); this.addXp(90 + (this.system.danger || 1) * 32);
            this.feed(`求救信号响应成功 · 击退${ev.name} +${fmtNum(bonus)} CR`, 'reward', 5);
            const pool = ['crystal', 'medicine', 'electronics', 'fuel', 'nano', 'luxury'];
            for (let i = 0; i < 2; i++) {
              const id = pool[Math.floor(Math.random() * pool.length)];
              this.dropPickup(this.player.pos.x + rnd(-50, 50), this.player.pos.y + rnd(-50, 50), 'cargo', { commodity: id, qty: 1 });
            }
            this.ringAt(this.player.pos.x, this.player.pos.y, '#6effb0', 90);
            this.audio().sfx('mission', { vol: 0.8 });
          }
          return;
        }
        if (this.event.timer <= 0) {
          for (const e of this.entities.enemies) if (e.eventId === this.event.id) e.dead = true;
          this.entities.enemies = this.entities.enemies.filter((e) => !e.dead);
          this.feed('求救信号消失……劫掠者已逃离该空域', 'dim', 3);
          this.event = null; this.eventTimer = 60 + Math.random() * 30;
        }
        return;
      }
      this.eventTimer -= dt;
      if (this.eventTimer > 0) return;
      this.eventTimer = 60 + Math.random() * 35;
      if (this.system.id === 'rift' || this.system.id === 'terminus') return;
      const story = this.currentStory();
      if (story) {
        const storySys = story.step.system || (story.step.station ? GOF.STATIONS[story.step.station].system : null);
        if (storySys === this.system.id) { this.eventTimer = 26 + Math.random() * 16; return; }
      }
      if (this.entities.enemies.some((e) => !e.dead && (e.boss || e.source === 'story'))) return;
      if (this.entities.enemies.filter((e) => !e.dead).length >= 5) return;
      const faction = this.system.enemyFaction || 'redfang';
      const fd = GOF.FACTIONS[faction] || { name: '海盗' };
      const n = 2 + Math.floor(Math.random() * 2);
      const ids = [];
      for (let i = 0; i < n; i++) {
        if (faction === 'void') ids.push(Math.random() < 0.55 ? 'void_stinger' : 'void_scout');
        else ids.push(i === 0 && this.system.danger >= 2 && Math.random() < 0.5 ? 'redfang_gunship' : 'redfang_raider');
      }
      const ang = Math.random() * TAU, d = 720 + Math.random() * 240;
      const at = { x: clamp(this.player.pos.x + Math.cos(ang) * d, -2800, 2800), y: clamp(this.player.pos.y + Math.sin(ang) * d, -2800, 2800) };
      const before = this.entities.enemies.length;
      this.spawnFormation(ids, at.x, at.y, { source: 'event' });
      const evId = ++this.nextId;
      const fresh = this.entities.enemies.slice(before);
      fresh.forEach((e) => { e.eventId = evId; });
      if (this.system.danger >= 2 && fresh.length && Math.random() < 0.35) this.makeElite(fresh[0]);
      this.event = { id: evId, timer: 38, total: n, name: fd.name, x: at.x, y: at.y };
      this.banner({ kicker: 'DISTRESS SIGNAL // 求救信号', title: '商船遭到劫掠！', sub: `限时 38 秒击退 ${n} 艘${fd.name}舰船`, tone: 'warn', duration: 2.6 });
      this.feed(`紧急求救：击退 ${n} 艘${fd.name}舰船（38 秒内完成可获额外赏金）`, 'warn', 5);
      this.audio().sfx('alarm');
    }
    updateAmbient(dt) {
      if (this.warp || !this.player || this.player.dead) return;
      this.ambientTimer -= dt;
      if (this.ambientTimer > 0) return;
      this.ambientTimer = 24 + Math.random() * 18;
      const bossAlive = this.entities.enemies.some((e) => e.boss && !e.dead);
      const storyAlive = this.entities.enemies.some((e) => e.source === 'story' && !e.dead);
      const total = this.entities.enemies.filter((e) => !e.dead).length;
      if (bossAlive || storyAlive || total >= 6) return;
      if (this.system.id === 'rift' || this.system.id === 'terminus') return;
      const faction = this.system.enemyFaction || 'redfang';
      const n = 2 + (this.system.danger >= 3 ? 1 : 0);
      const ids = [];
      for (let i = 0; i < n; i++) {
        if (faction === 'void') ids.push(i === 0 ? 'void_stinger' : 'void_scout');
        else ids.push(i === 0 && this.system.danger >= 2 ? 'redfang_raider' : 'redfang_raider');
      }
      const ang = Math.random() * TAU, d = 1150 + Math.random() * 200;
      const at = { x: clamp(this.player.pos.x + Math.cos(ang) * d, -2800, 2800), y: clamp(this.player.pos.y + Math.sin(ang) * d, -2800, 2800) };
      this.spawnFormation(ids, at.x, at.y, { source: 'ambient' });
      this.feed(`侦测到跃迁信号：${n} 艘${GOF.FACTIONS[faction].name}舰船进入空域`, 'warn', 4);
    }

    /* =====================================================================
     * RIFT (endless mode)
     * =================================================================== */
    updateRift(dt) {
      if (this.system.id !== 'rift' || !this.state.gameComplete) return;
      const r = this.rift;
      if (!r.active) {
        r.timer -= dt;
        if (r.timer <= 0) {
          r.wave++;
          const w = r.wave;
          if (r.wave > 1) {
            const bonus = 400 + (w - 1) * 140;
            this.addCredits(bonus); this.addXp(70 + w * 18);
            this.feed(`第 ${w - 1} 波清除 · 补给奖励 +${fmtNum(bonus)} CR`, 'reward', 4);
            this.player.hull = Math.min(this.stats.maxHull, this.player.hull + this.stats.maxHull * 0.12);
            this.player.shield = Math.min(this.stats.maxShield, this.player.shield + this.stats.maxShield * 0.25);
            if (w - 1 > this.state.riftBest) this.state.riftBest = w - 1;
          }
          r.active = true;
          const isBoss = w % 5 === 0;
          const count = 3 + Math.min(6, Math.floor(w / 2));
          const ids = [];
          if (isBoss) { ids.push('void_herald'); ids.push('void_stinger', 'void_stinger'); }
          const pool = w < 3 ? ['void_scout', 'void_stinger'] : w < 6 ? ['void_scout', 'void_stinger', 'void_weaver'] : ['void_stinger', 'void_weaver', 'void_warden'];
          while (ids.length < count + (isBoss ? 0 : 0)) ids.push(pool[Math.floor(Math.random() * pool.length)]);
          if (isBoss) { ids.length = Math.min(ids.length, 4); }
          const ang = Math.random() * TAU, d = 760;
          const at = { x: clamp(this.player.pos.x + Math.cos(ang) * d, -2400, 2400), y: clamp(this.player.pos.y + Math.sin(ang) * d, -2400, 2400) };
          this.spawnFormation(ids, at.x, at.y, { source: 'rift', scaleMult: 1 + 0.045 * (w - 1) });
          if (isBoss) {
            this.banner({ kicker: 'RIFT WARNING // 裂隙暴动', title: `第 ${w} 波 · 虚空先驱`, sub: '每 5 波出现一名首领', tone: 'boss', duration: 3 });
            this.audio().sfx('bossWarn'); this.audio().setMode('boss');
          } else {
            this.banner({ kicker: 'VOID RIFT // 虚空裂隙', title: `第 ${w} 波来袭`, sub: `敌军 ${ids.length} 艘 · 最佳纪录 第 ${Math.max(this.state.riftBest, w)} 波`, tone: 'warn', duration: 2.2 });
            this.audio().sfx('alarm'); this.audio().setMode('combat');
          }
        }
      } else {
        const alive = this.entities.enemies.some((e) => e.source === 'rift' && !e.dead);
        if (!alive) {
          r.active = false; r.timer = 2.8;
          const w = r.wave;
          if (w > this.state.riftBest) { this.state.riftBest = w; this.saveGame(); }
        }
      }
    }

    /* =====================================================================
     * MAIN UPDATE
     * =================================================================== */
    update(dt) {
      if (this.mode === 'title') { this.titleT += dt; this.tickTitle(dt); return; }
      if (this.mode === 'warp') { this.updateWarp(dt); this.pressed = {}; return; }
      if (this.mode !== 'flight') { if (GOF.audio && GOF.audio.eng) GOF.audio.stopEngine(); this.pressed = {}; return; }
      if (!this.system || !this.player) { this.pressed = {}; return; }
      // slow motion (+ micro hit-stop for punchy impact)
      let scale = 1;
      if (this.slowmoT > 0) { this.slowmoT -= dt; scale = 0.32; }
      if (this.hitStop > 0) { this.hitStop -= dt; scale = Math.min(scale, 0.1); }
      const sdt = dt * scale;
      if (this.bossCine) {
        this.bossCine.t += dt;
        if (this.bossCine.t >= this.bossCine.dur || !this.bossCine.boss || this.bossCine.boss.dead) this.bossCine = null;
      }
      this.time += dt;
      this.state.stats.playTime += dt;
      this.exitCooldown = Math.max(0, this.exitCooldown - dt);
      this.updateFlight(sdt);
      this.pressed = {};
    }
    startWarp(targetId, opts) {
      opts = opts || {};
      const sys = GOF.SYSTEMS[targetId];
      if (!sys) return false;
      if (!this.state.unlocked[targetId] && !opts.fromGate) return false;
      if (this.mode === 'warp' || this.mode === 'ending') return false;
      this.mode = 'warp';
      this.clearInputs();
      this.warp = { target: targetId, t: 0, dur: 2.05, swapped: false, fromGate: !!opts.fromGate };
      this.state.stats.jumps++;
      this.state.discovered[targetId] = true;
      if (GOF.UI) GOF.UI.setHudVisible(false);
      if (this.player) { this.player.dead = false; }
      this.audio().setMode('calm');
      this.audio().sfx('warp');
      document.body.dataset.mode = 'warp';
      this.saveGame();
      return true;
    }
    updateWarp(dt) {
      const w = this.warp;
      if (!w) { this.mode = 'flight'; return; }
      w.t += dt;
      if (w.t >= 1.05 && !w.swapped) {
        w.swapped = true;
        this.loadSystem(w.target, { silent: true });
        this.audio().sfx('warpArrive');
      }
      if (w.t >= w.dur) {
        this.mode = 'flight'; this.warp = null;
        if (GOF.UI) GOF.UI.setHudVisible(true);
        const sys = this.system;
        this.banner({ kicker: 'SECTOR // 星域', title: sys.name, sub: `${sys.en} · ${sys.faction} · 危险等级 ${'★'.repeat(sys.danger)}${'☆'.repeat(Math.max(0, 5 - sys.danger))}`, tone: 'sector', duration: 2.8 });
        this.feed(`已进入「${sys.name}」`, 'info', 3);
        this.afterArrive();
        this.saveGame();
      }
    }
    afterArrive() {
      if (this.hasBossAlive()) this.audio().setMode('boss');
      else if (this.enemiesAlive()) this.audio().setMode('combat');
      else this.audio().setMode('calm');
    }
    hasBossAlive() { return this.entities.enemies.some((e) => e.boss && !e.dead); }
    enemiesAlive() { return this.entities.enemies.some((e) => !e.dead); }

    updateFlight(dt) {
      const p = this.player;
      // timers
      for (const tm of this.timers.slice()) {
        tm.t -= dt;
        if (tm.t <= 0) { this.timers = this.timers.filter((x) => x !== tm); try { tm.fn(); } catch (e) { console.error(e); } if (this.mode !== 'flight') break; }
      }
      if (this.mode !== 'flight') return;
      // camera / world updates
      this.updateNpcs(dt);
      if (!p.dead) {
        this.updatePlayer(dt);
        this.updateAsteroids(dt);
        this.updateEnemies(dt);
        this.updateAllies(dt);
        this.updateBullets(dt);
        this.updateMissiles(dt);
        this.updatePickups(dt);
        this.updateTarget();
        this.updateStepRt(dt);
        this.updateContractSpawns(dt);
        this.updateEvents(dt);
        this.updateAmbient(dt);
        this._medalCheckT -= dt;
        if (this._medalCheckT <= 0) { this._medalCheckT = 0.8; this.checkMedals(); }
        const aud = this.audio();
        if (aud.startEngine) {
          aud.startEngine();
          const sp = Math.hypot(p.vel.x, p.vel.y) / Math.max(1, this.stats.speed);
          aud.setEngine(Math.min(1.4, sp), !!this._boostingNow);
        }
      } else {
        if (GOF.audio && GOF.audio.eng) GOF.audio.stopEngine();
        this.deathTimer -= dt;
        if (this.deathTimer <= 0) this.openDeathScreen();
      }
      this.updateParticles(dt);
      this.updateTexts(dt);
      this.updateCamera(dt);
      // decay timers
      this.pulseCd = Math.max(0, this.pulseCd - dt);
      this.invuln = Math.max(0, this.invuln - dt);
      this.missileCd = Math.max(0, this.missileCd - dt);
      this.combo.t = Math.max(0, this.combo.t - dt);
      if (this.combo.t <= 0) this.combo.n = 0;
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
      this.shieldFlash = Math.max(0, this.shieldFlash - dt);
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      this.pulseRecoil = Math.max(0, (this.pulseRecoil || 0) - dt * 2.6);
      this.hitMarker = Math.max(0, (this.hitMarker || 0) - dt);
      this.killFlash = Math.max(0, (this.killFlash || 0) - dt * 1.9);
      this.aimBloom = Math.max(0, (this.aimBloom || 0) - dt * 3.2);
      this.hitDirT = Math.max(0, (this.hitDirT || 0) - dt);
      this.boostVis += (((this.keys.ShiftLeft || this.keys.ShiftRight) && this.boostEnergy > 1 ? 1 : 0) - (this.boostVis || 0)) * Math.min(1, dt * 7);
      if (this.pulseRing) { this.pulseRing.t += dt; if (this.pulseRing.t >= this.pulseRing.dur) this.pulseRing = null; }
      // automatic save periodically
      this.saveCooldown -= dt;
      if (this.saveCooldown <= 0) { this.saveCooldown = 20; this.saveGame(); }
    }

    updateCamera(dt) {
      const p = this.player;
      const base = this.zoomBase();
      let zoomT = base;
      if (!p.dead && this.mode === 'flight') {
        const wm = this.worldMouse();
        let ox = (wm.x - p.pos.x) * 0.16 + p.vel.x * 0.14, oy = (wm.y - p.pos.y) * 0.16 + p.vel.y * 0.14;
        const ol = Math.hypot(ox, oy); if (ol > 240) { ox = ox / ol * 240; oy = oy / ol * 240; }
        const tx = p.pos.x + ox, ty = p.pos.y + oy;
        const k = 1 - Math.exp(-5 * dt);
        this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
        const boosting = (this.keys.ShiftLeft || this.keys.ShiftRight) && this.boostEnergy > 1 && (this.keys.KeyW || this.keys.KeyA || this.keys.KeyS || this.keys.KeyD || true);
        if (boosting && Math.hypot(this.keys.KeyW ? 1 : 0, this.keys.KeyS ? 1 : 0, this.keys.KeyA ? 1 : 0, this.keys.KeyD ? 1 : 0) > 0) zoomT = base * 0.93;
      }
      this.cam.zoom += (zoomT - this.cam.zoom) * (1 - Math.exp(-4 * dt));
      this.cam.shake *= Math.exp(-7 * dt);
      if (this.cam.shake < 0.05) this.cam.shake = 0;
      const s = this.cam.shake;
      this.cam.shx = (Math.random() * 2 - 1) * s; this.cam.shy = (Math.random() * 2 - 1) * s;
    }

    /* =====================================================================
     * PLAYER
     * =================================================================== */
    angleToMouse() { return this.player.angle; }
    noseDir() {
      const p = this.player, t = p.pitch || 0, a = p.angle, ct = Math.cos(t);
      return { x: ct * Math.cos(a), y: ct * Math.sin(a), z: Math.sin(t) };
    }
    updatePlayer(dt) {
      const p = this.player, st = this.stats, k = this.keys;
      /* Ace Combat style flight stick
       *  鼠标 X / A D / ← → : 滚转压坡度 (roll)
       *  鼠标 Y / ↑ ↓       : 俯仰 (pitch)
       *  Q / E               : 方向舵微调 (yaw trim)
       *  W / S               : 油门推进 / 减速制动
       *  Shift               : 加力引擎
       * 压坡度 + 拉杆 = 急转；松开居中自动改平。
       */
      const dz = 0.10;
      const shape = (v) => {
        const a = Math.abs(v);
        if (a <= dz) return 0;
        const n = Math.min(1, (a - dz) / (1 - dz));
        return Math.sign(v) * Math.pow(n, 1.45);
      };
      let sRoll = shape((this.mouse.x - this.W / 2) / (this.W * 0.5));
      let sPitch = -shape((this.mouse.y - this.H / 2) / (this.H * 0.5));
      sRoll = clamp(sRoll + ((k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0)) + ((k.ArrowRight ? 1 : 0) - (k.ArrowLeft ? 1 : 0)), -1, 1);
      sPitch = clamp(sPitch + ((k.ArrowUp ? 1 : 0) - (k.ArrowDown ? 1 : 0)), -1, 1);
      const yawTrim = clamp((k.KeyE ? 1 : 0) - (k.KeyQ ? 1 : 0), -1, 1);
      this.stick = { x: sRoll, y: sPitch, yaw: yawTrim };

      // ---- roll / bank ----
      const ROLL_RATE = 2.7, ROLL_MAX = 1.42, PITCH_RATE = 1.5, PITCH_MAX = 0.85;
      let rollT;
      const pulling = sPitch > 0.15;
      if (Math.abs(sRoll) < 0.06) {
        // stick centred: wings auto-level assist (softer while pulling up so a banked turn holds its bank)
        const lvl = pulling ? 0.4 : 2.1;
        rollT = -clamp((p.roll || 0) * lvl, -1.55, 1.55);
      } else {
        rollT = sRoll * ROLL_RATE;
      }
      p.rollVel = (p.rollVel || 0) + (rollT - (p.rollVel || 0)) * (1 - Math.exp(-8 * dt));
      if (Math.abs(p.rollVel) < 1e-4) p.rollVel = 0;
      p.roll = (p.roll || 0) + p.rollVel * dt;
      if (p.roll > ROLL_MAX) { p.roll = ROLL_MAX; if (p.rollVel > 0) p.rollVel = 0; }
      if (p.roll < -ROLL_MAX) { p.roll = -ROLL_MAX; if (p.rollVel < 0) p.rollVel = 0; }

      // ---- pitch ----
      const pitT = sPitch * PITCH_RATE;
      p.pitchVel = (p.pitchVel || 0) + (pitT - (p.pitchVel || 0)) * (1 - Math.exp(-9 * dt));
      if (Math.abs(p.pitchVel) < 1e-4) p.pitchVel = 0;
      p.pitch = clamp((p.pitch || 0) + p.pitchVel * dt, -PITCH_MAX, PITCH_MAX);
      if (p.pitch >= PITCH_MAX && p.pitchVel > 0) p.pitchVel = 0;
      if (p.pitch <= -PITCH_MAX && p.pitchVel < 0) p.pitchVel = 0;

      // ---- coordinated turn: bank + pull turns the nose, rudder trims ----
      const pull = Math.max(sPitch, 0);
      const bankTurn = -Math.sin(p.roll || 0) * (0.34 + pull * 2.55);
      const yawT = clamp(bankTurn - yawTrim * 0.85, -2.7, 2.7);
      p.yawVel = (p.yawVel || 0) + (yawT - (p.yawVel || 0)) * (1 - Math.exp(-9 * dt));
      if (Math.abs(p.yawVel) < 1e-4) p.yawVel = 0;
      p.angle += p.yawVel * dt;
      this.gLoad = clamp(1 + Math.abs(p.yawVel || 0) * 1.05 + Math.abs(p.pitchVel || 0) * 0.7, 1, 9);

      // ---- throttle / afterburner (nose-directed flight) ----
      const fwd = this.noseDir();
      const thrOn = !!k.KeyW, brake = !!k.KeyS;
      const boosting = (k.ShiftLeft || k.ShiftRight) && this.boostEnergy > 1;
      if (boosting && !this._wasBoosting) {
        this.ringAt(p.pos.x, p.pos.y, '#9fe8ff', 90, p.pos.z || 0);
        for (let i = 0; i < 10; i++) {
          const a = p.angle + Math.PI + rnd(-0.9, 0.9);
          this.addParticle({ x: p.pos.x, y: p.pos.y, z: p.pos.z || 0, vx: Math.cos(a) * rnd(180, 520), vy: Math.sin(a) * rnd(180, 340), vz: -fwd.z * rnd(120, 380) + rnd(-60, 60), life: 0.32, size: rnd(2.5, 5), color: i % 2 ? '#bff4ff' : '#66e8ff', type: 'spark', layer: 'add', drag: 2.6 });
        }
        this.cam.shake = Math.min(10, this.cam.shake + 1.6);
        this.audio().sfx('boostStart', { vol: 0.8 });
      }
      this._wasBoosting = boosting; this._boostingNow = boosting;
      if (boosting) this.boostEnergy = Math.max(0, this.boostEnergy - 32 * dt);
      else this.boostEnergy = Math.min(100, this.boostEnergy + 20 * dt);
      // airspeed: throttle sets target, nose directs the velocity vector (no strafing)
      if (typeof p.airSpeed !== 'number') p.airSpeed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
      let sp = p.airSpeed;
      if (boosting) sp += (st.speed * 2.15 - sp) * (1 - Math.exp(-4.6 * dt));
      else if (thrOn) sp += (st.speed - sp) * (1 - Math.exp(-3.6 * dt));
      else if (brake) sp *= Math.exp(-4.2 * dt);
      else sp *= Math.exp(-0.85 * dt);
      p.airSpeed = sp;
      if ((this.dodgeT || 0) > 0) {
        this.dodgeT = Math.max(0, this.dodgeT - dt);
        const dk = this.dodgeT / 0.22;
        const dsp = 640 * (0.3 + 0.7 * dk);
        p.vel.x = this.dodgeDir.x * dsp; p.vel.y = this.dodgeDir.y * dsp; p.vel.z = 0;
        const da = Math.atan2(this.dodgeDir.y, this.dodgeDir.x);
        for (let i = 0; i < 2; i++) {
          this.addParticle({ x: p.pos.x + rnd(-16, 16), y: p.pos.y + rnd(-16, 16), z: p.pos.z || 0, vx: -this.dodgeDir.x * 180 + rnd(-40, 40), vy: -this.dodgeDir.y * 180 + rnd(-40, 40), life: 0.3, size: rnd(2, 5), color: i ? '#9fe8ff' : '#ffffff', type: 'streak', layer: 'add', drag: 1.4, angle: da });
        }
        if (Math.random() < 0.5) this.addParticle({ x: p.pos.x, y: p.pos.y, z: p.pos.z || 0, vx: rnd(-30, 30), vy: rnd(-30, 30), life: 0.22, size: 22, color: '#7fe4ff', type: 'glow', layer: 'add', drag: 1.5 });
      } else {
        const kk = 1 - Math.exp(-(boosting ? 11 : 9) * dt);
        p.vel.x += (fwd.x * sp - p.vel.x) * kk;
        p.vel.y += (fwd.y * sp - p.vel.y) * kk;
        p.vel.z += (fwd.z * sp - p.vel.z) * kk;
      }
      p.pos.x += p.vel.x * dt; p.pos.y += p.vel.y * dt; p.pos.z = (p.pos.z || 0) + p.vel.z * dt;
      // altitude band
      const ALT = 680;
      if (p.pos.z > ALT) {
        p.pos.z = ALT; if (p.vel.z > 0) p.vel.z = 0;
        if (p.pitch > 0.08) p.pitch = Math.max(0.08, p.pitch - 2.2 * dt);
      } else if (p.pos.z < -ALT) {
        p.pos.z = -ALT; if (p.vel.z < 0) p.vel.z = 0;
        if (p.pitch < -0.08) p.pitch = Math.min(-0.08, p.pitch + 1.6 * dt);
      }
      this.aimTarget = this.findAimTarget();
      // engine trail
      p.trailT -= dt;
      if (p.trailT <= 0) { p.trailT = boosting ? 0.012 : 0.028; this.spawnEngineTrail(p, boosting); }
      if (boosting) {
        const a = Math.atan2(p.vel.y, p.vel.x);
        for (let i = 0; i < 2; i++) {
          const off = (Math.random() - 0.5) * 70, bx = p.pos.x + Math.cos(a) * 32 - Math.sin(a) * off, by = p.pos.y + Math.sin(a) * 32 + Math.cos(a) * off;
          this.addParticle({ x: bx, y: by, z: (p.pos.z || 0) + rnd(-20, 20), vx: -Math.cos(a) * 600 + p.vel.x * 0.3, vy: -Math.sin(a) * 600 + p.vel.y * 0.3, vz: -p.vel.z * 0.4, life: 0.28, size: 1.6, color: '#bfe8ff', type: 'streak', layer: 'add', drag: 0.4, angle: a });
        }
      }
      // world boundary
      const dc = Math.hypot(p.pos.x, p.pos.y);
      if (dc > 3250) {
        const pull = (dc - 3250) * 2.2;
        p.vel.x -= (p.pos.x / dc) * pull * dt * 3; p.vel.y -= (p.pos.y / dc) * pull * dt * 3;
        if (dc > 3500) { p.pos.x = (p.pos.x / dc) * 3500; p.pos.y = (p.pos.y / dc) * 3500; }
        if (this.warnCd <= 0) { this.warnCd = 5; this.feed('警告：正在脱离战区，请立即返航', 'warn', 3); this.audio().sfx('alarm'); }
      }
      this.warnCd = Math.max(0, this.warnCd - dt);
      // asteroid collision (only near the lane)
      if (Math.abs(p.pos.z || 0) < 110) {
        for (const a of this.asteroids) {
          if (!a.alive) continue;
          const dx = p.pos.x - a.x, dy = p.pos.y - a.y, d = Math.hypot(dx, dy), minD = a.r * 0.82 + p.radius * 0.8;
          if (d < minD && d > 0.01) {
            const nx = dx / d, ny = dy / d;
            p.pos.x = a.x + nx * minD; p.pos.y = a.y + ny * minD;
            const vn = p.vel.x * nx + p.vel.y * ny;
            if (vn < 0) { p.vel.x -= vn * nx * 1.25; p.vel.y -= vn * ny * 1.25; }
            if ((this.collCd || 0) <= 0 && Math.hypot(p.vel.x, p.vel.y) > 120) {
              this.collCd = 0.45; this.damagePlayer(5 + this.system.danger, null); this.cam.shake = Math.min(14, this.cam.shake + 5);
              this.addHitSpark(p.pos.x - nx * p.radius, p.pos.y - ny * p.radius, '#ffcf8a', 6, p.pos.z);
            }
          }
        }
      }
      this.collCd = Math.max(0, (this.collCd || 0) - dt);
      // shield regen
      this.sinceHit += dt;
      if (this.sinceHit > 2.8 && p.shield < st.maxShield) {
        if (!this._shieldRegenOn) { this._shieldRegenOn = true; this.audio().sfx('shieldRecharge', { vol: 0.7 }); }
        p.shield = Math.min(st.maxShield, p.shield + st.regen * dt);
      } else if (p.shield >= st.maxShield) { this._shieldRegenOn = false; }
      // heat
      this.sinceShot += dt; this.shootCd = Math.max(0, this.shootCd - dt);
      if (this.sinceShot > 0.28) {
        this.heat = Math.max(0, this.heat - (this.overheated ? 38 : 30) * dt);
        if (this.overheated && this.heat <= 24) this.overheated = false;
      }
      // dodge
      this.dodgeCd = Math.max(0, (this.dodgeCd || 0) - dt);
      if (this.pressed.KeyC) this.tryDodge();
      // attacks
      if (this.mouse.down && !this.overheated && this.shootCd <= 0) this.fireWeapon();
      if (this.mouse.rdown && this.missileCd <= 0) this.fireMissile();
      if (this.pressed.Space) this.usePulse();
      if (this.pressed.KeyR) this.useRepairKit();
      if (this.pressed.KeyE) this.tryInteract();
      for (let i = 1; i <= 4; i++) if (this.pressed['Digit' + i]) this.selectWeaponSlot(i - 1, true);
      if (this.pressed.KeyX) this.cycleWeapon(1, true);
    }

    tryDodge() {
      const p = this.player, st = this.stats, k = this.keys;
      if ((this.dodgeCd || 0) > 0 || p.dead) return;
      if (this.boostEnergy < 20) { this.feed('加力能量不足，无法闪避', 'warn', 1.6); this.audio().sfx('uiError', { vol: 0.6 }); return; }
      let ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      let iy = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
      const L = Math.hypot(ix, iy);
      if (L > 0) { ix /= L; iy /= L; } else { ix = -Math.cos(p.angle); iy = -Math.sin(p.angle); }
      this.dodgeDir = { x: ix, y: iy };
      this.dodgeT = 0.22; this.dodgeCd = 0.95;
      this.boostEnergy = Math.max(0, this.boostEnergy - 22);
      this.invuln = Math.max(this.invuln || 0, 0.42);
      const sp = Math.hypot(p.vel.x, p.vel.y);
      const spd = Math.max(sp + 180, 560);
      p.vel.x = ix * spd; p.vel.y = iy * spd;
      this.ringAt(p.pos.x, p.pos.y, '#9fe8ff', 78);
      this.cam.shake = Math.min(12, this.cam.shake + 2.6);
      this.aimBloom = Math.min(1, (this.aimBloom || 0) + 0.3);
      this.audio().sfx('dodge', { vol: 0.9 });
    }
    engineWorldPos(p, cx, cy, len) {
      const th = p.angle + Math.PI / 2, c = Math.cos(th), s = Math.sin(th);
      const meta = GOF.art.SHIP_META[this.state.ship] || { size: 256 };
      const sc = 1.15 * (this.stats.size || 48) / (meta.size || 256);
      const wx = p.pos.x + (cx * c - cy * s) * sc, wy = p.pos.y + (cx * s + cy * c) * sc;
      return { x: wx, y: wy, dirX: -Math.cos(p.angle), dirY: -Math.sin(p.angle), sc };
    }
    spawnEngineTrail(p, boosting) {
      const meta = GOF.art.SHIP_META[this.state.ship] || GOF.art.SHIP_META.phoenix;
      const hot = meta.hot || '#66e8ff';
      const ex = meta.exhaust || [[0, 92, 10]];
      for (const e of ex) {
        const w = this.engineWorldPos(p, e[0], e[1], e[2]);
        this.addParticle({ x: w.x + rnd(-2, 2), y: w.y + rnd(-2, 2), vx: w.dirX * (70 + Math.random() * 60) + p.vel.x * 0.25 + rnd(-18, 18), vy: w.dirY * (70 + Math.random() * 60) + p.vel.y * 0.25 + rnd(-18, 18), life: boosting ? 0.42 : 0.3, size: boosting ? 8 + Math.random() * 5 : 5 + Math.random() * 3, color: hot, type: 'glow', layer: 'add', drag: 2.2, grow: 1.8 });
        if (boosting) this.addParticle({ x: w.x, y: w.y, vx: w.dirX * 30 + rnd(-10, 10), vy: w.dirY * 30 + rnd(-10, 10), life: 0.5, size: 6, color: '#dff6ff', type: 'smoke', layer: 'under', drag: 1.2, grow: 2.2 });
      }
    }

    selectWeaponSlot(n, announce) {
      const owned = GOF.WEAPON_ORDER.filter((id) => this.state.weapons.includes(id));
      const id = owned[n]; if (!id) return;
      if (this.state.weapon !== id) { this.state.weapon = id; if (announce) { this.feed(`主武器：${GOF.WEAPONS[id].name}`, 'info', 1.8); this.audio().sfx('uiTab'); } }
      this.heat = Math.min(this.heat, 40); this.overheated = false; this.shootCd = Math.max(this.shootCd, 0.1);
      if (GOF.UI) GOF.UI.refreshWeaponSlots();
    }
    cycleWeapon(dir, announce) {
      const owned = GOF.WEAPON_ORDER.filter((id) => this.state.weapons.includes(id));
      if (owned.length <= 1) return;
      const i = owned.indexOf(this.state.weapon);
      const next = owned[(i + (dir || 1) + owned.length) % owned.length];
      this.state.weapon = next; this.heat = Math.min(this.heat, 40); this.overheated = false; this.shootCd = Math.max(this.shootCd, 0.1);
      this.audio().sfx('uiTab');
      if (announce) this.feed(`主武器：${GOF.WEAPONS[next].name}`, 'info', 1.8);
      if (GOF.UI) GOF.UI.refreshWeaponSlots();
    }
    findAimTarget() {
      const p = this.player;
      if (!p) return null;
      const f = this.noseDir();
      const pz = p.pos.z || 0;
      const cosCone = Math.cos(0.06);
      let best = null, bestScore = 1e9;
      for (const e of this.entities.enemies) {
        if (e.dead) continue;
        const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y, dz = (e.pos.z || 0) - pz;
        const d = Math.hypot(dx, dy, dz);
        if (d < 30 || d > 1700) continue;
        const dot = (dx * f.x + dy * f.y + dz * f.z) / d;
        if (dot < cosCone) continue;
        const score = d * (1.2 - dot) - (e.boss ? 60 : 0);
        if (score < bestScore) { bestScore = score; best = e; }
      }
      return best;
    }
    getObjectiveInfo() {
      const p = this.player, s = this.currentStory();
      if (!p || !s) return null;
      const step = s.step;
      const inSys = !!(this.system && (step.system === this.system.id || (step.station && GOF.STATIONS[step.station] && GOF.STATIONS[step.station].system === this.system.id)));
      if (step.system === this.system.id && (step.type === 'kill' || step.type === 'waves')) {
        let best = null, bd = 1e9;
        for (const e of this.entities.enemies) {
          if (e.dead) continue;
          if (e.source !== 'story' && e.source !== 'adds') continue;
          const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, (e.pos.z || 0) - (p.pos.z || 0));
          if (d < bd) { bd = d; best = e; }
        }
        if (best) return { target: { x: best.pos.x, y: best.pos.y, z: best.pos.z || 0, kind: 'combat' }, title: step.label || '', inSys: true };
        const at = step.encounter ? step.encounter.at : (step.at || null);
        if (at) return { target: { x: at.x, y: at.y, z: 0, kind: 'combat' }, title: step.label || '', inSys: true };
      }
      if (step.system === this.system.id && step.type === 'interact' && this.stepRt.marker && this.stepRt.marker.active) {
        const m = this.stepRt.marker;
        return { target: { x: m.x, y: m.y, z: 0, kind: 'dock' }, title: step.label || '', inSys: true };
      }
      if (this.station) return { target: { x: this.station.x, y: this.station.y, z: 0, kind: 'dock' }, title: step.label || '返回空间站', inSys: inSys };
      return null;
    }
    fireWeapon() {
      const p = this.player, st = this.stats;
      if (!p || p.dead || this.shootCd > 0 || this.overheated) return;
      const wid = this.state.weapon;
      const wv = GOF.WEAPONS[wid] || GOF.WEAPONS.pulse;
      const fwd = this.noseDir();
      const pz = p.pos.z || 0;
      const tg = this.aimTarget && !this.aimTarget.dead ? this.aimTarget : null;
      const a = p.angle;
      // ship-relative up vector (spread fan axis)
      const rxv = -Math.sin(a), ryv = Math.cos(a), rzv = 0;
      let ux = fwd.y * rzv - fwd.z * ryv, uy = fwd.z * rxv - fwd.x * rzv, uz = fwd.x * ryv - fwd.y * rxv;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const n = Math.max(1, wv.pellets || 1);
      const spd = wv.speed || 900;
      for (let i = 0; i < n; i++) {
        let dx = fwd.x, dy = fwd.y, dz = fwd.z;
        // soft aim assist toward locked target (with simple lead)
        if (tg) {
          const tx = tg.pos.x - p.pos.x, ty = tg.pos.y - p.pos.y, tz = (tg.pos.z || 0) - pz;
          const td = Math.hypot(tx, ty, tz) || 1;
          const dot = (tx * dx + ty * dy + tz * dz) / td;
          if (dot > 0.975) {
            const tt = Math.min(0.7, td / spd);
            const lx = tx + (tg.vel ? tg.vel.x : 0) * tt, ly = ty + (tg.vel ? tg.vel.y : 0) * tt, lz = tz;
            const ld = Math.hypot(lx, ly, lz) || 1;
            const k = wid === 'rail' ? 0.65 : 0.92;
            dx = dx * (1 - k) + (lx / ld) * k;
            dy = dy * (1 - k) + (ly / ld) * k;
            dz = dz * (1 - k) + (lz / ld) * k;
            const dl2 = Math.hypot(dx, dy, dz) || 1;
            dx /= dl2; dy /= dl2; dz /= dl2;
          }
        }
        let off = 0;
        if (n > 1) off = ((i / (n - 1)) - 0.5) * 2 * (wv.spread || 0.2);
        else if (wv.spread) off = (Math.random() * 2 - 1) * wv.spread * 0.5;
        if (off) {
          const c2 = Math.cos(off), s2 = Math.sin(off);
          dx = dx * c2 + ux * s2; dy = dy * c2 + uy * s2; dz = dz * c2 + uz * s2;
        }
        this.state.stats.shots++;
        const crit = Math.random() < (st.crit || 0);
        const r0 = (p.radius || 30) * 0.9;
        const ox = p.pos.x + dx * r0, oy = p.pos.y + dy * r0, oz = pz + dz * r0;
        const life = (wv.range || 1000) / spd;
        this.entities.bullets.push({
          x: ox, y: oy, z: oz, px: ox, py: oy, pz: oz,
          vx: dx * spd, vy: dy * spd, vz: dz * spd,
          life: life, maxLife: life,
          dmg: (wv.dmg || 10) * (st.dmgMult || 1), crit: crit, color: wv.color || '#5fe8ff', size: wv.size || 4,
          pierce: wv.pierce || 0, weapon: wid, hit: new Set(), ally: false, dead: false,
        });
      }
      this.addParticle({ x: p.pos.x + fwd.x * 40, y: p.pos.y + fwd.y * 40, z: pz + fwd.z * 40, vx: 0, vy: 0, vz: 0, life: 0.07, size: wv.cd > 0.3 ? 34 : 22, color: wv.color || '#5fe8ff', type: 'glow', layer: 'add', drag: 0 });
      this.heat = Math.min(100, this.heat + (wv.heat || 1));
      if (this.heat >= 100) {
        this.heat = 100; this.overheated = true;
        this.feed('武器过热 · 强制冷却', 'warn', 1.6);
        this.audio().sfx('overheat', { vol: 0.8 });
      }
      this.shootCd = wv.cd || 0.12;
      this.sinceShot = 0;
      const heavy = (wv.cd || 0) > 0.3;
      this.aimBloom = Math.min(1, (this.aimBloom || 0) + (heavy ? 0.42 : 0.07));
      this.pulseRecoil = Math.max(this.pulseRecoil || 0, heavy ? 0.24 : 0.07);
      if (heavy) this.cam.shake = Math.min(9, this.cam.shake + 2.2);
      this.audio().sfx(wv.sfx || 'laser', { vol: heavy ? 0.62 : 0.34 });
    }
    fireMissile() {
      const p = this.player, st = this.stats;
      if (this.missileCd > 0) return;
      if (this.state.missiles <= 0) { this.audio().sfx('uiError'); this.feed('导弹挂架已空 · 返回空间站补给', 'warn', 1.8); this.missileCd = 0.5; return; }
      let target = this.pickAimEnemy();
      if (!target) { let bd = 1200; for (const e of this.entities.enemies) { if (e.dead) continue; const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y); if (d < bd) { bd = d; target = e; } } }
      const pz = p.pos.z || 0;
      const fwd = this.noseDir();
      let dx = fwd.x, dy = fwd.y, dz = fwd.z;
      if (target) { dx = target.pos.x - p.pos.x; dy = target.pos.y - p.pos.y; dz = (target.pos.z || 0) - pz; }
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      this.state.missiles--; this.missileCd = 0.7;
      const ox = p.pos.x + dx * 34, oy = p.pos.y + dy * 34, oz = pz + dz * 34;
      this.missiles.push({ x: ox, y: oy, z: oz, dx, dy, dz, speed: 460, target, life: 4.4, dmg: 95 * st.dmgMult, smokeT: 0, dead: false });
      this.addParticle({ x: ox, y: oy, z: oz, vx: 0, vy: 0, life: 0.15, size: 26, color: '#ffcf8a', type: 'glow', layer: 'add', drag: 0 });
      this.cam.shake = Math.min(8, this.cam.shake + 1.2);
      this.audio().sfx('missile');
      this.pulseRecoil = Math.max(this.pulseRecoil || 0, 0.22);
    }
    usePulse() {
      const p = this.player;
      if (this.pulseCd > 0 || p.dead) return;
      this.pulseCd = 9;
      this.pulseRing = { x: p.pos.x, y: p.pos.y, t: 0, dur: 0.55 };
      this.invuln = Math.max(this.invuln, 0.45);
      this.cam.shake = Math.min(16, this.cam.shake + 6.5);
      this.hitStop = Math.max(this.hitStop, 0.08);
      this.killFlash = Math.max(this.killFlash || 0, 0.5);
      this.slowmoT = Math.max(this.slowmoT || 0, 0.16);
      const R = 280;
      const ppz = p.pos.z || 0;
      for (const b of this.entities.ebullets) {
        const bd3 = Math.hypot(b.x - p.pos.x, b.y - p.pos.y, (b.z || 0) - ppz);
        if (bd3 < R) { b.dead = true; this.addParticle({ x: b.x, y: b.y, vx: rnd(-60, 60), vy: rnd(-60, 60), life: 0.3, size: 10, color: '#8ff4ff', type: 'glow', layer: 'add', drag: 2 }); }
      }
      for (const e of this.entities.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, (e.pos.z || 0) - ppz);
        if (d < R + e.radius) {
          const nx = (e.pos.x - p.pos.x) / (d || 1), ny = (e.pos.y - p.pos.y) / (d || 1);
          e.vel.x += nx * 420; e.vel.y += ny * 420;
          this.applyDamage(e, 34 * this.stats.dmgMult, { crit: false, silent: true });
        }
      }
this.ringAt(p.pos.x, p.pos.y, '#5fe8ff', 60, ppz);
      for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; this.addParticle({ x: p.pos.x + Math.cos(a) * 40, y: p.pos.y + Math.sin(a) * 40, z: ppz, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620, vz: 0, life: 0.45, size: 3, color: '#9ff2ff', type: 'spark', layer: 'add', drag: 2.4 }); }
      this.audio().sfx('pulse');
      this.feed('相位脉冲释放 · 弹幕清除', 'info', 1.8);
    }
    ringAt(x, y, color, maxR, z) {
      this.addParticle({ x, y, z: z || 0, vx: 0, vy: 0, life: 0.55, size: 20, color, type: 'ring', layer: 'add', drag: 0, grow: maxR, startSize: 12 });
    }
    tryInteract() {
      const p = this.player, s = this.currentStory();
      if (s && s.step.type === 'interact' && s.step.system === this.system.id && this.stepRt.marker && this.stepRt.marker.active) {
        const m = this.stepRt.marker;
        if (dist(p.pos.x, p.pos.y, m.x, m.y) < 210 && Math.abs(p.pos.z || 0) < 200) { this.triggerStepInteract(); return; }
      }
      if (this.station) {
        const d = dist(p.pos.x, p.pos.y, this.station.x, this.station.y);
        if (d < 350 && Math.abs(p.pos.z || 0) < 180) { this.dockAtStation(); return; }

        if (d < 900) { this.feed(Math.abs(p.pos.z || 0) >= 180 && d < 350 ? '调整高度至空间站泊位平面（Z 轴回中）后再按 E 停靠' : '靠近空间站泊位后再按 E 停靠', 'dim', 1.6); return; }
      }
      this.feed('附近没有可交互目标', 'dim', 1.4);
    }
    dockAtStation() {
      const p = this.player, stInfo = this.station, station = stInfo && GOF.STATIONS[stInfo.id];
      if (!station || p.dead) return;
      // hostile suppression check
      let threat = 0;
      for (const e of this.entities.enemies) if (!e.dead && Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, (e.pos.z || 0) - (p.pos.z || 0)) < 1000) threat++;
      if (threat > 0) {
        this.feed('敌方火力压制泊位，无法对接！', 'danger', 2.4); this.audio().sfx('uiError'); this.cam.shake = Math.min(10, this.cam.shake + 3); return;
      }
      this.state.lastStation = station.id; this.state.currentSystem = this.system.id;
      // repairs & restock
      this.refreshStats('full');
      this.state.missiles = this.stats.maxMissiles;
      this.heat = 0; this.overheated = false; this.boostEnergy = 100;
      this.entities.ebullets.length = 0;
      // clear non-story enemies peacefully
      this.entities.enemies.forEach((e) => { if (e.source !== 'story' && e.source !== 'adds') e.dead = true; });
      this.entities.enemies = this.entities.enemies.filter((e) => !e.dead);
      // contract deliveries
      const done = this.completeDockContracts(station.id);
      if (done.length) this.audio().sfx('mission', { vol: 0.7 });
      this.audio().setMode('station');
      const s = this.currentStory();
      const isStepDock = s && s.step.type === 'dock' && s.step.station === station.id;
      const open = () => {
        if (this.mode === 'warp' || this.mode === 'ending') return;
        if (GOF.UI) GOF.UI.openStation(station.id);
      };
      if (isStepDock) {
        this.completeStep({ onFinished: open });
      } else {
        this.saveGame();
        this.entities.enemies.forEach((e) => { if (e.source === 'story' || e.source === 'adds') e.dead = true; });
        this.entities.enemies = this.entities.enemies.filter((e) => !e.dead);
        open();
      }
    }
    onUndock() {
      const p = this.player, stInfo = this.station;
      if (p && stInfo) { p.pos.x = stInfo.x; p.pos.y = stInfo.y + 330; p.pos.z = 0; p.vel.x = 0; p.vel.y = 0; p.vel.z = 0; p.angle = Math.PI / 2; p.pitch = 0; this.cam.x = p.pos.x; this.cam.y = p.pos.y - 120; }
      this.invuln = Math.max(this.invuln, 2.2);
      this.clearInputs();
      this.ambientTimer = Math.max(this.ambientTimer, 10);
      this.ensureContracts(stInfo ? stInfo.id : this.state.lastStation);
      this.saveGame();
      this.afterArrive();
    }
    updateAsteroids(dt) {
      for (const a of this.asteroids) { if (!a.alive) continue; a.rot += a.spin * dt; if (a.flash > 0) a.flash -= dt; }
    }

    /* =====================================================================
     * TARGETING
     * =================================================================== */
    pickAimEnemy() {
      const p = this.player;
      if (!p) return null;
      const nd = this.noseDir();
      let best = null, bestScore = 1e9;
      for (const e of this.entities.enemies) {
        if (e.dead || e.warpIn > 0.4) continue;
        const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y, dz = (e.pos.z || 0) - (p.pos.z || 0);
        const d = Math.hypot(dx, dy, dz);
        if (d < 1 || d > 1900) continue;
        const dot = (dx * nd.x + dy * nd.y + dz * nd.z) / d;
        if (dot < Math.cos(0.20)) continue;
        const score = d * (1.25 - dot) - (e.boss ? 70 : 0);
        if (score < bestScore) { bestScore = score; best = e; }
      }
      return best;
    }
    updateTarget() {
      const prev = this.target;
      const t = this.pickAimEnemy();
      this.target = t || null;
      if (t && t !== prev) { this.audio().sfx('lock', { vol: 0.7 }); this.aimBloom = Math.max(this.aimBloom || 0, 0.25); }
    }

    /* =====================================================================
     * ENEMIES
     * =================================================================== */
    makeEnemy(type, x, y, opts) {
      opts = opts || {};
      const def = GOF.ENEMIES[type];
      const lv = this.state.level;
      let scale = opts.scaleMult || (def.boss ? Math.min(1.4, 1 + 0.05 * (lv - 1)) : (1 + 0.065 * (lv - 1) + 0.05 * (this.system.danger - 1)));
      if (opts.scaleMult) scale = opts.scaleMult;
      const hp = Math.round(def.hp * scale), shield = Math.round((def.shield || 0) * scale);
      const e = {
        uid: this.nextId++, type, def, name: def.name, faction: def.faction, boss: !!def.boss,
        pos: { x, y }, vel: { x: 0, y: 0 }, angle: 0, hp, maxHp: hp, shield, maxShield: shield,
        radius: def.radius * (def.boss ? 1 : Math.min(1.2, 0.94 + 0.06 * scale)), size: def.size, visualSize: def.size, speed: def.speed, accel: def.accel,
        color: def.color, art: def.art, xp: def.xp, credits: def.credits, drop: def.drop || 0, pattern: def.pattern, bulletSpeed: def.bulletSpeed, range: def.range, dmg: def.dmg,
        source: opts.source || 'ambient', contractId: opts.contractId || null, stepRef: opts.stepRef || null, wave: opts.wave,
        warpIn: def.boss ? 1.1 : 0.75, invuln: def.boss ? 0.75 : 0.4, hitFlash: 0, shieldFlash: 0, dead: false,
        fireTimer: 0.9 + Math.random() * 1.2, orbitDir: Math.random() < 0.5 ? -1 : 1, orbitPhase: Math.random() * TAU,
        ringOff: Math.random() * TAU, chargeShot: null, scale, spawnT: 0,
      };
      if (def.boss) {
        e.bossState = { phase: 0, attackIdx: Math.floor(Math.random() * def.attackPatterns.length), attackTimer: 2.0, spiralT: 0, spiralAcc: 0, spiralAngle: Math.random() * TAU, spiralDir: Math.random() < 0.5 ? 1 : -1, spiralStep: 0, moveA: Math.random() * TAU, charge: null, chargeCd: 4, ringOff: 0 };
      }
      return e;
    }
    spawnFormation(ids, cx, cy, opts) {
      opts = opts || {};
      const n = ids.length;
      ids.forEach((type, i) => {
        const def = GOF.ENEMIES[type]; if (!def) return;
        let a = (i / n) * TAU + rnd(0, 0.6);
        let d = n > 1 ? 80 + (i % 3) * 62 + rnd(0, 20) : 0;
        if (def.boss) d = 0;
        let x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const dc = Math.hypot(x, y); if (dc > 3150) { x = x / dc * 3150; y = y / dc * 3150; }
        const e = this.makeEnemy(type, x, y, opts);
        if (this.player) e.angle = Math.atan2(this.player.pos.y - y, this.player.pos.x - x);
        this.entities.enemies.push(e);
        this.addWarpIn(x, y, def.color, def.boss ? 2.2 : 1);
      });
    }
    spawnAllies(ids, cx, cy) {
      ids.forEach((type, i) => {
        const info = GOF.art.getShipAny(type);
        const cruiser = type === 'federation_cruiser';
        const n = ids.length;
        const a = (i / n) * TAU;
        const al = {
          kind: type, pos: { x: cx + Math.cos(a) * 220, y: cy + Math.sin(a) * 180 + 260 }, vel: { x: 0, y: 0 }, angle: -Math.PI / 2,
          sprite: info.canvas, size: cruiser ? 100 : 36, radius: cruiser ? 72 : 18, speed: cruiser ? 270 : 470,
          offX: (i - (n - 1) / 2) * (cruiser ? 190 : 86), offY: 300 + (cruiser ? 90 : i % 2 * 70), fireCd: 0.6 + i * 0.25, warpIn: 0.7, hot: '#7fd8ff', trailT: 0,
          name: cruiser ? '联邦巡洋舰' : (i % 2 ? '星火僚机' : '联邦僚机'), storyAlly: true, heavy: cruiser,
        };
        this.allies.push(al);
        this.ringAt(al.pos.x, al.pos.y, '#7fd8ff', cruiser ? 140 : 70);
      });
      this.feed('联军舰队已抵达战区！', 'reward', 3.5);
    }
    spawnWingmen() {
      if (!this.player || !this.state) return;
      this.allies = this.allies.filter((a) => !a.wingman);
      const list = Array.isArray(this.state.wingmen) ? this.state.wingmen : [];
      if (!list.length) return;
      const n = list.length;
      list.forEach((id, i) => {
        const def = GOF.WINGMEN.find((w) => w.id === id); if (!def) return;
        const info = GOF.art.getShipAny(def.art, { tint: def.tint });
        const heavy = def.id === 'wing_gunship';
        const al = {
          kind: def.id, wingman: true, heavy, pos: { x: this.player.pos.x + (i - (n - 1) / 2) * 96, y: this.player.pos.y + 230 + i * 54 },
          vel: { x: 0, y: 0 }, angle: -Math.PI / 2, sprite: info.canvas,
          size: def.size, radius: def.radius, speed: def.speed,
          offX: (i - (n - 1) / 2) * 104, offY: 215 + (i % 2) * 64,
          fireCd: 0.5 + i * 0.22, fireRate: def.fireCd, dmg: def.dmg, shots: def.shots || 1, boltSpeed: def.boltSpeed || 1150,
          warpIn: 0.6, hot: def.color, trailT: 0, name: def.name, color: def.color,
        };
        this.allies.push(al);
        this.ringAt(al.pos.x, al.pos.y, def.color, 60);
      });
    }
    hireWingman(id) {
      const def = GOF.WINGMEN.find((w) => w.id === id);
      if (!def) return { ok: false, msg: '未知僚机型号' };
      if (!Array.isArray(this.state.wingmen)) this.state.wingmen = [];
      const max = GOF.WINGMEN_MAX || 2;
      if (this.state.wingmen.length >= max) return { ok: false, msg: `编队已满（最多 ${max} 名僚机）` };
      if (def.id === 'wing_gunship' && this.state.wingmen.includes(id)) return { ok: false, msg: '铁卫炮艇每支编队仅限 1 艘' };
      if (this.state.credits < def.price) return { ok: false, msg: `信用点不足（还差 ${fmtNum(def.price - this.state.credits)} CR）` };
      this.state.credits -= def.price;
      this.state.wingmen.push(id);
      if (this.player && this.system) this.spawnWingmen();
      this.audio().sfx('uiEquip');
      this.feed(`已雇佣僚机「${def.name}」  -${fmtNum(def.price)} CR`, 'trade', 4);
      this.saveGame();
      return { ok: true, msg: `「${def.name}」已加入编队` };
    }
    dismissWingman(index) {
      if (!Array.isArray(this.state.wingmen) || index < 0 || index >= this.state.wingmen.length) return { ok: false, msg: '编队中没有该僚机' };
      const id = this.state.wingmen[index];
      const def = GOF.WINGMEN.find((w) => w.id === id);
      this.state.wingmen.splice(index, 1);
      if (this.player && this.system) this.spawnWingmen();
      this.feed(`僚机「${def ? def.name : id}」已解雇`, 'dim', 3);
      this.audio().sfx('ui');
      this.saveGame();
      return { ok: true, msg: '已解雇该僚机' };
    }
    buyRepairKit() {
      const price = GOF.REPAIR_KIT_PRICE || 900, max = GOF.REPAIR_KIT_MAX || 5;
      if ((this.state.repairKits || 0) >= max) return { ok: false, msg: '维修套件已达携带上限' };
      if (this.state.credits < price) return { ok: false, msg: `信用点不足（还差 ${fmtNum(price - this.state.credits)} CR）` };
      this.state.credits -= price;
      this.state.repairKits = (this.state.repairKits || 0) + 1;
      this.audio().sfx('uiBuy');
      this.feed(`购入维修套件 ×1  -${fmtNum(price)} CR`, 'trade', 3);
      this.saveGame();
      return { ok: true, msg: `维修套件 ×${this.state.repairKits}` };
    }
    useRepairKit() {
      const p = this.player;
      if (!p || p.dead) return;
      if ((this.state.repairKits || 0) <= 0) { this.audio().sfx('uiError'); this.feed('维修套件已用完 · 可在军械库补给', 'warn', 1.8); return; }
      if (p.hull >= this.stats.maxHull - 0.5 && p.shield >= this.stats.maxShield - 0.5) { this.audio().sfx('uiError'); this.feed('舰体与护盾完好，无需维修', 'dim', 1.4); return; }
      this.state.repairKits--;
      const heal = Math.round(this.stats.maxHull * 0.35);
      const shield = Math.round(this.stats.maxShield * 0.25);
      p.hull = Math.min(this.stats.maxHull, p.hull + heal);
      p.shield = Math.min(this.stats.maxShield, p.shield + shield);
      this.invuln = Math.max(this.invuln, 0.35);
      this.ringAt(p.pos.x, p.pos.y, '#6effb0', 90);
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * TAU;
        this.addParticle({ x: p.pos.x + Math.cos(a) * 26, y: p.pos.y + Math.sin(a) * 26, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, life: 0.55, size: 4, color: '#6effb0', type: 'glow', layer: 'add', drag: 1.8, grow: 1.8 });
      }
      this.addText(p.pos.x, p.pos.y - 38, `维修完成 +${heal} 装甲`, '#6effb0', 15);
      this.feed(`维修套件启动：装甲 +${heal} · 护盾 +${shield}（剩余 ×${this.state.repairKits}）`, 'info', 2.4);
      this.audio().sfx('heal');
    }
    bossAdds(e, n) {
      const total = this.entities.enemies.filter((x) => !x.dead).length;
      const count = Math.min(n, Math.max(0, 24 - total));
      for (let i = 0; i < count; i++) {
        const a = Math.random() * TAU, d = e.radius + 70 + i * 24;
        const x = clamp(e.pos.x + Math.cos(a) * d, -3000, 3000), y = clamp(e.pos.y + Math.sin(a) * d, -3000, 3000);
        const add = this.makeEnemy('void_spawn', x, y, { source: 'story', stepRef: e.stepRef });
        add.warpIn = 0.4; add.invuln = 0.25; add.angle = e.angle;
        this.entities.enemies.push(add); this.addWarpIn(x, y, '#ff7ae0', 0.7);
      }
    }
    updateEnemies(dt) {
      const list = this.entities.enemies, p = this.player, px = p.pos.x, py = p.pos.y;
      const pzT = clamp(p.pos.z || 0, -320, 320);
      for (const e of list) { if (!e.dead) e.pos.z = (e.pos.z || 0) + (pzT - (e.pos.z || 0)) * (1 - Math.exp(-1.8 * dt)); }
      // separation pass
      for (let i = 0; i < list.length; i++) {
        const a = list[i]; a.sepX = 0; a.sepY = 0;
        if (a.dead || a.boss) continue;
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j]; if (b.dead || b.warpIn > 0.2) continue;
          const dx = a.pos.x - b.pos.x, dy = a.pos.y - b.pos.y, d = Math.hypot(dx, dy), min = (a.radius + b.radius) * 1.7;
          if (d > 0.01 && d < min) {
            const push = (min - d) / min * 160 * (a.boss ? 0 : 1), pushB = (min - d) / min * 160 * (b.boss ? 0 : 1);
            const nx = dx / d, ny = dy / d;
            a.sepX += nx * push; a.sepY += ny * push; b.sepX -= nx * pushB; b.sepY -= ny * pushB;
          }
        }
      }
      for (const e of list) {
        if (e.dead) continue;
        if (e.hitFlash > 0) e.hitFlash -= dt;
        if (e.shieldFlash > 0) e.shieldFlash -= dt;
        if (e.warpIn > 0) e.warpIn -= dt;
        if (e.invuln > 0) e.invuln -= dt;
        e.spawnT += dt;
        if (e.boss) this.updateBoss(e, dt);
        else this.updateNormalEnemy(e, dt);
        // clamp world
        const dc = Math.hypot(e.pos.x, e.pos.y);
        if (dc > 3350) { e.pos.x = e.pos.x / dc * 3350; e.pos.y = e.pos.y / dc * 3350; }
      }
    }
    updateNormalEnemy(e, dt) {
      const p = this.player, def = e.def;
      if (e.warpIn > 0.25) { e.angle = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x); return; }
      const dx = p.pos.x - e.pos.x, dy = p.pos.y - e.pos.y, d = Math.hypot(dx, dy) || 1;
      // preferred orbit position
      const orbitR = { void_scout: 350, void_stinger: 320, void_weaver: 520, void_warden: 560, void_spawn: 240, redfang_raider: 360, redfang_gunship: 480, redfang_sniper: 660 }[e.type] || 380;
      const a = e.orbitPhase + this.time * e.orbitDir * (e.type === 'redfang_sniper' ? 0.18 : 0.34);
      const far = d > 1500;
      let tx, ty;
      if (far) { tx = p.pos.x + Math.cos(a) * 0 + (dx / d) * 220 - (dy / d) * 120; ty = p.pos.y + (dy / d) * 220 + (dx / d) * 120; }
      else { tx = p.pos.x + Math.cos(a) * orbitR; ty = p.pos.y + Math.sin(a) * orbitR; }
      let vx = (tx - e.pos.x), vy = (ty - e.pos.y); const vl = Math.hypot(vx, vy) || 1;
      const sp = e.speed * (far ? 1.25 : 1);
      const aimX = e.orbitPhase + this.time * e.orbitDir * 0.34;
      const desiredX = p.pos.x + Math.cos(aimX) * orbitR, desiredY = p.pos.y + Math.sin(aimX) * orbitR;
      let dvx = desiredX - e.pos.x, dvy = desiredY - e.pos.y; const dl = Math.hypot(dvx, dvy);
      if (dl > 40) { dvx = dvx / dl * sp; dvy = dvy / dl * sp; } else { dvx = Math.cos(aimX + Math.PI / 2) * e.orbitDir * sp * 0.6; dvy = Math.sin(aimX + Math.PI / 2) * e.orbitDir * sp * 0.6; }
      if (e.type === 'redfang_sniper') { dvx *= 0.6; dvy *= 0.6; }
      if (d < 170) { dvx -= (dx / d) * sp * 0.9; dvy -= (dy / d) * sp * 0.9; }
      e.vel.x += (dvx + (e.sepX || 0) - e.vel.x) * Math.min(1, 2.0 * dt);
      e.vel.y += (dvy + (e.sepY || 0) - e.vel.y) * Math.min(1, 2.0 * dt);
      if (e.chargeShot) { e.vel.x *= 0.9; e.vel.y *= 0.9; }
      e.pos.x += e.vel.x * dt; e.pos.y += e.vel.y * dt;
      // face
      const wantA = Math.atan2(dy, dx);
      if (e.chargeShot) e.angle = e.chargeShot.angle; else e.angle += clamp(angDiff(e.angle, wantA), -def.turn * dt, def.turn * dt);
      // contact with player
      if (d < e.radius + p.radius * 0.8) {
        this.damagePlayer(6 + this.system.danger, e);
        const nx = -dx / d, ny = -dy / d; e.vel.x += nx * 260; e.vel.y += ny * 260;
      }
      // charging shot
      if (e.chargeShot) {
        e.chargeShot.t -= dt;
        if (e.chargeShot.t <= 0) {
          this.enemyShootBullet(e, e.chargeShot.angle, { speed: 1080, dmgMult: 1.0, size: 5.5, kind: 'rail', life: 1.6, aim3d: true });
          this.audio().sfx('rail', { vol: 0.4 });
          e.chargeShot = null; e.fireTimer = rnd(def.fireCd[0], def.fireCd[1]);
        }
        return;
      }
      // fire
      e.fireTimer -= dt;
      if (e.fireTimer <= 0 && d < e.range && d > 60 && e.invuln <= 0) {
        e.fireTimer = rnd(def.fireCd[0], def.fireCd[1]);
        this.enemyFire(e);
      }
    }
    enemyFire(e) {
      const p = this.player;
      const aim = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x);
      const pat = e.pattern;
      if (pat === 'single') this.enemyShootBullet(e, aim + rnd(-0.045, 0.045), { aim3d: true });
      else if (pat === 'twin') { this.enemyShootBullet(e, aim - 0.075, { aim3d: true }); this.enemyShootBullet(e, aim + 0.075, { aim3d: true }); }
      else if (pat === 'fan3') { for (let i = -1; i <= 1; i++) this.enemyShootBullet(e, aim + i * 0.2, { speedMult: 0.92, aim3d: true }); }
      else if (pat === 'ring8') {
        e.ringOff += 0.42;
        this.enemyRing(e, 8, { phase: e.ringOff, speedMult: 0.74, dmgMult: 0.9 });
        this.audio().sfx('enemyHeavy', { vol: 0.55 });
      } else if (pat === 'sniper') {
        e.chargeShot = { t: 0.95, dur: 0.95, angle: aim, len: e.range * 0.85 };
        this.audio().sfx('charge', { vol: 0.7 });
      }
    }
    enemyShootBullet(e, angle, opts) {
      opts = opts || {};
      const sp = (opts.speed != null ? opts.speed : e.bulletSpeed * (opts.speedMult || 1));
      const ez = e.pos.z || 0;
      let dx, dy, dz;
      if (opts.dir) { dx = opts.dir.x; dy = opts.dir.y; dz = opts.dir.z; }
      else if (opts.aim3d) {
        const p = this.player;
        const cx = Math.cos(angle), cy = Math.sin(angle);
        const hd = Math.max(1, (p.pos.x - e.pos.x) * cx + (p.pos.y - e.pos.y) * cy);
        const ta = Math.atan2((p.pos.z || 0) - ez, hd) + (opts.pitch || 0);
        dx = cx * Math.cos(ta); dy = cy * Math.cos(ta); dz = Math.sin(ta);
      } else {
        dx = Math.cos(angle); dy = Math.sin(angle); dz = 0;
      }
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const r0 = e.radius * 0.55 + 6;
      const x = e.pos.x + dx * r0, y = e.pos.y + dy * r0, z = ez + dz * r0;
      const dmg = e.dmg * (opts.dmgMult || 1) * (e.scale ? Math.sqrt(e.scale) : 1);
      const size = opts.size != null ? opts.size : 5;
      this.entities.ebullets.push({
        x, y, z, px: x, py: y, pz: z,
        vx: dx * sp, vy: dy * sp, vz: dz * sp,
        life: opts.life != null ? opts.life : Math.min(1800, (opts.range || e.range) + 350) / sp,
        dmg, color: opts.color || e.color, size, kind: opts.kind || 'orb',
        angle: Math.atan2(dy, dx), dead: false,
      });
      if (!opts.silent) this.audio().sfx(size > 5.5 || e.boss ? 'enemyHeavy' : 'enemyShot', { vol: 0.8 });
    }
    // ring of bullets in the plane that faces the player (3D bullet pattern)
    enemyRing(e, n, opts) {
      opts = opts || {};
      const p = this.player, ez = e.pos.z || 0;
      let nx = p.pos.x - e.pos.x, ny = p.pos.y - e.pos.y, nz = (p.pos.z || 0) - ez;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      let ux = -ny, uy = nx, uz = 0;
      let ul = Math.hypot(ux, uy, uz);
      if (ul < 0.25) { ux = 1; uy = 0; uz = 0; ul = 1; }
      ux /= ul; uy /= ul; uz /= ul;
      const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
      const off = opts.phase || 0;
      for (let i = 0; i < n; i++) {
        const a = off + (i / n) * TAU;
        const ca = Math.cos(a), sa = Math.sin(a);
        this.enemyShootBullet(e, 0, {
          dir: { x: ux * ca + vx * sa, y: uy * ca + vy * sa, z: uz * ca + vz * sa },
          speedMult: opts.speedMult, dmgMult: opts.dmgMult, silent: opts.silent,
          color: opts.color, kind: opts.kind,
        });
      }
    }
    updateBoss(e, dt) {
      const p = this.player, def = e.def, st = e.bossState;
      // phase check
      const ratio = e.hp / e.maxHp;
      let phase = 0; for (const th of (def.phases || [])) if (ratio <= th) phase++;
      if (phase > st.phase) {
        st.phase = phase; st.attackTimer = 0.9; st.charge = null; st.burstT = 0.85;
        const CINE_T = ['', '狂怒 · 护盾崩解', '终焉 · 火力全开', '毁灭 · 虚空回响'];
        const CINE_S = ['', '敌方弹幕密度提升 — 注意环形扩散与追踪鱼雷', '空间相位锁定 — 高密度环形弹幕展开', '虚空核心超载 — 全向火线压制'];
        const pi = Math.min(CINE_T.length - 1, phase);
        this.bossCine = { t: 0, dur: 1.75, boss: e, title: CINE_T[pi], sub: CINE_S[pi], phase: phase + 1 };
        this.slowmoT = Math.max(this.slowmoT || 0, 1.15);
        this.hitStop = Math.max(this.hitStop || 0, 0.12);
        this.enemyRing(e, 22, { phase: rnd(0, 0.2), speedMult: 0.7, color: '#ffffff', silent: true });
        this.cam.shake = Math.min(22, this.cam.shake + 12);
        this.ringAt(e.pos.x, e.pos.y, e.color, e.radius * 4);
        this.addExplosion(e.pos.x, e.pos.y, e.radius * 1.2, e.color, 'enemy');
        this.feed(`${e.name} 进入第 ${phase + 1} 阶段！`, 'danger', 3);
        this.audio().sfx('bossWarn', { vol: 0.8 });
        this.audio().setMode('boss');
      }
      // cinematic phase transition: boss holds fire while the camera sweeps, then unleashes a burst
      if (this.bossCine && this.bossCine.boss === e) {
        e.warpIn = Math.max(0, e.warpIn - dt);
        e.angle = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x);
        if (st.burstT != null) {
          st.burstT -= dt;
          if (st.burstT <= 0) {
            st.burstT = null;
            this.enemyRing(e, 18, { phase: rnd(0, 0.3), speedMult: 0.58, color: '#ff8a5c', dmgMult: 0.85 });
            this.enemyRing(e, 12, { phase: rnd(0, 0.3), speedMult: 0.88, color: '#ffd47a', silent: true, dmgMult: 0.85 });
            this.addExplosion(e.pos.x, e.pos.y, e.radius * 0.9, e.color, 'enemy');
            this.cam.shake = Math.min(20, this.cam.shake + 7);
            this.audio().sfx('enemyHeavy', { vol: 0.9 });
          }
        }
        return;
      }
      if (e.warpIn > 0.3) { e.angle = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x); return; }
      // charge state
      if (st.charge) {
        const c = st.charge;
        c.t -= dt;
        if (c.mode === 'tele') {
          e.angle = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x);
          c.dx = Math.cos(e.angle); c.dy = Math.sin(e.angle);
          e.vel.x *= 0.86; e.vel.y *= 0.86;
          if (c.t <= 0) { c.mode = 'dash'; c.t = 0.58; c.hit = false; this.audio().sfx('dash'); }
        } else {
          e.pos.x += c.dx * 980 * dt; e.pos.y += c.dy * 980 * dt;
          e.vel.x = c.dx * 980; e.vel.y = c.dy * 980;
          for (let i = 0; i < 2; i++) this.addParticle({ x: e.pos.x - c.dx * e.radius * 0.6 + rnd(-20, 20), y: e.pos.y - c.dy * e.radius * 0.6 + rnd(-20, 20), vx: -c.dx * rnd(60, 200) + rnd(-40, 40), vy: -c.dy * rnd(60, 200) + rnd(-40, 40), life: 0.45, size: 16, color: e.color, type: 'glow', layer: 'add', drag: 1.8, grow: 1.4 });
          if (!c.hit && dist(e.pos.x, e.pos.y, p.pos.x, p.pos.y) < e.radius * 0.88 + p.radius) {
            c.hit = true; this.damagePlayer(24 + phase * 4, e); this.cam.shake = Math.min(20, this.cam.shake + 10);
          }
          if (c.t <= 0) { st.charge = null; st.attackTimer = 1.0; st.chargeCd = 5.5 - phase; e.vel.x *= 0.2; e.vel.y *= 0.2; }
        }
        if (e.bossState.spiralT > 0) { /* pause spiral during dash */ }
        return;
      }
      // movement: orbit player
      const orbitR = e.type === 'void_lord' ? 690 : e.type === 'void_herald' ? 620 : 560;
      st.moveA += dt * (0.22 + phase * 0.05) * (st.dir || (st.dir = Math.random() < 0.5 ? -1 : 1));
      const tx = p.pos.x + Math.cos(st.moveA) * orbitR, ty = p.pos.y + Math.sin(st.moveA) * orbitR;
      const dx = tx - e.pos.x, dy = ty - e.pos.y, dl = Math.hypot(dx, dy) || 1;
      const sp = e.speed * (1 + 0.15 * phase);
      const dvx = dx / dl * Math.min(sp, dl * 2), dvy = dy / dl * Math.min(sp, dl * 2);
      e.vel.x += (dvx - e.vel.x) * Math.min(1, 1.7 * dt); e.vel.y += (dvy - e.vel.y) * Math.min(1, 1.7 * dt);
      e.pos.x += e.vel.x * dt; e.pos.y += e.vel.y * dt;
      const wantA = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x);
      e.angle += clamp(angDiff(e.angle, wantA), -def.turn * dt, def.turn * dt);
      // contact damage
      const d = dist(e.pos.x, e.pos.y, p.pos.x, p.pos.y);
      if (d < e.radius * 0.8 + p.radius) { this.damagePlayer(8 + phase * 2, e); }
      // spiral stream
      if (st.spiralT > 0) {
        st.spiralT -= dt; st.spiralAcc += dt;
        const interval = phase >= 2 ? 0.07 : 0.085;
        while (st.spiralAcc >= interval) {
          st.spiralAcc -= interval; st.spiralStep++;
          const arms = phase >= 1 ? 3 : 2;
          const base = st.spiralAngle + st.spiralStep * 0.19 * st.spiralDir;
          for (let k = 0; k < arms; k++) this.enemyShootBullet(e, base + k / arms * TAU, { speedMult: 0.72 + phase * 0.04, dmgMult: 0.8, aim3d: true, silent: st.spiralStep % 3 !== 0 });
        }
        if (st.spiralT <= 0) st.attackTimer = 0.65;
      }
      // choose attacks
      st.attackTimer -= dt;
      if (st.spiralT <= 0 && st.attackTimer <= 0) {
        const pat = def.attackPatterns[st.attackIdx % def.attackPatterns.length];
        st.attackIdx++;
        this.bossAttack(e, pat, phase);
      }
      // gentle contact with player handled; adds cleanup happens on death
    }
    bossAttack(e, pat, phase) {
      const p = this.player, st = e.bossState, def = e.def;
      const aim = Math.atan2(p.pos.y - e.pos.y, p.pos.x - e.pos.x);
      const cdBase = rnd(def.fireCd[0], def.fireCd[1]) * (1 - 0.14 * phase);
      if (pat === 'fan5' || pat === 'fan7' || pat === 'fan9') {
        const n = pat === 'fan5' ? 5 : pat === 'fan7' ? 7 : 9;
        const spread = pat === 'fan5' ? 0.8 : pat === 'fan7' ? 1.0 : 1.2;
        for (let i = 0; i < n; i++) this.enemyShootBullet(e, aim + (i / (n - 1) - 0.5) * spread, { speedMult: 0.95, aim3d: true });
        if (phase >= 1) { const off = 0.16; for (let i = 0; i < n; i++) this.enemyShootBullet(e, aim + off + (i / (n - 1) - 0.5) * spread, { speedMult: 0.86, silent: true, aim3d: true }); }
        st.attackTimer = cdBase; this.audio().sfx('enemyHeavy');
      } else if (pat === 'ring12' || pat === 'ring16' || pat === 'ring18' || pat === 'ring24') {
        const n = parseInt(pat.replace('ring', ''), 10);
        st.ringOff += 0.21;
        this.enemyRing(e, n, { phase: st.ringOff, speedMult: 0.74 });
        if (phase >= 1) { this.enemyRing(e, n / 2, { phase: st.ringOff + 0.2, speedMult: 0.58, silent: true }); }
        st.attackTimer = cdBase + 0.25; this.audio().sfx('enemyHeavy');
      } else if (pat === 'spiral') {
        st.spiralT = 1.9 + phase * 0.35; st.spiralAcc = 0.02; st.spiralStep = 0; st.spiralAngle = Math.random() * TAU;
        st.attackTimer = st.spiralT + 0.45;
        this.audio().sfx('charge', { vol: 0.6 });
      } else if (pat === 'summon') {
        if (this.entities.enemies.filter((x) => !x.dead).length < 20) {
          this.bossAdds(e, e.type === 'void_lord' ? 4 : 3);
          this.feed(`${e.name} 召唤了虚空幼体！`, 'warn', 2.2);
        } else {
          for (let i = -2; i <= 2; i++) this.enemyShootBullet(e, aim + i * 0.18, { speedMult: 0.95, aim3d: true });
        }
        st.attackTimer = 1.5;
      } else if (pat === 'charge') {
        if (st.chargeCd > 0) {
          for (let i = -3; i <= 3; i++) this.enemyShootBullet(e, aim + i * 0.15, { speedMult: 0.9, aim3d: true });
          st.attackTimer = 0.8;
        } else {
          st.charge = { mode: 'tele', t: 0.8, dx: Math.cos(aim), dy: Math.sin(aim) };
          this.audio().sfx('charge', { vol: 0.8 });
          this.feed(`警告：${e.name} 正在蓄力冲撞！`, 'danger', 1.8);
        }
      } else {
        for (let i = -2; i <= 2; i++) this.enemyShootBullet(e, aim + i * 0.18, { aim3d: true });
        st.attackTimer = cdBase;
      }
    }

    /* =====================================================================
     * ALLIES
     * =================================================================== */
    updateAllies(dt) {
      const p = this.player;
      const fwdX = Math.cos(p.angle), fwdY = Math.sin(p.angle);
      const sideX = -fwdY, sideY = fwdX;
      const backBase = (a0) => (a0.offY || 0) * 0.42 - 150;
      for (const a of this.allies) {
        if (a.warpIn > 0) a.warpIn -= dt;
        const azT = p.pos.z || 0;
        a.pos.z = (a.pos.z || 0) + (azT - (a.pos.z || 0)) * Math.min(1, 2.2 * dt);
        const back = backBase(a);
        const tx = p.pos.x - fwdX * back + sideX * (a.offX || 0);
        const ty = p.pos.y - fwdY * back + sideY * (a.offX || 0);
        const dx = tx - a.pos.x, dy = ty - a.pos.y, dl = Math.hypot(dx, dy) || 1;
        const sp = Math.min(a.speed, dl * 2.2);
        a.vel.x += (dx / dl * sp - a.vel.x) * Math.min(1, 2.4 * dt);
        a.vel.y += (dy / dl * sp - a.vel.y) * Math.min(1, 2.4 * dt);
        a.pos.x += a.vel.x * dt; a.pos.y += a.vel.y * dt;
        // pick target
        let tgt = null, bd = 1500;
        for (const e of this.entities.enemies) { if (e.dead) continue; const d = Math.hypot(e.pos.x - a.pos.x, e.pos.y - a.pos.y); if (d < bd) { bd = d; tgt = e; } }
        let wantA = Math.atan2(a.vel.y, a.vel.x);
        if (tgt) wantA = Math.atan2(tgt.pos.y - a.pos.y, tgt.pos.x - a.pos.x);
        if (Math.hypot(a.vel.x, a.vel.y) > 30 || tgt) a.angle += clamp(angDiff(a.angle, wantA), -5 * dt, 5 * dt);
        a.fireCd -= dt;
        if (tgt && a.fireCd <= 0 && a.warpIn <= 0) {
          const cruiser = a.heavy != null ? a.heavy : a.radius > 40;
          a.fireCd = a.fireRate != null ? a.fireRate : (cruiser ? 1.15 : 0.42);
          const ang = Math.atan2(tgt.pos.y - a.pos.y, tgt.pos.x - a.pos.x);
          const shotCount = a.shots || (cruiser ? 3 : 1);
          const shotOffsets = shotCount > 1 ? Array.from({ length: shotCount }, (_, k) => (k - (shotCount - 1) / 2) * 0.06) : [0];
          const dmg = a.dmg != null ? a.dmg : (cruiser ? 46 : 15);
          const bs = a.boltSpeed || (cruiser ? 1000 : 1150);
          const bcol = a.wingman ? (a.color || '#7fd8ff') : '#7fd8ff';
          for (const off of shotOffsets) {
            const aa = ang + off + rnd(-0.02, 0.02);
            const az = a.pos.z || 0;
            const ox = a.pos.x + Math.cos(aa) * a.size * 0.7, oy = a.pos.y + Math.sin(aa) * a.size * 0.7;
            const tz = (tgt.pos.z || 0) - az;
            const th = Math.hypot(tgt.pos.x - ox, tgt.pos.y - oy, tz) || 1;
            const flightT = Math.max(0.05, th / bs);
            this.entities.bullets.push({ x: ox, y: oy, z: az, px: ox, py: oy, pz: az, vx: Math.cos(aa) * bs, vy: Math.sin(aa) * bs, vz: tz / flightT, life: cruiser ? 1.6 : 1.25, maxLife: 1.6, dmg, crit: false, color: bcol, size: cruiser ? 6 : 3.8, pierce: cruiser ? 1 : 0, hit: new Set(), weapon: cruiser ? 'allyc' : 'allyf', ally: true, dead: false });
          }
          this.audio().sfx(cruiser ? 'rail' : 'laser', { vol: 0.22 });
        }
        // engine glow occasionally
        a.trailT -= dt;
        if (a.trailT <= 0) {
          a.trailT = 0.05;
          const bx = a.pos.x - Math.cos(a.angle) * a.size * 0.8, by = a.pos.y - Math.sin(a.angle) * a.size * 0.8;
          this.addParticle({ x: bx + rnd(-3, 3), y: by + rnd(-3, 3), vx: -Math.cos(a.angle) * 60 + rnd(-15, 15), vy: -Math.sin(a.angle) * 60 + rnd(-15, 15), life: 0.35, size: a.radius > 40 ? 12 : 6, color: a.hot, type: 'glow', layer: 'add', drag: 2, grow: 1.5 });
        }
      }
    }

    /* =====================================================================
     * BULLETS / DAMAGE
     * =================================================================== */
    updateBullets(dt) {
      const p = this.player, bl = this.entities.bullets, eb = this.entities.ebullets, enemies = this.entities.enemies;
      const pz = p.pos.z || 0;
      for (const b of bl) {
        b.px = b.x; b.py = b.y; b.pz = b.z;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z = (b.z || 0) + (b.vz || 0) * dt;
        b.life -= dt;
        if (b.life <= 0) { b.dead = true; continue; }
        for (const e of enemies) {
          if (e.dead) continue;
          if (b.hit && b.hit.has(e)) continue;
          const rr = e.radius * 0.92 + b.size + 2;
          const ez = e.pos.z || 0;
          if (Math.abs(ez - (b.z || 0)) < rr && Math.abs(e.pos.x - b.x) < rr && Math.abs(e.pos.y - b.y) < rr
            && Math.hypot(e.pos.x - b.x, e.pos.y - b.y, ez - (b.z || 0)) < rr) {
            if (e.invuln > 0) continue;
            this.applyDamage(e, b.dmg, { crit: b.crit, x: b.x, y: b.y, z: b.z });
            this.addHitSpark(b.x, b.y, e.color, b.weapon === 'rail' ? 5 : 2, b.z);
            if (b.pierce > 0) { b.pierce--; if (!b.hit) b.hit = new Set(); b.hit.add(e); }
            else { b.dead = true; break; }
          }
        }
        if (b.dead || b.weapon === 'allyf' || b.weapon === 'allyc') continue;
        if (!b.ally) {
          for (const a of this.asteroids) {
            if (!a.alive) continue;
            const rr = a.r * 0.82 + b.size;
            if (Math.abs(b.z || 0) < rr * 0.6 && Math.abs(a.x - b.x) < rr && Math.abs(a.y - b.y) < rr && Math.hypot(a.x - b.x, a.y - b.y) < rr) {
              this.damageAsteroid(a, b.dmg, b.x, b.y);
              this.addHitSpark(b.x, b.y, a.crystal ? '#b39aff' : '#d8b890', 2, b.z);
              if (b.pierce > 0) { b.pierce--; if (!b.hit) b.hit = new Set(); b.hit.add(a); }
              else { b.dead = true; }
              break;
            }
          }
        }
      }
      this.entities.bullets = bl.filter((b) => !b.dead);
      for (const b of eb) {
        b.px = b.x; b.py = b.y; b.pz = b.z;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z = (b.z || 0) + (b.vz || 0) * dt;
        b.life -= dt;
        if (b.life <= 0) { b.dead = true; continue; }
        if (Math.hypot(b.x, b.y) > 3600 || Math.abs(b.z || 0) > 1500) { b.dead = true; continue; }
        if (p.dead) continue;
        const rr = p.radius * 0.72 + b.size;
        const dzc = (b.z || 0) - pz;
        if (Math.abs(p.pos.x - b.x) < rr + 2 && Math.abs(p.pos.y - b.y) < rr + 2 && Math.abs(dzc) < rr + 2
          && Math.hypot(p.pos.x - b.x, p.pos.y - b.y, dzc) < rr) {
          if (this.invuln > 0) continue;
          b.dead = true;
          this.damagePlayer(b.dmg, b);
        }
      }
      this.entities.ebullets = eb.filter((b) => !b.dead);
    }
    applyDamage(e, dmg, opts) {
      opts = opts || {};
      if (e.dead || e.invuln > 0) return 0;
      let d = Math.max(1, Math.round(dmg));
      const total = d;
      let hitShield = false;
      if (e.shield > 0) {
        const s = Math.min(e.shield, d); e.shield -= s; d -= s; hitShield = true; e.shieldFlash = 0.12;
      }
      if (d > 0) { e.hp -= d; if (e.boss) e.hitFlash = 0.05; else e.hitFlash = 0.08; }
      this.addText((opts.x != null ? opts.x : e.pos.x) + rnd(-8, 8), (opts.y != null ? opts.y : e.pos.y) - e.radius * 0.6, String(total), opts.crit ? '#ffe28a' : (hitShield && d <= 0 ? '#9fe8ff' : '#ffffff'), opts.crit ? 18 : 14, opts.crit, opts.z != null ? opts.z : (e.pos.z || 0));
      this.hitMarker = 0.16; this.hitMarkerCrit = !!opts.crit;
      if (opts.crit) { this.hitStop = Math.max(this.hitStop, 0.022); this.cam.shake = Math.min(12, this.cam.shake + 0.9); }
      this.addHitSpark(opts.x != null ? opts.x : e.pos.x + rnd(-4, 4), opts.y != null ? opts.y : e.pos.y + rnd(-4, 4), hitShield && d <= 0 ? '#9fe8ff' : (opts.crit ? '#ffe28a' : '#fff2d0'), opts.crit ? 8 : 4, opts.z != null ? opts.z : (e.pos.z || 0));
      this.audio().sfx(opts.crit ? 'crit' : 'hit', { vol: 0.8 });
      if (e.hp <= 0) this.killEnemy(e, opts);
      return total;
    }
    addHitSpark(x, y, color, n, z) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, sp = rnd(80, 300);
        this.addParticle({ x, y, z: z || 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rnd(-120, 120), life: rnd(0.14, 0.32), size: rnd(1.5, 3), color: i % 2 ? color : '#ffffff', type: 'spark', layer: 'add', drag: 3.2 });
      }
    }
    killEnemy(e, opts) {
      if (e.dead) return;
      opts = opts || {};
      e.dead = true;
      const def = e.def, p = this.player;
      const big = e.boss;
      this.addExplosion(e.pos.x, e.pos.y, e.radius, e.color, big ? 'boss' : 'enemy');
      this.audio().sfx('explosion', { size: big ? (e.type === 'void_lord' ? 3 : 2.3) : (e.radius > 30 ? 1.3 : 0.85), vol: big ? 1 : 0.85 });
      this.audio().sfx('kill', { vol: big ? 1 : (e.radius > 30 ? 0.8 : 0.55) });
      this.cam.shake = Math.min(26, this.cam.shake + (big ? 20 : e.radius > 30 ? 6.5 : 2.4));
      this.hitStop = Math.max(this.hitStop, big ? 0.2 : e.radius > 30 ? 0.075 : 0.04);
      this.killFlash = Math.min(1, (this.killFlash || 0) + (big ? 0.9 : 0.22));
      this.state.stats.kills++;
      // combo
      if (this.combo.t > 0) this.combo.n++; else this.combo.n = 1;
      this.combo.t = 3.2;
      const bonus = 1 + Math.min(0.5, Math.max(0, this.combo.n - 2) * 0.05);
      const baseCredits = e.credits != null ? e.credits : def.credits;
      const cr = Math.round(baseCredits * bonus * (1 + 0.04 * (this.state.level - 1)));
      this.addCredits(cr);
      if (this.combo.n >= 3) {
        if (this.combo.n === 3 || this.combo.n % 2 === 1) { this.addText(p.pos.x + rnd(-30, 30), p.pos.y - 50, `连杀 ×${this.combo.n}`, '#ffd47a', 18, true); this.audio().sfx('combo', { vol: 0.7 }); }
      }
      this.addXp(e.xp != null ? e.xp : def.xp);
      this.addText(e.pos.x, e.pos.y + e.radius * 0.5 + 12, `+${fmtNum(cr)} CR`, e.elite ? '#ffe28a' : '#ffcf6e', e.elite ? 15 : 13);
      // drops
      if (e.boss) {
        const pool = e.faction === 'void' ? ['contraband', 'contraband', 'artifact', 'crystal'] : ['contraband', 'luxury', 'electronics', 'crystal'];
        pool.forEach((id, i) => this.dropPickup(e.pos.x + rnd(-70, 70), e.pos.y + rnd(-70, 70), 'cargo', { commodity: id, qty: i === 2 ? 2 : 1 }));
        this.dropPickup(e.pos.x + rnd(-40, 40), e.pos.y + rnd(-40, 40), 'heal', {});
        this.slowmoT = Math.max(this.slowmoT, e.type === 'void_lord' ? 1.9 : 1.15);
        // chain-destroy boss entourage
        for (const o of this.entities.enemies) {
          if (o !== e && !o.dead && (o.source === 'story' || o.source === 'adds') && !o.boss) this.killEnemy(o, { chain: true });
        }
        this.after(0.22, () => { this.addExplosion(e.pos.x + rnd(-90, 90), e.pos.y + rnd(-90, 90), e.radius * 0.7, '#ffffff', 'enemy'); this.audio().sfx('explosion', { size: 1.8 }); });
        this.after(0.48, () => { this.addExplosion(e.pos.x + rnd(-110, 110), e.pos.y + rnd(-110, 110), e.radius * 0.9, e.color, 'enemy'); this.audio().sfx('explosion', { size: 2.2 }); this.cam.shake = Math.min(26, this.cam.shake + 12); });
        this.after(0.85, () => { this.ringAt(e.pos.x, e.pos.y, '#ffffff', e.radius * 6); this.ringAt(e.pos.x, e.pos.y, e.color, e.radius * 8); });
      } else if ((e.drop != null ? e.drop : def.drop) > 0 && Math.random() < (e.drop != null ? e.drop : def.drop)) {
        const pool = e.faction === 'void' ? ['contraband', 'contraband', 'crystal', 'nano', 'artifact'] : ['contraband', 'crystal', 'luxury', 'electronics', 'fuel', 'medicine'];
        const id = pool[Math.floor(Math.random() * pool.length)];
        this.dropPickup(e.pos.x, e.pos.y, 'cargo', { commodity: id, qty: e.elite || Math.random() < 0.35 ? 2 : 1 });
      }
      if (!e.boss && (Math.random() < 0.06 || (e.radius > 30 && Math.random() < 0.15))) this.dropPickup(e.pos.x + rnd(-10, 10), e.pos.y + rnd(-10, 10), 'heal', {});
      // story / contract bookkeeping
      if (e.source === 'story' || e.source === 'adds' || !e.source) {
        const s = this.currentStory();
        if (s && s.step.type === 'kill' && e.source === 'story' && !opts.chain) {
          this.stepRt.kills = (this.stepRt.kills || 0) + 1;
        }
      }
      if (e.contractId) {
        const c = this.state.contracts.active.find((x) => x.id === e.contractId);
        if (c) {
          c.progress = Math.min(c.need, c.progress + 1);
          if (c.progress >= c.need) this.completeContract(c);
          else this.saveGame();
        }
      }
      if (e.source === 'adds') { /* handled via alive check after boss death chains them */ }
    }
    damageAsteroid(a, dmg, hx, hy) {
      if (!a.alive) return;
      a.hp -= dmg; a.flash = 0.1;
      if (a.hp <= 0) {
        a.alive = false;
        this.addExplosion(a.x, a.y, a.r * 0.8, a.crystal ? '#b39aff' : '#b8a890', 'rock');
        this.audio().sfx('explosion', { size: 0.6, vol: 0.5 });
        this.cam.shake = Math.min(10, this.cam.shake + 1.8);
        const qty = a.crystal ? 1 + Math.floor(Math.random() * 2) : 1 + Math.floor(Math.random() * 3);
        this.dropPickup(a.x, a.y, 'cargo', { commodity: a.kind, qty });
        if (Math.random() < 0.12) this.dropPickup(a.x + rnd(-20, 20), a.y + rnd(-20, 20), 'cargo', { commodity: a.kind, qty: 1 });
      }
    }
    damagePlayer(amount, src) {
      const p = this.player;
      if (!p || p.dead || this.invuln > 0) return;
      let d = amount;
      const hadShield = p.shield > 0;
      if (p.shield > 0) {
        const s = Math.min(p.shield, d); p.shield -= s; d -= s; this.shieldFlash = 0.16;
        if (p.shield <= 0 && s > 0) { this.audio().sfx('shieldDown'); this.feed('护盾被击穿！', 'danger', 2); }
        else this.audio().sfx('shieldHit', { vol: 0.9 });
      }
      if (d > 0) {
        p.hull -= d; this.hitFlash = 0.2; this.audio().sfx('hullHit', { vol: 1 });
        this.cam.shake = Math.min(18, this.cam.shake + Math.min(9, 2 + d * 0.35));
        this.addText(p.pos.x + rnd(-16, 16), p.pos.y - 30, `-${Math.round(d)}`, '#ff6a7a', 15);
      }
      this.sinceHit = 0; this.damageFlash = Math.min(1, this.damageFlash + amount / 48);
      this.hitDir = src && src.x != null ? Math.atan2(src.y - p.pos.y, src.x - p.pos.x) : null;
      this.hitDirT = 0.75;
      this.aimBloom = Math.min(1, (this.aimBloom || 0) + 0.5);
      this.hitStop = Math.max(this.hitStop, 0.03);
      this.addHitSpark(p.pos.x, p.pos.y, hadShield ? '#8ff0ff' : '#ff9a7a', 7);
      this.audio().sfx('hurt', { vol: 0.85 });
      if (p.hull <= 0) { p.hull = 0; this.killPlayer(); }
    }
    killPlayer() {
      const p = this.player;
      if (p.dead) return;
      p.dead = true; p.hull = 0; p.shield = 0;
      this.addExplosion(p.pos.x, p.pos.y, 70, '#ffb06a', 'boss');
      this.audio().sfx('explosion', { size: 2.8 });
      this.cam.shake = 28; this.slowmoT = 1.4; this.deathTimer = 1.5;
      this.entities.ebullets.length = 0;
      this.deathInfo = { stationId: this.state.lastStation, penaltyPct: 25 };
      this.mouse.down = false; this.mouse.rdown = false;
    }
    openDeathScreen() {
      if (this.mode !== 'flight') return;
      this.mode = 'death';
      this.state.stats.deaths++;
      const lost = Math.round(this.state.credits * 0.25);
      this.state.credits -= lost;
      this.deathInfo = Object.assign({}, this.deathInfo || {}, { lost, stationName: (GOF.STATIONS[this.state.lastStation] || GOF.STATIONS.dawn).name, systemName: GOF.SYSTEMS[(GOF.STATIONS[this.state.lastStation] || GOF.STATIONS.dawn).system].name });
      this.audio().setMode('menu');
      this.clearInputs();
      if (GOF.UI) GOF.UI.showDeath(this.deathInfo);
    }
    respawn() {
      const st = GOF.STATIONS[this.state.lastStation] || GOF.STATIONS.dawn;
      this.clearInputs();
      this.player.dead = false; this.refreshStats('full'); this.state.missiles = this.stats.maxMissiles;
      this.loadSystem(st.system, { silent: true });
      this.invuln = 2.5;
      this.mode = 'flight'; this.warp = null; this.deathInfo = null;
      if (GOF.UI) GOF.UI.hideDeath();
      const sys = this.system;
      this.banner({ kicker: 'REDEPLOYED // 重新部署', title: sys.name, sub: `已返回 ${sys.en} · 在${st.name}完成整备`, tone: 'sector', duration: 2.4 });
      this.audio().setMode(this.hasBossAlive() ? 'boss' : this.enemiesAlive() ? 'combat' : 'calm');
      this.saveGame();
    }

    /* =====================================================================
     * MISSILES
     * =================================================================== */
    updateMissiles(dt) {
      for (const m of this.missiles) {
        if (m.dead) continue;
        m.life -= dt;
        if (m.target && !m.target.dead) {
          const wx = m.target.pos.x - m.x, wy = m.target.pos.y - m.y, wz = (m.target.pos.z || 0) - (m.z || 0);
          const wl = Math.hypot(wx, wy, wz) || 1;
          const k = Math.min(1, 5.5 * dt);
          m.dx += (wx / wl - m.dx) * k; m.dy += (wy / wl - m.dy) * k; m.dz += (wz / wl - m.dz) * k;
          const nl = Math.hypot(m.dx, m.dy, m.dz) || 1;
          m.dx /= nl; m.dy /= nl; m.dz /= nl;
        }
        m.x += m.dx * m.speed * dt; m.y += m.dy * m.speed * dt; m.z = (m.z || 0) + m.dz * m.speed * dt;
        m.smokeT -= dt;
        if (m.smokeT <= 0) {
          m.smokeT = 0.025;
          this.addParticle({ x: m.x - m.dx * 12, y: m.y - m.dy * 12, z: m.z, vx: rnd(-18, 18), vy: rnd(-18, 18), life: 0.45, size: 7, color: '#ffcf8a', type: 'glow', layer: 'add', drag: 1.5, grow: 1.6 });
          this.addParticle({ x: m.x, y: m.y, z: m.z, vx: rnd(-14, 14), vy: rnd(-14, 14), life: 0.6, size: 5, color: '#9aa8b8', type: 'smoke', layer: 'under', drag: 0.8, grow: 2.2 });
        }
        let hit = null;
        for (const e of this.entities.enemies) {
          if (e.dead || e.invuln > 0) continue;
          if (Math.hypot(e.pos.x - m.x, e.pos.y - m.y, (e.pos.z || 0) - (m.z || 0)) < e.radius + 16) { hit = e; break; }
        }
        if (hit || m.life <= 0) { m.dead = true; this.missileBlast(m.x, m.y, m.z, m.dmg); }
      }
      this.missiles = this.missiles.filter((m) => !m.dead);
    }
    missileBlast(x, y, z, dmg) {
      z = z || 0;
      this.addExplosion(x, y, 70, '#ffb25c', 'missile', z);
      this.audio().sfx('explosion', { size: 1.1, vol: 0.9 });
      this.cam.shake = Math.min(14, this.cam.shake + 5);
      for (const e of this.entities.enemies.slice()) {
        if (e.dead || e.invuln > 0) continue;
        const d = Math.hypot(e.pos.x - x, e.pos.y - y, (e.pos.z || 0) - z);
        const rr = 175 + e.radius;
        if (d < rr) this.applyDamage(e, dmg * (0.55 + 0.45 * (1 - d / rr)), { crit: false });
      }
    }
    dropPickup(x, y, kind, data) {
      data = data || {};
      const a = Math.random() * TAU, sp = rnd(40, 160);
      this.entities.pickups.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, kind, commodity: data.commodity || null, qty: data.qty || 1, amount: data.amount || 0, age: 0, life: 26, r: 13, uid: this.nextId++ });
    }
    updatePickups(dt) {
      const p = this.player, arr = this.entities.pickups;
      for (const k of arr) {
        if (k.dead) continue;
        k.age += dt; k.life -= dt;
        if (k.life <= 0) { k.dead = true; continue; }
        const dx = p.pos.x - k.x, dy = p.pos.y - k.y, d = Math.hypot(dx, dy) || 1;
        if (k.age > 0.3 && d < 330) {
          const pull = (1 - d / 330) * 1500 + 240;
          k.vx += (dx / d) * pull * dt; k.vy += (dy / d) * pull * dt;
        }
        const drag = Math.exp(-1.8 * dt);
        k.vx *= drag; k.vy *= drag;
        k.x += k.vx * dt; k.y += k.vy * dt;
        if (d < p.radius + 22) this.collectPickup(k);
      }
      this.entities.pickups = arr.filter((k) => !k.dead);
    }
    collectPickup(k) {
      const p = this.player;
      if (k.kind === 'cargo') {
        const c = GOF.COMMODITIES[k.commodity]; if (!c) { k.dead = true; return; }
        const n = this.addCargo(k.commodity, k.qty);
        if (n <= 0) {
          if (this.warnCd <= 0) { this.warnCd = 2.2; this.feed(`货舱已满，无法拾取「${c.name}」`, 'warn', 2.2); this.audio().sfx('uiError'); }
          return;
        }
        k.dead = true;
        if (n < k.qty) k.qty -= n; else k.dead = true;
        this.addText(p.pos.x + rnd(-14, 14), p.pos.y - 34, `+${n} ${c.name}`, c.cat === '违禁' ? '#ff8ad8' : c.cat === '秘宝' ? '#ffd47a' : '#7ff0ff', 14);
        this.audio().sfx('pickup');
        if (n < k.qty) { k.qty = k.qty; } // partial remains
        if (k.dead) return;
      } else {
        k.dead = true;
        if (k.kind === 'heal') {
          const heal = Math.round(this.stats.maxHull * 0.18);
          p.hull = Math.min(this.stats.maxHull, p.hull + heal);
          this.addText(p.pos.x, p.pos.y - 34, `+${heal} 装甲修复`, '#6effb0', 15);
          this.audio().sfx('heal'); this.ringAt(p.pos.x, p.pos.y, '#6effb0', 40);
        } else if (k.kind === 'missile') {
          this.state.missiles = Math.min(this.stats.maxMissiles, this.state.missiles + 2);
          this.addText(p.pos.x, p.pos.y - 34, '+2 导弹', '#ffcf8a', 14);
          this.audio().sfx('pickup');
        } else if (k.kind === 'credit') {
          this.addCredits(k.amount);
          this.addText(p.pos.x, p.pos.y - 34, `+${k.amount} CR`, '#ffcf6e', 14);
          this.audio().sfx('pickup');
        }
      }
    }
    addParticle(o) {
      const parts = this.entities.particles;
      if (parts.length > 950) return;
      o.maxLife = o.maxLife || o.life;
      if (o.z == null) o.z = 0;
      if (o.vz == null) o.vz = 0;
      parts.push(o);
    }
    addExplosion(x, y, radius, color, kind, z) {
      z = z || 0;
      const big = kind === 'boss';
      const n = big ? 36 : kind === 'missile' ? 16 : Math.min(34, 12 + Math.floor(radius * 0.4));
      this.addParticle({ x, y, vx: 0, vy: 0, life: 0.22, size: radius * 1.4, color: '#ffffff', type: 'glow', layer: 'add', drag: 0, grow: 2.4, startSize: radius * 0.4 });
      this.addParticle({ x, y, vx: 0, vy: 0, life: big ? 0.7 : 0.42, size: radius * 0.8, color, type: 'ring', layer: 'add', drag: 0, startSize: radius * 0.5, grow: radius * (big ? 6 : 4) });
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, sp = rnd(radius * 2.2, radius * (big ? 10 : 8));
        this.addParticle({ x: x + rnd(-radius * 0.3, radius * 0.3), y: y + rnd(-radius * 0.3, radius * 0.3), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.3, big ? 1.0 : 0.75), size: rnd(2, big ? 5 : 4), color: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? color : '#ffd08a', type: i % 4 === 0 ? 'glow' : 'spark', layer: 'add', drag: rnd(1.6, 3) });
      }
      const smokeN = big ? 10 : Math.min(6, 2 + Math.floor(radius / 16));
      for (let i = 0; i < smokeN; i++) {
        const a = Math.random() * TAU, sp = rnd(20, radius * 2.2);
        this.addParticle({ x: x + rnd(-radius * 0.2, radius * 0.2), y: y + rnd(-radius * 0.2, radius * 0.2), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.7, big ? 1.8 : 1.1), size: rnd(radius * 0.3, radius * 0.7), color: '#2a2630', type: 'smoke', layer: 'under', drag: 1.4, grow: 2.2, alpha: 0.5 });
      }
      if (kind === 'rock') {
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * TAU, sp = rnd(60, 260);
          this.addParticle({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.5, 1.0), size: rnd(3, 8), color: color, type: 'rock', layer: 'under', drag: 1.2, rot: Math.random() * TAU, vr: rnd(-6, 6) });
        }
      }
    }
    addWarpIn(x, y, color, scale) {
      scale = scale || 1;
      this.addParticle({ x, y, vx: 0, vy: 0, life: 0.55, size: 30 * scale, color, type: 'ring', layer: 'add', drag: 0, startSize: 20 * scale, grow: 130 * scale });
      for (let i = 0; i < 8 * scale; i++) {
        const a = Math.random() * TAU, d = rnd(40, 130) * scale;
        this.addParticle({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: -Math.cos(a) * d * 2.2, vy: -Math.sin(a) * d * 2.2, life: 0.4, size: 3 * scale, color, type: 'spark', layer: 'add', drag: 1 });
      }
    }
    updateParticles(dt) {
      const arr = this.entities.particles;
      for (const p of arr) {
        p.life -= dt;
        if (p.life <= 0) continue;
        p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; p.z += (p.vz || 0) * dt;
        if (p.drag) { const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vy *= dr; }
        if (p.rot != null && p.vr) p.rot += p.vr * dt;
      }
      if (arr.length > 0) this.entities.particles = arr.filter((p) => p.life > 0);
    }
    addText(x, y, text, color, size, crit, z) {
      const arr = this.entities.texts;
      if (arr.length > 70) arr.shift();
      arr.push({ x, y, z: z || 0, vx: rnd(-14, 14), vy: crit ? -62 : -46, text, color: color || '#ffffff', size: size || 14, life: crit ? 1.0 : 0.8, maxLife: crit ? 1.0 : 0.8 });
    }
    updateTexts(dt) {
      const arr = this.entities.texts;
      for (const t of arr) { t.life -= dt; t.x += t.vx * dt; t.y += t.vy * dt; t.vy *= Math.exp(-1.8 * dt); }
      if (arr.length) this.entities.texts = arr.filter((t) => t.life > 0);
    }
    updateNpcs(dt) {
      for (const n of this.npcs) {
        n.orbitA += n.orbitW * dt;
        n.pos.x = Math.cos(n.orbitA) * n.orbitR; n.pos.y = Math.sin(n.orbitA) * n.orbitR + 100;
        const dir = n.orbitW > 0 ? 1 : -1;
        n.angle = n.orbitA + (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      }
    }

    /* =====================================================================
     * MEDALS
     * =================================================================== */
    medalProgress(m) {
      const st = this.state, stats = st.stats || {};
      switch (m.metric) {
        case 'kills': return stats.kills || 0;
        case 'creditsEarned': return stats.creditsEarned || 0;
        case 'contracts': return stats.contracts || 0;
        case 'missions': return stats.missions || 0;
        case 'trades': return stats.trades || 0;
        case 'level': return st.level || 1;
        case 'ships': return (st.ownedShips || []).length;
        case 'weapons': return (st.weapons || []).length;
        case 'discovered': return Object.keys(st.unlocked || {}).filter((k) => st.unlocked[k]).length;
        case 'riftBest': return st.riftBest || 0;
        case 'gameComplete': return st.gameComplete ? 1 : 0;
        default: return 0;
      }
    }
    checkMedals() {
      if (!this.state || !GOF.MEDALS) return;
      if (!Array.isArray(this.state.medals)) this.state.medals = [];
      let unlockedAny = false;
      for (const m of GOF.MEDALS) {
        if (this.state.medals.includes(m.id)) continue;
        if (this.medalProgress(m) < m.goal) continue;
        this.state.medals.push(m.id);
        unlockedAny = true;
        this.addCredits(m.reward);
        if (m.xp) this.addXp(m.xp);
        if (this.mode !== 'title') {
          this.feed(`勋章解锁：${m.name}  +${fmtNum(m.reward)} CR`, 'reward', 6);
          if (this.mode === 'flight') {
            this.banner({ kicker: 'MEDAL UNLOCKED // 勋章解锁', title: m.name, sub: `+${fmtNum(m.reward)} CR${m.xp ? ' · +' + fmtNum(m.xp) + ' XP' : ''}`, tone: 'level', duration: 2.6 });
            this.audio().sfx('mission', { vol: 0.8 });
          }
        }
      }
      if (unlockedAny) this.saveGame();
    }

    /* =====================================================================
     * STATION SERVICES / SHOP
     * =================================================================== */
    equipOrBuyShip(id) {
      const ship = GOF.SHIPS[id]; if (!ship) return { ok: false, msg: '未知战舰' };
      const owned = this.state.ownedShips.includes(id);
      if (owned) {
        if (this.state.ship === id) return { ok: false, msg: '该战舰已在使用中' };
        if (this.cargoUsed() > ship.cargo) return { ok: false, msg: `货舱超载：当前货物 ${this.cargoUsed()} 超过「${ship.name}」容量 ${ship.cargo}` };
        this.state.ship = id; this.refreshStats('full'); this.state.missiles = this.stats.maxMissiles;
        this.audio().sfx('uiEquip'); this.feed(`已换装「${ship.name}」`, 'info', 3); this.checkMedals(); this.saveGame();
        return { ok: true, msg: `已换装「${ship.name}」` };
      }
      if (!this.state.shipUnlocked.includes(id)) return { ok: false, msg: '该战舰尚未解锁，请推进主线剧情' };
      if (ship.gift) return { ok: false, msg: '该战舰只能通过剧情获得' };
      if (this.state.credits < ship.price) return { ok: false, msg: `信用点不足（还差 ${fmtNum(ship.price - this.state.credits)} CR）` };
      if (this.cargoUsed() > ship.cargo) return { ok: false, msg: `货舱超载：当前货物 ${this.cargoUsed()} 超过「${ship.name}」容量 ${ship.cargo}` };
      this.state.credits -= ship.price; this.state.ownedShips.push(id); this.state.ship = id;
      this.refreshStats('full'); this.state.missiles = this.stats.maxMissiles;
      this.audio().sfx('uiBuy'); this.feed(`购入战舰「${ship.name}」  -${fmtNum(ship.price)} CR`, 'trade', 4); this.checkMedals(); this.saveGame();
      return { ok: true, msg: `已购入并换装「${ship.name}」` };
    }
    buyOrEquipWeapon(id) {
      const def = GOF.WEAPONS[id]; if (!def) return { ok: false, msg: '未知武器' };
      if (this.state.weapons.includes(id)) {
        if (this.state.weapon === id) return { ok: false, msg: '该武器已装备' };
        this.state.weapon = id; this.audio().sfx('uiEquip'); this.feed(`已装备主武器「${def.name}」`, 'info', 3); this.saveGame();
        return { ok: true, msg: `已装备「${def.name}」` };
      }
      if (def.needFlag && !this.state.flags[def.needFlag]) return { ok: false, msg: '需要完成第四章后解锁' };
      if (this.state.credits < def.price) return { ok: false, msg: `信用点不足（还差 ${fmtNum(def.price - this.state.credits)} CR）` };
      this.state.credits -= def.price; this.state.weapons.push(id); this.state.weapon = id;
      this.audio().sfx('uiBuy'); this.feed(`购入主武器「${def.name}」  -${fmtNum(def.price)} CR`, 'trade', 4);
      if (GOF.UI) GOF.UI.refreshWeaponSlots();
      this.checkMedals();
      this.saveGame();
      return { ok: true, msg: `已购入并装备「${def.name}」` };
    }
    buyUpgrade(id) {
      const up = GOF.UPGRADES.find((u) => u.id === id); if (!up) return { ok: false, msg: '未知模块' };
      const lvl = this.state.upgrades[id] || 0;
      if (lvl >= GOF.UPGRADE_MAX) return { ok: false, msg: '该模块已达到最高等级' };
      const cost = GOF.UPGRADE_COSTS[lvl];
      if (this.state.credits < cost) return { ok: false, msg: `信用点不足（还差 ${fmtNum(cost - this.state.credits)} CR）` };
      this.state.credits -= cost; this.state.upgrades[id] = lvl + 1;
      this.refreshStats('full'); this.state.missiles = this.stats.maxMissiles;
      this.audio().sfx('uiEquip'); this.feed(`${up.name} 升级至 Lv.${lvl + 1}  -${fmtNum(cost)} CR`, 'trade', 3.5); this.checkMedals(); this.saveGame();
      return { ok: true, msg: `${up.name} 升级至 Lv.${lvl + 1}` };
    }
  }

  GOF.Engine = Engine;
  GOF.SAVE_KEY = SAVE_KEY;
})();
