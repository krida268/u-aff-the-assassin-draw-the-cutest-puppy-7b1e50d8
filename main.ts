import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";

// Draw the Cutest Puppy — a golden puppy in a woven basket, drawn entirely
// with code: signed-distance shapes, gradients and seeded fur strokes are
// rasterised at 2x and box-downsampled to a 1024x1024 PNG.

const OUT = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const SS = 2; // supersampling factor
const W = 1024 * SS;
const H = 1024 * SS;
const px = new Uint8ClampedArray(W * H * 4);

type RGBA = [number, number, number, number];
const C = (hex: string, a = 1): RGBA => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  Math.round(a * 255),
];

// Seeded PRNG so every run paints the identical picture.
let seed = 0x9e3779b9;
function rnd(): number {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return ((seed >>> 0) % 100000) / 100000;
}

function blend(x: number, y: number, c: RGBA): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const a = c[3] / 255;
  px[i] = c[0] * a + px[i] * (1 - a);
  px[i + 1] = c[1] * a + px[i + 1] * (1 - a);
  px[i + 2] = c[2] * a + px[i + 2] * (1 - a);
  px[i + 3] = 255;
}

function setPx(x: number, y: number, c: RGBA): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
}

const S = (v: number) => v * SS;

// Soft-edged ellipse; `soft` (0..1) fades alpha towards the rim.
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGBA, soft = 0, rot = 0): void {
  cx = S(cx); cy = S(cy); rx = S(rx); ry = S(ry);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  const x0 = Math.max(0, Math.floor(cx - ext)), x1 = Math.min(W - 1, Math.ceil(cx + ext));
  const y0 = Math.max(0, Math.floor(cy - ext)), y1 = Math.min(H - 1, Math.ceil(cy + ext));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      const d = u * u + v * v;
      if (d > 1) continue;
      let a = c[3];
      if (soft > 0) {
        const t = Math.sqrt(d);
        const fade = Math.min(1, Math.max(0, (1 - t) / soft));
        a = Math.round(a * fade * fade * (3 - 2 * fade));
      }
      if (a > 0) blend(x, y, [c[0], c[1], c[2], a]);
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGBA, soft = 0): void {
  ellipse(cx, cy, r, r, c, soft);
}

// Thick round-capped line segment.
function line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGBA): void {
  x1 = S(x1); y1 = S(y1); x2 = S(x2); y2 = S(y2); w = S(w) / 2;
  const vx = x2 - x1, vy = y2 - y1;
  const len2 = vx * vx + vy * vy || 1;
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - w - 1));
  const x1b = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + w + 1));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - w - 1));
  const y1b = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + w + 1));
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      let t = ((x - x1) * vx + (y - y1) * vy) / len2;
      t = Math.min(1, Math.max(0, t));
      const dx = x - (x1 + t * vx), dy = y - (y1 + t * vy);
      if (dx * dx + dy * dy <= w * w) blend(x, y, c);
    }
  }
}

// Smooth curve through points (Catmull-Rom), drawn as thick segments.
function curve(pts: [number, number][], w: number, c: RGBA): void {
  const P = pts;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    let prev: [number, number] = p1;
    for (let s = 1; s <= 16; s++) {
      const t = s / 16, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      line(prev[0], prev[1], x, y, w, c);
      prev = [x, y];
    }
  }
}

// Filled polygon (points in canvas coordinates).
function poly(pts: [number, number][], c: RGBA): void {
  const P = pts.map(([x, y]) => [S(x), S(y)] as [number, number]);
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const [x, y] of P) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  const x0 = Math.max(0, Math.floor(minX)), x1 = Math.min(W - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let inside = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [xi, yi] = P[i], [xj, yj] = P[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) blend(x, y, c);
    }
  }
}

// Parametric blob outline -> filled shape.
function blob(cx: number, cy: number, rx: number, ry: number, wobble: number, c: RGBA, phase = 0): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const w = 1 + wobble * Math.sin(a * 3 + phase) + wobble * 0.5 * Math.sin(a * 5 + phase * 2);
    pts.push([cx + Math.cos(a) * rx * w, cy + Math.sin(a) * ry * w]);
  }
  poly(pts, c);
}

// Heart centred at (cx, cy) with half-width r.
function heart(cx: number, cy: number, r: number, c: RGBA): void {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([cx + (x / 16) * r, cy - (y / 16) * r]);
  }
  poly(pts, c);
}

// Four-point sparkle.
function sparkle(cx: number, cy: number, r: number, c: RGBA): void {
  poly([[cx, cy - r], [cx + r * 0.22, cy - r * 0.22], [cx + r, cy], [cx + r * 0.22, cy + r * 0.22], [cx, cy + r], [cx - r * 0.22, cy + r * 0.22], [cx - r, cy], [cx - r * 0.22, cy - r * 0.22]], c);
}

// ---------------- background ----------------
for (let y = 0; y < H; y++) {
  const t = y / H;
  const r = 255 - 18 * t, g = 244 - 34 * t, b = 222 - 46 * t;
  for (let x = 0; x < W; x++) {
    const dx = (x - W / 2) / W, dy = (y - H * 0.42) / H;
    const glow = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 1.9);
    setPx(x, y, [Math.min(255, r + glow * 14), Math.min(255, g + glow * 12), Math.min(255, b + glow * 10), 255]);
  }
}
// soft bokeh
for (let i = 0; i < 30; i++) {
  const x = rnd() * 1024, y = rnd() * 1024, r = 10 + rnd() * 62;
  const warm = rnd() > 0.5;
  circle(x, y, r, C(warm ? "#ffd9a8" : "#ffffff", 0.05 + rnd() * 0.09), 0.9);
}
for (let i = 0; i < 8; i++) {
  const x = rnd() * 1024, y = rnd() * 700, r = 14 + rnd() * 30;
  ellipse(x, y, r, r, C("#ffffff", 0.16), 0.25);
  ellipse(x, y, r * 0.78, r * 0.78, C("#ffeeda", 0.10), 0.4);
}

// ground shadow
ellipse(512, 905, 350, 58, C("#b4763a", 0.20), 0.85);
ellipse(512, 898, 290, 44, C("#9c5f2c", 0.16), 0.85);

// ---------------- puppy chest (behind the basket) ----------------
ellipse(512, 700, 205, 150, C("#eaa54e"));            // chest behind basket
ellipse(512, 712, 168, 118, C("#f6c177"));            // lighter chest
// chest fluff zigzag
for (let i = 0; i < 9; i++) {
  const x = 408 + i * 26;
  curve([[x, 640], [x + 8, 668], [x + 16, 642]], 7, C("#ffd9a0", 0.8));
}

// ---------------- basket (behind puppy body) ----------------
// body: woven trapezoid
const basketTop = 706, basketBot = 936;
function basketHalf(y: number): number {
  const t = (y - basketTop) / (basketBot - basketTop);
  return 272 - 52 * t + 10 * Math.sin(t * Math.PI);
}
{
  const pts: [number, number][] = [];
  for (let y = basketTop; y <= basketBot; y += 12) pts.push([512 - basketHalf(y), y]);
  for (let y = basketBot; y >= basketTop; y -= 12) pts.push([512 + basketHalf(y), y]);
  poly(pts, C("#c08347"));
  // horizontal weave bands
  for (let row = 0, y = basketTop + 16; y < basketBot - 6; row++, y += 27) {
    const half = basketHalf(y) - 4;
    line(512 - half, y, 512 + half, y, 15, C(row % 2 ? "#b97a3e" : "#cf9250", 0.85));
    // vertical strand ticks, staggered per row
    for (let x = 512 - half + 14 + (row % 2) * 22; x < 512 + half - 8; x += 44) {
      line(x, y - 11, x, y + 11, 9, C(row % 2 ? "#a96c34" : "#bd8043", 0.8));
    }
  }
  // side shading
  ellipse(258, 825, 34, 130, C("#8a5527", 0.22), 0.9);
  ellipse(766, 825, 34, 130, C("#8a5527", 0.22), 0.9);
  ellipse(512, 930, 230, 26, C("#7c4c22", 0.25), 0.9);
}

// blanket draped over the front-left of the basket
blob(330, 800, 128, 92, 0.05, C("#e58aa5"), 1.2);
blob(330, 792, 122, 86, 0.05, C("#f7c9d4"), 1.2);
curve([[252, 758], [300, 800], [292, 862]], 6, C("#e58aa5", 0.55));
curve([[330, 744], [352, 806], [340, 868]], 6, C("#e58aa5", 0.5));
curve([[402, 756], [400, 812], [386, 862]], 6, C("#e58aa5", 0.45));
heart(332, 806, 17, C("#e86a92", 0.75));

// ---------------- ears ----------------
// left ear (viewer left): long floppy
blob(288, 392, 78, 168, 0.06, C("#c97e2e"), 0.4);
blob(288, 392, 70, 158, 0.06, C("#dd9439"), 0.4);
blob(292, 410, 44, 118, 0.05, C("#f2b878"), 0.4);
blob(294, 424, 30, 88, 0.05, C("#eaa27a", 0.85), 0.4);
// right ear with a folded-forward tip
blob(736, 392, 78, 168, 0.06, C("#c97e2e"), 2.1);
blob(736, 392, 70, 158, 0.06, C("#dd9439"), 2.1);
blob(732, 410, 44, 118, 0.05, C("#f2b878"), 2.1);
blob(730, 424, 30, 88, 0.05, C("#eaa27a", 0.85), 2.1);
// folded tip flap over the top of the right ear
blob(744, 282, 62, 44, 0.04, C("#c97e2e"), 0.8);
blob(744, 278, 56, 39, 0.04, C("#f2b878"), 0.8);
blob(744, 284, 38, 24, 0.04, C("#f9cd8a"), 0.8);
curve([[700, 306], [744, 322], [788, 304]], 6, C("#c97e2e", 0.55));

// ---------------- head ----------------
ellipse(512, 438, 262, 238, C("#c97e2e"));            // outline pass
ellipse(512, 434, 254, 230, C("#f0ac52"));            // head base
ellipse(512, 408, 232, 204, C("#f5b95f", 0.9));       // warm mid-tone
ellipse(512, 330, 168, 108, C("#ffd9a0", 0.75), 0.6); // forehead light
ellipse(356, 520, 92, 120, C("#e89b3f", 0.35), 0.8);  // cheek shading
ellipse(668, 520, 92, 120, C("#e89b3f", 0.35), 0.8);
// forehead tuft
curve([[478, 228], [470, 196], [452, 182]], 11, C("#f6c177"));
curve([[512, 220], [512, 184], [524, 166]], 12, C("#f6c177"));
curve([[546, 228], [556, 196], [574, 184]], 11, C("#f6c177"));
curve([[512, 222], [506, 192], [492, 176]], 7, C("#ffd9a0"));

// muzzle
ellipse(512, 548, 158, 110, C("#e8a558"));
ellipse(512, 544, 150, 102, C("#ffe9c9"));
ellipse(512, 522, 108, 66, C("#fff3da", 0.9), 0.5);
// blush
ellipse(322, 540, 48, 27, C("#ff9d9d", 0.38), 0.9);
ellipse(702, 540, 48, 27, C("#ff9d9d", 0.38), 0.9);

// nose
ellipse(512, 516, 47, 33, C("#4a2c20"));
ellipse(512, 508, 40, 24, C("#5d3a2a"));
ellipse(495, 502, 15, 8, C("#ffffff", 0.55), 0.5, -0.4);
// mouth + tongue
line(512, 548, 512, 562, 6, C("#7c4a30"));
curve([[512, 562], [486, 580], [458, 576]], 6, C("#7c4a30"));
curve([[512, 562], [538, 580], [566, 576]], 6, C("#7c4a30"));
blob(512, 600, 36, 42, 0.03, C("#e86a92"));
blob(512, 596, 31, 37, 0.03, C("#ff8fa3"));
line(512, 574, 512, 622, 5, C("#e86a92", 0.8));
ellipse(500, 588, 9, 16, C("#ffb3c2", 0.8), 0.6, 0.3);
// muzzle freckles
for (const [x, y] of [[452, 528], [438, 544], [462, 546], [572, 528], [586, 544], [562, 546]] as [number, number][]) {
  circle(x, y, 3.2, C("#c98d54", 0.7));
}

// eyes — big, round, glossy
function eye(cx: number, cy: number, flip: number): void {
  ellipse(cx, cy - 66, 44, 20, C("#ffd9a0", 0.55), 0.7, flip * 0.15); // brow patch
  ellipse(cx, cy, 37, 45, C("#2e1a10"));
  ellipse(cx, cy + 4, 31, 38, C("#4a2c18"));
  ellipse(cx, cy + 8, 24, 30, C("#6b4423"));
  ellipse(cx, cy + 2, 15, 20, C("#1c0f08"));
  circle(cx - 11, cy - 15, 11, C("#ffffff", 0.97));
  circle(cx + 12, cy + 14, 5.5, C("#ffffff", 0.85));
  circle(cx + 14, cy - 20, 3.5, C("#ffe9c9", 0.9));
  // upper lid line + lashes
  curve([[cx - 36, cy - 26], [cx, cy - 46], [cx + 36, cy - 26]], 7, C("#3a2417"));
  line(cx + flip * 34, cy - 30, cx + flip * 48, cy - 42, 5, C("#3a2417"));
  line(cx + flip * 38, cy - 18, cx + flip * 52, cy - 24, 5, C("#3a2417"));
}
eye(402, 448, -1);
eye(622, 448, 1);

// fur strokes around the head rim and ears
for (let i = 0; i < 150; i++) {
  const a = rnd() * Math.PI * 2;
  const rx = 254, ry = 230;
  const x = 512 + Math.cos(a) * rx * (0.9 + rnd() * 0.09);
  const y = 434 + Math.sin(a) * ry * (0.9 + rnd() * 0.09);
  const len = 10 + rnd() * 16;
  const dx = Math.cos(a), dy = Math.sin(a);
  line(x, y, x + dx * len * 0.4 - dy * len * 0.25, y + dy * len * 0.4 + dx * len * 0.25, 3.5,
    C(rnd() > 0.5 ? "#ffd9a0" : "#e89b3f", 0.16 + rnd() * 0.16));
}
for (let i = 0; i < 60; i++) {
  const left = i % 2 === 0;
  const x = (left ? 288 : 736) + (rnd() - 0.5) * 90;
  const y = 300 + rnd() * 220;
  line(x, y, x + (rnd() - 0.5) * 10, y + 12 + rnd() * 14, 3.5, C("#c97e2e", 0.14 + rnd() * 0.14));
}

// ---------------- basket rim + paws (in front) ----------------
ellipse(512, 712, 276, 50, C("#a96c34"));
ellipse(512, 706, 276, 46, C("#bd8043"));
ellipse(512, 700, 258, 38, C("#cf9250"));
curve([[262, 690], [512, 664], [762, 690]], 7, C("#e5b06a", 0.85));
// rim weave ticks
for (let x = 268; x < 760; x += 34) {
  const t = (x - 512) / 264;
  const y = 706 - 30 * (1 - t * t);
  line(x, y - 8, x, y + 12, 7, C("#a96c34", 0.55));
}

// paws draped over the rim
function paw(cx: number, cy: number, tilt: number): void {
  ellipse(cx, cy + 6, 64, 46, C("#e8a558"), 0, tilt);
  ellipse(cx, cy, 60, 42, C("#ffd9a0"), 0, tilt);
  ellipse(cx, cy - 8, 44, 28, C("#ffe9c9"), 0, tilt);
  for (const dx of [-30, -10, 10, 30]) {
    line(cx + dx, cy + 16, cx + dx * 1.06, cy + 34, 5, C("#c98d54", 0.85));
  }
  ellipse(cx, cy + 18, 13, 9, C("#f2a0b5", 0.9));
  for (const dx of [-32, -11, 11, 32]) {
    ellipse(cx + dx, cy + 2, 6.5, 8, C("#f2a0b5", 0.75));
  }
}
paw(356, 724, -0.08);
paw(668, 724, 0.08);

// ---------------- sparkles & hearts ----------------
sparkle(168, 236, 20, C("#f2b84b", 0.9));
sparkle(856, 206, 24, C("#f2b84b", 0.9));
sparkle(872, 430, 15, C("#f6c177", 0.85));
sparkle(146, 452, 14, C("#f6c177", 0.85));
heart(196, 356, 19, C("#ff8fa3", 0.85));
heart(836, 322, 16, C("#ff8fa3", 0.8));
heart(866, 560, 12, C("#ffb3c2", 0.8));
heart(158, 586, 12, C("#ffb3c2", 0.8));

// vignette
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = (x - W / 2) / (W / 2), dy = (y - H / 2) / (H / 2);
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0.86) {
      const a = Math.min(0.16, (d - 0.86) * 0.5);
      blend(x, y, [146, 84, 32, Math.round(a * 255)]);
    }
  }
}

// ---------------- downsample + PNG encode ----------------
const OW = 1024, OH = 1024;
const out = new Uint8ClampedArray(OW * OH * 4);
for (let y = 0; y < OH; y++) {
  for (let x = 0; x < OW; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * W + (x * SS + dx)) * 4;
        r += px[i]; g += px[i + 1]; b += px[i + 2];
      }
    }
    const o = (y * OW + x) * 4, n = SS * SS;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(OH * (1 + OW * 4));
for (let y = 0; y < OH; y++) {
  raw[y * (1 + OW * 4)] = 0;
  Buffer.from(out.buffer, y * OW * 4, OW * 4).copy(raw, y * (1 + OW * 4) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(OW, 0);
ihdr.writeUInt32BE(OH, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "entry.png"), png);
