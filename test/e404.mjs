import { chromium } from '/workspace/terra-governance-tracker/test/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on('response', (r) => { if (r.status() >= 400) console.log(r.status(), r.url()); });
await p.goto('http://localhost:8867/test/embed-host.html?src=' + encodeURIComponent('../index.html'), { waitUntil: 'networkidle' });
await p.waitForTimeout(3000);
// zoom test
const f = p.frames().find((x) => x !== p.mainFrame());
const before = await f.evaluate(() => document.querySelector('.pc-stats').innerText);
await f.click('[data-range="7d"]');
const r7 = await f.evaluate(() => document.querySelector('.pc-stats').innerText);
const box = await f.locator('.pc-canvas').boundingBox();
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await p.mouse.wheel(0, -400);
await p.waitForTimeout(300);
const rz = await f.evaluate(() => document.querySelector('.pc-stats').innerText);
console.log({ before, r7, rz });
// sort test
await f.evaluate(() => { location.hash = '#validators'; });
await p.waitForTimeout(500);
await f.click('th[data-sort="commission"]');
console.log(await f.evaluate(() => [...document.querySelectorAll('.vtable tbody tr')].slice(0, 3).map((tr) => tr.innerText.replace(/\s+/g, ' ')).join(' || ')));
await f.click('th[data-sort="commission"]');
console.log(await f.evaluate(() => [...document.querySelectorAll('.vtable tbody tr')].slice(0, 3).map((tr) => tr.innerText.replace(/\s+/g, ' ')).join(' || ')));
console.log(await f.evaluate(() => { const r = [...document.querySelectorAll('.vtable tbody tr')].find((tr) => tr.classList.contains('ds-row')); return r ? r.innerText.replace(/\s+/g, ' ') + ' | ' + r.querySelector('.ds-tag').href : 'no ds'; }));
await b.close();
