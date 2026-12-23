// ---------- Background cells: fill the page with 2-column cells ----------

const CELLS_PER_ROW = 6;

// Phones resize the window whenever their toolbars show or hide (scrolling up shows them).
// Refitting the text and rescaling the hero then made the page jump and stutter mid-scroll,
// so on touch screens a change of height alone, by less than a quarter, doesn't refit.
const touchScreen = window.matchMedia("(pointer: coarse)").matches;
let fittedW = window.innerWidth, fittedH = window.innerHeight;
const refits = [];
const onRefit = (fn) => refits.push(fn);
window.addEventListener("resize", () => {
  const w = window.innerWidth, h = window.innerHeight;
  if (touchScreen && w === fittedW && Math.abs(h - fittedH) < fittedH * 0.25) return;
  fittedW = w; fittedH = h;
  for (const fn of refits) fn();
});

// Short screens: under 720px tall (and wider than a phone) the hero, 15 years and My story
// keep their 720px size and scroll to show the rest, instead of shrinking (styles.css).
// tallExtra is how much of them is below the screen.
const SHORT_BELOW = 720;
let tallExtra = 0;
let heroShift = 0; // how far the hero has slid up so far (updateStage)
function setTall() {
  tallExtra = window.innerWidth > 700 ? Math.max(0, SHORT_BELOW - fittedH) : 0;
  const root = document.documentElement;
  root.classList.toggle("is-tall", tallExtra > 0);
  root.style.setProperty("--extra", `${tallExtra}px`);
  root.style.setProperty("--page-h", tallExtra ? `${SHORT_BELOW}px` : "100vh");
}
setTall();
onRefit(setTall);

// Vertical scale for things sized in px (rings, bio text): 1 at 1024px tall and up
function setVScale() {
  document.documentElement.style.setProperty("--vscale", Math.max(0.55, Math.min(1, (fittedH + tallExtra) / 1024)).toFixed(4));
}
setVScale();
onRefit(setVScale);

function fillCells() {
  const grid = document.querySelector(".grid--cells");
  const rows = 6; // rows stretch to fill the green area (see --row-height)
  const needed = rows * CELLS_PER_ROW;
  if (grid.children.length === needed) return;
  grid.replaceChildren(...Array.from({ length: needed }, () => document.createElement("span")));
}

fillCells();
onRefit(fillCells);

// ---------- Tape deck ----------

const REEL_SIZE = 72;
const REEL_LEFT = 4; // reel's left edge from the viewport edge
const REEL_INSET = 4; // reel's distance from the top / bottom of the viewport
const CENTER = REEL_SIZE / 2;

// Reel-to-reel physics: the capstan pulls tape past the head at a constant linear
// speed v, so each reel turns at ω = v / r, where r is the radius of its tape pack.
// A 7" reel has a ~2.25" hub and a ~6.75" full pack, so the empty reel spins ~3×
// faster than the full one, and the gap closes as tape moves across.
// Tape is conserved, so r_top² + r_bottom² stays constant.
// Reel units: the reel is 72 across. Full pack fills the windows (~29.6); the empty
// reel is just the hub, so the top reel starts with ~3× the spin of the bottom one.
const R_EMPTY = 10.2;
const R_FULL = 33; // the full pack nearly fills the reel (its flange is ~34.5–36)
const TAPE_AREA = R_EMPTY ** 2 + R_FULL ** 2;
// the label edges, in reel units: the three-cut reel's white disc, the BASF reel's orange one
const CORE_R = [10.2, 12.45]; // (Figma: Clear reel, Green leader: tight to the label)
const CORE_WRAPS = 1.6; // how thick the green leader is on the reel, once all wound on


// Tape travel (in reel units) per pixel scrolled. Reels spin at speed / pack radius,
// so the reel with less tape always spins faster. Tuned to a real deck: at a normal
// scroll (~800 px/s) the near-empty reel turns about once every 2 s and the full one
// about once every 4–5 s.
const TAPE_PER_SCROLL_PX = 0.05;

// Inertia: how quickly the reels catch up with scroll speed, and coast to a stop.
const SMOOTHING_SECONDS = 0.15;

const deck = document.querySelector(".deck");
const tape = deck.querySelector("[data-tape]");
const leaderTape = deck.querySelector("[data-leader]");
const startTape = deck.querySelector("[data-leader-start]");
const reels = ["top", "bottom"].map((name, i) => {
  const group = deck.querySelector(`[data-reel="${name}"]`);
  return {
    group,
    pack: group.querySelector("[data-pack]"),
    body: group.querySelector("[data-body]"),
    backGroup: deck.querySelector(`[data-reel-back="${name}"]`),
    back: deck.querySelector(`[data-reel-back="${name}"] [data-back]`),
    label: group.querySelector("[data-label]"),
    sheen: deck.querySelector(`#glass-sheen-${name}`),
    angle: 0, // the bottom reel starts with its BASF label upright
    radius: name === "top" ? R_EMPTY : R_FULL,
    drawR: name === "top" ? R_EMPTY : R_FULL, // the radius the pack is drawn at (updatePacks)
    y: 0,
  };
});

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// ---------- Resting: motion of its own only while the page is being used ----------
// The hero rings, the record and the reels spinning free at the end move by themselves. They
// keep going while someone scrolls, moves the mouse, touches or types, and ease to a stop
// RESTING_AFTER ms after the last of these, so a page left open costs nothing (left running,
// they kept the browser at about 30% CPU). Any of them wakes the motion again.
const RESTING_AFTER = 5000, RESTING_EASE = 1200; // ms
let lastActive = performance.now();
const wakers = [];
// 1 while the page is in use, easing to 0 once it rests
function liveliness(now = performance.now()) {
  const quiet = now - lastActive - RESTING_AFTER;
  return quiet <= 0 ? 1 : Math.max(0, 1 - quiet / RESTING_EASE);
}
function onWake(fn) { wakers.push(fn); }
function markActive() {
  lastActive = performance.now();
  for (const fn of wakers) fn();
}
for (const type of ["pointermove", "pointerdown", "wheel", "scroll", "touchstart", "keydown"]) {
  window.addEventListener(type, markActive, { passive: true });
}

// ---------- Loading ----------
// The welcome stays until the first screen is ready: the font, the hero's images and the
// textures of the hero's box and the desk. On computers it doesn't wait for the rest of the
// page (the other boxes' textures come as they near the screen, "Box textures" below). On
// phones and tablets it also waits for every other picture this layout shows, the box
// textures and the video posters, so nothing arrives while you scroll (they are only
// fetched here; each box still applies its textures as it comes near). The videos are not
// waited for. Its count follows what has loaded, but never runs ahead of time, so it is on
// screen long enough to read (shorter on a second visit in the same session). Then it slides
// up and the reels come in and spin up. With reduced motion it just goes.
const intro = document.querySelector("[data-intro]");
if (intro) {
  const fill = intro.querySelector("[data-intro-fill]"), count = intro.querySelector("[data-intro-count]");
  let seen = false;
  try { seen = sessionStorage.getItem("vd-welcome") === "1"; sessionStorage.setItem("vd-welcome", "1"); } catch {}
  const MIN = reducedMotion.matches ? 0 : touchScreen ? (seen ? 0 : 500) : seen ? 600 : 1800, MAX = touchScreen ? 15000 : 8000; // ms
  const start = performance.now();
  const loaded = (img) => new Promise((res) => { img.addEventListener("load", res, { once: true }); img.addEventListener("error", res, { once: true }); });
  const waits = [document.fonts?.ready ?? Promise.resolve()];
  for (const img of document.querySelectorAll(".stage img")) {
    if (img.loading === "lazy" || img.complete) continue;
    waits.push(loaded(img));
  }
  // the pictures the hero's box and the desk are printed with (CSS backgrounds)
  const urls = new Set();
  for (const el of [document.querySelector(".desk"), ...document.querySelectorAll(".box--hero, .box--hero *")]) {
    if (!el) continue;
    for (const pseudo of [null, "::before", "::after"]) {
      for (const m of getComputedStyle(el, pseudo).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) urls.add(m[1]);
    }
  }
  if (touchScreen) {
    for (const img of document.querySelectorAll("img[loading=\"lazy\"]")) {
      if (img.getClientRects().length) urls.add(img.currentSrc || img.src); // skips notes hidden at this size
    }
    for (const v of document.querySelectorAll("video[poster]")) urls.add(v.poster);
    for (const url of cssPictures()) urls.add(url);
  }
  for (const url of urls) { const img = new Image(); img.src = url; if (!img.complete) waits.push(loaded(img)); }
  let done = 0, shown = 0, finished = false;
  for (const w of waits) w.then(() => { done++; });
  // With a mouse, the welcome then rehearses the page (rehearse(), below) and only goes
  // once it is done: the bar's first part is the hero loading, the rest the rehearsal
  const REHEARSE = !touchScreen && !reducedMotion.matches;
  let rehearsal = 0, rehearsalStarted = false, rehearsed = !REHEARSE;
  intro.style.animation = "none"; // the script runs, so the fallback for a page without it is off
  const finish = () => {
    if (finished) return;
    finished = true;
    fill.style.setProperty("--p", "1");
    count.textContent = "100%";
    const go = () => {
      refreshDeck(); // laid out again at the screen's final size, before the reels come in
      document.documentElement.classList.remove("is-loading");
      intro.setAttribute("aria-hidden", "true");
      intro.remove();
      spinUpReels();
      warmUp();
    };
    if (reducedMotion.matches) return go();
    setTimeout(() => {
      document.documentElement.classList.add("is-leaving");
      intro.addEventListener("transitionend", (e) => { if (e.target === intro) { document.documentElement.classList.remove("is-leaving"); go(); } });
      setTimeout(() => { if (intro.isConnected) go(); }, 1400); // in case the transition never ends
    }, 220);
  };
  const step = (now) => {
    if (finished) return;
    const t = now - start;
    const loadedPart = done / waits.length, timePart = MIN ? Math.min(1, t / MIN) : 1;
    if (REHEARSE && !rehearsalStarted && (done === waits.length || t > MAX)) {
      rehearsalStarted = true;
      rehearse((k) => { rehearsal = k; }).then(() => { rehearsed = true; });
    }
    const real = REHEARSE ? loadedPart * 0.25 + rehearsal * 0.75 : loadedPart;
    const want = Math.min(real, 1 - (1 - timePart) ** 2);
    shown += (want - shown) * (touchScreen ? 0.25 : 0.12);
    fill.style.setProperty("--p", shown.toFixed(4));
    count.textContent = `${Math.round(shown * 100)}%`;
    if (rehearsed && ((done === waits.length && t >= MIN && shown > 0.985) || t > MAX)) finish();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
} else {
  document.documentElement.classList.remove("is-loading");
  setTimeout(warmUp); // once the rest of this file has run
}

// Once the welcome has gone, the pictures further down are fetched in the background, a few
// at a time when the browser is idle, so they are there before you scroll to them (not
// with Data Saver on or on a 2G connection: then they load as they come near)
// every picture the style sheets use in rules that apply at this screen size (rules inside
// media queries that don't match are skipped)
function cssPictures() {
  const out = new Set();
  const walk = (rules, base) => {
    for (const r of rules) {
      if (r instanceof CSSMediaRule && !matchMedia(r.conditionText || r.media.mediaText).matches) continue;
      if (r instanceof CSSFontFaceRule) continue;
      if (r.style) for (const m of r.style.cssText.matchAll(/url\("?([^")]+)"?\)/g)) {
        if (/\.(webp|png|jpe?g|avif|svg)(\?|$)/i.test(m[1])) out.add(new URL(m[1], base).href);
      }
      if (r.cssRules) walk(r.cssRules, base);
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, sheet.href || location.href); } catch {} // another site's sheet
  }
  return out;
}

// ---------- Rehearsal ----------
// The first time the browser draws a box, it builds the GPU programs for its masks and
// blends and rasters its layers: in Brave that cost single frames of 200 ms, so each box
// stuttered the first time it was thrown (the second time through, nothing dropped). So
// with a mouse the welcome stays up while the page is played through once behind it:
// every picture fetched and decoded, then the page scrolled from top to bottom a third of
// a screen at a time, the cases opening, the boxes thrown, the ending arriving, and back.
// styles.css (is-rehearsing) lets a hair of the page show through the welcome, as a
// screen it covers completely would not be drawn, and turns transitions off meanwhile.
let rehearsing = false;
const frames = (n) => new Promise((res) => { const f = () => (--n <= 0 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const within = (p, ms) => Promise.race([p, new Promise((res) => setTimeout(res, ms))]);
async function rehearse(progress) {
  const root = document.documentElement, from = performance.now();
  rehearsing = true;
  root.classList.add("is-rehearsing");
  try {
    // every picture: the boxes' textures, the pictures in the page, and the style sheets'
    for (const box of document.querySelectorAll(".box:not(.is-near)")) nearBox(box);
    const imgs = [...document.querySelectorAll("img")].filter((img) => img.getClientRects().length);
    for (const img of imgs) if (img.loading === "lazy") img.loading = "eager";
    const urls = [...cssPictures()];
    let got = 0;
    const total = imgs.length + urls.length || 1;
    const one = () => progress((++got / total) * 0.4);
    await within(Promise.all([
      ...imgs.map((img) => img.decode().catch(() => {}).then(one)),
      ...urls.map((url) => { const img = new Image(); img.src = url; return img.decode().catch(() => {}).then(one); }),
    ]), 20000);
    // the page, played through
    const vh = window.innerHeight;
    for (let y = 0; ; y += vh / 3) {
      const end = root.scrollHeight - vh; // (it grows as the cases open)
      window.scrollTo(0, Math.min(y, end));
      await frames(3);
      progress(0.4 + 0.55 * Math.min(1, y / end));
      if (y >= end || performance.now() - from > 25000) break;
    }
    // the ending, arrived (it arrives for real when you get there)
    const tale = document.querySelector("[data-keepsakes]");
    if (tale?.classList.contains("is-waiting")) {
      tale.classList.remove("is-waiting");
      await frames(3);
      tale.classList.add("is-waiting");
    }
    await frames(3);
  } finally {
    window.scrollTo(0, 0);
    await frames(3); // the cases close again, the boxes are back in place
    await new Promise((res) => setTimeout(res, 800)); // the boxes are thrown back out, the tape threads back
    root.classList.remove("is-rehearsing");
    rehearsing = false;
    syncVideos();
    progress(1);
  }
}

function warmUp() {
  watchBoxes();
  const net = navigator.connection;
  if (net?.saveData || /2g/.test(net?.effectiveType || "")) return;
  // only pictures this layout shows: notes hidden at this size (display: none) are left
  // alone, and load by themselves if the layout changes
  const imgs = [...document.querySelectorAll("img[loading=\"lazy\"]")].filter((img) => img.getClientRects().length);
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 300));
  const next = () => {
    // the next box's textures, then a few pictures
    const box = document.querySelector(".box:not(.is-near)");
    if (box) nearBox(box);
    for (const img of imgs.splice(0, 4)) img.loading = "eager";
    if (imgs.length || box) idle(next);
  };
  idle(next);
}

// ---------- Box textures ----------
// Each box's grain, light, wear and print are CSS pictures, about 1 MB for the whole page.
// They are held back (styles.css: .box:not(.is-near)) until the box comes within two
// screens, so the first screen only waits for the hero's. Boxes are only watched once the
// site is on screen (from warmUp), so nothing competes with the hero while it loads;
// warmUp() then fetches the rest when the browser is idle.
function nearBox(box) {
  box.classList.add("is-near");
  nearWatch.unobserve(box);
}
const nearWatch = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) nearBox(e.target);
}, { rootMargin: "200% 0px" });
function watchBoxes() {
  for (const box of document.querySelectorAll(".box:not(.is-near)")) nearWatch.observe(box);
}

// the reels come in turning, as if the deck has just started
function spinUpReels() {
  if (reducedMotion.matches) return;
  const from = performance.now(), turns = [540, -360], SECS = 1.4, start = reels.map((r) => r.angle);
  const step = (now) => {
    const k = Math.min(1, (now - from) / 1000 / SECS), e = 1 - (1 - k) ** 3;
    reels.forEach((r, i) => { r.angle = start[i] + turns[i] * e; });
    updateRotation();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// The scroll position, read once when the page scrolls. Reading window.scrollY after
// a style has changed makes the browser lay the page out first, so the frame code uses this.
let scrollTop = window.scrollY;
window.addEventListener("scroll", () => { scrollTop = window.scrollY; }, { passive: true });

// ---------- Layout cache ----------
// Sizes and positions only change when something resizes, but reading them in the middle
// of the scroll updates makes the browser lay the page out again, several times a frame.
// So they are measured here, after the browser has laid the page out anyway (on resize,
// and from a ResizeObserver), and the scroll code reads these numbers instead.
const geo = { docH: 0, vh: window.innerHeight, frameTop: 0, sections: new Map(), cases: [], ready: false };
const layoutSections = [".about", ".work", ".story", ".articles"].map((s) => document.querySelector(s));
const layoutCases = [...document.querySelectorAll("[data-case]")];
const layoutListeners = [];
function measureLayout() {
  geo.vh = window.innerHeight;
  geo.docH = document.documentElement.scrollHeight;
  const root = getComputedStyle(document.documentElement);
  geo.frameTop = parseFloat(root.getPropertyValue("--frame-top-scrolled")) || 0;
  let y = 0;
  for (const el of layoutSections) {
    const st = getComputedStyle(el), mt = parseFloat(st.marginTop), h = el.offsetHeight;
    y += mt;
    geo.sections.set(el, { top: y, mt, h, fluid: el.classList.contains("is-fluid") });
    y += h + parseFloat(st.marginBottom);
  }
  geo.cases = layoutCases.map((c) => ({ top: c.offsetTop, h: c.offsetHeight }));
  geo.ready = true;
  for (const fn of layoutListeners) fn();
}
let layoutQueued = false;
function queueLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(() => { layoutQueued = false; measureLayout(); });
}
// (a ResizeObserver runs right after the browser lays out, so measuring there costs nothing)
const layoutWatch = new ResizeObserver(() => measureLayout());
for (const el of [document.body, ...layoutSections, ...layoutCases]) layoutWatch.observe(el);
window.addEventListener("resize", queueLayout);
// where a section starts on the page (sticky or tossed sections can't be measured where
// they are, so this is from the flow: the heights and margins of the ones before it)
function flowTop(section) {
  if (!geo.ready) measureLayout();
  return geo.sections.get(section).top;
}

function scrollProgress() {
  if (!geo.ready) measureLayout();
  const max = geo.docH - geo.vh;
  return max > 0 ? Math.min(1, Math.max(0, scrollTop / max)) : 0;
}

const deckMobile = window.matchMedia("(max-width: 700px)");
// Phones, upright or on their side, have no deck (styles.css), and it does no work there
const noDeck = window.matchMedia("(max-width: 700px), (pointer: coarse) and (max-height: 500px)");
const DECK_W = 108; // the deck's width (styles.css .deck)
// The deck is drawn at an explicit size in px, with a viewBox of the same numbers, so it is
// never scaled to fit: when the viewBox was built from older numbers than the deck's CSS size
// (phones' toolbars change the screen's size as the page loads), the reels came up small
// until the first scroll laid the deck out again. It is laid out whenever the screen's size
// may have changed, and once more as the welcome leaves.
let deckH = 0;
function deckLength() {
  return window.innerHeight;
}

function layout() {
  const h = (deckH = deckLength());
  deck.style.width = `${DECK_W}px`;
  deck.style.height = `${h}px`;
  reels[0].y = REEL_INSET;
  reels[1].y = h - REEL_INSET - REEL_SIZE;
  deck.setAttribute("viewBox", `0 0 ${DECK_W} ${h}`);
  picker.setAttribute("transform", `translate(0 ${(h / 2).toFixed(2)})`);
  const ys = rollerYs(h);
  rollers.forEach((r, i) => r.setAttribute("transform", `translate(${ROLLER_X} ${ys[i].toFixed(2)})`));
  // the name reads down the head (top to bottom)
  // (13 is the head's middle; lowercase letters sit low in their line, so the name is moved
  // 1.6 over for its letters to look centred)
  headLabel.setAttribute("transform", `translate(14.6 0) rotate(90)`);
  for (const reel of reels) {
    reel.group.setAttribute("transform", `translate(${REEL_LEFT} ${reel.y})`);
    reel.backGroup.setAttribute("transform", `translate(${REEL_LEFT} ${reel.y})`);
  }
  layoutGlass();
}

// Each tape pack: a dark disc with fine concentric wind lines at fixed radii (like the
// layers of a real wound reel). Lines appear as the pack grows past them.
// BASF brown, the colour of the oxide on real BASF tape: a solid pack, its wraps only a
// shade lighter or darker
// (grey before 2026-12-03: PACK_COLOR #515151, PACK_RIM #7a7a7a, wind lines #3d3d3d–#707070)
const PACK_COLOR = "#563f2f", PACK_RIM = "#836652"; // 25% less saturated (was #5c3d28, #8a6449)
const WIND_LINES = [
  [12.9, "#614838", 0.35], [13.9, "#4a3528", 0.5], [15.1, "#614838", 0.3], [16.6, "#4a3528", 0.6],
  [17.8, "#614838", 0.3], [19.3, "#4a3528", 0.45], [20.9, "#614838", 0.35], [22.2, "#4a3528", 0.6],
  [23.8, "#614838", 0.3], [25.1, "#4a3528", 0.5], [26.7, "#614838", 0.35], [28.0, "#4a3528", 0.55],
  [29.4, "#614838", 0.3], [30.7, "#4a3528", 0.5], [32.1, "#614838", 0.35],
];
const SVG = "http://www.w3.org/2000/svg";
// Writes an attribute only when it changes: an SVG attribute written, even with the same
// value, has the browser lay out and repaint that drawing again
const attrCache = new WeakMap();
function setAttr(el, name, value) {
  let last = attrCache.get(el);
  if (!last) attrCache.set(el, (last = {}));
  if (last[name] === value) return;
  last[name] = value;
  el.setAttribute(name, value);
}
for (const reel of reels) {
  const make = (r, fill, stroke, w) => {
    const c = document.createElementNS(SVG, "circle");
    c.setAttribute("cx", CENTER); c.setAttribute("cy", CENTER); c.setAttribute("r", r);
    c.setAttribute("fill", fill); if (stroke) { c.setAttribute("stroke", stroke); c.setAttribute("stroke-width", w); }
    reel.pack.appendChild(c); return c;
  };
  reel.disc = make(R_EMPTY, PACK_COLOR);
  reel.lines = WIND_LINES.map(([r, col, w]) => ({ r, el: make(r, "none", col, w) }));
  reel.rim = make(R_EMPTY, "none", PACK_RIM, 0.5); // light edge of the outer wrap
  // the green leaders as the innermost wraps, just outside the label: on the top reel the
  // start leader, once wound on; on the BASF reel the end leader, until it comes off
  reel.core = make(CORE_R[reels.indexOf(reel)], "none", "none", 0);
}

function updatePacks() {
  const p = scrollProgress();
  const top = Math.sqrt(R_EMPTY ** 2 + p * (R_FULL ** 2 - R_EMPTY ** 2));
  reels[0].radius = top;
  reels[1].radius = Math.sqrt(TAPE_AREA - top ** 2);
  // The packs and the tape's run to them are drawn in steps of 1/8 screen px. The packs
  // change a little every frame while the page scrolls, and redrawing them (and with them
  // the whole tape) each time made phones redraw the whole deck every frame: in these
  // steps most frames only redraw the turning reels. (reel.radius stays exact: it sets how
  // fast the reels turn.)
  const step = 0.125;
  for (const reel of reels) {
    reel.drawR = Math.round(reel.radius / step) * step;
    setAttr(reel.disc, "r", reel.drawR.toFixed(3));
    // once the green leader is wound on, it is the outermost wraps of the top pack
    const wrap = reel === reels[0] ? runout : 0;
    setAttr(reel.rim, "stroke", wrap ? LEADER_COLOR : PACK_RIM);
    setAttr(reel.rim, "stroke-width", (0.5 + 1.7 * wrap).toFixed(2));
    setAttr(reel.rim, "r", (reel.drawR - 0.25 - 0.85 * wrap).toFixed(3));
    for (const l of reel.lines) setAttr(l.el, "visibility", l.r < reel.drawR - 0.4 ? "visible" : "hidden");
  }
  // the green leaders on the reels: the start one grows on the top reel as it winds on;
  // the end one is on the BASF reel's hub until it comes off into the run
  const wound = [
    1 - Math.max(0, Math.min(1, startLeader / LEADER_START)),
    runout > 0 ? 0 : 1 - Math.max(0, Math.min(1, leader)),
  ];
  reels.forEach((reel, i) => {
    const w = CORE_WRAPS * wound[i];
    setAttr(reel.core, "visibility", w > 0.05 ? "visible" : "hidden");
    setAttr(reel.core, "stroke", LEADER_COLOR);
    setAttr(reel.core, "stroke-width", w.toFixed(2));
    setAttr(reel.core, "r", (CORE_R[i] + w / 2).toFixed(3));
  });
}

// The tape head: a TEAC-shaped cover 2px from the screen's left edge, at the middle, its
// flat face towards the reels (Figma: Tape head). The tape runs down the screen's edge,
// behind the cover: it leaves each pack on its left side, goes round the outside of a
// roller (about a third of the way from its reel to the middle) and straight down between
// them. The runs to the packs are tangent, so they swing as the packs grow and shrink.
const picker = deck.querySelector("[data-picker]");
const headLabel = deck.querySelector("[data-head-label]");
const rollers = [...deck.querySelectorAll("[data-roller]")];
const TAPE_X = 4; // the tape's line down the edge
const ROLLER_X = 9; // rollers' centre (14 across, 2px from the edge); they lie over the tape
const ROLLER_R = ROLLER_X - TAPE_X; // where the tape bends round them
const TAPE_HALF = 1; // half the tape's width (styles.css .deck__tape)
const ROLLER_AT = 0.3; // from the reel's inner edge towards the middle
function rollerYs(h) {
  const edge = REEL_INSET + REEL_SIZE, mid = h / 2, off = mid - edge - ROLLER_AT * (mid - edge);
  return [mid - off, mid + off];
}

// The tangent where a tape leaves circle 1 and meets circle 2 with both on its left side
// (towards the screen's edge): [point on 1, point on 2, angle of the touch point]
function leftTangent(c1, r1, c2, r2) {
  const dx = c2[0] - c1[0], dy = c2[1] - c1[1], d = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx), spread = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
  const n1 = base + spread, n2 = base - spread;
  const n = Math.cos(n1) < Math.cos(n2) ? n1 : n2; // the normal pointing left
  return [[c1[0] + r1 * Math.cos(n), c1[1] + r1 * Math.sin(n)], [c2[0] + r2 * Math.cos(n), c2[1] + r2 * Math.sin(n)], n];
}
// points round a circle, from one angle to another (the short way)
function arcPoints(c, r, a0, a1) {
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(d) / 0.25)), out = [];
  for (let i = 1; i <= n; i++) out.push([c[0] + r * Math.cos(a0 + (d * i) / n), c[1] + r * Math.sin(a0 + (d * i) / n)]);
  return out;
}
// The tape's whole run from the top pack to the bottom one, as points
function tapeRun() {
  const [a, b] = reels;
  const [dx, dy] = glassDown();
  const cx = REEL_LEFT + CENTER + dx * PACK_DEPTH, [y1, y2] = rollerYs(deckH);
  const r1 = [ROLLER_X, y1], r2 = [ROLLER_X, y2];
  // the tape meets each pack as its outer wrap: its edge flush with the pack's, not half its
  // width sticking out past it
  const [t1, onR1, n1] = leftTangent([cx, a.y + CENTER + dy * PACK_DEPTH], a.drawR - TAPE_HALF, r1, ROLLER_R);
  const [onR2, t2, n2] = leftTangent(r2, ROLLER_R, [cx, b.y + CENTER + dy * PACK_DEPTH], b.drawR - TAPE_HALF);
  return [t1, onR1, ...arcPoints(r1, ROLLER_R, n1, Math.PI), ...arcPoints(r2, ROLLER_R, Math.PI, n2), t2];
}

// Tape start and end. The tape starts with a green leader too: at the top of the page it
// is the first part of the run, and scrolling winds it onto the top reel, as fast as the
// one at the end comes off the bottom reel.
//
// The tape ends in a green leader, as BASF's did. It comes off the bottom reel
// as you near the end of the page and runs up past the head, until all the tape in view
// is green. At the very bottom, the tape runs out, as on a real deck. In a blink its end leaves the bottom reel, shoots past the head and onto the top reel. Until
// then the tape held the two reel motors against each other; with nothing between them
// they run away: the top reel clockwise, the bottom one anticlockwise. They keep going
// until you scroll up, which threads the tape back and hands the reels back to the page.
const LEADER_COLOR = getComputedStyle(leaderTape).stroke;
const LEADER_FROM = 0.6, LEADER_TO = 0.08; // screens from the end of the page: green starts … fills the run
const LEADER_START = 0.4; // how much of the run is green at the top of the page, from the top reel down
const LEADER_SECONDS = 0.35; // the quickest it can run through, so a jump to the end still shows it
const LEADER_PULL = 110; // tape speed that keeps the reels turning while it does
const RUNOUT_SECONDS = 0.08, RETHREAD_SECONDS = 0.35;
const FREE_SPIN = [900, -1440]; // degrees a second: top clockwise, bottom anticlockwise
const SPIN_UP = [0.9, 0.4]; // seconds; the full top reel is heavier, so it is slower to speed up
const SPIN_DOWN = 0.12; // seconds; the returning tape brakes them
let tapeOut = false; // at the end of the page
let leader = 0; // how much of the run between the reels is green, from the bottom reel up
let startLeader = LEADER_START; // the same for the leader at the start, from the top reel down
let leaderPulling = false; // at the end of the page, but the leader is still running through
let runout = 0; // 0 threaded … 1 all on the top reel
let loose = 0; // 0 reels driven by the tape … 1 spinning free
const free = [0, 0]; // free spin of each reel, degrees a second

function updateTapeEnd(dt) {
  const left = geo.docH - geo.vh - scrollTop;
  const atEnd = left <= 2 && scrollTop > 0;
  const want = 1 - clamp01((left / geo.vh - LEADER_TO) / (LEADER_FROM - LEADER_TO));
  const most = reducedMotion.matches ? 1 : dt / LEADER_SECONDS;
  // the end is all leader, so it stays green until it is threaded again
  leader = runout > 0 ? 1 : leader + Math.min(most, Math.max(-most, want - leader));
  const wantStart = Math.max(0, LEADER_START - Math.max(0, scrollTop) / geo.vh / (LEADER_FROM - LEADER_TO));
  startLeader += Math.min(most, Math.max(-most, wantStart - startLeader));
  leaderPulling = atEnd && leader < 1;
  if (!tapeOut && atEnd && leader >= 1) {
    tapeOut = true;
  } else if (tapeOut && left > 12) {
    tapeOut = false;
  }
  if (reducedMotion.matches) {
    runout = tapeOut ? 1 : 0;
    loose = free[0] = free[1] = 0;
    return false;
  }
  runout = Math.min(1, Math.max(0, runout + (tapeOut ? dt / RUNOUT_SECONDS : -dt / RETHREAD_SECONDS)));
  const live = liveliness();
  loose += ((tapeOut ? 1 : 0) - loose) * (1 - Math.exp(-dt / 0.08));
  for (let i = 0; i < 2; i++) {
    if (drag?.reel === reels[i]) free[i] = 0; // held by hand
    else free[i] += ((tapeOut ? FREE_SPIN[i] * live : 0) - free[i]) * (1 - Math.exp(-dt / (tapeOut && live === 1 ? SPIN_UP[i] : SPIN_DOWN)));
  }
  // (once the tape is out the reels spin free while the page is used, then wind down)
  const spinning = Math.abs(free[0]) > 0.05 || Math.abs(free[1]) > 0.05;
  return (tapeOut && live > 0) || spinning || (tapeOut ? runout < 1 : runout > 0) ||
    Math.abs(loose - (tapeOut ? 1 : 0)) > 0.01 || leader !== want || startLeader !== wantStart;
}

// The tape with its end coming away: along its path while it is still past the first
// roller, then a loose tail that lashes about and is wound onto the top reel
function runoutPath(pts, f) {
  const total = pathLength(pts), length = total * (1 - runout ** 1.6);
  const t1 = pts[0], first = Math.hypot(pts[1][0] - t1[0], pts[1][1] - t1[1]);
  if (length >= first) return subPath(pts, 0, length, f);
  const slack = 1 - length / first; // 0 just off the roller … 1 wound on
  const dir = Math.atan2(pts[1][1] - t1[1], pts[1][0] - t1[0]);
  const lash = -0.5 * slack * (1.1 + Math.sin(slack * 16)); // away from the edge of the screen
  const at = (len, turn) => [t1[0] + len * Math.cos(dir + turn), t1[1] + len * Math.sin(dir + turn)];
  return `M ${f(t1)} Q ${f(at(length * 0.55, -lash * 0.25))} ${f(at(length, lash))}`;
}

function pathLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}
// the part of the run between two distances along it
function subPath(pts, from, to, f) {
  let d = "", run = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const s0 = Math.max(from, run), s1 = Math.min(to, run + len);
    if (s1 > s0 || (len === 0 && s0 === s1 && d)) {
      const lerpAt = (s) => (len ? [p[0] + ((q[0] - p[0]) * (s - run)) / len, p[1] + ((q[1] - p[1]) * (s - run)) / len] : p);
      d += d ? ` L ${f(lerpAt(s1))}` : `M ${f(lerpAt(s0))} L ${f(lerpAt(s1))}`;
    }
    run += len;
    if (run >= to) break;
  }
  return d || `M ${f(pts[0])}`;
}

function updateTape() {
  const pts = tapeRun();
  const f = (p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  setAttr(tape, "visibility", runout > 0 || leader >= 1 ? "hidden" : "visible");
  setAttr(startTape, "visibility", runout > 0 || startLeader <= 0 ? "hidden" : "visible");
  setAttr(leaderTape, "visibility", runout >= 1 || leader <= 0 ? "hidden" : "visible");
  if (runout > 0) {
    setAttr(leaderTape, "d", runoutPath(pts, f));
    return;
  }
  // each stretch of the run, as fractions of its length from the top reel down
  const L = pathLength(pts);
  const end = 1 - leader, begin = Math.min(startLeader, end);
  setAttr(startTape, "d", subPath(pts, 0, begin * L, f));
  setAttr(tape, "d", subPath(pts, begin * L, end * L, f));
  setAttr(leaderTape, "d", subPath(pts, end * L, L, f));
}

// The reels are clear plastic in three layers: the back flange, the tape pack and the front
// flange (Figma: Section 3). The back flange and the pack sit a little lower on the screen
// than the front one, whichever way the reel has turned.
const GLASS_DEPTH = 1.1; // back flange, in screen px
const PACK_DEPTH = 0.55; // tape pack, between the flanges
function glassDown() {
  return [0, 1];
}
function layoutGlass() {
  const [dx, dy] = glassDown();
  for (const reel of reels) {
    setAttr(reel.pack, "transform", `translate(${dx * PACK_DEPTH} ${dy * PACK_DEPTH})`);
    // the green leader stays centred on the reel, round its label, not lowered with the pack
    setAttr(reel.core, "cx", (CENTER - dx * PACK_DEPTH).toFixed(2));
    setAttr(reel.core, "cy", (CENTER - dy * PACK_DEPTH).toFixed(2));
    reel.lastAngle = null; // places the back flange again
  }
  updateRotation();
}

// The rollers turn with the tape that runs round them: rollerAngle follows the tape's travel
// (the tape bends round them at ROLLER_R). Their dot shows it.
let rollerAngle = 0;
const rollerDots = rollers.map((g) => g.querySelector("[data-roller-dot]"));
function moveTape(len) {
  rollerAngle = (rollerAngle + (len / ROLLER_R) * (180 / Math.PI)) % 360;
}

function updateRotation() {
  const turn = `rotate(${rollerAngle.toFixed(1)})`;
  for (const dot of rollerDots) setAttr(dot, "transform", turn);
  const [dx, dy] = glassDown();
  // the light comes from the screen's top left, so the sheen turns back as the reel turns
  const light = 0;
  for (const reel of reels) {
    const a = reel.angle.toFixed(1);
    if (a === reel.lastAngle) continue;
    reel.lastAngle = a;
    const turn = `rotate(${a} ${CENTER} ${CENTER})`;
    reel.body.setAttribute("transform", turn);
    reel.label.setAttribute("transform", turn);
    reel.back.setAttribute("transform", `translate(${dx * GLASS_DEPTH} ${dy * GLASS_DEPTH}) ${turn}`);
    reel.sheen.setAttribute("gradientTransform", `rotate(${(light - reel.angle).toFixed(1)} 0.5 0.5)`);
  }
}

// ---------- Motion loop ----------

let lastScrollY = window.scrollY;
let tapeSpeed = 0; // reel units per second; positive = tape winding onto the top reel
let lastTime = 0;
let rafId = 0;

function tick(now) {
  const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
  lastTime = now;

  const dy = scrollTop - lastScrollY;
  lastScrollY = scrollTop;
  const scrolled = (dy * TAPE_PER_SCROLL_PX) / dt;
  const targetSpeed = leaderPulling ? Math.max(scrolled, LEADER_PULL) : scrolled;

  // Ease towards the scroll speed; when scrolling stops this decays (coasting).
  tapeSpeed += (targetSpeed - tapeSpeed) * (1 - Math.exp(-dt / SMOOTHING_SECONDS));

  // touch tablets only turn the reels while scrolling; the packs and the tape
  // are set once the scroll stops (settleDeck)
  const lite = deckStill();
  const ending = lite ? false : updateTapeEnd(dt);
  if (!lite) {
    updatePacks();
    updateTape();
  }

  if (!reducedMotion.matches) {
    // the tape past the rollers (none once it has run out and the reels spin free)
    if (!lite) moveTape(tapeSpeed * (1 - loose) * dt);
    // Tape leaves both reels on their left side, so scrolling down spins both clockwise.
    reels.forEach((reel, i) => {
      const driven = (tapeSpeed / reel.radius) * (180 / Math.PI);
      reel.angle = (reel.angle + (driven * (1 - loose) + free[i] * loose) * dt) % 360;
    });
    updateRotation();
  }

  if (Math.abs(tapeSpeed) > 0.02 || dy !== 0 || ending) {
    rafId = requestAnimationFrame(tick);
  } else {
    tapeSpeed = 0;
    rafId = 0;
    lastTime = 0;
  }
}

// Touch tablets: while you scroll only the two reels turn (and coast to a stop); the tape
// and its packs, the costly part to redraw, stand still. Once the scroll stops, the packs
// (and the tape's end, at the foot of the page) are set to where the page is.
const deckStill = () => touchScreen;
let settleTimer = 0;
function settleDeck() {
  updateTapeEnd(10); // (a long step: straight to where it would end up)
  updatePacks();
  updateTape();
}

function start() {
  if (noDeck.matches) return;
  if (deckStill()) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settleDeck, 120);
  } else {
    // keep the tape packs in step with the scroll position even if the loop is idle
    updatePacks();
    updateTape();
  }
  if (!rafId) rafId = requestAnimationFrame(tick);
}

window.addEventListener("scroll", start, { passive: true });
onWake(() => { if (tapeOut && !rafId && !noDeck.matches) rafId = requestAnimationFrame(tick); });
function refreshDeck() {
  if (noDeck.matches) return;
  layout();
  updatePacks();
  updateTape();
}
window.addEventListener("resize", refreshDeck);
// (Safari changes the visible area without a window resize as its toolbars show or hide,
// and on a page brought back from the back/forward cache)
window.visualViewport?.addEventListener("resize", refreshDeck);
window.addEventListener("orientationchange", refreshDeck);
window.addEventListener("pageshow", refreshDeck);

refreshDeck();
updateRotation();
noDeck.addEventListener?.("change", refreshDeck);

// ---------- Tape deck: grab a reel to scroll ----------
// Drag either reel round like a real spool: clockwise winds the tape on and scrolls down,
// anticlockwise scrolls back up. The grabbed reel follows the hand exactly; the page moves
// by the tape that turn pulls through (angle × pack radius), geared down so a small reel
// isn't twitchy. The other reel follows at its own speed, and a flick keeps it coasting.

const DRAG_GEAR = 0.3; // page movement per turn, relative to real tape travel
const FLING_FRICTION = 4; // per second; higher stops a flick sooner

let drag = null;
let fling = { v: 0, raf: 0, last: 0 };

function reelCentre(reel) {
  return [REEL_LEFT + CENTER, reel.y + CENTER];
}

// pointer position in the deck's own coordinates (it may be turned and scaled on phones)
function deckPoint(e) {
  const m = deck.getScreenCTM();
  return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : new DOMPoint(e.clientX, e.clientY);
}

function scrollByTape(px) {
  const before = window.scrollY;
  window.scrollTo(0, before + px);
  scrollTop = window.scrollY;
  return scrollTop - before; // what actually moved (stops at the page ends)
}

// turn both reels by a length of tape (reel units), each at its own pack radius
function spinByTape(tapeLen) {
  for (const r of reels) r.angle = (r.angle + (tapeLen / r.radius) * (180 / Math.PI)) % 360;
  moveTape(tapeLen);
  lastScrollY = window.scrollY; // the motion loop shouldn't count this scroll again
  updatePacks();
  updateTape();
  updateRotation();
}

function stopFling() {
  cancelAnimationFrame(fling.raf);
  fling.raf = 0;
}

function flingTick(now) {
  const dt = fling.last ? Math.min(0.05, (now - fling.last) / 1000) : 1 / 60;
  fling.last = now;
  fling.v *= Math.exp(-FLING_FRICTION * dt);
  const moved = scrollByTape(fling.v * dt);
  spinByTape((moved * TAPE_PER_SCROLL_PX) / DRAG_GEAR);
  fling.raf = Math.abs(fling.v) > 20 && moved !== 0 ? requestAnimationFrame(flingTick) : 0;
}

for (const reel of reels) {
  reel.group.classList.add("deck__reel");
  // invisible disc so the open windows can be grabbed too
  const hit = document.createElementNS(SVG, "circle");
  hit.setAttribute("cx", CENTER); hit.setAttribute("cy", CENTER); hit.setAttribute("r", CENTER);
  hit.setAttribute("fill", "transparent"); hit.setAttribute("pointer-events", "all");
  reel.group.prepend(hit);
  reel.group.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    stopFling();
    const [cx, cy] = reelCentre(reel), pt = deckPoint(e);
    drag = { reel, id: e.pointerId, a: Math.atan2(pt.y - cy, pt.x - cx), v: 0, t: performance.now(), rest: 0 };
    reel.group.setPointerCapture(e.pointerId);
    deck.classList.add("is-dragging");
  });
  reel.group.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const [cx, cy] = reelCentre(drag.reel), pt = deckPoint(e);
    const a = Math.atan2(pt.y - cy, pt.x - cx);
    let da = a - drag.a;
    if (da > Math.PI) da -= 2 * Math.PI;
    if (da < -Math.PI) da += 2 * Math.PI;
    drag.a = a;
    // tape pulled through by this turn of the grabbed reel → pixels of scroll (geared)
    const want = ((da * drag.reel.radius) / TAPE_PER_SCROLL_PX) * DRAG_GEAR + drag.rest;
    const moved = scrollByTape(want);
    drag.rest = Math.abs(moved) < Math.abs(want) && Math.abs(want) < 1 ? want - moved : 0;
    if (moved !== 0 || Math.abs(want) < 1) spinByTape(da * drag.reel.radius); // reel stays under the hand
    const now = performance.now(), dt = Math.max(0.008, (now - drag.t) / 1000);
    drag.v += (moved / dt - drag.v) * 0.5;
    drag.t = now;
  });
  const end = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const idle = performance.now() - drag.t;
    fling.v = idle < 80 ? drag.v : 0; // a flick, not a slow stop
    drag = null;
    deck.classList.remove("is-dragging");
    if (Math.abs(fling.v) > 20) { fling.last = 0; fling.raf = requestAnimationFrame(flingTick); }
  };
  reel.group.addEventListener("pointerup", end);
  reel.group.addEventListener("pointercancel", end);
}
// a wheel or touch scroll takes over from a coasting flick
window.addEventListener("wheel", stopFling, { passive: true });
window.addEventListener("touchstart", stopFling, { passive: true });

// ---------- Rolling rings behind the portrait ----------
// White stepped rings (same construction as the Nashua cover): 7 bands × 4 quarters ×
// 6 steps = 168 separate pieces with a 0.5px gap between neighbours.
//  - Each quarter drifts with its band (alternating directions) and now and then slides
//    to a new position.
//  - Scrolling spins everything along with the tape.
//  - The mouse pushes nearby pieces outward on springs, and sweeping across the rings
//    swirls the quarters it passes in the direction of the movement.
// Drawn on a canvas: as SVG, every frame had to lay out and repaint 168 shapes.

const roll = document.querySelector(".roll");
const RC = 338.5; // centre of the 677×677 graphic
const R_INNER0 = 304.1, R_PITCH = 39.18, T_MIN = 14.1, T_MAX = 34.47, R_STEPS = 6;
const GAP = 0.5; // px between neighbouring pieces
const QUARTER_STARTS = [Math.PI, 1.5 * Math.PI, 0, 0.5 * Math.PI];
const SVG_NS = "http://www.w3.org/2000/svg";

// Pointer reaction tuning
const PUSH_RADIUS = 110; // px: how far the cursor's influence reaches
const PUSH_STRENGTH = 2600; // outward force on pieces under the cursor
const SPRING = 90, DAMPING = 11; // spring back to rest
const SWIRL_GAIN = 0.12; // how strongly a sweep of the mouse spins the quarters
const SWIRL_MAX = 60; // deg/s cap on any quarter's swirl
const SWIRL_DECAY = 1.4; // seconds for a swirl to mostly die out

function sector(ri, ro, a0, a1) {
  const p = (r, a) => `${(RC + r * Math.cos(a)).toFixed(2)} ${(RC + r * Math.sin(a)).toFixed(2)}`;
  return `M ${p(ro, a0)} A ${ro} ${ro} 0 0 1 ${p(ro, a1)} L ${p(ri, a1)} A ${ri} ${ri} 0 0 0 ${p(ri, a0)} Z`;
}

const RING_FILL = "rgba(255, 255, 255, 0.55)"; // overlapping pieces stack to ~0.8, so they read brighter
const quarters = [];
for (let band = 0; band < 7; band++) {
  const ri = R_INNER0 - band * R_PITCH;
  const drift = (band % 2 ? -1 : 1) * (2.5 + band * 1.1); // deg/s
  for (const a0 of QUARTER_STARTS) {
    const steps = [];
    for (let s = 0; s < R_STEPS; s++) {
      const ro = ri + T_MIN + ((T_MAX - T_MIN) * s) / (R_STEPS - 1);
      const half = GAP / 2 / ((ri + ro) / 2); // half the gap, as an angle at mid-radius
      const sa = a0 + (Math.PI / 2) * (s / R_STEPS) + half;
      const ea = a0 + (Math.PI / 2) * ((s + 1) / R_STEPS) - half;
      steps.push({ path: new Path2D(sector(ri, ro, sa, ea)), mid: (sa + ea) / 2, r: (ri + ro) / 2, u: 0, v: 0 });
    }
    quarters.push({ band, drift, steps, angle: 0, offset: 0, target: 0, swirl: 0 });
  }
}

// The canvas is drawn at its size on screen (CSS scales it), at most 2 pixels per px
const rollCtx = roll.getContext("2d");
function sizeRoll() {
  const k = roll.offsetWidth ? (rollRect?.width || roll.getBoundingClientRect().width) / roll.offsetWidth : 1;
  const px = Math.max(1, Math.round(677 * k * Math.min(2, window.devicePixelRatio || 1)));
  if (roll.width !== px) { roll.width = px; roll.height = px; drawRoll(); }
}
function drawRoll() {
  const k = roll.width / 677;
  rollCtx.setTransform(1, 0, 0, 1, 0, 0);
  rollCtx.clearRect(0, 0, roll.width, roll.height);
  rollCtx.fillStyle = RING_FILL;
  for (const q of quarters) {
    const a = (((q.angle + q.offset) % 360) * Math.PI) / 180;
    const c = Math.cos(a) * k, s = Math.sin(a) * k;
    // rotate about the centre, then scale to the canvas
    const e = RC * k - c * RC + s * RC, f = RC * k - s * RC - c * RC;
    for (const st of q.steps) {
      const dx = st.u ? st.u * Math.cos(st.mid) : 0, dy = st.u ? st.u * Math.sin(st.mid) : 0;
      rollCtx.setTransform(c, s, -s, c, e + c * dx - s * dy, f + s * dx + c * dy);
      rollCtx.fill(st.path);
    }
  }
}

// Pointer, in px relative to the ring centre (tracked page-wide)
const pointer = { x: 1e6, y: 1e6, vx: 0, vy: 0, t: 0, active: false };
let rollRect = null, rollRectShift = 0; // the ring's box on screen, measured with the layout (and the hero's slide then)
layoutListeners.push(() => { rollRect = roll.getBoundingClientRect(); rollRectShift = heroShift; sizeRoll(); });
window.addEventListener("pointermove", (e) => {
  if (!rollOn) return;
  const rect = rollRect || (rollRect = roll.getBoundingClientRect());
  if (!rect.width) return;
  // map back into the ring's own units (the stage may be stretched or shrunk)
  const x = ((e.clientX - rect.left) * 2 * RC) / rect.width - RC;
  const y = ((e.clientY - rect.top + heroShift - rollRectShift) * 2 * RC) / rect.height - RC;
  const now = performance.now(), dt = Math.max(8, now - pointer.t) / 1000;
  if (pointer.active) {
    pointer.vx += ((x - pointer.x) / dt - pointer.vx) * 0.5;
    pointer.vy += ((y - pointer.y) / dt - pointer.vy) * 0.5;
  }
  Object.assign(pointer, { x, y, t: now, active: true });
}, { passive: true });
document.addEventListener("pointerleave", () => { pointer.active = false; pointer.x = pointer.y = 1e6; });

const SHUFFLE_EVERY = [1.6, 3.2]; // seconds between random slides
const SLIDE_SECONDS = 0.7;
const SCROLL_SPIN = 0.43; // degrees per unit of tape speed
let nextShuffle = 1.2;
let rollLast = 0;

function shuffle() {
  const count = 1 + Math.floor(Math.random() * 3);
  for (let i = 0; i < count; i++) {
    const q = quarters[Math.floor(Math.random() * quarters.length)];
    const step = [45, 90, 90, 135, 180][Math.floor(Math.random() * 5)];
    q.target += Math.random() < 0.5 ? -step : step;
  }
}

// runs only while the rings are on screen (and the tab is visible)
// and not covered: once the 15 years box lies over the hero they were still drawn, unseen,
// every frame (updateStage sets rollCovered)
let rollOn = false, rollRaf = 0, rollCovered = false;
function rollWake() {
  // phones and touch tablets: still rings (drawn once, at layout); they don't animate
  if (deckMobile.matches || touchScreen) return;
  if (rollOn && !rollCovered && !rollRaf && !reducedMotion.matches) { rollLast = 0; rollRaf = requestAnimationFrame(rollTick); }
}
new IntersectionObserver(([e]) => {
  rollOn = e.isIntersecting;
  rollWake();
}).observe(roll);

function rollTick(now) {
  rollRaf = 0;
  if (!rollOn || rollCovered || reducedMotion.matches) return;
  const dt = rollLast ? Math.min(0.033, (now - rollLast) / 1000) : 1 / 60;
  rollLast = now;
  {
    const live = liveliness(now);
    if (live === 1) nextShuffle -= dt;
    if (nextShuffle <= 0) {
      shuffle();
      nextShuffle = SHUFFLE_EVERY[0] + Math.random() * (SHUFFLE_EVERY[1] - SHUFFLE_EVERY[0]);
    }
    // pointer velocity fades when the mouse stops
    pointer.vx *= Math.exp(-dt / 0.12);
    pointer.vy *= Math.exp(-dt / 0.12);
    const ease = 1 - Math.exp(-dt / (SLIDE_SECONDS / 4));
    const swirlFade = Math.exp(-dt / (SWIRL_DECAY / 3));

    for (const q of quarters) {
      const scrollSpin = tapeSpeed * SCROLL_SPIN * (q.band % 2 ? -1 : 1) * (1 + q.band * 0.15);
      q.offset += (q.target - q.offset) * ease;
      q.swirl *= swirlFade;
      const rot = q.angle + q.offset;
      const rotRad = (rot * Math.PI) / 180;

      for (const s of q.steps) {
        // world position of this piece (relative to the ring centre)
        const a = s.mid + rotRad;
        const px = s.r * Math.cos(a), py = s.r * Math.sin(a);
        const dx = px - pointer.x, dy = py - pointer.y;
        const e = Math.exp(-(dx * dx + dy * dy) / (PUSH_RADIUS * PUSH_RADIUS));
        const near = e > 0.02 ? e : 0;
        // outward push + spring back
        const acc = PUSH_STRENGTH * near - SPRING * s.u - DAMPING * s.v;
        s.v += acc * dt;
        s.u += s.v * dt;
        if (near > 0.02) {
          // tangential part of the mouse movement spins this quarter (deg/s)
          const tx = -Math.sin(a), ty = Math.cos(a);
          q.swirl += ((pointer.vx * tx + pointer.vy * ty) / s.r) * (180 / Math.PI) * near * SWIRL_GAIN * dt;
        }
        if (Math.abs(s.u) <= 0.01 && Math.abs(s.v) <= 0.01) s.u = s.v = 0;
      }
      q.swirl = Math.max(-SWIRL_MAX, Math.min(SWIRL_MAX, q.swirl));
      q.angle = (q.angle + (q.drift * live + scrollSpin + q.swirl) * dt) % 360;
    }
  }
  drawRoll();
  // at rest once the page has rested and nothing is still sliding, springing or swirling
  const settled = liveliness(now) === 0 && Math.abs(tapeSpeed) < 0.02 && quarters.every((q) =>
    Math.abs(q.target - q.offset) < 0.01 && Math.abs(q.swirl) < 0.01 && q.steps.every((s) => Math.abs(s.v) < 0.01)); // (pieces under a resting mouse stay pushed out)
  if (!settled) rollRaf = requestAnimationFrame(rollTick);
}
onWake(rollWake);

// ---------- Stage: the green hero becomes the black About sheet ----------
// Hero progress 0 → 1 over the first screen of scroll. Every sheet is a tape box lying
// on the desk, and the next one is tossed on top of the last:
//   the green hero box stays where it is and sinks a little into the desk, in the
//   shadow of the box coming in
//   the black 15 years box is thrown in from below: it starts tilted, a little larger
//   (closer to you, in the air) with a long loose shadow, slides up over the hero and
//   lands square in the sheets' frame, its shadow tightening as it touches down
// Logo and menu sit outside the stage and never move.

const THROW = [0.04, 0.96]; // hero progress over which the 15 years box flies in
const THROW_TILT = -7; // degrees, at the start of the throw
const THROW_LIFT = 0.06; // extra scale while in the air
const HERO_SINK = 0.95; // the hero's scale once it is covered
const HERO_SHADE = 0.55; // how dark the hero gets under the box

const stage = document.querySelector("[data-stage]");
const aboutSection = document.querySelector(".about");
const chrome = document.querySelector("[data-chrome]");
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const range = (p, a, b) => clamp01((p - a) / (b - a));
const easeIn = (t) => t * t;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;

const HEADER_FROM = 0.12; // hero progress at which the header pill blooms open

// on short screens the hero first slides up by tallExtra to show its foot (heroLift)
function heroProgress() {
  return clamp01((scrollTop - tallExtra) / geo.vh);
}
let heroSunk = false; // the hero, once 15 years has landed on it (Flights)
const heroLift = () => (heroShift ? `translateY(${-heroShift}px) ` : "");
// then 15 years, once it has landed, slides up the same way
const aboutPin = document.querySelector(".about__pin");
const aboutSheet = document.querySelector(".about__sheet");

// One box tossed onto the one before it, at toss progress t (0 entering the bottom of
// the screen, 1 landed). The scroll already carries it up the screen by `dist`; this
// adds the throw: it runs ahead early and slows to a stop, starts tilted and lifted with
// a long loose shadow, and straightens and settles as it touches down.
// The throw's shadow (--air) and the shade a landing box casts (--cover) are set only on
// the parts that use them: custom properties are inherited, so setting one on a whole card
// would restyle everything in it, every frame.
const partsOf = new WeakMap();
function setPart(el, name, value) {
  let parts = partsOf.get(el);
  if (!parts) {
    parts = { "--air": [...el.querySelectorAll(".box__shadow")], "--cover": [...el.querySelectorAll(".sheet-shade, .box__board")] };
    partsOf.set(el, parts);
  }
  for (const p of parts[name]) {
    if (value == null) p.style.removeProperty(name); else p.style.setProperty(name, value);
  }
}

// Phones and touch tablets: no throwing. Each card just slides up over the one before it
// with the scroll, the Work cases are open from the start, and one video plays at a time.
// (Tablets have the room, but not the graphics memory: thrown, every box was seven
// layers the size of the box. styles.css keeps their layers to the phones' few.)
const calm = () => deckMobile.matches || touchScreen;

// ---------- Flights ----------
// Wide screens with a mouse: once the page reaches a box's turn, the box is thrown in by
// itself, in FLY_MS, whether you keep scrolling or not. It starts below the screen tilted
// and lifted, with a long loose shadow, and lands square where the page has it (it goes
// on scrolling with the page meanwhile). Its content fades in as it touches down (measured:
// the fades cost no frames). Scroll
// back past that point and it is thrown back out, faster. These are Web Animations of
// transform and opacity only: the graphics card plays them on its own, so nothing the
// page's script does can make them stutter (as with Work's cases). A box only has a layer
// of its own while it flies; landed, it is a flat part of the page again (styles.css).
const FLY_MS = 750, TOUCHDOWN = 0.72, FADE_MS = 350, THROW_BACK = 1.8; // (rate of the throw out)
const throwing = () => !reducedMotion.matches && !calm();
// What fades in starts at this, not 0: the browser doesn't paint what can't be seen, so at
// 0 the content wasn't painted until its fade began, and was missing for the first frames.
// At this it is painted while the box flies, and still can't be seen.
const UNSEEN = 0.001;

// the throw, sampled: k is time (0…1); the easing is in the numbers
function throwFrames(drop) {
  const frames = [];
  for (let i = 0; i <= 24; i++) {
    const k = i / 24, slide = easeOutCubic(k), air = 1 - easeOutCubic(range(k, 0, 0.85));
    // tilt straightens out with a small overshoot as the corner catches the desk
    const tilt = THROW_TILT * (1 - easeOutCubic(range(k, 0, 0.9))) + 0.6 * Math.sin(Math.PI * range(k, 0.75, 1));
    frames.push({ k, slide, air, transform: `translateY(${((1 - slide) * drop).toFixed(1)}px) rotate(${tilt.toFixed(3)}deg) scale(${(1 + THROW_LIFT * air).toFixed(4)})` });
  }
  return frames;
}

// how far below its landing place a box starts: off the screen, tilt and all
const throwDrop = (el, top) => geo.vh - top + el.offsetWidth * 0.6 * Math.sin(-THROW_TILT * Math.PI / 180) + 40;

// sheet: what is thrown; content: what fades in, contentAt of the way through (at touchdown
// unless told otherwise); top(): where its top is on the screen now, without the throw; under(timing): animations of what it lands on (the
// box under it sinks and darkens); rest(on): the same, set still, once it has landed.
// (A finished animation that holds its end keeps its layers: so on landing they are all
// dropped, and what they held is set as plain style.)
function flight(sheet, { content, contentAt = TOUCHDOWN, origin, top, under = () => [], rest = () => {} }) {
  const shadow = sheet.querySelector(".box__shadow");
  const fading = content ? [...sheet.querySelectorAll(content)] : [];
  const f = { dir: 0, anims: [], landed: false };
  if (throwing()) sheet.classList.add("is-away"); // below the screen until its turn
  else { f.dir = 1; f.landed = true; }
  function build(drop) {
    for (const x of f.anims) x.cancel();
    const frames = throwFrames(drop), delay = FLY_MS * contentAt, total = Math.max(FLY_MS, delay + FADE_MS);
    const timing = { duration: FLY_MS, endDelay: total - FLY_MS, fill: "both" };
    sheet.style.transformOrigin = origin();
    f.anims = [
      sheet.animate(frames.map(({ k, transform }) => ({ offset: k, transform })), timing),
      shadow?.animate(frames.map(({ k, air }) => ({ offset: k, transform: `translate(${(air * 20).toFixed(1)}px, ${(air * 24).toFixed(1)}px)`, opacity: 1 - air * 0.4 })), timing),
      ...fading.map((el) => el.animate([{ opacity: UNSEEN }, { opacity: 1 }], { duration: FADE_MS, delay, endDelay: total - delay - FADE_MS, easing: "ease", fill: "both" })),
      ...under({ ...timing, easing: "cubic-bezier(0.33, 1, 0.68, 1)" }), // (easeOutCubic)
    ].filter(Boolean);
  }
  // in (1) or out (0)
  f.go = (want) => {
    f.isOff = false;
    if (want === f.dir) return;
    f.dir = want;
    f.landed = false;
    if (want && !f.anims.some((x) => x.playState === "running")) build(throwDrop(sheet, top())); // a fresh throw, from below the screen
    else if (!f.anims.length) { build(throwDrop(sheet, top())); for (const x of f.anims) x.finish(); rest(false); } // (thrown out from where it lies)
    sheet.classList.remove("is-away");
    for (const x of f.anims) { x.playbackRate = want ? 1 : -THROW_BACK; x.play(); }
    const mine = f.anims;
    Promise.all(mine.map((x) => x.finished)).then(() => {
      if (mine !== f.anims || f.dir !== want) return;
      if (want) rest(true); else sheet.classList.add("is-away");
      for (const x of f.anims) x.cancel();
      f.anims = [];
      f.landed = want === 1;
    }, () => {});
  };
  // phones, reduced motion: nothing is thrown, the box simply lies where the page has it
  f.off = () => {
    if (f.isOff) return;
    f.isOff = true;
    rest(false);
    for (const x of f.anims) x.cancel();
    f.anims = [];
    f.dir = 1;
    f.landed = true;
    sheet.classList.remove("is-away");
  };
  // waiting below, until its turn
  f.away = () => {
    f.isOff = false;
    if (f.dir === 0 && sheet.classList.contains("is-away")) return;
    rest(false);
    for (const x of f.anims) x.cancel();
    f.anims = [];
    f.dir = 0;
    f.landed = false;
    sheet.classList.add("is-away");
  };
  return f;
}

// the shade a landing box casts on the box under it, and the sides of that box
function shadeUnder(box, timing, to = HERO_SHADE) {
  const shade = box.querySelector(".sheet-shade"), board = box.querySelector(".box__board");
  return [
    shade?.animate([{ opacity: UNSEEN }, { opacity: to }], timing),
    board?.animate([{ opacity: UNSEEN }, { opacity: to }], { ...timing, pseudoElement: "::after" }),
  ];
}

function updateStage() {
  const p = heroProgress();
  heroShift = Math.min(Math.max(0, scrollTop), tallExtra);
  const aboutShift = Math.min(Math.max(0, scrollTop - tallExtra - geo.vh), tallExtra);
  if (aboutShift || aboutPin.style.transform) aboutPin.style.transform = aboutShift ? `translateY(${-aboutShift}px)` : "";
  const native = aboutNative();
  const t = range(p, ...THROW);
  if (native || reducedMotion.matches || calm()) aboutFlight.off(); // (nothing thrown)

  if (native) {
    // phones and tablets: nothing to move (styles.css, "15 years scrolls natively")
  } else if (reducedMotion.matches) {
    stage.style.transform = heroLift();
    stage.style.opacity = (1 - range(p, 0.2, 0.9)).toFixed(3);
    aboutSheet.style.transform = "";
    setPart(aboutSheet, "--air", null);
    aboutSheet.style.opacity = range(p, 0.3, 0.9).toFixed(3);
  } else if (calm()) {
    // phones: the 15 years card rises over the hero at the speed of the scroll
    stage.style.transform = heroLift();
    stage.style.opacity = (1 - range(p, 0.9, 1)).toFixed(3);
    setPart(stage, "--cover", null);
    aboutSheet.style.opacity = "";
    setPart(aboutSheet, "--air", null);
    aboutSheet.style.transform = t <= 0 ? `translateY(${geo.vh}px)`
      : t < 1 ? `translateY(${((1 - t) * geo.vh * 0.92).toFixed(1)}px)` : "";
  } else {
    // thrown in once you start to scroll (Flights); the hero sinks and darkens under it
    // as part of the throw, and goes once it is covered
    stage.style.transform = heroLift() + (heroSunk ? `scale(${HERO_SINK})` : "");
    stage.style.opacity = (1 - range(p, 0.9, 1)).toFixed(3);
    aboutSheet.style.opacity = "";
    aboutSheet.style.transform = "";
    if (p > THROW[0]) aboutFlight.go(1);
    else if (p <= 0) aboutFlight.go(0);
  }
  // the hero goes once it is covered (natively: once the box has scrolled up onto it)
  const covered = native ? scrollTop >= aboutLand : p >= 1;
  stage.style.visibility = covered ? "hidden" : "";
  if (rollCovered !== covered) { rollCovered = covered; rollWake(); }
  // while it flies in, the 15 years box is above the hero (natively it always is)
  if (!native) aboutSection.classList.toggle("is-flying", (p > 0 && p < 1) || aboutFlight.anims.length > 0 && !aboutFlight.landed);

  // header pill: blooms open as the box comes in over the vertical menu
  chrome.classList.toggle("is-compact", p > HEADER_FROM);
}

// Phones and touch tablets (but not short landscape screens, which slide the hero first):
// 15 years isn't moved by script. It starts a screen down the page and scrolls up over the
// hero, holds (sticky) and scrolls away, all by the browser itself, like My story. Its box
// is sized once, to the screen as it was at the last refit, so it doesn't resize (and get
// redrawn) whenever Safari's toolbar shows or hides.
function aboutNative() {
  return calm() && !tallExtra && !reducedMotion.matches;
}
let aboutLand = 0; // scroll at which the box has landed (its section's top padding)
function setAboutNative() {
  const on = aboutNative();
  document.documentElement.classList.toggle("is-native-about", on);
  document.documentElement.style.setProperty("--fit-h", `${fittedH}px`);
  // the space under the box, read once (it includes the home bar's safe area, which Safari
  // changes as its toolbar shows or hides)
  document.documentElement.style.removeProperty("--fit-bottom");
  if (on) document.documentElement.style.setProperty("--fit-bottom", getComputedStyle(aboutSheet).bottom);
  if (on) {
    // nothing script-moved is left over from another layout
    for (const el of [stage, aboutSheet]) { el.style.transform = ""; el.style.opacity = ""; }
    setPart(stage, "--cover", null);
    setPart(aboutSheet, "--air", null);
    aboutSection.classList.remove("is-flying");
  }
  aboutLand = on ? parseFloat(getComputedStyle(aboutSection).paddingTop) || geo.vh : 0;
}
setAboutNative();
onRefit(setAboutNative);
reducedMotion.addEventListener?.("change", setAboutNative);

const storySheet = document.querySelector(".story__sheet");
// 15 years has no title on show: its first line, printed on the box's black band, comes with it
const aboutFlight = flight(aboutSheet, {
  content: ".about__text > p:not(.about__lead), .about__lead .ink, .about__content > .ink, .reel-graph",
  origin: () => "40% 100%",
  top: () => frameTopScrolled(),
  under: (timing) => [
    stage.animate([{ transform: "scale(1)" }, { transform: `scale(${HERO_SINK})` }], { ...timing, composite: "add" }),
    ...shadeUnder(stage, timing),
  ],
  rest: (on) => { heroSunk = on; setPart(stage, "--cover", on ? String(HERO_SHADE) : null); queueStage(); },
});
stage.style.transformOrigin = "50% 50%";

let stageQueued = false;
function queueStage() {
  if (stageQueued) return;
  stageQueued = true;
  requestAnimationFrame(() => {
    stageQueued = false;
    updateStage();
  });
}

window.addEventListener("scroll", queueStage, { passive: true });
window.addEventListener("resize", queueStage);
reducedMotion.addEventListener?.("change", queueStage);
updateStage();

// ---------- 15 years: the particle graph fans out ----------
// The section is pinned behind the hero from the top; it shows once the hero has grown
// into it (1 screen of scroll), with all its text in place. From the moment the box
// appears until the end of the next screen, the faint particles slide out of the bold one
// to their places, rolling as they go.

const ABOUT_DESIGN_W = 1311, ABOUT_DESIGN_H = 888;

// The card grid (styles.css, "Card grid") on the two cards that are drawn at their design
// size and scaled to fit (k). Their height sets the scale, but their columns still run the
// full width of the card, with the same margins and gutters on screen as Work and Articles.
const cardVar = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
function setCardGrid(set, sw, k, designW) {
  const spare = sw - designW * k;
  set("--w", `${(sw / k).toFixed(2)}px`);
  set("--m", `${(cardVar("--card-side") / k).toFixed(2)}px`);
  set("--g", `${(cardVar("--card-gutter") / k).toFixed(2)}px`);
  // the handwriting isn't on the grid: it stays where it was when the card was centred
  set("--note-x", `${spare > 60 ? (spare / 2 / k).toFixed(2) : 0}px`);
}
const ABOUT_FROM = THROW[0], ABOUT_TO = 2; // in screens of scroll: the box appears … all spread out
const GRAPH_ANCHOR = 525; // bold reel centre (SVG units); the others start stacked on it
const GRAPH_START = 0.06; // how far apart they start (fraction of their final distance)
const GRAPH_REEL_R = 150;
// no exit of its own: the section stays pinned while the Work box is tossed on top of it

const aboutContent = document.querySelector("[data-about-content]");

const graph = document.querySelector("[data-reel-graph]");
const graphSvg = graph.querySelector("svg");
const graphReels = [...graph.querySelectorAll("[data-graph-reel]")].map((g) => ({
  g, cx: +g.dataset.cx,
  x: +g.dataset.cx, angle: 0, // place along the axle and roll (SVG units / degrees)
  ox: 0, oy: 0, vx: 0, vy: 0, // springy push from the pointer (screen px)
}));
const graphLinks = [...graph.querySelectorAll("[data-link]")].map((c) => ({ c, x: +c.getAttribute("cx"), at: +c.getAttribute("cx") }));
const graphAxles = { x1: 130, x2: 475 };

// The graph is drawn on a canvas. The SVG in the page is only where its shapes are read
// from: as SVG, all ~90 of them were laid out and painted again on every frame of scroll,
// which phones couldn't keep up with.
// Phones and touch tablets (same query as styles.css) don't animate the graph: it is one
// still picture of how it ends (assets/graph/reel-graph.png, made from this SVG), and
// nothing here runs for it.
const graphPictures = matchMedia("(max-width: 700px), (pointer: coarse)");
const GRAPH_PAD = 80; // SVG units of canvas round the viewBox: reels and pushed particles reach past it
const graphCanvas = document.createElement("canvas");
graphCanvas.className = "reel-graph__canvas";
graphCanvas.setAttribute("aria-hidden", "true");
graph.append(graphCanvas);
const graphCtx = graphCanvas.getContext("2d");
if (graphPictures.matches) graphCanvas.width = graphCanvas.height = 0;
function graphMode() {
  graphRes = 0;
  if (graphPictures.matches) graphCanvas.width = graphCanvas.height = 0; // no canvas memory
  sizeGraphCanvas();
  aboutDone = -1; // (drawn again at the current spread)
  queueAbout();
}
graphPictures.addEventListener?.("change", graphMode);
// (read from the SVG the first time the canvas is drawn: phones and tablets never do)
let graphShapes = null;
const readGraphShapes = () => [...graphSvg.querySelectorAll("line, circle, path")].map((el) => {
  const n = (name, d) => (el.hasAttribute(name) ? +el.getAttribute(name) : d);
  const reelG = el.closest("[data-graph-reel]");
  return {
    el, tag: el.tagName.toLowerCase(),
    reel: reelG ? graphReels.find((r) => r.g === reelG) : null,
    link: graphLinks.find((l) => l.c === el) || null,
    axle: el.hasAttribute("data-axle-line"),
    path: el.tagName.toLowerCase() === "path" ? new Path2D(el.getAttribute("d")) : null,
    cx: n("cx", 0), cy: n("cy", 0), r: n("r", 0), y: n("y1", 0),
    color: el.getAttribute("stroke") || "#A1FF82", alpha: n("stroke-opacity", 1), width: n("stroke-width", 1),
    join: el.getAttribute("stroke-linejoin") || "miter", cap: el.getAttribute("stroke-linecap") || "butt",
  };
});
let graphRes = 0; // canvas px per SVG unit

// sized to the graph's place on screen (called by the layout)
function sizeGraphCanvas() {
  graph.classList.toggle("is-drawn", !graphPictures.matches);
  if (graphPictures.matches) return;
  const res = Math.min(graphK * Math.min(devicePixelRatio || 1, 3), 4);
  if (Math.abs(res - graphRes) < 0.01) return;
  graphRes = res;
  graphCanvas.width = Math.round((675 + 2 * GRAPH_PAD) * res);
  graphCanvas.height = Math.round((300 + 2 * GRAPH_PAD) * res);
  renderGraph();
}

// SVG offset from a screen offset: the graph is scaled, and turned 90° clockwise on wide
// screens (lying flat on narrow ones)
function renderGraph() {
  if (graphPictures.matches || !graphRes) return;
  const k = graphScale(), c = graphCtx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, graphCanvas.width, graphCanvas.height);
  let inReel; // (undefined, so the first shapes, the axle and links, get the scale too)
  graphShapes ||= readGraphShapes();
  for (const s of graphShapes) {
    if (s.reel !== inReel) {
      inReel = s.reel;
      c.setTransform(graphRes, 0, 0, graphRes, GRAPH_PAD * graphRes, GRAPH_PAD * graphRes);
      if (inReel) {
        const r = inReel;
        c.translate(r.x - r.cx + (graphUpright ? r.oy : r.ox) / k, (graphUpright ? -r.ox : r.oy) / k);
        c.translate(r.cx, 150);
        c.rotate((r.angle * Math.PI) / 180);
        c.translate(-r.cx, -150);
      }
    }
    c.strokeStyle = s.color;
    c.globalAlpha = s.alpha;
    c.lineWidth = s.width;
    c.lineJoin = s.join;
    c.lineCap = s.cap;
    if (s.path) { c.stroke(s.path); continue; }
    c.beginPath();
    if (s.axle) { c.moveTo(graphAxles.x1, s.y); c.lineTo(graphAxles.x2, s.y); }
    else if (s.tag === "circle") c.arc(s.link ? s.link.at : s.cx, s.cy, s.r, 0, Math.PI * 2);
    c.stroke();
  }
  c.globalAlpha = 1;
}
let graphK = 1; // screen px per graph unit, set by the layout (fitAbout)
function graphScale() {
  return graphK;
}

// Layout. Wide landscape screens: the Figma layout (1311 × 966) scaled to fit.
// Anything narrower or portrait: a fluid column beside the menu (tablets) or below it
// (phones); the text size is fitted to the room left, and the graph lies flat under it.
const ABOUT_FLUID_BELOW = 1000; // sheet width (px) under which the fluid layout is used
const ABOUT_FONT_MAX = 36, ABOUT_FONT_MIN = 16;
let ABOUT_PAD = 24; // the cards' side padding
const aboutBlock = document.querySelector(".about__block");
const aboutText = document.querySelector(".about__text");
let graphUpright = true; // turned 90° (design) or lying flat (fluid)

function layOutAbout() {
  const sw = aboutSheet.clientWidth, sh = aboutSheet.clientHeight;
  ABOUT_PAD = cardVar("--card-side");
  const fluid = sw < ABOUT_FLUID_BELOW || sw / sh < 1.15;
  aboutContent.classList.toggle("is-fluid", fluid);
  const set = (k, v) => aboutContent.style.setProperty(k, v);
  if (!fluid) {
    graphUpright = true;
    graph.style.transform = "";
    const k = Math.min(sw / ABOUT_DESIGN_W, sh / ABOUT_DESIGN_H);
    set("--about-scale", k.toFixed(4));
    graphK = k;
    setCardGrid(set, sw, k, ABOUT_DESIGN_W);
    return;
  }

  // the header sits above the sheet now, so the column runs the sheet's full width
  const left = ABOUT_PAD, top = ABOUT_PAD;
  const colW = sw - left - ABOUT_PAD, colH = sh - top - ABOUT_PAD;
  set("--col-left", `${left}px`); set("--col-top", `${top}px`);

  // largest text size that fits a box (shrinks one px at a time from the design size)
  const fit = (w, h) => {
    set("--col-width", `${w}px`);
    let f = ABOUT_FONT_MAX;
    set("--about-font", `${f}px`);
    while (f > ABOUT_FONT_MIN && (aboutBlock.offsetHeight > h || aboutText.scrollWidth > w + 1)) {
      f -= 1; set("--about-font", `${f}px`);
    }
    return f;
  };

  // A: graph lying flat under the text (at most 560 wide, a third of the height)
  const fw = Math.min(colW, 560, (sh * 0.3 * 675) / 300), fh = (fw * 300) / 675;
  // B: graph upright beside the text (full column height, at most 40% of its width)
  let uw = (colH * 300) / 675; uw = Math.min(uw, colW * 0.4);
  const uh = (uw * 675) / 300, textW = colW - uw - ABOUT_PAD;
  const fontA = fit(colW, colH - fh - ABOUT_PAD);
  const fontB = textW >= 260 ? fit(textW, colH) : 0;

  if (fontB > fontA) {
    graphUpright = true;
    fit(textW, colH);
    const k = uw / 300;
    set("--graph-left", `${left + colW - uw}px`);
    set("--graph-top", `${top + (colH - uh) / 2}px`);
    graph.style.transform = `translateX(${uw.toFixed(1)}px) rotate(90deg) scale(${k.toFixed(4)})`;
    graphK = k;
  } else {
    graphUpright = false;
    fit(colW, colH - fh - ABOUT_PAD);
    set("--graph-left", `${left}px`);
    set("--graph-top", `${top + aboutBlock.offsetHeight + ABOUT_PAD}px`);
    graph.style.transform = `scale(${(fw / 675).toFixed(4)})`;
    graphK = fw / 675;
  }
}

// The black band is part of the box, under its grain, wear and bends, so it can't be the
// paragraph's own background: it is given the paragraph's place. Offsets, not
// getBoundingClientRect(): they leave out the toss.
const aboutBox = document.querySelector(".box--intro");
const aboutLead = document.querySelector(".about__lead");
function fitAbout() {
  layOutAbout();
  sizeGraphCanvas();
  const k = aboutContent.classList.contains("is-fluid") ? 1
    : parseFloat(aboutContent.style.getPropertyValue("--about-scale"));
  const set = (name, n) => aboutBox.style.setProperty(name, `${(n * k).toFixed(2)}px`);
  set("--band-top", aboutBlock.offsetTop + aboutLead.offsetTop);
  set("--band-width", aboutBlock.offsetLeft + aboutLead.offsetLeft + aboutLead.offsetWidth);
  set("--band-height", aboutLead.offsetHeight);
}

let aboutDone = -1; // the spread last drawn
function updateAbout() {
  if (graphPictures.matches) return; // a still picture there
  const s = reducedMotion.matches ? 1
    : range((scrollTop - tallExtra) / geo.vh, ABOUT_FROM, ABOUT_TO);
  if (s === aboutDone) return; // past the end (or before the start): nothing moves
  aboutDone = s;

  const spread = lerp(GRAPH_START, 1, s + s * s - s * s * s); // moves at once, settles gently
  const at = (x) => GRAPH_ANCHOR - (GRAPH_ANCHOR - x) * spread;
  for (const r of graphReels) {
    r.x = at(r.cx);
    // rolling: the turn matches the distance travelled; the bold particle turns with them
    const travel = r.cx === GRAPH_ANCHOR ? (GRAPH_ANCHOR - 150) * spread * 0.5 : GRAPH_ANCHOR - r.x;
    r.angle = (-travel / GRAPH_REEL_R) * (180 / Math.PI);
  }
  for (const l of graphLinks) l.at = at(l.x);
  graphAxles.x1 = at(130);
  graphAxles.x2 = at(475);
  renderGraph();
}

let aboutQueued = false;
function queueAbout() {
  if (aboutQueued || graphPictures.matches) return; // (a still picture on phones and tablets)
  aboutQueued = true;
  requestAnimationFrame(() => { aboutQueued = false; updateAbout(); });
}
window.addEventListener("scroll", queueAbout, { passive: true });
onRefit(() => { fitAbout(); aboutDone = -1; queueAbout(); });
reducedMotion.addEventListener?.("change", queueAbout);
fitAbout();
updateAbout();
// text size is fitted by measuring, so redo it once the display font has loaded
document.fonts?.ready.then(() => { fitAbout(); aboutDone = -1; updateAbout(); });

// ---------- Work: cases open one after another ----------
// The cases arrive closed. The first opens once its top scrolls above the middle of the
// screen; each next one opens once the case before it is open and partly scrolled off the
// top. Open cases stay open, and only close again if you scroll back the way you came.
const CASE_OPEN_AT = 0.55, CASE_CLOSE_AT = 0.68; // first case: fractions of the screen height
const PREV_OFF = 0.2, PREV_BACK = 0.05; // next cases: how much of the one before is off the top
const workSection = document.querySelector(".work");
const cases = [...document.querySelectorAll("[data-case]")];
const workLink = document.querySelector(".chrome .nav__link[href=\"#work\"]");
const storySection = document.querySelector(".story");
const storyLink = document.querySelector(".chrome .nav__link[href=\"#about\"]");
const articlesSection = document.querySelector(".articles");
const articlesLink = document.querySelector(".chrome .nav__link[href=\"#articles\"]");
function markLink(link, on) {
  if (!link) return;
  link.classList.toggle("is-active", on);
  if (on) link.setAttribute("aria-current", "location"); else link.removeAttribute("aria-current");
}
// Work is tossed onto the pinned 15 years box, then scrolls right off. About is tossed in
// after it, onto the bare desk: the gap between them (.story) keeps it clear of Work
const frameTopScrolled = () => {
  if (!geo.ready) measureLayout();
  return geo.frameTop;
};
// My story's top on screen: in the flow, or held by sticky on narrow screens
function storyTopOnScreen() {
  const s = geo.sections.get(storySection), top = s.top - scrollTop;
  return s.fluid ? Math.max(Math.min(0, geo.vh - s.h), top) : top;
}
// On narrow screens My story is taller than the screen: it scrolls to its end, then holds
// there (sticky) while Articles is tossed onto it
function stickStory() {
  storySection?.style.setProperty("--story-stick", `${Math.min(0, geo.vh - storySection.offsetHeight)}px`);
}
new ResizeObserver(stickStory).observe(storySection);
window.addEventListener("resize", stickStory);
stickStory();
// Phones: Work holds at its end the same way while My story comes up over it (styles.css)
function stickWork() {
  workSection.style.setProperty("--work-stick", `${Math.min(0, geo.vh - workSection.offsetHeight)}px`);
}
new ResizeObserver(stickWork).observe(workSection);
window.addEventListener("resize", stickWork);
stickWork();

// where on the screen a box's top has to come up to for it to be thrown in (and back
// down to, for it to be thrown out again)
const THROW_AT = 0.35, UNTHROW_AT = 0.5;
// Articles goes on scrolling as it lands, so it comes sooner, its content with it: later, its
// title and first articles had scrolled off before they showed
const ARTICLES_AT = 0.5, ARTICLES_BACK = 0.65, ARTICLES_CONTENT_AT = 0.2;
const storyFlight = flight(storySheet, {
  content: ".story__grooves, .story__title .ink, .story__text, .story__portrait, .story__rule--bottom",
  origin: () => "40% 100%",
  top: () => storyTopOnScreen() + frameTopScrolled(),
  rest: () => queueWork(), // Articles may be waiting for it to land
});
const articlesFlight = flight(articlesSection, {
  content: ".articles__count, .articles__list, .articles__cta, .talk, .articles > .ink",
  contentAt: ARTICLES_CONTENT_AT,
  origin: () => `40% ${(geo.vh - frameTopScrolled()).toFixed(0)}px`,
  top: () => flowTop(articlesSection) - scrollTop,
  under: (timing) => shadeUnder(storySheet, timing),
  rest: (on) => setPart(storySheet, "--cover", on ? String(HERO_SHADE) : null),
});
function updateTosses() {
  const H = geo.vh, ft = frameTopScrolled();
  // Work isn't thrown: it has no box, and follows 15 years up the screen with the scroll
  // About: its sheet lands when the section's top reaches the top of the screen. It is
  // thrown from wherever it is when it is allowed to show (normally the bottom of the
  // screen; higher up if you scrolled faster than the last case finished opening)
  const storyTop = storyTopOnScreen();
  // phones: Work is held under My story (styles.css); once covered it is put away
  const workHidden = calm() && storyTop <= 0;
  if (workHidden !== (workSection.style.visibility === "hidden")) {
    workSection.style.visibility = workHidden ? "hidden" : "";
    queueMicrotask(syncVideos); // its video stops while it is put away (an observer still counts it as seen)
  }
  const articlesTop = flowTop(articlesSection) - scrollTop;
  const ta = clamp01((H - articlesTop) / (H - ft));
  if (throwing()) {
    // My story is thrown in once Work has gone and its top is THROW_AT up the screen;
    // Articles once its top is ARTICLES_AT up it (both then go on with the page)
    const ready = storySection.classList.contains("is-ready");
    if (ready && storyTop <= H * THROW_AT) storyFlight.go(1);
    else if (storyTop > H * UNTHROW_AT) storyFlight.go(0);
    // (not while My story is still landing: two boxes in the air at once dropped frames. By
    // THROW_AT it comes anyway, for a jump from the menu)
    if (articlesTop <= H * (storyFlight.landed ? ARTICLES_AT : THROW_AT)) articlesFlight.go(1);
    else if (articlesTop > H * ARTICLES_BACK) articlesFlight.go(0);
  } else {
    storyFlight.off();
    articlesFlight.off();
    setPart(storySheet, "--cover", "0");
  }
  // My story goes once Articles covers it (and has landed)
  const gone = ta >= 1 && articlesFlight.landed;
  storySection.style.opacity = ta > 0.9 && articlesFlight.landed ? (1 - range(ta, 0.9, 1)).toFixed(3) : "";
  storySection.style.visibility = gone ? "hidden" : "";
}

// About only shows once every case is open and none is still growing: until then it is
// hidden, so the cases opening (which pushes it down) can't make it jump on screen
let casesMoving = 0, casesChangedAt = 0;
cases.forEach((c) => {
  c.addEventListener("transitionrun", (e) => { if (e.target === c) casesMoving++; });
  const done = (e) => { if (e.target === c) { casesMoving = Math.max(0, casesMoving - 1); queueWork(); } };
  c.addEventListener("transitionend", done);
  c.addEventListener("transitioncancel", done);
});
// Opening or closing a case changes its layout in one step; then what moved (its media,
// its text, the rule under it and the cases below) is slid from where it was, with
// transforms the GPU runs on its own. (Animating the columns and heights laid the page
// out and repainted the whole Work box on every frame.) The media grows from its top left
// corner; on tablets, where it sits above the text, it is uncovered from the top.
const CASE_MS = 800, CASE_EASE = "cubic-bezier(0.65, 0, 0.35, 1)";
for (const c of cases) c.append(Object.assign(document.createElement("i"), { className: "case__rule" }));
function setCaseOpen(c, open) {
  if (c.classList.contains("is-open") === open) return;
  casesChangedAt = performance.now();
  if (reducedMotion.matches || calm() || rehearsing || !c.animate) { c.classList.toggle("is-open", open); return; }
  const media = c.querySelector(".case__media"), body = c.querySelector(".case__body");
  // each part, with the part it lies in (it moves by the rest). The results and the pill sit
  // at the foot of the case, so they come down with its end. A slide still running (from
  // the case before opening) carries on: the new one is added to it, so they stay in step.
  const parts = [[media], [body], [c.querySelector(".case__more"), body], [c.querySelector(".case__rule")],
    ...cases.slice(cases.indexOf(c) + 1).map((n) => [n])];
  const was = parts.map(([el]) => el.getBoundingClientRect());
  c.classList.toggle("is-open", open);
  const anims = [];
  const now = parts.map(([el]) => el.getBoundingClientRect());
  const moved = (k) => [was[k].left - now[k].left, was[k].top - now[k].top];
  parts.forEach(([el, inside], k) => {
    const a = was[k], b = now[k];
    const [px, py] = inside ? moved(parts.findIndex(([p]) => p === inside)) : [0, 0];
    const dx = a.left - b.left - px, dy = a.top - b.top - py;
    let from, to = { transform: "none" };
    if (el === media) {
      if (!open || b.width < 1 || b.height < 1) return; // closing: it fades as it goes
      if (a.width < 1) from = { transform: `translate(${dx}px, ${dy}px) scale(0.001)` };
      else if (a.height < 1) { from = { clipPath: "inset(0 0 100% 0)" }; to = { clipPath: "inset(0 0 0 0)" }; }
      else if (Math.abs(a.width - b.width) > 0.5) from = { transform: `translate(${dx}px, ${dy}px) scale(${a.width / b.width}, ${a.height / b.height})` };
      else return;
    } else {
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      from = { transform: `translate(${dx}px, ${dy}px)` };
    }
    anims.push(el.animate([from, to], { duration: CASE_MS, easing: CASE_EASE, composite: "add" }));
  });
  if (!anims.length) return;
  casesMoving++;
  Promise.all(anims.map((x) => x.finished.catch(() => {}))).then(() => { casesMoving = Math.max(0, casesMoving - 1); queueWork(); });
}

function storyReady() {
  return reducedMotion.matches || (casesMoving === 0 && performance.now() - casesChangedAt > 150 &&
    cases.every((c) => c.classList.contains("is-open")));
}

function updateWork() {
  const H = geo.vh;
  // The last cases open a little early, one at a time, as Work's end comes near the screen,
  // so Work has stopped growing well before About can come up. An open case only closes
  // again once Work would still end below the screen without it. (Work's end is measured
  // from About, as Work itself is moved about while it is tossed.)
  if (!geo.ready) measureLayout();
  const workEnd = storyTopOnScreen() - geo.sections.get(storySection).mt;
  const workTop = flowTop(workSection) - scrollTop;
  let openedAtEnd = false; // one case per pass at the end, so Work grows a step at a time
  // phones: every case is open from the start, nothing opens as you scroll
  if (calm()) for (const c of cases) setCaseOpen(c, true);
  if (!calm()) cases.forEach((c, i) => {
    const open = c.classList.contains("is-open");
    let want;
    if (i === 0) {
      const top = workTop + geo.cases[0].top;
      want = open ? top <= H * CASE_CLOSE_AT : top <= H * CASE_OPEN_AT;
    } else {
      const prev = cases[i - 1], m = geo.cases[i - 1], r = { top: workTop + m.top, height: m.h };
      const nearEnd = open ? workEnd - geo.cases[i].h * 0.7 <= H * 1.6 : !openedAtEnd && casesMoving === 0 && workEnd <= H * 1.1;
      want = prev.classList.contains("is-open") &&
        (nearEnd || (open ? r.top <= -r.height * PREV_BACK : r.top <= -r.height * PREV_OFF));
      if (want && !open && nearEnd) openedAtEnd = true;
    }
    if (want !== open) setCaseOpen(c, want);
  });
  syncVideos();
  // (once My story has been thrown in it stays shown, even while a case above it settles:
  // that hid it and threw it back out for a moment)
  storySection?.classList.toggle("is-ready", storyReady() || (throwing() && storyFlight.dir === 1));
  updateTosses();
  // the menu marks the section in the middle of the screen
  // (covered sections can still be stuck there, so it is the last one to reach the middle)
  const reached = [[articlesSection, articlesLink], [storySection, storyLink], [workSection, workLink]]
    .find(([section]) => flowTop(section) - scrollTop <= H * 0.5)?.[1];
  for (const link of [workLink, storyLink, articlesLink]) markLink(link, link === reached);
}

// videos: only the one in focus plays, while its case is open and on screen (never with
// reduced motion). On phones a video well off the screen also lets go of its file and
// frames (they come back from the cache): phones have little memory, and Safari reloads
// a page that uses too much.
const caseVideos = cases.map((c) => ({ c, v: c.querySelector("[data-case-video]"), seen: false, near: false }));
// Each video lists a small phone file (1000x800, 30 fps) and the full one. The first whose
// media matches is picked once, here, and set as its src: syncVideos adds and drops the src.
for (const { v } of caseVideos) {
  if (!v) continue;
  const sources = [...v.querySelectorAll("source")];
  const pick = sources.find((s) => !s.media || matchMedia(s.media).matches) || sources.at(-1);
  if (pick) {
    v.dataset.src = pick.getAttribute("src");
    sources.forEach((s) => s.remove());
    if (!calm()) v.setAttribute("src", v.dataset.src);
  } else v.dataset.src = v.getAttribute("src");
}
const videoSeen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const item = caseVideos.find((x) => x.c === e.target);
    if (item) item.seen = e.isIntersecting;
  }
  syncVideos();
}, { threshold: 0.15 });
const videoNear = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const item = caseVideos.find((x) => x.c === e.target);
    if (item) item.near = e.isIntersecting;
  }
  syncVideos();
}, { rootMargin: calm() ? "50% 0px" : "100% 0px" }); // phones keep fewer videos loaded at once
caseVideos.forEach((x) => { if (x.v) { videoSeen.observe(x.c); videoNear.observe(x.c); } });

// Phones and tablets download each video themselves, whole, once it is within two screens,
// and play it from memory: Safari on iPhone ignores preload and only starts fetching on
// play(), which left the poster up for ~2 s. (The phone files are 1.4–2.4 MB.)
// One at a time, in page order from the one asked for, so the next video down comes first.
let videoFetching = false;
function fetchVideo(item) {
  if (item.url) return;
  item.wanted = true;
  if (videoFetching) return;
  const next = caseVideos.find((x) => x.v && x.wanted && !x.url)
    || caseVideos.slice(caseVideos.indexOf(item)).find((x) => x.v && !x.url);
  if (!next) return;
  videoFetching = true;
  fetch(next.v.dataset.src)
    .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
    .then((blob) => { next.url = URL.createObjectURL(blob); })
    .catch(() => { next.url = next.v.dataset.src; }) // played from the network then
    .finally(() => {
      videoFetching = false;
      syncVideos();
      const after = caseVideos.slice(caseVideos.indexOf(next) + 1).find((x) => x.v && !x.url);
      if (after) fetchVideo(after); // and on down the page
    });
}
if (calm()) {
  const videoAhead = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const item = caseVideos.find((x) => x.c === e.target);
      if (item && e.isIntersecting) fetchVideo(item);
    }
  }, { rootMargin: "200% 0px" });
  caseVideos.forEach((x) => { if (x.v) videoAhead.observe(x.c); });
}
function syncVideos() {
  // only the video in focus plays: of the open ones on screen, the one whose middle is
  // nearest the middle of the screen (only those on screen are measured)
  if (rehearsing) return; // (no video plays behind the welcome)
  let focus = null;
  if (!reducedMotion.matches) {
    let best = Infinity;
    const mid = innerHeight / 2;
    for (const item of caseVideos) {
      if (!item.v || !item.seen || !item.c.classList.contains("is-open")) continue;
      if (workSection.style.visibility === "hidden") continue; // held under My story, out of sight
      const r = item.v.getBoundingClientRect();
      const d = Math.abs(r.top + r.height / 2 - mid);
      if (d < best) { best = d; focus = item; }
    }
  }
  for (const item of caseVideos) {
    const { v, near } = item;
    if (!v) continue;
    const play = item === focus;
    if (calm() && !near && v.getAttribute("src")) {
      v.pause();
      v.removeAttribute("src");
      v.load(); // frees it
      continue;
    }
    // a video coming near starts downloading at once, so it is ready to play when it
    // reaches focus (with preload="none" nothing came until play(), ~2 s on a phone)
    if (near && v.preload !== "auto") v.preload = "auto";
    if (calm()) {
      if (near && !item.url) fetchVideo(item); // (e.g. after a jump down the page)
      if (near && item.url && !v.getAttribute("src")) v.setAttribute("src", item.url);
    } else if (!v.getAttribute("src")) v.setAttribute("src", v.dataset.src);
    if (play && v.paused) v.play().catch(() => {});
    else if (!play && !v.paused) v.pause();
  }
}

let workQueued = false;
function queueWork() {
  if (workQueued) return;
  workQueued = true;
  requestAnimationFrame(() => { workQueued = false; updateWork(); });
}
window.addEventListener("scroll", queueWork, { passive: true });
window.addEventListener("resize", queueWork);
deckMobile.addEventListener?.("change", () => { queueWork(); queueStage(); });
updateWork();

// ---------- About: the record ----------
// Built from Figma (Component 3): 16 grooves, a label ring, a centre ring and solid
// quarter bands (one wide one top-left, three narrower ones bottom-right). The grooves are spaced like a hand-drawn
// gradient: open near the centre, tight towards the edge. Nothing turns. Instead the
// gradient breathes: the grooves between the innermost and the outermost drift slowly
// out towards the edge and back, so the gradient gets a little stronger, then a little
// softer. Scrolling gives it a push. The outermost and innermost grooves, the solid
// bands, the label and the centre stay where they are.
const REC_C = 241; // centre of the 482 × 482 drawing
const REC_GROOVES = [ // [inner, outer] radius, outside in
  [239.19, 240.59], [235.33, 236.73], [231.04, 232.44], [226.28, 227.68], [220.99, 222.39],
  [215.12, 216.53], [208.61, 210.01], [201.39, 202.79], [193.37, 194.76], [184.46, 185.86],
  [174.58, 175.98], [163.6, 165], [151.43, 152.83], [138.01, 139.21], [123.05, 124.15], [106.4, 107.5],
];
const REC_RINGS = [[45.49, 47.89], [13.69, 15.29]]; // label and centre
const REC_SOLIDS = [ // the solid quarter bands: [inner, outer, start angle]
  [151.26, 240.6, Math.PI], // top-left
  [164.7, 189.1, 0], [203.4, 217.6, 0], [227.9, 233.2, 0], // bottom-right
];
const BREATH_SECONDS = 7; // one slow in-and-out of the gradient
const BREATH_DEPTH = 0.16; // how far the gradient swings (as a power: 1 ± this)
const BREATH_SCROLL = 0.004; // extra swing per unit of tape speed while scrolling

// Drawn on a canvas (as SVG, each breath laid out and repainted 16 circles)
const recSvg = document.querySelector("[data-story-grooves]");
const recCtx = recSvg?.getContext("2d");
const recGrooves = REC_GROOVES.map(([ri, ro]) => ({ r: (ri + ro) / 2, w: ro - ri, now: (ri + ro) / 2 }));
const REC_IN = recGrooves[recGrooves.length - 1].r, REC_OUT = recGrooves[0].r;
const recSolids = REC_SOLIDS.map(([ri, ro, a0]) => {
  const p = new Path2D(), a1 = a0 + Math.PI / 2;
  p.arc(REC_C, REC_C, ro, a0, a1);
  p.arc(REC_C, REC_C, ri, a1, a0, true);
  p.closePath();
  return p;
});
let recColor = "#a1ff82";
function drawRecord() {
  if (!recCtx) return;
  const k = recSvg.width / 482;
  recCtx.setTransform(1, 0, 0, 1, 0, 0);
  recCtx.clearRect(0, 0, recSvg.width, recSvg.height);
  recCtx.setTransform(k, 0, 0, k, 0, 0);
  recCtx.strokeStyle = recCtx.fillStyle = recColor;
  const ring = (r, w) => { recCtx.lineWidth = w; recCtx.beginPath(); recCtx.arc(REC_C, REC_C, r, 0, 2 * Math.PI); recCtx.stroke(); };
  for (const g of recGrooves) ring(g.now, g.w);
  for (const [ri, ro] of REC_RINGS) ring((ri + ro) / 2, ro - ri);
  for (const p of recSolids) recCtx.fill(p); // solid quarter bands, over the grooves
}
// drawn at its size on screen (CSS sizes it), at most 2 pixels per px
function sizeRecord() {
  if (!recSvg) return;
  recColor = getComputedStyle(recSvg).color;
  const px = Math.max(1, Math.round(recSvg.getBoundingClientRect().width * Math.min(2, window.devicePixelRatio || 1)));
  if (Math.abs(recSvg.width - px) > 2) { recSvg.width = px; recSvg.height = px; }
  drawRecord();
}
layoutListeners.push(sizeRecord);

// gradient strength: each groove's place between the innermost and outermost is raised to
// a power that swings around 1 (below 1: grooves crowd towards the edge and the gradient
// sharpens; above 1: they spread back and it softens)
let recBreath = 0, recPush = 0, recLast = 0, recPower = 1;
let recOn = false, recRaf = 0;
function recTick(now) {
  recRaf = 0;
  if (!recOn || reducedMotion.matches) return;
  const dt = recLast ? Math.min(0.05, (now - recLast) / 1000) : 1 / 60;
  recLast = now;
  {
    const live = liveliness(now);
    recBreath += dt * live; // the breath pauses where it is while the page rests
    // scrolling adds a swing that eases away
    recPush += (Math.min(1, Math.abs(tapeSpeed) * BREATH_SCROLL) - recPush) * (1 - Math.exp(-dt / 0.6));
    const power = 1 + (BREATH_DEPTH + recPush * 0.2) * Math.sin((recBreath / BREATH_SECONDS) * Math.PI * 2);
    if (Math.abs(power - recPower) > 0.0005) {
      recPower = power;
      for (const g of recGrooves) {
        const u = (g.r - REC_IN) / (REC_OUT - REC_IN);
        g.now = REC_IN + (REC_OUT - REC_IN) * Math.pow(u, power);
      }
      drawRecord();
    }
    if (live === 0 && recPush < 0.001) return; // resting
  }
  recRaf = requestAnimationFrame(recTick);
}
onWake(() => {
  if (recOn && !recRaf && !reducedMotion.matches) { recLast = 0; recRaf = requestAnimationFrame(recTick); }
});
if (recSvg) new IntersectionObserver(([e]) => {
  recOn = e.isIntersecting;
  if (recOn && !recRaf && !reducedMotion.matches) { recLast = 0; recRaf = requestAnimationFrame(recTick); }
}).observe(recSvg);

// ---------- About: layout ----------
// The box is tossed in (updateTosses) with everything already printed on it, so it is
// whole wherever the scrolling stops.
const STORY_W = 1311, STORY_H = 888; // design size of the sheet

// Layout, as fitAbout(): wide landscape screens get the Figma layout scaled to fit and
// centred when there is room; anything narrower or portrait gets a column beside the
// menu (tablets) or below it (phones), with the text size fitted to the column's width.
function fitStory() {
  if (!storySheet) return;
  storySection.classList.remove("is-fluid");
  const sw = storySheet.clientWidth, sh = storySheet.clientHeight;
  const fluid = sw < ABOUT_FLUID_BELOW || sw / sh < 1.15;
  storySection.classList.toggle("is-fluid", fluid);
  const set = (k, v) => storySheet.style.setProperty(k, v);
  if (!fluid) {
    const k = Math.min(sw / STORY_W, sh / STORY_H);
    set("--story-scale", k.toFixed(4));
    setCardGrid(set, sw, k, STORY_W);
    return;
  }
  const pad = cardVar("--card-side");
  // the header sits above the sheet now, so the column runs the sheet's full width
  const sw2 = storySheet.clientWidth, left = pad, top = pad;
  const colW = sw2 - left - pad;
  set("--story-pad", `${pad}px`);
  set("--col-left", `${left}px`);
  set("--col-top", `${top}px`);
  // the design's measure: 536px of text at 22px; never above 22px or below 16px
  set("--story-font", `${Math.max(16, Math.min(22, (colW * 22) / 536)).toFixed(1)}px`);
}
const fitStoryAndRecord = () => { fitStory(); sizeRecord(); };

const LANDINGS = {
  "#work": () => flowTop(workSection) - frameTopScrolled(),
  "#about": () => flowTop(storySection),
  "#articles": () => flowTop(articlesSection) - frameTopScrolled(),
};
// Getting past Work opens its cases on the way, which pushes everything after it down, so
// they are opened first and the landing is checked again once the scroll settles.
let landing = 0; // only the latest link's check runs
function goTo(hash, smooth) {
  const landingY = LANDINGS[hash], id = ++landing;
  if (hash !== "#work") cases.forEach((c) => c.classList.add("is-open"));
  let tries = 0, lastY = -1, still = 0;
  const giveUp = performance.now() + 8000;
  const go = () => window.scrollTo({ top: landingY(), behavior: smooth ? "smooth" : "auto" });
  go();
  const check = () => {
    if (id !== landing) return;
    const y = window.scrollY;
    still = Math.abs(y - lastY) < 0.5 ? still + 1 : 0;
    lastY = y;
    if (still < 8) return requestAnimationFrame(check); // still moving
    if (Math.abs(landingY() - y) > 4 && tries++ < 6) {
      still = 0;
      go();
      requestAnimationFrame(check);
    } else if (hash !== "#work" && !storyReady() && performance.now() < giveUp) {
      requestAnimationFrame(check); // a case above is still opening: it will move again
    }
  };
  requestAnimationFrame(check);
}
// scrolling by hand takes over
for (const type of ["wheel", "touchstart"]) window.addEventListener(type, () => { landing++; }, { passive: true });
document.querySelectorAll("a[href^='#']").forEach((a) => {
  const hash = a.getAttribute("href");
  if (!LANDINGS[hash]) return;
  a.addEventListener("click", (e) => {
    e.preventDefault();
    history.pushState(null, "", hash);
    goTo(hash, !reducedMotion.matches);
  });
});
// Every visit starts on the hero, after the welcome: a section left in the address by the
// menu (#articles…) and the scroll the browser would restore are both dropped
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
window.scrollTo(0, 0);
window.addEventListener("load", () => window.scrollTo(0, 0), { once: true });

onRefit(fitStoryAndRecord);
fitStoryAndRecord();
document.fonts?.ready.then(fitStoryAndRecord);

// ---------- Hover effects: shared pointer tracking ----------

const PLATE_SPRING = 38, PLATE_DAMPING = 9; // spring back to rest (photo plates)

// Pointer position and velocity, shared by every hover effect below
const mouse = { x: -1e4, y: -1e4, vx: 0, vy: 0, t: 0 };
const hoverEffects = [];
window.addEventListener("pointermove", (e) => {
  const now = performance.now();
  const dt = Math.max(8, now - mouse.t) / 1000;
  if (mouse.t && now - mouse.t < 100) {
    mouse.vx += ((e.clientX - mouse.x) / dt - mouse.vx) * 0.6;
    mouse.vy += ((e.clientY - mouse.y) / dt - mouse.vy) * 0.6;
  }
  Object.assign(mouse, { x: e.clientX, y: e.clientY, t: now });
  for (const fx of hoverEffects) fx.wake();
}, { passive: true });
document.addEventListener("pointerleave", () => { mouse.x = mouse.y = -1e4; });

// Runs an effect's frame loop while the mouse is near its element and until it settles
function hoverEffect(el, reach, step, reset, measure = () => {}) {
  let raf = 0, last = 0;
  const tick = (now) => {
    const dt = last ? Math.min(0.033, (now - last) / 1000) : 1 / 60;
    last = now;
    const fade = Math.exp(-dt / 0.15); // pointer speed fades once the mouse stops
    mouse.vx *= fade;
    mouse.vy *= fade;
    const moving = step(dt, now);
    raf = moving || Math.hypot(mouse.vx, mouse.vy) > 5 ? requestAnimationFrame(tick) : 0;
    if (!raf) reset();
  };
  const fx = {
    wake() {
      if (raf) return;
      const r = el.getBoundingClientRect();
      if (mouse.x < r.left - reach || mouse.x > r.right + reach || mouse.y < r.top - reach || mouse.y > r.bottom + reach) return;
      measure();
      last = 0;
      raf = requestAnimationFrame(tick);
    },
  };
  window.addEventListener("scroll", () => { if (raf) measure(); }, { passive: true });
  window.addEventListener("resize", measure);
  hoverEffects.push(fx);
}

// Springy 2D offset pushed by the pointer's velocity, scaled by `k`
function springStep(s, k, dt, max) {
  s.vx += mouse.vx * k * dt * 60 - (PLATE_SPRING * s.x + PLATE_DAMPING * s.vx) * dt;
  s.vy += mouse.vy * k * dt * 60 - (PLATE_SPRING * s.y + PLATE_DAMPING * s.vy) * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  const m = Math.hypot(s.x, s.y);
  if (m > max) { s.x *= max / m; s.y *= max / m; }
  return m > 0.2 || Math.hypot(s.vx, s.vy) > 1;
}

// ---------- Photo: cyan, magenta and yellow plates slide apart toward the mouse ----------
// The photo is printed as three ink plates (multiplied together they give the original
// photo). Moving the mouse over it pushes each plate a different distance in the
// direction of movement, blurred like a mis-registered print, then they snap back.

const PLATE_RADIUS = 220; // px around the photo's centre area that reacts
const PLATE_GAIN = 0.1;
const PLATE_MAX = 60;
const PLATE_SPREAD = { c: 1, m: 0.6, y: 0.25 }; // how far each plate travels, relative

function splitPlates(portrait) {
  const plates = [...portrait.querySelectorAll("[data-plate]")].map((el) => ({
    el, ink: el.dataset.plate, x: 0, y: 0, vx: 0, vy: 0,
  }));
  if (!plates.length) return;
  const render = (p) => {
    const mag = Math.hypot(p.x, p.y);
    p.el.style.transform = mag < 0.2 ? "" : `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    p.el.style.setProperty("--plate-blur", `${Math.min(8, mag * 0.18).toFixed(2)}px`);
  };
  let box = portrait.getBoundingClientRect();
  hoverEffect(portrait, 60,
    (dt) => {
      portrait.classList.add("is-split"); // the three plates, while they move
      // distance from the cursor to the photo (0 inside it)
      const dx = Math.max(box.left - mouse.x, 0, mouse.x - box.right);
      const dy = Math.max(box.top - mouse.y, 0, mouse.y - box.bottom);
      const near = Math.max(0, 1 - Math.hypot(dx, dy) / PLATE_RADIUS);
      let moving = false;
      for (const p of plates) {
        if (springStep(p, near * PLATE_GAIN * PLATE_SPREAD[p.ink], dt, PLATE_MAX * PLATE_SPREAD[p.ink])) moving = true;
        render(p);
      }
      return moving;
    },
    () => { for (const p of plates) { p.x = p.y = p.vx = p.vy = 0; render(p); } portrait.classList.remove("is-split"); },
    () => { box = portrait.getBoundingClientRect(); });
}

// ---------- About graph: particles spring away from the pointer ----------
// Each particle is pushed away when the pointer comes within its radius (harder the
// closer it is, plus a kick from the pointer's speed) and bounces back on a spring.

const PUSH_MAX = 46; // px a particle moves at most when the pointer sits on its centre
const PUSH_REACH = 1.15; // reach, in particle radii
const PARTICLE_SPRING = 140, PARTICLE_DAMPING = 9; // low damping → a few bounces

function springParticles() {
  let box = null;
  const measure = () => { box = graph.getBoundingClientRect(); };
  hoverEffect(graph, 160, (dt) => {
    if (!box) measure();
    const k = Math.max(box.width, box.height) / 675, cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    const reach = GRAPH_REEL_R * k * PUSH_REACH;
    let moving = false;
    for (const r of graphReels) {
      // particle centre on screen (SVG x runs down the screen when upright, across when flat)
      const along = (r.x - 337.5) * k;
      const px = graphUpright ? cx : cx + along, py = graphUpright ? cy + along : cy;
      const dx = px - mouse.x, dy = py - mouse.y, d = Math.hypot(dx, dy) || 1;
      const f = Math.max(0, 1 - d / reach);
      const tx = (dx / d) * PUSH_MAX * f * f, ty = (dy / d) * PUSH_MAX * f * f;
      r.vx += (PARTICLE_SPRING * (tx - r.ox) - PARTICLE_DAMPING * r.vx + mouse.vx * f * 0.9) * dt;
      r.vy += (PARTICLE_SPRING * (ty - r.oy) - PARTICLE_DAMPING * r.vy + mouse.vy * f * 0.9) * dt;
      r.ox += r.vx * dt; r.oy += r.vy * dt;
      if (Math.abs(r.ox - tx) > 0.2 || Math.abs(r.oy - ty) > 0.2 || Math.hypot(r.vx, r.vy) > 2) moving = true;
    }
    renderGraph();
    return moving;
  }, () => {}, measure);
}

if (!reducedMotion.matches) {
  if (!touchScreen) springParticles(); // a pointer effect
  const portrait = document.querySelector(".portrait");
  if (portrait) splitPlates(portrait);
  const storyPortrait = document.querySelector(".story__portrait");
  if (storyPortrait) splitPlates(storyPortrait);
}

// ---------- Thank you: the reel rolls out of its box and can be spun ----------
// Hovering rolls the reel a little way out, keeps it turning and tips the box. Drag or
// flick the reel to spin it, or click it for a push; it eases back to its hover speed, or
// once the pointer has left, to a stop, and rolls back. It never moves the page. With
// reduced motion it only turns while it is dragged.

const PACK_SPRING = 110, PACK_DAMPING = 14; // rolling out and back, with a slight overshoot
const PACK_ROLL = -11; // degrees the reel turns as it rolls out (the distance is in CSS)
const PACK_HOVER = -150; // degrees a second while hovered: anticlockwise, the way it rolls out
const PACK_START = 2; // per second; how quickly it gets to that speed
const PACK_TILT = 3; // degrees the box tips
const PACK_PUSH = 480, PACK_MAX = 1440; // degrees a second: a click, the fastest flick
const PACK_FRICTION = 1.1; // per second; higher stops it sooner
const PACK_OUT_SPEED = 60; // degrees a second; stays out while it spins faster than this

function playPack(pack) {
  const box = pack.querySelector(".tale__box"), reel = pack.querySelector(".tale__reel");
  let angle = 0, speed = 0, out = 0, outV = 0, hover = false, held = null, raf = 0, last = 0;

  const render = () => {
    pack.style.setProperty("--out", out.toFixed(4));
    reel.style.rotate = `${(angle + out * PACK_ROLL).toFixed(2)}deg`;
    box.style.setProperty("--lean", `${(out * PACK_TILT).toFixed(2)}deg`);
  };
  const tick = (now) => {
    const dt = last ? Math.min(0.033, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!held) {
      const cruise = hover ? PACK_HOVER : 0;
      // quick to start, slow to lose a faster spin
      const rate = hover && Math.abs(speed) <= Math.abs(cruise) ? PACK_START : PACK_FRICTION;
      speed = cruise + (speed - cruise) * Math.exp(-rate * dt);
      if (!hover && Math.abs(speed) < 3) speed = 0;
      angle = (angle + speed * dt) % 360;
    }
    const want = hover || held || Math.abs(speed) > PACK_OUT_SPEED ? 1 : 0;
    outV += (PACK_SPRING * (want - out) - PACK_DAMPING * outV) * dt;
    out += outV * dt;
    const moving = hover || speed !== 0 || Math.abs(want - out) > 0.001 || Math.abs(outV) > 0.01;
    if (!moving) { out = want; outV = 0; }
    render();
    raf = moving ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (raf || reducedMotion.matches) return;
    last = 0;
    raf = requestAnimationFrame(tick);
  };
  // the pointer's angle round the reel's centre, in degrees
  const angleAt = (e) => {
    const r = reel.getBoundingClientRect();
    return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * (180 / Math.PI);
  };

  pack.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") { hover = true; wake(); } });
  pack.addEventListener("pointerleave", () => { hover = false; wake(); });

  reel.addEventListener("pointerdown", (e) => {
    if (held || e.button !== 0) return;
    e.preventDefault();
    const now = performance.now();
    held = { id: e.pointerId, a: angleAt(e), x: e.clientX, y: e.clientY, start: now, t: now, dragged: false, was: speed };
    speed = 0;
    reel.setPointerCapture(e.pointerId);
    reel.classList.add("is-held");
    wake();
  });
  reel.addEventListener("pointermove", (e) => {
    if (held?.id !== e.pointerId) return;
    const a = angleAt(e), now = performance.now();
    if (!held.dragged && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 5) return;
    let da = held.dragged ? a - held.a : 0; // the first few pixels may still be a click
    if (da > 180) da -= 360;
    if (da < -180) da += 360;
    speed += (da / Math.max(0.008, (now - held.t) / 1000) - speed) * 0.5;
    Object.assign(held, { a, t: now, dragged: true });
    angle = (angle + da) % 360;
    render();
  });
  const letGo = (e) => {
    if (held?.id !== e.pointerId) return;
    const now = performance.now(), { dragged, start, t, was } = held;
    held = null;
    reel.classList.remove("is-held");
    if (e.type !== "pointerup" || reducedMotion.matches) speed = 0;
    else if (!dragged) speed = now - start < 400 ? was + (was > 0 ? PACK_PUSH : -PACK_PUSH) : 0;
    else if (now - t > 80) speed = 0; // a slow stop, not a flick
    speed = Math.min(PACK_MAX, Math.max(-PACK_MAX, speed));
    wake();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) reel.addEventListener(type, letGo);
}

playPack(document.querySelector("[data-pack-play]"));

// ---------- Thanks for scrolling: every object reacts to the mouse ----------
// The childhood photo, both boxes and the reel lie loose on the desk. They drift with the
// mouse, the ones on top furthest, so the pile has depth. The one it points at also lifts
// and, except for the reel (which spins), tips towards it. On touch screens a tap lifts
// the object for a moment. Nothing moves with reduced motion.
// What the mouse points at is worked out from where the objects rest, not where they have
// moved to, so an object can't slip out from under it and flicker.

const KEEP_SPRING = 90, KEEP_DAMPING = 13; // a little bounce
const KEEP_LIFT = 0.05; // how much bigger the lifted object gets
const KEEP_TIP = 5; // degrees it tips, with the mouse at its side
const KEEP_TAP_MS = 700; // how long a tap lifts it
const KEEPSAKES = [ // top first; drift in design pixels; tip: how much of KEEP_TIP it uses
  { sel: ".tale__reel", drift: 16, tip: 0, round: true },
  { sel: ".tale__box", drift: 9, tip: 0.5 },
  { sel: ".tale__photo--childhood", drift: 12, tip: 1 },
  { sel: ".tale__photo--orwo", drift: 14, tip: 1 },
];

function moveKeepsakes(section) {
  const scene = section.querySelector(".tale__scene");
  const items = KEEPSAKES.map((k) => ({ ...k, el: section.querySelector(k.sel), s: [0, 0, 0, 0], v: [0, 0, 0, 0] })); // x, y, tip, lift
  const reel = items[0].el;
  let at = null, tapped = null, tapTimer = 0, raf = 0, last = 0; // at: the mouse, on screen

  // each object's centre and size at rest, on screen
  const rest = (item, box) => {
    let x = box.left + item.el.offsetLeft, y = box.top + item.el.offsetTop;
    if (item.el.offsetParent !== scene) { x += item.el.offsetParent.offsetLeft; y += item.el.offsetParent.offsetTop; }
    return { x, y, w: item.el.offsetWidth / 2, h: item.el.offsetHeight / 2 };
  };
  // where a point is on an object: 0 in the middle, ±1 at its edges; null when it misses
  const on = (item, p, r) => {
    const turn = -(parseFloat(getComputedStyle(item.el).getPropertyValue("--turn")) || 0) * (Math.PI / 180);
    const dx = p.x - r.x, dy = p.y - r.y;
    const x = (dx * Math.cos(turn) - dy * Math.sin(turn)) / r.w, y = (dx * Math.sin(turn) + dy * Math.cos(turn)) / r.h;
    return (item.round ? Math.hypot(x, y) : Math.max(Math.abs(x), Math.abs(y))) <= 1 ? { x, y } : null;
  };
  const pick = (p) => {
    const box = scene.getBoundingClientRect();
    for (const item of items) {
      const spot = on(item, p, rest(item, box));
      if (spot) return { item, spot };
    }
    return null;
  };

  const tick = (now) => {
    const dt = last ? Math.min(0.033, (now - last) / 1000) : 1 / 60;
    last = now;
    const still = reel.classList.contains("is-held"); // nothing shifts under a hand on the reel
    const top = at && !still ? pick(at) : null;
    const unit = parseFloat(getComputedStyle(scene).width) / (talePortrait.matches ? 390 : 1440); // one design pixel
    let nx = 0, ny = 0;
    if (at && !still) {
      // the mouse, from the middle of the pile: ±1 half a screen away
      const box = scene.getBoundingClientRect(), all = items.map((item) => rest(item, box));
      const mid = (k) => all.reduce((sum, r) => sum + r[k], 0) / all.length;
      const clamp = (n) => Math.max(-1, Math.min(1, n));
      nx = clamp((at.x - mid("x")) / (window.innerWidth / 2));
      ny = clamp((at.y - mid("y")) / (geo.vh / 2));
    }
    let moving = false;
    for (const item of items) {
      const lifted = top?.item === item || tapped === item;
      const want = [nx * item.drift * unit, ny * item.drift * unit, top?.item === item ? top.spot.x * KEEP_TIP * item.tip : 0, lifted ? 1 : 0];
      for (let i = 0; i < 4; i++) {
        item.v[i] += (KEEP_SPRING * (want[i] - item.s[i]) - KEEP_DAMPING * item.v[i]) * dt;
        item.s[i] += item.v[i] * dt;
        if (Math.abs(want[i] - item.s[i]) > 0.005 || Math.abs(item.v[i]) > 0.02) moving = true;
        else { item.s[i] = want[i]; item.v[i] = 0; }
      }
      const [x, y, tip, lift] = item.s, style = item.el.style;
      style.setProperty("--dx", `${x.toFixed(2)}px`);
      style.setProperty("--dy", `${y.toFixed(2)}px`);
      style.setProperty("--tip", `${tip.toFixed(2)}deg`);
      style.scale = (1 + lift * KEEP_LIFT).toFixed(4);
    }
    raf = moving ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (raf || reducedMotion.matches) return;
    last = 0;
    raf = requestAnimationFrame(tick);
  };

  section.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    at = { x: e.clientX, y: e.clientY };
    wake();
  });
  section.addEventListener("pointerleave", () => { at = null; wake(); });
  section.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "mouse") {
      tapped = pick({ x: e.clientX, y: e.clientY })?.item ?? null;
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => { tapped = null; wake(); }, KEEP_TAP_MS);
    }
    wake(); // also when the reel is let go
  });
}

const talePortrait = window.matchMedia("(max-aspect-ratio: 1/1), (max-width: 700px)"); // the ending's other layout
moveKeepsakes(document.querySelector("[data-keepsakes]"));

// The keepsakes are dropped onto the desk as the ending comes into view (styles.css,
// "Arriving"), once. Without script or with reduced motion they are simply there.
function arriveKeepsakes(section) {
  if (!section || reducedMotion.matches) return;
  section.classList.add("is-waiting");
  const watch = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting || rehearsing) return;
    watch.disconnect();
    section.classList.add("is-arrived");
    void section.offsetWidth; // the transitions are in place before the keepsakes move
    section.classList.remove("is-waiting");
  }, { threshold: 0.35 });
  watch.observe(section);
}
arriveKeepsakes(document.querySelector("[data-keepsakes]"));

// ---------- My talk: YouTube loads only when it is played ----------
for (const button of document.querySelectorAll("[data-talk]")) {
  button.addEventListener("click", () => {
    const frame = document.createElement("iframe");
    frame.src = `https://www.youtube-nocookie.com/embed/${button.dataset.talk}?autoplay=1&rel=0&playsinline=1`;
    frame.title = button.getAttribute("aria-label").replace(/^Play /, "");
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    button.replaceWith(frame);
    frame.focus();
  }, { once: true });
}
