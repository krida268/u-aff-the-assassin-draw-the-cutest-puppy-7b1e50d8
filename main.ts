import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const W = 1024, H = 1024;
const px = new Uint8ClampedArray(W * H * 4);

// deterministic PRNG
let seed = 20261206;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

type C = [number, number, number, number];
function put(x: number, y: number, c: C) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4, a = c[3] / 255;
  px[i] = px[i] * (1 - a) + c[0] * a;
  px[i + 1] = px[i + 1] * (1 - a) + c[1] * a;
  px[i + 2] = px[i + 2] * (1 - a) + c[2] * a;
  px[i + 3] = 255;
}
function ellipse(cx: number, cy: number, rx: number, ry: number, c: C, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const R = Math.max(rx, ry) + 2;
  for (let y = Math.floor(cy - R); y <= cy + R; y++)
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x - cx, dy = y - cy;
      const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
      const d = u * u + v * v;
      if (d <= 1) put(x, y, d > 0.94 ? [c[0], c[1], c[2], c[3] * (1 - (d - 0.94) / 0.06) * 0.6 + c[3] * 0.4] : c);
    }
}
function circle(cx: number, cy: number, r: number, c: C) { ellipse(cx, cy, r, r, c); }
function line(x1: number, y1: number, x2: number, y2: number, w: number, c: C) {
  const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
  for (let i = 0; i <= n; i++) circle(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n, w / 2, c);
}
function heart(cx: number, cy: number, s: number, c: C) {
  circle(cx - s * 0.45, cy - s * 0.25, s * 0.5, c);
  circle(cx + s * 0.45, cy - s * 0.25, s * 0.5, c);
  for (let y = 0; y < s * 1.1; y++) {
    const wdt = s * 0.95 * (1 - y / (s * 1.15));
    line(cx - wdt, cy + y, cx + wdt, cy + y, 2, c);
  }
}

// ---------- sky ----------
for (let y = 0; y < H; y++) {
  const t = y / H;
  const r = 255 - t * 30, g = 232 - t * 55, b = 196 - t * 40;
  for (let x = 0; x < W; x++) put(x, y, [r, g, b, 255]);
}
// sun glow + sun
for (let r = 260; r > 60; r -= 8) circle(150, 150, r, [255, 214, 110, 10]);
for (let i = 0; i < 12; i++) {
  const a = i * Math.PI / 6 + 0.2;
  line(150 + Math.cos(a) * 95, 150 + Math.sin(a) * 95, 150 + Math.cos(a) * 150, 150 + Math.sin(a) * 150, 13, [255, 196, 70, 255]);
}
circle(150, 150, 82, [255, 205, 80, 255]);
circle(150, 150, 70, [255, 220, 110, 255]);
// clouds
function cloud(cx: number, cy: number, s: number) {
  const c: C = [255, 255, 255, 235];
  ellipse(cx, cy, s * 1.5, s * 0.62, c);
  ellipse(cx - s * 0.8, cy + s * 0.18, s * 0.8, s * 0.45, c);
  ellipse(cx + s * 0.85, cy + s * 0.2, s * 0.85, s * 0.48, c);
  ellipse(cx + s * 0.1, cy - s * 0.35, s * 0.8, s * 0.55, c);
}
cloud(820, 130, 62); cloud(640, 220, 40); cloud(905, 300, 34); cloud(300, 90, 36);

// ---------- grass ----------
for (let y = 700; y < H; y++) {
  const t = (y - 700) / (H - 700);
  for (let x = 0; x < W; x++) put(x, y, [120 + t * 30, 196 - t * 30, 96 - t * 20, 255]);
}
ellipse(512, 706, 640, 26, [150, 214, 120, 255]);
// grass blades
for (let i = 0; i < 900; i++) {
  const x = rnd() * W, y = 712 + rnd() * 300, h = 8 + rnd() * 20;
  line(x, y, x + (rnd() - 0.5) * 8, y - h, 2, [90 + rnd() * 40, 170 + rnd() * 40, 70, 160]);
}
// flowers
function flower(x: number, y: number, s: number, petal: C) {
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5 - Math.PI / 2;
    ellipse(x + Math.cos(a) * s * 0.8, y + Math.sin(a) * s * 0.8, s * 0.62, s * 0.45, petal, a);
  }
  circle(x, y, s * 0.42, [255, 205, 60, 255]);
}
const flowerCols: C[] = [[255, 150, 180, 255], [255, 255, 255, 255], [255, 190, 120, 255], [200, 170, 255, 255]];
for (let i = 0; i < 26; i++) flower(rnd() * W, 740 + rnd() * 260, 6 + rnd() * 7, flowerCols[i % 4]);

// soft shadow under puppy
ellipse(512, 930, 300, 42, [70, 120, 60, 90]);

// ---------- puppy ----------
// tail (behind body, wagging up right)
for (let i = 0; i <= 24; i++) {
  const t = i / 24;
  const x = 700 + t * 130, y = 860 - Math.sin(t * Math.PI * 0.62) * 150;
  circle(x, y, 30 - t * 10, [226, 168, 92, 255]);
}
circle(832, 714, 22, [250, 236, 205, 255]);
// body (sitting, pear shape)
ellipse(512, 800, 215, 160, [238, 186, 104, 255]);
ellipse(512, 845, 140, 105, [252, 240, 214, 255]); // belly
// hind paws
ellipse(340, 918, 78, 34, [238, 186, 104, 255]);
ellipse(684, 918, 78, 34, [238, 186, 104, 255]);
for (const fx of [316, 344, 660, 688]) line(fx, 902, fx, 922, 4, [196, 140, 70, 200]);
// front legs
ellipse(452, 878, 34, 74, [244, 198, 118, 255]);
ellipse(572, 878, 34, 74, [244, 198, 118, 255]);
ellipse(452, 940, 44, 20, [252, 240, 214, 255]);
ellipse(572, 940, 44, 20, [252, 240, 214, 255]);

// ears (floppy, behind head)
ellipse(268, 470, 78, 168, [186, 124, 64, 255], 0.28);
ellipse(756, 470, 78, 168, [186, 124, 64, 255], -0.28);
ellipse(282, 490, 44, 120, [214, 152, 92, 255], 0.28);
ellipse(742, 490, 44, 120, [214, 152, 92, 255], -0.28);
// head
ellipse(512, 470, 258, 222, [244, 198, 118, 255]);
// head shading: soft top light
ellipse(512, 380, 190, 110, [252, 216, 150, 120]);
// cheek fluff
ellipse(300, 560, 60, 44, [244, 198, 118, 255], 0.4);
ellipse(724, 560, 60, 44, [244, 198, 118, 255], -0.4);
// muzzle
ellipse(512, 580, 138, 92, [254, 244, 222, 255]);
// blush
ellipse(352, 566, 46, 24, [255, 160, 160, 110]);
ellipse(672, 566, 46, 24, [255, 160, 160, 110]);
// nose
ellipse(512, 536, 40, 28, [70, 44, 38, 255]);
ellipse(498, 526, 13, 8, [255, 255, 255, 200]);
// mouth: happy open smile with tongue
for (let i = 0; i <= 30; i++) {
  const a = Math.PI * (0.15 + 0.7 * i / 30);
  circle(512 + Math.cos(a) * 52, 556 + Math.sin(a) * 40, 5, [120, 72, 52, 255]);
}
ellipse(512, 606, 26, 30, [255, 138, 158, 255]);
line(512, 588, 512, 622, 3, [220, 100, 125, 255]);
// eyes looking UP at butterfly on nose (pupils high + inward)
function eye(cx: number, cy: number, look: number) {
  ellipse(cx, cy, 44, 52, [255, 255, 255, 255]);
  ellipse(cx + look, cy - 16, 33, 40, [52, 34, 26, 255]);
  circle(cx + look - 10, cy - 30, 12, [255, 255, 255, 255]);
  circle(cx + look + 11, cy - 8, 6, [255, 255, 255, 255]);
  // upper lash line
  for (let i = 0; i <= 20; i++) {
    const a = Math.PI * (1.05 + 0.9 * i / 20);
    circle(cx + Math.cos(a) * 44, cy + Math.sin(a) * 52, 5, [80, 50, 34, 255]);
  }
}
eye(402, 452, 12);
eye(622, 452, -12);
// brows raised in wonder
for (let i = 0; i <= 16; i++) {
  const t = i / 16;
  circle(368 + t * 68, 368 - Math.sin(t * Math.PI) * 14, 5, [160, 104, 54, 255]);
  circle(588 + t * 68, 368 - Math.sin(t * Math.PI) * 14, 5, [160, 104, 54, 255]);
}
// fur tuft on top
for (const [tx, ty, a] of [[492, 258, -0.3], [516, 250, 0], [540, 258, 0.3]] as const)
  line(tx, ty + 18, tx + Math.sin(a) * 22, ty - 16, 7, [244, 198, 118, 255]);
// bow on right ear (two loops + knot)
ellipse(692, 314, 30, 17, [232, 84, 100, 255], 0.45);
ellipse(742, 314, 30, 17, [232, 84, 100, 255], -0.45);
ellipse(692, 314, 16, 8, [255, 160, 170, 170], 0.45);
ellipse(742, 314, 16, 8, [255, 160, 170, 170], -0.45);
circle(717, 316, 12, [200, 56, 76, 255]);

// butterfly ON the nose
const bx = 512, by = 496;
ellipse(bx - 38, by - 10, 38, 23, [150, 120, 255, 255], -0.5);
ellipse(bx + 38, by - 10, 38, 23, [150, 120, 255, 255], 0.5);
ellipse(bx - 27, by + 14, 25, 16, [190, 160, 255, 255], 0.4);
ellipse(bx + 27, by + 14, 25, 16, [190, 160, 255, 255], -0.4);
circle(bx - 43, by - 15, 7, [255, 210, 240, 255]);
circle(bx + 43, by - 15, 7, [255, 210, 240, 255]);
ellipse(bx, by + 2, 6, 20, [70, 50, 90, 255]);
line(bx - 3, by - 16, bx - 16, by - 34, 3, [70, 50, 90, 255]);
line(bx + 3, by - 16, bx + 16, by - 34, 3, [70, 50, 90, 255]);
circle(bx - 17, by - 35, 4, [70, 50, 90, 255]);
circle(bx + 17, by - 35, 4, [70, 50, 90, 255]);

// fur strokes on head/body edges + golden rim light (sun side = left)
for (let i = 0; i < 260; i++) {
  const a = rnd() * Math.PI * 2;
  const onHead = rnd() < 0.6;
  const cx = onHead ? 512 : 512, cy = onHead ? 470 : 800;
  const rx = onHead ? 258 : 215, ry = onHead ? 222 : 160;
  const x = cx + Math.cos(a) * rx * (0.9 + rnd() * 0.1), y = cy + Math.sin(a) * ry * (0.9 + rnd() * 0.1);
  const rim = Math.cos(a) < -0.3;
  line(x, y, x + Math.cos(a) * 10, y + Math.sin(a) * 10, 2, rim ? [255, 226, 150, 170] : [220, 168, 96, 120]);
}
// red ball beside front paw
circle(196, 918, 56, [70, 120, 60, 70]);
circle(196, 908, 54, [232, 76, 76, 255]);
ellipse(196, 908, 54, 18, [255, 255, 255, 255]);
ellipse(176, 884, 16, 10, [255, 200, 200, 200]);
// floating hearts
heart(150, 420, 20, [255, 130, 160, 220]);
heart(880, 470, 16, [255, 130, 160, 200]);
heart(840, 380, 12, [255, 160, 180, 180]);
heart(190, 540, 12, [255, 160, 180, 170]);

// ---------- PNG encode ----------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const raw = new Uint8Array(H * (1 + W * 4));
for (let y = 0; y < H; y++) raw.set(px.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
const ihdr = new Uint8Array(13);
const idv = new DataView(ihdr.buffer);
idv.setUint32(0, W); idv.setUint32(4, H);
ihdr[8] = 8; ihdr[9] = 6;
const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array(0))];
const png = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
let off = 0;
for (const p of parts) { png.set(p, off); off += p.length; }
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/entry.png`, png);
console.log(`wrote ${outDir}/entry.png (${png.length} bytes)`);
