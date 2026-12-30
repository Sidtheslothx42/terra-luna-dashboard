// Stamps an automatic cache-busting version into index.html and js/visuals.js.
// The version is a short hash of the local CSS and JS files (with any existing ?v= value ignored),
// so it changes whenever the code changes and stays the same otherwise. Run: node scripts/stamp-version.mjs
import fs from "fs";
import crypto from "crypto";
const root = new URL("../", import.meta.url);
const files = ["css/styles.css", "css/deepstate.css", "css/luna.css", "css/extras.css", "config.js", ...fs.readdirSync(new URL("js/", root)).filter((f) => f.endsWith(".js")).sort().map((f) => "js/" + f)];
const h = crypto.createHash("sha1");
for (const f of files) h.update(f + "\0" + fs.readFileSync(new URL(f, root), "utf8").replace(/\?v=[A-Za-z0-9._-]+/g, "?v="));
const version = h.digest("hex").slice(0, 10);
let changed = 0;
for (const f of ["index.html", "js/app.js"]) {
  const url = new URL(f, root);
  const src = fs.readFileSync(url, "utf8");
  const out = src.replace(/\?v=[A-Za-z0-9._-]+/g, "?v=" + version);
  if (out !== src) { fs.writeFileSync(url, out); changed++; }
}
console.log("version", version, "files updated", changed);
