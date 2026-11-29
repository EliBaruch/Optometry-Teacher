/**
 * The everted upper lid. With the patient looking down the examiner flips the lid over its tarsal
 * plate, so the superior tarsal conjunctiva faces the lamp: a moist pink-red plate above the globe,
 * the lid margin and lashes now along its TOP edge, the meibomian glands showing through as faint
 * yellow lines at right angles to the margin, fine vessels running in from the fold.
 *
 * This is where the papillary signs of the upper lid are read:
 *  · giant papillae (vernal / atopic disease, contact-lens GPC): flat-topped polygonal cobblestones
 *    of 1 mm or more, pale on top, packed edge to edge with dark red clefts and stringy mucus between;
 *  · fine papillae: the same velvety red mosaic as on the lower lid, a vascular dot in each tile;
 *  · follicles are a fornix sign: on the upper tarsus only a few pale domes near the fold.
 *
 * Placement is pure and deterministic (exported for tests). The picture is static, so it is painted
 * once into a cached layer; it sits outside the fissure clip, over the skin, after the lid margins.
 */
import { createRng } from '@core';
import { hexToRgb, mix, noiseFill, rgba, shade, smoothClosedPath, smoothOpenPath, softStroke, type RGB } from './color';
import { lidYAt, type EyeGeometry } from './geometry';
import { drawLayer, type Rect } from './layers';
import { LASH_TONES, lashFan, lashPoly, lashSet } from './lids';
import type { EyeState } from './types';

const TAU = Math.PI * 2;
type Pt = [number, number];

/** Fraction of the way from the flipped lid margin (0, top) to the fold (1) at a screen point; NaN off the plate. */
export function tarsalDepth(g: EyeGeometry, x: number, y: number): number {
  const t = g.tarsus;
  if (!t) return NaN;
  const ym = lidYAt(t.margin, x);
  const yf = lidYAt(t.fold, x);
  if (yf - ym < g.pxmm * 0.6) return NaN;
  const v = (y - ym) / (yf - ym);
  return v >= 0 && v <= 1 ? v : NaN;
}

function plateBox(g: EyeGeometry): { x0: number; x1: number; y0: number; y1: number } {
  const { margin, fold } = g.tarsus!;
  const xs = margin.map((p) => p[0]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...margin.map((p) => p[1])), y1: Math.max(...fold.map((p) => p[1])) };
}

/** The line of constant depth `v` across the plate (margin and fold are sampled at the same x). */
function depthLine(g: EyeGeometry, v: number, from = 0, to = 0): Pt[] {
  const { margin, fold } = g.tarsus!;
  const end = margin.length - to;
  const out: Pt[] = [];
  for (let i = from; i < end; i++) out.push([margin[i]![0], margin[i]![1] + (fold[i]![1] - margin[i]![1]) * v]);
  return out;
}

const lerpPt = (pts: ReadonlyArray<readonly [number, number]>, u: number): Pt => {
  const f = Math.max(0, Math.min(1, u)) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const k = f - i;
  return [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * k, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * k];
};

// ── giant papillae ─────────────────────────────────────────────────────────────

export interface Cobble { x: number; y: number; r: number; poly: Pt[] }

/** Keep the part of a convex polygon on the near side of the bisector between `a` (inside) and `b`. */
function clipBisector(poly: Pt[], a: Pt, b: Pt): Pt[] {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const side = (p: Pt) => (p[0] - mx) * nx + (p[1] - my) * ny;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if (sp < 0 !== sq < 0 && sp !== sq) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/**
 * Giant papillae on the everted plate: cells of a jittered mosaic (a Voronoi diagram, so neighbours
 * meet along straight clefts), each at least 1 mm across, a few merged into larger cobbles.
 */
export function cobbleSites(g: EyeGeometry, seed: number): Cobble[] {
  if (!g.tarsus) return [];
  const rng = createRng(seed ^ 0xc0bb);
  const u = g.pxmm;
  const step = u * 1.5;
  const { x0, x1, y0, y1 } = plateBox(g);
  const seeds: Pt[] = [];
  let row = 0;
  for (let y = y0; y <= y1; y += step * 0.87, row++) {
    for (let x = x0 + (row % 2 ? step / 2 : 0); x <= x1; x += step) {
      // a loose lattice: neighbours end up anywhere from 1 mm to about 2 mm across
      const p: Pt = [x + rng.float(-0.33, 0.33) * step, y + rng.float(-0.33, 0.33) * step];
      const v = tarsalDepth(g, p[0], p[1]);
      // the papillae crowd the middle of the plate and stop short of the margin and the canthi
      if (!(v >= 0.2 && v <= 0.9)) continue;
      if (lidYAt(g.tarsus.fold, p[0]) - lidYAt(g.tarsus.margin, p[0]) < u * 3.6) continue;
      seeds.push(p);
    }
  }
  const out: Cobble[] = [];
  for (const s of seeds) {
    // an octagon bounds a cobble that has no neighbour on one side (the edge of the field)
    let poly: Pt[] = [];
    for (let k = 0; k < 8; k++) poly.push([s[0] + Math.cos((k / 8) * TAU + 0.3) * step * 0.98, s[1] + Math.sin((k / 8) * TAU + 0.3) * step * 0.98]);
    for (const o of seeds) {
      if (o === s || Math.hypot(o[0] - s[0], o[1] - s[1]) > step * 2.4) continue;
      poly = clipBisector(poly, s, o);
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length;
    const cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
    const r = poly.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cy), 0) / poly.length;
    if (r < u * 0.42) continue;
    // the cleft: every cobble stands a little clear of its neighbours
    const k = 1 - (u * 0.085) / r;
    out.push({ x: cx, y: cy, r, poly: poly.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k] as Pt) });
  }
  return out;
}

/** A polygon with its corners rounded off (flat-topped cobbles have blunt corners, not points). */
function roundedPoly(c: CanvasRenderingContext2D, poly: Pt[], round: number): void {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const a = poly[(i + n - 1) % n]!;
    const b = poly[(i + 1) % n]!;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1;
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const ra = Math.min(round, la * 0.45);
    const rb = Math.min(round, lb * 0.45);
    const p0: Pt = [p[0] + ((a[0] - p[0]) / la) * ra, p[1] + ((a[1] - p[1]) / la) * ra];
    const p1: Pt = [p[0] + ((b[0] - p[0]) / lb) * rb, p[1] + ((b[1] - p[1]) / lb) * rb];
    if (i === 0) c.moveTo(p0[0], p0[1]);
    else c.lineTo(p0[0], p0[1]);
    c.quadraticCurveTo(p[0], p[1], p1[0], p1[1]);
  }
  c.closePath();
}

function paintCobbles(c: CanvasRenderingContext2D, g: EyeGeometry, cobbles: Cobble[], seed: number): void {
  const u = g.pxmm;
  const rng = createRng(seed ^ 0x6c0b);
  if (!cobbles.length) return;
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  // the bed: deep red, engorged conjunctiva showing in the clefts
  c.fillStyle = 'rgba(132,18,36,0.5)';
  c.strokeStyle = 'rgba(132,18,36,0.5)';
  c.lineWidth = u * 0.5;
  c.beginPath();
  for (const b of cobbles) roundedPoly(c, b.poly, b.r * 0.3);
  c.fill();
  c.stroke();
  c.strokeStyle = 'rgba(96,6,24,0.5)';
  c.lineWidth = u * 0.2;
  c.stroke();
  // stringy mucus lies in the clefts and bridges some cobbles
  const mucus: Pt[][] = [];
  for (const b of cobbles) {
    if (!rng.chance(0.3)) continue;
    const i = rng.int(0, b.poly.length - 1);
    const n = rng.int(2, Math.min(4, b.poly.length));
    const pts: Pt[] = [];
    for (let k = 0; k <= n; k++) {
      const [x, y] = b.poly[(i + k) % b.poly.length]!;
      pts.push([b.x + (x - b.x) * 1.09 + rng.float(-0.05, 0.05) * u, b.y + (y - b.y) * 1.09 + rng.float(-0.05, 0.05) * u]);
    }
    mucus.push(pts);
  }
  for (const pts of mucus) softStroke(c, pts, u * 0.2, [250, 246, 232], 0.42, 2);

  for (const b of cobbles) {
    const hue = rng.float(-1, 1);
    c.beginPath();
    roundedPoly(c, b.poly, b.r * 0.34);
    // flat-topped: a broad pale plateau that only turns pink and then red at the shoulder
    const gr = c.createRadialGradient(b.x - b.r * 0.12, b.y - b.r * 0.16, b.r * 0.1, b.x, b.y, b.r * 1.12);
    gr.addColorStop(0, rgba([242 + hue * 5, 194 + hue * 10, 184 + hue * 8]));
    gr.addColorStop(0.5, rgba([236 + hue * 6, 170 + hue * 12, 162 + hue * 8]));
    gr.addColorStop(0.8, rgba([220 + hue * 6, 128 + hue * 10, 128]));
    gr.addColorStop(1, rgba([188, 80, 90]));
    c.fillStyle = gr;
    c.fill();
    // lit from above: a pale rim on the upper shoulder, a shaded one below
    c.save();
    c.clip();
    c.strokeStyle = 'rgba(120,20,38,0.4)';
    c.lineWidth = b.r * 0.26;
    c.beginPath();
    roundedPoly(c, b.poly.map(([x, y]) => [x, y - b.r * 0.1] as Pt), b.r * 0.34);
    c.stroke();
    c.strokeStyle = 'rgba(255,238,232,0.2)';
    c.lineWidth = b.r * 0.1;
    c.beginPath();
    roundedPoly(c, b.poly.map(([x, y]) => [x, y + b.r * 0.13] as Pt), b.r * 0.34);
    c.stroke();
    c.restore();
    // the vascular core shows through the flat top as a few fine red dots and twigs
    c.fillStyle = 'rgba(190,50,62,0.5)';
    c.strokeStyle = 'rgba(184,48,62,0.4)';
    c.lineWidth = Math.max(0.5, u * 0.035);
    const tufts = rng.int(2, 5);
    for (let k = 0; k < tufts; k++) {
      const a = rng.float(0, TAU);
      const d = rng.float(0, 0.42) * b.r;
      const tx = b.x + Math.cos(a) * d;
      const ty = b.y + Math.sin(a) * d;
      c.beginPath();
      c.arc(tx, ty, Math.max(0.6, u * rng.float(0.035, 0.06)), 0, TAU);
      c.fill();
      if (rng.chance(0.5)) {
        const a2 = rng.float(0, TAU);
        c.beginPath();
        c.moveTo(tx, ty);
        c.quadraticCurveTo(tx + Math.cos(a2 + 0.5) * b.r * 0.12, ty + Math.sin(a2 + 0.5) * b.r * 0.12, tx + Math.cos(a2) * b.r * 0.24, ty + Math.sin(a2) * b.r * 0.24);
        c.stroke();
      }
    }
    // wet: a soft window glint on each top, small and off-centre
    c.fillStyle = `rgba(255,255,255,${rng.float(0.3, 0.6).toFixed(2)})`;
    c.beginPath();
    c.ellipse(b.x - b.r * rng.float(0.2, 0.38), b.y - b.r * rng.float(0.3, 0.44), b.r * rng.float(0.13, 0.2), b.r * rng.float(0.06, 0.09), rng.float(-0.5, 0.1), 0, TAU);
    c.fill();
    if (rng.chance(0.45)) {
      c.fillStyle = 'rgba(255,255,255,0.4)';
      c.beginPath();
      c.arc(b.x + b.r * rng.float(0.05, 0.3), b.y - b.r * rng.float(0.1, 0.35), Math.max(0.6, b.r * 0.045), 0, TAU);
      c.fill();
    }
  }
  // a rope or two of mucus draped over the tops
  for (let k = 0; k < 2; k++) {
    const a = cobbles[rng.int(0, cobbles.length - 1)]!;
    const pts: Pt[] = [];
    let x = a.x;
    let y = a.y;
    let h = rng.float(-0.4, 0.4) + (k ? Math.PI : 0);
    for (let i = 0; i < 7; i++) {
      pts.push([x, y]);
      h += rng.float(-0.5, 0.5);
      x += Math.cos(h) * u * 0.8;
      y += Math.sin(h) * u * 0.42;
    }
    if (pts.every(([px, py]) => !Number.isNaN(tarsalDepth(g, px, py)))) {
      softStroke(c, pts, u * 0.34, [150, 120, 112], 0.12, 2);
      softStroke(c, pts, u * 0.2, [250, 248, 238], 0.6, 2);
    }
  }
  c.restore();
}

// ── fine papillae, follicles ───────────────────────────────────────────────────

function paintFinePapillae(c: CanvasRenderingContext2D, g: EyeGeometry, seed: number, cobbles: Cobble[]): void {
  const u = g.pxmm;
  const rng = createRng(seed ^ 0x9a92);
  const step = u * 0.46;
  const { x0, x1, y0, y1 } = plateBox(g);
  // pale fibrous septa between the tiles
  c.fillStyle = 'rgba(238,186,182,0.4)';
  c.fillRect(x0, y0, x1 - x0, y1 - y0);
  let row = 0;
  for (let y = y0; y <= y1; y += step * 0.87, row++) {
    for (let x = x0 + (row % 2 ? step / 2 : 0); x <= x1; x += step) {
      const px = x + rng.float(-0.22, 0.22) * step;
      const py = y + rng.float(-0.22, 0.22) * step;
      const r = step * rng.float(0.46, 0.56);
      const tilt = rng.float(0, 1);
      const hue = rng.float(-1, 1);
      const v = tarsalDepth(g, px, py);
      if (!(v >= 0.13 && v <= 0.985)) continue;
      if (cobbles.some((b) => Math.hypot(b.x - px, b.y - py) < b.r * 1.35)) continue;
      c.globalAlpha = Math.max(0, Math.min(1, (v - 0.13) / 0.1));
      const pts: Pt[] = [];
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + tilt;
        const j = 0.94 + (((k * 7 + row) % 5) - 2) * 0.03;
        pts.push([px + Math.cos(a) * r * j, py + Math.sin(a) * r * 0.9 * j]);
      }
      c.beginPath();
      smoothClosedPath(c, pts);
      const gr = c.createRadialGradient(px - r * 0.25, py - r * 0.3, r * 0.05, px, py, r);
      gr.addColorStop(0, rgba([222 + hue * 8, 104 + hue * 10, 106]));
      gr.addColorStop(0.7, rgba([206 + hue * 8, 72 + hue * 8, 80]));
      gr.addColorStop(1, rgba([188, 56, 68]));
      c.fillStyle = gr;
      c.fill();
      // the central vascular tuft
      const core = Math.max(0.8, r * 0.26);
      c.fillStyle = 'rgba(124,4,26,0.8)';
      c.beginPath();
      c.arc(px, py, core, 0, TAU);
      c.fill();
      if ((row + Math.round(px / step)) % 3 === 0) {
        c.fillStyle = 'rgba(255,236,236,0.4)';
        c.beginPath();
        c.ellipse(px - r * 0.4, py - r * 0.42, r * 0.18, r * 0.09, -0.5, 0, TAU);
        c.fill();
      }
    }
  }
  c.globalAlpha = 1;
}

function paintFollicles(c: CanvasRenderingContext2D, g: EyeGeometry, seed: number): void {
  const u = g.pxmm;
  const rng = createRng(seed ^ 0xf012);
  const { x0, x1, y0, y1 } = plateBox(g);
  const sites: { x: number; y: number; r: number }[] = [];
  let guard = 0;
  // a fornix sign: on the upper tarsus only a handful, toward the fold
  while (sites.length < 9 && guard++ < 900) {
    const x = rng.float(x0, x1);
    const y = rng.float(y0, y1);
    const v = tarsalDepth(g, x, y);
    if (!(v >= 0.62 && v <= 0.93)) continue;
    const r = u * rng.float(0.36, 0.56);
    if (sites.some((b) => Math.hypot(b.x - x, b.y - y) < (b.r + r) * 1.3)) continue;
    sites.push({ x, y, r });
  }
  for (const b of sites) {
    const ry = b.r * 0.72;
    c.fillStyle = 'rgba(100,20,34,0.14)';
    c.beginPath();
    c.ellipse(b.x, b.y + ry * 0.28, b.r * 1.06, ry * 1.02, 0, 0, TAU);
    c.fill();
    const gr = c.createRadialGradient(b.x - b.r * 0.15, b.y - ry * 0.2, b.r * 0.05, b.x, b.y, b.r);
    gr.addColorStop(0, 'rgba(236,226,218,0.5)');
    gr.addColorStop(0.55, 'rgba(226,206,202,0.4)');
    gr.addColorStop(0.85, 'rgba(220,160,160,0.26)');
    gr.addColorStop(1, 'rgba(212,120,126,0.04)');
    c.fillStyle = gr;
    c.beginPath();
    c.ellipse(b.x, b.y, b.r, ry, 0, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(160,26,44,0.55)';
    c.lineWidth = Math.max(0.6, u * 0.05);
    const a0 = rng.float(0, TAU);
    c.beginPath();
    c.ellipse(b.x, b.y, b.r * 1.04, ry * 1.06, 0, a0, a0 + rng.float(1.2, 2.4));
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.beginPath();
    c.ellipse(b.x - b.r * 0.28, b.y - ry * 0.38, b.r * 0.11, ry * 0.08, -0.2, 0, TAU);
    c.fill();
  }
}

// ── the plate ──────────────────────────────────────────────────────────────────

function platePath(c: CanvasRenderingContext2D, g: EyeGeometry): void {
  const { margin, fold } = g.tarsus!;
  smoothOpenPath(c, margin);
  smoothOpenPath(c, [...fold].reverse(), false);
  c.closePath();
}

function paintTarsus(c: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { margin, fold } = g.tarsus!;
  const { pxmm: u, cx } = g;
  const seed = s.irisSeed;
  const giant = !!s.giantPapillae;
  const inflamed = giant || !!s.papillae || !!s.follicles;
  const red = Math.max(Math.min(1, s.redness), inflamed ? 0.55 : 0);
  const tone: RGB = hexToRgb(s.skinTone ?? '#d3a183');
  const rng = createRng((seed * 131) ^ 0x7a51);
  const { x0, x1, y0, y1 } = plateBox(g);
  const base: RGB = mix([232, 150, 146], [208, 80, 88], red);
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';

  // the flipped lid lies against the skin under the brow: a soft contact shadow above the margin
  softStroke(c, margin.slice(1, -1).map(([x, y]) => [x, y - u * 0.5] as Pt), u * 2.6, shade(tone, 0.42), 0.34, 3);
  // … and its thick lower lip shades the lid shadow band a little further
  softStroke(c, fold.slice(2, -2).map(([x, y]) => [x, y + u * 0.2] as Pt), u * 0.8, [70, 30, 34], 0.3, 3);

  c.save();
  c.beginPath();
  platePath(c, g);
  c.fillStyle = rgba(base);
  c.fill();
  c.clip();

  // the plate is convex: lighter over its crown, deeper red where it turns under at the fold and the canthi
  const dome = c.createLinearGradient(0, y0, 0, y1);
  dome.addColorStop(0, 'rgba(255,228,220,0.2)');
  dome.addColorStop(0.42, 'rgba(255,228,220,0.1)');
  dome.addColorStop(0.72, 'rgba(160,30,50,0.05)');
  dome.addColorStop(1, 'rgba(140,20,44,0.38)');
  c.fillStyle = dome;
  c.fillRect(x0, y0, x1 - x0, y1 - y0);
  noiseFill(c, 'mixed', x0, y0, x1 - x0, y1 - y0, u * 0.07, 0.12);
  // velvet: fine stipple of lighter and darker specks
  for (let i = 0; i < 1500; i++) {
    const x = rng.float(x0, x1);
    const y = rng.float(y0, y1);
    c.fillStyle = rng.chance(0.5) ? rgba([255, 204, 198], rng.float(0.05, 0.13)) : rgba([150, 30, 45], rng.float(0.05, 0.13));
    c.fillRect(x, y, u * 0.07, u * 0.07);
  }

  // meibomian glands through the conjunctiva: faint yellow columns at right angles to the margin
  const veil = giant ? 0.12 : s.papillae ? 0.35 : s.follicles ? 0.7 : 1;
  c.lineWidth = u * 0.17;
  for (let i = 2; i < margin.length - 3; i++) {
    for (const k of [0, 0.5]) {
      const x = margin[i]![0] + (margin[i + 1]![0] - margin[i]![0]) * k + rng.float(-0.08, 0.08) * u;
      const ym = lidYAt(margin, x);
      const h = lidYAt(fold, x) - ym;
      const lean = rng.float(-0.2, 0.2) * u;
      const len = rng.float(0.58, 0.8);
      if (h < u * 2.2) continue;
      c.strokeStyle = rgba([250, 228, 172], rng.float(0.16, 0.26) * veil);
      c.beginPath();
      c.moveTo(x, ym + h * 0.12);
      c.quadraticCurveTo(x + lean, ym + h * 0.4, x + lean * 0.4 + ((x - cx) / (u * 15)) * u * 0.5, ym + h * len);
      c.stroke();
    }
  }

  // tarsal vessels: arcades entering at the fold and running toward the margin, a finer set from the margin
  const vessel = (x: number, y: number, h: number, len: number, w: number, depth: number) => {
    const pts: Pt[] = [[x, y]];
    for (let i = 0; i < 10; i++) {
      h += rng.float(-0.3, 0.3);
      x += (Math.cos(h) * len) / 10;
      y += (Math.sin(h) * len) / 10;
      pts.push([x, y]);
      if (depth < 2 && rng.chance(0.16)) vessel(x, y, h + rng.pick([-1, 1]) * rng.float(0.5, 1.1), len * 0.45, w * 0.62, depth + 1);
    }
    c.lineWidth = Math.max(0.5, w);
    c.beginPath();
    smoothOpenPath(c, pts);
    c.stroke();
  };
  const vK = giant ? 0.45 : 1;
  c.strokeStyle = rgba([150, 22, 42], (0.3 + red * 0.3) * vK);
  for (let i = 0; i < (24 + red * 26) * vK; i++) {
    const [fx, fy] = lerpPt(fold, rng.float(0.08, 0.92));
    const h = fy - lidYAt(margin, fx);
    vessel(fx + rng.float(-0.3, 0.3) * u, fy - u * 0.1, -Math.PI / 2 + rng.float(-0.35, 0.35), h * rng.float(0.35, 0.8), u * rng.float(0.04, 0.085) * (1 + red * 0.7), 0);
  }
  c.strokeStyle = rgba([156, 30, 48], (0.22 + red * 0.22) * vK);
  for (let i = 0; i < 18 * vK; i++) {
    const [mx, my] = lerpPt(margin, rng.float(0.1, 0.9));
    const h = lidYAt(fold, mx) - my;
    vessel(mx, my + h * 0.13, Math.PI / 2 + rng.float(-0.4, 0.4), h * rng.float(0.15, 0.35), u * rng.float(0.04, 0.07), 1);
  }

  const cobbles = giant ? cobbleSites(g, seed) : [];
  if (s.papillae) paintFinePapillae(c, g, seed, cobbles);
  if (giant) {
    paintCobbles(c, g, cobbles, seed);
    // the field follows the curve of the plate: its lower half sits in a little more shade
    const fall = c.createLinearGradient(0, y0, 0, y1);
    fall.addColorStop(0, 'rgba(206,84,96,0.05)');
    fall.addColorStop(0.55, 'rgba(196,70,86,0.1)');
    fall.addColorStop(1, 'rgba(150,30,52,0.3)');
    c.fillStyle = fall;
    c.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  if (s.follicles && !giant) paintFollicles(c, g, seed);

  // subtarsal sulcus: a shallow groove about 2 mm inside the margin, parallel to it
  softStroke(c, depthLine(g, 0.24, 3, 3), u * 0.42, [140, 30, 50], giant ? 0.1 : 0.2, 2);
  // the marginal strip: the lid margin itself, pale and flat, with the row of gland orifices
  const strip = mix(mix(tone, [226, 170, 160], 0.65), [206, 116, 110], s.lidMarginRed ? 0.55 : 0);
  softStroke(c, depthLine(g, 0.11), u * 0.7, mix(strip, base, 0.5), 0.7, 3);
  c.beginPath();
  smoothOpenPath(c, margin);
  smoothOpenPath(c, depthLine(g, 0.085).reverse(), false);
  c.closePath();
  c.fillStyle = rgba(strip, 0.96);
  c.fill();
  c.fillStyle = s.lidMarginRed ? 'rgba(238,224,178,0.75)' : 'rgba(246,230,206,0.5)';
  c.beginPath();
  const orifices = rng.int(26, 31);
  const row = depthLine(g, 0.05);
  for (let i = 0; i < orifices; i++) {
    const [x, y] = lerpPt(row, 0.07 + (0.86 * (i + rng.float(-0.3, 0.3))) / (orifices - 1));
    const r = Math.max(0.5, u * rng.float(0.04, 0.06));
    c.moveTo(x + r, y);
    c.arc(x, y, r, 0, TAU);
  }
  c.fill();
  softStroke(c, depthLine(g, 0.03, 2, 2), u * 0.1, [255, 255, 255], 0.16, 2);

  // the fold: the plate rolls under, dark and wet
  softStroke(c, fold, u * 1.5, [118, 14, 36], 0.42, 3);
  // canthal ends fall into shadow
  for (const e of [margin[0]!, margin[margin.length - 1]!]) {
    const gr = c.createRadialGradient(e[0], e[1], 0, e[0], e[1], u * 5);
    gr.addColorStop(0, 'rgba(92,22,34,0.42)');
    gr.addColorStop(1, 'rgba(92,22,34,0)');
    c.fillStyle = gr;
    c.fillRect(e[0] - u * 5, e[1] - u * 5, u * 10, u * 10);
  }
  // moist: soft streaks of reflected light along the plate, a brighter one riding the lip of the fold
  for (const [v, a0, a1, al] of [[0.34, 0.3, 0.52, 0.17], [0.5, 0.56, 0.7, 0.13], [0.66, 0.22, 0.36, 0.12]] as const) {
    const line = depthLine(g, v + rng.float(-0.03, 0.03));
    softStroke(c, line.slice(Math.round(line.length * a0), Math.round(line.length * a1)), u * rng.float(0.35, 0.6), [255, 255, 255], giant ? al * 0.5 : al, 3);
  }
  const lip = depthLine(g, 0.955);
  softStroke(c, lip.slice(Math.round(lip.length * 0.3), Math.round(lip.length * 0.62)), u * 0.16, [255, 255, 255], 0.34, 2);
  softStroke(c, lip.slice(Math.round(lip.length * 0.68), Math.round(lip.length * 0.78)), u * 0.12, [255, 255, 255], 0.24, 2);
  c.restore();

  // edges: a wet rim along the fold, the skin edge of the margin along the top
  c.strokeStyle = 'rgba(110,26,40,0.5)';
  c.lineWidth = Math.max(0.6, u * 0.1);
  c.beginPath();
  smoothOpenPath(c, fold);
  c.stroke();
  softStroke(c, margin, u * 0.3, shade(tone, 0.5), 0.5, 2);

  // lashes: carried up with the margin, they now point away from the eye, over the brow
  const set = lashSet(seed);
  for (let t = 0; t < 3; t++) {
    c.fillStyle = LASH_TONES[t]!;
    c.beginPath();
    for (const l of set.upper) {
      if (l.tone !== t) continue;
      const [x, y0l] = lerpPt(margin, l.u);
      const y = y0l + u * (0.06 - l.row * 0.11);
      const fan = lashFan(g, x, l) * 0.85;
      const len = u * l.len * 0.82 * (1 - Math.min(0.3, Math.abs(fan) * 0.16));
      lashPoly(c, [x, y], [x + fan * len * 0.25, y - len * (0.5 + l.dip)], [x + fan * len * 0.95, y - len * (0.92 - Math.abs(fan) * 0.2)], Math.max(0.85, u * l.w));
    }
    c.fill();
  }
  c.restore();
}

/** The everted upper lid (outside the fissure clip, after the lid margins). A cached layer. */
export function drawEvertedTarsus(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  if (!g.tarsus) return;
  const u = g.pxmm;
  const { x0, x1, y0, y1 } = plateBox(g);
  const rect: Rect = { x: x0 - u * 2.5, y: y0 - u * 4.6, w: x1 - x0 + u * 5, h: y1 - y0 + u * 6 };
  const red = Math.round(Math.max(0, Math.min(1, s.redness)) * 20) / 20;
  const key = [
    'tarsus', u.toFixed(3), g.cx.toFixed(1), g.cy.toFixed(1), s.eye, s.irisSeed, (s.upperLidEverted ?? 0).toFixed(2), (s.lidSwelling ?? 0).toFixed(2), red,
    s.papillae ? 1 : 0, s.giantPapillae ? 1 : 0, s.follicles ? 1 : 0, s.lidMarginRed ? 1 : 0, s.skinTone ?? '',
  ].join('|');
  drawLayer(ctx, key, rect, (c) => paintTarsus(c, g, s));
}
