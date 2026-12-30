// Renders the daily share card to data/card-latest.png by opening the dashboard in headless Chrome.
// Usage: node scripts/render-card.mjs [baseUrl]   (default http://127.0.0.1:8867/)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = await import("playwright")); }
catch { ({ chromium } = require("/workspace/terra-governance-tracker/test/tools/node_modules/playwright")); }

const base = process.argv[2] || "http://127.0.0.1:8867/";
const out = path.resolve("data/card-latest.png");
const exe = process.env.CHROME_PATH || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(base + "index.html", { waitUntil: "networkidle", timeout: 120000 });
  await page.waitForFunction(() => window.LUNA_X && window.LUNA_APP && (window.LUNA_APP.live || window.LUNA_APP.snap) && window.LUNA_X.X.loaded, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const dataUrl = await page.evaluate(async () => {
    const cv = document.createElement("canvas");
    await window.LUNA_X.drawCard(cv);
    return cv.toDataURL("image/png");
  });
  const buf = Buffer.from(dataUrl.split(",")[1], "base64");
  if (buf.length < 5000) throw new Error("card too small: " + buf.length);
  fs.writeFileSync(out, buf);
  console.log("wrote", out, buf.length, "bytes");
} finally {
  await browser.close();
}
