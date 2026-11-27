// ---------- Background cells: fill the page with 2-column cells ----------

const CELLS_PER_ROW = 6;

// Vertical scale for things sized in px (rings, bio text): 1 at 1024px tall and up
function setVScale() {
  document.documentElement.style.setProperty("--vscale", Math.max(0.55, Math.min(1, window.innerHeight / 1024)).toFixed(4));
}
setVScale();
window.addEventListener("resize", setVScale);

function fillCells() {
  const grid = document.querySelector(".grid--cells");
  const rows = 6; // rows stretch to fill the green area (see --row-height)
  const needed = rows * CELLS_PER_ROW;
  if (grid.children.length === needed) return;
  grid.replaceChildren(...Array.from({ length: needed }, () => document.createElement("span")));
}

fillCells();
window.addEventListener("resize", fillCells);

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
const R_FULL = 29.2;
const TAPE_AREA = R_EMPTY ** 2 + R_FULL ** 2;

// Tape travel (in reel units) per pixel scrolled. Reels spin at speed / pack radius,
// so the reel with less tape always spins faster. Tuned to a real deck: at a normal
// scroll (~800 px/s) the near-empty reel turns about once every 2 s and the full one
// about once every 4–5 s.
const TAPE_PER_SCROLL_PX = 0.05;

// Inertia: how quickly the reels catch up with scroll speed, and coast to a stop.
const SMOOTHING_SECONDS = 0.15;

const deck = document.querySelector(".deck");
const tape = deck.querySelector("[data-tape]");
const reels = ["top", "bottom"].map((name, i) => {
  const group = deck.querySelector(`[data-reel="${name}"]`);
  return {
    group,
    pack: group.querySelector("[data-pack]"),
    body: group.querySelector("[data-body]"),
    angle: i === 0 ? 0 : 60, // bottom reel sits rotated 60° in the design
    radius: name === "top" ? R_EMPTY : R_FULL,
    y: 0,
  };
});

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function scrollProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
}

// Phones: the deck lies across the top of the screen at half size (the SVG is turned 90°
// and scaled in CSS), so its length runs along the screen's width instead of its height.
const deckMobile = window.matchMedia("(max-width: 700px)");
const DECK_MOBILE_SCALE = 0.5;
function deckLength() {
  return deckMobile.matches ? window.innerWidth / DECK_MOBILE_SCALE : window.innerHeight;
}

function layout() {
  const h = deckLength();
  deck.style.height = deckMobile.matches ? `${h}px` : "";
  reels[0].y = REEL_INSET;
  reels[1].y = h - REEL_INSET - REEL_SIZE;
  deck.setAttribute("viewBox", `0 0 ${deck.clientWidth} ${h}`);
  picker.setAttribute("y", (h / 2 - PICKER_H / 2).toFixed(2));
  for (const reel of reels) {
    reel.group.setAttribute("transform", `translate(${REEL_LEFT} ${reel.y})`);
  }
}

// Each tape pack: a dark disc with fine concentric wind lines at fixed radii (like the
// layers of a real wound reel). Lines appear as the pack grows past them.
const WIND_LINES = [
  [12.9, "#6b6b6b", 0.35], [13.9, "#3f3f3f", 0.5], [15.1, "#666", 0.3], [16.6, "#454545", 0.6],
  [17.8, "#707070", 0.3], [19.3, "#3d3d3d", 0.45], [20.9, "#686868", 0.35], [22.2, "#474747", 0.6],
  [23.8, "#6e6e6e", 0.3], [25.1, "#404040", 0.5], [26.7, "#656565", 0.35], [28.0, "#444", 0.55],
];
const SVG = "http://www.w3.org/2000/svg";
for (const reel of reels) {
  const make = (r, fill, stroke, w) => {
    const c = document.createElementNS(SVG, "circle");
    c.setAttribute("cx", CENTER); c.setAttribute("cy", CENTER); c.setAttribute("r", r);
    c.setAttribute("fill", fill); if (stroke) { c.setAttribute("stroke", stroke); c.setAttribute("stroke-width", w); }
    reel.pack.appendChild(c); return c;
  };
  reel.disc = make(R_EMPTY, "#515151");
  reel.lines = WIND_LINES.map(([r, col, w]) => ({ r, el: make(r, "none", col, w) }));
  reel.rim = make(R_EMPTY, "none", "#7a7a7a", 0.5); // light edge of the outer wrap
}

function updatePacks() {
  const p = scrollProgress();
  const top = Math.sqrt(R_EMPTY ** 2 + p * (R_FULL ** 2 - R_EMPTY ** 2));
  reels[0].radius = top;
  reels[1].radius = Math.sqrt(TAPE_AREA - top ** 2);
  for (const reel of reels) {
    const r = reel.radius.toFixed(3);
    reel.disc.setAttribute("r", r);
    reel.rim.setAttribute("r", (reel.radius - 0.25).toFixed(3));
    for (const l of reel.lines) l.el.style.display = l.r < reel.radius - 0.4 ? "" : "none";
  }
}

// The tape leaves each pack on its left side and runs over the picker (the tape head)
// at the middle of the screen's left edge. Each run is tangent to its pack, so both
// angles change as the packs grow and shrink.
const picker = deck.querySelector("[data-picker]");
const PICKER_H = 47; // drawn height (48px pill with its outline inset)
const PICKER_CONTACT_X = 10; // where the tape crosses the picker

function leftTangent(cx, cy, r, px, py) {
  const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx), spread = Math.acos(Math.min(1, r / d));
  const a1 = base + spread, a2 = base - spread;
  const p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
  const p2 = [cx + r * Math.cos(a2), cy + r * Math.sin(a2)];
  return p1[0] < p2[0] ? p1 : p2;
}

function updateTape() {
  const [a, b] = reels;
  const cx = REEL_LEFT + CENTER;
  const head = [PICKER_CONTACT_X, deckLength() / 2];
  const t1 = leftTangent(cx, a.y + CENTER, a.radius, ...head);
  const t2 = leftTangent(cx, b.y + CENTER, b.radius, ...head);
  const f = (p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  tape.setAttribute("d", `M ${f(t1)} L ${f(head)} L ${f(t2)}`);
}

function updateRotation() {
  for (const reel of reels) {
    reel.body.setAttribute("transform", `rotate(${reel.angle.toFixed(2)} ${CENTER} ${CENTER})`);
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

  const dy = window.scrollY - lastScrollY;
  lastScrollY = window.scrollY;
  const targetSpeed = (dy * TAPE_PER_SCROLL_PX) / dt;

  // Ease towards the scroll speed; when scrolling stops this decays (coasting).
  tapeSpeed += (targetSpeed - tapeSpeed) * (1 - Math.exp(-dt / SMOOTHING_SECONDS));

  updatePacks();
  updateTape();

  if (!reducedMotion.matches) {
    // Tape leaves both reels on their left side, so scrolling down spins both clockwise.
    for (const reel of reels) {
      reel.angle = (reel.angle + ((tapeSpeed * dt) / reel.radius) * (180 / Math.PI)) % 360;
    }
    updateRotation();
  }

  if (Math.abs(tapeSpeed) > 0.02 || dy !== 0) {
    rafId = requestAnimationFrame(tick);
  } else {
    tapeSpeed = 0;
    rafId = 0;
    lastTime = 0;
  }
}

function start() {
  // keep the tape packs in step with the scroll position even if the loop is idle
  updatePacks();
  updateTape();
  if (!rafId) rafId = requestAnimationFrame(tick);
}

window.addEventListener("scroll", start, { passive: true });
window.addEventListener("resize", () => {
  layout();
  updatePacks();
  updateTape();
});

layout();
updatePacks();
updateTape();
updateRotation();
deckMobile.addEventListener?.("change", () => { layout(); updatePacks(); updateTape(); });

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
  return window.scrollY - before; // what actually moved (stops at the page ends)
}

// turn both reels by a length of tape (reel units), each at its own pack radius
function spinByTape(tapeLen) {
  for (const r of reels) r.angle = (r.angle + (tapeLen / r.radius) * (180 / Math.PI)) % 360;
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

const quarters = [];
for (let band = 0; band < 7; band++) {
  const ri = R_INNER0 - band * R_PITCH;
  const drift = (band % 2 ? -1 : 1) * (2.5 + band * 1.1); // deg/s
  for (const a0 of QUARTER_STARTS) {
    const g = document.createElementNS(SVG_NS, "g");
    const steps = [];
    for (let s = 0; s < R_STEPS; s++) {
      const ro = ri + T_MIN + ((T_MAX - T_MIN) * s) / (R_STEPS - 1);
      const half = GAP / 2 / ((ri + ro) / 2); // half the gap, as an angle at mid-radius
      const sa = a0 + (Math.PI / 2) * (s / R_STEPS) + half;
      const ea = a0 + (Math.PI / 2) * ((s + 1) / R_STEPS) - half;
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", sector(ri, ro, sa, ea));
      g.appendChild(path);
      steps.push({ path, mid: (sa + ea) / 2, r: (ri + ro) / 2, u: 0, v: 0 });
    }
    roll.appendChild(g);
    quarters.push({ g, band, drift, steps, angle: 0, offset: 0, target: 0, swirl: 0 });
  }
}

// Pointer, in px relative to the ring centre (tracked page-wide)
const pointer = { x: 1e6, y: 1e6, vx: 0, vy: 0, t: 0, active: false };
window.addEventListener("pointermove", (e) => {
  const rect = roll.getBoundingClientRect();
  if (!rect.width) return;
  // map back into the ring's own units (the stage may be stretched or shrunk)
  const x = ((e.clientX - rect.left) * 2 * RC) / rect.width - RC;
  const y = ((e.clientY - rect.top) * 2 * RC) / rect.height - RC;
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

function rollTick(now) {
  const dt = rollLast ? Math.min(0.033, (now - rollLast) / 1000) : 1 / 60;
  rollLast = now;
  const rect = roll.getBoundingClientRect();
  const onScreen = rect.bottom > 0 && rect.top < window.innerHeight;
  if (onScreen && !reducedMotion.matches) {
    nextShuffle -= dt;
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
        if (Math.abs(s.u) > 0.01 || Math.abs(s.v) > 0.01) {
          s.path.setAttribute("transform", `translate(${(s.u * Math.cos(s.mid)).toFixed(2)} ${(s.u * Math.sin(s.mid)).toFixed(2)})`);
          s.moved = true;
        } else if (s.moved) {
          s.path.removeAttribute("transform");
          s.u = s.v = 0;
          s.moved = false;
        }
      }
      q.swirl = Math.max(-SWIRL_MAX, Math.min(SWIRL_MAX, q.swirl));
      q.angle += (q.drift + scrollSpin + q.swirl) * dt;
      q.g.setAttribute("transform", `rotate(${((q.angle + q.offset) % 360).toFixed(2)} ${RC} ${RC})`);
    }
  }
  requestAnimationFrame(rollTick);
}

requestAnimationFrame(rollTick);

// ---------- Stage: the green hero becomes the black About sheet ----------
// Hero progress 0 → 1 over the first screen of scroll:
//   0 – 10%   the green box scales down a little
//   10 – 20%  it crops into a circle around the rings; headline, bio, photo and icons fade
//   20 – 50%  the circle stays put and turns black; the rings fade out
//   50 – 100% the black circle grows and opens out into the About sheet, which takes over
// The stage sits in exactly the About sheet's frame, so at 100% the two are identical.
// Logo and menu sit outside the stage and never move.

const HERO_SCALE = 0.86; // after the first 10%
const RING_PAD = 1.04; // circle radius ÷ ring radius

const stage = document.querySelector("[data-stage]");
const stageFront = stage.querySelector(".layer--front");
const stageBack = stage.querySelector(".layer--back");
const heroRings = stage.querySelector(".roll");
const aboutSection = document.querySelector(".about");
// the sheet's shadow follows the stage, offset behind it
const sheetLayers = [...document.querySelectorAll("[data-sheet-layer]")].map((el) => ({
  el, clip: el.firstElementChild, offset: "translate(7px, 16px)",
}));
const chrome = document.querySelector("[data-chrome]");
let chromeBox = null;
function chromeCorners() {
  if (!chromeBox) {
    const r = [chrome.querySelector(".logo"), chrome.querySelector(".nav")].map((e) => e.getBoundingClientRect());
    chromeBox = [Math.min(r[0].left, r[1].left), Math.min(r[0].top, r[1].top), Math.max(r[0].right, r[1].right), Math.max(r[0].bottom, r[1].bottom)];
  }
  const [l, t, rgt, b] = chromeBox;
  return [[l, t], [rgt, t], [l, b], [rgt, b]];
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const range = (p, a, b) => clamp01((p - a) / (b - a));
const easeInOut = (t) => t * t * (3 - 2 * t);
const easeIn = (t) => t * t;
const lerp = (a, b, t) => a + (b - a) * t;

// ring centre and radius inside the stage, measured with the stage at rest
let ring = null;
function measureRing() {
  const keep = [stage.style.transform, stage.style.clipPath];
  stage.style.transform = ""; stage.style.clipPath = "";
  const r = heroRings.getBoundingClientRect(), s = stage.getBoundingClientRect();
  // on narrow screens the rings are wider than the sheet: keep the circle inside it
  const R = Math.min((r.width / 2) * RING_PAD, (s.width / 2) * 0.94, (s.height / 2) * 0.94);
  ring = { x: r.left + r.width / 2 - s.left, y: r.top + r.height / 2 - s.top, R };
  [stage.style.transform, stage.style.clipPath] = keep;
}
window.addEventListener("resize", () => { chromeBox = null; ring = null; });

const GREEN = [161, 255, 130];

function heroProgress() {
  return clamp01(window.scrollY / window.innerHeight);
}

function updateStage() {
  const p = heroProgress();
  const W = stage.clientWidth, H = stage.clientHeight;
  if (!ring) measureRing();
  const { x: rx, y: ry, R } = ring;

  // the circle around the rings, as insets of the stage (local, unscaled)
  const circ = [Math.max(0, ry - R), Math.max(0, W - rx - R), Math.max(0, H - ry - R), Math.max(0, rx - R)];
  const toCircle = easeInOut(range(p, 0.1, 0.2)); // rectangle → circle
  const toSheet = easeInOut(range(p, 0.5, 1)); // circle → full sheet
  const shape = toCircle * (1 - toSheet);
  const inset = circ.map((v) => v * shape);
  const radius = R * shape;

  // scale about the ring centre: down a little, held as a circle, back to full as it opens
  const scale = lerp(lerp(1, HERO_SCALE, easeInOut(range(p, 0, 0.1))), 1, toSheet);
  const tx = 0, ty = 0;

  // green → black, in place
  const dark = easeInOut(range(p, 0.2, 0.45));
  const rgb = GREEN.map((c) => Math.round(c * (1 - dark)));

  stage.style.transformOrigin = `${rx.toFixed(1)}px ${ry.toFixed(1)}px`;
  if (reducedMotion.matches) {
    stage.style.transform = ""; stage.style.clipPath = "";
    stage.style.opacity = (1 - range(p, 0.2, 0.9)).toFixed(3);
    stage.style.backgroundColor = "";
  } else {
    stage.style.transform = p > 0 ? `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${scale.toFixed(4)})` : "";
    stage.style.clipPath = shape > 0
      ? `inset(${inset.map((v) => v.toFixed(1) + "px").join(" ")} round ${radius.toFixed(1)}px)`
      : "";
    stage.style.opacity = "";
    stage.style.backgroundColor = dark > 0 ? `rgb(${rgb.join(",")})` : "";
    stage.style.setProperty("--wear", lerp(1, 0.2, dark).toFixed(3)); // wear fades to the About sheet's
  }
  stage.style.visibility = p >= 1 ? "hidden" : "";
  for (const l of sheetLayers) {
    l.el.style.transformOrigin = stage.style.transformOrigin;
    l.clip.style.clipPath = stage.style.clipPath;
    l.el.style.transform = stage.style.transform ? `${stage.style.transform} ${l.offset}` : "";
    // no shadow once it starts turning into a circle; the About sheet brings its own back
    l.el.style.opacity = reducedMotion.matches ? stage.style.opacity : (1 - toCircle).toFixed(3);
    l.el.style.visibility = stage.style.visibility || (toCircle >= 1 ? "hidden" : "");
  }
  aboutSection.classList.toggle("is-shown", p >= 1 || (reducedMotion.matches && p > 0.6));

  // content: everything but the rings goes first; the rings go as the circle turns black
  const frontOp = reducedMotion.matches ? 1 - range(p, 0.1, 0.4) : 1 - range(p, 0.06, 0.18);
  const backOp = reducedMotion.matches ? frontOp : 1 - range(p, 0.22, 0.45);
  stageFront.style.opacity = frontOp.toFixed(3);
  stageFront.style.visibility = frontOp <= 0 ? "hidden" : "";
  stageBack.style.opacity = backOp.toFixed(3);
  stageBack.style.visibility = backOp <= 0 ? "hidden" : "";

  // Logo and menu stay dark only while the green covers them
  const L = stage.offsetLeft, T = stage.offsetTop;
  const covered = p < 1 && dark < 0.5 && chromeCorners().every(([x, y]) => {
    // screen point → the stage's own (unscaled) coordinates
    const lx = rx + (x - (L + rx + tx)) / scale, ly = ry + (y - (T + ry + ty)) / scale;
    const [t, r, b, l] = inset;
    if (lx < l || lx > W - r || ly < t || ly > H - b) return false;
    const ex = Math.max(l + radius - lx, lx - (W - r - radius), 0);
    const ey = Math.max(t + radius - ly, ly - (H - b - radius), 0);
    return Math.hypot(ex, ey) <= radius + 0.5;
  });
  const onStory = storyUnderChrome();
  chrome.classList.toggle("is-light", !covered && !onStory);
  // phones: the top bar gets a backing strip once the hero has gone (white on the About sheet)
  chrome.classList.toggle("has-band", p >= 1);
  chrome.classList.toggle("on-story", onStory);
}

// the white About sheet: logo and menu turn dark while it sits behind them
const storySheet = document.querySelector(".story__sheet");
function storyUnderChrome() {
  if (!storySheet || !storySheet.classList.contains("is-solid")) return false;
  chromeCorners(); // makes sure chromeBox is measured
  const [l, t, , b] = chromeBox, mid = (t + b) / 2;
  const r = storySheet.getBoundingClientRect();
  return r.top <= mid && r.bottom >= mid && r.left <= l;
}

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

// ---------- About: words from blocks, particle graph fans out ----------
// The section is pinned behind the hero from the top; it shows once the hero has grown
// into it (1 screen of scroll), then over the next screen:
//   0 – 75%   words swap from solid blocks to text, one at a time in reading order
//   15 – 100% the faint particles slide out of the bold one to their places, rolling as they go
// and then, over a third screen (still pinned), it leaves:
//   the text fades, the black sheet melts into the page, and the particles roll back
//   into the bold one, as they started; the pin lets go as the sheet finishes fading, so
//   the graph folds while it scrolls up and the Work list comes in under it

const ABOUT_DESIGN_W = 1311, ABOUT_DESIGN_H = 966;
const ABOUT_FROM = 1, ABOUT_TO = 2; // in screens of scroll
const REVEAL_END = 0.75, SPREAD_START = 0.15;
const GRAPH_ANCHOR = 525; // bold reel centre (SVG units); the others start stacked on it
const GRAPH_START = 0.06; // how far apart they start (fraction of their final distance)
const GRAPH_REEL_R = 150;
// exit, in screens of scroll: the section is pinned until 2.5, so the graph starts
// scrolling up as the sheet finishes fading, and folds back on its way up
const EXIT_TEXT = [2.05, 2.3], EXIT_SHEET = [2.1, 2.45], EXIT_FOLD = [2.3, 2.75];

const aboutSheet = document.querySelector(".about__sheet");
const aboutContent = document.querySelector("[data-about-content]");

// wrap each word of the text in a span (keeps <em> and <br> as they are)
const words = [];
(function splitWords(node) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      const frag = document.createDocumentFragment();
      for (const part of child.textContent.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); continue; }
        const w = document.createElement("span");
        w.className = "word";
        w.textContent = part;
        words.push(w);
        frag.appendChild(w);
      }
      child.replaceWith(frag);
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      splitWords(child);
    }
  }
})(document.querySelector("[data-reveal]"));

const graph = document.querySelector("[data-reel-graph]");
const graphSvg = graph.querySelector("svg");
const graphReels = [...graph.querySelectorAll("[data-graph-reel]")].map((g) => ({
  g, spin: g.querySelector("[data-spin]"), cx: +g.dataset.cx,
  x: +g.dataset.cx, angle: 0, // place along the axle and roll (SVG units / degrees)
  ox: 0, oy: 0, vx: 0, vy: 0, // springy push from the pointer (screen px)
}));

// SVG offset from a screen offset: the graph is scaled, and turned 90° clockwise on wide
// screens (lying flat on narrow ones)
function renderGraph() {
  const k = graphScale();
  for (const r of graphReels) {
    const dx = r.x - r.cx + (graphUpright ? r.oy : r.ox) / k, dy = (graphUpright ? -r.ox : r.oy) / k;
    r.g.setAttribute("transform", `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
    r.spin.setAttribute("transform", `rotate(${r.angle.toFixed(2)} ${r.cx} 150)`);
  }
}
function graphScale() {
  const b = graphSvg.getBoundingClientRect();
  return Math.max(b.width, b.height) / 675 || 1;
}
const graphLinks = [...graph.querySelectorAll("[data-link]")].map((c) => ({ c, x: +c.getAttribute("cx") }));
const graphAxles = [...graph.querySelectorAll("[data-axle-line]")];

// Layout. Wide landscape screens: the Figma layout (1311 × 966) scaled to fit.
// Anything narrower or portrait: a fluid column beside the menu (tablets) or below it
// (phones); the text size is fitted to the room left, and the graph lies flat under it.
const ABOUT_FLUID_BELOW = 1000; // sheet width (px) under which the fluid layout is used
const ABOUT_FONT_MAX = 48, ABOUT_FONT_MIN = 16;
let ABOUT_PAD = 24; // 16 on phones
const aboutBlock = document.querySelector(".about__block");
const aboutText = document.querySelector(".about__text");
let graphUpright = true; // turned 90° (design) or lying flat (fluid)

function fitAbout() {
  const sw = aboutSheet.clientWidth, sh = aboutSheet.clientHeight;
  ABOUT_PAD = deckMobile.matches ? 16 : 24;
  const fluid = sw < ABOUT_FLUID_BELOW || sw / sh < 1.15;
  aboutContent.classList.toggle("is-fluid", fluid);
  const set = (k, v) => aboutContent.style.setProperty(k, v);
  if (!fluid) {
    graphUpright = true;
    graph.style.transform = "";
    const k = Math.min(sw / ABOUT_DESIGN_W, sh / ABOUT_DESIGN_H);
    set("--about-scale", k.toFixed(4));
    // centre it when there is real room to spare (keeps 1440 × 1024 exactly as designed)
    const spare = sw - ABOUT_DESIGN_W * k;
    set("--about-x", `${spare > 60 ? (spare / 2).toFixed(1) : 0}px`);
    return;
  }

  // keep clear of the logo and menu (fixed on top of the page)
  const sheetBox = aboutSheet.getBoundingClientRect();
  const nav = document.querySelector(".chrome .nav").getBoundingClientRect();
  const beside = sw - (nav.right - sheetBox.left) - 2 * ABOUT_PAD >= 380;
  const left = beside ? nav.right - sheetBox.left + 32 : ABOUT_PAD;
  const top = beside ? nav.top - sheetBox.top : nav.bottom - sheetBox.top + (deckMobile.matches ? 16 : 28);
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
  } else {
    graphUpright = false;
    fit(colW, colH - fh - ABOUT_PAD);
    set("--graph-left", `${left}px`);
    set("--graph-top", `${top + aboutBlock.offsetHeight + ABOUT_PAD}px`);
    graph.style.transform = `scale(${(fw / 675).toFixed(4)})`;
  }
}

let wordsOn = -1;
function updateAbout() {
  const s = reducedMotion.matches ? 1
    : range(window.scrollY / window.innerHeight, ABOUT_FROM, ABOUT_TO);

  const on = Math.round(range(s, 0, REVEAL_END) * words.length);
  if (on !== wordsOn) {
    words.forEach((w, i) => w.classList.toggle("is-on", i < on));
    wordsOn = on;
  }

  // leaving: text and sheet fade, then the particles fold back into the bold one
  const x = window.scrollY / window.innerHeight;
  const textOut = range(x, ...EXIT_TEXT);
  aboutBlock.style.opacity = textOut > 0 ? (1 - textOut).toFixed(3) : "";
  aboutSheet.style.setProperty("--sheet-fade", range(x, ...EXIT_SHEET).toFixed(3));
  const fold = reducedMotion.matches ? 0 : easeInOut(range(x, ...EXIT_FOLD));

  const spread = lerp(lerp(GRAPH_START, 1, easeInOut(range(s, SPREAD_START, 1))), GRAPH_START, fold);
  const at = (x) => GRAPH_ANCHOR - (GRAPH_ANCHOR - x) * spread;
  for (const r of graphReels) {
    r.x = at(r.cx);
    // rolling: the turn matches the distance travelled; the bold particle turns with them
    const travel = r.cx === GRAPH_ANCHOR ? (GRAPH_ANCHOR - 150) * spread * 0.5 : GRAPH_ANCHOR - r.x;
    r.angle = (-travel / GRAPH_REEL_R) * (180 / Math.PI);
  }
  renderGraph();
  for (const l of graphLinks) l.c.setAttribute("cx", at(l.x).toFixed(2));
  for (const a of graphAxles) {
    a.setAttribute("x1", at(130).toFixed(2));
    a.setAttribute("x2", at(475).toFixed(2));
  }
}

let aboutQueued = false;
function queueAbout() {
  if (aboutQueued) return;
  aboutQueued = true;
  requestAnimationFrame(() => { aboutQueued = false; updateAbout(); });
}
window.addEventListener("scroll", queueAbout, { passive: true });
window.addEventListener("resize", () => { fitAbout(); queueAbout(); });
reducedMotion.addEventListener?.("change", queueAbout);
fitAbout();
updateAbout();
// text size is fitted by measuring, so redo it once the display font has loaded
document.fonts?.ready.then(() => { fitAbout(); updateAbout(); });

// ---------- Work: cases open one after another ----------
// The cases arrive closed. The first opens once its top scrolls above the middle of the
// screen; each next one opens once the case before it is open and partly scrolled off the
// top. Open cases stay open, and only close again if you scroll back the way you came.
const CASE_OPEN_AT = 0.55, CASE_CLOSE_AT = 0.68; // first case: fractions of the screen height
const PREV_OFF = 0.2, PREV_BACK = 0.05; // next cases: how much of the one before is off the top
const workSection = document.querySelector(".work");
const cases = [...document.querySelectorAll("[data-case]")];
const workLink = document.querySelector(".nav__link[href=\"#work\"]");
const workGlow = document.querySelector(".glow");
const storySection = document.querySelector(".story");
const storyLink = document.querySelector(".nav__link[href=\"#about\"]");
function markLink(link, on) {
  if (!link) return;
  link.classList.toggle("is-active", on);
  if (on) link.setAttribute("aria-current", "location"); else link.removeAttribute("aria-current");
}
// the background glow fades out as the Work list comes up, leaving the near-black page
const GLOW_OUT = [0.95, 0.25]; // Work top from 95% down the screen to 25%

function updateWork() {
  const H = window.innerHeight;
  cases.forEach((c, i) => {
    const open = c.classList.contains("is-open");
    let want;
    if (i === 0) {
      const top = c.getBoundingClientRect().top;
      want = open ? top <= H * CASE_CLOSE_AT : top <= H * CASE_OPEN_AT;
    } else {
      const prev = cases[i - 1], r = prev.getBoundingClientRect();
      want = prev.classList.contains("is-open") && (open ? r.top <= -r.height * PREV_BACK : r.top <= -r.height * PREV_OFF);
    }
    if (want !== open) c.classList.toggle("is-open", want);
  });
  syncVideos();
  // the menu marks the section in the middle of the screen
  const w = workSection.getBoundingClientRect();
  const glowOut = reducedMotion.matches ? (w.top < H * 0.6 ? 1 : 0) : easeInOut(range(-w.top, -H * GLOW_OUT[0], -H * GLOW_OUT[1]));
  if (workGlow) workGlow.style.opacity = glowOut > 0 ? (1 - glowOut).toFixed(3) : "";
  const st = storySection ? storySection.getBoundingClientRect() : null;
  markLink(workLink, w.top <= H * 0.5 && w.bottom > H * 0.5);
  markLink(storyLink, !!st && st.top <= H * 0.5 && st.bottom > H * 0.5);
}

// videos: play only while their case is open and on screen (never with reduced motion)
const caseVideos = cases.map((c) => ({ c, v: c.querySelector("[data-case-video]"), seen: false }));
const videoSeen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const item = caseVideos.find((x) => x.c === e.target);
    if (item) item.seen = e.isIntersecting;
  }
  syncVideos();
}, { threshold: 0.15 });
caseVideos.forEach((x) => x.v && videoSeen.observe(x.c));
function syncVideos() {
  for (const { c, v, seen } of caseVideos) {
    if (!v) continue;
    const play = seen && c.classList.contains("is-open") && !reducedMotion.matches;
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
updateWork();

// ---------- About: the record ----------
// Built from Figma (Group 15): 16 grooves, a label ring, a centre ring and two solid
// quarter bands (top-left and bottom-right). To move like the rings in the hero, each
// groove is cut into quarter arcs, and the arcs are grouped into three bands of grooves;
// every quarter of a band turns on its own (the thick parts, the solid bands, label and
// centre, stay where they are):
//  - it drifts (bands alternate direction) and now and then slides to a new place, so
//    the grooves break up and line up again
//  - scrolling spins everything along with the tape
//  - the mouse pushes nearby arcs outward on springs, and a sweep swirls the quarters
const REC_C = 241; // centre of the 482 × 482 drawing
const REC_GROOVES = [ // [inner, outer] radius, outside in
  [239.19, 240.59], [235.33, 236.73], [231.04, 232.44], [226.28, 227.68], [220.99, 222.39],
  [215.12, 216.53], [208.61, 210.01], [201.39, 202.79], [193.37, 194.76], [184.46, 185.86],
  [174.58, 175.98], [163.6, 165], [151.43, 152.83], [138.01, 139.21], [123.05, 124.15], [106.4, 107.5],
];
const REC_BANDS = [[0, 9], [9, 13], [13, 16]]; // groove index ranges that turn together
const REC_RINGS = [[45.49, 47.89], [13.69, 15.29]]; // label and centre: whole circles
const REC_SOLID = [151.26, 240.6]; // the solid quarter bands
const REC_SOLID_AT = [Math.PI, 0]; // top-left, bottom-right

const recSvg = document.querySelector("[data-story-grooves]");
const recQuarters = []; // rotating groups
const recReveal = []; // elements in reveal order: centre first, out to the edge, solid bands last
if (recSvg) {
  const p = (r, a) => `${(REC_C + r * Math.cos(a)).toFixed(2)} ${(REC_C + r * Math.sin(a)).toFixed(2)}`;
  const arc = (r, a0, a1) => `M ${p(r, a0)} A ${r} ${r} 0 0 1 ${p(r, a1)}`;
  const add = (tag, attrs, parent = recSvg) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    parent.appendChild(el);
    return el;
  };
  const byGroove = REC_GROOVES.map(() => []);
  REC_BANDS.forEach(([from, to], band) => {
    for (const a0 of QUARTER_STARTS) {
      const g = add("g", {});
      const pieces = [];
      for (let i = from; i < to; i++) {
        const [ri, ro] = REC_GROOVES[i], r = (ri + ro) / 2;
        const el = add("path", { d: arc(r, a0, a0 + Math.PI / 2), stroke: "currentColor", "stroke-width": (ro - ri).toFixed(2) }, g);
        byGroove[i].push(el);
        pieces.push({ path: el, mid: a0 + Math.PI / 4, r, u: 0, v: 0 });
      }
      recQuarters.push({ g, band, drift: (band % 2 ? -1 : 1) * (2.5 + band * 1.1), steps: pieces, angle: 0, offset: 0, target: 0, swirl: 0 });
    }
  });
  const rings = REC_RINGS.map(([ri, ro]) => add("circle", { cx: REC_C, cy: REC_C, r: ((ri + ro) / 2).toFixed(2), stroke: "currentColor", "stroke-width": (ro - ri).toFixed(2) }));
  // solid quarter bands: thick, so they stay put (drawn last, over the grooves)
  const solids = REC_SOLID_AT.map((a0) => {
    const [ri, ro] = REC_SOLID, a1 = a0 + Math.PI / 2;
    return add("path", { d: `M ${p(ro, a0)} A ${ro} ${ro} 0 0 1 ${p(ro, a1)} L ${p(ri, a1)} A ${ri} ${ri} 0 0 0 ${p(ri, a0)} Z`, fill: "currentColor" });
  });
  recReveal.push([rings[1]], [rings[0]]);
  for (let i = REC_GROOVES.length - 1; i >= 0; i--) recReveal.push(byGroove[i]);
  recReveal.push(solids);
}

// pointer in record units, relative to its centre
const recPointer = { x: 1e6, y: 1e6, vx: 0, vy: 0, t: 0, active: false };
window.addEventListener("pointermove", (e) => {
  if (!recSvg) return;
  const rect = recSvg.getBoundingClientRect();
  if (!rect.width) return;
  const x = ((e.clientX - rect.left) * 2 * REC_C) / rect.width - REC_C;
  const y = ((e.clientY - rect.top) * 2 * REC_C) / rect.height - REC_C;
  const now = performance.now(), dt = Math.max(8, now - recPointer.t) / 1000;
  if (recPointer.active) {
    recPointer.vx += ((x - recPointer.x) / dt - recPointer.vx) * 0.5;
    recPointer.vy += ((y - recPointer.y) / dt - recPointer.vy) * 0.5;
  }
  Object.assign(recPointer, { x, y, t: now, active: true });
}, { passive: true });
document.addEventListener("pointerleave", () => { recPointer.active = false; recPointer.x = recPointer.y = 1e6; });

const REC_PUSH_RADIUS = 70, REC_PUSH = 1700; // record units (482 across)
let recNextShuffle = 1.2, recLast = 0;
function recTick(now) {
  const dt = recLast ? Math.min(0.033, (now - recLast) / 1000) : 1 / 60;
  recLast = now;
  const rect = recSvg.getBoundingClientRect();
  if (rect.bottom > 0 && rect.top < window.innerHeight && !reducedMotion.matches) {
    recNextShuffle -= dt;
    if (recNextShuffle <= 0) {
      const count = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        const q = recQuarters[Math.floor(Math.random() * recQuarters.length)];
        const step = [45, 90, 90, 135, 180][Math.floor(Math.random() * 5)];
        q.target += Math.random() < 0.5 ? -step : step;
      }
      recNextShuffle = SHUFFLE_EVERY[0] + Math.random() * (SHUFFLE_EVERY[1] - SHUFFLE_EVERY[0]);
    }
    recPointer.vx *= Math.exp(-dt / 0.12);
    recPointer.vy *= Math.exp(-dt / 0.12);
    const ease = 1 - Math.exp(-dt / (SLIDE_SECONDS / 4));
    const swirlFade = Math.exp(-dt / (SWIRL_DECAY / 3));
    for (const q of recQuarters) {
      const scrollSpin = tapeSpeed * SCROLL_SPIN * (q.band % 2 ? -1 : 1) * (1 + q.band * 0.15);
      q.offset += (q.target - q.offset) * ease;
      q.swirl *= swirlFade;
      const rotRad = ((q.angle + q.offset) * Math.PI) / 180;
      for (const s of q.steps) {
        const a = s.mid + rotRad;
        const px = s.r * Math.cos(a), py = s.r * Math.sin(a);
        const dx = px - recPointer.x, dy = py - recPointer.y;
        const e = Math.exp(-(dx * dx + dy * dy) / (REC_PUSH_RADIUS * REC_PUSH_RADIUS));
        const near = e > 0.02 ? e : 0;
        s.v += (REC_PUSH * near - SPRING * s.u - DAMPING * s.v) * dt;
        s.u += s.v * dt;
        if (near > 0.02) {
          const tx = -Math.sin(a), ty = Math.cos(a);
          q.swirl += ((recPointer.vx * tx + recPointer.vy * ty) / s.r) * (180 / Math.PI) * near * SWIRL_GAIN * dt;
        }
        if (Math.abs(s.u) > 0.01 || Math.abs(s.v) > 0.01) {
          s.path.setAttribute("transform", `translate(${(s.u * Math.cos(s.mid)).toFixed(2)} ${(s.u * Math.sin(s.mid)).toFixed(2)})`);
          s.moved = true;
        } else if (s.moved) {
          s.path.removeAttribute("transform");
          s.u = s.v = 0;
          s.moved = false;
        }
      }
      q.swirl = Math.max(-SWIRL_MAX, Math.min(SWIRL_MAX, q.swirl));
      q.angle += (q.drift + scrollSpin + q.swirl) * dt;
      q.g.setAttribute("transform", `rotate(${((q.angle + q.offset) % 360).toFixed(2)} ${REC_C} ${REC_C})`);
    }
  }
  requestAnimationFrame(recTick);
}
if (recSvg) requestAnimationFrame(recTick);

// ---------- About: arrives as a circle, then the grooves, then the whole sheet ----------
// Progress q runs 0 → 1:
//   0    – 0.2   a white circle opens round the record
//   0.12 – 0.42  the grooves fade in, from the centre out (the two solid quarter bands last)
//   0.45 – 0.72  the circle grows until it is the whole sheet
//   0.62 – 0.85  text, photo, rules and wear come in
// Wide screens: q follows the scroll (from when the section is 60% up the screen to near
// the end of its pin). Narrow screens (not pinned): it plays over 1.5s once in view.
const storyPin = document.querySelector(".story__pin");
const storySpacer = document.querySelector(".story__spacer");
const storyGrooves = recSvg;
const grooveOrder = recReveal; // centre first, out to the edge, the solid bands last
const STORY_PLAY_MS = 1500;
const STORY_W = 1311, STORY_H = 944; // design size of the sheet
const storyContent = document.querySelector("[data-story-content]");
const storyIsFluid = () => storySection.classList.contains("is-fluid");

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
    const spare = sw - STORY_W * k;
    set("--story-x", `${spare > 60 ? (spare / 2).toFixed(1) : 0}px`);
    return;
  }
  const pad = deckMobile.matches ? 16 : 24;
  const frameTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--frame-top")) || 40;
  const sheetLeft = storySheet.getBoundingClientRect().left, sw2 = storySheet.clientWidth;
  const nav = document.querySelector(".chrome .nav").getBoundingClientRect();
  const beside = sw2 - (nav.right - sheetLeft) - 2 * pad >= 380;
  const left = beside ? nav.right - sheetLeft + 32 : pad;
  const top = beside ? nav.top - frameTop : nav.bottom - frameTop + (deckMobile.matches ? 16 : 28);
  const colW = sw2 - left - pad;
  set("--story-pad", `${pad}px`);
  set("--col-left", `${left}px`);
  set("--col-top", `${top}px`);
  // the design's measure: 448px of text at 22px; never above 22px or below 16px
  set("--story-font", `${Math.max(16, Math.min(22, (colW * 22) / 448)).toFixed(1)}px`);
}

// The About link (and opening the page at #about) lands where the sheet is whole, not
// where its arrival starts
function storyLandingY() {
  const top = storySection.getBoundingClientRect().top + window.scrollY;
  if (storyIsFluid()) return top;
  return top + storySpacer.offsetHeight * 0.9; // q reaches 1 at 85% of the pin
}
// Getting there opens the Work cases on the way, which pushes About down, so the cases
// are opened first and the landing is checked again once the scroll settles.
function goToStory(smooth) {
  if (!storySection) return;
  cases.forEach((c) => c.classList.add("is-open"));
  let tries = 0, lastY = -1, still = 0;
  window.scrollTo({ top: storyLandingY(), behavior: smooth ? "smooth" : "auto" });
  const check = () => {
    const y = window.scrollY;
    still = Math.abs(y - lastY) < 0.5 ? still + 1 : 0;
    lastY = y;
    if (still < 8) return requestAnimationFrame(check); // still moving
    const want = storyLandingY();
    if (Math.abs(want - y) > 4 && tries++ < 4) {
      still = 0;
      window.scrollTo({ top: want, behavior: smooth ? "smooth" : "auto" });
      requestAnimationFrame(check);
    }
  };
  requestAnimationFrame(check);
}
document.querySelectorAll('a[href="#about"]').forEach((a) => a.addEventListener("click", (e) => {
  if (!storySection) return;
  e.preventDefault();
  history.pushState(null, "", "#about");
  goToStory(!reducedMotion.matches);
}));
if (location.hash === "#about" && storySection) {
  window.addEventListener("load", () => goToStory(false));
}
let storyPlay = null; // { start } while playing by time on narrow screens
let storyQ = -1;

function renderStory(q) {
  if (!storySheet) return;
  if (q === storyQ) return;
  storyQ = q;
  const W = storySheet.clientWidth, Hs = storySheet.clientHeight;
  const g = storyGrooves.getBoundingClientRect(), sb = storySheet.getBoundingClientRect();
  const cx = g.left - sb.left + g.width / 2, cy = g.top - sb.top + g.height / 2;
  const R0 = (g.width / 2) * 1.02;
  const Rmax = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, Hs - cy), Math.hypot(W - cx, Hs - cy));
  const r = lerp(R0 * easeOut(range(q, 0, 0.2)), Rmax, easeInOut(range(q, 0.45, 0.72)));
  const whole = q >= 1;
  storySheet.style.setProperty("--story-clip", whole ? "none" : `circle(${r.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`);
  storySheet.classList.toggle("is-whole", whole);
  storySheet.classList.toggle("is-solid", q >= 0.66);
  const n = grooveOrder.length;
  grooveOrder.forEach((els, i) => {
    const a = 0.12 + (i / n) * 0.24;
    const o = range(q, a, a + 0.06).toFixed(3);
    for (const el of els) el.style.opacity = o;
  });
  storySheet.style.setProperty("--story-content", easeInOut(range(q, 0.62, 0.85)).toFixed(3));
}
const easeOut = (t) => 1 - (1 - t) * (1 - t);

function storyProgress() {
  const H = window.innerHeight;
  const top = storyPin.parentElement.getBoundingClientRect().top;
  const pin = storySpacer.offsetHeight;
  return clamp01((H * 0.6 - top) / (H * 0.6 + pin * 0.85)); // done before the pin lets go
}

function updateStory() {
  if (!storySheet) return;
  if (reducedMotion.matches) { storyPlay = null; renderStory(1); return; }
  if (!storyIsFluid()) { storyPlay = null; renderStory(storyProgress()); return; }
  // narrow: play once the middle of the grooves (where the circle opens) is on screen;
  // reset when the sheet is back below the screen
  const top = storySheet.getBoundingClientRect().top, H = window.innerHeight;
  const gr = storyGrooves.getBoundingClientRect(), gy = gr.top + gr.height / 2;
  if (!storyPlay && storyQ < 1 && gy < H * 0.8 && gy > H * 0.1) {
    storyPlay = { start: performance.now() };
    const step = (now) => {
      if (!storyPlay) return;
      const q = clamp01((now - storyPlay.start) / STORY_PLAY_MS);
      renderStory(q);
      if (q < 1) requestAnimationFrame(step); else storyPlay = null;
    };
    requestAnimationFrame(step);
  } else if (!storyPlay && top > H * 1.1) {
    renderStory(0);
  }
}

let storyQueued = false;
function queueStory() {
  if (storyQueued) return;
  storyQueued = true;
  requestAnimationFrame(() => { storyQueued = false; updateStory(); queueStage(); });
}
window.addEventListener("scroll", queueStory, { passive: true });
window.addEventListener("resize", () => { fitStory(); storyQ = -1; queueStory(); });
fitStory();
document.fonts?.ready.then(() => { fitStory(); storyQ = -1; queueStory(); });
reducedMotion.addEventListener?.("change", queueStory);
updateStory();

// ---------- Background glow ----------
// Soft, smoky blobs of light on near-black with fine film grain, like the window
// behind Monolog.
// Scrolling moves, grows and dims the blobs and swings a dark band across them; the
// change eases in, so the glow drifts rather than jumps.

const GLOW_DARK = [0.035, 0.035, 0.035]; // #090909
const GLOW_LIGHT = [0.24, 0.255, 0.24]; // dim grey-green smoke
const GLOW_EASE = 0.08; // per frame, how quickly the glow follows the scroll

const glowCanvas = document.querySelector(".glow");
const gl = glowCanvas && glowCanvas.getContext("webgl", { antialias: false, premultipliedAlpha: false });

if (gl) {
  const vs = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;
  const fs = `
precision highp float;
uniform vec2 u_res;      // canvas size in device px
uniform float u_dpr;
uniform float u_p;       // eased scroll progress 0..1
uniform vec3 u_dark, u_light;
uniform vec4 u_nav;      // logo + menu box in CSS px (l, t, r, b) — kept dark for legibility

float blob(vec2 uv, vec2 c, float r) { vec2 d = uv - c; return exp(-dot(d, d) / (r * r)); }

void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_dpr;   // CSS px, y down
  vec2 size = u_res / u_dpr;
  vec2 uv = px / size.y;                                              // aspect-correct
  float ax = size.x / size.y;
  float p = u_p;

  float f = 0.0;
  f += 1.00 * blob(uv, vec2(ax * (0.06 + 0.35 * p), 0.06 + 0.15 * sin(p * 3.1)), 0.48 + 0.08 * p);
  f += 0.95 * blob(uv, vec2(ax * (1.0 - 0.30 * p), 0.98 - 0.55 * p), 0.42);
  f += 0.45 * blob(uv, vec2(ax * (0.55 + 0.25 * sin(p * 4.0)), 0.55 + 0.20 * p), 0.24 + 0.08 * (1.0 - p));
  f += 0.40 * blob(uv, vec2(ax * (0.30 + 0.40 * p), 1.05), 0.35);

  // dark sweep: a soft diagonal band that rotates and slides with the scroll
  float ang = 0.55 + 0.9 * p;
  vec2 n = vec2(sin(ang), -cos(ang));
  float lane = dot(uv - vec2(ax * 0.5, 0.48 + 0.1 * p), n);
  f -= 1.1 * exp(-lane * lane / (0.16 * 0.16));

  // keep the logo/menu corner dark so white text stays readable
  vec2 q = max(vec2(u_nav.x, u_nav.y) - px, px - vec2(u_nav.z, u_nav.w));
  float dBox = length(max(q, 0.0));
  f *= mix(0.25, 1.0, smoothstep(0.0, 220.0, dBox));

  // mostly black: only the cores of the blobs reach full light
  float b = clamp((f - 0.12) * 1.05, 0.0, 1.0);
  b = b * b * (3.0 - 2.0 * b);

  // smooth smoky light (like the window behind Monolog), plus a faint warm horizon
  float horizon = exp(-pow((uv.y - (0.62 - 0.12 * p)) / 0.035, 2.0)) * smoothstep(0.0, 0.5, b) * 0.35;
  vec3 col = mix(u_dark, u_light, b * 0.85) + vec3(0.07, 0.06, 0.04) * horizon;

  // fine film grain so the gradient doesn't band
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (grain - 0.5) * 0.025;

  gl_FragColor = vec4(col, 1.0);
}`;
  const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aLoc = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(aLoc);
  gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  const uRes = U("u_res"), uDpr = U("u_dpr"), uP = U("u_p"), uNav = U("u_nav");
  gl.uniform3fv(U("u_dark"), GLOW_DARK);
  gl.uniform3fv(U("u_light"), GLOW_LIGHT);

  let glowP = scrollProgress(), glowRaf = 0;

  function glowSize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    glowCanvas.width = Math.round(window.innerWidth * dpr);
    glowCanvas.height = Math.round(window.innerHeight * dpr);
    gl.viewport(0, 0, glowCanvas.width, glowCanvas.height);
    gl.uniform2f(uRes, glowCanvas.width, glowCanvas.height);
    gl.uniform1f(uDpr, dpr);
    const r = [document.querySelector(".logo"), document.querySelector(".nav")].map((e) => e.getBoundingClientRect());
    gl.uniform4f(uNav, Math.min(r[0].left, r[1].left), Math.min(r[0].top, r[1].top), Math.max(r[0].right, r[1].right), Math.max(r[0].bottom, r[1].bottom));
  }

  function glowDraw() {
    gl.uniform1f(uP, glowP);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function glowTick() {
    const target = scrollProgress();
    glowP = reducedMotion.matches ? target : glowP + (target - glowP) * GLOW_EASE;
    if (Math.abs(target - glowP) < 0.0005) glowP = target;
    glowDraw();
    glowRaf = glowP === target ? 0 : requestAnimationFrame(glowTick);
  }

  const glowKick = () => { if (!glowRaf) glowRaf = requestAnimationFrame(glowTick); };
  window.addEventListener("scroll", glowKick, { passive: true });
  window.addEventListener("resize", () => { glowSize(); glowDraw(); });
  glowSize();
  glowDraw();
}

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

// ---------- Headline: letters melt into liquid that stretches toward the mouse ----------
// While the mouse is over the headline, the text is drawn by a small WebGL shader
// instead of the DOM (the DOM text stays for screen readers and selection, just
// transparent). Near the cursor the letters melt: their ink is blurred and re-thresholded
// so neighbouring strokes fuse like liquid, it is pulled out toward the cursor, drags
// behind fast moves, wobbles a little and leaves a soft dark glow. If the mouse rests on
// the headline the melt stays; it flows back into crisp type once the mouse leaves.

const MELT_RADIUS = 120; // px, how far from the cursor letters melt
const MELT_PULL = 42; // px, how far ink is stretched toward the cursor
const MELT_PAD = 90; // px of room around the text for stretched ink

function meltHeadline(headline) {
  const canvas = document.createElement("canvas");
  canvas.className = "headline__melt";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", { premultipliedAlpha: false, antialias: false });
  if (!gl) return;
  headline.append(canvas);

  const vs = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
  const fs = `precision highp float;
uniform sampler2D u_tex, u_soft; uniform vec2 u_size, u_head, u_tail; uniform float u_melt, u_time, u_dpr;
float ink(vec2 p){ return texture2D(u_tex, p / u_size).a; }
void main(){
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  float R = ${MELT_RADIUS.toFixed(1)} * u_dpr;
  vec2 d = p - u_head; float r = length(d);
  float w = exp(-r * r / (R * R)) * u_melt;                 // melt around the cursor
  vec2 dt = p - u_tail;
  float wt = exp(-dot(dt, dt) / (R * R * 0.7)) * u_melt;     // and along the trail
  float W = max(w, wt * 0.8);
  // stretch toward the cursor: sample further away from it (eased to 0 at the cursor)
  vec2 dir = r > 0.001 ? d / r : vec2(0.0);
  vec2 s = p + dir * ${MELT_PULL.toFixed(1)} * u_dpr * w * smoothstep(0.0, 45.0 * u_dpr, r);
  // drag: ink trails the movement (head ahead of tail)
  s += (u_tail - u_head) * 0.55 * wt;
  // slow liquid wobble
  s += vec2(sin(p.y * 0.04 / u_dpr + u_time * 2.1), cos(p.x * 0.033 / u_dpr + u_time * 1.7)) * 3.5 * u_dpr * W;
  // melt: blur the ink, then threshold so strokes fuse like droplets
  float rad = (1.5 + 10.0 * W) * u_dpr;
  float b = ink(s) * 0.2;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    vec2 o = vec2(cos(a), sin(a));
    b += ink(s + o * rad) * 0.06 + ink(s + o * rad * 0.45) * 0.04;
  }
  // wide, soft halo of the same (stretched) ink, from a pre-blurred copy of the text
  float g = texture2D(u_soft, s / u_size).a;
  float crisp = ink(s);
  float goo = smoothstep(0.3, 0.52, b);
  float a = mix(crisp, goo, smoothstep(0.04, 0.35, W));
  float halo = smoothstep(0.0, 0.6, g) * 0.6 * smoothstep(0.05, 0.6, W);
  a = a + (1.0 - a) * halo;                                    // soft dark glow around the melt
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const makeTex = (unit) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const tex = makeTex(0), soft = makeTex(1);
  gl.uniform1i(gl.getUniformLocation(prog, "u_tex"), 0);
  gl.uniform1i(gl.getUniformLocation(prog, "u_soft"), 1);
  const U = (n) => gl.getUniformLocation(prog, n);
  const u = { size: U("u_size"), head: U("u_head"), tail: U("u_tail"), melt: U("u_melt"), time: U("u_time"), dpr: U("u_dpr") };

  // Rasterise the headline exactly where the DOM draws it (in the headline's own,
  // unscaled coordinates, so it also works while the stage is shrinking)
  let dpr = 1, scale = 1;
  const raster = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = headline.offsetWidth + 2 * MELT_PAD, H = headline.offsetHeight + 2 * MELT_PAD;
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const hb = headline.getBoundingClientRect();
    scale = headline.offsetWidth / hb.width || 1;
    const c = document.createElement("canvas");
    c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.fillStyle = "#000";
    g.textBaseline = "alphabetic";
    for (const line of headline.querySelectorAll(".headline__line")) {
      const cs = getComputedStyle(line);
      const size = parseFloat(cs.fontSize);
      g.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
      g.letterSpacing = `${(parseFloat(cs.letterSpacing) || 0).toFixed(3)}px`;
      const ascent = g.measureText("Hg").fontBoundingBoxAscent;
      for (const node of line.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const text = node.textContent, start = text.search(/\S/);
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, text.trimEnd().length);
        const r = range.getBoundingClientRect();
        g.fillText(text.trim(), (r.left - hb.left) * scale + MELT_PAD, (r.top - hb.top) * scale + MELT_PAD + ascent);
      }
    }
    const sc = document.createElement("canvas");
    sc.width = c.width; sc.height = c.height;
    const sg = sc.getContext("2d");
    sg.filter = `blur(${(16 * dpr).toFixed(1)}px)`;
    sg.drawImage(c, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, soft);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sc);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.size, canvas.width, canvas.height);
    gl.uniform1f(u.dpr, dpr);
  };
  let ready = false;
  document.fonts.ready.then(() => { raster(); ready = true; });
  window.addEventListener("resize", () => { if (ready) raster(); });

  const head = { x: 0, y: 0 }, tail = { x: 0, y: 0 };
  let melt = 0, primed = false, box = headline.getBoundingClientRect();
  const show = (on) => {
    canvas.style.visibility = on ? "visible" : "hidden";
    headline.classList.toggle("is-melting", on);
  };

  hoverEffect(headline, 40,
    (dt, now) => {
      if (!ready) return false;
      // mouse in the headline's own coordinates, plus the canvas padding
      const mx = (mouse.x - box.left) * scale + MELT_PAD, my = (mouse.y - box.top) * scale + MELT_PAD;
      const over = mx > MELT_PAD - 20 && my > MELT_PAD - 20 && mx < canvas.width / dpr - MELT_PAD + 20 && my < canvas.height / dpr - MELT_PAD + 20;
      if (!primed) { head.x = tail.x = mx; head.y = tail.y = my; primed = true; }
      head.x += (mx - head.x) * (1 - Math.exp(-dt / 0.06));
      head.y += (my - head.y) * (1 - Math.exp(-dt / 0.06));
      tail.x += (head.x - tail.x) * (1 - Math.exp(-dt / 0.25));
      tail.y += (head.y - tail.y) * (1 - Math.exp(-dt / 0.25));
      // melt builds while the mouse is over the headline and holds while it rests there
      melt += ((over ? 1 : 0) - melt) * (1 - Math.exp(-dt / (over ? 0.25 : 0.5)));
      if (melt < 0.003 && !over) { melt = 0; return false; }
      show(true);
      gl.uniform2f(u.head, head.x * dpr, head.y * dpr);
      gl.uniform2f(u.tail, tail.x * dpr, tail.y * dpr);
      gl.uniform1f(u.melt, melt);
      gl.uniform1f(u.time, now / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
    () => { melt = 0; primed = false; show(false); },
    () => { box = headline.getBoundingClientRect(); if (box.width) scale = headline.offsetWidth / box.width; });
  show(false);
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
    () => { for (const p of plates) { p.x = p.y = p.vx = p.vy = 0; render(p); } },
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
  const measure = () => { box = graphSvg.getBoundingClientRect(); };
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
  springParticles();
  const headline = document.querySelector(".headline");
  if (headline) meltHeadline(headline);
  const portrait = document.querySelector(".portrait");
  if (portrait) splitPlates(portrait);
  const storyPortrait = document.querySelector(".story__portrait");
  if (storyPortrait) splitPlates(storyPortrait);
}
