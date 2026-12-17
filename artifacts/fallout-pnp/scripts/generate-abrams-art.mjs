// Procedurally draws the M1A1 Abrams technical-diagram art (top, side, front, back) as black fill masks
// plus white line layers. Run from artifacts/fallout-pnp: node scripts/generate-abrams-art.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const UPNG = require('upng-js');
const OUT = new URL('../assets/images/vehicle-token-art/', import.meta.url);
const SS = 3;
const LINE = 2.2;

const pip = (pts, x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const segDist = (x, y, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
};
const rrectPts = (x0, y0, x1, y1, r = 0) => {
  if (!r) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const pts = [];
  const corner = (cx, cy, a0) => { for (let i = 0; i <= 5; i++) { const a = a0 + (i * Math.PI) / 10; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  corner(x1 - r, y0 + r, -Math.PI / 2); corner(x1 - r, y1 - r, 0); corner(x0 + r, y1 - r, Math.PI / 2); corner(x0 + r, y0 + r, Math.PI);
  return pts;
};
const poly = pts => ({ fill: (x, y) => pip(pts, x, y), strokes: pts.map((p, i) => [p, pts[(i + 1) % pts.length]]), rings: [] });
const rect = (x0, y0, x1, y1, r) => poly(rrectPts(x0, y0, x1, y1, r));
const circle = (cx, cy, r) => ({ fill: (x, y) => Math.hypot(x - cx, y - cy) <= r, strokes: [], rings: [[cx, cy, r]] });
/** Detail marks (open lines and extra rings) that add no fill. */
const marks = (lines = [], rings = []) => ({ fill: () => false, strokes: lines, rings });
const hlines = (x0, x1, ys) => ys.map(y => [[x0, y], [x1, y]]);
const vlines = (y0, y1, xs) => xs.map(x => [[x, y0], [x, y1]]);
const range = (a, b, s) => { const r = []; for (let v = a; v <= b; v += s) r.push(v); return r; };

function render(name, width, height, shapes) {
  const fill = new Uint8Array(width * height * 4);
  const lines = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    let f = 0, l = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const x = px + (sx + 0.5) / SS, y = py + (sy + 0.5) / SS;
      let covered = false, stroked = false;
      for (let i = 0; i < shapes.length && !stroked; i++) {
        const s = shapes[i];
        if (s.fill(x, y)) covered = true;
        let hit = false;
        for (const [a, b] of s.strokes) if (segDist(x, y, a, b) <= LINE / 2) { hit = true; break; }
        if (!hit) for (const [cx, cy, r] of s.rings) if (Math.abs(Math.hypot(x - cx, y - cy) - r) <= LINE / 2) { hit = true; break; }
        if (hit) {
          let hidden = false;
          for (let j = i + 1; j < shapes.length; j++) if (shapes[j].fill(x, y)) { hidden = true; break; }
          if (!hidden) stroked = true;
        }
      }
      if (covered || stroked) f++;
      if (stroked) l++;
    }
    const o = (py * width + px) * 4;
    fill[o + 3] = Math.round((f / (SS * SS)) * 255);
    lines[o] = lines[o + 1] = lines[o + 2] = 255;
    lines[o + 3] = Math.round((l / (SS * SS)) * 255);
  }
  const write = (suffix, px) => fs.writeFileSync(new URL(`m1a1_abrams${name}-${suffix}.png`, OUT), Buffer.from(UPNG.encode([px.buffer], width, height, 0)));
  write('fill', fill);
  write('lines', lines);
}

// ── TOP (front = up) ────────────────────────────────────────────────────────
render('', 400, 780, [
  rect(8, 130, 78, 772, 14), rect(322, 130, 392, 772, 14),
  marks([...hlines(14, 72, range(150, 770, 22)), ...hlines(328, 386, range(150, 770, 22)), ...vlines(140, 770, [26, 60, 340, 374])]),
  poly([[100, 120], [300, 120], [322, 175], [322, 772], [78, 772], [78, 175]]),
  marks([[[100, 175], [300, 175]], [[78, 175], [322, 175]], [[118, 190], [118, 540]], [[282, 190], [282, 540]], [[130, 150], [270, 150]]]),
  rect(118, 575, 282, 760, 6),
  marks([...hlines(124, 276, range(590, 750, 12)), ...vlines(578, 758, [160, 200, 240])]),
  rect(186, 5, 214, 300, 3), rect(180, 96, 220, 140, 5), rect(184, 5, 216, 16, 3),
  poly([[150, 232], [250, 232], [285, 292], [302, 362], [302, 520], [280, 572], [120, 572], [98, 520], [98, 362], [115, 292]]),
  rect(162, 214, 238, 288, 10),
  marks(hlines(108, 292, [520, 536, 552]).concat([[[200, 288], [200, 312]]])),
  circle(258, 410, 30), marks([], [[258, 410, 20], [258, 410, 8]]),
  circle(142, 438, 27), marks([], [[142, 438, 17]]),
  rect(232, 306, 270, 336, 4), rect(126, 312, 168, 346, 4),
  marks([[[142, 410], [142, 380]], [[142, 380], [170, 372]]]),
]);

// ── SIDE (front = right) ────────────────────────────────────────────────────
const wheels = range(0, 5, 1).map(i => 96 + i * 86);
render('-side', 640, 170, [
  poly([[30, 72], [560, 72], [618, 114], [618, 130], [30, 130]]),
  rect(18, 108, 622, 166, 22),
  marks([], [...wheels.flatMap(x => [[x, 142, 19], [x, 142, 7]]), [48, 138, 24], [48, 138, 12], [600, 140, 20], ...range(0, 3, 1).map(i => [128 + i * 112, 114, 6])]),
  rect(66, 88, 584, 134, 5),
  marks(vlines(92, 130, range(120, 560, 70))),
  rect(430, 38, 636, 50, 3), rect(520, 33, 548, 55, 3),
  poly([[188, 66], [232, 28], [420, 28], [468, 42], [476, 68], [450, 76], [188, 76]]),
  rect(166, 36, 258, 74, 4), rect(436, 34, 484, 66, 4),
  rect(328, 14, 372, 28, 3), rect(262, 18, 300, 28, 3), rect(292, 34, 320, 48, 2),
  marks(hlines(172, 254, [48, 58])),
]);

// ── FRONT / BACK ────────────────────────────────────────────────────────────
const tracks = [rect(6, 104, 76, 246, 12), rect(324, 104, 394, 246, 12),
  marks([...hlines(12, 70, range(120, 240, 14)), ...hlines(330, 388, range(120, 240, 14))])];
render('-front', 400, 250, [
  ...tracks,
  poly([[76, 124], [324, 124], [324, 206], [76, 206]]),
  marks([[[76, 150], [324, 150]], [[200, 124], [200, 206]], [[96, 176], [150, 176]], [[250, 176], [304, 176]]]),
  rect(100, 206, 300, 244, 6),
  poly([[122, 32], [278, 32], [310, 72], [310, 120], [90, 120], [90, 72]]),
  rect(158, 42, 242, 98, 10), circle(200, 70, 17), marks([], [[200, 70, 10]]),
  rect(236, 14, 278, 32, 3), rect(122, 20, 160, 32, 3), rect(96, 78, 116, 92, 2), rect(284, 78, 304, 92, 2),
]);
render('-back', 400, 250, [
  ...tracks,
  poly([[76, 124], [324, 124], [324, 238], [76, 238]]),
  rect(108, 142, 292, 214, 4), marks([...hlines(112, 288, range(154, 210, 10)), ...vlines(144, 212, [154, 200, 246])]),
  poly([[106, 30], [294, 30], [314, 62], [314, 120], [86, 120], [86, 62]]),
  marks(hlines(92, 308, [80, 96, 110])),
  rect(236, 14, 278, 30, 3), rect(122, 18, 160, 30, 3),
]);
console.log('Abrams art regenerated.');
