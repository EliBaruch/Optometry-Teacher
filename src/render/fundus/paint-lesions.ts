/**
 * Lesion painters. Each draws one LesionInst in WORLD coordinates (the caller
 * has applied the world→canvas transform; S = px per world unit, for
 * resolution-aware details). Sizes come from the layout (mm → world).
 *
 * Depth (see DEEP): blood in the outer plexiform layer (dots/blots,
 * microaneurysms), exudate, drusen, RPE/choroid lesions, IRMA and ischaemic
 * whitening paint UNDER the retinal vessels; nerve-fibre-layer lesions (flames,
 * cotton-wool spots), new vessels, pre-retinal blood and membranes paint OVER them.
 *
 * Blood is painted with `multiply`, so it stays a darker, redder version of
 * whatever fundus colour lies beneath (bright red at the pole, near-black in a
 * dark periphery, red on white ischaemic retina) — robust to the base palette.
 * Every shape is a vector path or gradient (no filters), so it stays crisp from
 * 1× to the 7.5× disc view.
 */
import { createRng, type LesionType, type Rng } from '@core';
import { rgba, smoothClosedPath, type RGB } from '../eye/color';
import { occlusionTerritory, rapheSide, type FundusLayout, type LesionInst } from './layout';
import { U } from './types';

const TAU = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

function blob(rng: Rng, x: number, y: number, r: number, n = 12, jit = 0.25, sy = 1, rot = 0): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const k = 1 + rng.float(-jit, jit);
    const lx = Math.cos(a) * r * k;
    const ly = Math.sin(a) * r * k * sy;
    pts.push([x + lx * Math.cos(rot) - ly * Math.sin(rot), y + lx * Math.sin(rot) + ly * Math.cos(rot)]);
  }
  return pts;
}

function softDot(ctx: Ctx, x: number, y: number, r: number, inner: string, outer: string, hard = 0.6): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner);
  g.addColorStop(hard, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

const minPx = (S: number, px: number) => px / S;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Run `fn` with a composite mode, restoring source-over afterwards. */
function withMode(ctx: Ctx, mode: GlobalCompositeOperation, fn: () => void): void {
  ctx.globalCompositeOperation = mode;
  fn();
  ctx.globalCompositeOperation = 'source-over';
}

// Blood colours, used in `multiply` (they darken and redden the fundus beneath).
const BLOOD_FLAME: RGB = [196, 70, 52];
const BLOOD_DEEP: RGB = [178, 62, 48];
const BLOOD_DARK: RGB = [150, 40, 32];

/**
 * Nerve-fibre direction at (x,y), as an image angle pointing toward the disc:
 * radial around the disc and nasally; temporally the fibres arc around the
 * fovea above and below it (but the papillomacular bundle runs straight).
 */
export function nflDir(L: FundusLayout, x: number, y: number): number {
  const { disc, fovea, nasal } = L.a;
  const dx = disc.x - x;
  const dy = disc.y - y;
  const dd = Math.hypot(dx, dy) || 1;
  let ux = dx / dd;
  let uy = dy / dd;
  if ((x - disc.x) * nasal < -1.0 * U) {
    const fx = x - fovea.x;
    const fy = y - fovea.y;
    const df = Math.hypot(fx, fy) || 1;
    let tx = -fy / df;
    let ty = fx / df;
    if (tx * ux + ty * uy < 0) { tx = -tx; ty = -ty; }
    const ax = fovea.x - disc.x;
    const ay = fovea.y - disc.y;
    const sinA = Math.abs((fx * ay - fy * ax) / (df * (Math.hypot(ax, ay) || 1)));
    const w = sinA * Math.exp(-(((df / U) / 5.5) ** 2)) * smoothstep(1.0, 2.8, dd / U);
    ux = ux * (1 - w) + tx * w;
    uy = uy * (1 - w) + ty * w;
  }
  return Math.atan2(uy, ux);
}

// ── haemorrhages ─────────────────────────────────────────────────────────────

function microaneurysm(ctx: Ctx, l: LesionInst, S: number): void {
  const r = Math.max(l.r, minPx(S, 1.1));
  withMode(ctx, 'multiply', () => softDot(ctx, l.x, l.y, r * 1.3, rgba(BLOOD_DARK, 0.97), rgba(BLOOD_DARK, 0), 0.62));
}

function dotBlot(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const r = Math.max(l.r, minPx(S, 1.5));
  withMode(ctx, 'multiply', () => {
    if (l.r < 0.09 * U) {
      // dot: small, round, slightly soft
      softDot(ctx, l.x, l.y, r * 1.2, rgba(BLOOD_DEEP, 0.95), rgba(BLOOD_DEEP, 0), 0.5);
      return;
    }
    // blot: irregular, soft-edged, sometimes lobulated (blood confined by the outer plexiform layer)
    softDot(ctx, l.x, l.y, r * 1.4, rgba(BLOOD_DEEP, 0.4), rgba(BLOOD_DEEP, 0), 0.3);
    const lobes = rng.int(1, 3);
    for (let i = 0; i < lobes; i++) {
      const rr = r * (i === 0 ? 1 : rng.float(0.45, 0.7));
      const a = rng.float(0, TAU);
      const ox = i === 0 ? 0 : Math.cos(a) * r * 0.6;
      const oy = i === 0 ? 0 : Math.sin(a) * r * 0.6;
      const cx = l.x + ox;
      const cy = l.y + oy;
      ctx.beginPath();
      smoothClosedPath(ctx, blob(rng, cx, cy, rr, 12, 0.3, rng.float(0.75, 1), rng.float(0, TAU)));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr * 1.3);
      g.addColorStop(0, rgba(BLOOD_DARK, 0.9));
      g.addColorStop(0.55, rgba(BLOOD_DEEP, 0.8));
      g.addColorStop(1, rgba(BLOOD_DEEP, 0));
      ctx.fillStyle = g;
      ctx.fill();
    }
  });
}

/**
 * A nerve-fibre-layer haemorrhage: 3–6 thin parallel streaks along the fibres,
 * each feathered (alpha → 0) at both ends; no outline.
 */
function streaks(ctx: Ctx, rng: Rng, x: number, y: number, ang: number, L: number, W: number, col: RGB, alpha: number, S: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  withMode(ctx, 'multiply', () => {
    // faint wash binding the streaks together
    const wash = ctx.createLinearGradient(-L, 0, L, 0);
    wash.addColorStop(0, rgba(col, 0));
    wash.addColorStop(0.3, rgba(col, 0.55 * alpha));
    wash.addColorStop(0.7, rgba(col, 0.45 * alpha));
    wash.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.ellipse(0, 0, L, W * 0.75, 0, 0, TAU);
    ctx.fill();
    const n = rng.int(4, 6);
    for (let i = 0; i < n; i++) {
      const oy = ((i + 0.5) / n - 0.5) * W * 1.1 + rng.float(-0.1, 0.1) * W;
      const taper = 1 - Math.abs(oy) / (W * 0.85);
      const len = L * Math.max(0.4, taper) * rng.float(0.75, 1.05);
      const ox = rng.float(-0.15, 0.15) * L;
      const w = Math.max(W * rng.float(0.3, 0.5), minPx(S, 0.5));
      const bend = rng.float(-0.2, 0.2) * W;
      const g = ctx.createLinearGradient(ox - len, 0, ox + len, 0);
      g.addColorStop(0, rgba(col, 0));
      g.addColorStop(rng.float(0.2, 0.35), rgba(col, 0.7 * alpha));
      g.addColorStop(rng.float(0.55, 0.7), rgba(col, 0.8 * alpha));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(ox - len, oy);
      ctx.quadraticCurveTo(ox, oy - w + bend, ox + len, oy + bend * 0.5);
      ctx.quadraticCurveTo(ox, oy + w + bend, ox - len, oy);
      ctx.fill();
    }
  });
  ctx.restore();
}

function flame(ctx: Ctx, l: LesionInst, L: FundusLayout, S: number): void {
  const rng = createRng(l.seed);
  // the disc-margin splinters run radially; elsewhere they follow the arcuate fibre field
  const ang = l.variant === 'peripapillary' ? l.a : nflDir(L, l.x, l.y);
  streaks(ctx, rng, l.x, l.y, ang, l.r, l.r * 0.34, BLOOD_FLAME, 0.95, S);
  if (l.variant === 'crvo') {
    // "blood and thunder": every site is a sheaf of splinters, not a single one
    const extra = rng.int(2, 4);
    for (let i = 0; i < extra; i++) {
      const along = rng.float(-1.2, 1.2) * l.r;
      const across = rng.float(-0.6, 0.6) * l.r;
      const x = l.x + Math.cos(ang) * along - Math.sin(ang) * across;
      const y = l.y + Math.sin(ang) * along + Math.cos(ang) * across;
      const r = l.r * rng.float(0.5, 0.9);
      streaks(ctx, rng, x, y, nflDir(L, x, y), r, r * 0.3, BLOOD_FLAME, 0.85, S);
    }
  }
}

function discHeme(ctx: Ctx, l: LesionInst, S: number): void {
  // Drance haemorrhage: a dark splinter crossing the disc margin radially, feathered at both ends
  const rng = createRng(l.seed);
  streaks(ctx, rng, l.x, l.y, l.a, l.r, l.r * 0.24, [150, 40, 30], 1, S);
}

/** Boat-shaped pre-retinal (subhyaloid) haemorrhage: flat fluid level above, rounded below. */
function preretinal(ctx: Ctx, l: LesionInst): void {
  const rng = createRng(l.seed);
  const r = l.r;
  const w = r * rng.float(1.1, 1.3);
  const k = 0.3; // fluid level at 30 % of the height above the centre
  const level = l.y - r * k;
  const half = w * Math.sqrt(1 - k * k);
  const t0 = Math.asin(k);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(l.x - half, level);
  // a very slightly wavy fluid level
  for (let i = 1; i < 8; i++) ctx.lineTo(l.x - half + (2 * half * i) / 8, level + rng.float(-0.015, 0.015) * r);
  ctx.lineTo(l.x + half, level);
  ctx.ellipse(l.x, l.y, w, r, 0, -t0, Math.PI + t0);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, level, 0, l.y + r);
  g.addColorStop(0, 'rgba(206,128,92,0.7)'); // pale plasma band above the settled cells
  g.addColorStop(0.09, 'rgba(196,92,62,0.85)');
  g.addColorStop(0.14, 'rgba(176,30,20,0.96)');
  g.addColorStop(0.65, 'rgba(160,24,18,0.97)');
  g.addColorStop(1, 'rgba(122,14,12,0.98)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();
  // glossy reflex on the posterior hyaloid face
  ctx.strokeStyle = 'rgba(255,225,205,0.18)';
  ctx.lineWidth = 0.035 * U;
  ctx.beginPath();
  ctx.ellipse(l.x, l.y, w * 0.86, r * 0.86, 0, Math.PI * 0.12, Math.PI * 0.45);
  ctx.stroke();
  ctx.restore();
}

function subretinalHeme(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const pts = blob(rng, l.x, l.y, l.r, 16, 0.24, 0.85);
  withMode(ctx, 'multiply', () => {
    // ill-defined, feathered spread
    softDot(ctx, l.x, l.y, l.r * 1.35, rgba(BLOOD_DEEP, 0.55), rgba(BLOOD_DEEP, 0), 0.45);
    ctx.beginPath();
    smoothClosedPath(ctx, pts);
    const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r * 1.25);
    g.addColorStop(0, rgba(BLOOD_DARK, 0.92));
    g.addColorStop(0.55, rgba(BLOOD_DARK, 0.78));
    g.addColorStop(0.9, rgba(BLOOD_DEEP, 0.12));
    g.addColorStop(1, rgba(BLOOD_DEEP, 0));
    ctx.fillStyle = g;
    ctx.fill();
    // mottled density
    for (let i = 0; i < 8; i++) {
      const a = rng.float(0, TAU);
      const d = Math.sqrt(rng.next()) * l.r * 0.8;
      softDot(ctx, l.x + Math.cos(a) * d, l.y + Math.sin(a) * d * 0.85, l.r * rng.float(0.15, 0.35), rgba(BLOOD_DARK, rng.float(0.2, 0.45)), rgba(BLOOD_DARK, 0), 0.2);
    }
  });
  ctx.beginPath();
  smoothClosedPath(ctx, blob(rng, l.x, l.y, l.r * 0.82, 14, 0.18, 0.85));
  const body = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r * 0.95);
  body.addColorStop(0, 'rgba(104,20,16,0.82)');
  body.addColorStop(0.7, 'rgba(112,24,18,0.62)');
  body.addColorStop(1, 'rgba(120,28,20,0)');
  ctx.fillStyle = body;
  ctx.fill();
  // grey-green choroidal neovascular membrane, blurred, with a rim of exudate
  const cx = l.x + rng.float(-0.15, 0.15) * l.r;
  const cy = l.y + rng.float(-0.15, 0.15) * l.r;
  softDot(ctx, cx, cy, l.r * 0.5, 'rgba(110,120,90,0.5)', 'rgba(110,120,90,0)', 0.3);
  const a0 = rng.float(0, TAU);
  for (let i = 0; i < 14; i++) {
    const a = a0 + rng.float(0, TAU * 0.7);
    const d = l.r * rng.float(1.02, 1.22);
    clump(ctx, rng, l.x + Math.cos(a) * d, l.y + Math.sin(a) * d * 0.85, rng.float(0.03, 0.06) * U, S);
  }
}

// ── exudates, drusen, cotton-wool ───────────────────────────────────────────

const EXUDATE: RGB = [242, 208, 118];

/** A waxy, sharp-edged hard-exudate clump: 2–5 merged irregular blobs, no highlight, no halo. */
function clump(ctx: Ctx, rng: Rng, x: number, y: number, r: number, S: number, elong = 1, rot = 0): void {
  r = Math.max(r, minPx(S, 0.8));
  const k = rng.int(2, 5);
  ctx.fillStyle = rgba(EXUDATE, 0.95);
  for (let i = 0; i < k; i++) {
    const ox = rng.float(-0.55, 0.55) * r * elong;
    const oy = rng.float(-0.45, 0.45) * r;
    const bx = x + ox * Math.cos(rot) - oy * Math.sin(rot);
    const by = y + ox * Math.sin(rot) + oy * Math.cos(rot);
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, bx, by, r * rng.float(0.35, 0.65) * (elong > 1 ? 1.4 : 1), 8, 0.3, 1 / elong, rot));
    ctx.fill();
  }
  // a slightly paler waxy centre (not a specular highlight)
  ctx.fillStyle = 'rgba(252,230,160,0.45)';
  ctx.beginPath();
  smoothClosedPath(ctx, blob(rng, x, y, r * 0.3, 7, 0.3, 1 / elong, rot));
  ctx.fill();
}

function hardExudate(ctx: Ctx, l: LesionInst, L: FundusLayout, S: number): void {
  const rng = createRng(l.seed);
  if (l.variant === 'star') {
    // macular star: radial streaks in Henle's layer, fuller nasally, sparing the very centre
    const nasal = L.a.nasal;
    for (let i = 0; i < 46; i++) {
      let ang = rng.float(-Math.PI / 2, Math.PI / 2); // nasal half-plane before flipping
      const temporal = rng.chance(0.22);
      if (temporal) ang += Math.PI; // ~1/5 temporal, and shorter
      ang = nasal > 0 ? ang : Math.PI - ang;
      const r0 = rng.float(0.28, 0.6) * U;
      const len = rng.float(0.25, 0.95) * U * (temporal ? 0.55 : 1);
      const segs = rng.int(1, 3);
      for (let k = 0; k < segs; k++) {
        const rr = r0 + (len * (k + rng.float(0, 0.6))) / segs;
        clump(ctx, rng, l.x + Math.cos(ang) * rr, l.y + Math.sin(ang) * rr, rng.float(0.035, 0.065) * U, S, 3, ang);
      }
    }
    return;
  }
  if (l.variant === 'circinate') {
    // an incomplete ring of clumps around a leaking focus, with a sparse scatter
    const a0 = rng.float(0, TAU);
    const span = rng.float(0.65, 1) * TAU;
    for (let i = 0; i < 30; i++) {
      const ang = a0 + rng.float(0, span);
      const rr = l.r * rng.float(0.78, 1.0);
      clump(ctx, rng, l.x + Math.cos(ang) * rr, l.y + Math.sin(ang) * rr * 0.85, rng.float(0.03, 0.08) * U, S, rng.float(1, 1.8), ang + Math.PI / 2);
    }
    for (let i = 0; i < 6; i++) {
      const ang = rng.float(0, TAU);
      const rr = l.r * rng.float(0.2, 1.3);
      clump(ctx, rng, l.x + Math.cos(ang) * rr, l.y + Math.sin(ang) * rr, rng.float(0.02, 0.045) * U, S);
    }
    withMode(ctx, 'multiply', () => {
      for (let i = 0; i < 3; i++) softDot(ctx, l.x + rng.float(-0.2, 0.2) * U, l.y + rng.float(-0.2, 0.2) * U, Math.max(0.045 * U, minPx(S, 1)), rgba(BLOOD_DARK, 0.95), rgba(BLOOD_DARK, 0), 0.6);
    });
    return;
  }
  for (let i = 0; i < 18; i++) {
    const ang = rng.float(0, TAU);
    const rr = Math.sqrt(rng.next()) * l.r * 0.8;
    clump(ctx, rng, l.x + Math.cos(ang) * rr, l.y + Math.sin(ang) * rr, rng.float(0.03, 0.11) * U, S, rng.float(1, 1.6), rng.float(0, TAU));
  }
}

function drusen(ctx: Ctx, l: LesionInst, S: number): void {
  const big = l.type === 'drusen-large';
  const r = Math.max(l.r, minPx(S, 1));
  if (!big) {
    // small (hard) drusen: discrete yellow dots with a fairly sharp edge
    softDot(ctx, l.x, l.y, r * 1.1, 'rgba(236,200,112,0.92)', 'rgba(232,192,100,0)', 0.55);
    return;
  }
  // large (soft) drusen: dome-shaped, soft-edged, often confluent
  const rng = createRng(l.seed);
  const lobes = rng.chance(0.45) ? 2 : 1;
  for (let i = 0; i < lobes; i++) {
    const a = rng.float(0, TAU);
    const cx = l.x + (i ? Math.cos(a) * r * 0.85 : 0);
    const cy = l.y + (i ? Math.sin(a) * r * 0.85 : 0);
    const rr = r * (i ? rng.float(0.6, 0.85) : 1);
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, cx, cy, rr * 1.3, 10, 0.1));
    const g = ctx.createRadialGradient(cx - rr * 0.15, cy - rr * 0.15, 0, cx, cy, rr * 1.35);
    g.addColorStop(0, 'rgba(244,214,130,0.88)');
    g.addColorStop(0.55, 'rgba(232,192,104,0.72)');
    g.addColorStop(1, 'rgba(226,180,96,0)');
    ctx.fillStyle = g;
    ctx.fill();
  }
}

function cottonWool(ctx: Ctx, l: LesionInst, L: FundusLayout): void {
  const rng = createRng(l.seed);
  const R = l.r;
  ctx.save();
  ctx.translate(l.x, l.y);
  ctx.rotate(nflDir(L, l.x, l.y)); // fluffy patch drawn out along the nerve fibres
  ctx.save();
  ctx.scale(1, 0.7);
  // body: creamy grey-white, slightly greyer core, feathered margin (no hard path edge)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  g.addColorStop(0, 'rgba(218,212,204,0.74)');
  g.addColorStop(0.4, 'rgba(234,224,206,0.78)');
  g.addColorStop(0.75, 'rgba(234,222,202,0.4)');
  g.addColorStop(1, 'rgba(234,222,202,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  // fluffy, lumpy puffs around the edge
  for (let i = 0; i < 12; i++) {
    const t = rng.float(0, TAU);
    const d = R * rng.float(0.45, 0.75);
    softDot(ctx, Math.cos(t) * d, Math.sin(t) * d, R * rng.float(0.22, 0.4), 'rgba(238,230,214,0.3)', 'rgba(238,230,214,0)', 0.15);
  }
  ctx.restore();
  // fibrillated, feathery ends along the fibre direction
  ctx.lineCap = 'round';
  ctx.lineWidth = R * 0.05;
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1;
    const oy = rng.float(-0.4, 0.4) * R;
    ctx.strokeStyle = `rgba(240,232,216,${rng.float(0.12, 0.26).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(side * R * rng.float(0.45, 0.7), oy);
    ctx.lineTo(side * R * rng.float(1.0, 1.3), oy + rng.float(-0.08, 0.08) * R);
    ctx.stroke();
  }
  ctx.restore();
}

// ── RPE / choroid ───────────────────────────────────────────────────────────

/** Large choroidal vessels seen through atrophic RPE: flat orange-red tubes, gently curving and branching. */
function choroidRibbons(ctx: Ctx, rng: Rng, x: number, y: number, R: number): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const base = rng.float(0, TAU);
  const walk = (sx: number, sy: number, h: number, steps: number, w: number, depth: number): void => {
    const pts: Pt[] = [[sx, sy]];
    const turn = rng.float(-0.12, 0.12);
    for (let i = 0; i < steps; i++) {
      h += turn + rng.float(-0.22, 0.22);
      sx += Math.cos(h) * R * 0.2;
      sy += Math.sin(h) * R * 0.2;
      pts.push([sx, sy]);
      if (depth < 1 && i > 2 && rng.chance(0.18)) walk(sx, sy, h + (rng.chance(0.5) ? 1 : -1) * rng.float(0.5, 0.9), steps - i, w * 0.7, depth + 1);
    }
    for (const [lw, col] of [[w * 1.8, 'rgba(190,92,56,0.14)'], [w, 'rgba(204,102,62,0.4)']] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
    }
  };
  for (let i = 0; i < 4; i++) {
    const h = base + rng.float(-0.5, 0.5);
    const off = (i / 3 - 0.5) * 1.9 * R;
    walk(x - Math.cos(h) * R * 1.3 - Math.sin(h) * off, y - Math.sin(h) * R * 1.3 + Math.cos(h) * off, h, 14, rng.float(0.12, 0.24) * U, 0);
  }
}

function geographicAtrophy(ctx: Ctx, l: LesionInst, L: FundusLayout, S: number): void {
  const rng = createRng(l.seed);
  const f = L.a.fovea;
  // multifocal, scalloped parafoveal RPE loss: a horseshoe of merged round lobes sparing the foveola
  const n = Math.max(4, Math.min(8, Math.round(l.r / (0.22 * U))));
  const a0 = rng.float(0, TAU);
  const span = rng.float(0.62, 0.82) * TAU;
  const lobes: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    const ang = a0 + (span * (i + rng.float(0.3, 0.7))) / n;
    const rad = l.r * rng.float(0.3, 0.42);
    const dist = Math.max(rad + 0.3 * U, l.r * rng.float(0.5, 0.6)); // the foveola is spared
    lobes.push(blob(rng, f.x + Math.cos(ang) * dist, f.y + Math.sin(ang) * dist, rad, 18, 0.06));
  }
  const unionPath = () => {
    ctx.beginPath();
    for (const p of lobes) smoothClosedPath(ctx, p);
  };
  // faint hyperpigmented border: stroked first, the fill then covers its inner half and the interior arcs
  ctx.strokeStyle = 'rgba(90,44,22,0.3)';
  ctx.lineWidth = Math.max(0.05 * U, minPx(S, 1));
  for (const p of lobes) {
    ctx.beginPath();
    smoothClosedPath(ctx, p);
    ctx.stroke();
  }
  ctx.save();
  unionPath();
  const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, l.r * 1.2);
  g.addColorStop(0, 'rgba(240,206,160,0.97)');
  g.addColorStop(1, 'rgba(232,184,132,0.96)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();
  choroidRibbons(ctx, rng, f.x, f.y, l.r);
  // a few pigment specks just inside the margin
  for (let i = 0; i < 10; i++) {
    const p = lobes[rng.int(0, lobes.length - 1)]![rng.int(0, 17)]!;
    softDot(ctx, p[0], p[1], rng.float(0.03, 0.06) * U, 'rgba(60,32,18,0.6)', 'rgba(60,32,18,0)', 0.4);
  }
  ctx.restore();
}

function nevus(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  // flat slate-grey choroidal pigment with a feathery, ill-defined edge (stacked translucent layers)
  withMode(ctx, 'multiply', () => {
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      smoothClosedPath(ctx, blob(rng, l.x, l.y, l.r * (1.15 - k * 0.12), 16, 0.12, 0.9));
      ctx.fillStyle = 'rgba(96,108,102,0.15)';
      ctx.fill();
    }
  });
  ctx.beginPath();
  smoothClosedPath(ctx, blob(rng, l.x, l.y, l.r * 0.85, 14, 0.12, 0.9));
  ctx.fillStyle = 'rgba(92,98,94,0.16)';
  ctx.fill();
  for (let i = 0; i < 5; i++) {
    const a = rng.float(0, TAU);
    const d = rng.float(0, 0.6) * l.r;
    drusen(ctx, { ...l, type: 'drusen-small', x: l.x + Math.cos(a) * d, y: l.y + Math.sin(a) * d, r: 0.04 * U }, S);
  }
}

function pigment(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const r = Math.max(l.r, minPx(S, 1.2));
  // irregular hyperpigmentation: brown-black flecks of varied size
  const k = rng.int(2, 5);
  for (let i = 0; i < k; i++) {
    const ox = rng.float(-0.65, 0.65) * r;
    const oy = rng.float(-0.65, 0.65) * r;
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, l.x + ox, l.y + oy, Math.max(r * rng.float(0.15, 0.55), minPx(S, 0.8)), 8, 0.4, rng.float(0.5, 1), l.a));
    ctx.fillStyle = `rgba(42,26,16,${rng.float(0.6, 0.88).toFixed(2)})`;
    ctx.fill();
  }
}

function laserScar(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const r = Math.max(l.r, minPx(S, 1.2));
  // per burn: its own roundness, pigment load and age
  const p = l.variant === 'grid' ? rng.float(0, 0.6) : rng.next();
  const shape = blob(rng, l.x, l.y, r, 12, 0.14, rng.float(0.8, 1.05), rng.float(0, TAU));
  ctx.beginPath();
  smoothClosedPath(ctx, shape);
  const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, r * 1.15);
  if (p < 0.12) {
    // a recent burn: grey-white, unpigmented
    g.addColorStop(0, 'rgba(232,228,218,0.85)');
    g.addColorStop(1, 'rgba(214,206,190,0.45)');
  } else {
    // chorioretinal atrophy: yellow-white base
    g.addColorStop(0, 'rgba(236,214,166,0.92)');
    g.addColorStop(0.7, 'rgba(228,200,150,0.85)');
    g.addColorStop(1, 'rgba(210,172,122,0.45)');
  }
  ctx.fillStyle = g;
  ctx.fill();
  if (p < 0.12) return;
  // pigment migrates to the rim and clumps in the centre in proportion to age
  ctx.strokeStyle = `rgba(58,36,22,${(0.2 + 0.6 * p).toFixed(2)})`;
  ctx.lineCap = 'round';
  const arcs = rng.chance(0.5) ? 1 + Math.round(p * 2) : 0;
  for (let i = 0; i < arcs; i++) {
    const a = rng.float(0, TAU);
    ctx.lineWidth = r * rng.float(0.1, 0.32);
    ctx.beginPath();
    ctx.arc(l.x, l.y, r * rng.float(0.78, 0.95), a, a + rng.float(0.8, 2.6));
    ctx.stroke();
  }
  const clumps = 1 + Math.round(p * 3);
  ctx.fillStyle = `rgba(52,32,20,${(0.55 + 0.35 * p).toFixed(2)})`;
  for (let i = 0; i < clumps; i++) {
    const k = i === 0 ? 0.15 : 0.45;
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, l.x + rng.float(-k, k) * r, l.y + rng.float(-k, k) * r, Math.max(r * rng.float(0.15, 0.32) * (0.6 + p), minPx(S, 0.6)), 7, 0.35));
    ctx.fill();
  }
}

// ── vascular ────────────────────────────────────────────────────────────────

/** IRMA: fine tortuous intraretinal shunts, each running from one small vessel to another. */
function irma(ctx: Ctx, l: LesionInst, L: FundusLayout, S: number): void {
  const rng = createRng(l.seed);
  const reach = l.r * 1.5;
  const cands: { v: number; x: number; y: number }[] = [];
  L.tree.vessels.forEach((v, vi) => {
    if (v.depth < 1) return;
    for (let i = 0; i < v.pts.length; i += 2) {
      const [x, y] = v.pts[i]!;
      if (Math.abs(x - l.x) < reach && Math.abs(y - l.y) < reach && Math.hypot(x - l.x, y - l.y) < reach) cands.push({ v: vi, x, y });
    }
  });
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.018 * U, minPx(S, 0.6));
  const strands = 4;
  for (let k = 0; k < strands; k++) {
    let A: Pt = [l.x + rng.float(-0.5, 0.5) * l.r, l.y + rng.float(-0.5, 0.5) * l.r];
    let B: Pt = [A[0] + rng.float(-0.8, 0.8) * l.r, A[1] + rng.float(-0.8, 0.8) * l.r];
    if (cands.length > 1) {
      const a = cands[rng.int(0, cands.length - 1)]!;
      let best: { v: number; x: number; y: number } | null = null;
      for (let t = 0; t < 30; t++) {
        const b = cands[rng.int(0, cands.length - 1)]!;
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d < l.r * 0.35 || d > l.r * 1.6) continue;
        best = b;
        if (b.v !== a.v) break;
      }
      if (best) { A = [a.x, a.y]; B = [best.x, best.y]; }
    }
    const dx = B[0] - A[0];
    const dy = B[1] - A[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const f1 = rng.float(1.2, 2.2);
    const f2 = rng.float(2.8, 4.2);
    const p1 = rng.float(0, TAU);
    const p2 = rng.float(0, TAU);
    const amp = len * rng.float(0.1, 0.17);
    ctx.strokeStyle = `rgba(170,40,30,${rng.float(0.7, 0.85).toFixed(2)})`;
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const o = amp * Math.sin(Math.PI * t) * (Math.sin(TAU * f1 * t + p1) + 0.35 * Math.sin(TAU * f2 * t + p2));
      const x = A[0] + dx * t + nx * o;
      const y = A[1] + dy * t + ny * o;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** One NV frond: a fine wandering stem ending in (and budding) small closed loops. */
function frond(ctx: Ctx, rng: Rng, x: number, y: number, ang: number, len: number, w: number, depth: number): void {
  const steps = 10;
  const step = len / steps;
  let h = ang;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x, y);
  const buds: [number, number, number][] = [];
  for (let i = 0; i < steps; i++) {
    h += rng.float(-0.28, 0.28);
    x += Math.cos(h) * step;
    y += Math.sin(h) * step;
    ctx.lineTo(x, y);
    if (depth < 2 && i > 2 && i < steps - 1 && rng.chance(0.3)) buds.push([x, y, h + (rng.chance(0.5) ? 1 : -1) * rng.float(0.5, 1.0)]);
  }
  ctx.stroke();
  // terminal teardrop loop: new vessels form arcades of loops
  const lr = len * rng.float(0.1, 0.16);
  const side = rng.chance(0.5) ? 1 : -1;
  const nx = Math.cos(h + side * Math.PI / 2);
  const ny = Math.sin(h + side * Math.PI / 2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x + Math.cos(h) * lr * 2.2, y + Math.sin(h) * lr * 2.2, x + Math.cos(h) * lr * 1.6 + nx * lr * 2.2, y + Math.sin(h) * lr * 1.6 + ny * lr * 2.2, x + nx * lr * rng.float(0.6, 1.2), y + ny * lr * rng.float(0.6, 1.2));
  ctx.stroke();
  for (const [bx, by, bh] of buds) frond(ctx, rng, bx, by, bh, len * rng.float(0.35, 0.55), w * 0.85, depth + 1);
}

function neovascularization(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const nvd = l.variant === 'nvd';
  const fanDir = rng.float(0, TAU);
  // grey-white fibrovascular veil, irregular, thickest where the fronds start
  const vx = l.x + (nvd ? 0 : Math.cos(fanDir) * l.r * 0.35);
  const vy = l.y + (nvd ? 0 : Math.sin(fanDir) * l.r * 0.35);
  ctx.beginPath();
  smoothClosedPath(ctx, blob(rng, vx, vy, l.r * (nvd ? 0.95 : 0.65), 12, 0.3));
  const g = ctx.createRadialGradient(vx, vy, 0, vx, vy, l.r);
  g.addColorStop(0, 'rgba(220,210,200,0.28)');
  g.addColorStop(1, 'rgba(220,210,200,0)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const fronds = nvd ? 16 : 7;
  // NVE grows as a sea-fan in one direction; NVD radiates over the disc and its margin
  for (let i = 0; i < fronds; i++) {
    const ang = nvd ? (i / fronds) * TAU + rng.float(-0.2, 0.2) : fanDir + rng.float(-0.9, 0.9);
    const r0 = nvd ? l.r * rng.float(0.05, 0.3) : 0;
    ctx.strokeStyle = `rgba(${rng.int(186, 214)},${rng.int(34, 54)},${rng.int(34, 48)},${rng.float(0.72, 0.95).toFixed(2)})`;
    frond(ctx, rng, l.x + Math.cos(ang) * r0, l.y + Math.sin(ang) * r0, ang, l.r * rng.float(0.6, 0.95), Math.max(0.016 * U, minPx(S, 0.55)), 0);
  }
  ctx.restore();
}

function hollenhorst(ctx: Ctx, l: LesionInst, S: number): void {
  // a refractile yellow-orange cholesterol plug at the bifurcation, wider than the arteriole
  const r = Math.max(l.r, minPx(S, 1.6));
  ctx.save();
  ctx.translate(l.x, l.y);
  ctx.rotate(l.a);
  softDot(ctx, 0, 0, r * 1.9, 'rgba(255,226,150,0.22)', 'rgba(255,226,150,0)', 0.25);
  const g = ctx.createLinearGradient(0, -r * 0.75, 0, r * 0.75);
  g.addColorStop(0, '#fbe08a');
  g.addColorStop(0.5, '#f8d070');
  g.addColorStop(1, '#e2a850');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.25, r * 0.72, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,245,0.95)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.3, -r * 0.22, r * 0.32, r * 0.18, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ── ischaemia ───────────────────────────────────────────────────────────────

const WHITE: RGB = [238, 226, 200];
const territories = new WeakMap<FundusLayout, Map<string, ReturnType<typeof occlusionTerritory>>>();

function territoryFor(L: FundusLayout, l: LesionInst): ReturnType<typeof occlusionTerritory> {
  let m = territories.get(L);
  if (!m) territories.set(L, (m = new Map()));
  if (!m.has(l.zone)) m.set(l.zone, occlusionTerritory(L.a, L.tree, l.zone, L.seed));
  return m.get(l.zone)!;
}

/** Overlapping soft white dots every `step` along polylines: a smooth, zoom-proof band (no stroke edge). */
function softTrail(ctx: Ctx, lines: ReadonlyArray<ReadonlyArray<Pt>>, step: number, r: number, alpha: (x: number, y: number) => number): void {
  for (const line of lines) {
    let acc = step;
    for (let i = 1; i < line.length; i++) {
      const [x0, y0] = line[i - 1]!;
      const [x1, y1] = line[i]!;
      acc += Math.hypot(x1 - x0, y1 - y0);
      if (acc < step) continue;
      acc = 0;
      const a = alpha(x1, y1);
      if (a > 0.005) softDot(ctx, x1, y1, r, rgba(WHITE, a), rgba(WHITE, 0), 0);
    }
  }
}

function whitening(ctx: Ctx, l: LesionInst, L: FundusLayout): void {
  const { fovea: f, disc, nasal } = L.a;
  if (l.variant === 'pole') {
    // CRAO: smooth creamy opacification, densest in a perifoveal ring (~2 mm), thin at the
    // foveola (cherry-red spot), fading toward the arcades; little spread nasal to the disc
    const R = 4.8 * U;
    const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
    g.addColorStop(0, rgba(WHITE, 0));
    g.addColorStop(0.07, rgba(WHITE, 0.1));
    g.addColorStop(0.2, rgba(WHITE, 0.55));
    g.addColorStop(0.42, rgba(WHITE, 0.72));
    g.addColorStop(0.7, rgba(WHITE, 0.38));
    g.addColorStop(1, rgba(WHITE, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(f.x, f.y, R, 0, TAU);
    ctx.fill();
    // peripapillary whitening (thick nerve-fibre layer), sparing the disc tissue itself
    const Rd = 2.4 * U;
    const dg = ctx.createRadialGradient(disc.x, disc.y, 0, disc.x, disc.y, Rd);
    dg.addColorStop(0.3, rgba(WHITE, 0.5));
    dg.addColorStop(1, rgba(WHITE, 0));
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(disc.x, disc.y, Rd, 0, TAU);
    ctx.fill();
    // soft bands along the temporal arcades, where the inner retina is thick
    const lines: Pt[][] = [];
    for (const v of L.tree.vessels) {
      if (v.depth !== 0) continue;
      const cur: Pt[] = [];
      for (const p of v.pts) {
        const dMm = Math.hypot(p[0] - disc.x, p[1] - disc.y) / U;
        const nasalSide = (p[0] - disc.x) * nasal > 0.5 * U;
        if (dMm > 7 || (nasalSide && dMm > 2.2)) break;
        cur.push(p);
      }
      if (cur.length > 1) lines.push(cur);
    }
    softTrail(ctx, lines, 0.4 * U, 0.85 * U, (x, y) => 0.09 * (1 - smoothstep(4, 7, Math.hypot(x - disc.x, y - disc.y) / U)));
    return;
  }
  // branch occlusion: whitening of the retina the occluded branch supplies, cut at the raphe
  const terr = territoryFor(L, l);
  if (!terr || !terr.lines.length) {
    softDot(ctx, l.x, l.y, l.r, rgba(WHITE, 0.55), rgba(WHITE, 0), 0.3);
    return;
  }
  const { site } = terr;
  const side = Math.sign(rapheSide(L.a, site.x, site.y)) || -1;
  ctx.save();
  // clip to the plaque's side of the horizontal raphe (the line through the disc and fovea)
  const slope = (f.y - disc.y) / (f.x - disc.x);
  const yAt = (x: number) => disc.y + slope * (x - disc.x);
  ctx.beginPath();
  ctx.moveTo(-1, yAt(-1));
  ctx.lineTo(2, yAt(2));
  ctx.lineTo(2, side < 0 ? -1 : 2);
  ctx.lineTo(-1, side < 0 ? -1 : 2);
  ctx.closePath();
  ctx.clip();
  // confluent whitening along (±0.4 mm) and between the occluded branches, fading distally
  const reach = 9 * U;
  const fade = (x: number, y: number) => 1 - 0.85 * smoothstep(0, reach, Math.hypot(x - site.x, y - site.y));
  softTrail(ctx, terr.lines, 0.35 * U, 0.9 * U, (x, y) => 0.08 * fade(x, y));
  softTrail(ctx, terr.lines, 0.3 * U, 0.45 * U, (x, y) => 0.15 * fade(x, y));
  ctx.restore();
}

function cherryRed(ctx: Ctx, l: LesionInst): void {
  // the foveola keeps its normal deep red-orange (choroid seen through thin retina) — no bullseye
  softDot(ctx, l.x, l.y, l.r * 1.25, 'rgba(176,40,26,0.5)', 'rgba(176,40,26,0)', 0.35);
}

function macularEdema(ctx: Ctx, l: LesionInst): void {
  const rng = createRng(l.seed);
  // subtle: thickened, dull, faintly yellowish retina (the foveal reflex is suppressed in paint.ts)
  softDot(ctx, l.x, l.y, l.r, 'rgba(230,170,120,0.13)', 'rgba(230,170,120,0)', 0.35);
  // faint petaloid cysts around the fovea
  const petals = rng.int(6, 8);
  const a0 = rng.float(0, TAU);
  ctx.lineWidth = 0.012 * U;
  for (let i = 0; i < petals; i++) {
    const a = a0 + (i / petals) * TAU + rng.float(-0.15, 0.15);
    const d = rng.float(0.16, 0.3) * U;
    ctx.beginPath();
    ctx.ellipse(l.x + Math.cos(a) * d, l.y + Math.sin(a) * d, rng.float(0.1, 0.14) * U, rng.float(0.05, 0.07) * U, a, 0, TAU);
    ctx.fillStyle = 'rgba(240,206,170,0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,40,20,0.08)';
    ctx.stroke();
  }
}

// ── membranes, holes, periphery ─────────────────────────────────────────────

function erm(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  // glistening cellophane sheen: soft-edged, slightly patchy
  ctx.save();
  ctx.translate(l.x, l.y);
  ctx.rotate(l.a);
  ctx.scale(1, 0.8);
  softDot(ctx, 0, 0, l.r, 'rgba(255,250,240,0.12)', 'rgba(255,250,240,0)', 0.45);
  for (let i = 0; i < 4; i++) softDot(ctx, rng.float(-0.4, 0.4) * l.r, rng.float(-0.4, 0.4) * l.r, l.r * rng.float(0.2, 0.35), 'rgba(255,252,246,0.07)', 'rgba(255,252,246,0)', 0.3);
  ctx.restore();
  // fine wavy striae pulled toward the contraction centre from one or two sides
  ctx.lineCap = 'round';
  const dirs = [l.a, l.a + Math.PI];
  const n = rng.int(14, 20);
  for (let i = 0; i < n; i++) {
    const dir = dirs[i % dirs.length]! + rng.float(-0.55, 0.55);
    const r0 = l.r * rng.float(0.12, 0.3);
    const len = l.r * rng.float(0.2, 0.5);
    const ux = Math.cos(dir);
    const uy = Math.sin(dir);
    const amp = rng.float(0.012, 0.03) * U;
    const ph = rng.float(0, TAU);
    const waves = rng.float(2, 4);
    ctx.strokeStyle = `rgba(255,252,245,${rng.float(0.07, 0.15).toFixed(2)})`;
    ctx.lineWidth = Math.max(rng.float(0.01, 0.018) * U, minPx(S, 0.5));
    ctx.beginPath();
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      const o = amp * Math.sin(ph + t * TAU * waves);
      const rr = r0 + len * t;
      const x = l.x + ux * rr - uy * o;
      const y = l.y + uy * rr + ux * o;
      if (k) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  // a few bright crinkle glints
  ctx.strokeStyle = 'rgba(255,255,250,0.22)';
  ctx.lineWidth = Math.max(0.012 * U, minPx(S, 0.5));
  for (let i = 0; i < 5; i++) {
    const a = rng.float(0, TAU);
    const d = rng.float(0.2, 0.7) * l.r;
    const cx = l.x + Math.cos(a) * d;
    const cy = l.y + Math.sin(a) * d;
    ctx.beginPath();
    ctx.arc(cx, cy, rng.float(0.06, 0.14) * U, a, a + rng.float(0.5, 1.1));
    ctx.stroke();
  }
}

function macularHole(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const r = Math.max(l.r, 0.15 * U);
  // grey cuff of subretinal fluid, ~0.25 mm wide, fading outward
  const cuff = ctx.createRadialGradient(l.x, l.y, r * 0.9, l.x, l.y, r + 0.25 * U);
  cuff.addColorStop(0, 'rgba(190,180,170,0.38)');
  cuff.addColorStop(0.55, 'rgba(190,180,170,0.24)');
  cuff.addColorStop(1, 'rgba(190,180,170,0)');
  ctx.fillStyle = cuff;
  ctx.beginPath();
  ctx.arc(l.x, l.y, r + 0.25 * U, 0, TAU);
  ctx.fill();
  // punched-out red-brown base, crisp edge, no outline ring
  const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, r);
  g.addColorStop(0, 'rgba(150,44,26,0.96)');
  g.addColorStop(0.8, 'rgba(140,38,22,0.96)');
  g.addColorStop(1, 'rgba(112,30,18,0.95)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(l.x, l.y, r, 0, TAU);
  ctx.fill();
  // small yellow deposits on the base
  ctx.fillStyle = 'rgba(236,200,120,0.85)';
  for (let i = 0; i < 7; i++) {
    const a = rng.float(0, TAU);
    const d = rng.float(0, 0.7) * r;
    ctx.beginPath();
    ctx.arc(l.x + Math.cos(a) * d, l.y + Math.sin(a) * d, Math.max(r * rng.float(0.04, 0.08), minPx(S, 0.6)), 0, TAU);
    ctx.fill();
  }
}

function retinalTear(ctx: Ctx, l: LesionInst): void {
  const rng = createRng(l.seed);
  ctx.save();
  ctx.translate(l.x, l.y);
  ctx.rotate(l.a); // +x points to the posterior pole: the horseshoe apex
  const r = l.r;
  // cuff of grey subretinal fluid
  softDot(ctx, 0, 0, r * 1.7, 'rgba(210,202,194,0.4)', 'rgba(210,202,194,0)', 0.45);
  // the horseshoe: bright orange-red bare choroid
  ctx.beginPath();
  ctx.moveTo(-r * 0.7, -r * 0.75);
  ctx.bezierCurveTo(r * 0.6, -r * 1.05, r * 1.05, -r * 0.2, r * 0.95, 0);
  ctx.bezierCurveTo(r * 1.05, r * 0.2, r * 0.6, r * 1.05, -r * 0.7, r * 0.75);
  ctx.lineTo(-r * 0.5, r * 0.45);
  ctx.bezierCurveTo(r * 0.35, r * 0.65, r * 0.62, r * 0.15, r * 0.55, 0);
  ctx.bezierCurveTo(r * 0.62, -r * 0.15, r * 0.35, -r * 0.65, -r * 0.5, -r * 0.45);
  ctx.closePath();
  ctx.fillStyle = 'rgba(214,72,36,0.95)';
  ctx.fill();
  // the grey, translucent flap still attached anteriorly, its edge rolled
  ctx.beginPath();
  ctx.ellipse(-r * 0.05, 0, r * 0.55, r * 0.45, 0, 0, TAU);
  const g = ctx.createLinearGradient(-r * 0.6, 0, r * 0.5, 0);
  g.addColorStop(0, 'rgba(222,214,206,0.9)');
  g.addColorStop(1, 'rgba(196,186,180,0.78)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,232,224,0.45)';
  ctx.lineWidth = r * 0.04;
  ctx.stroke();
  // a bridging vessel over the flap
  ctx.strokeStyle = `rgba(140,30,30,${rng.float(0.5, 0.8).toFixed(2)})`;
  ctx.lineWidth = r * 0.06;
  ctx.beginPath();
  ctx.moveTo(-r * 1.4, -r * 0.2);
  ctx.quadraticCurveTo(0, -r * 0.1, r * 1.4, r * 0.3);
  ctx.stroke();
  ctx.restore();
}

/** Lattice: a circumferential spindle (curved along the ora) of thin, paler retina with white sclerosed vessels and pigment. */
function lattice(ctx: Ctx, l: LesionInst, S: number): void {
  const rng = createRng(l.seed);
  const cx = 0.5;
  const cy = 0.5;
  const R0 = Math.hypot(l.x - cx, l.y - cy) || 0.4;
  const th0 = Math.atan2(l.y - cy, l.x - cx);
  const span = l.r / R0;
  const W = l.r * 0.2;
  const at = (t: number, off: number): Pt => [cx + Math.cos(th0 + t * span) * (R0 + off), cy + Math.sin(th0 + t * span) * (R0 + off)];
  const N = 20;
  const outline: Pt[] = [];
  for (let i = 0; i <= N; i++) { const t = -1 + (2 * i) / N; outline.push(at(t, W * Math.pow(1 - t * t, 0.7))); }
  for (let i = N; i >= 0; i--) { const t = -1 + (2 * i) / N; outline.push(at(t, -W * Math.pow(1 - t * t, 0.7))); }
  ctx.save();
  ctx.beginPath();
  outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(232,172,132,0.24)';
  ctx.fill();
  ctx.clip();
  // fine white sclerosed vessels: one axial strand and a few oblique, criss-crossing ones
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(0.022 * U, minPx(S, 0.6));
  ctx.strokeStyle = 'rgba(242,234,222,0.7)';
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const t = -0.9 + (1.8 * i) / N;
    const [x, y] = at(t, W * 0.25 * Math.sin(t * 3 + rng.float(0, 1)));
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    const t0 = rng.float(-0.75, 0.75);
    const dir = rng.chance(0.5) ? 1 : -1;
    const [x0, y0] = at(t0 - dir * 0.18, -W);
    const [x1, y1] = at(t0, rng.float(-0.3, 0.3) * W);
    const [x2, y2] = at(t0 + dir * rng.float(0.12, 0.25), W);
    ctx.strokeStyle = `rgba(242,234,222,${rng.float(0.35, 0.6).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }
  ctx.restore();
  // clumped pigment along the margins
  for (let i = 0; i < 9; i++) {
    const t = rng.float(-0.9, 0.9);
    const [x, y] = at(t, (rng.chance(0.5) ? 1 : -1) * W * Math.pow(1 - t * t, 0.7) * rng.float(0.5, 1));
    ctx.beginPath();
    smoothClosedPath(ctx, blob(rng, x, y, Math.max(rng.float(0.03, 0.07) * U, minPx(S, 0.8)), 7, 0.35));
    ctx.fillStyle = 'rgba(34,18,10,0.85)';
    ctx.fill();
  }
}

/** Painted beneath the retinal vessels (outer retina / RPE / choroid, and intraretinal IRMA). */
export const DEEP: ReadonlySet<LesionType> = new Set<LesionType>([
  'drusen-small', 'drusen-large', 'geographic-atrophy', 'subretinal-hemorrhage', 'nevus', 'pigment-clumping',
  'laser-scars', 'lattice', 'retinal-tear', 'microaneurysm', 'dot-blot-hemorrhage', 'hard-exudate',
  'retinal-whitening', 'cherry-red-spot', 'macular-edema', 'macular-hole', 'irma',
]);

export function paintLesion(ctx: Ctx, l: LesionInst, L: FundusLayout, S: number): void {
  switch (l.type) {
    case 'microaneurysm': return microaneurysm(ctx, l, S);
    case 'dot-blot-hemorrhage': return dotBlot(ctx, l, S);
    case 'flame-hemorrhage': return flame(ctx, l, L, S);
    case 'cotton-wool-spot': return cottonWool(ctx, l, L);
    case 'hard-exudate': return hardExudate(ctx, l, L, S);
    case 'drusen-small':
    case 'drusen-large': return drusen(ctx, l, S);
    case 'geographic-atrophy': return geographicAtrophy(ctx, l, L, S);
    case 'subretinal-hemorrhage': return subretinalHeme(ctx, l, S);
    case 'neovascularization': return neovascularization(ctx, l, S);
    case 'retinal-tear': return retinalTear(ctx, l);
    case 'lattice': return lattice(ctx, l, S);
    case 'nevus': return nevus(ctx, l, S);
    case 'pigment-clumping': return pigment(ctx, l, S);
    case 'laser-scars': return laserScar(ctx, l, S);
    case 'hollenhorst-plaque': return hollenhorst(ctx, l, S);
    case 'retinal-whitening': return whitening(ctx, l, L);
    case 'cherry-red-spot': return cherryRed(ctx, l);
    case 'macular-edema': return macularEdema(ctx, l);
    case 'epiretinal-membrane': return erm(ctx, l, S);
    case 'macular-hole': return macularHole(ctx, l, S);
    case 'disc-hemorrhage': return discHeme(ctx, l, S);
    case 'irma': return irma(ctx, l, L, S);
    case 'preretinal-hemorrhage': return preretinal(ctx, l);
    case 'venous-beading': return; // painted as part of the veins
  }
}

export { rgba };
