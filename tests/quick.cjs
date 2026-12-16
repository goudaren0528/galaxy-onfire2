let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); } catch (e) { console.error('Playwright is required for this script: npm i -D playwright  (or set PLAYWRIGHT_PATH / CHROME_PATH)'); process.exit(1); }
const path = require('path');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
  await page.goto('http://127.0.0.1:8123/', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => ({ hasGOF: !!window.__GOF__, mode: window.__GOF__ && window.__GOF__.engine.mode }));
  console.log('INFO', JSON.stringify(info));
  await page.screenshot({ path: path.join(__dirname, '..', 'screenshots', '00-title.png') });
  console.log('LOGS', logs.length ? logs.join('\n') : '(none)');
  await browser.close();
})().catch((e) => { console.error('TEST FAIL', e); process.exit(1); });
