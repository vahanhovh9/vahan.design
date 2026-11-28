// Draws the tape box library: node tape-box/build.mjs
//   assets/box/*.png            what the site uses
//   tape-box/specimens/*.png    one of each damage, for tape-box/index.html
//   tape-box/wear.css           where each card's damage sits
import { deflateSync } from "node:zlib";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LIBRARY, CARDS, SURFACES } from "./library.mjs";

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
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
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
writeFileSync(`${here}wear.css`, css);
for (const d of LIBRARY) { const p = d.make(); for (const stock of ["green", "black", "white"]) save(`${here}specimens/${d.id}-${stock}.png`, p.render(stock), false); }
console.log(`site total ${(total / 1024).toFixed(0)} KB`);
