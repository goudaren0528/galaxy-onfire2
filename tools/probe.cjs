/* Flight-feel probe: measures turn rate, pitch response, thrust, boost and
 * on-screen tracer length through a real Chromium session.
 * Usage: node tools/serve.mjs 8123 & node tools/probe.cjs
 */
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); } catch (e) { console.error('Playwright is required for this script: npm i -D playwright  (or set PLAYWRIGHT_PATH / CHROME_PATH)'); process.exit(1); }
const URL = process.env.GOF_URL || 'http://127.0.0.1:8123/';

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(600);
  await page.click('#btn-new');
  await page.waitForTimeout(300);
  for (let i = 0; i < 20; i++) {
    if (await page.evaluate(() => document.getElementById('dialogue').classList.contains('hidden'))) break;
    await page.keyboard.press('Space'); await page.waitForTimeout(80);
    await page.keyboard.press('Space'); await page.waitForTimeout(80);
  }
  await page.evaluate(() => {
    const g = window.__GOF__.engine;
    g.entities.enemies.forEach((e) => { e.dead = true; });
    g.entities.enemies = [];
    g.player.pos.x = 0; g.player.pos.y = 0;
  });
  await page.waitForTimeout(200);
  const snap = () => page.evaluate(() => {
    const g = window.__GOF__.engine, p = g.player, c = window.__GOF__.GOF.R3.flightCam;
    return {
      angle: p.angle, pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z }, vel: { x: p.vel.x, y: p.vel.y, z: p.vel.z },
      pitch: p.pitch, alt: p.alt, camYaw: c.yaw, camRoll: c.roll,
      camEye: window.__GOF__.GOF.R3.cam ? Array.from(window.__GOF__.GOF.R3.cam.eye) : null,
      camFwd: window.__GOF__.GOF.R3.cam ? Array.from(window.__GOF__.GOF.R3.cam.fwd) : null,
      station: g.station ? { x: g.station.x, y: g.station.y } : null,
      bullets: g.entities.bullets.length,
    };
  });

  const deg = (r) => (r * 180 / Math.PI).toFixed(1);

  // --- yaw: mouse off-centre for 600 ms ---
  await page.mouse.move(720, 450);
  await page.waitForTimeout(400);
  const a0 = (await snap()).angle;
  await page.mouse.move(1050, 450);
  await page.waitForTimeout(600);
  const a1 = (await snap()).angle;
  console.log('YAW turn over 0.6s:', deg(a1 - a0), 'deg  ()=>', deg((a1 - a0) / 0.6), 'deg/s');

  // --- pitch: mouse up 200 px for 600 ms ---
  await page.mouse.move(720, 450);
  await page.waitForTimeout(300);
  const up0 = await snap();
  await page.mouse.move(720, 250);
  await page.waitForTimeout(600);
  const up1 = await snap();
  console.log('PITCH nose after mouse-up:', up0.pitch, '->', up1.pitch, '| cam fwd y', up0.camFwd && up0.camFwd[1].toFixed(3), '->', up1.camFwd && up1.camFwd[1].toFixed(3));

  // --- W thrust: does the ship approach its aim point / station? ---
  await page.mouse.move(720, 450);
  await page.waitForTimeout(400);
  const w0 = await snap();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  const w1 = await snap();
  await page.keyboard.up('KeyW');
  const dx = w1.pos.x - w0.pos.x, dy = w1.pos.y - w0.pos.y;
  const moved = Math.hypot(dx, dy);
  const fwd = Math.atan2(w0.camFwd[2], w0.camFwd[0]);
  const alongFwd = dx * Math.cos(fwd) + dy * Math.sin(fwd);
  console.log('W 1.5s: moved', moved.toFixed(1), 'units, along facing', alongFwd.toFixed(1), `(${(100 * alongFwd / Math.max(1, moved)).toFixed(0)}%)`);

  // --- boost vs normal top speed ---
  await page.evaluate(() => { const g = window.__GOF__.engine; g.player.pos.x = 0; g.player.pos.y = 0; g.player.vel.x = 0; g.player.vel.y = 0; g.boostEnergy = 100; });
  await page.waitForTimeout(200);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(900);
  const n0 = await snap();
  await page.waitForTimeout(900);
  const n1 = await snap();
  const vNorm = Math.hypot(n1.pos.x - n0.pos.x, n1.pos.y - n0.pos.y) / 0.9;
  await page.evaluate(() => { const g = window.__GOF__.engine; g.boostEnergy = 100; });
  await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(700);
  const b0 = await snap();
  await page.waitForTimeout(900);
  const b1 = await snap();
  const vBoost = Math.hypot(b1.pos.x - b0.pos.x, b1.pos.y - b0.pos.y) / 0.9;
  await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  console.log('SPEED normal', vNorm.toFixed(1), 'boost', vBoost.toFixed(1), 'ratio', (vBoost / Math.max(1, vNorm)).toFixed(2));

  // --- tracer visibility: fire 1.2 s and project bullet endpoints ---
  await page.mouse.move(720, 450);
  await page.waitForTimeout(300);
  await page.mouse.down();
  const tracer = { live: 0, maxPx: 0, best: null };
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(90);
    const r = await page.evaluate(() => {
      const g = window.__GOF__.engine, R3 = window.__GOF__.GOF.R3, cam = R3.cam;
      const out = { live: g.entities.bullets.length, items: [] };
      const m = cam.viewProj;
      const proj = (x, y, z) => {
        const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
        const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
        const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (cw <= 0.01) return null;
        return { x: (cx / cw * 0.5 + 0.5) * g.W, y: (1 - (cy / cw * 0.5 + 0.5)) * g.H, w: cw };
      };
      for (const b of g.entities.bullets.slice(0, 8)) {
        const sp = Math.hypot(b.vx, b.vy) || 1, nx = b.vx / sp, ny = b.vy / sp;
        const p0 = proj(b.x - nx * 28, 0, b.y - ny * 28), p1 = proj(b.x, 0, b.y);
        if (p0 && p1) out.items.push({ px: Math.hypot(p1.x - p0.x, p1.y - p0.y), w: p1.w });
      }
      return out;
    });
    tracer.live = Math.max(tracer.live, r.live);
    for (const it of r.items) if (it.px > tracer.maxPx) { tracer.maxPx = it.px; tracer.best = it; }
  }
  await page.mouse.up();
  console.log('TRACERS: live bullets', tracer.live, '| longest tracer on screen', tracer.maxPx.toFixed(2), 'px', JSON.stringify(tracer.best));

  console.log('ERRORS', errs.length ? errs.join(' | ') : '(none)');
  await page.screenshot({ path: 'screenshots/probe-flight.png' });
  await browser.close();
})().catch((e) => { console.error('PROBE FAIL', e); process.exit(1); });
