import { chromium } from '/workspace/terra-governance-tracker/test/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto('http://localhost:8867/index.html#supply', { waitUntil: 'networkidle' });
await p.waitForTimeout(4000);
console.log(await p.evaluate(() => {
  const out = [];
  document.querySelectorAll('body *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.right > 391 && r.width > 0) out.push(e.tagName + '.' + e.className + ' right=' + Math.round(r.right) + ' w=' + Math.round(r.width) + ' ' + (e.textContent || '').slice(0, 40)); });
  return out.slice(0, 30).join('\n');
}));
await b.close();
