/* =========================================================================
 * audio.js — 100% synthesized soundtrack + SFX via WebAudio
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  const MUSIC = {
    menu:    { bpm: 76,  root: 45, waves: [0, 0, 0, 0, 0, 0, 0, 0], chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]], pad: 0.9, arp: 0.32, arpOct: 12, drums: 'none', bass: 'slow', stab: 0, lead: 0.55, bell: 0.5, fill: 0 },
    calm:    { bpm: 92,  root: 50, chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [5, 8, 12, 15], [-2, 2, 5, 9]], pad: 0.75, arp: 0.5, arpOct: 12, drums: 'light', bass: 'calm', stab: 0, lead: 0.2, bell: 0.3, fill: 0 },
    station: { bpm: 86,  root: 48, chords: [[0, 4, 7, 11], [-3, 0, 4, 7], [5, 9, 12, 16], [-5, -1, 2, 7]], pad: 0.8, arp: 0.42, arpOct: 12, drums: 'none', bass: 'calm', stab: 0, lead: 0.45, bell: 0.42, fill: 0 },
    combat:  { bpm: 126, root: 41, chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [-7, -3, 0, 5], [-2, 2, 5, 9]], pad: 0.5, arp: 0.8, arpOct: 12, drums: 'full', bass: 'drive', stab: 1, lead: 0.25, bell: 0, fill: 1 },
    boss:    { bpm: 142, root: 38, chords: [[0, 3, 7, 10], [1, 5, 8, 12], [-4, 0, 3, 7], [-1, 3, 6, 10]], pad: 0.55, arp: 0.92, arpOct: 12, drums: 'heavy', bass: 'drive', stab: 1, lead: 0.55, bell: 0, fill: 2 },
    ending:  { bpm: 88,  root: 50, chords: [[0, 4, 7, 11], [-3, 0, 4, 9], [5, 9, 12, 16], [-5, -1, 2, 7]], pad: 0.95, arp: 0.55, arpOct: 12, drums: 'light', bass: 'calm', stab: 0, lead: 0.65, bell: 0.55, fill: 0 },
  };
  const ARP_PATTERNS = [
    [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 0, 1],
    [0, 2, 1, 3, 2, 3, 1, 2, 0, 2, 3, 1, 2, 3, 2, 1],
    [0, 1, 3, 2, 1, 3, 2, 3, 0, 1, 2, 3, 3, 2, 1, 0],
  ];
  const BASS_PATTERNS = {
    slow:  [1, 0, 0, 0, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 0.6, 0],
    calm:  [1, 0, 0, 0.55, 0, 0, 0.8, 0, 1, 0, 0, 0.55, 0, 0, 0.8, 0.4],
    drive: [1, 0, 0.7, 1, 0, 0.8, 1, 0, 1, 0, 0.7, 1, 0, 0.8, 1, 0.6],
  };

  const A = {
    ctx: null, master: null, musicGain: null, sfxGain: null, delay: null, delayGain: null,
    comp: null, noiseBuf: null, muted: false, volume: 0.85, musicVol: 0.5, sfxVol: 0.72,
    mode: 'menu', step: 0, nextTime: 0, timer: null, _last: {}, padCache: 0, arpIdx: 0, ready: false,

    init() {
      if (this.ctx) { this.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.comp = this.ctx.createDynamicsCompressor();
        this.comp.threshold.value = -18; this.comp.knee.value = 22; this.comp.ratio.value = 5; this.comp.attack.value = 0.004; this.comp.release.value = 0.22;
        this.master.connect(this.comp); this.comp.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = this.musicVol; this.musicGain.connect(this.master);
        this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = this.sfxVol; this.sfxGain.connect(this.master);
        // shared space / echo bus for SFX (gives explosions and heavy cannons a room tail)
        this.spaceIn = this.ctx.createGain(); this.spaceIn.gain.value = 1;
        this.spaceIn.connect(this.sfxGain);
        const sdly = this.ctx.createDelay(1.0); sdly.delayTime.value = 0.21;
        const sfilt = this.ctx.createBiquadFilter(); sfilt.type = 'lowpass'; sfilt.frequency.value = 2600;
        const sfb = this.ctx.createGain(); sfb.gain.value = 0.34;
        const swet = this.ctx.createGain(); swet.gain.value = 0.5;
        this.spaceIn.connect(sdly); sdly.connect(sfilt); sfilt.connect(sfb); sfb.connect(sdly); sfilt.connect(swet); swet.connect(this.sfxGain);
        const sdly2 = this.ctx.createDelay(0.8); sdly2.delayTime.value = 0.37;
        const swet2 = this.ctx.createGain(); swet2.gain.value = 0.3;
        this.spaceIn.connect(sdly2); sdly2.connect(swet2); swet2.connect(this.sfxGain);
        // ambient delay bus for arps
        this.delay = this.ctx.createDelay(1.0); this.delay.delayTime.value = 0.34;
        const fb = this.ctx.createGain(); fb.gain.value = 0.3;
        const wet = this.ctx.createGain(); wet.gain.value = 0.36;
        this.delay.connect(fb); fb.connect(this.delay); this.delay.connect(wet); wet.connect(this.musicGain);
        this.delayGain = this.ctx.createGain(); this.delayGain.gain.value = 1; this.delayGain.connect(this.delay);
        // noise buffer
        const len = this.ctx.sampleRate * 1.2;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.ready = true;
        this.nextTime = this.ctx.currentTime + 0.1;
        if (!this.timer) this.timer = setInterval(() => this.schedule(), 60);
        this.resume();
      } catch (e) { console.warn('Audio init failed', e); this.ctx = null; }
    },
    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); },
    setMode(mode) {
      if (this.mode === mode) return;
      this.mode = mode;
      this.step = 0; this.arpIdx = 0;
      if (this.ctx) {
        this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.08);
        // crossfade music bus so mode switches feel intentional
        if (this.musicGain) {
          const g = this.musicGain.gain, now = this.ctx.currentTime;
          g.cancelScheduledValues(now);
          g.setValueAtTime(this.musicVol * 0.15, now);
          g.linearRampToValueAtTime(this.musicVol, now + 0.35);
        }
      }
    },
    setMuted(m) {
      this.muted = !!m;
      if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
      this.save();
    },
    setMusicVol(v) { this.musicVol = v; if (this.musicGain) this.musicGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); this.save(); },
    setSfxVol(v) { this.sfxVol = v; if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); this.save(); },
    save() { try { localStorage.setItem('gof2_audio_v1', JSON.stringify({ muted: this.muted, volume: this.volume, musicVol: this.musicVol, sfxVol: this.sfxVol })); } catch (e) {} },
    load() {
      try {
        const s = JSON.parse(localStorage.getItem('gof2_audio_v1') || 'null');
        if (s) { this.muted = !!s.muted; this.volume = s.volume || 0.85; this.musicVol = s.musicVol != null ? s.musicVol : 0.5; this.sfxVol = s.sfxVol != null ? s.sfxVol : 0.72; }
      } catch (e) {}
    },

    /* ------------------------- low level voices ------------------------ */
    osc(t, freq, dur, o) {
      const c = this.ctx; o = o || {};
      const os = c.createOscillator(); os.type = o.type || 'sine';
      os.frequency.setValueAtTime(freq, t);
      if (o.slide) os.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t + dur);
      if (o.detune) os.detune.value = o.detune;
      const g = c.createGain();
      const vol = o.vol != null ? o.vol : 0.08, atk = o.attack != null ? o.attack : 0.006;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = os;
      if (o.cutoff) {
        const f = c.createBiquadFilter(); f.type = o.filterType || 'lowpass'; f.frequency.setValueAtTime(o.cutoff, t); f.Q.value = o.q || 0.8;
        if (o.cutoffEnd) f.frequency.exponentialRampToValueAtTime(o.cutoffEnd, t + dur);
        node.connect(f); node = f;
      }
      node.connect(g); g.connect(o.dest || this.sfxGain);
      os.start(t); os.stop(t + dur + 0.05);
    },
    noise(t, dur, o) {
      const c = this.ctx; o = o || {};
      const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = o.type || 'lowpass'; f.frequency.setValueAtTime(o.freq || 1200, t);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
      f.Q.value = o.q || 0.9;
      const g = c.createGain(); const vol = o.vol != null ? o.vol : 0.1;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + (o.attack || 0.004));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(o.dest || this.sfxGain);
      src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
    },

    /* --------------------------- music loop ---------------------------- */
    schedule() {
      if (!this.ctx || !this.ready) return;
      const c = this.ctx;
      if (c.state !== 'running') return;
      if (this.nextTime < c.currentTime - 0.5) this.nextTime = c.currentTime + 0.05;
      const cfg = MUSIC[this.mode] || MUSIC.calm;
      const stepDur = 60 / cfg.bpm / 4;
      let guard = 0;
      while (this.nextTime < c.currentTime + 0.2 && guard++ < 12) {
        this.musicStep(this.step, this.nextTime, stepDur, cfg);
        this.step++;
        this.nextTime += stepDur;
      }
    },
    musicStep(step, t, sd, cfg) {
      const bar = Math.floor(step / 16), s = step % 16;
      const chord = cfg.chords[bar % cfg.chords.length];
      const root = cfg.root;
      // pad at bar start
      if (s === 0) {
        const dur = sd * 16 + 1.1;
        const bossy = this.mode === 'boss' || this.mode === 'combat';
        chord.forEach((iv, i) => {
          const f = mtof(root + iv + 12);
          const vol = 0.033 * cfg.pad;
          this.osc(t, f, dur, { type: 'sawtooth', vol, attack: 0.7, cutoff: 620 + i * 90 + (this.mode === 'boss' ? 280 : 0), cutoffEnd: 1200, q: 1.2, dest: this.musicGain, detune: -7 });
          this.osc(t, f * 1.004, dur, { type: 'triangle', vol: vol * 0.9, attack: 0.8, cutoff: 900, dest: this.musicGain, detune: 7 });
        });
        // sub drone
        this.osc(t, mtof(root + chord[0] - 12), sd * 16, { type: 'sine', vol: 0.055 * cfg.pad, attack: 0.25, dest: this.musicGain });
        // shimmer: airy high fifth/9th for ambient modes
        if (!bossy) {
          [2, 4].forEach((k, i) => {
            const f = mtof(root + chord[Math.min(chord.length - 1, k)] + 24);
            this.osc(t + i * 0.25, f, dur * 0.9, { type: 'sine', vol: 0.012 * cfg.pad, attack: 1.2, dest: this.musicGain });
          });
        }
        // boss/combat: bar-start sub impact + off-beat tension string
        if (cfg.fill) {
          this.noise(t, 0.5, { type: 'lowpass', freq: 240, freqEnd: 60, vol: 0.12, dest: this.musicGain });
          this.osc(t, mtof(root + chord[0] + 24), sd * 8, { type: 'sawtooth', vol: 0.014, attack: 0.1, cutoff: 1400, dest: this.musicGain, detune: 5 });
        }
        // 4-bar riser into next phrase
        if (cfg.fill && bar % 4 === 3) {
          const rl = sd * 8;
          this.noise(t, rl, { type: 'bandpass', freq: 500, freqEnd: 5200, q: 1.4, vol: 0.05, attack: rl * 0.7, dest: this.musicGain });
        }
      }
      // bass
      const bp = BASS_PATTERNS[cfg.bass] || BASS_PATTERNS.calm;
      if (bp[s] > 0) {
        const f = mtof(root + chord[0] - 12);
        this.osc(t, f, sd * 1.7, { type: 'sawtooth', vol: 0.065 * bp[s], cutoff: 300, cutoffEnd: 150, q: 2, dest: this.musicGain });
        this.osc(t, f, sd * 1.5, { type: 'triangle', vol: 0.12 * bp[s], attack: 0.008, dest: this.musicGain });
      }
      // arp / pluck
      if (cfg.arp > 0 && (s % 2 === 0 || cfg.arp > 0.7)) {
        const chance = s % 4 === 0 ? 1 : cfg.arp * 0.8;
        if (Math.random() < chance) {
          const pat = ARP_PATTERNS[bar % ARP_PATTERNS.length];
          const idx = pat[s];
          const oct = (s >= 8 && s % 4 === 0) ? 12 : 0;
          const f = mtof(root + chord[idx] + cfg.arpOct + oct);
          const v = (this.mode === 'combat' || this.mode === 'boss') ? 0.042 : 0.05;
          this.osc(t, f, sd * 1.6, { type: 'triangle', vol: v, attack: 0.004, dest: this.musicGain });
          this.osc(t, f * 2, sd * 0.9, { type: 'square', vol: v * 0.22, attack: 0.003, cutoff: 2600, dest: this.delayGain });
        }
      }
      // 16th ghost arp for combat/boss energy
      if (cfg.fill && s % 2 === 1 && Math.random() < 0.55) {
        const pat = ARP_PATTERNS[(bar + 1) % ARP_PATTERNS.length];
        const f = mtof(root + chord[pat[s]] + cfg.arpOct + (cfg.fill === 2 ? 24 : 12));
        this.osc(t, f, sd * 0.7, { type: 'square', vol: 0.012 + cfg.fill * 0.004, attack: 0.002, cutoff: 3600, dest: this.delayGain });
      }
      // bells for calm/menu/ending
      if (cfg.bell && (s === 2 || s === 7 || s === 11) && Math.random() < cfg.bell * 0.5) {
        const f = mtof(root + chord[(s + bar) % chord.length] + 36);
        this.osc(t, f, sd * 6, { type: 'sine', vol: 0.02, attack: 0.004, dest: this.delayGain });
        this.osc(t, f * 2.01, sd * 3, { type: 'sine', vol: 0.007, attack: 0.004, dest: this.musicGain });
      }
      // combat stabs
      if (cfg.stab && (s === 0 || s === 6 || s === 10)) {
        chord.slice(0, 3).forEach((iv) => {
          this.osc(t, mtof(root + iv + 12), sd * 2.2, { type: 'sawtooth', vol: 0.026, attack: 0.005, cutoff: 1500, cutoffEnd: 500, q: 1.5, dest: this.musicGain });
        });
      }
      // lead melody
      if (cfg.lead > 0 && (s % 2 === 0 || (s === 15 && bar % 2 === 1))) {
        const lseq = [0, -1, 2, 1, 3, -1, 2, 0, 1, -1, 3, 2, 1, -1, 0, -1];
        const li = lseq[(step + bar * 3) % lseq.length];
        if (li >= 0 && Math.random() < cfg.lead + 0.15) {
          const f = mtof(root + chord[li] + 24);
          this.osc(t, f, sd * 2.6, { type: 'sine', vol: 0.04 * cfg.lead + 0.012, attack: 0.02, dest: this.delayGain });
          this.osc(t, f, sd * 1.6, { type: 'triangle', vol: 0.025 * cfg.lead + 0.008, attack: 0.015, dest: this.musicGain });
        }
      }
      // drums
      if (cfg.drums === 'full' || cfg.drums === 'heavy') {
        const heavy = cfg.drums === 'heavy';
        if (s === 0 || s === 8 || (s === 4 && heavy) || s === 10 || (heavy && s === 14)) {
          this.kick(t, heavy ? 0.3 : 0.25);
        }
        if (heavy && (s === 6 || s === 11)) this.kick(t, 0.14);
        if (s === 4 || s === 12) this.snare(t, heavy ? 0.11 : 0.085);
        if (heavy && s === 15) this.snare(t, 0.05);
        if (s % 2 === 1 || heavy) this.hat(t, s % 4 === 2 ? 0.05 : 0.03);
        if (heavy && s % 4 === 3) this.hat(t + sd * 0.5, 0.025);
        if (heavy && s % 8 === 0) this.hat(t, 0.055);
        // tom / snare fill on last beat of every 4th bar
        if (cfg.fill && bar % 4 === 3) {
          if (s === 13) this.tom(t, 160, 0.1);
          if (s === 14) this.tom(t, 130, 0.11);
          if (s === 15) this.tom(t, 100, 0.13);
        }
      } else if (cfg.drums === 'light') {
        if (s === 0 || s === 8) this.hat(t, 0.025);
        if (s === 4 || s === 12) this.hat(t, 0.045);
        if (s % 4 === 2) this.kick(t, 0.1);
        if (s === 0 || s === 10) this.noise(t, 0.22, { type: 'bandpass', freq: 3200, vol: 0.012, dest: this.musicGain });
      }
    },
    tom(t, hz, vol) {
      if (!this.ctx) return; const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz * 0.45, t + 0.12);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g); g.connect(this.musicGain); o.start(t); o.stop(t + 0.18);
    },
    kick(t, vol) {
      if (!this.ctx) return; const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(135, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g); g.connect(this.musicGain); o.start(t); o.stop(t + 0.24);
    },
    snare(t, vol) {
      this.noise(t, 0.13, { type: 'bandpass', freq: 1700, q: 0.7, vol, dest: this.musicGain });
      this.noise(t, 0.08, { type: 'highpass', freq: 3200, vol: vol * 0.5, dest: this.musicGain });
    },
    hat(t, vol) {
      this.noise(t, 0.035, { type: 'highpass', freq: 7200, vol, dest: this.musicGain });
    },

    /* --------------------------- engine loop --------------------------- */
    startEngine() {
      if (!this.ctx || !this.ready || this.eng) return;
      const c = this.ctx;
      try {
        const g = c.createGain(); g.gain.value = 0;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.9;
        const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 50;
        const o2 = c.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 74; o2.detune.value = 8;
        const o1g = c.createGain(); o1g.gain.value = 0.5; const o2g = c.createGain(); o2g.gain.value = 0.3;
        o1.connect(o1g); o2.connect(o2g); o1g.connect(lp); o2g.connect(lp);
        const nz = c.createBufferSource(); nz.buffer = this.noiseBuf; nz.loop = true;
        const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 320; nf.Q.value = 0.8;
        const ng = c.createGain(); ng.gain.value = 0.55;
        nz.connect(nf); nf.connect(ng); ng.connect(lp);
        lp.connect(g); g.connect(this.sfxGain);
        o1.start(); o2.start(); nz.start();
        this.eng = { g, lp, o1, o2, nf, nz };
      } catch (e) { this.eng = null; }
    },
    setEngine(level, boost) {
      const e = this.eng; if (!e || !this.ctx) return;
      const t = this.ctx.currentTime, lv = Math.max(0, Math.min(1.5, level || 0));
      e.g.gain.setTargetAtTime(0.02 + lv * 0.05 + (boost ? 0.042 : 0), t, 0.12);
      e.o1.frequency.setTargetAtTime(44 + lv * 58 + (boost ? 24 : 0), t, 0.15);
      e.o2.frequency.setTargetAtTime(66 + lv * 88 + (boost ? 38 : 0), t, 0.15);
      e.lp.frequency.setTargetAtTime(280 + lv * 880 + (boost ? 880 : 0), t, 0.15);
      e.nf.frequency.setTargetAtTime(260 + lv * 500 + (boost ? 480 : 0), t, 0.15);
    },
    stopEngine() {
      const e = this.eng; this.eng = null;
      if (!e || !this.ctx) return;
      const t = this.ctx.currentTime;
      try {
        e.g.gain.setTargetAtTime(0, t, 0.07);
        setTimeout(() => { try { e.o1.stop(); e.o2.stop(); e.nz.stop(); e.g.disconnect(); } catch (_) {} }, 480);
      } catch (_) {}
    },

    /* ------------------------------ SFX -------------------------------- */
    sfx(name, opts) {
      if (!this.ctx || !this.ready) return;
      if (this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const gap = { laser: 0.045, plasma: 0.04, prism: 0.04, enemyShot: 0.06, enemyHeavy: 0.07, hit: 0.03, enemyHit: 0.035, shieldHit: 0.04, pickup: 0.035, hullHit: 0.08, ui: 0.03, alarm: 0.5, scatter: 0.08, rail: 0.08 }[name] || 0.02;
      if (this._last[name] && now - this._last[name] < gap) return;
      this._last[name] = now;
      const t = now + 0.003;
      const v = (opts && opts.vol) || 1;
      const S = this.spaceIn || this.sfxGain;
      // subtle stereo-ish detune from repeating sounds for life
      const jit = 1 + (Math.random() - 0.5) * 0.06;
      switch (name) {
        case 'laser':
          this.osc(t, (980 + Math.random() * 80) * jit, 0.085, { type: 'square', vol: 0.034 * v, slide: 380, cutoff: 2400 });
          this.osc(t, 1500 * jit, 0.06, { type: 'triangle', vol: 0.03 * v, slide: 700 });
          this.noise(t, 0.04, { type: 'highpass', freq: 3800, vol: 0.018 * v });
          break;
        case 'plasma':
          this.osc(t, (560 + Math.random() * 60) * jit, 0.07, { type: 'triangle', vol: 0.05 * v, slide: 190, cutoff: 1600 });
          this.osc(t, 280, 0.05, { type: 'square', vol: 0.018 * v, slide: 120, cutoff: 900 });
          this.osc(t, 90, 0.09, { type: 'sine', vol: 0.05 * v, slide: 50 });
          break;
        case 'prism':
          this.osc(t, (1300 + Math.random() * 120) * jit, 0.055, { type: 'sawtooth', vol: 0.028 * v, slide: 760, cutoff: 3200 });
          this.osc(t, 2000, 0.04, { type: 'triangle', vol: 0.02 * v, slide: 1200 });
          this.osc(t + 0.01, 2600, 0.03, { type: 'sine', vol: 0.014 * v, slide: 1700, dest: S });
          break;
        case 'rail':
          this.noise(t, 0.03, { type: 'highpass', freq: 5200, vol: 0.08 * v });
          this.osc(t, 2200, 0.24, { type: 'sawtooth', vol: 0.085 * v * jit, slide: 160, cutoff: 3200, cutoffEnd: 700, q: 2 });
          this.noise(t, 0.16, { type: 'highpass', freq: 1400, freqEnd: 500, vol: 0.1 * v });
          this.osc(t, 150, 0.22, { type: 'sine', vol: 0.16 * v, slide: 46 });
          this.osc(t, 880, 0.55, { type: 'sine', vol: 0.03 * v, slide: 110, dest: S });
          break;
        case 'scatter':
          this.noise(t, 0.17, { type: 'bandpass', freq: 1700, freqEnd: 420, q: 0.8, vol: 0.13 * v });
          this.osc(t, 190, 0.14, { type: 'square', vol: 0.065 * v, slide: 65, cutoff: 700 });
          this.osc(t + 0.03, 82, 0.12, { type: 'sine', vol: 0.09 * v, slide: 40 });
          break;
        case 'missile':
          this.noise(t, 0.4, { type: 'bandpass', freq: 380, freqEnd: 2100, q: 1.1, vol: 0.1 * v });
          this.osc(t, 120, 0.32, { type: 'sawtooth', vol: 0.05 * v, slide: 340, cutoff: 900 });
          this.noise(t + 0.02, 0.2, { type: 'highpass', freq: 2400, vol: 0.03 * v, dest: S });
          break;
        case 'enemyShot':
          this.osc(t, (460 + Math.random() * 60) * jit, 0.085, { type: 'square', vol: 0.02 * v, slide: 200, cutoff: 1400 });
          break;
        case 'enemyHeavy':
          this.osc(t, 300, 0.16, { type: 'sawtooth', vol: 0.042 * v, slide: 90, cutoff: 1000 });
          this.osc(t, 70, 0.2, { type: 'sine', vol: 0.07 * v, slide: 38 });
          break;
        case 'explosion': {
          const big = (opts && opts.size) || 1;
          const dur = Math.min(1.6, 0.5 * big + 0.12);
          this.noise(t, dur, { type: 'lowpass', freq: 1200 * Math.sqrt(big), freqEnd: 70, vol: Math.min(0.5, 0.25 * big * v), q: 1, dest: S });
          this.osc(t, 120, dur * 0.85, { type: 'sine', vol: Math.min(0.45, 0.24 * big * v), slide: 28 });
          this.noise(t, 0.16, { type: 'highpass', freq: 1800, vol: Math.min(0.22, 0.12 * big * v) });
          // debris crackle after the blast
          for (let i = 0; i < 3 + (big > 1.4 ? 3 : 0); i++) {
            const dt2 = 0.06 + Math.random() * dur * 0.6;
            this.noise(t + dt2, 0.05 + Math.random() * 0.05, { type: 'bandpass', freq: 900 + Math.random() * 2200, q: 3, vol: 0.035 * big * v, dest: S });
          }
          break;
        }
        case 'hit':
          this.osc(t, 760 * jit, 0.045, { type: 'triangle', vol: 0.033 * v, slide: 420 });
          this.noise(t, 0.025, { type: 'bandpass', freq: 3400, q: 4, vol: 0.028 * v });
          break;
        case 'crit':
          this.osc(t, 1300 * jit, 0.07, { type: 'square', vol: 0.033 * v, slide: 900, cutoff: 3000 });
          this.osc(t, 1900, 0.06, { type: 'triangle', vol: 0.03 * v, slide: 1400 });
          this.osc(t + 0.02, 2600, 0.12, { type: 'sine', vol: 0.022 * v, slide: 3400, dest: S });
          break;
        case 'shieldHit':
          this.osc(t, 560, 0.11, { type: 'sine', vol: 0.055 * v, slide: 330 });
          this.osc(t, 1120, 0.06, { type: 'sine', vol: 0.02 * v, slide: 800 });
          this.noise(t, 0.05, { type: 'highpass', freq: 2600, vol: 0.025 * v });
          break;
        case 'shieldDown':
          this.osc(t, 640, 0.46, { type: 'sawtooth', vol: 0.085 * v, slide: 110, cutoff: 1800, cutoffEnd: 400, dest: S });
          this.noise(t, 0.32, { type: 'bandpass', freq: 900, freqEnd: 240, vol: 0.08 * v });
          break;
        case 'hullHit':
          this.noise(t, 0.14, { type: 'lowpass', freq: 600, vol: 0.12 * v });
          this.osc(t, 190, 0.14, { type: 'sine', vol: 0.11 * v, slide: 60 });
          break;
        case 'pickup':
          this.osc(t, (880 + Math.random() * 160) * jit, 0.11, { type: 'sine', vol: 0.05 * v, slide: 1380 });
          this.osc(t + 0.05, 1760, 0.09, { type: 'sine', vol: 0.02 * v, dest: S });
          break;
        case 'heal':
          this.osc(t, 320, 0.3, { type: 'sine', vol: 0.07 * v, slide: 980, dest: S });
          this.osc(t + 0.08, 520, 0.24, { type: 'triangle', vol: 0.035 * v, slide: 1300 });
          break;
        case 'pulse':
          this.noise(t, 0.5, { type: 'bandpass', freq: 300, freqEnd: 2800, q: 1.2, vol: 0.18 * v, dest: S });
          this.osc(t, 95, 0.55, { type: 'sine', vol: 0.26 * v, slide: 34 });
          this.osc(t, 680, 0.38, { type: 'triangle', vol: 0.06 * v, slide: 140, dest: S });
          this.osc(t, 55, 0.9, { type: 'sine', vol: 0.16 * v, slide: 30 });
          break;
        case 'ui':
          this.osc(t, 680, 0.04, { type: 'sine', vol: 0.04 * v, slide: 720 });
          this.noise(t, 0.02, { type: 'highpass', freq: 5000, vol: 0.02 * v });
          break;
        case 'uiTab':
          this.osc(t, 460, 0.05, { type: 'triangle', vol: 0.04 * v, slide: 540 });
          break;
        case 'uiBuy':
          this.osc(t, 560, 0.09, { type: 'triangle', vol: 0.055 * v, slide: 600 });
          this.osc(t + 0.08, 840, 0.14, { type: 'triangle', vol: 0.055 * v, slide: 900 });
          break;
        case 'uiEquip':
          this.osc(t, 380, 0.12, { type: 'sawtooth', vol: 0.04 * v, slide: 760, cutoff: 1800 });
          this.osc(t + 0.09, 920, 0.14, { type: 'triangle', vol: 0.05 * v, slide: 1100 });
          break;
        case 'uiError':
          this.osc(t, 170, 0.14, { type: 'square', vol: 0.045 * v, slide: 130, cutoff: 700 });
          this.osc(t + 0.09, 140, 0.13, { type: 'square', vol: 0.04 * v });
          break;
        case 'warp':
          this.noise(t, 1.1, { type: 'lowpass', freq: 250, freqEnd: 3800, vol: 0.17 * v, dest: S });
          this.osc(t, 65, 1.05, { type: 'sawtooth', vol: 0.055 * v, slide: 440, cutoff: 1600 });
          this.osc(t + 0.55, 900, 0.75, { type: 'sine', vol: 0.055 * v, slide: 2600 });
          this.noise(t + 0.7, 0.5, { type: 'bandpass', freq: 1200, freqEnd: 5200, q: 2, vol: 0.1 * v });
          break;
        case 'warpArrive':
          this.noise(t, 0.9, { type: 'lowpass', freq: 2600, freqEnd: 90, vol: 0.2 * v });
          this.osc(t, 150, 0.75, { type: 'sine', vol: 0.25 * v, slide: 32 });
          break;
        case 'levelUp':
          [523, 659, 784, 1047, 1319].forEach((f, i) => {
            this.osc(t + i * 0.085, f, 0.42, { type: 'triangle', vol: 0.075 * v, attack: 0.01, dest: this.sfxGain });
            this.osc(t + i * 0.085, f * 2, 0.25, { type: 'sine', vol: 0.03 * v });
          });
          break;
        case 'mission':
          [[392, 0], [523, 0.11], [659, 0.22], [784, 0.34]].forEach(([f, d]) => {
            this.osc(t + d, f, 0.55, { type: 'triangle', vol: 0.075 * v, attack: 0.01 });
            this.osc(t + d, f * 2, 0.35, { type: 'sine', vol: 0.03 * v });
          });
          break;
        case 'alarm':
          this.osc(t, 900, 0.09, { type: 'square', vol: 0.04 * v, cutoff: 2600 });
          this.osc(t + 0.12, 690, 0.1, { type: 'square', vol: 0.04 * v, cutoff: 2600 });
          break;
        case 'bossWarn':
          this.osc(t, 62, 0.9, { type: 'sawtooth', vol: 0.14 * v, cutoff: 420, cutoffEnd: 140 });
          this.osc(t + 0.45, 93, 0.8, { type: 'sawtooth', vol: 0.12 * v, cutoff: 500, cutoffEnd: 160 });
          this.noise(t, 0.7, { type: 'lowpass', freq: 380, vol: 0.08 * v });
          break;
        case 'charge':
          this.osc(t, 220, 0.6, { type: 'sine', vol: 0.04 * v, slide: 900 });
          this.osc(t + 0.25, 440, 0.45, { type: 'triangle', vol: 0.035 * v, slide: 1600 });
          break;
        case 'dash':
          this.noise(t, 0.3, { type: 'bandpass', freq: 600, freqEnd: 2200, vol: 0.12 * v, dest: S });
          this.osc(t, 140, 0.28, { type: 'sawtooth', vol: 0.045 * v, slide: 420, cutoff: 900 });
          break;
        case 'combo':
          this.osc(t, 660, 0.1, { type: 'triangle', vol: 0.045 * v, slide: 990, dest: S });
          break;
        case 'lock':
          this.osc(t, 1320, 0.045, { type: 'square', vol: 0.018 * v, cutoff: 3200 });
          this.osc(t + 0.05, 1760, 0.06, { type: 'square', vol: 0.016 * v, cutoff: 3200 });
          break;
        case 'kill':
          this.osc(t, 523, 0.14, { type: 'triangle', vol: 0.04 * v, slide: 784, dest: S });
          this.osc(t + 0.06, 1047, 0.18, { type: 'sine', vol: 0.028 * v, dest: S });
          break;
        case 'hurt':
          this.osc(t, 210, 0.22, { type: 'sawtooth', vol: 0.08 * v, slide: 70, cutoff: 800 });
          this.noise(t, 0.18, { type: 'lowpass', freq: 900, freqEnd: 200, vol: 0.1 * v });
          break;
        case 'dodge':
          this.noise(t, 0.24, { type: 'bandpass', freq: 900, freqEnd: 2800, q: 1.2, vol: 0.1 * v, dest: S });
          this.osc(t, 520, 0.18, { type: 'sine', vol: 0.035 * v, slide: 190 });
          break;
        case 'boostStart':
          this.noise(t, 0.32, { type: 'bandpass', freq: 420, freqEnd: 2400, vol: 0.11 * v, dest: S });
          this.osc(t, 150, 0.3, { type: 'sawtooth', vol: 0.04 * v, slide: 520, cutoff: 1100 });
          break;
        case 'overheat':
          this.noise(t, 0.55, { type: 'highpass', freq: 2800, freqEnd: 1400, vol: 0.08 * v });
          this.osc(t, 880, 0.09, { type: 'square', vol: 0.03 * v, cutoff: 2600 });
          this.osc(t + 0.11, 660, 0.09, { type: 'square', vol: 0.028 * v, cutoff: 2400 });
          this.osc(t + 0.22, 440, 0.14, { type: 'square', vol: 0.026 * v, cutoff: 2000 });
          break;
        case 'shieldRecharge':
          this.osc(t, 360, 0.5, { type: 'sine', vol: 0.026 * v, slide: 740, dest: S });
          this.osc(t + 0.2, 540, 0.45, { type: 'triangle', vol: 0.016 * v, slide: 1080, dest: S });
          break;
        case 'warpJump':
          this.osc(t, 60, 1.4, { type: 'sawtooth', vol: 0.1 * v, slide: 320, cutoff: 500, cutoffEnd: 4200, dest: S });
          this.noise(t, 1.3, { type: 'bandpass', freq: 260, freqEnd: 5200, q: 1.6, vol: 0.12 * v, dest: S });
          this.osc(t, 880, 0.9, { type: 'sine', vol: 0.03 * v, slide: 1760, dest: S });
          break;
        case 'vent':
          this.noise(t, 0.6, { type: 'bandpass', freq: 2600, freqEnd: 500, q: 0.9, vol: 0.1 * v });
          break;
        case 'gate':
          this.osc(t, 55, 1.8, { type: 'sawtooth', vol: 0.12 * v, slide: 220, cutoff: 900, cutoffEnd: 3000, dest: S });
          this.noise(t, 1.6, { type: 'bandpass', freq: 300, freqEnd: 4200, q: 2, vol: 0.13 * v, dest: S });
          break;
        default: break;
      }
    },
  };
  A.load();
  GOF.audio = A;
})();
