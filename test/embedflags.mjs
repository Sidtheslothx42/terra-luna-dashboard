import { chromium } from '/workspace/terra-governance-tracker/test/tools/node_modules/playwright/index.mjs';
const base = process.argv[2];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const q of ['?embed=1', '?embed=0']) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(base + 'index.html' + q, { waitUntil: 'networkidle' });
  console.log(q, await p.evaluate(() => ({ embed: document.documentElement.classList.contains('embed'), topbar: getComputedStyle(document.getElementById('topbar')).display, open: !!document.querySelector('.embed-open') })));
  await p.close();
}
// framed with embed=0
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(base + 'test/embed-host.html?src=' + encodeURIComponent('../index.html?embed=0'), { waitUntil: 'networkidle' });
const f = p.frames().find((x) => x !== p.mainFrame());
console.log('framed embed=0', await f.evaluate(() => ({ embed: document.documentElement.classList.contains('embed'), topbar: getComputedStyle(document.getElementById('topbar')).display })));
await b.close();
