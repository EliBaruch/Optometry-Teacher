/**
 * Sclera + bulbar conjunctiva: a warm, wet, lit globe with two depths of vessel trees that run
 * from the fornices and canthi toward the limbus, the injection patterns (diffuse, ciliary flush,
 * sectoral), subconjunctival haemorrhage, chemosis, pinguecula, pterygium, the caruncle and plica.
 *
 * Everything fixed to the globe is painted once into a cached layer in globe coordinates (origin
 * = centre of the cornea, units = CSS px) and blitted at the gaze offset; see layers.ts.
 * Everything here is drawn inside the palpebral fissure clip.
 */
import { createRng, type Rng } from '@core';
import { rgba, smoothClosedPath, smoothOpenPath, softPaint, softStroke, type RGB } from './color';
import type { EyeGeometry } from './geometry';
import { drawLayer, type Rect } from './layers';
import type { EyeState } from './types';

const TAU = Math.PI * 2;
type Pt = [number, number];

/** A tapered vessel filled as one smooth polygon (no overlapping joints → no banding). */
function taper(ctx: CanvasRenderingContext2D, pts: Pt[], w0: number, w1: number, dx = 0, dy = 0): void {
  const n = pts.length;
  if (n < 2) return;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let j = 0; j < n; j++) {
    const p = pts[Math.max(0, j - 1)]!;
    const q = pts[Math.min(n - 1, j + 1)]!;
    const ex = q[0] - p[0];
    const ey = q[1] - p[1];
    const L = Math.hypot(ex, ey) || 1;
    const hw = Math.max(0.3, w0 + (w1 - w0) * (j / (n - 1))) / 2;
    left.push([pts[j]![0] + dx - (ey / L) * hw, pts[j]![1] + dy + (ex / L) * hw]);
    right.push([pts[j]![0] + dx + (ey / L) * hw, pts[j]![1] + dy - (ex / L) * hw]);
  }
  smoothOpenPath(ctx, left);
  smoothOpenPath(ctx, right.reverse(), false);
  ctx.closePath();
}

interface Vessel { pts: Pt[]; w0: number; w1: number; a: number }

/**
 * One arborising conjunctival vessel: a random walk that drifts toward the limbus, forks
 * dichotomously every 1.5–3 mm and tapers. All lengths in px (`u` = px per mm); the cornea is at
 * the origin with radius `stopR + …`.
 */
function growTree(out: Vessel[], rng: Rng, u: number, x: number, y: number, h: number, len: number, w: number, a: number, stopR: number, tort: number, spread = 1, maxDepth = 3, depth = 0): void {
  const step = u * 0.38;
  const pts: Pt[] = [[x, y]];
  const steps = Math.max(3, Math.round(len / step));
  let bend = rng.float(-0.05, 0.05);
  let nextFork = rng.float(1.5, 3) * u;
  let run = 0;
  let wNow = w;
  for (let i = 0; i < steps; i++) {
    let d = Math.atan2(-y, -x) - h;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    bend = bend * 0.85 + rng.float(-0.06, 0.06) * tort;
    h += d * 0.07 + bend + rng.float(-0.22, 0.22) * tort;
    x += Math.cos(h) * step;
    y += Math.sin(h) * step;
    if (Math.hypot(x, y) < stopR) break;
    pts.push([x, y]);
    run += step;
    if (depth < maxDepth && run > nextFork && i < steps - 2) {
      run = 0;
      nextFork = rng.float(1.5, 3) * u;
      const side = rng.chance(0.5) ? 1 : -1;
      growTree(out, rng, u, x, y, h + side * rng.float(0.35, 0.85) * spread, (len - i * step) * rng.float(0.45, 0.8), wNow * rng.float(0.55, 0.75), a * 0.92, stopR, tort, spread, maxDepth, depth + 1);
      h -= side * rng.float(0.05, 0.25) * spread;
      wNow *= 0.88;
    }
  }
  if (pts.length > 2) out.push({ pts, w0: w, w1: Math.max(u * 0.015, wNow * 0.22), a });
}

interface GlobeLook {
  u: number; // px per mm
  R: number; // corneal radius, px
  nasal: 1 | -1;
  seed: number;
  red: number;
  pattern: EyeState['rednessPattern'];
  sector: NonNullable<EyeState['rednessSector']>;
  sch: boolean;
  pinguecula: boolean;
  chemosis: number;
}

const sectorDir = (L: GlobeLook): number =>
  L.sector === 'nasal' ? (L.nasal > 0 ? 0 : Math.PI) : L.sector === 'temporal' ? (L.nasal > 0 ? Math.PI : 0) : L.sector === 'superior' ? -Math.PI / 2 : Math.PI / 2;

/** The globe-fixed picture, in globe coordinates (cornea centre at the origin). */
function paintGlobe(c: CanvasRenderingContext2D, L: GlobeLook, rect: Rect): void {
  const { u, R, red } = L;
  const base = createRng(((L.seed * 7919) ^ 0xc0) >>> 0);
  const fill = () => c.fillRect(rect.x, rect.y, rect.w, rect.h);
  c.lineCap = 'round';
  c.lineJoin = 'round';

  // 1 · warm ivory sclera, a touch pinker toward the fornices (thinner, more vascular conjunctiva)
  const sc = c.createRadialGradient(0, 0, R, 0, 0, u * 14);
  sc.addColorStop(0, '#f4eee9');
  sc.addColorStop(0.5, '#efe6e0');
  sc.addColorStop(1, '#e6d8d1');
  c.fillStyle = sc;
  fill();

  // 2 · injection background
  const diffuse = L.pattern === 'diffuse' ? red : red * 0.25;
  if (diffuse > 0.04) {
    // conjunctivitis: a pink wash, strongest in the fornices and canthi, fading toward the limbus
    const w = c.createRadialGradient(0, 0, R + u * 0.4, 0, 0, u * 13);
    w.addColorStop(0, rgba([214, 90, 90], 0.2 * diffuse));
    w.addColorStop(0.2, rgba([214, 90, 90], 0.38 * diffuse));
    w.addColorStop(0.6, rgba([210, 82, 84], 0.5 * diffuse));
    w.addColorStop(1, rgba([200, 70, 74], 0.6 * diffuse));
    c.fillStyle = w;
    fill();
  }
  if (L.pattern === 'sectoral' && red > 0.05) {
    // episcleritis: a salmon wedge with soft edges
    const dir = sectorDir(L);
    softPaint(c, rect, u * 0.8, (b) => {
      for (const [half, al] of [[0.62, 0.34], [0.4, 0.22]] as const) {
        b.fillStyle = rgba([230, 110, 100], Math.min(0.6, al * (0.5 + red)));
        b.beginPath();
        b.arc(0, 0, R * 0.98, dir - half, dir + half);
        b.arc(0, 0, u * 13.5, dir + half * 0.95, dir - half * 0.95, true);
        b.closePath();
        b.fill();
      }
    });
  }

  // 3 · subconjunctival haemorrhage lies under the conjunctiva: before the vessels
  if (L.sch) paintSubconj(c, L, rect, base.fork('sch'));

  // 4 · vessels
  const trees: Vessel[] = [];
  const sectorTrees: Vessel[] = [];
  const nTrunks = Math.round(9 + diffuse * 44);
  for (let i = 0; i < nTrunks; i++) {
    const rng = base.fork(i + 1);
    // most enter from the canthi along the exposed sclera, some from the fornices
    const fromSide = rng.chance(0.72);
    const th = fromSide ? (rng.chance(0.5) ? 0 : Math.PI) + rng.float(-0.6, 0.6) : (rng.chance(0.5) ? 1 : -1) * Math.PI / 2 + rng.float(-0.7, 0.7);
    const x = Math.cos(th) * u * rng.float(14.5, 16.5);
    const y = Math.sin(th) * u * rng.float(8.2, 9.6);
    const h = Math.atan2(-y, -x) + rng.float(-0.44, 0.44);
    const reach = Math.hypot(x, y) - R;
    const w = u * rng.float(0.035, 0.075) * (1 + 1.1 * diffuse);
    const a = Math.min(0.85, rng.float(0.2, 0.34) * (0.9 + 1.6 * diffuse));
    // in a white eye they thin out 1.5–2.5 mm short of the limbus; an injected eye fills in toward it
    const stop = R + u * (0.2 + rng.float(1.3, 2.3) * (1 - Math.min(1, diffuse * 1.3)));
    growTree(trees, rng, u, x, y, h, reach * rng.float(0.72, 1.02), w, a, stop, 0.8 + diffuse * 0.9, 1, diffuse > 0.4 ? 4 : 3);
  }
  if (L.pattern === 'sectoral' && red > 0.05) {
    // large engorged radial vessels inside the wedge, running to the limbus
    const dir = sectorDir(L);
    const n = Math.round(9 + red * 8);
    for (let i = 0; i < n; i++) {
      const rng = base.fork(900 + i);
      const th = dir + ((i + 0.5) / n - 0.5) * 1.05 + rng.float(-0.05, 0.05);
      const x = Math.cos(th) * u * rng.float(13.5, 15.5);
      const y = Math.sin(th) * u * rng.float(13.5, 15.5) * 0.9;
      growTree(sectorTrees, rng, u, x, y, Math.atan2(-y, -x) + rng.float(-0.1, 0.1), Math.hypot(x, y) - R, u * rng.float(0.08, 0.14) * (0.6 + 0.6 * red), Math.min(0.75, 0.4 + 0.4 * red), R + u * 0.05, 0.75, 0.45, 2);
    }
  }
  const tint: RGB = [194 + 6 * Math.min(1, diffuse * 1.5), 59 - 5 * diffuse, 59 - diffuse];
  // deep episcleral plexus: the same trees, wider, purplish, out of focus
  softPaint(c, rect, u * 0.15, (b) => {
    for (const v of [...trees, ...sectorTrees]) {
      b.fillStyle = rgba([138, 58, 90], Math.min(0.5, 0.18 * (1 + diffuse * 1.2) * (v.a / 0.4)));
      b.beginPath();
      taper(b, v.pts, v.w0 * 2.5, v.w1 * 2.5, u * 0.2, u * 0.14);
      b.fill();
    }
  }, 1, 'source-over', 'low');
  // superficial conjunctival vessels: crisp and brighter red
  for (const v of trees) {
    c.fillStyle = rgba(tint, v.a);
    c.beginPath();
    taper(c, v.pts, v.w0, v.w1);
    c.fill();
  }
  for (const v of sectorTrees) {
    c.fillStyle = rgba([200, 54, 58], v.a);
    c.beginPath();
    taper(c, v.pts, v.w0, v.w1);
    c.fill();
  }

  // 5 · ciliary flush: a dusky violaceous ring hugging the limbus, made of fine straight deep vessels
  if (L.pattern === 'ciliary-flush' && red > 0.05) {
    const ring = c.createRadialGradient(0, 0, R * 0.985, 0, 0, R + u * 3.2);
    ring.addColorStop(0, rgba([136, 36, 78], 0.56 * red));
    ring.addColorStop(0.1, rgba([136, 36, 78], 0.62 * red));
    ring.addColorStop(0.45, rgba([146, 44, 84], 0.3 * red));
    ring.addColorStop(1, rgba([150, 50, 88], 0));
    c.fillStyle = ring;
    c.beginPath();
    c.arc(0, 0, R + u * 3.3, 0, TAU);
    c.fill();
    const rng = base.fork('flush');
    const N = 230;
    c.lineWidth = Math.max(0.6, u * 0.035);
    for (let bucket = 0; bucket < 3; bucket++) {
      c.strokeStyle = rgba([125, 22, 62], (0.2 + bucket * 0.1) * Math.min(1, red * 1.15));
      c.beginPath();
      for (let i = bucket; i < N; i += 3) {
        const a = (i / N) * TAU + rng.float(-0.012, 0.012);
        const r0 = R + u * rng.float(0, 0.15);
        const r1 = R + u * rng.float(0.7, 2.5);
        const sway = rng.float(-0.03, 0.03);
        c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        c.quadraticCurveTo(Math.cos(a + sway) * (r0 + r1) / 2, Math.sin(a + sway) * (r0 + r1) / 2, Math.cos(a + sway * 0.4) * r1, Math.sin(a + sway * 0.4) * r1);
        if (rng.chance(0.25)) {
          const rm = r0 + (r1 - r0) * 0.55;
          c.moveTo(Math.cos(a + sway * 0.8) * rm, Math.sin(a + sway * 0.8) * rm);
          c.lineTo(Math.cos(a + sway + 0.035) * r1 * 0.98, Math.sin(a + sway + 0.035) * r1 * 0.98);
        }
      }
      c.stroke();
    }
  }

  if (L.pinguecula) paintPinguecula(c, L, rect, base.fork('ping'));
  if (L.chemosis > 0) paintChemosis(c, L, rect, base.fork('chem'));

  // 6 · the wet surface: a few faint elongated highlights that follow the curve of the globe
  for (const [mx, my, rot] of [[-8.6, -1.6, 1.25], [8.9, -1.2, -1.2], [-9.6, 2.2, -1.3]] as const) {
    softPaint(c, { x: (mx - 1.8) * u, y: (my - 1.8) * u, w: u * 3.6, h: u * 3.6 }, u * 0.12, (b) => {
      b.fillStyle = 'rgba(255,255,255,0.2)';
      b.beginPath();
      b.ellipse(mx * u, my * u, u * 1.5, u * 0.16, rot, 0, TAU);
      b.fill();
    });
  }
}

/** Flat, bright red blood under the conjunctiva: dense core, thinner feathery, streaky edges, a white rim at the limbus. */
function paintSubconj(c: CanvasRenderingContext2D, L: GlobeLook, rect: Rect, rng: Rng): void {
  const { u, R, nasal } = L;
  // typically temporal / inferotemporal
  const dir = (nasal > 0 ? Math.PI : 0) + rng.float(-0.25, 0.45);
  const d = R + u * 5.7;
  const x0 = Math.cos(dir) * d;
  const y0 = Math.sin(dir) * d * 0.6;
  const N = 36;
  const ph = [rng.float(0, TAU), rng.float(0, TAU), rng.float(0, TAU)];
  const jit: number[] = [];
  for (let i = 0; i < N; i++) jit.push(rng.float(-0.05, 0.05));
  const outline = (s: number): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      const k = 0.84 + 0.15 * Math.sin(a * 2 + ph[0]!) + 0.1 * Math.sin(a * 3 + ph[1]!) + 0.045 * Math.sin(a * 6 + ph[2]!) + jit[i]!;
      pts.push([x0 + Math.cos(a) * u * 4.3 * k * s, y0 + Math.sin(a) * u * 3.1 * k * s]);
    }
    return pts;
  };
  // streaks of blood tracking along the conjunctival fibres at the edge
  const streaks: [number, number, number, number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const a = rng.float(0, TAU);
    const rr = rng.float(0.82, 1.12);
    streaks.push([x0 + Math.cos(a) * u * 4.3 * rr, y0 + Math.sin(a) * u * 3.1 * rr, u * rng.float(0.35, 0.9), u * rng.float(0.06, 0.14), a + Math.PI / 2 + rng.float(-0.5, 0.5)]);
  }
  const spare = (b: CanvasRenderingContext2D) => {
    // keep a 1 mm white rim at the limbus
    b.beginPath();
    b.rect(rect.x, rect.y, rect.w, rect.h);
    b.arc(0, 0, R + u * 1.0, 0, TAU, true);
    b.clip('evenodd');
  };
  const layer = (blur: number, s: number, col: string, nStreak: number) => softPaint(c, rect, blur, (b) => {
    spare(b);
    b.fillStyle = col;
    b.beginPath();
    smoothClosedPath(b, outline(s));
    b.fill();
    for (let i = 0; i < nStreak; i++) {
      const [sx, sy, rx, ry, rot] = streaks[i]!;
      b.beginPath();
      b.ellipse(sx, sy, rx, ry, rot, 0, TAU);
      b.fill();
    }
  });
  layer(u * 0.4, 1.12, 'rgba(224,85,58,0.36)', 16);
  layer(u * 0.18, 1.0, 'rgba(210,52,42,0.66)', 0);
  layer(u * 0.08, 0.88, 'rgba(196,30,30,0.95)', 0);
  // mottled density: thicker pools, and a denser centre
  softPaint(c, rect, u * 0.1, (b) => {
    spare(b);
    b.beginPath();
    smoothClosedPath(b, outline(0.86));
    b.clip();
    for (let i = 0; i < 9; i++) {
      const a = rng.float(0, TAU);
      const rr = Math.sqrt(rng.next());
      const x = x0 + Math.cos(a) * rr * u * 3.4;
      const y = y0 + Math.sin(a) * rr * u * 2.2;
      const r = u * rng.float(0.9, 1.9);
      const dark = rng.chance(0.55);
      const m = b.createRadialGradient(x, y, 0, x, y, r);
      m.addColorStop(0, dark ? 'rgba(112,0,10,0.34)' : 'rgba(236,70,60,0.22)');
      m.addColorStop(1, dark ? 'rgba(112,0,10,0)' : 'rgba(236,70,60,0)');
      b.fillStyle = m;
      b.beginPath();
      b.arc(x, y, r, 0, TAU);
      b.fill();
    }
    const gr = b.createRadialGradient(x0, y0, 0, x0, y0, u * 4.2);
    gr.addColorStop(0, 'rgba(120,0,8,0.4)');
    gr.addColorStop(1, 'rgba(120,0,8,0)');
    b.fillStyle = gr;
    b.beginPath();
    b.arc(x0, y0, u * 4.2, 0, TAU);
    b.fill();
  });
  // a few conjunctival vessels still run over the blood
  c.fillStyle = 'rgba(132,8,18,0.5)';
  for (let i = 0; i < 4; i++) {
    const y = y0 + rng.float(-1.6, 1.6) * u;
    const pts: Pt[] = [];
    for (let j = 0; j < 7; j++) pts.push([x0 + (j / 6 - 0.5) * u * rng.float(4.5, 5.5), y + Math.sin(j * 1.1 + i) * u * 0.25 + rng.float(-0.12, 0.12) * u]);
    c.beginPath();
    taper(c, pts, u * rng.float(0.06, 0.1), u * 0.03);
    c.fill();
  }
}

/** Yellow-tan, slightly raised interpalpebral deposit next to (never across) the nasal limbus. */
function paintPinguecula(c: CanvasRenderingContext2D, L: GlobeLook, rect: Rect, rng: Rng): void {
  const { u, R, nasal } = L;
  const x = nasal * (R + u * 1.7);
  const y = u * 0.2;
  // triangular-oval: blunt base toward the limbus, tapering toward the canthus
  const pts: Pt[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const away = Math.cos(a) * nasal; // +1 pointing away from the cornea
    const k = (1 + 0.2 * away) * (1 + rng.float(-0.12, 0.12)) * (1 - 0.18 * Math.abs(Math.sin(a)) * Math.max(0, away));
    pts.push([x + Math.cos(a) * u * 1.4 * k, y + Math.sin(a) * u * 0.95 * k]);
  }
  softPaint(c, rect, u * 0.22, (b) => {
    b.beginPath();
    smoothClosedPath(b, pts.map(([px, py]) => [px + u * 0.05, py + u * 0.1] as Pt));
    b.fillStyle = 'rgba(150,118,80,0.16)';
    b.fill();
    b.beginPath();
    smoothClosedPath(b, pts);
    const gr = b.createRadialGradient(x - u * 0.2, y - u * 0.2, 0, x, y, u * 1.7);
    gr.addColorStop(0, 'rgba(228,206,160,0.8)');
    gr.addColorStop(0.75, 'rgba(234,216,180,0.75)');
    gr.addColorStop(1, 'rgba(239,226,198,0.5)');
    b.fillStyle = gr;
    b.fill();
    // faintly lobulated surface
    b.fillStyle = 'rgba(246,236,206,0.3)';
    for (let i = 0; i < 6; i++) {
      b.beginPath();
      b.arc(x + rng.float(-0.8, 0.8) * u, y + rng.float(-0.5, 0.5) * u, u * rng.float(0.15, 0.3), 0, TAU);
      b.fill();
    }
  });
  softPaint(c, rect, u * 0.1, (b) => {
    b.fillStyle = 'rgba(255,255,255,0.3)';
    b.beginPath();
    b.ellipse(x - u * 0.3, y - u * 0.35, u * 0.34, u * 0.13, -0.4, 0, TAU);
    b.fill();
  });
  // fine vessels skirting it on their way to the limbus
  c.fillStyle = 'rgba(190,60,60,0.5)';
  for (const side of [-1, 1, 1] as const) {
    const off = u * rng.float(1.0, 1.35) * side;
    const v: Pt[] = [];
    for (let j = 0; j <= 8; j++) {
      const q = j / 8;
      v.push([x + nasal * u * (2.6 - q * 3.6), y + off * Math.sin(Math.PI * (0.15 + q * 0.8)) + rng.float(-0.06, 0.06) * u]);
    }
    c.beginPath();
    taper(c, v, u * 0.06, u * 0.025);
    c.fill();
  }
}

/** Chemosis: the conjunctiva lifted by fluid into glassy, translucent, boggy swellings; vessels beneath lose contrast. */
function paintChemosis(c: CanvasRenderingContext2D, L: GlobeLook, rect: Rect, rng: Rng): void {
  const { u, R } = L;
  const a = Math.min(1, L.chemosis);
  const veil = c.createRadialGradient(0, 0, R + u * 0.4, 0, 0, u * 14);
  veil.addColorStop(0, 'rgba(238,208,184,0)');
  veil.addColorStop(0.08, rgba([238, 208, 184], 0.46 * a));
  veil.addColorStop(1, rgba([234, 196, 176], 0.56 * a));
  c.fillStyle = veil;
  c.fillRect(rect.x, rect.y, rect.w, rect.h);
  // the swollen conjunctiva overhangs the limbus: the cornea sits in a shallow moat
  softPaint(c, rect, u * 0.15, (b) => {
    b.strokeStyle = rgba([120, 84, 78], 0.26 * a);
    b.lineWidth = u * 0.45;
    b.beginPath();
    b.arc(0, 0, R + u * 0.4, 0, TAU);
    b.stroke();
    b.strokeStyle = rgba([255, 250, 242], 0.3 * a);
    b.lineWidth = u * 0.5;
    b.beginPath();
    b.arc(0, 0, R + u * 1.0, 0, TAU);
    b.stroke();
  });
  // ballooned pillows of fluid: lit on top, shaded underneath
  softPaint(c, rect, u * 0.3, (b) => {
    for (let i = 0; i < 9; i++) {
      const th = rng.pick([0.1, -0.15, Math.PI + 0.1, Math.PI - 0.15, Math.PI * 0.5, 0.45, Math.PI - 0.45, -0.4, Math.PI + 0.4]) + rng.float(-0.12, 0.12);
      const d = R + u * rng.float(2.2, 6.5);
      const x = Math.cos(th) * d;
      const y = Math.sin(th) * d * 0.8;
      const rx = u * rng.float(1.6, 3.0);
      const ry = rx * rng.float(0.55, 0.8);
      b.fillStyle = rgba([156, 92, 86], 0.3 * a);
      b.beginPath();
      b.ellipse(x + u * 0.15, y + ry * 0.5, rx, ry * 0.8, 0, 0, TAU);
      b.fill();
      const pg = b.createRadialGradient(x - rx * 0.25, y - ry * 0.35, 0, x, y, rx);
      pg.addColorStop(0, rgba([255, 252, 244], 0.62 * a));
      pg.addColorStop(0.6, rgba([250, 236, 218], 0.34 * a));
      pg.addColorStop(1, rgba([244, 226, 208], 0.05 * a));
      b.fillStyle = pg;
      b.beginPath();
      b.ellipse(x, y, rx, ry, 0, 0, TAU);
      b.fill();
    }
  });
  // glistening wet highlights on the pillows
  softPaint(c, rect, u * 0.08, (b) => {
    b.lineCap = 'round';
    b.strokeStyle = rgba([255, 255, 255], 0.75 * a);
    for (let i = 0; i < 9; i++) {
      const th = rng.pick([0.05, -0.2, Math.PI + 0.05, Math.PI - 0.2, 0.4, Math.PI - 0.4, Math.PI * 0.5]) + rng.float(-0.15, 0.15);
      const d = R + u * rng.float(1.8, 6);
      const sweep = rng.float(0.05, 0.14);
      b.lineWidth = u * rng.float(0.12, 0.26);
      b.beginPath();
      b.ellipse(0, 0, d, d * 0.8, 0, th - sweep, th + sweep);
      b.stroke();
    }
  });
}

function fissureBounds(g: EyeGeometry): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const pts of [g.upper, g.lower]) {
    for (const [x, y] of pts) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Sclera, conjunctival vessels and everything else fixed to the globe (call inside the fissure clip). */
export function drawGlobe(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const u = g.pxmm;
  const L: GlobeLook = {
    u, R: g.irisR, nasal: g.nasal, seed: s.irisSeed,
    red: Math.round(Math.max(0, Math.min(1, s.redness)) * 50) / 50,
    pattern: s.rednessPattern, sector: s.rednessSector ?? 'temporal',
    sch: !!s.subconjHemorrhage, pinguecula: !!s.pinguecula,
    chemosis: Math.round(Math.max(0, Math.min(1, s.chemosis ?? 0)) * 20) / 20,
  };
  const key = ['globe', u.toFixed(3), L.nasal, L.seed, L.red, L.pattern, L.pattern === 'sectoral' ? L.sector : '', L.sch ? 1 : 0, L.pinguecula ? 1 : 0, L.chemosis].join('|');
  // the part of the globe picture the fissure shows, in globe coordinates
  const f = fissureBounds(g);
  const pad = u * 0.6;
  const need: Rect = {
    x: (f.x - pad - g.ix) / g.foreX, y: (f.y - pad - g.iy) / g.foreY,
    w: (f.w + pad * 2) / g.foreX, h: (f.h + pad * 2) / g.foreY,
  };
  ctx.save();
  ctx.translate(g.ix, g.iy);
  // near the primary position the foreshortening is under 0.05 %: skip it so the layer can be
  // copied pixel for pixel while the eye makes its micro-movements
  const straight = Math.abs(g.foreX - 1) < 5e-4 && Math.abs(g.foreY - 1) < 5e-4;
  if (!straight) ctx.scale(g.foreX, g.foreY);
  drawLayer(ctx, key, need, (c, painted) => paintGlobe(c, L, painted), { cover: u * 2.6, snap: straight });
  ctx.restore();
}

/** Caruncle and plica semilunaris in the medial canthus (fixed to the orbit, not the globe). */
export function drawCaruncle(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const u = g.pxmm;
  const n = g.nasal;
  const red = Math.round(Math.max(0, Math.min(1, s.redness)) * 10) / 10;
  const rect: Rect = { x: n > 0 ? -u * 5.6 : -u * 0.9, y: -u * 3.2, w: u * 6.5, h: u * 6.4 };
  ctx.save();
  ctx.translate(g.medialCanthus[0], g.medialCanthus[1]);
  drawLayer(ctx, ['caruncle', u.toFixed(3), n, red, s.irisSeed % 16].join('|'), rect, (c) => {
    const rng = createRng(((s.irisSeed % 16) * 131) ^ 0xca2);
    const X = (mm: number) => -n * mm * u; // mm lateral to the canthus → x
    // plica semilunaris: a translucent pink crescent fold, concave toward the cornea
    const fold = (shift: number): Pt[] => {
      const pts: Pt[] = [];
      for (let i = 0; i <= 10; i++) {
        const q = i / 5 - 1;
        pts.push([X(3.05 + 0.55 * q * q + shift), q * u * 2.3 + u * 0.1]);
      }
      return pts;
    };
    softStroke(c, fold(0), u * 1.1, [222 + red * 6, 150 - red * 34, 146 - red * 34], 0.26 + red * 0.2);
    softStroke(c, fold(0.42), u * 0.4, [168, 100, 100], 0.14);
    softStroke(c, fold(-0.2), u * 0.3, [255, 238, 232], 0.14);
    // caruncle: a lobulated fleshy mound
    const cxm = 1.3;
    const cym = -0.05;
    const hi: RGB = [228 + red * 6, 182 - red * 56, 172 - red * 56];
    const lo: RGB = [212 + red * 6, 152 - red * 58, 144 - red * 54];
    softPaint(c, rect, u * 0.1, (b) => {
      const gr = b.createRadialGradient(X(cxm) - u * 0.3, (cym - 0.4) * u, 0, X(cxm), cym * u, u * 1.6);
      gr.addColorStop(0, rgba(hi, 0.9));
      gr.addColorStop(1, rgba(lo, 0.85));
      b.fillStyle = gr;
      b.beginPath();
      b.ellipse(X(cxm), cym * u, u * 1.1, u * 0.85, 0, 0, TAU);
      b.fill();
      for (let i = 0; i < 8; i++) {
        const a = rng.float(0, TAU);
        const d = rng.float(0.35, 0.95);
        b.beginPath();
        b.ellipse(X(cxm) + Math.cos(a) * d * u * 0.95, cym * u + Math.sin(a) * d * u * 0.75, u * rng.float(0.32, 0.5), u * rng.float(0.28, 0.42), rng.float(0, 3), 0, TAU);
        b.fill();
      }
    });
    // lobules: paler tops, darker clefts
    for (let i = 0; i < 7; i++) {
      const a = rng.float(0, TAU);
      const d = rng.float(0.1, 0.8);
      const lx = X(cxm) + Math.cos(a) * d * u * 0.9;
      const ly = cym * u + Math.sin(a) * d * u * 0.7;
      const r = u * rng.float(0.3, 0.48);
      const lg = c.createRadialGradient(lx - r * 0.25, ly - r * 0.3, 0, lx, ly, r);
      lg.addColorStop(0, rgba([236, 196, 182], 0.4));
      lg.addColorStop(0.7, rgba(hi, 0.14));
      lg.addColorStop(1, rgba([160, 90, 88], 0.14));
      c.fillStyle = lg;
      c.beginPath();
      c.arc(lx, ly, r, 0, TAU);
      c.fill();
    }
    // wet glints
    c.fillStyle = 'rgba(255,255,255,0.38)';
    c.beginPath();
    c.ellipse(X(cxm) - u * 0.25, (cym - 0.42) * u, u * 0.16, u * 0.07, -0.3, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.beginPath();
    c.arc(X(cxm + 0.5), (cym + 0.3) * u, u * 0.06, 0, TAU);
    c.fill();
    // a few fine pale hairs
    c.strokeStyle = 'rgba(240,225,210,0.6)';
    c.lineWidth = Math.max(0.5, u * 0.03);
    c.lineCap = 'round';
    c.beginPath();
    for (let i = 0; i < 5; i++) {
      const hx = X(cxm + rng.float(-0.7, 0.7));
      const hy = (cym + rng.float(-0.5, 0.4)) * u;
      c.moveTo(hx, hy);
      c.quadraticCurveTo(hx - n * u * 0.2, hy - u * 0.3, hx - n * u * rng.float(0.3, 0.55), hy - u * rng.float(0.2, 0.5));
    }
    c.stroke();
  }, { snap: true });
  ctx.restore();
}

/**
 * Chemosis bulging over the lower lid margin as a glassy fluid fold, to either side of the cornea
 * (per frame, inside the fissure clip). `cornea` = [cx, cy, rx, ry] is left clear.
 */
export function drawChemosisFold(ctx: CanvasRenderingContext2D, lower: ReadonlyArray<readonly [number, number]>, pxmm: number, amount: number, cornea: readonly [number, number, number, number]): void {
  const a = Math.min(1, amount);
  if (a <= 0.02 || lower.length < 12) return;
  const pts = lower.slice(2, -2);
  const n = pts.length;
  const height = (i: number) => pxmm * (0.6 + 1.5 * a) * (0.5 + 0.5 * Math.sin((i / (n - 1)) * Math.PI)) * (1 + 0.22 * Math.sin(i * 1.7));
  const top = pts.map(([x, y], i) => [x, y - height(i)] as Pt);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cornea[0] - pxmm * 40, cornea[1] - pxmm * 30, pxmm * 80, pxmm * 60);
  ctx.ellipse(cornea[0], cornea[1], cornea[2] + pxmm * 0.35, cornea[3] + pxmm * 0.35, 0, 0, TAU, true);
  ctx.clip('evenodd');
  softPaint(ctx, { x: pts[0]![0] - pxmm * 16, y: cornea[1] - pxmm * 2, w: pxmm * 48, h: pxmm * 14 }, pxmm * 0.1, (b) => {
    b.lineCap = 'round';
    b.beginPath();
    smoothOpenPath(b, pts);
    smoothOpenPath(b, [...top].reverse(), false);
    b.closePath();
    b.fillStyle = rgba([242, 216, 194], 0.28 + 0.5 * a);
    b.fill();
    // shadow where the fold rests on the lid, light along its crest
    softStroke(b, pts.map(([x, y]) => [x, y - pxmm * 0.1] as Pt), pxmm * 0.7, [120, 66, 62], 0.4 * a, 2);
    softStroke(b, top.map(([x, y]) => [x, y + pxmm * 0.38] as Pt), pxmm * 0.7, [255, 254, 250], 0.8 * a, 2);
    softStroke(b, top.map(([x, y]) => [x, y - pxmm * 0.12] as Pt), pxmm * 0.4, [130, 84, 78], 0.34 * a, 2);
  }, 1, 'source-over', 'low');
  ctx.restore();
}

/**
 * Pterygium: a fleshy fibrovascular wing from the nasal conjunctiva across the limbus toward the
 * pupil — salmon-pink vascular body, flat grey-white head with a fuzzy leading edge and an iron
 * line ahead of it. Drawn after the iris, in screen coordinates, through a cached layer.
 */
export function drawPterygium(ctx: CanvasRenderingContext2D, g: EyeGeometry, seed: number): void {
  const u = g.pxmm;
  const R = g.irisR;
  const nasal = g.nasal;
  const apexX = nasal * (R - u * 2.2);
  const apexY = u * 0.1;
  const limbX = nasal * R;
  const baseX = nasal * (R + u * 9);
  const x0 = Math.min(apexX - nasal * u * 2.2, baseX + nasal * u * 0.4);
  const x1 = Math.max(apexX - nasal * u * 2.2, baseX + nasal * u * 0.4);
  const rect: Rect = { x: x0, y: -u * 4.6, w: x1 - x0, h: u * 9.2 };
  ctx.save();
  ctx.translate(g.ix, g.iy);
  const straight = Math.abs(g.foreX - 1) < 5e-4 && Math.abs(g.foreY - 1) < 5e-4;
  if (!straight) ctx.scale(g.foreX, g.foreY);
  drawLayer(ctx, ['pterygium', u.toFixed(3), nasal, seed].join('|'), rect, (c) => {
    const rng = createRng(seed ^ 0x9e7);
    const body: Pt[] = [
      [apexX - nasal * u * 0.2, apexY],
      [apexX + nasal * u * 0.6, apexY - u * 0.85],
      [limbX + nasal * u * 0.3, -u * 1.6],
      [limbX + nasal * u * 4, -u * 2.6],
      [baseX, -u * 3.4],
      [baseX, u * 3.6],
      [limbX + nasal * u * 4, u * 2.8],
      [limbX + nasal * u * 0.3, u * 1.7],
      [apexX + nasal * u * 0.6, apexY + u * 0.9],
    ];
    // raised: a soft shadow, then the translucent body
    softPaint(c, rect, u * 0.22, (b) => {
      b.fillStyle = 'rgba(120,60,52,0.2)';
      b.beginPath();
      smoothClosedPath(b, body.map(([x, y]) => [x, y + u * 0.18] as Pt));
      b.fill();
    });
    softPaint(c, rect, u * 0.09, (b) => {
      const gr = b.createLinearGradient(apexX, 0, baseX, 0);
      gr.addColorStop(0, 'rgba(212,207,202,0.72)');
      gr.addColorStop(0.2, 'rgba(224,188,174,0.68)');
      gr.addColorStop(0.5, 'rgba(226,160,140,0.64)');
      gr.addColorStop(1, 'rgba(225,150,130,0.6)');
      b.fillStyle = gr;
      b.beginPath();
      smoothClosedPath(b, body);
      b.fill();
    });
    // converging, tortuous vessels that end at staggered points short of the head
    c.save();
    c.beginPath();
    smoothClosedPath(c, body);
    c.clip();
    const halfW = (q: number) => u * (3.3 - 2.65 * q); // q: 0 base → 1 head
    for (let i = 0; i < 20; i++) {
      const f = rng.float(-0.92, 0.92);
      const qEnd = rng.float(0.55, 0.95);
      const freq = rng.float(7, 16);
      const ph = rng.float(0, TAU);
      const amp = u * rng.float(0.1, 0.28);
      const pts: Pt[] = [];
      let wob = 0;
      for (let j = 0; j <= 18; j++) {
        const q = (j / 18) * qEnd;
        wob = wob * 0.7 + rng.float(-0.08, 0.08) * u;
        pts.push([baseX + (apexX + nasal * u * 0.8 - baseX) * q, f * halfW(q) + Math.sin(q * freq + ph) * amp * (1 - q * 0.5) + wob]);
      }
      c.fillStyle = rgba([rng.int(170, 196), rng.int(42, 66), rng.int(48, 68)], rng.float(0.5, 0.8));
      c.beginPath();
      taper(c, pts, u * rng.float(0.1, 0.17), u * 0.03);
      c.fill();
      if (rng.chance(0.5)) {
        const k = rng.int(6, 12);
        const [bx, by] = pts[k]!;
        const br: Pt[] = [[bx, by]];
        const side = rng.chance(0.5) ? 1 : -1;
        for (let j = 1; j <= 5; j++) br.push([bx - nasal * u * 0.35 * j, by + side * u * (0.12 * j + rng.float(-0.05, 0.05))]);
        c.beginPath();
        taper(c, br, u * 0.07, u * 0.025);
        c.fill();
      }
    }
    // whitish fibrous streaks
    c.strokeStyle = 'rgba(255,246,240,0.16)';
    c.lineWidth = u * 0.22;
    c.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const y0 = rng.float(-2, 2) * u;
      c.beginPath();
      c.moveTo(baseX, y0);
      c.quadraticCurveTo(limbX + nasal * u * 2, y0 * 0.5 + apexY * 0.5, apexX + nasal * u * 1.2, apexY + y0 * 0.2);
      c.stroke();
    }
    c.restore();
    // flat grey-white head with a fuzzy leading edge
    softPaint(c, rect, u * 0.2, (b) => {
      b.fillStyle = 'rgba(212,208,204,0.62)';
      b.beginPath();
      b.ellipse(apexX + nasal * u * 0.25, apexY, u * 0.85, u * 0.95, 0, 0, TAU);
      b.fill();
    });
    c.fillStyle = 'rgba(236,236,234,0.5)';
    c.beginPath();
    for (let i = 0; i < 4; i++) {
      const fx = apexX - nasal * u * rng.float(0.3, 0.9);
      const fy = apexY + rng.float(-0.6, 0.6) * u;
      c.moveTo(fx + u * 0.08, fy);
      c.arc(fx, fy, u * 0.08, 0, TAU);
    }
    c.fill();
    // Stocker line (iron) just ahead of the head
    c.strokeStyle = 'rgba(150,104,58,0.42)';
    c.lineWidth = Math.max(0.6, u * 0.09);
    c.beginPath();
    c.arc(apexX + nasal * u * 0.9, apexY, u * 1.45, nasal > 0 ? Math.PI * 0.72 : -Math.PI * 0.28, nasal > 0 ? Math.PI * 1.28 : Math.PI * 0.28);
    c.stroke();
  }, { snap: straight });
  ctx.restore();
}
