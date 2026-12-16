/* =========================================================================
 * main.js — bootstrap, resize, render loop & debug hooks
 * ========================================================================= */
(function () {
  'use strict';
  const GOF = window.GOF;
  const canvas = document.getElementById('game');
  const engine = new GOF.Engine(canvas);
  GOF.game = engine;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    engine.resize(window.innerWidth, window.innerHeight, dpr);
    if (engine.mode === 'title') {
      // refresh title background reference sizes on resize
      if (typeof engine.zoomBase === 'function' && engine.stats) engine.cam.zoom = engine.zoomBase();
    }
  }
  window.addEventListener('resize', resize);
  resize();

  GOF.UI.init(engine);
  GOF.UI.showTitle();

  // Engine expects a few methods that live on the UI/engine boundary
  if (typeof engine.tickTitle !== 'function') engine.tickTitle = function () {};

  let last = performance.now();
  let errCount = 0;
  const errSeen = {};
  function report(e) {
    const key = (e && e.stack) ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e);
    if (!errSeen[key]) { errSeen[key] = 0; }
    errSeen[key]++;
    if (errSeen[key] <= 3 && errCount < 25) { errCount++; console.error('[GOF]', e); }
  }
  function frame(ts) {
    requestAnimationFrame(frame);
    const now = ts || performance.now();
    let dt = (now - last) / 1000; last = now;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.05) dt = 0.05;
    engine.nowMs = now;
    try { engine.update(dt); } catch (e) { report(e); }
    try { engine.render(); } catch (e) { report(e); }
    try { GOF.UI.tick(dt, now); } catch (e) { report(e); }
  }
  requestAnimationFrame(frame);

  window.__GOF__ = { engine, UI: GOF.UI, GOF };
})();
