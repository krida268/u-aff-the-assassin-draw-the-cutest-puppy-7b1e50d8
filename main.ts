import { deflateSync as pupZ } from "node:zlib";
import { mkdirSync as pupMk, writeFileSync as pupWr } from "node:fs";

const pupW = 1024;
const pupH = 1024;
const pupBuf = new Uint8ClampedArray(pupW * pupH * 4);

type PupCol = [number, number, number];

function pupSeed(seedIn: number): () => number {
  let s = seedIn >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pupMix(a: PupCol, b: PupCol, t: number): PupCol {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function pupPlot(x: number, y: number, c: PupCol, a: number): void {
  if (a <= 0) return;
  const xi = x | 0;
  const yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= pupW || yi >= pupH) return;
  const i = (yi * pupW + xi) * 4;
  const ia = 1 - a;
  pupBuf[i] = c[0] * a + pupBuf[i] * ia;
  pupBuf[i + 1] = c[1] * a + pupBuf[i + 1] * ia;
  pupBuf[i + 2] = c[2] * a + pupBuf[i + 2] * ia;
  pupBuf[i + 3] = 255;
}

function pupEllipse(cx: number, cy: number, rx: number, ry: number, ang: number, cTop: PupCol, cBot: PupCol, alpha: number, soft: number): void {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const ext = Math.max(rx, ry) + soft + 2;
  const x0 = Math.max(0, Math.floor(cx - ext));
  const x1 = Math.min(pupW - 1, Math.ceil(cx + ext));
  const y0 = Math.max(0, Math.floor(cy - ext));
  const y1 = Math.min(pupH - 1, Math.ceil(cy + ext));
  const edge = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const lx = dx * ca + dy * sa;
      const ly = -dx * sa + dy * ca;
      const d = Math.sqrt((lx / rx) * (lx / rx) + (ly / ry) * (ly / ry));
      let cov: number;
      if (soft > 0) {
        cov = Math.max(0, Math.min(1, (1 - d) * (edge / soft) + 0.5));
      } else {
        cov = Math.max(0, Math.min(1, (1 - d) * edge + 0.5));
      }
      if (cov <= 0) continue;
      const gt = Math.max(0, Math.min(1, (ly / ry + 1) / 2));
      pupPlot(x, y, pupMix(cTop, cBot, gt), cov * alpha);
    }
  }
}

function pupCircle(cx: number, cy: number, r: number, c: PupCol, alpha: number, soft: number): void {
  pupEllipse(cx, cy, r, r, 0, c, c, alpha, soft);
}

function pupStroke(pts: Array<[number, number]>, r0: number, r1: number, c: PupCol, alpha: number): void {
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i][0];
    const ay = pts[i][1];
    const bx = pts[i + 1][0];
    const by = pts[i + 1][1];
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let sIdx = 0; sIdx <= steps; sIdx++) {
      const t = sIdx / steps;
      const tt = (i + t) / (n - 1);
      const r = r0 + (r1 - r0) * tt;
      pupCircle(ax + (bx - ax) * t, ay + (by - ay) * t, r, c, alpha, 0);
    }
  }
}

function pupHeart(cx: number, cy: number, size: number, c: PupCol, alpha: number): void {
  const x0 = Math.max(0, Math.floor(cx - size * 1.3));
  const x1 = Math.min(pupW - 1, Math.ceil(cx + size * 1.3));
  const y0 = Math.max(0, Math.floor(cy - size * 1.3));
  const y1 = Math.min(pupH - 1, Math.ceil(cy + size * 1.3));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x - cx) / size;
      const ny = -(y - cy) / size;
      const v = Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * ny * ny * ny;
      const cov = Math.max(0, Math.min(1, 0.5 - v * size * 0.35));
      if (cov > 0) pupPlot(x, y, c, cov * alpha);
    }
  }
}

function pupSparkle(cx: number, cy: number, r: number, c: PupCol, alpha: number): void {
  pupEllipse(cx, cy, r * 0.22, r, 0, c, c, alpha, r * 0.35);
  pupEllipse(cx, cy, r, r * 0.22, 0, c, c, alpha, r * 0.35);
  pupCircle(cx, cy, r * 0.18, c, alpha, 0);
}

const pupCrcTable = (() => {
  const tab = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tab[n] = c;
  }
  return tab;
})();

function pupCrc(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = pupCrcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pupChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, pupCrc(out.subarray(4, 8 + data.length)));
  return out;
}

function pupPaeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function pupEncodePng(): Uint8Array {
  const stride = pupW * 4;
  const raw = new Uint8Array(pupH * (stride + 1));
  for (let y = 0; y < pupH; y++) {
    const ro = y * (stride + 1);
    raw[ro] = 4;
    for (let x = 0; x < stride; x++) {
      const cur = pupBuf[y * stride + x];
      const left = x >= 4 ? pupBuf[y * stride + x - 4] : 0;
      const up = y > 0 ? pupBuf[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= 4 ? pupBuf[(y - 1) * stride + x - 4] : 0;
      raw[ro + 1 + x] = (cur - pupPaeth(left, up, upLeft)) & 0xff;
    }
  }
  const idat = pupZ(raw, { level: 9 });
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, pupW);
  dv.setUint32(4, pupH);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, pupChunk("IHDR", ihdr), pupChunk("IDAT", idat), pupChunk("IEND", new Uint8Array(0))];
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function pupDraw(): void {
  const rnd = pupSeed(20261206);
  const bgTop: PupCol = [255, 205, 180];
  const bgBot: PupCol = [255, 238, 214];
  for (let y = 0; y < pupH; y++) {
    const c = pupMix(bgTop, bgBot, y / pupH);
    for (let x = 0; x < pupW; x++) pupPlot(x, y, c, 1);
  }
  for (let i = 0; i < 46; i++) {
    const bx = rnd() * pupW;
    const by = rnd() * pupH * 0.85;
    const br = 14 + rnd() * 60;
    const warm = rnd() > 0.5;
    pupCircle(bx, by, br, warm ? [255, 255, 255] : [255, 190, 200], 0.05 + rnd() * 0.07, br * 0.6);
  }
  for (let y = 872; y < pupH; y++) {
    const t = (y - 872) / (pupH - 872);
    const c = pupMix([252, 214, 224], [248, 196, 210], t);
    for (let x = 0; x < pupW; x++) pupPlot(x, y, c, 1);
  }
  pupEllipse(512, 872, 620, 26, 0, [252, 214, 224], [252, 214, 224], 1, 10);
  for (let i = 0; i < 26; i++) {
    pupCircle(rnd() * pupW, 895 + rnd() * 115, 7 + rnd() * 8, [255, 255, 255], 0.5, 3);
  }

  const hx = 512;
  const hy = 492;
  const tilt = -0.07;
  const ca = Math.cos(tilt);
  const sa = Math.sin(tilt);
  const hp = (dx: number, dy: number): [number, number] => [hx + dx * ca - dy * sa, hy + dx * sa + dy * ca];

  const fur: PupCol = [242, 193, 122];
  const furLight: PupCol = [250, 214, 152];
  const furDark: PupCol = [219, 156, 84];
  const cream: PupCol = [255, 243, 219];
  const earIn: PupCol = [248, 199, 168];

  pupEllipse(hx + 10, hy + 26, 352, 322, tilt, [238, 178, 140], [238, 178, 140], 0.35, 40);

  const earL = hp(-318, -40);
  pupEllipse(earL[0], earL[1], 108, 196, tilt + 0.28, furDark, [202, 138, 70], 1, 0);
  const earLi = hp(-322, -18);
  pupEllipse(earLi[0], earLi[1], 62, 140, tilt + 0.28, earIn, [240, 178, 148], 0.9, 6);
  const earR = hp(318, -40);
  pupEllipse(earR[0], earR[1], 108, 196, tilt - 0.28, furDark, [202, 138, 70], 1, 0);
  const earRi = hp(322, -18);
  pupEllipse(earRi[0], earRi[1], 62, 140, tilt - 0.28, earIn, [240, 178, 148], 0.9, 6);

  const chest = hp(0, 330);
  pupEllipse(chest[0], chest[1], 240, 130, tilt, cream, [250, 230, 196], 1, 8);

  pupEllipse(hx, hy, 336, 304, tilt, furLight, fur, 1, 0);
  const blaze = hp(0, -138);
  pupEllipse(blaze[0], blaze[1], 74, 138, tilt, cream, [255, 240, 210], 0.55, 30);
  const chL = hp(-262, 120);
  pupEllipse(chL[0], chL[1], 90, 120, tilt + 0.3, [236, 178, 104], [236, 178, 104], 0.35, 30);
  const chR = hp(262, 120);
  pupEllipse(chR[0], chR[1], 90, 120, tilt - 0.3, [236, 178, 104], [236, 178, 104], 0.35, 30);
  const tuftBase = hp(0, -296);
  pupStroke([tuftBase, hp(-26, -352), hp(-52, -366)], 15, 3, furLight, 1);
  pupStroke([tuftBase, hp(6, -360), hp(16, -384)], 16, 3, furLight, 1);
  pupStroke([tuftBase, hp(34, -348), hp(62, -356)], 14, 3, furLight, 1);

  const muz = hp(0, 128);
  pupEllipse(muz[0], muz[1], 158, 110, tilt, cream, [253, 234, 200], 1, 4);

  for (const sgn of [-1, 1]) {
    const ex = sgn * 142;
    const ey = -26;
    const e = hp(ex, ey);
    pupEllipse(e[0], e[1], 68, 86, tilt, [74, 48, 34], [44, 28, 20], 1, 0);
    pupEllipse(e[0], e[1] + 28, 48, 46, tilt, [120, 82, 52], [120, 82, 52], 0.55, 18);
    const h1 = hp(ex - 22, ey - 28);
    pupCircle(h1[0], h1[1], 22, [255, 255, 255], 0.98, 2);
    const h2 = hp(ex + 20, ey + 30);
    pupCircle(h2[0], h2[1], 9, [255, 255, 255], 0.9, 1);
    const h3 = hp(ex + 8, ey - 54);
    pupCircle(h3[0], h3[1], 6, [255, 255, 255], 0.7, 1);
    const lidPts: Array<[number, number]> = [];
    for (let k = 0; k <= 8; k++) {
      const th = Math.PI * (1.06 + (0.88 * k) / 8);
      lidPts.push(hp(ex + 70 * Math.cos(th), ey + 88 * Math.sin(th)));
    }
    pupStroke(lidPts, 6, 6, [170, 116, 64], 0.8);
    for (let i = 0; i < 3; i++) {
      const la = hp(ex + sgn * 60, ey - 40 + i * 11);
      const lb = hp(ex + sgn * 78, ey - 52 + i * 13);
      pupStroke([la, lb], 4.5, 1.5, [90, 58, 36], 0.9);
    }
    const brow = hp(ex, ey - 118);
    pupEllipse(brow[0], brow[1], 32, 15, tilt, [255, 243, 219], [255, 243, 219], 0.35, 10);
  }

  const nose = hp(0, 84);
  pupEllipse(nose[0], nose[1], 48, 34, tilt, [96, 62, 54], [62, 38, 34], 1, 0);
  const noseH = hp(-14, 72);
  pupEllipse(noseH[0], noseH[1], 14, 8, tilt - 0.4, [255, 255, 255], [255, 255, 255], 0.55, 3);
  pupStroke([hp(0, 112), hp(0, 128)], 5, 5, [150, 100, 80], 0.9);
  pupStroke([hp(-24, 134), hp(0, 130), hp(24, 134)], 4.5, 4.5, [150, 100, 80], 0.85);
  const ton = hp(0, 160);
  pupEllipse(ton[0], ton[1], 33, 42, tilt, [250, 148, 164], [240, 116, 140], 1, 0);
  pupStroke([hp(0, 136), hp(0, 188)], 4, 3, [222, 96, 122], 0.8);
  const tonH = hp(-11, 150);
  pupEllipse(tonH[0], tonH[1], 9, 15, tilt, [255, 255, 255], [255, 255, 255], 0.35, 4);

  const blL = hp(-222, 104);
  pupEllipse(blL[0], blL[1], 58, 34, tilt + 0.2, [250, 158, 158], [250, 158, 158], 0.45, 22);
  const blR = hp(222, 104);
  pupEllipse(blR[0], blR[1], 58, 34, tilt - 0.2, [250, 158, 158], [250, 158, 158], 0.45, 22);

  const pawC: [number, number] = [828, 652];
  pupEllipse(pawC[0] + 58, pawC[1] + 96, 84, 108, -0.5, fur, furDark, 1, 0);
  pupEllipse(pawC[0], pawC[1], 108, 98, -0.2, furLight, fur, 1, 0);
  pupEllipse(pawC[0], pawC[1] + 18, 58, 46, -0.1, [248, 150, 162], [240, 124, 142], 1, 0);
  const toeOff: Array<[number, number, number]> = [[-66, -52, 21], [-24, -72, 24], [22, -74, 24], [64, -54, 21]];
  for (const [tx, ty, tr] of toeOff) {
    pupCircle(pawC[0] + tx, pawC[1] + ty, tr, [248, 150, 162], 1, 0);
  }
  pupEllipse(318, 832, 46, 68, 0.25, fur, furDark, 1, 0);
  pupEllipse(296, 888, 80, 48, 0.12, furLight, fur, 1, 0);
  pupEllipse(296, 896, 38, 24, 0.08, [248, 150, 162], [240, 124, 142], 0.95, 0);
  pupCircle(262, 862, 13, [248, 150, 162], 0.95, 0);
  pupCircle(296, 854, 14, [248, 150, 162], 0.95, 0);
  pupCircle(330, 862, 13, [248, 150, 162], 0.95, 0);

  pupHeart(148, 168, 30, [245, 120, 145], 0.85);
  pupHeart(886, 138, 22, [245, 120, 145], 0.8);
  pupHeart(806, 286, 14, [250, 150, 165], 0.75);
  pupHeart(196, 330, 15, [250, 150, 165], 0.7);
  pupSparkle(232, 116, 26, [255, 255, 255], 0.9);
  pupSparkle(918, 392, 20, [255, 255, 255], 0.85);
  pupSparkle(96, 470, 16, [255, 255, 255], 0.8);
  pupSparkle(700, 96, 15, [255, 255, 255], 0.75);

  for (let y = 0; y < pupH; y++) {
    for (let x = 0; x < pupW; x++) {
      const dx = (x - 512) / 512;
      const dy = (y - 512) / 512;
      const d = Math.sqrt(dx * dx + dy * dy);
      const v = Math.max(0, Math.min(1, (d - 0.95) * 0.55));
      if (v > 0) pupPlot(x, y, [214, 150, 110], v * 0.16);
    }
  }
}

pupDraw();
const pupOutDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
pupMk(pupOutDir, { recursive: true });
pupWr(pupOutDir + "/entry.png", pupEncodePng());
