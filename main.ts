// Corgi Astronaut Slurping Ramen in Zero Gravity
// A tiny hand-rolled rasterizer (Node stdlib only) that paints one
// 1024x1024 picture: a cheerful corgi in a bubble helmet and spacesuit,
// floating beside a round cabin window over Earth, wrestling a cup of
// instant ramen whose noodles are escaping in zero gravity.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const S = 2; // supersample factor, downsampled for smooth edges
const PW = W * S;
const buf = new Uint8ClampedArray(PW * PW * 4);

// ---------- colour helpers ----------
type RGB = [number, number, number];
function hex(h: string): RGB {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
const INK = hex("#22304a"); // soft navy outline used everywhere

// circular clips (window glass, Earth disc) in design coordinates
const clips: { cx: number; cy: number; r: number }[] = [];

function blend(px: number, py: number, c: RGB, a: number): void {
  if (px < 0 || py < 0 || px >= PW || py >= PW || a <= 0) return;
  if (clips.length) {
    const dx = (px + 0.5) / S, dy = (py + 0.5) / S;
    for (const cl of clips) {
      const ddx = dx - cl.cx, ddy = dy - cl.cy;
      if (ddx * ddx + ddy * ddy > cl.r * cl.r) return;
    }
  }
  const i = (py * PW + px) * 4;
  const ia = 1 - a;
  buf[i] = c[0] * a + buf[i] * ia;
  buf[i + 1] = c[1] * a + buf[i + 1] * ia;
  buf[i + 2] = c[2] * a + buf[i + 2] * ia;
  buf[i + 3] = 255;
}

// deterministic pseudo-random so every run paints the identical picture
let seed = 123456789;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// ---------- shape primitives (design coordinates, 1024 space) ----------
function ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB, a = 1, gradTo: RGB | null = null): void {
  const R = Math.max(rx, ry) + 2;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const x0 = Math.floor((cx - R) * S), x1 = Math.ceil((cx + R) * S);
  const y0 = Math.floor((cy - R) * S), y1 = Math.ceil((cy + R) * S);
  for (let py = y0; py <= y1; py++) {
    const dy = (py + 0.5) / S - cy;
    for (let px = x0; px <= x1; px++) {
      const dx = (px + 0.5) / S - cx;
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      const q = (u / rx) * (u / rx) + (v / ry) * (v / ry);
      if (q <= 1) {
        let col = c;
        if (gradTo) col = mix(c, gradTo, Math.min(1, Math.max(0, 0.5 + v / (2 * ry))));
        blend(px, py, col, a);
      }
    }
  }
}
function circle(cx: number, cy: number, r: number, c: RGB, a = 1, gradTo: RGB | null = null): void {
  ellipse(cx, cy, r, r, 0, c, a, gradTo);
}
// outlined ellipse: dark rim first, then the fill slightly inside
function oEllipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB, ow = 5, gradTo: RGB | null = null): void {
  ellipse(cx, cy, rx + ow, ry + ow, rot, INK);
  ellipse(cx, cy, rx, ry, rot, c, 1, gradTo);
}
function ring(cx: number, cy: number, rx: number, ry: number, thick: number, c: RGB, a = 1): void {
  const R = Math.max(rx, ry) + thick + 2;
  const x0 = Math.floor((cx - R) * S), x1 = Math.ceil((cx + R) * S);
  const y0 = Math.floor((cy - R) * S), y1 = Math.ceil((cy + R) * S);
  for (let py = y0; py <= y1; py++) {
    const dy = (py + 0.5) / S - cy;
    for (let px = x0; px <= x1; px++) {
      const dx = (px + 0.5) / S - cx;
      const q = Math.sqrt((dx / rx) * (dx / rx) + (dy / ry) * (dy / ry));
      const inner = 1 - thick / ((rx + ry) / 2);
      if (q <= 1 && q >= inner) blend(px, py, c, a);
    }
  }
}
function capsule(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1): void {
  const r = w / 2;
  const minx = Math.floor((Math.min(x1, x2) - r - 2) * S), maxx = Math.ceil((Math.max(x1, x2) + r + 2) * S);
  const miny = Math.floor((Math.min(y1, y2) - r - 2) * S), maxy = Math.ceil((Math.max(y1, y2) + r + 2) * S);
  const vx = x2 - x1, vy = y2 - y1;
  const len2 = vx * vx + vy * vy || 1;
  for (let py = miny; py <= maxy; py++) {
    const dy = (py + 0.5) / S;
    for (let px = minx; px <= maxx; px++) {
      const dx = (px + 0.5) / S;
      let t = ((dx - x1) * vx + (dy - y1) * vy) / len2;
      t = Math.min(1, Math.max(0, t));
      const ex = dx - (x1 + vx * t), ey = dy - (y1 + vy * t);
      if (ex * ex + ey * ey <= r * r) blend(px, py, c, a);
    }
  }
}
function oCapsule(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, ow = 5): void {
  capsule(x1, y1, x2, y2, w + ow * 2, INK);
  capsule(x1, y1, x2, y2, w, c);
}
function poly(pts: [number, number][], c: RGB, a = 1): void {
  let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  for (const [x, y] of pts) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  const x0 = Math.floor(minx * S), x1 = Math.ceil(maxx * S);
  const y0 = Math.floor(miny * S), y1 = Math.ceil(maxy * S);
  for (let py = y0; py <= y1; py++) {
    const dy = (py + 0.5) / S;
    for (let px = x0; px <= x1; px++) {
      const dx = (px + 0.5) / S;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > dy) !== (yj > dy) && dx < ((xj - xi) * (dy - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) blend(px, py, c, a);
    }
  }
}
function oPoly(pts: [number, number][], c: RGB, ow = 5): void {
  poly(pts, c);
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    capsule(x1, y1, x2, y2, ow * 1.6, INK);
  }
  // repaint interior so the outline sits on the edge, not inside it
  poly(pts.map(([x, y]) => {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return [cx + (x - cx) * 0.965, cy + (y - cy) * 0.965] as [number, number];
  }), c);
}
function roundRect(cx: number, cy: number, w: number, h: number, r: number, rot: number, c: RGB, a = 1): void {
  const R = Math.hypot(w, h) / 2 + 2;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const x0 = Math.floor((cx - R) * S), x1 = Math.ceil((cx + R) * S);
  const y0 = Math.floor((cy - R) * S), y1 = Math.ceil((cy + R) * S);
  for (let py = y0; py <= y1; py++) {
    const dy = (py + 0.5) / S - cy;
    for (let px = x0; px <= x1; px++) {
      const dx = (px + 0.5) / S - cx;
      const u = Math.abs(dx * cos + dy * sin) - (w / 2 - r);
      const v = Math.abs(-dx * sin + dy * cos) - (h / 2 - r);
      const d = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
      if (d <= r) blend(px, py, c, a);
    }
  }
}
function oRoundRect(cx: number, cy: number, w: number, h: number, r: number, rot: number, c: RGB, ow = 5): void {
  roundRect(cx, cy, w + ow * 2, h + ow * 2, r + ow, rot, INK);
  roundRect(cx, cy, w, h, r, rot, c);
}
function bezier(p: [number, number][], w: number, c: RGB, a = 1): void {
  const steps = 90;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const x = u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0];
    const y = u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1];
    if (prev) capsule(prev[0], prev[1], x, y, w, c, a);
    prev = [x, y];
  }
}
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, c: RGB, alpha = 1): void {
  const steps = Math.max(12, Math.floor(Math.abs(a1 - a0) * 60));
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = a0 + ((a1 - a0) * i) / steps;
    const x = cx + Math.cos(t) * rx, y = cy + Math.sin(t) * ry;
    if (prev) capsule(prev[0], prev[1], x, y, w, c, alpha);
    prev = [x, y];
  }
}
function sparkle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  poly([[cx, cy - r], [cx + r * 0.22, cy - r * 0.22], [cx + r, cy], [cx + r * 0.22, cy + r * 0.22],
        [cx, cy + r], [cx - r * 0.22, cy + r * 0.22], [cx - r, cy], [cx - r * 0.22, cy - r * 0.22]], c, a);
}
function glow(cx: number, cy: number, r: number, c: RGB, peak: number): void {
  const x0 = Math.floor((cx - r) * S), x1 = Math.ceil((cx + r) * S);
  const y0 = Math.floor((cy - r) * S), y1 = Math.ceil((cy + r) * S);
  for (let py = y0; py <= y1; py++) {
    const dy = (py + 0.5) / S - cy;
    for (let px = x0; px <= x1; px++) {
      const dx = (px + 0.5) / S - cx;
      const d = Math.hypot(dx, dy) / r;
      if (d < 1) blend(px, py, c, peak * (1 - d) * (1 - d));
    }
  }
}

// tiny 3x5 bitmap font for cup lettering and patches
const FONT: Record<string, string[]> = {
  R: ["##.", "#.#", "##.", "#.#", "#.#"], A: [".#.", "#.#", "###", "#.#", "#.#"],
  M: ["#.#", "###", "###", "#.#", "#.#"], E: ["###", "#..", "##.", "#..", "###"],
  N: ["##.", "#.#", "#.#", "#.#", "#.#"], C: [".##", "#..", "#..", "#..", ".##"],
  O: [".#.", "#.#", "#.#", "#.#", ".#."], G: [".##", "#..", "#.#", "#.#", ".#."],
  I: ["###", ".#.", ".#.", ".#.", "###"], Y: ["#.#", "#.#", ".#.", ".#.", ".#."],
  U: ["#.#", "#.#", "#.#", "#.#", "###"], "!": [".#.", ".#.", ".#.", "...", ".#."],
  "1": [".#.", "##.", ".#.", ".#.", "###"], "-": ["...", "...", "###", "...", "..."],
  " ": ["...", "...", "...", "...", "..."],
};
function text(str: string, cx: number, cy: number, px: number, c: RGB, rot = 0): void {
  const w = str.length * 4 * px - px;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (let i = 0; i < str.length; i++) {
    const glyph = FONT[str[i]] || FONT[" "];
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
      if (glyph[gy][gx] !== "#") continue;
      const lx = -w / 2 + i * 4 * px + gx * px;
      const ly = -2.5 * px + gy * px;
      const x = cx + lx * cos - ly * sin, y = cy + lx * sin + ly * cos;
      ellipse(x, y, px * 0.78, px * 0.78, 0, c);
    }
  }
}

// ---------- cabin wall ----------
function drawCabin(): void {
  const top = hex("#2a5a74"), bot = hex("#14344a");
  for (let py = 0; py < PW; py++) {
    const c = mix(top, bot, py / PW);
    for (let px = 0; px < PW; px++) blend(px, py, c, 1);
  }
  // wall panels
  const seam = hex("#0f2a3d");
  for (const x of [128, 896]) capsule(x, 0, x, 1024, 5, seam, 0.55);
  capsule(0, 880, 1024, 880, 5, seam, 0.5);
  capsule(0, 96, 420, 96, 5, seam, 0.45);
  // rivets along the seams
  for (let y = 60; y < 1024; y += 92) {
    circle(112, y, 6, hex("#7fa8bc")); circle(112, y, 3, hex("#cfe6f2"));
    circle(912, y + 40, 6, hex("#7fa8bc")); circle(912, y + 40, 3, hex("#cfe6f2"));
  }
  // warm cabin light, top-left, and a cool fill from the window side
  glow(150, 90, 560, hex("#ffd9a0"), 0.34);
  glow(860, 300, 520, hex("#7fc4e8"), 0.16);
  // little control panel on the left wall
  oRoundRect(74, 470, 96, 210, 16, 0, hex("#1d4258"), 4);
  roundRect(74, 420, 70, 44, 8, 0, hex("#0d2b3d"));
  capsule(48, 432, 100, 420, 5, hex("#5eead4"), 0.9);
  capsule(48, 444, 84, 436, 5, hex("#5eead4"), 0.6);
  const lampCols = ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff"];
  lampCols.forEach((lc, i) => {
    circle(52 + (i % 2) * 44, 486 + Math.floor(i / 2) * 42, 11, hex(lc));
    circle(48 + (i % 2) * 44, 482 + Math.floor(i / 2) * 42, 4, hex("#ffffff"), 0.85);
  });
  // pipe running along the top with a valve wheel
  oCapsule(-10, 52, 560, 52, 26, hex("#8fb6c9"), 4);
  capsule(-10, 44, 560, 44, 7, hex("#d8edf7"), 0.8);
  ring(300, 52, 30, 30, 9, hex("#e4572e"));
  capsule(272, 52, 328, 52, 7, hex("#e4572e"));
  capsule(300, 24, 300, 80, 7, hex("#e4572e"));
  circle(300, 52, 8, hex("#b23c17"));
  // floor strip with hazard chevrons, far below the floating corgi
  roundRect(512, 985, 1100, 90, 0, 0, hex("#0d2b3d"));
  for (let x = -40; x < 1080; x += 88) {
    poly([[x, 1024], [x + 44, 946], [x + 88, 946], [x + 44, 1024]], hex("#e8b93e"), 0.5);
  }
}

// ---------- round window over Earth ----------
function drawWindow(): void {
  const cx = 722, cy = 322, r = 278;
  // outer frame
  circle(cx, cy, r + 34, INK);
  circle(cx, cy, r + 28, hex("#9db8c6"), 1, hex("#5d7d8f"));
  circle(cx, cy, r + 6, hex("#47687c"));
  clips.push({ cx, cy, r });
  // deep space
  circle(cx, cy, r, hex("#0a1e42"), 1, hex("#123a6e"));
  glow(cx - 120, cy - 150, 300, hex("#2b5ea8"), 0.35);
  // stars
  for (let i = 0; i < 150; i++) {
    const ang = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * (r - 8);
    const x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d;
    const sr = 1 + rnd() * 2.6;
    circle(x, y, sr, hex("#ffffff"), 0.45 + rnd() * 0.55);
  }
  sparkle(cx - 185, cy - 150, 17, hex("#ffffff"), 0.95);
  sparkle(cx + 205, cy - 95, 12, hex("#cfe8ff"), 0.9);
  sparkle(cx + 60, cy - 225, 10, hex("#ffffff"), 0.85);
  // little moon
  circle(cx - 196, cy - 52, 30, hex("#e8e4d8"), 1, hex("#b9b2a0"));
  circle(cx - 206, cy - 62, 7, hex("#c9c2ae"));
  circle(cx - 186, cy - 40, 5, hex("#c9c2ae"));
  circle(cx - 198, cy - 34, 4, hex("#c9c2ae"));
  // Earth, huge and close, filling the lower half of the window
  const ex = cx + 66, ey = cy + 318, er = 300;
  clips.push({ cx: ex, cy: ey, r: er });
  circle(ex, ey, er, hex("#3d9be9"), 1, hex("#1663b8"));
  glow(ex - 110, ey - 150, 330, hex("#9fdcff"), 0.4);
  // continents: friendly green-and-sand blobs
  const land: [number, number, number, number, number][] = [
    [ex - 165, ey - 215, 72, 42, -0.4], [ex - 85, ey - 155, 52, 66, 0.5],
    [ex + 105, ey - 228, 84, 44, 0.25], [ex + 195, ey - 135, 50, 60, -0.5],
    [ex + 15, ey - 262, 46, 27, 0.1], [ex - 228, ey - 120, 38, 30, 0.7],
    [ex + 60, ey - 160, 40, 30, -0.3],
  ];
  for (const [lx, ly, lrx, lry, rot] of land) {
    ellipse(lx, ly, lrx, lry, rot, hex("#57b86a"));
    ellipse(lx - lrx * 0.25, ly - lry * 0.3, lrx * 0.5, lry * 0.45, rot, hex("#7ed491"), 0.9);
    ellipse(lx + lrx * 0.3, ly + lry * 0.35, lrx * 0.34, lry * 0.3, rot, hex("#e6cf8f"), 0.8);
  }
  // swirling clouds: thin streaks so the blue ocean stays readable
  for (let i = 0; i < 30; i++) {
    const ang = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * er * 0.96;
    const x = ex + Math.cos(ang) * d, y = ey + Math.sin(ang) * d - 40;
    ellipse(x, y, 30 + rnd() * 58, 6 + rnd() * 8, (rnd() - 0.5) * 0.7, hex("#ffffff"), 0.35 + rnd() * 0.4);
  }
  // night side creeping in from the right
  ellipse(ex + er * 0.78, ey - 60, er * 0.72, er * 1.05, 0.25, hex("#061a3d"), 0.42);
  clips.pop();
  // atmosphere rim
  arc(ex, ey, er + 4, er + 4, Math.PI * 1.08, Math.PI * 1.92, 13, hex("#8fdcff"), 0.75);
  arc(ex, ey, er + 13, er + 13, Math.PI * 1.15, Math.PI * 1.85, 7, hex("#c9f1ff"), 0.5);
  // a tiny satellite drifting past
  const sx = cx + 168, sy = cy - 196;
  oRoundRect(sx, sy, 30, 22, 5, 0.5, hex("#d7e6ee"), 3);
  oRoundRect(sx - 34, sy + 12, 40, 15, 3, 0.5, hex("#2f6fb4"), 3);
  oRoundRect(sx + 34, sy - 12, 40, 15, 3, 0.5, hex("#2f6fb4"), 3);
  circle(sx + 4, sy - 4, 4, hex("#ff6b6b"));
  clips.pop();
  // frame bolts and glass shine
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2 + 0.26;
    const bx = cx + Math.cos(t) * (r + 17), by = cy + Math.sin(t) * (r + 17);
    circle(bx, by, 8, hex("#47687c"));
    circle(bx - 2, by - 2, 3, hex("#d8edf7"));
  }
  arc(cx, cy, r - 26, r - 26, Math.PI * 1.02, Math.PI * 1.42, 20, hex("#ffffff"), 0.16);
  arc(cx, cy, r - 58, r - 58, Math.PI * 1.08, Math.PI * 1.3, 11, hex("#ffffff"), 0.13);
  ring(cx, cy, r + 4, r + 4, 7, INK, 0.85);
}

// ---------- the corgi astronaut ----------
const FUR = hex("#f0a04b"), FUR_D = hex("#d97f2e"), CREAM = hex("#fff6ea");
const SUIT = hex("#ffffff"), SUIT_SH = hex("#c3d2e0");

function drawBackpackAndTail(): void {
  // life-support backpack peeking out on the left
  oRoundRect(208, 668, 126, 238, 34, 0.16, hex("#7d97a8"), 5);
  oCapsule(182, 590, 196, 742, 44, hex("#d7e6ee"), 4);
  oCapsule(232, 582, 246, 734, 44, hex("#b9cfdd"), 4);
  circle(181, 582, 17, hex("#e4572e")); circle(231, 574, 17, hex("#e8b93e"));
  roundRect(214, 700, 62, 40, 8, 0.16, hex("#47687c"));
  circle(200, 700, 7, hex("#6bcb77")); circle(222, 700, 7, hex("#ffd93d"));
  // air hose curling from the pack up to the helmet
  bezier([[238, 566], [168, 500], [196, 420], [252, 452]], 30, INK);
  bezier([[238, 566], [168, 500], [196, 420], [252, 452]], 20, hex("#9db8c6"));
  bezier([[238, 560], [176, 498], [202, 428], [250, 450]], 6, hex("#e6f2f9"), 0.8);
  // fluffy corgi tail stub wagging out of the suit, with motion arcs
  arc(196, 796, 66, 52, Math.PI * 0.75, Math.PI * 1.45, 7, hex("#ffffff"), 0.55);
  arc(196, 796, 88, 70, Math.PI * 0.8, Math.PI * 1.38, 6, hex("#ffffff"), 0.35);
  oEllipse(212, 798, 52, 40, -0.7, FUR, 5, FUR_D);
  ellipse(188, 812, 30, 22, -0.7, CREAM);
}

function drawSuitBody(): void {
  // legs first: one dangling, one kicked out sideways, pure zero-g
  oCapsule(330, 828, 282, 918, 82, SUIT, 5);
  oCapsule(468, 826, 562, 884, 82, SUIT, 5);
  ring(300, 884, 44, 40, 12, hex("#e4572e"));
  ring(532, 868, 44, 40, 12, hex("#e4572e"));
  // boots
  oRoundRect(268, 946, 104, 58, 24, -0.25, hex("#e4572e"), 5);
  roundRect(262, 962, 104, 20, 9, -0.25, hex("#8a3b1c"));
  oRoundRect(604, 902, 104, 58, 24, 0.35, hex("#e4572e"), 5);
  roundRect(612, 920, 104, 20, 9, 0.35, hex("#8a3b1c"));
  capsule(238, 930, 300, 916, 10, hex("#ffffff"), 0.75);
  capsule(572, 884, 632, 906, 10, hex("#ffffff"), 0.75);
  // round little torso, tilted as if slowly tumbling
  oEllipse(392, 722, 190, 152, -0.1, SUIT, 6, SUIT_SH);
  ellipse(322, 662, 104, 66, -0.35, hex("#ffffff"), 0.85);
  ellipse(468, 806, 120, 62, -0.1, hex("#a9bfd2"), 0.4);
  // orange suit stripes and belt
  arc(392, 722, 184, 146, Math.PI * 0.18, Math.PI * 0.82, 20, hex("#e4572e"), 0.95);
  arc(392, 722, 184, 146, Math.PI * 0.3, Math.PI * 0.7, 8, hex("#ffd93d"), 0.9);
  // zipper
  bezier([[428, 606], [446, 690], [440, 770], [452, 838]], 7, hex("#8fa9bb"));
  roundRect(430, 612, 18, 30, 6, 0.1, hex("#e8b93e"));
  // chest control panel with chunky buttons a paw can mash
  oRoundRect(322, 706, 128, 100, 18, -0.1, hex("#1d4258"), 4);
  roundRect(322, 678, 96, 34, 8, -0.1, hex("#0d2b3d"));
  capsule(286, 686, 340, 676, 6, hex("#5eead4"), 0.95);
  capsule(286, 698, 318, 692, 6, hex("#5eead4"), 0.6);
  const btns: [number, number, string][] = [[288, 726, "#ff6b6b"], [322, 722, "#ffd93d"], [356, 718, "#6bcb77"], [305, 748, "#4d96ff"], [340, 744, "#ff9f45"]];
  for (const [bx, by, bc] of btns) {
    circle(bx, by, 12, INK); circle(bx, by, 10, hex(bc));
    circle(bx - 3, by - 3, 3.5, hex("#ffffff"), 0.9);
  }
  // mission patch: tiny Earth with an orange orbit ring
  circle(486, 656, 40, INK); circle(486, 656, 36, hex("#1663b8"));
  ellipse(474, 646, 17, 11, -0.4, hex("#57b86a"));
  ellipse(500, 668, 13, 9, 0.5, hex("#7ed491"));
  ellipse(492, 640, 15, 6, 0.2, hex("#ffffff"), 0.85);
  arc(486, 656, 44, 17, Math.PI * 0.05, Math.PI * 0.95, 6, hex("#ff9f45"));
  sparkle(514, 628, 8, hex("#ffd93d"));
}

function drawHead(): void {
  // big corgi ears, up and alert inside the bubble
  oEllipse(296, 292, 50, 102, -0.34, FUR, 5, FUR_D);
  oEllipse(492, 292, 50, 102, 0.34, FUR, 5, FUR_D);
  ellipse(302, 300, 27, 72, -0.34, hex("#ffb3a7"));
  ellipse(486, 300, 27, 72, 0.34, hex("#ffb3a7"));
  ellipse(306, 316, 15, 46, -0.34, hex("#ff8f87"));
  ellipse(482, 316, 15, 46, 0.34, hex("#ff8f87"));
  // face
  oEllipse(394, 412, 150, 130, 0, FUR, 5, FUR_D);
  // cream forehead blaze and muzzle
  ellipse(394, 356, 38, 84, 0, CREAM, 0.96);
  ellipse(394, 482, 96, 64, 0, CREAM);
  ellipse(300, 452, 44, 52, 0.3, hex("#f7bc72"), 0.8);
  ellipse(488, 452, 44, 52, -0.3, hex("#f7bc72"), 0.8);
  // happy tuft between the ears
  poly([[362, 300], [380, 262], [394, 296], [410, 258], [426, 300], [394, 314]], FUR_D);
  // raised, delighted eyebrows
  arc(336, 372, 30, 20, Math.PI * 1.12, Math.PI * 1.85, 8, hex("#9a5a1e"));
  arc(454, 372, 30, 20, Math.PI * 1.15, Math.PI * 1.88, 8, hex("#9a5a1e"));
  // big shiny eyes, glancing sideways at the escaping noodles
  for (const ex of [338, 452]) {
    ellipse(ex, 410, 21, 27, 0, hex("#ffffff"));
    ellipse(ex + 6, 412, 16, 22, 0, hex("#2b2118"));
    circle(ex + 11, 402, 6, hex("#ffffff"));
    circle(ex + 1, 422, 3.4, hex("#ffffff"), 0.9);
    arc(ex, 408, 23, 29, Math.PI * 1.08, Math.PI * 1.72, 6, INK);
  }
  // blush and freckles
  ellipse(296, 474, 30, 17, -0.2, hex("#ff9d8a"), 0.65);
  ellipse(492, 474, 30, 17, 0.2, hex("#ff9d8a"), 0.65);
  for (const [fx, fy] of [[330, 468], [346, 478], [442, 478], [458, 468]] as [number, number][]) {
    circle(fx, fy, 3.4, hex("#c97a34"), 0.8);
  }
  // nose
  oEllipse(394, 460, 28, 20, 0, hex("#33302e"), 3);
  ellipse(384, 452, 10, 6, -0.4, hex("#ffffff"), 0.75);
  capsule(394, 478, 394, 492, 6, hex("#c97a34"));
  // open slurping mouth, tongue out, one tiny tooth
  oEllipse(394, 518, 36, 29, 0, hex("#7c2d2d"), 4);
  ellipse(394, 534, 24, 14, 0, hex("#ff8fa3"));
  ellipse(394, 540, 14, 8, 0, hex("#ffb3c1"));
  poly([[372, 496], [388, 496], [380, 514]], hex("#ffffff"));
  arc(394, 518, 38, 31, Math.PI * 0.12, Math.PI * 0.88, 5, hex("#9a5a1e"), 0.7);
}

function drawHelmet(): void {
  const cx = 392, cy = 384, r = 216;
  // glass bubble over the whole head
  circle(cx, cy, r, hex("#bfe6ff"), 0.13);
  ring(cx, cy, r, r, 7, hex("#d8f2ff"), 0.85);
  ring(cx, cy, r + 5, r + 5, 4, INK, 0.55);
  // reflections
  arc(cx, cy, r - 30, r - 30, Math.PI * 1.05, Math.PI * 1.45, 22, hex("#ffffff"), 0.4);
  arc(cx, cy, r - 66, r - 66, Math.PI * 1.12, Math.PI * 1.34, 12, hex("#ffffff"), 0.32);
  arc(cx, cy, r - 24, r - 24, Math.PI * 0.18, Math.PI * 0.42, 13, hex("#ffd9a0"), 0.4);
  sparkle(cx - 138, cy - 128, 15, hex("#ffffff"), 0.9);
  // a broth droplet splatted on the glass, because of course
  circle(cx + 148, cy + 96, 13, hex("#f4a940"), 0.9);
  circle(cx + 143, cy + 91, 4.5, hex("#fff3d6"), 0.95);
  capsule(cx + 148, cy + 106, cx + 146, cy + 130, 6, hex("#f4a940"), 0.75);
  // neck ring locking the bubble to the suit
  oEllipse(cx, cy + 208, 152, 44, 0, hex("#9db8c6"), 5, hex("#5d7d8f"));
  ellipse(cx, cy + 196, 128, 30, 0, hex("#d8edf7"), 0.8);
  for (const bx of [-104, -52, 0, 52, 104]) {
    circle(cx + bx, cy + 212, 8, hex("#47687c"));
    circle(cx + bx - 2, cy + 209, 3, hex("#ffffff"), 0.9);
  }
  circle(cx + 132, cy + 196, 13, hex("#e4572e"));
  circle(cx + 128, cy + 192, 4.5, hex("#ffffff"), 0.9);
}

// ---------- ramen, chopsticks and zero-g chaos ----------
function noodle(p: [number, number][], w = 11): void {
  bezier(p, w + 5, hex("#b97a1e"));
  bezier(p, w, hex("#ffd166"));
  bezier(p, Math.max(3, w * 0.34), hex("#fff0b3"));
}
function droplet(x: number, y: number, r: number): void {
  circle(x, y, r, INK, 0.35);
  circle(x, y, r - 1.5, hex("#f4a940"));
  circle(x - r * 0.35, y - r * 0.35, r * 0.34, hex("#fff3d6"), 0.95);
}

function drawArmsAndRamen(): void {
  // arm reaching out to hold the cup steady-ish
  oCapsule(528, 700, 606, 756, 74, SUIT, 5);
  ring(592, 748, 42, 40, 13, hex("#e4572e"));
  // arm raised with the chopsticks
  oCapsule(516, 642, 626, 550, 72, SUIT, 5);
  ring(606, 566, 42, 40, 13, hex("#e4572e"));
  ellipse(556, 606, 30, 18, -0.8, hex("#ffffff"), 0.7);

  // ---- the cup ----
  const cup: [number, number][] = [[586, 676], [774, 676], [744, 842], [616, 842]];
  oPoly(cup, hex("#e4572e"), 5);
  poly([[596, 724], [764, 724], [754, 792], [606, 792]], hex("#fff6ea"));
  poly([[610, 806], [750, 806], [744, 842], [616, 842]], hex("#b23c17"), 0.85);
  poly([[586, 676], [630, 676], [646, 842], [616, 842]], hex("#ffffff"), 0.18);
  text("RAMEN", 694, 752, 8, hex("#c23b16"));
  // little noodle swirl logo under the word
  arc(694, 780, 22, 9, 0, Math.PI * 2, 5, hex("#e8a33e"));
  arc(694, 780, 12, 5, 0, Math.PI * 2, 4, hex("#c23b16"));
  // broth surface with toppings
  oEllipse(680, 676, 99, 31, 0, hex("#f4a940"), 5, hex("#d97f2e"));
  ellipse(680, 670, 82, 22, 0, hex("#ffc65c"));
  for (let i = 0; i < 7; i++) {
    const nx = 622 + i * 19, ny = 668 + (i % 2) * 9;
    arc(nx, ny, 13, 6, Math.PI * 0.05, Math.PI * 0.95, 6, hex("#ffe29a"));
  }
  // half egg and narutomaki in the broth
  oEllipse(624, 666, 24, 15, -0.3, hex("#ffffff"), 3);
  circle(624, 666, 9, hex("#ff9f1c"));
  circle(736, 664, 15, INK); circle(736, 664, 13, hex("#ffffff"));
  arc(736, 664, 8, 8, 0, Math.PI * 1.6, 5, hex("#ff7bac"));
  for (const [gx, gy] of [[660, 682], [700, 686], [648, 658]] as [number, number][]) {
    ring(gx, gy, 7, 7, 4, hex("#57b86a"));
  }
  // peeled foil lid flapping free beside the cup, soft and crinkly
  oEllipse(540, 638, 54, 27, -0.55, hex("#cfdde8"), 4, hex("#9db8c6"));
  arc(540, 638, 38, 16, Math.PI * 0.9, Math.PI * 1.9, 5, hex("#8fa9bb"), 0.85);
  capsule(512, 656, 562, 622, 4, hex("#ffffff"), 0.8);
  // paw gripping the cup's lower-left edge, clear of the lettering
  oEllipse(602, 782, 34, 28, 0.4, FUR, 4, FUR_D);
  capsule(588, 764, 596, 786, 5, hex("#9a5a1e"));
  capsule(608, 762, 614, 784, 5, hex("#9a5a1e"));

  // ---- noodles escaping upward to the chopstick tips ----
  const tip: [number, number] = [512, 468];
  noodle([[640, 664], [580, 600], [590, 532], [tip[0] + 6, tip[1] + 8]]);
  noodle([[668, 660], [652, 578], [556, 540], [tip[0] + 14, tip[1] + 2]]);
  noodle([[700, 662], [664, 560], [606, 536], [tip[0] + 20, tip[1] - 4]]);
  noodle([[724, 668], [758, 586], [612, 514], [tip[0] + 24, tip[1] + 6]]);
  noodle([[614, 668], [540, 622], [556, 548], [tip[0] - 2, tip[1] + 14]], 9);
  noodle([[684, 664], [716, 600], [640, 556], [tip[0] + 30, tip[1] + 14]], 8);
  // one rebellious strand curling off on its own
  noodle([[752, 660], [812, 596], [788, 522], [852, 492]], 9);
  arc(858, 488, 20, 16, Math.PI * 0.4, Math.PI * 2.3, 12, hex("#b97a1e"));
  arc(858, 488, 20, 16, Math.PI * 0.4, Math.PI * 2.3, 7, hex("#ffd166"));
  // the strand being slurped, wobbling from bundle to mouth
  noodle([[tip[0], tip[1]], [472, 444], [446, 482], [416, 510]], 12);
  noodle([[tip[0] + 10, tip[1] + 12], [482, 476], [452, 502], [420, 524]], 8);
  // bundle wrapped around the stick tips
  for (let i = 0; i < 4; i++) {
    arc(tip[0] + 12, tip[1] + 2 + i * 3, 26 - i * 3, 15 - i * 2, Math.PI * 0.1, Math.PI * 1.25, 8, i % 2 ? hex("#ffd166") : hex("#f4b942"));
  }

  // ---- chopsticks, gripped at a heroic angle ----
  oCapsule(668, 516, tip[0] - 6, tip[1] - 12, 12, hex("#a05c2c"), 3);
  oCapsule(676, 552, tip[0] + 2, tip[1] + 16, 12, hex("#8a4b21"), 3);
  capsule(660, 520, 540, 462, 4, hex("#d99a5b"), 0.9);
  // paw clamped around the sticks
  oEllipse(642, 542, 33, 28, -0.5, FUR, 4, FUR_D);
  ellipse(626, 526, 15, 11, -0.5, CREAM);
  ellipse(652, 556, 13, 9, -0.5, hex("#f7bc72"));
  capsule(618, 528, 634, 548, 5, hex("#9a5a1e"));
  capsule(640, 520, 652, 542, 5, hex("#9a5a1e"));

  // steam curls drifting sideways, confused by zero gravity
  bezier([[622, 640], [586, 600], [620, 566], [592, 528]], 10, hex("#ffffff"), 0.4);
  bezier([[726, 636], [762, 600], [730, 562], [766, 530]], 9, hex("#ffffff"), 0.32);
}

function drawFloatingExtras(): void {
  // seasoning packet tumbling away, top-left
  oRoundRect(152, 216, 92, 122, 12, -0.42, hex("#ffd93d"), 4);
  roundRect(152, 182, 92, 30, 8, -0.42, hex("#e4572e"));
  text("YUM!", 152, 230, 5, hex("#c23b16"), -0.42);
  arc(152, 262, 24, 10, 0, Math.PI * 2, 5, hex("#e8a33e"));
  capsule(118, 168, 186, 140, 6, hex("#ffffff"), 0.7);
  // escaped half-egg and narutomaki orbiting the cup
  oEllipse(812, 612, 34, 24, 0.6, hex("#ffffff"), 4);
  circle(812, 612, 14, hex("#ff9f1c"));
  circle(806, 606, 5, hex("#ffd166"));
  circle(566, 596, 21, INK); circle(566, 596, 18, hex("#ffffff"));
  arc(566, 596, 11, 11, 0, Math.PI * 1.7, 6, hex("#ff7bac"));
  circle(566, 596, 3.5, hex("#ff7bac"));
  // green onion rings and broth droplets everywhere
  for (const [gx, gy, gr] of [[486, 612, 10], [846, 716, 11], [760, 452, 9], [238, 150, 9]] as [number, number, number][]) {
    ring(gx, gy, gr, gr, 5, hex("#57b86a"));
    ring(gx, gy, gr, gr, 2, hex("#b9e7c3"));
  }
  droplet(540, 404, 13); droplet(596, 470, 10); droplet(822, 540, 12);
  droplet(884, 646, 9); droplet(472, 330, 9); droplet(668, 420, 8);
  droplet(300, 640, 8); droplet(892, 812, 11); droplet(158, 812, 9);
  // a lone noodle loop floating by the window
  arc(880, 250, 34, 24, 0, Math.PI * 2, 13, hex("#b97a1e"));
  arc(880, 250, 34, 24, 0, Math.PI * 2, 8, hex("#ffd166"));
  noodle([[884, 272], [906, 306], [886, 334], [912, 362]], 8);
  // soft vignette to settle the corners
  glow(0, 0, 520, hex("#081c2c"), 0.22);
  glow(1024, 0, 520, hex("#081c2c"), 0.18);
  glow(0, 1024, 560, hex("#081c2c"), 0.24);
  glow(1024, 1024, 560, hex("#081c2c"), 0.24);
  glow(470, 520, 560, hex("#ffd9a0"), 0.1);
}

// ---------- PNG encoder (zlib + CRC32, stdlib only) ----------
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(): Buffer {
  // box-downsample the supersampled buffer to 1024x1024 RGB
  const raw = Buffer.alloc(W * (1 + W * 3));
  for (let y = 0; y < W; y++) {
    const row = y * (1 + W * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) {
        const i = ((y * S + dy) * PW + x * S + dx) * 4;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
      const o = row + 1 + x * 3, n = S * S;
      raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolour
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- paint the scene ----------
drawCabin();
drawWindow();
drawBackpackAndTail();
drawSuitBody();
drawHead();
drawHelmet();
drawArmsAndRamen();
drawFloatingExtras();

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
const png = encodePng();
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes, ${W}x${W})`);
