// Bakes each moving box's folds into eight small pictures: node tape-box/bake-folds.mjs
//   assets/folds/<box>-<piece>.webp   tl tr bl br corners, top bottom left right edges
//
// The folds were five strips drawn live with masks and plus-lighter blending: each one an
// offscreen layer the GPU had to draw again whenever the box was. Drawn once here with
// that same CSS, then laid on as plain backgrounds: corners at their size, edges stretched
// along their side (styles.css, "Baked folds"). The masks fade by percentages, so a
// stretched edge keeps them exactly; only the bend's grain stretches with the box.
//
// Needs the built site running (npx vite build && npx vite preview --port 4174) and
// puppeteer-core, which is not a project dependency:
//   PUPPETEER=/path/to/node_modules/puppeteer-core CHROME=/path/to/chrome node tape-box/bake-folds.mjs
// Re-run after changing the bends, --roll, --shift, or the box colours. New file names
// (bump VERSION) when the pictures change, so browsers don't keep the old ones.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export const VERSION = 1;
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || "puppeteer-core");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL_ = process.env.SITE || "http://localhost:4174/";
const out = fileURLToPath(new URL("../assets/folds/", import.meta.url));
const C = 36; // css px of each corner: the corner tiles are 56px × --roll (33.6px)
const DPR = 2;
const BOXES = ["intro", "story", "articles"]; // the hero is pinned and drawn once: left live

mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new" });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 980, deviceScaleFactor: DPR }); // the common desktop size
await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]); // no throws
await page.goto(URL_);
await page.waitForFunction(() => !document.documentElement.classList.contains("is-loading"), { timeout: 60000 });
// each lid's size where it sits, at this screen size
const sizes = await page.evaluate((names) => Object.fromEntries(names.map((n) => {
  const r = document.querySelector(`.box--${n} .box__lid`).getBoundingClientRect();
  return [n, [r.width, r.height]];
})), BOXES);
// then only its folds, drawn alone on an empty page with the same CSS: the box's classes
// give its bends, --roll and --shift
await page.evaluate(() => {
  document.body.replaceChildren();
  document.documentElement.className = "";
  const s = document.createElement("style");
  s.textContent = `
    :root { color-scheme: normal !important; } /* a dark scheme paints the page black under omitBackground */
    html, body { background: transparent !important; margin: 0; }
    .bake { position: absolute !important; inset: 0 auto auto 0 !important; }
    .bake .box__lid { clip-path: none !important; } /* the live lid still cuts its outline */
    .bake .box__board { background: none !important; -webkit-mask-image: none !important; mask-image: none !important; }
    .bake .box__rolls { background: none !important; isolation: isolate !important; } /* the live strips, not a previous bake */
    .bake .box__rolls > * { display: block !important; }`;
  document.head.append(s);
});

for (const name of BOXES) {
  const [width, height] = sizes[name];
  const rect = await page.evaluate(async (name, width, height) => {
    const box = document.createElement("div");
    box.className = `box box--${name} is-near bake`;
    // the lid reaches past the box by the sides; size the box so the lid is the measured one
    box.innerHTML = '<div class="box__lid"><div class="box__board"><i class="box__rolls"><i class="box__roll box__roll--top"></i><i class="box__roll box__roll--left"></i><i class="box__roll box__roll--right"></i><i class="box__roll box__roll--bottom"></i><i class="box__roll box__roll--corners"></i></i></div></div>';
    document.body.replaceChildren(box);
    box.style.cssText = `width:${width}px;height:${height}px`;
    const lid = box.querySelector(".box__lid").getBoundingClientRect();
    box.style.cssText = `width:${2 * width - lid.width}px;height:${2 * height - lid.height}px`;
    await Promise.all([...box.querySelectorAll(".box__roll")].map((el) => {
      const urls = [...getComputedStyle(el).backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
      return Promise.all(urls.map((u) => { const i = new Image(); i.src = u; return i.decode().catch(() => {}); }));
    }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const r = box.querySelector(".box__lid").getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }, name, width, height);
  const shot = await page.screenshot({ clip: rect, omitBackground: true, captureBeyondViewport: true }); // a box taller than the screen too
  if (process.env.RAW) writeFileSync(`${process.env.RAW}/${name}.png`, shot); // RAW=dir keeps the whole render, to check it
  const { width: W, height: H } = await sharp(shot).metadata(), c = C * DPR;
  const pieces = {
    tl: [0, 0, c, c], tr: [W - c, 0, c, c], bl: [0, H - c, c, c], br: [W - c, H - c, c, c],
    top: [c, 0, W - 2 * c, c], bottom: [c, H - c, W - 2 * c, c],
    left: [0, c, c, H - 2 * c], right: [W - c, c, c, H - 2 * c],
  };
  let size = 0;
  for (const [piece, [left, top, width, height]] of Object.entries(pieces)) {
    const info = await sharp(shot).extract({ left, top, width, height })
      .webp({ quality: 92, alphaQuality: 100, effort: 6 })
      .toFile(`${out}${name}-${piece}-v${VERSION}.webp`);
    size += info.size;
  }
  console.log(`${name.padEnd(9)} ${Math.round(rect.width)}×${Math.round(rect.height)}  ${(size / 1024).toFixed(0)} KB`);
}
await browser.close();
