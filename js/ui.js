/* =========================================================================
 * ui.js — DOM HUD, station, map, dialogue, title, pause & overlays
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  const { clamp, lerp, TAU, fmtNum, fmtTime } = GOF.util;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PI = Math.PI;
  const MAX_FEED = 5;

  const UI = {
    engine: null,
    hudVisible: false,
    feedItems: [],
    bannerTimer: null,
    stationId: null,
    stationTab: 'dockyard',
    selectedShip: null,
    mapSelect: null,
    msgTimer: null,
    dlq: null,
    typeTimer: null,
    dialogs: {},
    _hud: {},
    _radarTick: 0,
    shipImg: {},
    _previewT: 0,
    _lastWeaponKey: '',
    _fxBar: 0,
    _killCount: 0,

    init(engine) {
      this.engine = engine;
      this.el = {
        hud: $('#hud'), title: $('#title'), station: $('#station'), map: $('#map'), pause: $('#pause'),
        controls: $('#controls'), death: $('#death'), ending: $('#ending'), modal: $('#modal'), dialogue: $('#dialogue'),
        feed: $('#feed'), banner: $('#banner'), prompt: $('#prompt'), stMsg: $('#st-msg'), stContent: $('#st-content'),
        mapSvg: $('#map-svg'), mapSide: $('#map-side'), modalTitle: $('#modal-title'), modalText: $('#modal-text'),
        modalOk: $('#modal-ok'), modalCancel: $('#modal-cancel'), dlgText: $('#dlg-text'), dlgName: $('#dlg-name'),
        dlgRole: $('#dlg-role'), dlgMark: $('#dlg-mark'), dlgAvatar: $('#dlg-avatar'), dlgCount: $('#dlg-count'), dlgNext: $('#dlg-next'),
      };
      this.bind();
      // title default state
      this.refreshTitle();
    },

    /* =====================================================================
     * EVENT BINDING
     * =================================================================== */
    bind() {
      const eng = () => this.engine;
      // title
      $('#btn-continue').addEventListener('click', () => {
        GOF.audio.init(); GOF.audio.resume(); GOF.audio.sfx('ui');
        this.hideTitle(); eng().continueGame();
      });
      $('#btn-new').addEventListener('click', () => {
        GOF.audio.init(); GOF.audio.resume(); GOF.audio.sfx('ui');
        if (eng().hasSave()) {
          this.confirm('开始新的远征？', '当前存档将被覆盖，已拥有的战舰、信用点与主线进度都会重置。', '开始远征', () => { this.startNewGame(); });
        } else this.startNewGame();
      });
      $('#btn-howto').addEventListener('click', () => { GOF.audio.init(); GOF.audio.resume(); GOF.audio.sfx('uiTab'); this.openControls(); });

      // dialogue
      this.el.dialogue.addEventListener('click', () => this.advanceDialogue());

      // station
      $('#btn-undock').addEventListener('click', () => { GOF.audio.sfx('ui'); this.closeStation(); });
      $('#station-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]'); if (!b) return;
        this.setStationTab(b.dataset.tab);
      });
      this.el.stContent.addEventListener('click', (e) => this.onStationClick(e));

      // map
      $('#btn-map-close').addEventListener('click', () => { GOF.audio.sfx('ui'); this.closeMap(); });
      this.el.mapSvg.addEventListener('click', (e) => {
        const g = e.target.closest('[data-sys]'); if (!g) return;
        this.mapSelect = g.dataset.sys; GOF.audio.sfx('uiTab'); this.renderMap();
      });
      this.el.mapSide.addEventListener('click', (e) => {
        const b = e.target.closest('[data-jump]'); if (!b) return;
        this.jumpTo(b.dataset.jump);
      });

      // pause
      $('#btn-resume').addEventListener('click', () => { GOF.audio.sfx('ui'); this.resumeFromPause(); });
      $('#btn-pause-controls').addEventListener('click', () => this.openControls());
      $('#btn-pause-title').addEventListener('click', () => {
        const e = eng(); e.saveGame(); this.hidePause(); this.hideAllOverlays(); e.mode = 'title'; this.showTitle();
      });
      $('#pause-mute').addEventListener('click', () => {
        const a = GOF.audio; a.setMuted(!a.muted); this.syncAudioControls(); GOF.audio.sfx('uiTab');
      });
      $('#music-vol').addEventListener('input', (e) => { GOF.audio.setMusicVol(parseFloat(e.target.value)); $('#music-vol-val').textContent = Math.round(GOF.audio.musicVol * 100) + '%'; });
      $('#sfx-vol').addEventListener('input', (e) => { GOF.audio.setSfxVol(parseFloat(e.target.value)); $('#sfx-vol-val').textContent = Math.round(GOF.audio.sfxVol * 100) + '%'; });
      $('#music-vol').addEventListener('change', () => GOF.audio.sfx('uiTab'));

      // controls
      $('#btn-controls-close').addEventListener('click', () => { GOF.audio.sfx('ui'); this.closeControls(); });
      // death
      $('#btn-respawn').addEventListener('click', () => { GOF.audio.sfx('ui'); this.engine.respawn(); });
      $('#btn-death-title').addEventListener('click', () => { GOF.audio.sfx('ui'); this.hideDeath(); eng().saveGame(); eng().mode = 'title'; this.hideAllOverlays(); this.showTitle(); });
      // ending
      $('#btn-ending-continue').addEventListener('click', () => { GOF.audio.sfx('ui'); this.continueAfterEnding(); });
      $('#btn-ending-title').addEventListener('click', () => { GOF.audio.sfx('ui'); this.hideAllOverlays(); this.engine.mode = 'title'; this.showTitle(); });
      // modal
      $('#modal-ok').addEventListener('click', () => { const cb = this._modalOk; this.closeModal(); if (cb) cb(); });
      $('#modal-cancel').addEventListener('click', () => { this.closeModal(); });
      // weapon slots (delegated, refreshed with innerHTML)
      const slots = $('#wc-slots');
      if (slots) slots.addEventListener('mousedown', (e) => { e.stopPropagation(); });
      if (slots) slots.addEventListener('click', (e) => {
        const b = e.target.closest('[data-slot]'); if (!b) return;
        const e2 = eng(); if (e2.mode !== 'flight') return;
        e2.selectWeaponSlot(parseInt(b.dataset.slot, 10), true);
      });

      // keyboard (capture phase so it runs before the engine's flight handler)
      window.addEventListener('keydown', (e) => this.onKeyDown(e), true);
      // audio unlock
      const unlock = () => { try { GOF.audio.init(); GOF.audio.resume(); } catch (err) {} };
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);

      // safety: clicking on overlays shouldn't leave mouse buttons stuck
      window.addEventListener('mouseup', () => { if (this.engine) { this.engine.mouse.down = false; this.engine.mouse.rdown = false; } });
    },

    onKeyDown(e) {
      const eng = this.engine; if (!eng) return;
      const tag = (e.target && e.target.tagName) || '';
      // top-most overlays first
      if (!this.el.modal.classList.contains('hidden')) {
        if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeModal(); }
        else if (e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); const cb = this._modalOk; this.closeModal(); if (cb) cb(); }
        return;
      }
      if (!this.el.controls.classList.contains('hidden')) {
        if (e.code === 'Escape' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); this.closeControls(); }
        return;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.repeat) return;
      if (eng.mode === 'dialogue') {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') { e.preventDefault(); e.stopPropagation(); this.advanceDialogue(); }
      } else if (eng.mode === 'station') {
        if (e.code === 'Escape' || e.code === 'KeyE') { e.preventDefault(); e.stopPropagation(); this.closeStation(); }
      } else if (eng.mode === 'map') {
        if (e.code === 'Escape' || e.code === 'Tab' || e.code === 'KeyM') { e.preventDefault(); e.stopPropagation(); this.closeMap(); }
        else if (e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); this.tryJumpSelected(); }
      } else if (eng.mode === 'pause') {
        if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); e.stopPropagation(); this.resumeFromPause(); }
      } else if (eng.mode === 'death') {
        if (e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); eng.respawn(); }
      } else if (eng.mode === 'ending') {
        if (e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); this.continueAfterEnding(); }
      }
    },
    blurFocus() { try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {} },

    /* =====================================================================
     * TITLE
     * =================================================================== */
    refreshTitle() {
      const e = this.engine; const btnC = $('#btn-continue'), btnN = $('#btn-new'), saveEl = $('#title-save');
      const s = e.loadSave();
      if (s) {
        btnC.classList.remove('hidden'); btnN.classList.remove('primary'); btnC.classList.add('primary');
        const st = GOF.STATIONS[s.lastStation] || GOF.STATIONS.dawn;
        const sys = GOF.SYSTEMS[st.system];
        const ch = s.chapter < GOF.STORY.length ? GOF.STORY[s.chapter] : null;
        const prog = s.gameComplete ? '已通关 · 自由航行' : ch ? `${ch.kicker} · ${ch.title}` : '自由航行';
        saveEl.innerHTML = `<span class="ts-dot"></span>检测到航行记录：<b>Lv.${s.level} ${esc(GOF.rankFor(s.level))}</b> · ${esc(prog)} · ${esc(sys ? sys.name : '')} · <b>${fmtNum(s.credits)} CR</b>`;
      } else {
        btnC.classList.add('hidden'); btnN.classList.add('primary');
        saveEl.innerHTML = `<span style="opacity:.65">未检测到航行记录 · 选择「新的远征」开启故事</span>`;
      }
    },
    showTitle() {
      const e = this.engine;
      e.mode = 'title'; e.clearInputs();
      this.hideAllOverlays();
      this.el.title.classList.remove('hidden');
      this.setHudVisible(false);
      this.refreshTitle();
      GOF.audio.setMode('menu');
      document.body.dataset.mode = 'title';
    },
    hideTitle() { this.el.title.classList.add('hidden'); this.setHudVisible(true); },
    startNewGame() {
      this.el.title.classList.add('hidden');
      this.setHudVisible(true);
      this._hud = {};
      this._lastWeaponKey = '';
      this.engine.state = this.engine.freshState();
      this.engine.startNewGame();
      this.refreshWeaponSlots();
    },
    hideAllOverlays() {
      ['title', 'dialogue', 'station', 'map', 'pause', 'controls', 'death', 'ending', 'modal'].forEach((k) => this.el[k].classList.add('hidden'));
      this.stationId = null; this.dlq = null;
      if (this.typeTimer) { clearInterval(this.typeTimer); this.typeTimer = null; }
    },
    setHudVisible(v) {
      this.hudVisible = !!v;
      this.el.hud.classList.toggle('hidden', !v);
    },

    /* =====================================================================
     * MODAL / CONTROLS
     * =================================================================== */
    confirm(title, text, okLabel, onOk) {
      this._modalOk = onOk;
      this.el.modalTitle.textContent = title; this.el.modalText.textContent = text;
      this.el.modalOk.textContent = okLabel || '确认';
      this.el.modal.classList.remove('hidden');
      this.blurFocus();
    },
    closeModal() { this.el.modal.classList.add('hidden'); this._modalOk = null; },
    openControls() { this.el.controls.classList.remove('hidden'); this.blurFocus(); },
    closeControls() { this.el.controls.classList.add('hidden'); this.blurFocus(); },

    /* =====================================================================
     * DIALOGUE
     * =================================================================== */
    showDialogue(lines, onDone) {
      if (!lines || !lines.length) { if (onDone) onDone(); return; }
      const e = this.engine;
      e.mode = 'dialogue'; e.clearInputs();
      this.dlq = { lines, idx: 0, onDone, full: '', typing: false, timer: null };
      this.el.dialogue.classList.remove('hidden');
      document.body.dataset.mode = 'dialogue';
      this.blurFocus();
      this.renderDialogueLine();
    },
    renderDialogueLine() {
      const d = this.dlq; if (!d) return;
      const line = d.lines[d.idx];
      const ch = GOF.CHARACTERS[line.who] || { name: line.who, role: '', color: '#5fe8ff', mark: '?' };
      this.el.dlgAvatar.style.setProperty('--who', ch.color);
      this.el.dlgName.style.setProperty('--who', ch.color);
      this.el.dlgAvatar.style.borderColor = ch.color; this.el.dlgAvatar.style.color = ch.color;
      this.el.dlgName.style.color = ch.color;
      this.el.dlgMark.textContent = ch.mark || '?';
      this.el.dlgName.textContent = ch.name; this.el.dlgRole.textContent = ch.role || '';
      this.el.dlgCount.textContent = `${d.idx + 1} / ${d.lines.length}`;
      d.full = line.text; d.typing = true; d.pos = 0;
      this.el.dlgText.textContent = ''; this.el.dlgText.classList.add('typing');
      this.el.dlgNext.style.opacity = '0';
      if (d.timer) { clearInterval(d.timer); d.timer = null; }
      d.timer = setInterval(() => {
        if (!this.dlq || this.dlq !== d) { clearInterval(d.timer); return; }
        d.pos += 1;
        this.el.dlgText.textContent = d.full.slice(0, d.pos);
        if (d.pos >= d.full.length) this.finishTyping();
      }, 24);
    },
    finishTyping() {
      const d = this.dlq; if (!d) return;
      if (d.timer) { clearInterval(d.timer); d.timer = null; }
      d.typing = false; d.pos = d.full.length;
      this.el.dlgText.textContent = d.full; this.el.dlgText.classList.remove('typing');
      this.el.dlgNext.style.opacity = '1';
    },
    advanceDialogue() {
      const d = this.dlq; if (!d) return;
      if (d.typing) { this.finishTyping(); return; }
      GOF.audio.sfx('uiTab');
      if (d.idx + 1 < d.lines.length) { d.idx++; this.renderDialogueLine(); return; }
      // done
      if (d.timer) clearInterval(d.timer);
      const cb = d.onDone; const lines = d.lines;
      this.dlq = null;
      this.el.dialogue.classList.add('hidden');
      if (this.engine.mode === 'dialogue') this.engine.mode = 'flight';
      this.engine.clearInputs();
      document.body.dataset.mode = this.engine.mode;
      if (cb) cb();
    },

    /* =====================================================================
     * STATION
     * =================================================================== */
    openStation(stationId, tab) {
      const e = this.engine;
      const st = GOF.STATIONS[stationId] || GOF.STATIONS[e.state.lastStation] || GOF.STATIONS.dawn;
      this.stationId = st.id; this.selectedShip = e.state.ship;
      e.mode = 'station'; e.clearInputs(); e.ensureContracts(st.id); e.checkMedals();
      GOF.audio.setMode('station');
      GOF.audio.sfx('uiTab');
      this.el.station.classList.remove('hidden');
      document.body.dataset.mode = 'station';
      this.setHudVisible(false);
      this.setStationTab(tab || 'dockyard', true);
      this.blurFocus();
    },
    closeStation() {
      if (!this.stationId) return;
      this.el.station.classList.add('hidden');
      this.stationId = null;
      GOF.audio.sfx('ui');
      this.engine.onUndock();
      this.engine.mode = 'flight';
      this.engine.clearInputs();
      document.body.dataset.mode = 'flight';
      this.setHudVisible(true);
      this._hud = {};
      this.blurFocus();
    },
    setStationTab(tab, silent) {
      this.stationTab = tab;
      $$('#station-tabs [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
      if (!silent) GOF.audio.sfx('uiTab');
      this.renderStation();
    },
    refreshStation(tab) {
      if (!this.stationId) return;
      if (tab) this.setStationTab(tab, true);
      else this.renderStation();
    },
    renderStation() {
      const e = this.engine, st = GOF.STATIONS[this.stationId]; if (!st) return;
      const sys = GOF.SYSTEMS[st.system];
      $('#st-system').textContent = `${sys.name} · ${st.name}`;
      $('#st-name').textContent = st.name; $('#st-en').textContent = st.en;
      $('#st-desc').textContent = st.desc + ' ' + (sys.economy ? `本星域经济：${sys.economy}。` : '');
      $('#st-credits').textContent = fmtNum(e.state.credits);
      const activeN = e.state.contracts.active.length;
      const badge = $('#tab-contract-badge');
      if (badge) { badge.textContent = activeN; badge.classList.toggle('hidden', activeN === 0); }
      const crewN = (e.state.wingmen || []).length;
      const crewBadge = $('#tab-crew-badge');
      if (crewBadge) { crewBadge.textContent = `${crewN}/${GOF.WINGMEN_MAX}`; crewBadge.classList.toggle('hidden', crewN === 0); }
      const medalN = (e.state.medals || []).length;
      const medalBadge = $('#tab-medal-badge');
      if (medalBadge) medalBadge.textContent = `${medalN}/${GOF.MEDALS.length}`;
      let html = '';
      if (this.stationTab === 'dockyard') html = this.dockyardHTML();
      else if (this.stationTab === 'armory') html = this.armoryHTML();
      else if (this.stationTab === 'market') html = this.marketHTML();
      else if (this.stationTab === 'contracts') html = this.contractsHTML();
      else if (this.stationTab === 'crew') html = this.crewHTML();
      else if (this.stationTab === 'medals') html = this.medalsHTML();
      this.el.stContent.innerHTML = html;
    },
    stationMsg(text, kind) {
      const el = this.el.stMsg; if (!el) return;
      el.textContent = text || '';
      el.className = 'station-msg show ' + (kind === 'error' || kind === 'danger' ? 'error' : 'ok');
      if (this.msgTimer) clearTimeout(this.msgTimer);
      this.msgTimer = setTimeout(() => { el.classList.remove('show'); }, 2600);
    },

    shipImgURL(id) {
      if (!this.shipImg[id]) this.shipImg[id] = GOF.art.shipDataURL(id);
      return this.shipImg[id];
    },
    statBar(label, value, pct, text, hot) {
      return `<div class="stat-row ${hot ? 'hot' : ''}"><span>${label}</span><div class="stat-bar"><div class="stat-fill" style="width:${clamp(pct, 3, 100).toFixed(1)}%"></div></div><b>${text != null ? text : value}</b></div>`;
    },
    dockyardHTML() {
      const e = this.engine, state = e.state;
      const sel = this.selectedShip || state.ship;
      const ship = GOF.SHIPS[sel];
      const st = e.calcStatsFor(sel);
      const owned = state.ownedShips.includes(sel);
      const unlocked = state.shipUnlocked.includes(sel);
      const isCur = state.ship === sel;
      const statusCls = isCur ? 'owned' : owned ? 'owned' : unlocked ? '' : 'locked';
      const statusText = isCur ? '使用中' : owned ? '已拥有' : unlocked ? '可购买' : '未解锁';
      const stats = [
        this.statBar('装甲 HULL', st.maxHull, st.maxHull / 820 * 100, st.maxHull),
        this.statBar('护盾 SHIELD', st.maxShield, st.maxShield / 680 * 100, st.maxShield, true),
        this.statBar('护盾回充', st.regen, st.regen / 32 * 100, st.regen.toFixed(1) + '/s'),
        this.statBar('最高航速', st.speed, st.speed / 540 * 100, Math.round(st.speed)),
        this.statBar('货舱容量', st.cargo, st.cargo / 135 * 100, st.cargo + ' 单位'),
        this.statBar('火力系数', st.dmgMult, st.dmgMult / 1.75 * 100, '×' + st.dmgMult.toFixed(2), true),
        this.statBar('暴击几率', st.crit, st.crit / 0.32 * 100, Math.round(st.crit * 100) + '%'),
        this.statBar('导弹挂架', st.maxMissiles, st.maxMissiles / 17 * 100, st.maxMissiles + ' 枚'),
      ].join('');
      let previewStatus = `<div class="ps-status ${statusCls}">${statusText}</div>`;
      const cards = GOF.SHIP_ORDER.map((id) => {
        const s = GOF.SHIPS[id];
        const own = state.ownedShips.includes(id);
        const unl = state.shipUnlocked.includes(id);
        const cur = state.ship === id;
        const canBuy = !own && unl && !s.gift;
        let action = '';
        if (own) action = cur ? `<button class="btn btn-small" disabled>使用中</button>` : `<button class="btn btn-small btn-primary" data-action="ship-use" data-id="${id}">换装</button>`;
        else if (s.gift) action = `<button class="btn btn-small" disabled>剧情奖励</button>`;
        else if (!unl) action = `<button class="btn btn-small" disabled>未解锁</button>`;
        else action = `<button class="btn btn-small ${state.credits >= s.price ? 'btn-primary' : ''}" data-action="ship-buy" data-id="${id}">购入并换装</button>`;
        const price = own ? (cur ? '<span class="sc-price" style="color:var(--green)">当前座驾</span>' : '<span class="sc-price" style="color:var(--cyan)">已拥有</span>')
          : s.gift ? '<span class="sc-price">剧情获得</span>'
          : s.price === 0 ? '<span class="sc-price">初始舰</span>'
          : `<span class="sc-price ${canBuy && state.credits < s.price ? 'cant' : ''}">◈ ${fmtNum(s.price)}</span>`;
        const note = own ? '点击卡片查看全息预览' : s.gift ? '击败虚空君主后获得' : !unl ? (s.needFlag === 'ch3_done' ? '完成第三章解锁' : s.needFlag === 'ch4_done' ? '完成第四章解锁' : '推进主线解锁') : '点击卡片查看全息预览';
        const summary = `<span>装甲 <b>${s.hull}</b></span><span>护盾 <b>${s.shield}</b></span><span>航速 <b>${s.speed}</b></span><span>货舱 <b>${s.cargo}</b></span><span>火力 <b>×${s.dmg}</b></span><span>导弹 <b>${s.missiles}</b></span>`;
        return `<article class="ship-card ${sel === id ? 'selected' : ''} ${unl || own ? '' : 'locked'}" data-ship-card="${id}">
          <div class="ship-thumb ${unl || own ? '' : 'dim'}"><img src="${this.shipImgURL(id)}" alt="${esc(s.name)}"></div>
          <div class="sc-info">
            <div class="sc-name-row"><span class="sc-name">${esc(s.name)}</span><span class="sc-en">${esc(s.en)}</span></div>
            <div class="sc-cls">${esc(s.cls)}</div>
            <div class="sc-summary">${summary}</div>
          </div>
          <div class="sc-action">${price}${action}<span class="sc-note">${note}</span></div>
        </article>`;
      }).join('');
      return `<div class="st-pane dockyard">
        <div class="preview-panel">
          <div class="preview-stage">
            <canvas id="ship-preview" width="640" height="460"></canvas>
            <div class="ps-corner tl">HOLO-DECK // 战舰全息预览</div>
            ${previewStatus}
          </div>
          <div class="preview-head"><h3>${esc(ship.name)}</h3><span class="ph-cls">${esc(ship.en)} · ${esc(ship.cls)}</span></div>
          <p class="preview-desc">${esc(ship.desc)}</p>
          <div class="preview-stats">${stats}</div>
        </div>
        <div class="list-panel">
          <div class="sec-title">战舰列表 <small>FLEET · ${state.ownedShips.length} / ${GOF.SHIP_ORDER.length} 已拥有</small></div>
          ${cards}
        </div>
      </div>`;
    },
    armoryHTML() {
      const e = this.engine, state = e.state, st = e.stats;
      const wIco = { pulse: '⌁', plasma: '≋', rail: '⟊', scatter: '✹', nova: '✧' };
      const weapons = GOF.WEAPON_ORDER.map((id) => {
        const d = GOF.WEAPONS[id];
        const owned = state.weapons.includes(id);
        const equipped = state.weapon === id;
        const locked = d.needFlag && !state.flags[d.needFlag];
        const perHit = d.dmg * (d.pellets || 1) * st.dmgMult * st.range;
        const dps = perHit / d.cd;
        let action, price;
        if (owned) {
          price = `<span class="sc-price" style="color:var(--cyan)">已拥有</span>`;
          action = equipped ? `<button class="btn btn-small" disabled>已装备</button>` : `<button class="btn btn-small btn-primary" data-action="weapon-equip" data-id="${id}">装备</button>`;
        } else if (locked) {
          price = `<span class="sc-price" style="color:var(--dim)">未解锁</span>`;
          action = `<button class="btn btn-small" disabled>完成第四章解锁</button>`;
        } else {
          price = `<span class="sc-price ${state.credits < d.price ? 'cant' : ''}">◈ ${fmtNum(d.price)}</span>`;
          action = `<button class="btn btn-small ${state.credits >= d.price ? 'btn-primary' : ''}" data-action="weapon-buy" data-id="${id}">购入并装备</button>`;
        }
        return `<article class="weapon-card ${equipped ? 'equipped' : ''} ${locked ? 'locked' : ''}" style="--wc:${d.color}">
          <div class="wp-ico">${wIco[id] || '✦'}</div>
          <div class="wp-info">
            <div class="wp-name-row"><span class="wp-name">${esc(d.name)}</span><span class="wp-tag">${esc(d.tag)}</span><span class="sc-en">${esc(d.en)}</span></div>
            <p class="wp-desc">${esc(d.desc)}</p>
            <div class="wp-stats"><span>单发 <b>${perHit.toFixed(0)}</b></span><span>射速 <b>${(1 / d.cd).toFixed(1)}/s</b></span><span>DPS <b>${dps.toFixed(0)}</b></span><span>射程 <b>${d.range}</b></span><span>穿透 <b>${d.pierce || 0}</b></span><span>热量/秒 <b>${(d.heat / d.cd).toFixed(1)}</b></span></div>
          </div>
          <div class="wp-action">${price}${action}</div>
        </article>`;
      }).join('');
      const uIco = { weapon: '⚔', shield: '⬡', engine: '»', hull: '▣' };
      const upgrades = GOF.UPGRADES.map((up) => {
        const lvl = state.upgrades[up.id] || 0;
        const maxed = lvl >= GOF.UPGRADE_MAX;
        const cost = maxed ? 0 : GOF.UPGRADE_COSTS[lvl];
        let pips = '';
        for (let i = 0; i < GOF.UPGRADE_MAX; i++) pips += `<i class="${i < lvl ? 'on' : ''}"></i>`;
        const action = maxed ? `<button class="btn btn-small" disabled>已满级</button>`
          : `<button class="btn btn-small ${state.credits >= cost ? 'btn-primary' : ''}" data-action="upgrade" data-id="${up.id}">升级 ◈ ${fmtNum(cost)}</button>`;
        return `<article class="upgrade-card" style="--uc:${up.color}">
          <div class="up-ico">${uIco[up.id] || '✦'}</div>
          <div class="up-info">
            <div class="up-name">${esc(up.name)}<small>${esc(up.en)}</small></div>
            <div class="up-desc">${esc(up.desc)}</div>
            <div class="up-pips">${pips}</div>
          </div>
          <div class="up-action"><span class="up-lv">Lv.${lvl} / ${GOF.UPGRADE_MAX}</span>${action}</div>
        </article>`;
      }).join('');
      const curW = GOF.WEAPONS[state.weapon];
      return `<div class="st-pane armory">
        <div class="armory-col">
          <div class="sec-title">主武器 <small>PRIMARY WEAPONS · 当前：${esc(curW.name)}</small></div>
          ${weapons}
        </div>
        <div class="armory-col">
          <div class="sec-title">战舰模块 <small>SHIP UPGRADES · 最高 Lv.${GOF.UPGRADE_MAX}</small></div>
          ${upgrades}
          <div class="cc-empty">模块升级对当前与未来拥有的所有战舰生效；升级后舰体与护盾会在船坞内自动整备至满值。</div>
          <div class="sec-title" style="margin-top:8px">舰载消耗品 <small>CONSUMABLES</small></div>
          <article class="upgrade-card" style="--uc:#6effb0">
            <div class="up-ico">✚</div>
            <div class="up-info">
              <div class="up-name">维修套件<small>REPAIR KIT</small></div>
              <div class="up-desc">战斗中按 R 立即修复 35% 装甲并回充 25% 护盾；每件消耗 1 个，最多携带 ${GOF.REPAIR_KIT_MAX} 个。</div>
              <div class="up-pips">${Array.from({ length: GOF.REPAIR_KIT_MAX }, (_, i) => `<i class="${i < (state.repairKits || 0) ? 'on' : ''}"></i>`).join('')}</div>
            </div>
            <div class="up-action">
              <span class="up-lv">库存 ×${state.repairKits || 0} / ${GOF.REPAIR_KIT_MAX}</span>
              ${(state.repairKits || 0) >= GOF.REPAIR_KIT_MAX ? `<button class="btn btn-small" disabled>已满</button>` : `<button class="btn btn-small ${state.credits >= GOF.REPAIR_KIT_PRICE ? 'btn-primary' : ''}" data-action="repair-buy">购入 ◈ ${fmtNum(GOF.REPAIR_KIT_PRICE)}</button>`}
            </div>
          </article>
        </div>
      </div>`;
    },
    marketHTML() {
      const e = this.engine, state = e.state, st = e.stats;
      const used = e.cargoUsed(), cap = st.cargo;
      const kinds = Object.keys(state.cargo).filter((k) => state.cargo[k] > 0).length;
      const rows = GOF.COMMODITY_ORDER.map((id) => {
        const c = GOF.COMMODITIES[id];
        const info = e.marketTagInfo(id);
        const stock = e.marketStock(id);
        const qty = state.cargo[id] || 0;
        const reserved = e.reservedQty(id);
        const sellable = e.sellableQty(id);
        const best = e.bestRoute(id);
        const tagCls = info.tag === '产地' ? 'produce' : info.tag === '热销' ? 'demand' : 'normal';
        const trend = info.factor > 1.08 ? ' ↑' : info.factor < 0.92 ? ' ↓' : '';
        const maxBuy = Math.min(stock, e.cargoFree(), Math.floor(state.credits / info.buy));
        const buy1 = maxBuy >= 1, buy10 = maxBuy >= 10, sell1 = sellable >= 1;
        const route = best ? `<span class="mt-route">${esc(GOF.SYSTEMS[best.sysId].name)}<b>◈${best.price} ↑${best.pct}%</b></span>` : `<span class="mt-route dim">本地最优</span>`;
        return `<tr>
          <td><div class="mt-name"><b>${esc(c.name)}</b><span>${esc(c.en)} · ${esc(c.cat)}</span></div></td>
          <td><span class="mt-tag ${tagCls}" title="价格随本站库存浮动">${info.tag}${trend}</span></td>
          <td class="r"><span class="mt-buy">${info.buy}</span></td>
          <td class="r"><span class="mt-sell">${info.sell}</span></td>
          <td class="r"><span class="mt-hold ${stock > 0 ? '' : 'zero'}">${stock}</span></td>
          <td class="r"><span class="mt-hold ${qty > 0 ? '' : 'zero'}">${qty > 0 ? qty : '—'}${reserved > 0 ? `<small>合同预留 ${reserved}</small>` : ''}</span></td>
          <td>${route}</td>
          <td class="r"><div class="mt-actions">
            <button class="btn-tiny" data-action="buy" data-id="${id}" data-qty="1" ${buy1 ? '' : 'disabled'}>买1</button>
            <button class="btn-tiny" data-action="buy" data-id="${id}" data-qty="10" ${buy10 ? '' : 'disabled'}>买10</button>
            <button class="btn-tiny gold" data-action="sell" data-id="${id}" data-qty="1" ${sell1 ? '' : 'disabled'}>卖1</button>
            <button class="btn-tiny gold" data-action="sell" data-id="${id}" data-qty="all" ${sell1 ? '' : 'disabled'}>全卖</button>
          </div></td>
        </tr>`;
      }).join('');
      return `<div class="market-pane">
        <div class="market-summary">
          <span>货舱 <b>${used} / ${cap}</b><span class="ms-cargo-bar"><span class="ms-cargo-fill" style="width:${clamp(used / cap * 100, 0, 100)}%"></span></span></span>
          <span>持有商品 <b>${kinds}</b> 种</span>
          <span>自由舱位 <b>${e.cargoFree()}</b></span>
          <span>进行中合同 <b>${state.contracts.active.length} / 3</b></span>
          <span class="ms-tip">产地低买 · 热销地高卖 · 库存与价格会随交易浮动 · 「最佳销路」显示其他已解锁星域的出价</span>
        </div>
        <div class="market-table-wrap">
          <table class="market-table">
            <thead><tr><th>商品</th><th>行情</th><th class="r">本站买入</th><th class="r">本站卖出</th><th class="r">站内库存</th><th class="r">货舱持有</th><th>最佳销路</th><th class="r">交易</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
    },
    contractsHTML() {
      const e = this.engine, state = e.state;
      const makeCard = (c, active) => {
        const t = GOF.CONTRACT_TYPES[c.type] || { name: c.type, tag: '' };
        const qty = state.cargo[c.commodity] || 0;
        let progressLine = '';
        if (c.type === 'bounty') {
          const pct = clamp(c.progress / c.need * 100, 0, 100);
          progressLine = `<div class="cc-progress"><span>击落进度 ${c.progress} / ${c.need}</span><div class="cc-bar"><i style="width:${pct}%"></i></div></div>`;
        } else if (c.type === 'delivery') {
          progressLine = `<div class="cc-progress"><span>货舱持有 ${esc(GOF.COMMODITIES[c.commodity].name)} ${qty} / ${c.qty}${qty >= c.qty ? ' · 可交付' : ''}</span></div>`;
        } else {
          progressLine = `<div class="cc-progress"><span>已采购 ${esc(GOF.COMMODITIES[c.commodity].name)} ${Math.min(qty, c.qty)} / ${c.qty}</span></div>`;
        }
        const stationTxt = c.targetStationName ? `${c.targetSystemName} · ${c.targetStationName}` : c.targetSystemName;
        const foot = `<div class="cc-foot">
          <div class="cc-rewards"><span>◈ ${fmtNum(c.reward)} CR</span><span class="xp">+${c.xp} XP</span></div>
          ${active ? `<button class="btn-tiny danger" data-action="contract-abandon" data-id="${c.id}">放弃合同</button>` : `<button class="btn btn-small btn-primary" data-action="contract-accept" data-id="${c.id}">承接合同</button>`}
        </div>`;
        return `<article class="contract-card ${active ? 'active' : ''}">
          <div class="cc-head"><span class="cc-type ${c.type}">${t.name} · ${t.tag}</span><span class="cc-target">${esc(stationTxt)}</span></div>
          <div class="cc-title">${esc(c.title)}</div>
          <p class="cc-desc">${esc(c.desc)}</p>
          ${progressLine}
          ${foot}
        </article>`;
      };
      const active = state.contracts.active.length
        ? state.contracts.active.map((c) => makeCard(c, true)).join('')
        : `<div class="cc-empty">尚未承接合同。<br>在右侧选择一份合同，完成后在目标空间站停靠结算。</div>`;
      const avail = state.contracts.available.filter((c) => c.station === this.stationId);
      const availHtml = avail.length ? avail.map((c) => makeCard(c, false)).join('') : `<div class="cc-empty">合同板暂时没有新委托，停靠其他空间站或稍后再来看看。</div>`;
      return `<div class="st-pane contracts">
        <div class="pane-scroll">
          <div class="sec-title">进行中的合同 <small>ACTIVE · ${state.contracts.active.length} / 3</small></div>
          <div style="display:flex;flex-direction:column;gap:9px">${active}</div>
        </div>
        <div class="pane-scroll">
          <div class="sec-title">可接合同 <small>AVAILABLE · ${avail.length} 份</small></div>
          <div style="display:flex;flex-direction:column;gap:9px">${availHtml}</div>
        </div>
      </div>`;
    },
    crewHTML() {
      const e = this.engine, state = e.state;
      const list = Array.isArray(state.wingmen) ? state.wingmen : [];
      const max = GOF.WINGMEN_MAX || 2;
      const slots = [];
      for (let i = 0; i < max; i++) {
        const id = list[i];
        if (id) {
          const def = GOF.WINGMEN.find((w) => w.id === id);
          slots.push(`<article class="contract-card active wing-slot">
            <div class="cc-head"><span class="cc-type delivery">僚机席位 ${i + 1}</span><span class="cc-target">${esc(def ? def.role : '')}</span></div>
            <div class="cc-title">${esc(def ? def.name : id)} <span class="sc-en">${esc(def ? def.en : '')}</span></div>
            <p class="cc-desc">${esc(def ? def.desc : '')}</p>
            <div class="cc-progress"><span>火力 ${def ? def.dmg : '—'} / 发 · 射速 ${def ? (1 / def.fireCd).toFixed(1) : '—'} /s · 随行护航</span></div>
            <div class="cc-foot"><div class="cc-rewards"><span>已编入舰队</span></div><button class="btn-tiny danger" data-action="wingman-dismiss" data-idx="${i}">解雇</button></div>
          </article>`);
        } else {
          slots.push(`<article class="contract-card wing-slot empty">
            <div class="cc-head"><span class="cc-type resource">僚机席位 ${i + 1}</span><span class="cc-target">VACANT</span></div>
            <div class="cc-title">空置席位</div>
            <p class="cc-desc">在右侧选择一名佣兵签约。僚机会跟随你跃迁到任何星域并自动护航开火，不占用货舱。</p>
          </article>`);
        }
      }
      const hires = GOF.WINGMEN.map((w) => {
        const owned = list.filter((x) => x === w.id).length;
        const full = list.length >= max;
        const dup = w.id === 'wing_gunship' && owned >= 1;
        const canBuy = !full && !dup && state.credits >= w.price;
        const note = full ? '编队已满' : dup ? '该型号已编入' : state.credits < w.price ? `还差 ${fmtNum(w.price - state.credits)} CR` : '立即可用';
        return `<article class="contract-card">
          <div class="cc-head"><span class="cc-type ${w.id === 'wing_gunship' ? 'resource' : 'delivery'}">${esc(w.role)}</span><span class="cc-target">已拥有 ${owned}</span></div>
          <div class="cc-title">${esc(w.name)} <span class="sc-en">${esc(w.en)}</span></div>
          <p class="cc-desc">${esc(w.desc)}</p>
          <div class="cc-progress"><span>单发 ${w.dmg} · 射速 ${(1 / w.fireCd).toFixed(1)}/s · 弹速 ${w.boltSpeed}</span></div>
          <div class="cc-foot"><div class="cc-rewards"><span>◈ ${fmtNum(w.price)} CR</span></div><button class="btn btn-small ${canBuy ? 'btn-primary' : ''}" data-action="wingman-hire" data-id="${w.id}" ${canBuy ? '' : 'disabled'}>${full ? '编队已满' : dup ? '已拥有' : '雇佣'}</button></div>
          <div class="sc-note" style="text-align:right">${note}</div>
        </article>`;
      }).join('');
      return `<div class="st-pane contracts">
        <div class="pane-scroll">
          <div class="sec-title">当前僚机编队 <small>SQUADRON · ${list.length} / ${max}</small></div>
          <div style="display:flex;flex-direction:column;gap:9px">${slots.join('')}</div>
          <div class="cc-empty">僚机在战斗中会自动追击并攻击 1.5km 内的敌舰；在终章决战时还会与联邦联军并肩作战。</div>
        </div>
        <div class="pane-scroll">
          <div class="sec-title">可雇佣佣兵 <small>AVAILABLE · 不同型号可混编</small></div>
          <div style="display:flex;flex-direction:column;gap:9px">${hires}</div>
        </div>
      </div>`;
    },
    medalsHTML() {
      const e = this.engine, state = e.state;
      const owned = state.medals || [];
      const cards = GOF.MEDALS.map((m) => {
        const got = owned.includes(m.id);
        const prog = Math.min(e.medalProgress(m), m.goal);
        const pct = clamp(prog / m.goal * 100, 0, 100);
        return `<article class="medal-card ${got ? 'on' : ''}">
          <div class="medal-ico">${m.icon}</div>
          <div class="medal-info">
            <div class="medal-name">${esc(m.name)} <span class="sc-en">${esc(m.en)}</span></div>
            <div class="medal-desc">${esc(m.desc)}</div>
            <div class="medal-bar"><i style="width:${got ? 100 : pct}%"></i></div>
            <div class="medal-foot"><span>${got ? '已解锁' : `${fmtNum(prog)} / ${fmtNum(m.goal)}`}</span><span>◈ ${fmtNum(m.reward)}${m.xp ? ` · +${fmtNum(m.xp)} XP` : ''}</span></div>
          </div>
        </article>`;
      }).join('');
      return `<div class="st-pane medals" style="display:flex;flex-direction:column;min-height:0;gap:12px">
        <div class="market-summary">
          <span>已解锁勋章 <b>${owned.length} / ${GOF.MEDALS.length}</b></span>
          <span>累计击杀 <b>${fmtNum(state.stats.kills || 0)}</b></span>
          <span>累计交易 <b>${fmtNum(state.stats.trades || 0)}</b></span>
          <span>解锁星域 <b>${Object.keys(state.unlocked).filter((k) => state.unlocked[k]).length} / ${GOF.SYSTEM_ORDER.length}</b></span>
          <span class="ms-tip">达成条件时自动解锁并发放奖励，无需手动领取</span>
        </div>
        <div class="medal-grid">${cards}</div>
      </div>`;
    },
    onStationClick(ev) {
      const e = this.engine;
      const actEl = ev.target.closest('[data-action]');
      if (actEl) {
        const action = actEl.dataset.action, id = actEl.dataset.id;
        if (action === 'ship-use' || action === 'ship-buy') {
          const res = e.equipOrBuyShip(id);
          if (res.ok) { this.selectedShip = e.state.ship; }
          this.stationMsg(res.msg, res.ok ? 'ok' : 'error');
          if (!res.ok) GOF.audio.sfx('uiError');
          this.renderStation();
        } else if (action === 'weapon-equip' || action === 'weapon-buy') {
          const res = e.buyOrEquipWeapon(id);
          this.stationMsg(res.msg, res.ok ? 'ok' : 'error');
          if (!res.ok) GOF.audio.sfx('uiError');
          this.refreshWeaponSlots(true);
          this.renderStation();
        } else if (action === 'upgrade') {
          const res = e.buyUpgrade(id);
          this.stationMsg(res.msg, res.ok ? 'ok' : 'error');
          if (!res.ok) GOF.audio.sfx('uiError');
          this.renderStation();
        } else if (action === 'buy') {
          const res = e.buyCommodity(id, parseInt(actEl.dataset.qty, 10));
          if (res.ok) this.stationMsg(`买入「${GOF.COMMODITIES[id].name}」×${res.qty}  -${fmtNum(res.cost)} CR`, 'ok');
        } else if (action === 'sell') {
          const qty = actEl.dataset.qty === 'all' ? e.sellableQty(id) : parseInt(actEl.dataset.qty, 10);
          const res = e.sellCommodity(id, qty);
          if (res.ok) this.stationMsg(`卖出「${GOF.COMMODITIES[id].name}」×${res.qty}  +${fmtNum(res.gain)} CR`, 'ok');
        } else if (action === 'contract-accept') {
          const ok = e.acceptContract(id);
          if (ok) { this.stationMsg('合同已承接 · 目标信息已同步至任务面板', 'ok'); this.renderStation(); }
        } else if (action === 'wingman-hire') {
          const res = e.hireWingman(id);
          this.stationMsg(res.msg, res.ok ? 'ok' : 'error');
          if (!res.ok) GOF.audio.sfx('uiError');
          this.renderStation();
        } else if (action === 'wingman-dismiss') {
          const res = e.dismissWingman(parseInt(actEl.dataset.idx, 10));
          this.stationMsg(res.msg, res.ok ? 'ok' : 'error');
          if (!res.ok) GOF.audio.sfx('uiError');
          this.renderStation();
        } else if (action === 'repair-buy') {
          const res = e.buyRepairKit();
          this.stationMsg(res.msg, res.ok ? 'ok' : 'error');
          if (!res.ok) GOF.audio.sfx('uiError');
          this.renderStation();
        } else if (action === 'contract-abandon') {
          const c = e.state.contracts.active.find((x) => x.id === id); if (!c) return;
          this.confirm('放弃合同', `确定放弃「${c.title}」吗？\n${c.type === 'delivery' ? '已装载的合同货物将被卸下。' : '放弃后将无法获得奖励。'}`, '放弃合同', () => {
            e.abandonContract(id); this.stationMsg('已放弃合同', 'ok'); this.renderStation();
          });
        }
        return;
      }
      const card = ev.target.closest('[data-ship-card]');
      if (card) {
        this.selectedShip = card.dataset.shipCard;
        GOF.audio.sfx('uiTab');
        this.renderStation();
      }
    },
    drawShipPreview(dt, ts) {
      const cv = $('#ship-preview'); if (!cv || !this.stationId) return;
      const g = cv.getContext('2d'); const W = cv.width, H = cv.height; const t = ts / 1000;
      const sel = this.selectedShip || this.engine.state.ship;
      const ship = GOF.SHIPS[sel]; if (!ship) return;
      g.clearRect(0, 0, W, H);
      // backdrop
      const bg = g.createRadialGradient(W / 2, H * 0.54, 20, W / 2, H * 0.54, W * 0.62);
      bg.addColorStop(0, 'rgba(40,110,160,0.38)'); bg.addColorStop(0.55, 'rgba(10,28,50,0.35)'); bg.addColorStop(1, 'rgba(4,10,20,0)');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      // holo rings
      g.save(); g.translate(W / 2, H * 0.55);
      g.strokeStyle = 'rgba(95,232,255,0.16)'; g.lineWidth = 1.5;
      for (let i = 1; i <= 3; i++) { g.beginPath(); g.ellipse(0, 70, 90 * i, 24 * i, 0, 0, TAU); g.stroke(); }
      g.rotate(t * 0.25); g.strokeStyle = 'rgba(95,232,255,0.32)'; g.lineWidth = 2; g.setLineDash([18, 14]);
      g.beginPath(); g.arc(0, 0, 165, 0, TAU); g.stroke(); g.setLineDash([]);
      g.rotate(-t * 0.55); g.strokeStyle = 'rgba(255,200,110,0.2)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(0, 0, 182, 0.2, 1.4); g.stroke(); g.beginPath(); g.arc(0, 0, 182, 0.2 + PI, 1.4 + PI); g.stroke();
      g.restore();
      // ship
      const meta = GOF.art.SHIP_META[sel] || { hot: '#5fe8ff', exhaust: [[0, 92, 12]] };
      const bob = Math.sin(t * 1.4) * 7;
      const img = GOF.art.getShip(sel);
      const size = sel === 'eternal' || sel === 'aegis' ? 300 : sel === 'anvil' ? 280 : 262;
      g.save(); g.translate(W / 2, H * 0.53 + bob);
      // platform glow
      g.save(); g.globalCompositeOperation = 'lighter';
      const gl = GOF.art.getGlow(meta.hot); g.globalAlpha = 0.35;
      g.drawImage(gl, -190, -190, 380, 380); g.restore();
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const ex of (meta.exhaust || [])) {
        const exX = ex[0] * size / 256, exY = ex[1] * size / 256;
        const fl = 26 + 9 * Math.sin(t * 26 + ex[0]);
        const gl2 = GOF.art.getGlow(meta.hot);
        g.globalAlpha = 0.9; g.drawImage(gl2, exX - fl, exY - 4, fl * 2, fl * 2.6);
        g.globalAlpha = 0.85; g.drawImage(GOF.art.getGlow('#ffffff'), exX - fl * 0.45, exY - 4, fl * 0.9, fl * 1.4);
      }
      g.restore();
      g.rotate(-PI / 2 + Math.sin(t * 0.6) * 0.09);
      g.drawImage(img, -size / 2, -size / 2, size, size);
      g.restore();
      // floating particles
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 14; i++) {
        const sx = (i * 137.5) % W, sy = ((H - ((t * (18 + i % 5 * 7) + i * 53) % (H + 40))) + 20) % (H + 40) - 20;
        g.globalAlpha = 0.25 + 0.2 * Math.sin(t * 2 + i);
        g.fillStyle = i % 3 === 0 ? '#ffd47a' : '#7fe8ff';
        g.beginPath(); g.arc(sx, sy, 1.2 + (i % 3) * 0.7, 0, TAU); g.fill();
      }
      g.restore();
    },

    /* =====================================================================
     * MAP
     * =================================================================== */
    openMap() {
      const e = this.engine;
      if (!e || e.mode !== 'flight' || !e.player || e.player.dead) return;
      e.mode = 'map'; e.clearInputs();
      this.mapSelect = e.state.currentSystem;
      this.el.map.classList.remove('hidden');
      document.body.dataset.mode = 'map';
      this.setHudVisible(false);
      GOF.audio.sfx('uiTab');
      this.renderMap();
      this.blurFocus();
    },
    closeMap(silent) {
      if (this.el.map.classList.contains('hidden')) return;
      this.el.map.classList.add('hidden');
      if (this.engine.mode === 'map') { this.engine.mode = 'flight'; this.engine.clearInputs(); this.engine.afterArrive(); this.setHudVisible(true); }
      document.body.dataset.mode = this.engine.mode;
      if (!silent) GOF.audio.sfx('ui');
      this._hud = {};
      this.blurFocus();
    },
    tryJumpSelected() {
      const id = this.mapSelect, e = this.engine, st = e.state;
      if (!id || id === st.currentSystem) return;
      if (!st.unlocked[id]) { GOF.audio.sfx('uiError'); return; }
      this.jumpTo(id);
    },
    jumpTo(id) {
      const e = this.engine, st = e.state;
      if (!GOF.SYSTEMS[id] || !st.unlocked[id] || id === st.currentSystem) { GOF.audio.sfx('uiError'); return; }
      this.closeMap(true);
      e.startWarp(id, { fromMap: true });
    },
    renderMap() {
      const e = this.engine, state = e.state, cur = state.currentSystem;
      const sel = this.mapSelect || cur;
      $('#map-credits').textContent = fmtNum(state.credits);
      let s = '';
      // backdrop
      s += `<circle class="map-ring" cx="470" cy="340" r="150"/><circle class="map-ring" cx="470" cy="340" r="300"/><circle class="map-ring" cx="470" cy="340" r="460"/><circle class="map-ring" cx="470" cy="340" r="610"/>`;
      s += `<line class="map-grid" x1="0" y1="340" x2="1000" y2="340"/><line class="map-grid" x1="470" y1="0" x2="470" y2="680"/>`;
      s += `<path class="map-grid" d="M 60 60 L 940 60 L 940 620 L 60 620 Z"/>`;
      s += `<ellipse class="map-zone" cx="795" cy="360" rx="170" ry="230" transform="rotate(-14 795 360)"/>`;
      s += `<text x="884" y="148" text-anchor="end" font-size="10" letter-spacing="3" fill="rgba(255,120,140,0.55)" font-family="Bahnschrift, sans-serif">VOID TERRITORY // 虚空活动区</text>`;
      // lanes
      for (const [a, b] of GOF.LANES) {
        const sa = GOF.SYSTEMS[a], sb = GOF.SYSTEMS[b]; if (!sa || !sb) continue;
        const unA = state.unlocked[a], unB = state.unlocked[b];
        let cls = unA && unB ? 'lane open' : 'lane locked';
        if (sel !== cur && ((a === cur && b === sel) || (b === cur && a === sel)) && unA && unB) cls = 'lane route';
        s += `<line class="${cls}" x1="${sa.x}" y1="${sa.y}" x2="${sb.x}" y2="${sb.y}"/>`;
      }
      // nodes
      GOF.SYSTEM_ORDER.forEach((id, idx) => {
        const sys = GOF.SYSTEMS[id];
        const un = !!state.unlocked[id], isCur = id === cur, isSel = id === sel;
        const x = sys.x, y = sys.y;
        let g = `<g class="node ${isCur ? 'current' : ''} ${isSel ? 'selected' : ''} ${un ? '' : 'locked'}" data-sys="${id}" transform="translate(${x},${y})">`;
        if (isCur) g += `<circle class="n-pulse" r="16"/>`;
        if (isSel) g += `<circle class="n-sel" r="29"/>`;
        g += `<circle class="n-outer" r="${un ? 17 : 13}"/>`;
        g += `<circle class="n-core" r="${un ? 5 : 3.5}"/>`;
        if (un && sys.station) g += `<rect x="-3.5" y="-25" width="7" height="7" fill="#ffd47a" transform="rotate(45)"/>`;
        if (un && sys.enemyFaction === 'void') g += `<circle r="22" fill="none" stroke="rgba(255,106,213,0.45)" stroke-width="1.2" stroke-dasharray="3 4"/>`;
        if (!un) g += `<path d="M -5 1 v -4 a 5 5 0 0 1 10 0 v 4" fill="none" stroke="#7f93aa" stroke-width="1.8"/><rect x="-6" y="1" width="12" height="8" fill="#7f93aa"/>`;
        g += `</g>`;
        s += g;
        s += `<text class="sys-label ${un ? '' : 'locked'}" x="${x}" y="${y + 42}">${un ? esc(sys.name) : '未知星域'}</text>`;
        s += `<text class="sys-en" x="${x}" y="${y + 56}">${un ? esc(sys.en) : 'UNKNOWN'}</text>`;
        if (isCur) s += `<text class="sys-sub" x="${x}" y="${y + 72}">◈ 当前所在</text>`;
        else if (!un) s += `<text class="sys-sub warn" x="${x}" y="${y + 72}">未解锁</text>`;
        else if (sys.danger >= 4) s += `<text class="sys-sub warn" x="${x}" y="${y + 72}">高危星域</text>`;
      });
      this.el.mapSvg.innerHTML = s;
      this.renderMapSide(sel);
    },
    renderMapSide(sel) {
      const e = this.engine, state = e.state, cur = state.currentSystem;
      const sys = GOF.SYSTEMS[sel]; if (!sys) { this.el.mapSide.innerHTML = ''; return; }
      const un = !!state.unlocked[sel], isCur = sel === cur;
      const order = GOF.SYSTEM_ORDER.indexOf(sel) + 1;
      const info = e.getObjectiveInfo();
      let h = '';
      if (!un) {
        h += `<div class="ms-kicker">SECTOR 0${order} // LOCKED</div>`;
        h += `<h3>未知星域</h3>`;
        h += `<p class="ms-desc">这片星域的航路尚未开放，星图上只有一片被加密的坐标噪点。继续推进主线剧情即可解锁。</p>`;
        h += `<div class="ms-hint">🔒 ${esc(sys.unlockHint || '继续推进主线剧情后解锁')}</div>`;
        h += `<div class="ms-jump"><button class="btn" disabled>航路未解锁</button></div>`;
      } else {
        const dStars = '★'.repeat(sys.danger) + '☆'.repeat(Math.max(0, 5 - sys.danger));
        const station = sys.station;
        h += `<div class="ms-kicker">SECTOR 0${order} // ${esc(sys.en)}</div>`;
        h += `<h3>${esc(sys.name)} <small>${esc(sys.en)}</small></h3>`;
        h += `<div class="ms-meta"><span class="ms-chip">${esc(sys.faction)}</span><span class="ms-chip danger">危险 <b>${dStars}</b></span><span class="ms-chip">经济 <b>${esc(sys.economy || '—')}</b></span><span class="ms-chip ${station ? 'ok' : ''}">${station ? '空间站 · ' + esc(station.name) : '无空间站'}</span>${isCur ? '<span class="ms-chip ok">◈ 当前所在</span>' : ''}</div>`;
        h += `<p class="ms-desc">${esc(sys.desc)}</p>`;
        if (station) h += `<div class="ms-station"><b>${esc(station.name)} <span style="font-family:var(--mono);font-size:10px;color:var(--dim);letter-spacing:.14em">${esc(station.en)}</span></b>${esc(station.desc)}</div>`;
        if (sys.produce && sys.produce.length) {
          h += `<div class="ms-sec-t">本地特产 · 低价买入</div>`;
          for (const id of sys.produce) { const c = GOF.COMMODITIES[id]; if (c) h += `<div class="ms-commodity produce"><span>${esc(c.name)} · ${esc(c.cat)}</span><b>◈ ${Math.round(c.base * 0.62 * 1.04)} 买入</b></div>`; }
        }
        if (sys.demand && sys.demand.length) {
          h += `<div class="ms-sec-t">紧缺商品 · 高价卖出</div>`;
          for (const id of sys.demand) { const c = GOF.COMMODITIES[id]; if (c) h += `<div class="ms-commodity demand"><span>${esc(c.name)} · ${esc(c.cat)}</span><b>◈ ${Math.round(c.base * 1.5 * 0.94)} 卖出</b></div>`; }
        }
        if (sys.mine) h += `<div class="ms-sec-t">可开采资源</div><div class="ms-commodity produce"><span>主矿脉 · ${esc(GOF.COMMODITIES[sys.mine.common].name)}</span><b>稀有伴生 · ${esc(GOF.COMMODITIES[sys.mine.rare].name)}</b></div>`;
        if (sel === 'rift' && state.gameComplete) h += `<div class="ms-hint info">无尽试炼：连续波次敌军，每波奖励信用点与经验并恢复部分装甲；每 5 波出现一名首领。最佳纪录：第 ${state.riftBest} 波。</div>`;
        if (info.tone === 'story' && info.targetSysId === sel && !isCur) h += `<div class="ms-hint info">★ 当前主线目标位于此星域：${esc(info.label)}</div>`;
        if (isCur) {
          h += `<div class="ms-jump"><button class="btn" disabled>当前所在星域</button><div class="ms-hint info" style="margin-top:2px">${esc(info.hint || '自由航行中。')}</div></div>`;
        } else {
          h += `<div class="ms-jump"><button class="btn btn-primary" data-jump="${sel}">跃迁至此 →</button><div class="ms-hint info" style="margin-top:2px">曲率跃迁约需 2 秒。抵达后将在星域外缘重新编队，护盾与舰体状态保持不变。</div></div>`;
        }
      }
      this.el.mapSide.innerHTML = h;
    },

    /* =====================================================================
     * PAUSE / DEATH / ENDING
     * =================================================================== */
    openPause() {
      const e = this.engine;
      if (!e || e.mode !== 'flight') return;
      e.mode = 'pause'; e.clearInputs();
      this.renderPauseStats();
      this.syncAudioControls();
      this.el.pause.classList.remove('hidden');
      document.body.dataset.mode = 'pause';
      this.setHudVisible(false);
      GOF.audio.sfx('uiTab');
      this.blurFocus();
    },
    hidePause() { this.el.pause.classList.add('hidden'); },
    resumeFromPause() {
      this.hidePause();
      if (this.engine.mode === 'pause') this.engine.mode = 'flight';
      this.engine.clearInputs();
      this.setHudVisible(true);
      GOF.audio.resume();
      document.body.dataset.mode = 'flight';
      this.blurFocus();
    },
    renderPauseStats() {
      const e = this.engine, st = e.state, s = e.currentStory();
      const sys = e.system ? e.system.name : '—';
      const prog = s ? `${s.chapter.kicker} · ${s.chapter.title}` : (st.gameComplete ? '已通关 · 自由航行' : '自由航行');
      const cells = [
        ['当前星域', sys, 'cyan'], ['主线进度', prog, 'amber'],
        ['等级 / 称号', `Lv.${st.level} · ${e.rank()}`, ''], ['游戏时间', fmtTime(st.stats.playTime), ''],
        ['持有信用点', '◈ ' + fmtNum(st.credits), 'amber'], ['击落敌舰', fmtNum(st.stats.kills), ''],
        ['完成合同', st.stats.contracts, ''], ['拥有战舰', `${st.ownedShips.length} / ${GOF.SHIP_ORDER.length}`, 'cyan'],
        ['已获勋章', `${(st.medals || []).length} / ${GOF.MEDALS.length}`, 'amber'], ['僚机编队', `${(st.wingmen || []).length} / ${GOF.WINGMEN_MAX}`, ''],
      ];
      $('#pause-stats').innerHTML = cells.map((c) => `<div class="ps-cell"><span>${c[0]}</span><b class="${c[2]}">${esc(c[1])}</b></div>`).join('');
    },
    syncAudioControls() {
      const a = GOF.audio;
      const mv = $('#music-vol'), sv = $('#sfx-vol');
      if (mv) { mv.value = a.musicVol; $('#music-vol-val').textContent = Math.round(a.musicVol * 100) + '%'; }
      if (sv) { sv.value = a.sfxVol; $('#sfx-vol-val').textContent = Math.round(a.sfxVol * 100) + '%'; }
      const m = $('#pause-mute'); if (m) m.textContent = '静音：' + (a.muted ? '开' : '关');
    },
    showDeath(info) {
      const e = this.engine; info = info || e.deathInfo || {};
      const st = GOF.STATIONS[info.stationId] || GOF.STATIONS.dawn;
      const sys = GOF.SYSTEMS[st.system];
      $('#death-station').textContent = `${st.name} · ${sys ? sys.name : ''}`;
      $('#death-lost').textContent = `-${fmtNum(info.lost || Math.round(e.state.credits / 3))} CR`;
      this.setHudVisible(false);
      this.el.death.classList.remove('hidden');
      document.body.dataset.mode = 'death';
      this.blurFocus();
    },
    hideDeath() { this.el.death.classList.add('hidden'); this.setHudVisible(true); this._hud = {}; },
    showEnding(summary) {
      const s = summary || this.engine.endingSummary();
      const cells = [
        ['最终等级', `Lv.${s.level} · ${s.rank}`, 'amber'], ['累计收入', '◈ ' + fmtNum(s.creditsEarned), 'amber'],
        ['击落敌舰', fmtNum(s.kills), ''], ['完成合同', s.contracts, ''],
        ['跃迁次数', s.jumps, ''], ['航行时间', fmtTime(s.playTime), ''],
        ['拥有战舰', `${s.ships} / ${GOF.SHIP_ORDER.length}`, 'cyan'], ['收集武器', `${s.weapons} / ${GOF.WEAPON_ORDER.length}`, 'cyan'],
      ];
      $('#ending-stats').innerHTML = cells.map((c) => `<div class="ps-cell"><span>${c[0]}</span><b class="${c[2]}">${esc(c[1])}</b></div>`).join('');
      this.setHudVisible(false);
      this.el.ending.classList.remove('hidden');
      document.body.dataset.mode = 'ending';
      this.blurFocus();
    },
    continueAfterEnding() {
      const e = this.engine;
      this.el.ending.classList.add('hidden');
      e.mode = 'flight'; e.clearInputs();
      this.setHudVisible(true); this._hud = {}; this.refreshWeaponSlots(true);
      GOF.audio.setMode('calm');
      e.afterArrive();
      e.saveGame();
      document.body.dataset.mode = 'flight';
      e.feed('「虚空裂隙」已解锁：打开星图（Tab）即可前往挑战无尽试炼', 'reward', 7);
      e.banner({ kicker: 'FREE FLIGHT // 自由航行', title: '永夜终结', sub: '十二片星域重归和平 · 虚空裂隙等待新的挑战', tone: 'sector', duration: 2.8 });
      this.blurFocus();
    },

    /* =====================================================================
     * FEED / BANNER / HUD
     * =================================================================== */
    feed(text, kind, ttl) {
      const eng = this.engine;
      if (eng && eng.mode === 'station' && !['reward', 'warn', 'danger'].includes(kind)) return;
      const el = document.createElement('div');
      el.className = 'feed-item ' + (kind || 'info');
      el.innerHTML = `<span class="fi-mark">◆</span><span>${esc(text)}</span>`;
      this.el.feed.appendChild(el);
      this.feedItems.push(el);
      while (this.feedItems.length > MAX_FEED) { const old = this.feedItems.shift(); if (old && old.parentNode) old.parentNode.removeChild(old); }
      const ms = (ttl || 3.6) * 1000;
      setTimeout(() => { el.classList.add('out'); setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); this.feedItems = this.feedItems.filter((x) => x !== el); }, 320); }, ms);
    },
    banner(opts) {
      opts = opts || {};
      const b = this.el.banner;
      if (this.bannerTimer) { clearTimeout(this.bannerTimer); this.bannerTimer = null; }
      b.className = 'banner tone-' + (opts.tone || 'sector');
      $('#bn-kicker').textContent = opts.kicker || '';
      $('#bn-title').textContent = opts.title || '';
      $('#bn-sub').textContent = opts.sub || '';
      void b.offsetWidth;
      b.classList.add('show');
      this.bannerTimer = setTimeout(() => { b.classList.remove('show'); b.classList.add('hidden'); }, (opts.duration || 2.4) * 1000);
    },
    refreshWeaponSlots(force) {
      const e = this.engine; if (!e) return;
      const state = e.state;
      const owned = GOF.WEAPON_ORDER.filter((id) => state.weapons.includes(id));
      const key = owned.join(',') + '|' + state.weapon;
      if (!force && key === this._lastWeaponKey) return;
      this._lastWeaponKey = key;
      const slots = $('#wc-slots'); if (!slots) return;
      slots.innerHTML = owned.map((id, i) => `<button class="wslot ${state.weapon === id ? 'on' : ''}" data-slot="${i}"><span>${i + 1}</span>${esc(GOF.WEAPONS[id].name)}</button>`).join('');
      const def = GOF.WEAPONS[state.weapon];
      if (def) {
        const nameEl = $('#wc-name'); nameEl.textContent = def.name; nameEl.style.color = def.color || '';
        nameEl.style.textShadow = `0 0 12px ${def.color || '#ffd47a'}66`;
        $('#wc-en').textContent = def.en;
        $('#hud-weapon-mini').textContent = def.name;
      }
    },
    T(key, el, val) { if (!el) return; if (this._hud[key] !== val) { this._hud[key] = val; el.textContent = val; } },
    HTML(key, el, val) { if (!el) return; if (this._hud[key] !== val) { this._hud[key] = val; el.innerHTML = val; } },
    W(key, el, pct) { const v = pct.toFixed(1) + '%'; if (!el) return; if (this._hud[key] !== v) { this._hud[key] = v; el.style.width = v; } },
    C(key, el, cls) { if (!el) return; if (this._hud[key] !== cls) { this._hud[key] = cls; el.className = cls; } },

    updateHUD(dt, ts) {
      const e = this.engine, state = e.state, p = e.player, st = e.stats;
      if (!p || !st || !e.system) return;
      const t = ts / 1000;
      // pilot / xp
      this.T('lvB', $('#hud-rank-badge'), String(state.level));
      this.T('lv', $('#hud-rank'), 'LV.' + state.level);
      this.T('rn', $('#hud-rankname'), e.rank());
      const need = e.xpNeed();
      this.W('xp', $('#hud-xp-fill'), clamp(state.xp / need * 100, 0, 100));
      this.T('xpt', $('#hud-xp-text'), `${fmtNum(state.xp)} / ${fmtNum(need)} XP`);
      const shipDef = GOF.SHIPS[state.ship] || GOF.SHIPS.phoenix;
      this.T('shipLine', $('#hud-ship-line'), `凯尔·沃克 · ${shipDef.name}`);
      this.T('cr', $('#hud-credits'), fmtNum(state.credits));
      // vitals
      const sh = Math.max(0, Math.ceil(p.shield)), hu = Math.max(0, Math.ceil(p.hull));
      this.T('sht', $('#hud-shield-text'), `${sh} / ${st.maxShield}`);
      this.W('shw', $('#hud-shield-fill'), clamp(p.shield / st.maxShield * 100, 0, 100));
      this.C('shc', $('#hud-shield-fill'), 'bar-fill' + (p.shield / st.maxShield < 0.25 ? ' low' : ''));
      this.T('hut', $('#hud-hull-text'), `${hu} / ${st.maxHull}`);
      this.W('huw', $('#hud-hull-fill'), clamp(p.hull / st.maxHull * 100, 0, 100));
      this.C('huc', $('#hud-hull-fill'), 'bar-fill' + (p.hull / st.maxHull < 0.3 ? ' low' : ''));
      // sector
      const sys = e.system;
      this.T('sys', $('#hud-system'), sys.name); this.T('syse', $('#hud-system-en'), sys.en);
      this.T('dng', $('#hud-danger'), '★'.repeat(sys.danger) + '☆'.repeat(Math.max(0, 5 - sys.danger)));
      this.T('fac', $('#hud-faction'), sys.faction);
      // objective
      const info = e.getObjectiveInfo();
      this.C('objc', $('#obj-card'), 'objective-card panel-cut tone-' + (info.tone || 'story'));
      this.T('objk', $('#obj-kicker'), info.kicker);
      this.T('objl', $('#obj-label'), info.label);
      this.T('objp', $('#obj-progress'), info.progress || '');
      this.T('objh', $('#obj-hint'), info.hint || '');
      // boss
      let boss = null;
      for (const en of e.entities.enemies) if (en.boss && !en.dead) { boss = en; break; }
      const bossBar = $('#boss-bar');
      if (boss) {
        this.C('bbar', bossBar, 'boss-bar panel-cut');
        this.T('bk', $('#boss-kicker'), 'WARNING // 高危目标 · ' + (boss.def.title || 'BOSS'));
        this.T('bn', $('#boss-name'), boss.name);
        this.T('bt', $('#boss-title'), boss.def.title || '');
        const tot = Math.ceil(Math.max(0, boss.hp)) + Math.ceil(Math.max(0, boss.shield));
        this.T('bh', $('#boss-hp-text'), `${fmtNum(tot)} / ${fmtNum(boss.maxHp + boss.maxShield)}`);
        this.W('bsf', $('#boss-shield-fill'), boss.maxShield > 0 ? clamp(boss.shield / boss.maxShield * 100, 0, 100) : 0);
        this.W('bhf', $('#boss-hp-fill'), clamp(boss.hp / boss.maxHp * 100, 0, 100));
        const totalPh = (boss.def.phases ? boss.def.phases.length : 0) + 1;
        let ph = ''; for (let i = 0; i < totalPh; i++) ph += `<i class="${i <= boss.bossState.phase ? 'on' : ''}"></i>`;
        this.HTML('bp', $('#boss-phases'), ph);
      } else {
        this.C('bbar', bossBar, 'boss-bar panel-cut hidden');
      }
      // weapon console
      const def = GOF.WEAPONS[state.weapon];
      this.refreshWeaponSlots(false);
      const heat = Math.round(e.heat);
      this.T('wct', $('#wc-heat-text'), `热量 ${heat}%` + (e.overheated ? ' · 过热冷却' : ''));
      this.C('wctc', $('#wc-heat-text'), 'wc-heat-text' + (e.overheated || heat > 80 ? ' hot' : ''));
      this.W('wcf', $('#wc-heat-fill'), clamp(e.heat, 0, 100));
      // skills
      const pulseEl = $('#sk-pulse'), pulseCd = $('#pulse-cd');
      if (e.pulseCd > 0) {
        this.C('skp', pulseEl, 'skill panel-cut cooling');
        this.T('pcd', pulseCd, e.pulseCd.toFixed(1) + 's');
        const pct = clamp((1 - e.pulseCd / 9) * 100, 0, 100) + '%';
        if (this._hud.pcdw !== pct) { this._hud.pcdw = pct; pulseEl.style.setProperty('--cd', pct); }
      } else {
        this.C('skp', pulseEl, 'skill panel-cut');
        this.T('pcd', pulseCd, '就绪');
      }
      this.W('bst', $('#boost-fill'), clamp(e.boostEnergy, 0, 100));
      this.T('bstp', $('#boost-pct'), Math.round(e.boostEnergy) + '%');
      const dodgeEl = $('#sk-dodge'), dodgeCd = $('#dodge-cd');
      if (dodgeEl) {
        if ((e.dodgeCd || 0) > 0) {
          this.C('skd', dodgeEl, 'skill panel-cut cooling');
          this.T('dcd', dodgeCd, e.dodgeCd.toFixed(1) + 's');
          const dpct = clamp((1 - e.dodgeCd / 0.95) * 100, 0, 100) + '%';
          if (this._hud.dcdw !== dpct) { this._hud.dcdw = dpct; dodgeEl.style.setProperty('--cd', dpct); }
        } else if (e.boostEnergy < 20) {
          this.C('skd', dodgeEl, 'skill panel-cut cooling');
          this.T('dcd', dodgeCd, '能量不足');
        } else {
          this.C('skd', dodgeEl, 'skill panel-cut');
          this.T('dcd', dodgeCd, '就绪');
        }
      }
      this.T('msl', $('#missile-count'), '×' + state.missiles);
      this.C('skm', $('#sk-missile'), 'skill panel-cut' + (state.missiles <= 0 ? ' cooling' : ''));
      const rk = state.repairKits || 0;
      this.T('rkc', $('#repair-count'), '×' + rk);
      this.C('skr', $('#sk-repair'), 'skill panel-cut' + (rk <= 0 ? ' cooling' : ''));
      // cargo / speed
      this.T('cg', $('#hud-cargo'), `${e.cargoUsed()} / ${st.cargo}`);
      this.T('wg', $('#hud-wingmen'), `僚机 ${(state.wingmen || []).length}/${GOF.WINGMEN_MAX}`);
      this.T('spd', $('#hud-speed'), String(Math.round(Math.hypot(p.vel.x, p.vel.y))));
      // combo
      const comboEl = $('#combo');
      if (e.combo.n >= 2 && e.combo.t > 0) {
        this.C('cmb', comboEl, 'combo');
        this.T('cmbn', $('#combo-n'), '×' + e.combo.n);
        this.W('cmbf', $('#combo-fill'), clamp(e.combo.t / 3.2 * 100, 0, 100));
      } else this.C('cmb', comboEl, 'combo hidden');
      // prompt
      let prompt = '';
      if (e.mode === 'flight' && !p.dead) {
        const s = e.currentStory();
        if (s && s.step.type === 'interact' && s.step.system === sys.id && e.stepRt.marker && e.stepRt.marker.active) {
          const m = e.stepRt.marker, d = Math.hypot(p.pos.x - m.x, p.pos.y - m.y);
          if (d < 220) prompt = s.step.marker.prompt || '互动';
        }
        if (!prompt && e.station) {
          const d = Math.hypot(p.pos.x - e.station.x, p.pos.y - e.station.y);
          if (d < 360) prompt = `停靠 ${e.station.name}`;
        }
      }
      this.C('prm', this.el.prompt, 'prompt' + (prompt ? '' : ' hidden'));
      if (prompt) this.T('prmt', $('#prompt-text'), prompt);
      // radar
      const contacts = e.entities.enemies.reduce((n, en) => n + (en.dead ? 0 : 1), 0);
      this.T('rc', $('#radar-contacts'), `${contacts} 接触`);
      this._radarTick++;
      if (this._radarTick % 2 === 0) this.drawRadar();
    },
    /* =====================================================================
     * HUD FX LAYER — reticle bloom, hit markers, damage arcs, vignettes
     * =================================================================== */
    drawHudFx(dt, ts) {
      const cv = this.fxCanvas || (this.fxCanvas = $('#hudfx'));
      if (!cv) return;
      const W = window.innerWidth, H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cv.width !== Math.floor(W * dpr) || cv.height !== Math.floor(H * dpr)) { cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr); }
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const e = this.engine;
      if (!e || e.mode !== 'flight' || !this.hudVisible || !e.player) return;
      const p = e.player, t = ts / 1000, cx = W / 2, cy = H / 2;
      const R = Math.hypot(W, H) / 2;
      const TAU = Math.PI * 2, PI = Math.PI;
      const ratio = p.dead ? 0 : p.hull / Math.max(1, e.stats.maxHull);
      const speedK = clamp(Math.hypot(p.vel.x || 0, p.vel.y || 0) / 420, 0, 1.4);
      const boost = clamp(e.boostVis || 0, 0, 1);

      const vignette = (rgb, alpha, inner) => {
        if (alpha <= 0.004) return;
        const gr = g.createRadialGradient(cx, cy, R * inner, cx, cy, R * 1.05);
        gr.addColorStop(0, `rgba(${rgb},0)`);
        gr.addColorStop(0.65, `rgba(${rgb},${(alpha * 0.45).toFixed(3)})`);
        gr.addColorStop(1, `rgba(${rgb},${alpha.toFixed(3)})`);
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      };
      // speed / boost edge glow + radial speed streaks
      const fast = Math.max(boost, Math.max(0, speedK - 0.35) / 0.65);
      if (fast > 0.02) {
        vignette('110,215,255', fast * 0.17, 0.55);
        g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
        const n = 30;
        for (let i = 0; i < n; i++) {
          const a = i * 2.39996 + Math.sin(i * 7.3) * 0.15;
          const jitter = 0.5 + 0.5 * Math.sin(t * 9 + i * 3.7);
          const ph = ((t * (1.6 + (i % 5) * 0.28) + i * 0.37) % 1);
          const r0 = R * (0.38 + ph * 0.42);
          const len = R * (0.05 + 0.10 * fast) * (0.6 + jitter * 0.7);
          const ca = Math.cos(a), sa = Math.sin(a);
          g.strokeStyle = `rgba(190,238,255,${(0.04 + 0.26 * fast) * (1 - ph) * (0.5 + jitter * 0.5)})`;
          g.lineWidth = 1 + fast * 1.2;
          g.beginPath(); g.moveTo(cx + ca * r0, cy + sa * r0); g.lineTo(cx + ca * (r0 + len), cy + sa * (r0 + len)); g.stroke();
        }
        g.restore();
      }
      // slow-mo letterbox
      const barT = e.slowmoT > 0 ? Math.min(1, e.slowmoT * 5) : 0;
      this._fxBar += (barT - this._fxBar) * Math.min(1, dt * 16);
      if (this._fxBar > 0.01) {
        const bh = this._fxBar * H * 0.062;
        g.fillStyle = '#02050c'; g.fillRect(0, 0, W, bh); g.fillRect(0, H - bh, W, bh);
        g.fillStyle = 'rgba(255,212,122,0.55)'; g.fillRect(0, bh, W, 1); g.fillRect(0, H - bh - 1, W, 1);
      }
      // damage / shield / kill failure vignettes
      vignette('255,52,40', clamp(e.damageFlash || 0, 0, 1) * 0.6, 0.42);
      vignette('120,225,255', clamp(e.shieldFlash || 0, 0, 1) * 0.42, 0.46);
      vignette('255,236,196', clamp((e.killFlash || 0) * 0.5, 0, 0.6), 0.3);
      if (!p.dead && ratio < 0.3) {
        const pulse = 0.5 + 0.5 * Math.sin(t * (ratio < 0.15 ? 11 : 6));
        vignette('255,38,30', (0.10 + 0.20 * pulse) * (1 - ratio / 0.3), 0.5);
        g.save();
        g.globalAlpha = 0.45 + 0.5 * pulse;
        g.font = '700 13px "Segoe UI", "Microsoft YaHei", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = '#ff8a70'; g.shadowColor = '#ff3c28'; g.shadowBlur = 14;
        g.fillText('⚠ 警告 // 装甲临界', cx, H * 0.27);
        g.restore();
      }

      if (p.dead) return;
      const is3d = document.body.dataset.renderer === '3d';
      const m = e.mouse, mx = is3d ? cx : m.x, my = is3d ? cy : m.y;
      if (is3d) { g.save(); g.strokeStyle = 'rgba(150,200,235,0.3)'; g.lineWidth = 1; g.setLineDash([3, 5]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(m.x, m.y); g.stroke(); g.setLineDash([]); g.strokeStyle = 'rgba(170,215,245,0.6)'; g.lineWidth = 1.3; g.beginPath(); g.arc(m.x, m.y, 9, 0, TAU); g.stroke(); g.fillStyle = 'rgba(190,230,255,0.8)'; g.beginPath(); g.arc(m.x, m.y, 2.4, 0, TAU); g.fill(); g.restore(); }
      const hm = e.hitMarker || 0, hc = !!e.hitMarkerCrit;
      const heat = clamp(e.heat || 0, 0, 100);
      const bloom = 9 + (e.aimBloom || 0) * 17 + (e.pulseRecoil || 0) * 16 + (e.overheated ? 8 : 0) + boost * 3;

      // --- custom reticle at cursor ---
      g.save();
      g.strokeStyle = 'rgba(130,215,255,0.22)'; g.lineWidth = 1; g.setLineDash([2, 7]); g.lineDashOffset = -t * 26;
      g.beginPath(); g.arc(mx, my, bloom + 19, 0, TAU); g.stroke();
      g.setLineDash([]);
      // heat arc
      if (heat > 1) {
        g.strokeStyle = e.overheated ? 'rgba(255,120,82,0.95)' : `rgba(${Math.round(120 + heat * 1.2)},${Math.round(225 - heat * 1.1)},${Math.round(255 - heat * 1.6)},0.85)`;
        g.lineWidth = 2.2; g.lineCap = 'round';
        g.beginPath(); g.arc(mx, my, bloom + 11, -PI / 2, -PI / 2 + TAU * (heat / 100)); g.stroke();
      }
      // 4 ticks + center dot
      const hcol = hm > 0 ? (hc ? '#ffd66b' : '#ffffff') : (e.overheated ? '#ff8c66' : 'rgba(150,234,255,0.95)');
      const gap = bloom + (hm > 0 ? (hm / 0.16) * 5 : 0);
      g.strokeStyle = hcol; g.fillStyle = hcol; g.lineCap = 'round';
      g.shadowColor = hcol; g.shadowBlur = 7 + (hm > 0 ? 10 : 0);
      g.lineWidth = 1.9;
      for (let k = 0; k < 4; k++) {
        const a = k * PI / 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.beginPath(); g.moveTo(mx + ca * gap, my + sa * gap); g.lineTo(mx + ca * (gap + 8), my + sa * (gap + 8)); g.stroke();
      }
      g.beginPath(); g.arc(mx, my, 1.7, 0, TAU); g.fill();
      g.restore();
      if (e.overheated) {
        g.save(); g.font = '600 11px "Segoe UI", "Microsoft YaHei", sans-serif'; g.textAlign = 'center';
        g.fillStyle = 'rgba(255,140,100,0.9)'; g.fillText('过热冷却', mx, my + gap + 26); g.restore();
      }
      // --- hit marker ---
      if (hm > 0) {
        const k = clamp(hm / 0.16, 0, 1);
        const r0 = 6 + (1 - k) * 8, len = 7 + (hc ? 4 : 0);
        g.save(); g.strokeStyle = hc ? '#ffd66b' : '#ffffff'; g.shadowColor = hc ? '#ffb347' : '#9fe8ff'; g.shadowBlur = 12;
        g.lineWidth = 2.3; g.lineCap = 'round';
        for (let i = 0; i < 4; i++) {
          const a = PI / 4 + i * PI / 2, ca = Math.cos(a), sa = Math.sin(a);
          g.beginPath(); g.moveTo(mx + ca * r0, my + sa * r0); g.lineTo(mx + ca * (r0 + len), my + sa * (r0 + len)); g.stroke();
        }
        if (hc) { g.globalAlpha = k * 0.75; g.lineWidth = 1.4; g.beginPath(); g.arc(mx, my, 20 + (1 - k) * 16, 0, TAU); g.stroke(); }
        g.restore();
      }
      // --- kill confirm burst ---
      const kf = e.killFlash || 0;
      if (kf > 0.02) {
        const k = 1 - clamp(kf, 0, 1);
        g.save(); g.strokeStyle = 'rgba(255,217,138,' + (kf * 0.8).toFixed(3) + ')'; g.shadowColor = '#ffcf70'; g.shadowBlur = 14; g.lineWidth = 2;
        g.beginPath(); g.arc(mx, my, 18 + k * 46, 0, TAU); g.stroke();
        g.globalAlpha = kf * 0.7; g.lineWidth = 1.2;
        g.beginPath(); g.arc(mx, my, 10 + Math.max(0, k - 0.18) * 64, 0, TAU); g.stroke();
        g.globalAlpha = Math.min(1, kf * 2.2); g.font = '700 13px "Segoe UI", "Microsoft YaHei", sans-serif'; g.textAlign = 'center';
        g.fillStyle = '#ffe2a6'; g.shadowBlur = 10; g.fillText('击 毁', mx, my - 40 - k * 14);
        g.restore();
      }
      // --- incoming damage direction arc ---
      if ((e.hitDirT || 0) > 0 && e.hitDir != null) {
        const al = clamp(e.hitDirT / 0.75, 0, 1);
        const a = Math.atan2(-Math.sin(e.hitDir), Math.cos(e.hitDir));
        const rad = Math.min(W, H) * 0.215;
        g.save(); g.strokeStyle = `rgba(255,78,62,${(al * 0.92).toFixed(3)})`; g.shadowColor = '#ff3a2a'; g.shadowBlur = 16; g.lineCap = 'round';
        g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, rad, a - 0.34, a + 0.34); g.stroke();
        g.globalAlpha = al * 0.45; g.lineWidth = 2;
        g.beginPath(); g.arc(cx, cy, rad - 9, a - 0.24, a + 0.24); g.stroke();
        // inward arrow
        g.globalAlpha = al * 0.9; g.fillStyle = '#ff6a54';
        const rr = rad - 22, ax = cx + Math.cos(a) * rr, ay = cy + Math.sin(a) * rr;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (rr - 9), cy + Math.sin(a) * (rr - 9));
        g.lineTo(cx + Math.cos(a + 0.09) * (rr + 4), cy + Math.sin(a + 0.09) * (rr + 4));
        g.lineTo(cx + Math.cos(a - 0.09) * (rr + 4), cy + Math.sin(a - 0.09) * (rr + 4));
        g.closePath(); g.fill();
        g.restore();
      }
      // --- lock chevron around reticle pointing at current target ---
      const tg = e.target;
      if (tg && !tg.dead && tg.pos) {
        const dx = tg.pos.x - p.pos.x, dy = tg.pos.y - p.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 20) {
          const pa = p.angle;
          const fwd = dx * Math.cos(pa) + dy * Math.sin(pa);
          const rgt = -dx * Math.sin(pa) + dy * Math.cos(pa);
          const a = Math.atan2(-fwd, rgt);
          const rad = Math.max(74, bloom + 36);
          const locked = e.missileCd <= 0; // ready to fire = warm
          const col = tg.boss || tg.elite ? '#ffb35c' : '#ff8a64';
          g.save(); g.translate(mx + Math.cos(a) * rad, my + Math.sin(a) * rad); g.rotate(a);
          g.fillStyle = col; g.globalAlpha = 0.9; g.shadowColor = col; g.shadowBlur = 8;
          g.beginPath(); g.moveTo(7, 0); g.lineTo(-4, -5); g.lineTo(-1, 0); g.lineTo(-4, 5); g.closePath(); g.fill();
          g.restore();
          g.save(); g.font = '600 10.5px "Segoe UI", "Microsoft YaHei", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillStyle = 'rgba(255,200,160,0.8)'; g.fillText(Math.round(dist) + 'm', mx + Math.cos(a) * (rad + 15), my + Math.sin(a) * (rad + 15));
          g.restore();
        }
      }
    },
    drawRadar() {
      const cv = $('#radar'); if (!cv) return;
      const g = cv.getContext('2d'), W = cv.width, H = cv.height, c = W / 2, R = W / 2 - 8;
      const e = this.engine, p = e.player, t = performance.now() / 1000;
      const range = 2000, k = R / range;
      g.clearRect(0, 0, W, H);
      g.save();
      g.beginPath(); g.arc(c, c, R, 0, TAU); g.clip();
      g.fillStyle = 'rgba(8, 20, 36, 0.35)'; g.fillRect(0, 0, W, H);
      // rings & cross
      g.strokeStyle = 'rgba(95,232,255,0.14)'; g.lineWidth = 1;
      for (let i = 1; i <= 3; i++) { g.beginPath(); g.arc(c, c, R * i / 3, 0, TAU); g.stroke(); }
      g.beginPath(); g.moveTo(c - R, c); g.lineTo(c + R, c); g.moveTo(c, c - R); g.lineTo(c, c + R); g.stroke();
      const px = p.pos.x, py = p.pos.y;
      const plot = (x, y) => [c + (x - px) * k, c + (y - py) * k];
      // asteroids (faint)
      g.fillStyle = 'rgba(160,180,200,0.22)';
      for (const a of e.asteroids) {
        if (!a.alive) continue;
        const [x, y] = plot(a.x, a.y); if ((x - c) * (x - c) + (y - c) * (y - c) > R * R) continue;
        g.fillRect(x - 1, y - 1, 2, 2);
      }
      // pickups
      g.fillStyle = 'rgba(255,212,122,0.75)';
      for (const pk of e.entities.pickups) {
        if (pk.dead) continue;
        const [x, y] = plot(pk.x, pk.y); if ((x - c) * (x - c) + (y - c) * (y - c) > R * R) continue;
        g.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
      // station
      if (e.station) {
        let [x, y] = plot(e.station.x, e.station.y);
        const dx = x - c, dy = y - c, dl = Math.hypot(dx, dy);
        if (dl > R - 7) { x = c + dx / dl * (R - 7); y = c + dy / dl * (R - 7); }
        g.save(); g.translate(x, y); g.rotate(PI / 4);
        g.strokeStyle = '#5fe8ff'; g.lineWidth = 1.6; g.strokeRect(-4.5, -4.5, 9, 9);
        g.restore();
        g.strokeStyle = 'rgba(95,232,255,0.35)'; g.beginPath(); g.arc(x, y, 8 + Math.sin(t * 3) * 1.5, 0, TAU); g.stroke();
      }
      // story marker
      if (e.stepRt && e.stepRt.marker && e.stepRt.marker.active) {
        let [x, y] = plot(e.stepRt.marker.x, e.stepRt.marker.y);
        const dx = x - c, dy = y - c, dl = Math.hypot(dx, dy);
        if (dl > R - 7) { x = c + dx / dl * (R - 7); y = c + dy / dl * (R - 7); }
        g.save(); g.translate(x, y); g.rotate(t * 0.8); g.strokeStyle = '#c08cff'; g.lineWidth = 1.8; g.strokeRect(-4.5, -4.5, 9, 9); g.restore();
      }
      // npcs
      g.fillStyle = 'rgba(127,182,255,0.75)';
      for (const n of e.npcs) { const [x, y] = plot(n.pos.x, n.pos.y); if ((x - c) * (x - c) + (y - c) * (y - c) > R * R) continue; g.beginPath(); g.arc(x, y, 1.8, 0, TAU); g.fill(); }
      // allies
      g.fillStyle = '#6effb0';
      for (const a of e.allies) { const [x, y] = plot(a.pos.x, a.pos.y); if ((x - c) * (x - c) + (y - c) * (y - c) > R * R) continue; g.beginPath(); g.arc(x, y, 2.4, 0, TAU); g.fill(); }
      // enemies
      for (const en of e.entities.enemies) {
        if (en.dead) continue;
        let [x, y] = plot(en.pos.x, en.pos.y);
        const dx = x - c, dy = y - c, dl = Math.hypot(dx, dy);
        if (dl > R - 6) { if (!en.boss) continue; x = c + dx / dl * (R - 6); y = c + dy / dl * (R - 6); }
        if (en.boss) {
          g.fillStyle = '#ff4d6d'; g.strokeStyle = '#ff8096'; g.lineWidth = 1.6;
          g.beginPath(); g.arc(x, y, 5 + Math.sin(t * 6) * 1.2, 0, TAU); g.fill();
          g.beginPath(); g.arc(x, y, 11 + Math.sin(t * 4) * 2, 0, TAU); g.stroke();
        } else {
          const isT = en === e.target;
          g.fillStyle = isT ? '#ffd47a' : (en.source === 'contract' ? '#ff9d4d' : '#ff5a6a');
          g.beginPath(); g.arc(x, y, isT ? 3.4 : 2.6, 0, TAU); g.fill();
          if (en.source === 'story' || en.source === 'rift') { g.strokeStyle = 'rgba(255,120,140,0.55)'; g.lineWidth = 1; g.strokeRect(x - 4.5, y - 4.5, 9, 9); }
        }
      }
      // sweep
      g.save(); g.translate(c, c); g.rotate(t * 1.3);
      const grad = g.createConicGradient ? g.createConicGradient(0, 0, 0) : null;
      if (grad) { grad.addColorStop(0, 'rgba(95,232,255,0.0)'); grad.addColorStop(0.82, 'rgba(95,232,255,0.0)'); grad.addColorStop(0.97, 'rgba(95,232,255,0.16)'); grad.addColorStop(1, 'rgba(95,232,255,0)'); g.fillStyle = grad; }
      else g.fillStyle = 'rgba(95,232,255,0.06)';
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, 0, TAU); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(95,232,255,0.35)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(R, 0); g.stroke();
      g.restore();
      // player arrow
      g.save(); g.translate(c, c); g.rotate(p.angle + PI / 2);
      g.fillStyle = '#ffffff'; g.strokeStyle = '#5fe8ff'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.stroke();
      g.restore();
      g.restore();
      // outer ring
      g.strokeStyle = 'rgba(95,232,255,0.4)'; g.lineWidth = 1.5; g.beginPath(); g.arc(c, c, R, 0, TAU); g.stroke();
    },

    /* =====================================================================
     * PER-FRAME TICK
     * =================================================================== */
    tick(dt, ts) {
      const e = this.engine; if (!e) return;
      if (document.body.dataset.mode !== e.mode) document.body.dataset.mode = e.mode;
      if (this.stationId && this.stationTab === 'dockyard') {
        if (!this.el.station.classList.contains('hidden')) this.drawShipPreview(dt, ts);
      }
      if (this.hudVisible && e.system && e.player) this.updateHUD(dt, ts);
      this.drawHudFx(dt, ts);
    },
  };

  GOF.UI = UI;
})();
