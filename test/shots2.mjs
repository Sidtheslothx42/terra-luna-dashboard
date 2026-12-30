import { chromium } from '/workspace/terra-governance-tracker/test/tools/node_modules/playwright/index.mjs';
const base = process.argv[2] || 'http://localhost:8765/';
const out = process.argv[3] || 'test/shots';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const report = [];
for (const w of [1440, 390]) {
  for (const mode of ['normal', 'embed']) {
    for (const tab of ['overview', 'validators', 'supply', 'flows', 'helper', 'defi', 'treasury', 'moves', 'network']) {
      const p = await b.newPage({ viewport: { width: w, height: w === 390 ? 844 : 900 }, deviceScaleFactor: 1 });
      const errs = [];
      p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      p.on('pageerror', (e) => errs.push('pageerror ' + e.message));
      const url = mode === 'embed' ? base + 'test/embed-host.html?src=' + encodeURIComponent("../index.html") + '#' + tab : base + 'index.html#' + tab;
      await p.goto(url, { waitUntil: 'networkidle', timeout: 90000 }).catch((e) => errs.push('goto ' + e.message));
      await p.waitForTimeout(5000);
      const frame = mode === 'embed' ? p.frames().find((f) => f !== p.mainFrame()) : p.mainFrame();
      const info = await frame.evaluate(() => ({
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        embed: document.documentElement.classList.contains('embed'),
        topbar: getComputedStyle(document.getElementById('topbar')).display,
        open: !!document.querySelector('.embed-open'),
        status: document.getElementById('topStatusText').textContent,
        extNoBlank: [...document.querySelectorAll('a[href^="http"]')].filter((a) => a.target !== '_blank').length,
        text: document.querySelector('main').innerText.length,
      }));
      const name = out + '/' + mode + '-' + tab + '-' + w + '.png';
      await p.screenshot({ path: name, fullPage: mode !== 'embed' });
      report.push({ w, mode, tab, ...info, errs });
      await p.close();
    }
  }
}
await b.close();
for (const r of report) console.log(JSON.stringify(r));
