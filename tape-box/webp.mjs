// Turns the site's PNGs into lossless WebP (the same pixels, about 30% smaller) and points
// index.html and the CSS at them. A PNG is only replaced when its WebP is smaller and
// decodes to exactly the same pixels. build.mjs runs this at its end; it can also be run
// on its own: node tape-box/webp.mjs
import sharp from "sharp";
import { readFileSync, writeFileSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const refs = ["index.html", "styles.css", "main.js", "tape-box/wear.css", "tape-box/index.html"].map((f) => join(root, f));
const pngs = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith(".png")) pngs.push(p); } };
walk(join(root, "assets"));

let before = 0, after = 0;
const done = [];
for (const file of pngs) {
  const png = readFileSync(file);
  const webp = await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer();
  const [a, b] = await Promise.all([png, webp].map((x) => sharp(x).ensureAlpha().raw().toBuffer()));
  if (webp.length >= png.length || Buffer.compare(a, b) !== 0) continue;
  writeFileSync(file.replace(/\.png$/, ".webp"), webp);
  unlinkSync(file);
  before += png.length; after += webp.length;
  done.push("/" + relative(root, file).split("\\").join("/"));
}
for (const f of refs) {
  let s = readFileSync(f, "utf8");
  for (const p of done) s = s.split(p).join(p.replace(/\.png$/, ".webp"));
  writeFileSync(f, s);
}
console.log(`webp: ${done.length} PNGs, ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
