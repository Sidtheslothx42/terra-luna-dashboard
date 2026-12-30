import { chromium } from '/workspace/terra-governance-tracker/test/tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [w, h, name] of [[1440, 900, 'terra-1440'], [390, 844, 'terra-390']]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const reqs = [];
  p.on('request', r => { if (!/\.(js|css|png|svg|woff2?|jpg|webp)(\?|$)/.test(r.url())) reqs.push(r.url()); });
  await p.goto('https://luna-lunc-split.grok.me/terra', { waitUntil: 'networkidle', timeout: 60000 }).catch(e => console.log('goto', e.message));
  await p.waitForTimeout(6000);
  await p.screenshot({ path: 'shots/' + name + '.png', fullPage: true });
  console.log('=== ' + name, await p.title());
  console.log(await p.evaluate(() => document.body.innerText));
  console.log('REQS', [...new Set(reqs)].join('\n'));
}
await b.close();
