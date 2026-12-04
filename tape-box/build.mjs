// Draws the tape box library: node tape-box/build.mjs
//   assets/box/*.png            what the site uses
//   tape-box/specimens/*.png    one of each damage, for tape-box/index.html
//   tape-box/wear.css           where each card's damage sits
import { deflateSync } from "node:zlib";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LIBRARY, CARDS, SURFACES, outline } from "./library.mjs";

const here = fileURLToPath(new URL(".", import.meta.url)), box = `${here}../assets/box/`;
rmSync(box, { recursive: true, force: true }); // all generated: start clean
mkdirSync(box, { recursive: true }); mkdirSync(`${here}specimens`, { recursive: true });

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png({ width, height, data }) {
  const chunk = (type, body) => {
    const t = Buffer.concat([Buffer.from(type), body]), len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(body.length); sum.writeUInt32BE(crc(t));
    return Buffer.concat([len, t, sum]);
  };
  // up to 256 colours fit a palette: the same pixels in a much smaller file
  const seen = new Map(), at = new Uint8Array(width * height), px = new DataView(data.buffer, data.byteOffset);
  for (let i = 0; i < at.length && seen.size <= 256; i++) {
    const c = data[i * 4 + 3] ? px.getUint32(i * 4) : 0; // all clear pixels are one colour
    if (!seen.has(c)) seen.set(c, seen.size);
    at[i] = seen.get(c);
  }
  const few = seen.size <= 256, size = few ? 1 : 4, from = few ? at : data;
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, few ? 3 : 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * size + 1) * height);
  for (let y = 0; y < height; y++) rows.set(from.subarray(y * width * size, (y + 1) * width * size), y * (width * size + 1) + 1);
  const colours = [...seen.keys()];
  const palette = few ? [chunk("PLTE", Buffer.from(colours.flatMap((c) => [c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255]))), chunk("tRNS", Buffer.from(colours.map((c) => c & 255)))] : [];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), ...palette, chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
let total = 0;
const save = (file, image, count = true) => { const b = png(image); writeFileSync(file, b); if (count) total += b.length; return b.length; };

for (const [name, draw] of Object.entries(SURFACES)) console.log(`${name.padEnd(14)} ${(save(`${box}${name}.png`, draw()) / 1024).toFixed(0)} KB`);

let css = "/* Written by tape-box/build.mjs — change the recipes in library.mjs, not this file */\n";
for (const [card, { stock, pieces, story }] of Object.entries(CARDS)) {
  let size = 0;
  const edges = [];
  const layers = pieces().map(([name, piece, at, wide], i) => {
    size += save(`${box}${card}-${name}.png`, piece.render(stock));
    if (!wide) edges.push(i);
    return `    url("/assets/box/${card}-${name}.png") ${at} / calc(${piece.w}px * var(--wear-scale, 1)) auto no-repeat`;
  });
  css += `\n/* ${story} */\n.wear--${card} {\n  background:\n${layers.join(",\n")};\n}\n`;
  if (edges.length < layers.length) css += `\n@media (max-width: 700px) {\n  .wear--${card} {\n    background:\n${edges.map((i) => layers[i]).join(",\n")};\n  }\n}\n`;
  console.log(`${card.padEnd(14)} ${layers.length} pieces, ${(size / 1024).toFixed(0)} KB`);
}
css += "\n/* Each box's outline: board is never quite straight, and the sides draw in towards the foot */\n";
Object.keys(CARDS).filter((card) => card !== "canvas").forEach((card, i) => {
  css += `.box--${card} .box__lid { clip-path: ${outline(461 + i)}; }\n`;
});
writeFileSync(`${here}wear.css`, css);
for (const d of LIBRARY) { const p = d.make(); for (const stock of ["green", "black", "white"]) save(`${here}specimens/${d.id}-${stock}.png`, p.render(stock), false); }
console.log(`site total ${(total / 1024).toFixed(0)} KB`);
await import("./webp.mjs"); // the site gets them as lossless WebP
