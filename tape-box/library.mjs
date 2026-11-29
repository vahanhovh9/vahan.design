// Tape box library: damage and board textures, all drawn from scratch.
//
// Every damage is a little height map (how the board is dented, torn or lifted) plus a
// mask of where the print has gone and the bare board shows. One lamp, at the top left
// (45°), lights all of them, so dents, chips and grain agree with the boxes' own light.
// Nothing here is cut out of a photo; the photos only taught the shapes (see `seen`).
//
// Sizes are CSS px; pieces are drawn at DENSITY× for sharp screens.

export const DENSITY = 2;

// ---------- Noise ----------
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mod = (v, n) => ((v % n) + n) % n;
// smooth noise, about -1…1; pass a period (in cells) to make it tile
export function noise(seed) {
  const hash = (x, y) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647 ^ 0x5bd1e995);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296 * Math.PI * 2;
  };
  return (x, y, px = 0, py = 0) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const g = (ix, iy) => {
      const a = hash(px ? mod(ix, px) : ix, py ? mod(iy, py) : iy);
      return Math.cos(a) * (x - ix) + Math.sin(a) * (y - iy);
    };
    const s = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const u = s(fx), v = s(fy);
    const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
    return 1.5 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
  };
}
export function fbm(n, x, y, octaves = 4, px = 0, py = 0) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * n(x * f + (px ? 0 : i * 17.3), y * f + (py ? 0 : i * 9.1), px * f, py * f);
    amp *= 0.5; f *= 2;
  }
  return sum;
}
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ---------- The lamp ----------
// Towards the light: up and to the left in equal parts (45°), and above the box.
const LAMP = (() => { const v = [-1, -1, 1.5], l = Math.hypot(...v); return v.map((c) => c / l); })();
// how much light a slope catches, 1 = as much as the flat board
export function lit(dx, dy) {
  return Math.max(0, (-dx * LAMP[0] - dy * LAMP[1] + LAMP[2]) / Math.hypot(dx, dy, 1)) / LAMP[2];
}

// ---------- A piece of damage ----------
// board colour where the print is gone, per card stock
export const STOCK = {
  green: { board: [252, 252, 226], face: "#a1ff82" },
  black: { board: [188, 180, 164], face: "#1a1a1a" },
  white: { board: [158, 145, 122], face: "#f6f5f0" },
  yellow: { board: [236, 230, 208], face: "#ffff5a" },
  canvas: { board: [74, 72, 68], face: "#000" }, // worn black, kept darker than the cards' chips
};

export class Piece {
  constructor(w, h, seed) {
    Object.assign(this, { w, h, seed, W: w * DENSITY, H: h * DENSITY });
    const n = this.W * this.H;
    this.height = new Float32Array(n); // dents (-) and lifts (+), CSS px
    this.bare = new Float32Array(n); // 0…1, print gone
    this.tint = new Float32Array(n * 4); // colour soaked into the print (r, g, b, a)
    this.rnd = random(seed);
    this.noise = noise(seed);
  }
  each(fn) {
    for (let y = 0, i = 0; y < this.H; y++)
      for (let x = 0; x < this.W; x++, i++) fn((x + 0.5) / DENSITY, (y + 0.5) / DENSITY, i);
  }
  addBare(i, v) { this.bare[i] = Math.max(this.bare[i], clamp(v)); }
  addTint(i, [r, g, b], a) {
    const t = this.tint, k = i * 4, A = a + t[k + 3] * (1 - a);
    if (A <= 0) return;
    [r, g, b].forEach((c, j) => { t[k + j] = (c * a + t[k + j] * t[k + 3] * (1 - a)) / A; });
    t[k + 3] = A;
  }
  // → RGBA, transparent where the board is untouched
  render(stock = "black") {
    const { W, H, height, bare, tint } = this, board = STOCK[stock].board;
    const out = new Uint8Array(W * H * 4), fibre = noise(this.seed + 99);
    // the print is a thin skin on the board: where it stops there is a small step
    const z = (x, y) => {
      const i = clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1);
      return height[i] + (1 - bare[i]) * 0.35;
    };
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const dx = (z(x + 1, y) - z(x - 1, y)) * DENSITY / 2, dy = (z(x, y + 1) - z(x, y - 1)) * DENSITY / 2;
      const l = lit(dx, dy) - 1;
      let r = 0, g = 0, b = 0, a = 0;
      const over = (R, G, B, A) => {
        const n = A + a * (1 - A);
        if (n > 0) { r = (R * A + r * a * (1 - A)) / n; g = (G * A + g * a * (1 - A)) / n; b = (B * A + b * a * (1 - A)) / n; a = n; }
      };
      const k = i * 4;
      over(tint[k], tint[k + 1], tint[k + 2], tint[k + 3]);
      if (l > 0.01) over(255, 247, 232, Math.min(0.42, l * 0.38));
      if (l < -0.01) over(0, 0, 0, Math.min(0.7, -l * 0.75));
      if (bare[i] > 0) {
        const f = 0.84 + 0.22 * fibre(x * 0.16, y * 0.34) + 0.12 * fibre(x * 0.7, y * 0.7);
        const s = clamp(f * (1 + l * 0.4), 0.5, 1.2);
        over(board[0] * s, board[1] * s, board[2] * s, bare[i] * 0.94);
      }
      // rounded to a few steps so the files stay small
      const A = Math.round(a * 255 / 6) * 6;
      if (A < 6) continue;
      out[k] = clamp(Math.round(r / 12) * 12, 0, 255); out[k + 1] = clamp(Math.round(g / 12) * 12, 0, 255);
      out[k + 2] = clamp(Math.round(b / 12) * 12, 0, 255); out[k + 3] = Math.min(255, A);
    }
    return { width: W, height: H, data: out };
  }
}

// ---------- Damages ----------
// Chips along one side of a piece. They come in clusters with clean board between them
// and fade out towards the ends, so they never read as a drawn line.
function chips(p, side, { depth = 5, amount = 0.5, from = 0, to = 1, seed = 0, fade = 0.18 } = {}) {
  const n = noise(p.seed + 31 + seed), along = side === "left" || side === "right" ? p.h : p.w;
  p.each((x, y, i) => {
    const d = side === "left" ? x : side === "right" ? p.w - x : side === "top" ? y : p.h - y;
    if (d > depth * 2.4) return;
    const s = side === "left" || side === "right" ? y : x, t = s / along;
    const ends = smooth(from, from + fade, t) * (1 - smooth(to - fade, to, t));
    const cluster = smooth(0.35 - amount, 0.75 - amount * 0.6, n(s * 0.022, 3.7) * 0.75 + n(s * 0.075, 8.2) * 0.45 + 0.1);
    const reach = depth * cluster * ends * clamp(0.55 + 0.9 * fbm(n, s * 0.06, 1.1, 3));
    const rag = n(x * 0.2, y * 0.2) * 2.4 + n(x * 0.55, y * 0.55) * 1.3 + n(x * 1.3, y * 1.3) * 0.7;
    const edge = reach + rag * Math.min(1, reach) - d;
    if (reach > 0.15) p.addBare(i, smooth(-0.15, 0.45, edge));
    // flecks broken off just beyond the flake
    if (cluster * ends > 0.3) p.addBare(i, smooth(0.3, 0.5, n(x * 0.5, y * 0.5) * 0.7 + n(x * 1.1, y * 1.1) * 0.5 - d / (depth * 5)) * 0.8 * cluster * ends);
    p.height[i] -= 0.9 * Math.exp(-d / 3) * cluster * ends; // the fold is knocked down there
  });
}

// Speckled rub: only the tops of the grain lose their ink, thinning out from (cx, cy)
function rub(p, cx, cy, radius, { strength = 1, stretch = 1, angle = 0 } = {}) {
  const n = noise(p.seed + 57), c = Math.cos(angle), s = Math.sin(angle);
  p.each((x, y, i) => {
    const X = (x - cx) * c + (y - cy) * s, Y = (-(x - cx) * s + (y - cy) * c) * stretch;
    const near = 1 - Math.hypot(X, Y) / radius;
    if (near <= 0) return;
    const patch = 0.55 + 0.6 * n(x * 0.05, y * 0.05);
    const grain = n(x * 0.34, y * 0.52) * 0.6 + n(x * 0.95, y * 1.1) * 0.5;
    p.addBare(i, smooth(0, 0.2, grain - 0.62 + near * patch * 0.8 * strength) * (0.3 + 0.65 * near) * Math.min(1, strength));
  });
}

const CORNER = { tl: [0, 0], tr: [1, 0], bl: [0, 1], br: [1, 1] };
const SIDES = { tl: ["top", "left"], tr: ["top", "right"], bl: ["bottom", "left"], br: ["bottom", "right"] };

// Corner worn through to the board, going to speckle, with chips running off both sides
function cornerBare(p, at, { size = 15, spread = 70, chip = 4, amount = 0.45 } = {}) {
  const [fx, fy] = CORNER[at], n = noise(p.seed + 11);
  p.each((x, y, i) => {
    const X = fx ? p.w - x : x, Y = fy ? p.h - y : y;
    const r = X + Y - Math.min(X, Y) * 0.3; // a little more along the folds than across
    const reach = size * (1.15 + 0.9 * n(X * 0.09 + 5, Y * 0.09)) + n(x * 0.3, y * 0.3) * 5 + n(x * 0.9, y * 0.9) * 2.5;
    if (r < reach * 1.6) p.addBare(i, smooth(-0.6, 1, reach - r));
    p.height[i] -= 3.5 * Math.exp(-(X * X + Y * Y) / (size * size * 0.8));
  });
  if (spread) rub(p, fx * p.w, fy * p.h, spread, { strength: 0.95 });
  SIDES[at].forEach((side, k) => {
    const start = side === "top" || side === "bottom" ? fx : fy;
    chips(p, side, { depth: chip, amount, seed: k * 7, fade: 0.4, from: start ? 0 : -0.4, to: start ? 1.4 : 1 });
  });
}

const segment = (x, y, [x1, y1], [x2, y2]) => {
  const vx = x2 - x1, vy = y2 - y1, t = clamp(((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy));
  return { t, d: Math.hypot(x - x1 - vx * t, y - y1 - vy * t), side: ((x - x1) * vy - (y - y1) * vx) / Math.hypot(vx, vy) };
};

// Corner dropped on the floor: it folds down along a crease and becomes its own facet,
// with smaller creases running out of it and the ink cracked along the fold
function cornerCrush(p, at, { size = 74, bend = 0.34, size2 = 0.72, bare = 9 } = {}) {
  const [fx, fy] = CORNER[at], n = noise(p.seed + 23);
  const P = (x, y) => [fx ? p.w - x : x, fy ? p.h - y : y];
  const a = [size, -4], b = [-4, size * size2], m = [size * 0.46, size * 0.4];
  const creases = [[a, m, 1], [m, b, 1], [m, [size * 1.02, size * 0.92], 0.55], [m, [size * 0.12, size * 0.08], 0.7], [[size * 0.7, size * 0.16], [size * 1.35, size * 0.3], 0.4]];
  p.each((x, y, i) => {
    let [X, Y] = P(x, y);
    X += n(x * 0.06, y * 0.06) * 2.2; Y += n(x * 0.06 + 40, y * 0.06) * 2.2;
    // how far past the crease, towards the corner
    const past = Math.max(0, Math.min(segment(X, Y, a, m).side * -1, 1e3), 0);
    const inside = (size - X) / size - Y / (size * size2);
    if (inside > 0) p.height[i] -= bend * inside * size * 0.6 * smooth(0, 0.12, inside);
    void past;
    for (const [s, e, k] of creases) {
      const { d, t } = segment(X, Y, s, e);
      if (d > 14) continue;
      const taper = k * (1 - 0.6 * t);
      p.height[i] += taper * (1.1 * Math.exp(-(d * d) / 3.4) - 0.55 * Math.exp(-(d * d) / 40));
      const crack = n(x * 0.3, y * 0.3) + 0.5 * n(x * 1.1, y * 1.1);
      if (d < 1.5) p.addBare(i, smooth(0.28, 0.7, crack) * (1 - d / 1.5) * taper);
    }
  });
  cornerBare(p, at, { size: bare, spread: 46, chip: 4, amount: 0.4 });
}

// Torn fibres sticking out of a fold
function fray(p, side, { count = 60, length = 10, from = 0.15, to = 0.85 } = {}) {
  chips(p, side, { depth: 5, amount: 0.62, from, to });
  const along = side === "left" || side === "right" ? p.h : p.w;
  for (let k = 0; k < count; k++) {
    const t = (p.rnd() + p.rnd()) / 2, s = mix(from, to, t) * along, len = length * (0.25 + p.rnd() * 0.75), lean = (p.rnd() - 0.3) * len;
    const q = (S, D) => side === "left" ? [D, S] : side === "right" ? [p.w - D, S] : side === "top" ? [S, D] : [S, p.h - D];
    stroke(p, q(s, -1), q(s + lean, len), { width: 0.45 + p.rnd() * 0.5, alpha: 0.75, bow: (p.rnd() - 0.5) * 4 });
  }
}

// One thin mark; bow bends it, and it breaks up where the board dips
function stroke(p, a, b, { width = 0.6, alpha = 0.5, bow = 0, breaks = 0, groove = 0.25 } = {}) {
  const n = noise(p.seed + 71 + Math.round(a[0] * 13)), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, steps = Math.ceil(len * DENSITY * 1.5);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, off = bow * 4 * t * (1 - t);
    const cx = mix(a[0], b[0], t) + nx * off, cy = mix(a[1], b[1], t) + ny * off;
    const press = alpha * smooth(0, 0.15, t) * (1 - smooth(0.6, 1, t)) * (breaks ? smooth(-0.1, 0.35, n(t * len * 0.14, 2.2) + 0.45 - breaks) : 1);
    if (press <= 0.01) continue;
    const R = width + 0.6;
    for (let y = Math.floor((cy - R) * DENSITY); y <= (cy + R) * DENSITY; y++) for (let x = Math.floor((cx - R) * DENSITY); x <= (cx + R) * DENSITY; x++) {
      if (x < 0 || y < 0 || x >= p.W || y >= p.H) continue;
      const d = Math.hypot((x + 0.5) / DENSITY - cx, (y + 0.5) / DENSITY - cy), v = 1 - smooth(width * 0.4, width + 0.4, d);
      if (v > 0) { const i = y * p.W + x; p.addBare(i, v * press); p.height[i] = Math.min(p.height[i], -groove * v); }
    }
  }
}

function scratches(p, { count = 9, length = 70, angle = 1.2, spread = 0.7, alpha = 0.42 } = {}) {
  for (let k = 0; k < count; k++) {
    const A = angle + (p.rnd() - 0.5) * spread * 2, L = length * (0.25 + 0.75 * p.rnd());
    const x = p.w * (0.15 + 0.7 * p.rnd()), y = p.h * (0.15 + 0.7 * p.rnd()), dx = Math.cos(A) * L / 2, dy = Math.sin(A) * L / 2;
    stroke(p, [x - dx, y - dy], [x + dx, y + dy], { width: 0.3 + 0.35 * p.rnd(), alpha: alpha * (0.35 + 0.65 * p.rnd()), bow: (p.rnd() - 0.5) * L * 0.18, breaks: 0.45 });
  }
}

// Short diagonal scrapes that start on the edge (another box dragged across it)
function nicks(p, { groups = 3 } = {}) {
  for (let g = 0; g < groups; g++) {
    const x0 = p.w * (0.12 + 0.76 * (g + p.rnd() * 0.6) / groups), count = 4 + Math.floor(p.rnd() * 6);
    for (let k = 0; k < count; k++) {
      const x = x0 + (p.rnd() - 0.5) * 16, L = 8 + p.rnd() * 20;
      stroke(p, [x, -1], [x + L * 0.42, L], { width: 0.4 + p.rnd() * 0.9, alpha: 0.25 + p.rnd() * 0.45, breaks: 0.2 });
    }
  }
  chips(p, "top", { depth: 3, amount: 0.3, from: 0.05, to: 0.95 });
}

// Pin-sized pits: a dark hole, a raised lip, bright on the far side from the lamp
function pits(p, { count = 9 } = {}) {
  for (let k = 0; k < count; k++) {
    const cx = p.w * (0.08 + 0.84 * p.rnd()), cy = p.h * (0.08 + 0.84 * p.rnd()), R = 1 + p.rnd() * p.rnd() * 2.4, n = noise(p.seed + 200 + k);
    const open = p.rnd() > 0.35;
    p.each((x, y, i) => {
      const r = Math.hypot(x - cx, y - cy) * (1 + 0.28 * n(x * 0.5, y * 0.5));
      if (r > R * 3) return;
      p.height[i] += R * (0.55 * Math.exp(-Math.pow((r - R * 1.35) / (R * 0.4), 2)) - 1.1 * Math.exp(-Math.pow(r / R, 4)));
      if (open) p.addBare(i, 0.85 * Math.exp(-Math.pow((r - R * 1.1) / (R * 0.32), 2)) * smooth(-0.5, 0.3, (x - cx + y - cy) / R));
      p.addTint(i, [14, 11, 8], 0.75 * (1 - smooth(R * 0.5, R, r)));
    });
  }
}

// Sticky tape pulled off, taking the print with it in streaks along the pull
function tapeLift(p, { angle = 0.08, width = 0.62, strength = 1 } = {}) {
  const n = noise(p.seed + 41), c = Math.cos(angle), s = Math.sin(angle);
  p.each((x, y, i) => {
    const X = (x - p.w / 2) * c + (y - p.h / 2) * s, Y = -(x - p.w / 2) * s + (y - p.h / 2) * c;
    const hw = p.w * width / 2 + n(Y * 0.12, 4) * 1.2, top = -p.h * 0.4 + n(X * 0.2, 9) * 4, end = p.h * 0.38 + n(X * 0.16, 2) * 9;
    const inside = smooth(0, 1.4, hw - Math.abs(X)) * smooth(0, 1.5, Y - top) * smooth(0, 5, end - Y);
    if (inside <= 0) return;
    const streak = n(X * 0.3, Y * 0.055) * 0.8 + n(X * 0.9, Y * 0.28) * 0.5 + n(X * 1.4, Y * 1.2) * 0.25;
    const rimward = smooth(hw - 7, hw, Math.abs(X)) * 0.3;
    p.addBare(i, inside * smooth(0.05, 0.4, streak + rimward + 0.12 * strength) * 0.85 * strength);
    p.height[i] += inside * 0.25 * streak;
  });
}

// Old sticky tape that stayed on: yellowed, darker at its edges, with a torn end
function tapeGhost(p, { angle = -0.05 } = {}) {
  const n = noise(p.seed + 43), c = Math.cos(angle), s = Math.sin(angle);
  p.each((x, y, i) => {
    const X = (x - p.w / 2) * c + (y - p.h / 2) * s, Y = -(x - p.w / 2) * s + (y - p.h / 2) * c;
    const hw = p.w * 0.42 + n(Y * 0.25, 1) * 3, hh = p.h * 0.32;
    const dx = hw - Math.abs(X), dy = hh - Math.abs(Y), inside = smooth(0, 1.2, dx) * smooth(0, 1, dy);
    if (inside <= 0) return;
    const rim = Math.max(1 - smooth(0, 5, dy), 1 - smooth(0, 9, dx));
    const mottled = 0.5 + 0.5 * fbm(n, x * 0.035, y * 0.05, 4);
    p.addTint(i, [176, 128, 58], inside * (0.15 + 0.17 * mottled + 0.16 * rim));
    p.height[i] += inside * 0.4;
  });
}

// A drip that soaked in: pale brown, a darker tide line, and print eaten away in the middle
function stain(p, { size = 0.36, eaten = 0.8, color = [112, 70, 28], alpha = 0.34 } = {}) {
  const n = noise(p.seed + 47), cx = p.w / 2, cy = p.h / 2, R0 = Math.min(p.w, p.h) * size;
  p.each((x, y, i) => {
    const th = Math.atan2(y - cy, x - cx), R = R0 * (1 + 0.26 * n(Math.cos(th) * 0.8 + 7.3, Math.sin(th) * 0.8 + 2.6) + 0.05 * n(x * 0.05, y * 0.05));
    const r = Math.hypot(x - cx, y - cy) / R;
    if (r > 1.25) return;
    const body = 1 - smooth(0.93, 1.03, r), tide = Math.exp(-Math.pow((r - 0.96) / 0.03, 2)) * (0.6 + 0.8 * n(Math.cos(th) * 1.5, Math.sin(th) * 1.5));
    p.addTint(i, color, clamp(body * alpha * (0.65 + 0.6 * fbm(n, x * 0.06, y * 0.06, 3)) + tide * alpha * 0.75));
    if (eaten) p.addBare(i, smooth(0.06, 0.3, fbm(n, x * 0.09, y * 0.09, 4) * 1.5 - r * 0.9 + 0.26) * eaten * body);
  });
}

// Foxing: scattered rusty age spots
function foxing(p, { count = 26 } = {}) {
  for (let k = 0; k < count; k++) {
    const cx = p.w * (0.1 + 0.8 * (p.rnd() + p.rnd()) / 2), cy = p.h * (0.1 + 0.8 * (p.rnd() + p.rnd()) / 2), R = 0.8 + p.rnd() ** 3 * 5, a = 0.1 + p.rnd() * 0.22;
    p.each((x, y, i) => { const r = Math.hypot(x - cx, y - cy); if (r < R * 2) p.addTint(i, [150, 96, 46], a * Math.exp(-Math.pow(r / R, 2.4))); });
  }
}

// The reel pressing up through the lid: part of a ring, rubbed along its crest
function reelRing(p, { from = -2.6, to = 0.5, radius = 0.43 } = {}) {
  const n = noise(p.seed + 53), cx = p.w / 2, cy = p.h / 2, R = Math.min(p.w, p.h) * radius;
  p.each((x, y, i) => {
    const r = Math.hypot(x - cx, y - cy), th = Math.atan2(y - cy, x - cx);
    if (Math.abs(r - R) > 18) return;
    const on = smooth(from, from + 0.9, th) * (1 - smooth(to - 0.9, to, th)) * (0.65 + 0.5 * n(th * 2.2, 3));
    const crest = Math.exp(-Math.pow((r - R) / 5, 2));
    p.height[i] += 0.95 * crest * on;
    const grain = n(x * 0.34, y * 0.5) * 0.6 + n(x, y) * 0.5;
    p.addBare(i, smooth(0.3, 0.62, grain + crest * on * 0.32 - 0.12) * crest * on * 0.5);
  });
}

// A long soft crease across the board, the ink cracked here and there
function crease(p, { a = [0.06, 0.75], b = [0.94, 0.22], depth = 1.3 } = {}) {
  const n = noise(p.seed + 61), A = [a[0] * p.w, a[1] * p.h], B = [b[0] * p.w, b[1] * p.h];
  p.each((x, y, i) => {
    const { d, t } = segment(x + n(x * 0.03, y * 0.03) * 5, y + n(x * 0.03 + 9, y * 0.03) * 5, A, B);
    if (d > 22) return;
    const k = smooth(0, 0.25, t) * (1 - smooth(0.7, 1, t));
    p.height[i] += depth * k * (0.9 * Math.exp(-(d * d) / 5) - 0.6 * Math.exp(-(d * d) / 70));
    if (d < 1) p.addBare(i, smooth(0.3, 0.7, n(x * 0.2, y * 0.2) + 0.4 * n(x, y)) * (1 - d) * 0.65 * k);
  });
}

const make = (w, h, seed, fn, ...args) => { const p = new Piece(w, h, seed); fn(p, ...args); return p; };
const corner = (seed, kind, at, o) => make(200, 200, seed, kind, at, o);
const strip = (side, seed, fn, len = 420) => (o) =>
  make(side === "top" || side === "bottom" ? len : 30, side === "top" || side === "bottom" ? 30 : len, seed, fn === "nicks" ? nicks : fn, ...(fn === nicks ? [o] : [side, o]));

// ---------- The library: one specimen of each damage ----------
export const LIBRARY = [
  { id: "bare-corner", name: "Bare corner", seen: "LP 35 green, top left", about: "Rubbed through to the board, breaking into speckle and chips along both folds.", make: () => corner(101, cornerBare, "tl", {}) },
  { id: "crushed-corner", name: "Crushed corner", seen: "LP 35 red, top right", about: "Dropped on its corner: it folds down into its own facet, with creases running out of it.", make: () => corner(102, cornerCrush, "tr", {}) },
  { id: "edge-chips", name: "Edge chips", seen: "DP 26, right side", about: "Clusters of lost print on the fold, with clean board between them.", make: () => strip("bottom", 103, chips)({ depth: 8, amount: 0.55 }) },
  { id: "frayed-edge", name: "Frayed edge", seen: "LP 35 green, right side", about: "Torn fibres sticking out of a fold that has been opened too often.", make: () => strip("top", 104, fray)({}) },
  { id: "edge-nicks", name: "Edge nicks", seen: "LP 35 turquoise, top edge", about: "Short diagonal scrapes where another box was dragged across.", make: () => strip("top", 105, nicks)({}) },
  { id: "grain-rub", name: "Grain rub", seen: "LP 35 turquoise, bottom left", about: "Only the tops of the grain have lost their ink.", make: () => make(220, 160, 106, rub, 110, 80, 100, { stretch: 1.5 }) },
  { id: "hair-scratches", name: "Hair scratches", seen: "LP 35 turquoise, bottom right", about: "Thin bent lines that skip over the dips in the grain.", make: () => make(220, 160, 107, scratches, { alpha: 0.6 }) },
  { id: "pits", name: "Pits", seen: "DP 26, red band", about: "Pin-sized holes: dark inside, the lip bright on the side away from the lamp.", make: () => make(220, 160, 108, pits, { count: 12 }) },
  { id: "tape-lift", name: "Ripped tape", seen: "LP 35 red, above the logo", about: "Tape pulled off, taking the print with it in streaks.", make: () => make(110, 130, 109, tapeLift, {}) },
  { id: "tape-ghost", name: "Yellowed tape", seen: "Agfa PE 65 and Irish boxes (Commons)", about: "Old tape that stayed on and went brown, darkest at its edges.", make: () => make(220, 90, 110, tapeGhost, {}) },
  { id: "stain", name: "Stain", seen: "LP 35 green, top right", about: "A drip that soaked in: a tide line, and print eaten away in the middle.", make: () => make(160, 160, 111, stain, {}) },
  { id: "foxing", name: "Foxing", seen: "added: common on old white board", about: "Rusty age spots.", make: () => make(220, 160, 112, foxing, {}) },
  { id: "reel-ring", name: "Reel imprint", seen: "ring wear, from record sleeve grading guides", about: "The reel pressing through the lid, rubbed along the crest.", make: () => make(300, 300, 113, reelRing, {}) },
  { id: "crease", name: "Crease", seen: "LP 35 red, right side", about: "A long soft fold in the lid with the ink cracked along it.", make: () => make(320, 160, 114, crease, {}) },
];

// ---------- Every card's own history ----------
// [name, piece, background-position, "wide"]. "wide" pieces sit away from the edges and
// are left out on phones, where they would land on the text and photos. Positions are from the card's own corners and
// edges, so nothing stretches. Work grows as its cases open, so its marks are placed in
// px from the top (or the bottom) and stay put on the board while it does.
export const CARDS = {
  canvas: {
    stock: "canvas", story: "The surface the boxes are thrown on: flat and near black, scuffed and scratched in the margins around them.",
    pieces: () => [
      ["tl", corner(51, cornerBare, "tl", { size: 9, spread: 110, chip: 3, amount: 0.3 }), "0 0"],
      ["br", corner(52, cornerBare, "br", { size: 12, spread: 130, chip: 4, amount: 0.4 }), "100% 100%"],
      ["tr", corner(53, cornerBare, "tr", { size: 5, spread: 70, chip: 3, amount: 0.25 }), "100% 0"],
      ["scratch-top", make(360, 96, 54, scratches, { count: 14, length: 120, angle: 0.25, spread: 0.35, alpha: 0.9 }), "24% 0"],
      ["scratch-left", make(90, 360, 55, scratches, { count: 12, length: 110, angle: 1.35, spread: 0.3, alpha: 0.9 }), "0 34%"],
      ["rub-left", make(90, 260, 56, rub, 30, 130, 120, { stretch: 0.8, strength: 0.85 }), "0 74%"],
      ["nicks", strip("top", 57, nicks)({ groups: 3 }), "84% 0"],
      ["right", strip("right", 58, chips)({ depth: 5, amount: 0.4 }), "100% 58%"],
      ["bottom", strip("bottom", 59, chips)({ depth: 5, amount: 0.4 }), "38% 100%"],
    ],
  },
  hero: {
    stock: "green", story: "The favourite. Out on the desk every day: worn at the top left where a thumb opens it, chipped along the sides, its bottom right corner creased. The face is clean.",
    pieces: () => [
      ["tl", corner(11, cornerBare, "tl", { size: 22, spread: 96, chip: 7, amount: 0.55 }), "0 0"],
      ["tr", corner(12, cornerBare, "tr", { size: 6, spread: 34, chip: 3, amount: 0.3 }), "100% 0"],
      ["bl", corner(13, cornerBare, "bl", { size: 12, spread: 120, chip: 5, amount: 0.4 }), "0 100%"],
      ["br", corner(14, cornerCrush, "br", { size: 54, bend: 0.26, bare: 7 }), "100% 100%"],
      ["left", strip("left", 17, chips)({ depth: 5, amount: 0.5 }), "0 48%"],
      ["right", strip("right", 18, chips)({ depth: 4, amount: 0.35 }), "100% 36%"],
    ],
  },
  intro: {
    stock: "black", story: "The one that was dropped. Its top right corner is crushed, and the reel has pressed a ring up through the lid.",
    pieces: () => [
      ["tr", corner(21, cornerCrush, "tr", { size: 96, bend: 0.4, bare: 11 }), "100% 0"],
      ["tl", corner(22, cornerBare, "tl", { size: 5, spread: 40, chip: 3, amount: 0.25 }), "0 0"],
      ["bl", corner(23, cornerBare, "bl", { size: 14, spread: 150, chip: 6, amount: 0.5 }), "0 100%"],
      ["br", corner(24, cornerBare, "br", { size: 6, spread: 70, chip: 3, amount: 0.35 }), "100% 100%"],
      ["bottom", strip("bottom", 25, chips)({ depth: 5, amount: 0.4 }), "62% 100%"],
      ["scratch", make(260, 220, 26, scratches, { count: 11, length: 84 }), "78% 90%", "wide"],
      ["ring", make(560, 560, 27, reelRing, { from: -2.7, to: 0.2 }), "64% 46%", "wide"],
    ],
  },
  work: {
    stock: "black", story: "The archive copy. Pulled off the shelf for years: scraped along the top, frayed down the right side, scuffed wherever it was gripped.",
    pieces: () => [
      ["top", strip("top", 31, nicks, 520)({ groups: 4 }), "34% 0"],
      ["tl", corner(32, cornerCrush, "tl", { size: 50, bend: 0.22, bare: 8 }), "0 0"],
      ["tr", corner(33, cornerBare, "tr", { size: 17, spread: 80, chip: 6, amount: 0.5 }), "100% 0"],
      ["bl", corner(34, cornerBare, "bl", { size: 7, spread: 60, chip: 4, amount: 0.4 }), "0 100%"],
      ["br", corner(35, cornerBare, "br", { size: 22, spread: 120, chip: 8, amount: 0.6 }), "100% 100%"],
      ["fray", strip("right", 36, fray, 520)({ count: 80, length: 11 }), "100% 380px"],
      ["rub", make(150, 340, 37, rub, 0, 170, 150, { stretch: 0.8, strength: 0.9 }), "0 640px"],
      ["left", strip("left", 38, chips, 520)({ depth: 5, amount: 0.45 }), "0 1240px"],
      ["right", strip("right", 39, chips, 520)({ depth: 6, amount: 0.5 }), "100% 1720px"],
      ["crease", make(360, 200, 40, crease, { depth: 1.1 }), "100% 1080px", "wide"],
    ],
  },
  story: {
    stock: "white", story: "The oldest. Its folds are frayed and chipped and its bottom left corner is creased. The face is clean.",
    pieces: () => [
      ["bl", corner(41, cornerCrush, "bl", { size: 84, bend: 0.3, bare: 9 }), "0 100%"],
      ["tl", corner(42, cornerBare, "tl", { size: 8, spread: 50, chip: 4, amount: 0.4 }), "0 0"],
      ["tr", corner(43, cornerBare, "tr", { size: 18, spread: 84, chip: 6, amount: 0.5 }), "100% 0"],
      ["br", corner(44, cornerBare, "br", { size: 8, spread: 48, chip: 4, amount: 0.4 }), "100% 100%"],
      ["top", strip("top", 48, fray)({ count: 34, length: 7 }), "30% 0"],
      ["left", strip("left", 49, chips)({ depth: 4, amount: 0.4 }), "0 34%"],
    ],
  },
  articles: {
    stock: "yellow", story: "The one lent to friends. Rubbed at the top right where it was pulled out, its bottom left corner bumped. The face is clean.",
    pieces: () => [
      ["tr", corner(61, cornerBare, "tr", { size: 16, spread: 90, chip: 6, amount: 0.5 }), "100% 0"],
      ["tl", corner(62, cornerBare, "tl", { size: 7, spread: 44, chip: 4, amount: 0.35 }), "0 0"],
      ["bl", corner(63, cornerCrush, "bl", { size: 62, bend: 0.28, bare: 8 }), "0 100%"],
      ["br", corner(64, cornerBare, "br", { size: 9, spread: 56, chip: 4, amount: 0.4 }), "100% 100%"],
      ["top", strip("top", 65, chips)({ depth: 4, amount: 0.4 }), "64% 0"],
      ["right", strip("right", 66, chips)({ depth: 4, amount: 0.35 }), "100% 58%"],
    ],
  },
};

// ---------- Board ----------
// A tile of relief: white where a slope faces the lamp, black where it faces away.
function relief(size, heightAt, { strength = 1, glints = 0, step = 4 } = {}) {
  const h = new Float32Array(size * size), out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = heightAt(x / size, y / size);
  const z = (x, y) => h[mod(y, size) * size + mod(x, size)];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const dx = (z(x + 1, y) - z(x - 1, y)) / 2, dy = (z(x, y + 1) - z(x, y - 1)) / 2;
    let l = lit(dx, dy) - 1;
    if (glints) l = Math.max(0, l - 0.12) ** 1.5 * glints; // only slopes square to the lamp
    const a = Math.round(clamp(Math.abs(l) * strength) * 255 / step) * step, v = l > 0 ? 1 : 0;
    out[i] = 255 * v; out[i + 1] = 246 * v; out[i + 2] = 230 * v; out[i + 3] = Math.min(255, a);
  }
  return { width: size, height: size, data: out };
}
// size of the granules: 1 = about 5.5 × 3.5px. Their height goes with it (see the uses of
// grain), so smaller ones do not get harsher. The bends use the same grain, so it matches.
const GRAIN = 0.6;
// leatherette: bumps a little wider than tall, as on the turquoise LP 35
const grain = (seed, size, scale) => {
  const n = noise(seed), cx = Math.round(size / (11 * GRAIN)), cy = Math.round(size / (7 * GRAIN));
  return (u, v) => scale * (n(u * cx, v * cy, cx, cy) * 1.5 + n(u * cx * 2, v * cy * 2, cx * 2, cy * 2) * 0.9);
};
// ---------- The rolled edge ----------
// On a real box the lid does not stop at a line: the same printed board bends over the
// edge, grain, wear and all, and carries on down the side until it is lost in the shade.
// Profiles after the LP 35: [px in from the fold, light]. Above 0 is lighter than the lid
// (warm white), below 0 is darker (black), as opacities. Px below 0 are past the fold, on
// the side. Towards the lamp (top, left) no side is in view. Away from it (right, bottom)
// a little is: a soft drop at the fold, then a slow fade to black, with no outer edge.
// Bright board needs its own set. A fade that is soft on black glows on green or white, so
// there the drop past the fold is steeper, as on the LP 35's turquoise; and white cannot get
// any lighter, so its lit edges are drawn by the shade outside them.
const BEND = {
  dark: {
    top: [[0, -0.2], [1.2, -0.28], [2.6, -0.06], [4.8, 0.2], [8, 0.105], [12, 0.035], [18, 0]],
    left: [[0, -0.24], [1.4, -0.28], [3.8, -0.06], [6.8, 0.06], [11, 0.03], [18, 0]],
    right: [[-13, -1], [-9, -0.9], [-5, -0.76], [-1.6, -0.62], [0.6, -0.33], [3, -0.2], [7, -0.1], [12, -0.03], [18, 0]],
    bottom: [[-15, -1], [-10, -0.92], [-5, -0.82], [-1.6, -0.7], [0.6, -0.44], [4, -0.27], [9, -0.12], [14, -0.03], [18, 0]],
  },
  bright: {
    top: [[0, -0.24], [1, -0.17], [2.2, -0.04], [4.2, 0.24], [7.5, 0.1], [11, 0.03], [16, 0]],
    left: [[0, -0.22], [1.2, -0.15], [2.8, -0.04], [5.6, 0.08], [9, 0.03], [14, 0]],
    right: [[-13, -1], [-9, -0.96], [-5, -0.9], [-2, -0.82], [-0.7, -0.7], [0.5, -0.2], [2, -0.11], [4.5, -0.05], [9, 0]],
    bottom: [[-15, -1], [-10, -0.97], [-5, -0.92], [-2, -0.86], [-0.7, -0.76], [0.5, -0.26], [2.2, -0.15], [5.5, -0.06], [11, 0]],
  },
};
const ROLL = 20; // px of lid the bends take up
const SIDE = { right: 14, bottom: 16 }; // px of side past the fold (--side-x, --side-y in styles.css)
const TURN = 5, TILE = 56, JOIN = 44; // the lid's corner radius; corner tiles, and where they start to hand over
const bend = (points, d) => {
  if (d <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (d < points[i][0]) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    return mix(y0, y1, (d - x0) / (x1 - x0));
  }
  return 0;
};
// the light on one side's bend, s px along it and d px in; tiles every `length`
function bendAt(tone, side, seed, length) {
  const n = noise(seed), g = grain(301, 640, 0.62 * GRAIN), upright = side === "left" || side === "right";
  const along = (s, cell, row) => n(s / cell, row, length / cell);
  return (s, d) => {
    // the lid's own grain (same seed, 320px tile) bends the light, so nothing runs straight
    const bump = (upright ? g(d / 320, s / 320) : g(s / 320, d / 320)) / GRAIN;
    const steady = side === "top" || side === "left" ? smooth(0.3, 4, d) : 1;
    // (less on bright board, where a ragged fold shows as a fuzzy edge)
    const loose = tone === "dark" ? 1 : 0.4;
    const at = d + (0.9 * along(s, 160, 1.3) + 0.35 * along(s, 32, 4.7) + bump * 0.55) * steady * loose;
    let v = bend(BEND[tone][side], at);
    if (v > 0) v *= clamp(0.8 + 0.55 * along(s, 200, 8.1) + 0.25 * along(s, 32, 2.6) + bump * 0.7, 0.15, 1.6);
    else v *= clamp(1 - bump * 0.16 * (1 + v)); // raised grain still catches a little light in the shade
    // folds rub first: a few specks on the crest, in clusters (on bright board they would
    // only be stray white dots)
    if (tone === "bright") return v;
    const crest = { top: 4.4, left: 4.4, right: 1.2, bottom: 0.8 }[side];
    const run = smooth(0.15, 0.6, along(s, 100, 5.5)) * Math.exp(-(((d - crest) / 1.3) ** 2));
    const speck = run * smooth(0.3, 0.65, along(s, 4, d / 1.6)) * (steady === 1 && SIDE[side] ? 0.2 : 0.34);
    if (speck > 0.02) v = Math.max(v, speck);
    return v;
  };
}
function shade(W, H, at) {
  const out = new Uint8Array(W * H * 4);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const v = at((x + 0.5) / DENSITY, (y + 0.5) / DENSITY);
    if (v > 0) { out[i] = 255; out[i + 1] = 244; out[i + 2] = 226; }
    out[i + 3] = Math.min(255, Math.round(Math.abs(v) * 255 / 2) * 2); // even steps: few enough for a palette
  }
  return { width: W, height: H, data: out };
}
const SEEDS = { top: 451, left: 452, right: 453, bottom: 454 }, RUN = 1600;
function rollSide(tone, side) {
  const light = bendAt(tone, side, SEEDS[side], RUN), upright = side === "left" || side === "right";
  const deep = ROLL + (SIDE[side] ?? 0);
  return shade((upright ? deep : RUN) * DENSITY, (upright ? RUN : deep) * DENSITY, (x, y) => {
    const d = upright ? x : y;
    return light(upright ? y : x, SIDE[side] ? ROLL - d : d);
  });
}
// Round the corners one bend turns into the next. Each tile hands over to the straight
// strips along both its sides (styles.css).
function rollCorner(tone, v, h) {
  const V = bendAt(tone, v, SEEDS[v], RUN), H = bendAt(tone, h, SEEDS[h], RUN);
  return shade(TILE * DENSITY, TILE * DENSITY, (px, py) => {
    const ox = h === "left" ? px : TILE - px, oy = v === "top" ? py : TILE - py; // from the tile's outer corner
    const x = ox - (SIDE[h] ?? 0), y = oy - (SIDE[v] ?? 0); // from the folds
    const d = x < TURN && y < TURN ? TURN - Math.hypot(TURN - x, TURN - y) : Math.min(x, y);
    const turn = smooth(-0.45, 0.45, (x - y) / (Math.abs(x) + Math.abs(y) + 0.01)); // 0 on the upright side, 1 on the other
    return mix(H(py, d), V(px, d), turn) * (1 - clamp((Math.max(ox, oy) - JOIN) / (TILE - JOIN)));
  });
}

// The outline of the whole box, as a CSS clip-path. Board is never quite straight: the top
// and left edges bow and wander by about a pixel. The foot is smaller than the lid, so the
// right and bottom sides start from nothing at the lid's corners and are cut in at the
// corner where they meet.
export function outline(seed) {
  const n = noise(seed), pts = [], X = "var(--side-x)", Y = "var(--side-y)", f = (v) => +v.toFixed(2);
  const wander = (t, row) => f(0.15 + 1.1 * Math.sin(Math.PI * t) ** 2 * (row === 2 ? 0.6 : 1) + 0.45 * (1 + n(t * 9, row)) * smooth(0, 0.06, t) * smooth(1, 0.94, t));
  pts.push("0 5px", "0.5px 2.6px", "1.6px 1.2px", "3.2px 0.3px");
  for (let i = 1; i < 24; i++) pts.push(`calc((100% - ${X}) * ${f(i / 24)}) ${wander(i / 24, 1)}px`);
  pts.push(`calc(100% - ${X} - 4px) 0.2px`, `calc(100% - ${X} - 1.6px) 1.2px`, `calc(100% - ${X} - 0.3px) 3px`);
  const ease = (t) => f(1 - (1 - t) ** 2.2);
  for (let i = 0; i <= 8; i++) pts.push(`calc(100% - ${X} * ${f(1 - ease(i / 8))}) calc(4px + ${X} * ${f(i / 8 * 1.5)})`);
  for (let i = 0; i <= 8; i++) { // cut-in corner at the bottom right
    const t = i / 8 * Math.PI / 2;
    pts.push(`calc(100% - ${X} * ${f((1 - Math.cos(t)) * 1.1)}) calc(100% - ${Y} * ${f((1 - Math.sin(t)) * 1.1)})`);
  }
  for (let i = 8; i >= 0; i--) pts.push(`calc(4px + ${Y} * ${f(i / 8 * 1.5)}) calc(100% - ${Y} * ${f(1 - ease(i / 8))})`);
  pts.push(`1.4px calc(100% - ${Y} - 1.4px)`, `0.2px calc(100% - ${Y} - 4px)`);
  for (let i = 23; i > 0; i--) pts.push(`${wander(i / 24, 2)}px calc((100% - ${Y}) * ${f(i / 24)})`);
  return `polygon(${pts.join(", ")})`;
}

export const SURFACES = {
  grain: () => relief(640, grain(301, 640, 0.62 * GRAIN), { strength: 0.2, step: 8 }),
  "grain-lit": () => relief(640, grain(301, 640, 0.62 * GRAIN), { glints: 1.7 }),
  ...Object.fromEntries(["dark", "bright"].flatMap((tone) => [
    ...["top", "left", "right", "bottom"].map((side) => [`${tone}-${side}`, () => rollSide(tone, side)]),
    ...["top", "bottom"].flatMap((v) => ["left", "right"].map((h) => [`${tone}-${v[0]}${h[0]}`, () => rollCorner(tone, v, h)])),
  ])),
};
