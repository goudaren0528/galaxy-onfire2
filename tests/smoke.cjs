/* End-to-end smoke test for Galaxy on Fire 2: Reforged.
 * Runs a real Chromium session through title -> new game -> flight -> combat ->
 * map warp -> station services -> contracts -> full story -> ending -> rift.
 * Usage: node tools/serve.mjs 8123 & node tests/smoke.cjs
 */
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); } catch (e) { console.error('Playwright is required for this script: npm i -D playwright  (or set PLAYWRIGHT_PATH / CHROME_PATH)'); process.exit(1); }
const path = require('path');

const URL = process.env.GOF_URL || 'http://127.0.0.1:8123/';
const shots = path.join(__dirname, '..', 'screenshots');

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));

  const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };
  const state = () => page.evaluate(() => {
    const g = window.__GOF__.engine;
    const s = g.currentStory();
    return {
      mode: g.mode, system: g.system && g.system.id, chapter: g.state.chapter, step: g.state.step,
      stepRef: s ? s.ref : null, stepType: s ? s.step.type : null,
      credits: g.state.credits, level: g.state.level, kills: g.state.stats.kills, jumps: g.state.stats.jumps,
      enemies: g.entities.enemies.filter((e) => !e.dead).length, dialogueOpen: !document.getElementById('dialogue').classList.contains('hidden'),
      gameComplete: g.state.gameComplete, unlocked: Object.keys(g.state.unlocked).filter((k) => g.state.unlocked[k]),
    };
  });
  const clearDialogue = async () => {
    for (let i = 0; i < 40; i++) {
      const open = await page.evaluate(() => !document.getElementById('dialogue').classList.contains('hidden'));
      if (!open) return;
      await page.keyboard.press('Space');
      await page.waitForTimeout(70);
      // first Space finishes typewriter, then advance
      const still = await page.evaluate(() => !document.getElementById('dialogue').classList.contains('hidden'));
      if (still) { await page.keyboard.press('Space'); await page.waitForTimeout(70); }
    }
  };
  const waitMode = async (mode, timeout = 6000) => {
    await page.waitForFunction((m) => window.__GOF__.engine.mode === m, mode, { timeout });
  };

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  assert((await state()).mode === 'title', 'starts on title');
  const glInfo = await page.evaluate(() => {
    const glc = document.getElementById('gl');
    const gl = glc.getContext('webgl2');
    return {
      mode: window.__GOF__.GOF.renderMode,
      glCanvas: !!glc && glc.width > 0 && glc.height > 0,
      webgl2: !!gl,
      stats: window.__GOF__.GOF.glStats ? { frames: window.__GOF__.GOF.glStats.frames, calls: window.__GOF__.GOF.glStats.calls } : null,
    };
  });
  assert(glInfo.mode === '3d', 'WebGL 3D renderer active');
  assert(glInfo.glCanvas && glInfo.webgl2, 'WebGL2 canvas exists');
  await page.waitForTimeout(200);
  const glFrames = await page.evaluate(() => ({ frames: window.__GOF__.GOF.glStats.frames, calls: window.__GOF__.GOF.glStats.calls }));
  assert(glFrames.frames > 0 && glFrames.calls > 0, '3D renderer draws frames');
  const postInfo = await page.evaluate(() => { const q = window.__GOF__.GOF.R3.post, a = window.__GOF__.GOF.audio; return { ok: !!q.ok, hdr: !!q.hdr, samples: q.samples || 0, scene: !!q.scene, eng: typeof a.startEngine === 'function' && typeof a.setEngine === 'function' && typeof a.stopEngine === 'function' }; });
  assert(postInfo.ok && postInfo.hdr && postInfo.samples >= 2, 'post pipeline: HDR scene target + MSAA: ' + JSON.stringify(postInfo));
  assert(postInfo.eng, 'engine loop audio API present');
  const models = await page.evaluate(() => {
    const GOF = window.__GOF__.GOF, M = GOF.R3Models, missing = [];
    for (const s of GOF.SHIP_ORDER) if (!M.getMeshData('ship', s) || !M.getMeshData('ship', s).verts) missing.push('ship:' + s);
    for (const id in GOF.ENEMIES) { const k = GOF.ENEMIES[id].art; if (!M.getMeshData('ship', k)) missing.push('enemy:' + k); }
    for (const k of ['npc_trader', 'npc_patrol', 'npc_miner', 'ally_fighter', 'federation_cruiser']) if (!M.getMeshData('ship', k)) missing.push('npc:' + k);
    for (let i = 1; i <= 6; i++) if (!M.getMeshData('asteroid', i, false) || !M.getMeshData('asteroid', i, true)) missing.push('asteroid:' + i);
    return missing;
  });
  assert(models.length === 0, 'all 3D ship/enemy/asteroid meshes exist: ' + models.join(','));
  const detail = await page.evaluate(() => { const M = window.__GOF__.GOF.R3Models; const v = (t, k, c) => { const m = M.getMeshData(t, k, c); return m ? m.verts : 0; }; return { phoenix: v('ship', 'phoenix'), boss: v('ship', 'redfang_boss'), asteroid: v('asteroid', 1, false), crystal: v('asteroid', 1, true) }; });
  assert(detail.phoenix >= 2500 && detail.boss >= 2000 && detail.asteroid >= 400 && detail.crystal > detail.asteroid, 'Mk-III mesh detail level: ' + JSON.stringify(detail));
  await page.screenshot({ path: path.join(shots, '00-title.png') });

  // --- new game + intro dialogue ---
  await page.click('#btn-new');
  await page.waitForTimeout(250);
  await clearDialogue();
  let st = await state();
  assert(st.mode === 'flight' && st.system === 'cinder', 'new game enters flight in cinder');
  assert(st.chapter === 0 && st.step === 0, 'starts at prologue step 0');
  assert(st.enemies >= 4, 'prologue encounter spawned');
  await page.mouse.move(740, 360);
  await page.waitForTimeout(320);
  await page.screenshot({ path: path.join(shots, '01-flight.png') });

  // --- real input: move, aim, shoot ---
  await page.mouse.move(900, 300);
  await page.keyboard.down('KeyW');
  await page.mouse.down({ button: 'left' });
  const recoilHot = { r: 0, bloom: 0, hits: 0 };
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(40);
    const smp = await page.evaluate(() => ({ r: window.__GOF__.engine.pulseRecoil || 0, bloom: window.__GOF__.engine.aimBloom || 0, hits: window.__GOF__.engine.hitMarker || 0 }));
    recoilHot.r = Math.max(recoilHot.r, smp.r); recoilHot.bloom = Math.max(recoilHot.bloom, smp.bloom); recoilHot.hits = Math.max(recoilHot.hits, smp.hits);
  }
  await page.mouse.up({ button: 'left' });
  await page.keyboard.up('KeyW');
  assert(recoilHot.r > 0 && recoilHot.bloom > 0, 'weapon recoil + aim bloom feedback: ' + JSON.stringify(recoilHot));
  const inputRes = await page.evaluate(() => ({
    shots: window.__GOF__.engine.state.stats.shots,
    y: window.__GOF__.engine.player.pos.y,
    bullets: window.__GOF__.engine.entities.bullets.length,
  }));
  assert(inputRes.shots > 0 && inputRes.y < 560, 'WASD movement + left click firing works');
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  const pulseUsed = await page.evaluate(() => window.__GOF__.engine.pulseCd > 0);
  assert(pulseUsed, 'phase pulse works');
  await page.evaluate(() => { const g = window.__GOF__.engine; g.boostEnergy = 100; g.dodgeCd = 0; });
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(50);
  const dodge = await page.evaluate(() => { const g = window.__GOF__.engine; return { cd: g.dodgeCd || 0, boost: g.boostEnergy, dodgeT: g.dodgeT || 0, inv: g.player.invuln || 0 }; });
  assert(dodge.cd > 0 && dodge.boost < 100, 'dodge maneuver (C) triggers cooldown and drains boost: ' + JSON.stringify(dodge));
  await page.evaluate(() => { const g = window.__GOF__.engine; g.player.hull = 40; g.state.repairKits = 1; });
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(120);
  const repaired = await page.evaluate(() => ({ hull: window.__GOF__.engine.player.hull, kits: window.__GOF__.engine.state.repairKits }));
  assert(repaired.hull > 100 && repaired.kits === 0, 'repair kit restores hull');

  // --- kill prologue enemies through damage API, progress story ---
  await page.evaluate(() => { const g = window.__GOF__.engine; for (const e of g.entities.enemies) if (e.source === 'story') { e.shield = 0; g.applyDamage(e, 999999, {}); } });
  await page.waitForTimeout(1300);
  await clearDialogue();
  st = await state();
  assert(st.step === 1 && st.stepType === 'dock', 'prologue advances to dock step');
  await page.screenshot({ path: path.join(shots, '02-hud-combat.png') });

  // --- dock at Dawn Harbor via real E key near station ---
  await page.evaluate(() => {
    const g = window.__GOF__.engine;
    g.player.pos.x = g.station.x; g.player.pos.y = g.station.y + 280; g.invuln = 5;
    g.entities.enemies.forEach((e) => { e.dead = true; }); g.entities.enemies = [];
  });
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(250);
  await clearDialogue();
  await waitMode('station');
  await page.screenshot({ path: path.join(shots, '03-station.png') });

  // --- station tabs + services ---
  await page.evaluate(() => { window.__GOF__.engine.state.credits = 120000; window.__GOF__.UI.renderStation(); });
  await page.click('#station-tabs [data-tab="armory"]');
  await page.waitForTimeout(120);
  await page.locator('[data-action="upgrade"][data-id="weapon"]').click();
  await page.waitForTimeout(100);
  const up = await page.evaluate(() => ({ lv: window.__GOF__.engine.state.upgrades.weapon, credits: window.__GOF__.engine.state.credits }));
  assert(up.lv === 1 && up.credits === 118500, 'upgrade purchase works');
  await page.locator('[data-action="weapon-buy"][data-id="plasma"]').click();
  await page.waitForTimeout(100);
  assert(await page.evaluate(() => window.__GOF__.engine.state.weapons.includes('plasma')), 'weapon purchase works');
  await page.locator('[data-action="repair-buy"]').click();
  await page.waitForTimeout(100);
  assert((await page.evaluate(() => window.__GOF__.engine.state.repairKits)) === 1, 'repair kit purchase works');
  await page.screenshot({ path: path.join(shots, '04-armory.png') });

  await page.click('#station-tabs [data-tab="dockyard"]');
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shots, '05-dockyard.png') });
  await page.locator('[data-action="ship-buy"][data-id="kestrel"]').click();
  await page.waitForTimeout(120);
  assert(await page.evaluate(() => window.__GOF__.engine.state.ship === 'kestrel'), 'ship purchase works');

  await page.click('#station-tabs [data-tab="market"]');
  await page.waitForTimeout(120);
  await page.evaluate(() => { window.__GOF__.UI.engine.state.credits = 20000; window.__GOF__.UI.renderStation(); });
  await page.locator('[data-action="buy"][data-id="ore"][data-qty="10"]').click();
  await page.waitForTimeout(120);
  const cargo = await page.evaluate(() => ({ ore: window.__GOF__.engine.state.cargo.ore || 0 }));
  assert(cargo.ore >= 10, 'market buy works');
  await page.locator('[data-action="sell"][data-id="ore"][data-qty="1"]').click();
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(shots, '06-market.png') });

  await page.click('#station-tabs [data-tab="contracts"]');
  await page.waitForTimeout(120);
  const availCount = await page.locator('[data-action="contract-accept"]').count();
  assert(availCount >= 1, 'station offers contracts');
  await page.locator('[data-action="contract-accept"]').first().click();
  await page.waitForTimeout(120);
  const activeContracts = await page.evaluate(() => window.__GOF__.engine.state.contracts.active.length);
  assert(activeContracts === 1, 'contract accepted');
  await page.screenshot({ path: path.join(shots, '07-contracts.png') });

  // --- crew hire ---
  await page.click('#station-tabs [data-tab="crew"]');
  await page.waitForTimeout(100);
  await page.evaluate(() => { window.__GOF__.engine.state.credits = 120000; window.__GOF__.UI.renderStation(); });
  await page.locator('[data-action="wingman-hire"][data-id="wing_fighter"]').click();
  await page.waitForTimeout(100);
  await page.locator('[data-action="wingman-hire"][data-id="wing_gunship"]').click();
  await page.waitForTimeout(100);
  const crew = await page.evaluate(() => ({ wingmen: window.__GOF__.engine.state.wingmen.slice(), allies: window.__GOF__.engine.allies.length }));
  assert(crew.wingmen.length === 2, 'two wingmen hired');
  assert(crew.allies === 2, 'wingmen spawned as allies');
  await page.screenshot({ path: path.join(shots, '13-crew.png') });

  // --- medals tab ---
  await page.click('#station-tabs [data-tab="medals"]');
  await page.waitForTimeout(100);
  const medalInfo = await page.evaluate(() => ({ cards: document.querySelectorAll('.medal-card').length, unlocked: window.__GOF__.engine.state.medals.slice(), total: window.__GOF__.GOF.MEDALS.length }));
  assert(medalInfo.cards === medalInfo.total && medalInfo.total >= 12, 'medal tab renders all medals');
  assert(medalInfo.unlocked.includes('first_blood'), 'first blood medal unlocked');
  await page.screenshot({ path: path.join(shots, '14-medals.png') });

  // --- undock ---
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(250);
  st = await state();
  assert(st.mode === 'flight', 'undock returns to flight');
  const afterUndock = await page.evaluate(() => ({ wingmen: window.__GOF__.engine.allies.filter((a) => a.wingman).length, kits: window.__GOF__.engine.state.repairKits }));
  assert(afterUndock.wingmen === 2 && afterUndock.kits === 1, 'wingmen and repair kit persist after undock');

  // --- map warp ---
  await page.keyboard.press('Tab');
  await page.waitForTimeout(150);
  assert((await state()).mode === 'map', 'Tab opens map');
  await page.locator('[data-sys="terra"]').click();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(shots, '08-map.png') });
  await page.locator('[data-jump="terra"]').click();
  await page.waitForTimeout(150);
  assert((await state()).mode === 'warp', 'jump starts warp');
  await page.screenshot({ path: path.join(shots, '09-warp.png') });
  await waitMode('flight', 6000);
  st = await state();
  assert(st.system === 'terra', 'warp arrives in terra');
  assert(st.chapter === 1 && st.step === 0, 'chapter 1 starts after docking step');
  assert(st.enemies >= 5, 'chapter 1 encounter spawned');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shots, '15-terra3d.png') });
  const warpAllies = await page.evaluate(() => window.__GOF__.engine.allies.filter((a) => a.wingman).length);
  assert(warpAllies === 2, 'wingmen follow through warp');
  const marketStock = await page.evaluate(() => ({ stock: window.__GOF__.engine.state.marketStock, trades: window.__GOF__.engine.state.stats.trades }));
  assert(marketStock.trades >= 2 && marketStock.stock.dawn.ore < 56, 'market stock persists and trades tracked');

  // --- death / respawn ---
  await page.evaluate(() => { const g = window.__GOF__.engine; g.invuln = 0; g.player.shield = 0; g.player.hull = 1; g.damagePlayer(999, null); });
  await page.waitForTimeout(3200);
  assert((await state()).mode === 'death', 'death screen appears');
  await page.screenshot({ path: path.join(shots, '10-death.png') });
  await page.click('#btn-respawn');
  await page.waitForTimeout(300);
  st = await state();
  assert(st.mode === 'flight' && st.system === 'cinder', 'respawn returns to last station system');
  assert(st.chapter === 1 && st.step === 0, 'story progress survives death');

  // --- distress event: spawn, objective tracking, clear reward ---
  const beforeEvent = await page.evaluate(() => { const g = window.__GOF__.engine; g.entities.enemies.forEach((e) => { e.dead = true; }); g.entities.enemies = []; g.eventTimer = 0.02; g.event = null; return g.state.credits; });
  await page.waitForFunction(() => !!window.__GOF__.engine.event, null, { timeout: 4000 });
  await page.waitForTimeout(250);
  const evInfo = await page.evaluate(() => { const g = window.__GOF__.engine; const info = g.getObjectiveInfo(); return { event: !!g.event, enemies: g.entities.enemies.filter((e) => e.eventId && !e.dead).length, kicker: info.kicker, label: info.label }; });
  assert(evInfo.event && evInfo.enemies >= 2, 'distress event spawns hostiles');
  assert(evInfo.kicker.includes('求救') && evInfo.label.includes('击退'), 'distress event drives objective HUD');
  await page.evaluate(() => { const g = window.__GOF__.engine; g.invuln = 5; for (const e of g.entities.enemies) if (e.eventId) { e.invuln = 0; e.shield = 0; g.applyDamage(e, 999999, {}); } });
  await page.waitForTimeout(350);
  const afterEvent = await page.evaluate(() => ({ event: !!window.__GOF__.engine.event, credits: window.__GOF__.engine.state.credits, pickups: window.__GOF__.engine.entities.pickups.length }));
  assert(!afterEvent.event && afterEvent.credits > beforeEvent, 'distress event rewards on clear');

  // --- story fast-forward: complete steps directly to validate rewards/unlocks/ending ---
  for (let guard = 0; guard < 40; guard++) {
    st = await state();
    if (st.mode === 'ending' || st.gameComplete && st.mode !== 'dialogue') {
      if (st.mode === 'ending') break;
      if (st.gameComplete && !st.stepRef) break;
    }
    if (st.dialogueOpen) { await clearDialogue(); await page.waitForTimeout(120); continue; }
    if (st.mode === 'warp') { await waitMode('flight', 6000); continue; }
    if (st.mode === 'station') { await page.keyboard.press('Escape'); await page.waitForTimeout(150); continue; }
    if (!st.stepRef) {
      if (st.gameComplete) break;
      // not in the target system for current step: warp directly
      const target = await page.evaluate(() => {
        const g = window.__GOF__.engine; const s = g.currentStory(); if (!s) return null;
        return s.step.system || (s.step.station ? window.__GOF__.STATIONS[s.step.station].system : null);
      });
      if (target && target !== st.system) {
        await page.evaluate((t) => { const g = window.__GOF__.engine; g.state.unlocked[t] = true; g.startWarp(t, { fromMap: true }); }, target);
        await page.waitForTimeout(2200);
        await clearDialogue();
      } else {
        await page.evaluate(() => { const g = window.__GOF__.engine; g.beginCurrentStepForSystem(false); });
      }
      await page.waitForTimeout(150);
      continue;
    }
    // complete the current step via the same code path the game uses
    await page.evaluate(() => {
      const g = window.__GOF__.engine;
      // clear story hostiles first
      g.entities.enemies.forEach((e) => { e.dead = true; }); g.entities.enemies = [];
      g.completeStep({ skipDialogue: true });
    });
    await page.waitForTimeout(250);
    await clearDialogue();
  }
  st = await state();
  assert(st.gameComplete, 'all chapters complete');
  assert(await page.evaluate(() => !!document.getElementById('ending') && !document.getElementById('ending').classList.contains('hidden')), 'ending overlay shown');
  await page.screenshot({ path: path.join(shots, '11-ending.png') });

  // --- ending -> free flight -> rift ---
  await page.click('#btn-ending-continue');
  await page.waitForTimeout(200);
  assert((await state()).mode === 'flight', 'continue after ending');
  assert(await page.evaluate(() => window.__GOF__.engine.state.unlocked.rift), 'rift unlocked');
  await page.evaluate(() => { const g = window.__GOF__.engine; g.startWarp('rift', { fromMap: true }); });
  await page.waitForFunction(() => { const g = window.__GOF__.engine; return g.mode === 'flight' && g.system && g.system.id === 'rift' && g.entities.enemies.some((e) => !e.dead); }, null, { timeout: 9000 });
  st = await state();
  assert(st.system === 'rift', 'warp to rift');
  assert(st.enemies >= 3, 'rift wave spawned');
  await page.screenshot({ path: path.join(shots, '12-rift.png') });

  // --- save / continue ---
  await page.evaluate(() => window.__GOF__.engine.saveGame());
  const saved = await page.evaluate(() => !!localStorage.getItem('gof2_reforged_save_v1'));
  assert(saved, 'save persisted');

  const glErr = await page.evaluate(() => { const gl = document.getElementById('gl').getContext('webgl2'); return gl ? gl.getError() : -1; });
  assert(glErr === 0, 'no WebGL errors (got ' + glErr + ')');
  console.log('SMOKE OK');
  console.log('final', JSON.stringify(st));
  console.log('runtime errors:', errors.length ? '\n' + errors.join('\n') : '(none)');
  await browser.close();
  if (errors.length) process.exitCode = 1;
})().catch(async (e) => { console.error('SMOKE FAIL', e); process.exit(1); });
