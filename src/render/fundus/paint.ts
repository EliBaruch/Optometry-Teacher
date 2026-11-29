/**
 * paintFundus — a fundus photograph painted procedurally. World layers are
 * drawn under a world→canvas transform; camera optics (red-free, vignette,
 * aperture, grain) are applied in screen space by composeFundus, so a cached
 * world texture and a direct paint go through exactly the same optics.
 *
 * Nothing here uses a blur filter per paint (soft edges are gradients and
 * nested strokes); the expensive base layers are cached in base-layers.ts.
 */
import { createRng, type PosteriorSegment } from '@core';
import { fbm, grainPattern, makeCanvas, rgba as rgbaHex, smoothClosedPath, smoothOpenPath } from '../eye/color';
import { CH_PAD, choroidLayer, cloudLayer, detailPattern, nflFibres } from './base-layers';
import { viewScale } from './geometry';
import { computeFundusLayout, layoutToMap, type FundusLayout } from './layout';
import { DEEP, paintLesion } from './paint-lesions';
import { U, type FundusMap, type FundusViewport, type PaintFundusOptions } from './types';
import { paintVessels } from './paint-vessels';
import { stemMm } from './vessels';

const TAU = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Background by pigmentation: posterior pole (c), mid-field (m), periphery (e)
 * — saturated orange-red with almost no blue — and how much of the choroid
 * shows through the pigment epithelium.
 */
const TONES = {
  light: { c: '#e48a3c', m: '#c4581c', e: '#7a2608', choroid: 0.34 },
  medium: { c: '#cf6a22', m: '#b04c14', e: '#5e1806', choroid: 0.16 },
  dark: { c: '#9a3a1a', m: '#7a2814', e: '#3e1008', choroid: 0.07 },
  tigroid: { c: '#e48a3c', m: '#c4581c', e: '#7a2608', choroid: 1 },
} as const;

// ── layout memo (painting the same patient repeatedly, e.g. while panning)
const memo: { key: string; L: FundusLayout }[] = [];
function layoutFor(post: PosteriorSegment, eye: PaintFundusOptions['eye'], seed: number): FundusLayout {
  const key = `${eye}|${seed}|${JSON.stringify(post)}`;
  const hit = memo.find((m) => m.key === key);
  if (hit) return hit.L;
  const L = computeFundusLayout(post, eye, seed);
  memo.push({ key, L });
  if (memo.length > 8) memo.shift();
  return L;
}

function paintBackground(ctx: Ctx, L: FundusLayout, redFree: boolean): void {
  const toneId = L.post.fundusTone ?? 'medium';
  const tone = TONES[toneId];
  const { a } = L;
  const cx = (a.fovea.x + a.disc.x) / 2;
  const g = ctx.createRadialGradient(cx, a.fovea.y, 0.02, cx, 0.5, 0.62);
  g.addColorStop(0, tone.c);
  g.addColorStop(0.45, tone.m);
  g.addColorStop(1, tone.e);
  ctx.fillStyle = g;
  ctx.fillRect(-0.5, -0.5, 2, 2);
  ctx.save();
  // the posterior pole is lighter and yellower: thicker nerve-fibre layer, flash centred on it
  ctx.globalCompositeOperation = 'screen';
  const r = 6 * U;
  const pg = ctx.createRadialGradient(cx, a.fovea.y, 0, cx, a.fovea.y, r);
  pg.addColorStop(0, 'rgba(255,190,90,0.07)');
  pg.addColorStop(0.5, 'rgba(255,190,90,0.04)');
  pg.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = pg;
  ctx.fillRect(cx - r, a.fovea.y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = 'soft-light';
  if (toneId === 'dark') {
    // heavily pigmented fundi have a grey-brown, slightly glossy cast
    ctx.fillStyle = 'rgba(120,140,150,0.09)';
    ctx.fillRect(-0.5, -0.5, 2, 2);
  }
  // only a slight, very low-frequency unevenness of the pigment
  const tex = cloudLayer(L.seed % 997);
  if (tex) {
    ctx.globalAlpha = redFree ? 0.05 : 0.1;
    ctx.drawImage(tex as CanvasImageSource, -0.05, -0.05, 1.1, 1.1);
  }
  ctx.restore();
}

/** Choroidal vessels: a hint normally, an orange ribbon mosaic with dark islands in myopic (tigroid) fundi. */
function paintChoroid(ctx: Ctx, L: FundusLayout, redFree: boolean): void {
  const layer = choroidLayer(L);
  if (!layer) return;
  ctx.save();
  // red-free light barely reaches the choroid
  ctx.globalAlpha = TONES[L.post.fundusTone ?? 'medium'].choroid * (redFree ? 0.3 : 1);
  ctx.drawImage(layer as CanvasImageSource, -CH_PAD, -CH_PAD, 1 + CH_PAD * 2, 1 + CH_PAD * 2);
  ctx.restore();
}

/** The macula is a deeper RED (luteal pigment, taller RPE), not a browner patch; the fovea deeper still. */
function paintMacula(ctx: Ctx, L: FundusLayout): void {
  const f = L.a.fovea;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const R = 2.6 * U;
  const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
  g.addColorStop(0, 'rgba(160,40,20,0.42)');
  g.addColorStop(0.25, 'rgba(160,40,20,0.33)');
  g.addColorStop(0.55, 'rgba(160,40,20,0.15)');
  g.addColorStop(1, 'rgba(160,40,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.x, f.y, R, 0, TAU);
  ctx.fill();
  const g2 = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 0.8 * U);
  g2.addColorStop(0, 'rgba(150,14,6,0.6)');
  g2.addColorStop(0.4, 'rgba(140,18,8,0.36)');
  g2.addColorStop(1, 'rgba(130,20,10,0)');
  ctx.fillStyle = g2;
  ctx.beginPath();
  ctx.arc(f.x, f.y, 0.8 * U, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** The foveolar light reflex: a pin-point (about 2 px at 1×, never more than ~0.05 mm when zoomed). */
function paintFovealReflex(ctx: Ctx, L: FundusLayout, S: number): void {
  const lost = L.post.lesions.some((l) => ['macular-edema', 'macular-hole', 'drusen-large', 'geographic-atrophy', 'subretinal-hemorrhage', 'epiretinal-membrane', 'cherry-red-spot'].includes(l.type) && (l.zone === 'macula' || l.zone === 'diffuse'));
  if (lost || L.detachment?.maculaOff) return;
  const f = L.a.fovea;
  const r = Math.max(0.028 * U, 1.3 / S);
  const fr = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
  fr.addColorStop(0, 'rgba(255,246,226,0.9)');
  fr.addColorStop(0.4, 'rgba(255,236,206,0.4)');
  fr.addColorStop(1, 'rgba(255,236,206,0)');
  ctx.fillStyle = fr;
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, 0, TAU);
  ctx.fill();
}

/**
 * Nerve-fibre-layer sheen: a faint brightening where the layer is thickest
 * (above and below the disc), and fine striations along the real fibre paths.
 * Red-free light is reflected by the fibre layer, so it is far plainer there.
 */
function paintNfl(ctx: Ctx, L: FundusLayout, S: number, redFree: boolean): void {
  const { a } = L;
  const d = a.disc;
  const gain = redFree ? 2.3 : 1;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const sg of [-1, 1]) {
    const x = d.x - a.nasal * 0.9 * U;
    const y = d.y + sg * 2.1 * U;
    const r = 3.3 * U;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,214,150,${(0.07 * gain).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(255,214,150,${(0.032 * gain).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,214,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  const F = nflFibres(L);
  // a bundle is ~30 µm across: hairlines when small, soft bands (not scratches) when magnified
  const lw = Math.max(0.024 * U, 0.75 / S);
  // where the fibres lie closer than a line width the strokes would fuse into a glow: thin them out
  // …and a magnified bundle is a broad, faint band, never a white spoke
  const dens = Math.min(1, F.spacing / lw) * gain * Math.min(1, Math.sqrt(1.8 / (lw * S)));
  ctx.lineWidth = lw;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (const b of F.buckets) {
    // in a thumbnail the faint outer striae are far below a pixel: only the bright ones near the disc register
    if (!b.runs.length || (S < 420 && b.alpha < 0.03)) continue;
    ctx.strokeStyle = `rgba(255,236,200,${Math.min(0.4, b.alpha * dens).toFixed(4)})`;
    ctx.beginPath();
    for (const run of b.runs) {
      const n = run.length / 2;
      ctx.moveTo(run[0]!, run[1]!);
      for (let i = 1; i < n - 1; i++) {
        const x = run[i * 2]!;
        const y = run[i * 2 + 1]!;
        ctx.quadraticCurveTo(x, y, (x + run[i * 2 + 2]!) / 2, (y + run[i * 2 + 3]!) / 2);
      }
      ctx.lineTo(run[n * 2 - 2]!, run[n * 2 - 1]!);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Fine RPE granularity, locked to the retina: a seamless stipple tile filled
 * as a pattern under a scaled transform, so it costs one fill and keeps its
 * grain at any zoom (a finer octave fades in as its texels reach a pixel).
 * Drawn after the macula, it also dithers those gradients.
 */
function paintDetail(ctx: Ctx, S: number, x0: number, y0: number, w: number, h: number, gain = 1): void {
  const pat = detailPattern(ctx);
  if (!pat) return;
  const octave = (texelMm: number, alpha: number, shift: number) => {
    if (alpha < 0.012) return;
    const k = texelMm * U;
    ctx.save();
    ctx.translate(shift, shift * 0.6);
    ctx.scale(k, k);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pat;
    ctx.fillRect((x0 - shift) / k, (y0 - shift * 0.6) / k, w / k, h / k);
    ctx.restore();
  };
  // grain ≈ 25–50 µm; faded where a texel is far smaller than a pixel (thumbnails)
  octave(0.025, 0.12 * gain * clamp01(0.25 + (0.025 * U * S) / 1.1), 0);
  octave(0.0068, 0.11 * gain * clamp01((0.0068 * U * S - 0.3) / 0.9), 0.0137);
}

const swelling = (post: PosteriorSegment): number =>
  post.disc.edema || post.disc.margins === 'elevated' ? 1 : post.disc.margins === 'blurred' ? (post.vessels.venousDilation ? 0.8 : 0.5) : 0;

function discColors(post: PosteriorSegment) {
  switch (post.disc.color) {
    case 'pale': return { rimIn: '#f0d2a8', rimOut: '#e6bd8e', edge: '#d9a672', cupIn: '#fff3dc', cupOut: '#f6dfba', veil: '#f0d2ae' };
    case 'hyperemic': return { rimIn: '#e27a4e', rimOut: '#d05e3a', edge: '#bf4e2e', cupIn: '#f4ba8a', cupOut: '#e89c68', veil: '#e28a62' };
    default: return { rimIn: '#ea9a52', rimOut: '#d8773a', edge: '#c4642c', cupIn: '#fbd894', cupOut: '#f2b86e', veil: '#e8a878' };
  }
}

/** Closed outline of the cup (world coords) from the layout's polar profile. */
function cupOutline(L: FundusLayout, scale = 1): [number, number][] {
  const d = L.a.disc;
  const pts: [number, number][] = [];
  for (let i = 0; i < 64; i++) {
    const th = (i / 64) * TAU;
    const r = L.cup.r(th) * scale;
    pts.push([d.x + Math.cos(th) * r * d.rx, d.y + Math.sin(th) * r * d.ry]);
  }
  return pts;
}

/**
 * The swollen, opaque nerve-fibre layer around an oedematous disc: soft lobes
 * that feather outward along the fibres (no spokes — radial white streaks are
 * not a sign), reaching 0.3–0.6 disc diameters beyond the margin.
 */
function paintSwollenNfl(ctx: Ctx, L: FundusLayout, k: number): void {
  const d = L.a.disc;
  const rng = createRng(L.seed).fork('swell');
  const n = 18;
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.scale(d.rx, d.ry);
  for (let i = 0; i < n; i++) {
    const th = ((i + rng.float(-0.3, 0.3)) / n) * TAU;
    const reach = rng.float(0.6, 1.2) * (0.6 + 0.4 * k);
    ctx.save();
    ctx.rotate(th);
    ctx.translate(1 + reach * 0.35, 0);
    ctx.scale(0.35 + reach * 0.75, 0.5);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(235,190,160,${(0.5 * k).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(235,190,160,${(0.28 * k).toFixed(3)})`);
    g.addColorStop(1, 'rgba(235,190,160,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function paintDisc(ctx: Ctx, L: FundusLayout, S: number): void {
  const { a, post, cup } = L;
  const d = a.disc;
  const col = discColors(post);
  const sw = swelling(post);
  const swollen = sw >= 1;
  const blurred = sw > 0;
  const rng = createRng(L.seed).fork('disc');
  const px = (n: number) => Math.max(0.02 * U, n / S);
  /** +1 / −1: image direction of the temporal side */
  const T = -a.nasal;
  const pale = post.disc.color === 'pale';

  // peripapillary: myopic temporal crescent of atrophy (bare sclera, pigmented outer edge)
  if (post.fundusTone === 'tigroid') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(a.nasal > 0 ? d.x - 1 : d.x, d.y - 1, 1, 2);
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(d.x - a.nasal * 0.18 * U, d.y, d.rx + 0.3 * U, d.ry + 0.08 * U, 0, 0, TAU);
    const cg = ctx.createRadialGradient(d.x, d.y, d.rx, d.x - a.nasal * 0.3 * U, d.y, d.rx + 0.6 * U);
    cg.addColorStop(0, 'rgba(240,206,160,0.92)');
    cg.addColorStop(0.78, 'rgba(230,188,140,0.86)');
    cg.addColorStop(1, 'rgba(96,48,24,0.55)');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.restore();
  }

  if (blurred) paintSwollenNfl(ctx, L, sw);

  // neuroretinal rim, in unit-disc space so the shading follows the oval. A sharp
  // margin is simply the edge of the fill: no glow outside it.
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.scale(d.rx, d.ry);
  const out = blurred ? 1.1 + 0.4 * sw : 1;
  const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, out);
  // palest beside the cup, a fuller orange toward the margin where the tissue is thickest
  const rc = Math.min(0.8, cup.verticalCdr);
  rg.addColorStop(0, col.rimIn);
  rg.addColorStop(rc / out, col.rimIn);
  rg.addColorStop((rc + (0.93 - rc) * 0.9) / out, col.rimOut);
  if (blurred) {
    // the margin dissolves into the swollen fibre layer
    rg.addColorStop(1 / out, rgbaHex(col.rimOut, 0.86));
    rg.addColorStop(1, rgbaHex(col.rimOut, 0));
  } else {
    rg.addColorStop(1, col.edge);
  }
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(0, 0, out, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, TAU);
  ctx.clip();
  // the temporal rim has fewer capillaries and is normally a little paler; sectoral pallor is a wedge of atrophy
  const sect = post.disc.color === 'pale-sectoral';
  const tg = ctx.createLinearGradient(d.x + T * d.rx, 0, d.x - T * d.rx * 0.25, 0);
  tg.addColorStop(0, sect ? 'rgba(248,232,202,0.97)' : 'rgba(250,214,152,0.17)');
  if (sect) tg.addColorStop(0.5, 'rgba(246,226,192,0.8)');
  tg.addColorStop(1, 'rgba(246,226,192,0)');
  ctx.fillStyle = tg;
  ctx.fillRect(d.x - d.rx, d.y - d.ry, d.rx * 2, d.ry * 2);
  if (!pale) {
    // the nasal rim is the most vascular
    const ng = ctx.createLinearGradient(d.x - T * d.rx, 0, d.x + T * d.rx * 0.1, 0);
    ng.addColorStop(0, 'rgba(198,82,42,0.12)');
    ng.addColorStop(1, 'rgba(198,82,42,0)');
    ctx.fillStyle = ng;
    ctx.fillRect(d.x - d.rx, d.y - d.ry, d.rx * 2, d.ry * 2);
  }
  // rim capillaries: faint red specks (they are what atrophy takes away)
  ctx.fillStyle = `rgba(200,70,40,${pale ? 0.06 : post.disc.color === 'hyperemic' ? 0.24 : 0.15})`;
  ctx.beginPath();
  for (let i = 0; i < 150; i++) {
    const th = rng.float(0, TAU);
    const r0 = Math.min(0.9, cup.r(th));
    const rr = r0 + (1 - r0) * rng.float(0.12, 0.96);
    const x = d.x + Math.cos(th) * rr * d.rx;
    const y = d.y + Math.sin(th) * rr * d.ry;
    const pr = Math.max(0.004 * U, 0.5 / S) * rng.float(0.7, 1.5);
    if (sect && Math.cos(th) * T > 0.2) continue;
    ctx.moveTo(x + pr, y);
    ctx.arc(x, y, pr, 0, TAU);
  }
  ctx.fill();
  paintDetail(ctx, S, d.x - d.rx, d.y - d.ry, d.rx * 2, d.ry * 2, 0.7);
  ctx.restore();

  if (!blurred) {
    // scleral (Elschnig) ring: a thin pale arc, clearest temporally, never a full bright circle
    const tAng = a.nasal > 0 ? Math.PI : 0;
    const mid = tAng + rng.float(-0.35, 0.35);
    const span = rng.float(0.3, 0.6) * Math.PI;
    ctx.strokeStyle = 'rgba(252,232,200,0.24)';
    ctx.lineWidth = px(0.9);
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.rx * 1.012, d.ry * 1.012, 0, mid - span, mid + span);
    ctx.stroke();
    // and a little grey-brown peripapillary pigment outside it
    ctx.strokeStyle = 'rgba(70,36,20,0.2)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const s0 = mid + rng.float(-0.8, 0.4);
      ctx.lineWidth = px(rng.float(0.9, 1.6));
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.rx * rng.float(1.045, 1.075), d.ry * rng.float(1.04, 1.065), 0, s0, s0 + rng.float(0.25, 0.6));
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  // cup: a pale excavation. The nasal wall slopes gently (a broad graded apron
  // leaning nasally); the temporal wall is steep and throws a narrow shadow.
  const cupPts = cupOutline(L);
  const cupC = cupPts.reduce((acc, p) => [acc[0] + p[0] / cupPts.length, acc[1] + p[1] / cupPts.length], [0, 0]);
  const grow = (k: number, nasalShift: number) => cupPts.map(([x, y]) => [cupC[0] + (x - cupC[0]) * k - T * nasalShift, cupC[1] + (y - cupC[1]) * k] as [number, number]);
  const cupA = swollen ? 0.45 : blurred ? 0.75 : 1;
  ctx.save();
  // (the apron belongs to the rim: it never spills past the disc margin, and a big cup has little rim left to slope)
  ctx.beginPath();
  ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, TAU);
  ctx.clip();
  const room = clamp01((1 - cup.verticalCdr) / 0.7);
  for (const [k, al, sh] of [[1 + 0.3 * room, 0.15, 0.05 * room], [1 + 0.15 * room, 0.28, 0.025 * room]] as const) {
    ctx.beginPath();
    smoothClosedPath(ctx, grow(k, sh * d.rx));
    ctx.fillStyle = col.cupOut;
    ctx.globalAlpha = al * cupA;
    ctx.fill();
  }
  ctx.globalAlpha = cupA;
  ctx.beginPath();
  smoothClosedPath(ctx, cupPts);
  const cr = d.ry * cup.verticalCdr * 1.05;
  const cg = ctx.createRadialGradient(cupC[0] + T * cr * 0.15, cupC[1], 0, cupC[0], cupC[1], cr);
  cg.addColorStop(0, col.cupIn);
  cg.addColorStop(0.55, col.cupIn);
  cg.addColorStop(1, col.cupOut);
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.clip();
  // lamina cribrosa pores (grey, dot- or slit-like) on the floor of a deep, large cup
  if (cup.verticalCdr > 0.5) {
    for (let i = 0; i < 34; i++) {
      const ang = rng.float(0, TAU);
      const rr = Math.sqrt(rng.next()) * d.ry * cup.verticalCdr * 0.7;
      ctx.fillStyle = `rgba(146,124,112,${rng.float(0.18, 0.36).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(cupC[0] + Math.cos(ang) * rr, cupC[1] + Math.sin(ang) * rr, 0.018 * U, rng.float(0.02, 0.04) * U, ang * 0.15, 0, TAU);
      ctx.fill();
    }
  }
  const sg = ctx.createLinearGradient(cupC[0] + T * cr, 0, cupC[0] + T * cr * 0.25, 0);
  sg.addColorStop(0, 'rgba(90,30,10,0.24)');
  sg.addColorStop(1, 'rgba(90,30,10,0)');
  ctx.strokeStyle = sg;
  ctx.lineWidth = 0.1 * d.ry; // straddles the outline → ~0.03 DD of shadow inside the cup
  ctx.beginPath();
  smoothClosedPath(ctx, cupPts);
  ctx.stroke();
  ctx.restore();
}

/** Vessels dipping into the cup look paler/deeper: veil them with cup tissue (denser toward the floor). */
function paintCupVeil(ctx: Ctx, L: FundusLayout): void {
  if (swelling(L.post) >= 1) return;
  const col = discColors(L.post);
  const pts = cupOutline(L);
  const c = pts.reduce((acc, p) => [acc[0] + p[0] / pts.length, acc[1] + p[1] / pts.length], [0, 0]);
  const a = L.cup.verticalCdr > 0.55 ? 0.46 : 0.3;
  // nested shrinking outlines: the veil follows the cup's real (non-elliptical) shape and has no edge
  const steps = [0.97, 0.89, 0.81, 0.73, 0.65, 0.57, 0.49, 0.41];
  const per = 1 - Math.pow(1 - a, 1 / steps.length);
  ctx.save();
  ctx.fillStyle = rgbaHex(col.cupIn, per);
  for (const k of steps) {
    ctx.beginPath();
    smoothClosedPath(ctx, pts.map(([x, y]) => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k] as [number, number]));
    ctx.fill();
  }
  ctx.restore();
}

/** The central vessel stem disappears into the nerve: a small soft shadow where the trunks meet. */
function paintStemShadow(ctx: Ctx, L: FundusLayout): void {
  const [sx, sy] = stemMm(L.cup.verticalCdr);
  const x = L.a.disc.x - L.a.nasal * sx * U;
  const y = L.a.disc.y + sy * U;
  const r = 0.16 * U;
  const sg = ctx.createRadialGradient(x, y, 0, x, y, r);
  sg.addColorStop(0, 'rgba(120,30,22,0.28)');
  sg.addColorStop(1, 'rgba(120,30,22,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** Disc oedema buries the vessels where they cross the swollen margin; Paton folds ring the temporal side. */
function paintDiscOedemaVeil(ctx: Ctx, L: FundusLayout, S: number): void {
  const d = L.a.disc;
  const k = swelling(L.post);
  if (k <= 0) return;
  const col = discColors(L.post);
  ctx.save();
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.scale(d.rx, d.ry);
  // opaque for ~0.15 disc diameters either side of the margin
  const out = 1.55;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, out);
  g.addColorStop(0.58 / out, rgbaHex(col.veil, 0));
  g.addColorStop(0.86 / out, rgbaHex(col.veil, 0.7 * k));
  g.addColorStop(1.12 / out, rgbaHex(col.veil, 0.66 * k));
  g.addColorStop(1, rgbaHex(col.veil, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, out, 0, TAU);
  ctx.fill();
  ctx.restore();
  if (k >= 1) {
    // Paton lines: concentric retinal folds on the temporal side (soft, not drawn lines)
    const rng = createRng(L.seed).fork('striae');
    for (let i = 0; i < 4; i++) {
      const rr = 1.3 + i * 0.13 + rng.float(-0.03, 0.03);
      const mid = (L.a.nasal > 0 ? Math.PI : 0) + rng.float(-0.2, 0.2);
      const span = rng.float(0.3, 0.55);
      for (const [lw, al] of [[2.6, 0.05], [1.1, 0.11]] as const) {
        ctx.strokeStyle = `rgba(255,240,222,${al})`;
        ctx.lineWidth = Math.max(0.03 * U, 0.7 / S) * lw;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.rx * rr, d.ry * rr, 0, mid - span, mid + span);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(90,40,24,0.07)';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.rx * (rr + 0.045), d.ry * (rr + 0.045), 0, mid - span, mid + span);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function detachPath(ctx: Ctx, L: FundusLayout, withOuter = true): void {
  ctx.beginPath();
  if (withOuter) ctx.rect(-1, -1, 3, 3);
  smoothClosedPath(ctx, L.detachment!.polygon);
}

function paintDetachment(ctx: Ctx, L: FundusLayout, S: number, bounds: readonly [number, number, number, number]): void {
  if (!L.detachment) return;
  const rng = createRng(L.seed).fork('rd');
  const poly = L.detachment.polygon;
  const serous = L.post.detachment?.kind === 'serous';
  const softStrokes = (path: () => void, rgb: string, widths: readonly (readonly [number, number])[]) => {
    for (const [wMm, al] of widths) {
      ctx.strokeStyle = `rgba(${rgb},${al})`;
      ctx.lineWidth = wMm * U;
      path();
      ctx.stroke();
    }
  };
  // shadow cast on the attached side of the ridge
  ctx.save();
  ctx.lineJoin = 'round';
  softStrokes(() => detachPath(ctx, L, false), '70,22,12', [[0.8, 0.07], [0.55, 0.09], [0.3, 0.11]]);
  ctx.restore();

  ctx.save();
  detachPath(ctx, L);
  ctx.clip('evenodd');
  // the choroidal glow is lost under the opaque, oedematous retina
  ctx.globalCompositeOperation = 'saturation';
  ctx.fillStyle = 'rgba(128,120,120,0.6)';
  ctx.fillRect(-1, -1, 3, 3);
  ctx.globalCompositeOperation = 'source-over';
  const g = ctx.createRadialGradient(0.5, 0.5, 0.1, 0.5, 0.5, 0.62);
  g.addColorStop(0, serous ? 'rgba(214,170,150,0.38)' : 'rgba(196,184,180,0.6)');
  g.addColorStop(1, serous ? 'rgba(220,180,160,0.55)' : 'rgba(210,200,196,0.84)');
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 3, 3);
  // vessels ride on the billowing retina: darker, and undulating with the folds
  const sd = L.seed % 9973;
  const ride = (x: number, y: number): [number, number] => [
    x + 0.004 + (fbm(x * 26, y * 26, sd + 5, 2) - 0.5) * 0.012,
    y + 0.005 + (fbm(x * 26 + 40, y * 26, sd + 9, 2) - 0.5) * 0.012,
  ];
  paintVessels(ctx, L, S, { tint: { vein: 'rgba(66,14,10,0.9)', artery: 'rgba(116,34,24,0.85)' }, reflex: false, displace: serous ? undefined : ride, bounds });
  if (!serous) {
    // undulating folds: soft shadow troughs + pale crests, roughly parallel to the border
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const folds: [number, number][][] = [];
    for (let i = 0; i < 30; i++) {
      const k = 1.05 + (i % 15) * 0.07 + rng.float(-0.03, 0.03);
      const start = rng.int(0, poly.length - 1);
      const len = rng.int(6, 16);
      const ph = rng.float(0, 6.28);
      const pts: [number, number][] = [];
      for (let j = 0; j < len; j++) {
        const p = poly[(start + j) % poly.length]!;
        const wob = 1 + Math.sin(j * 0.9 + ph) * 0.03;
        pts.push([0.5 + (p[0] - 0.5) * k * wob, 0.5 + (p[1] - 0.5) * k * wob]);
      }
      folds.push(pts);
    }
    for (const [wMm, al] of [[0.62, 0.07], [0.4, 0.08], [0.2, 0.09]] as const) {
      ctx.strokeStyle = `rgba(70,50,55,${al})`;
      ctx.lineWidth = wMm * U;
      ctx.beginPath();
      for (const pts of folds) smoothOpenPath(ctx, pts.map(([x, y]) => [x + 0.003, y + 0.004] as [number, number]));
      ctx.stroke();
    }
    for (const [wMm, al] of [[0.22, 0.06], [0.08, 0.13]] as const) {
      ctx.strokeStyle = `rgba(255,252,250,${al})`;
      ctx.lineWidth = wMm * U;
      ctx.beginPath();
      for (const pts of folds) smoothOpenPath(ctx, pts);
      ctx.stroke();
    }
  }
  ctx.restore();
  // the elevated border: a soft pale shoulder about 0.3 mm wide, not a drawn outline
  ctx.save();
  ctx.lineJoin = 'round';
  softStrokes(() => detachPath(ctx, L, false), '240,232,226', [[0.36, 0.05], [0.24, 0.06], [0.12, 0.07]]);
  ctx.restore();
}

function paintVitreous(ctx: Ctx, L: FundusLayout, S: number): void {
  const vit = L.post.vitreous;
  const rng = createRng(L.seed).fork('vit');
  const { a } = L;
  const softStroke = (path: () => void, rgb: string, wMm: number, alpha: number) => {
    for (const [k, al] of [[1.6, 0.22], [1.2, 0.26], [0.8, 0.32], [0.45, 0.38]] as const) {
      ctx.strokeStyle = `rgba(${rgb},${(alpha * al).toFixed(3)})`;
      ctx.lineWidth = wMm * U * k;
      ctx.beginPath();
      path();
      ctx.stroke();
    }
  };
  ctx.save();
  switch (vit) {
    case 'hemorrhage': {
      // blood in the gel scatters the view: everything behind it loses its detail
      // (one blur of the finished picture — into the cached world texture, or once per settled view)
      const canvas = (ctx as { canvas?: unknown }).canvas;
      if ('filter' in ctx && canvas && typeof ctx.getTransform === 'function') {
        const m = ctx.getTransform();
        const dev = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)); // device px per world unit
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = `blur(${Math.min(36, Math.max(2, 0.11 * U * dev)).toFixed(1)}px)`;
        try {
          ctx.drawImage(canvas as CanvasImageSource, 0, 0);
        } catch {
          /* tainted or unsupported source: keep the sharp image */
        }
        ctx.filter = 'none';
        ctx.restore();
      }
      // blood absorbs green and blue: filter what shows through (else the pale disc, veiled in red,
      // reads as a grey patch instead of a dim, reddened disc)
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(255,150,128)';
      ctx.fillRect(-1, -1, 3, 3);
      ctx.globalCompositeOperation = 'source-over';
      // a red haze, densest below where the blood settles
      const hz = ctx.createLinearGradient(0, 0, 0, 1);
      hz.addColorStop(0, 'rgba(118,14,10,0.36)');
      hz.addColorStop(0.55, 'rgba(112,12,10,0.52)');
      hz.addColorStop(1, 'rgba(92,8,8,0.76)');
      ctx.fillStyle = hz;
      ctx.fillRect(-1, -1, 3, 3);
      for (let i = 0; i < 9; i++) {
        const x = rng.float(0.2, 0.8);
        const y = rng.float(0.45, 0.95);
        const r = rng.float(0.1, 0.24);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(70,4,6,0.6)');
        g.addColorStop(0.5, 'rgba(70,4,6,0.3)');
        g.addColorStop(1, 'rgba(70,4,6,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      // boat-shaped preretinal haemorrhage with a flat fluid level
      const bx = (a.fovea.x + a.disc.x) / 2;
      const by = a.fovea.y - 2.2 * U;
      const bg = ctx.createLinearGradient(0, by, 0, by + 0.8 * U);
      bg.addColorStop(0, 'rgba(150,26,18,0.82)');
      bg.addColorStop(0.2, 'rgba(128,12,10,0.92)');
      bg.addColorStop(1, 'rgba(84,4,6,0.95)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(bx - 1.2 * U, by);
      ctx.lineTo(bx + 1.2 * U, by);
      ctx.quadraticCurveTo(bx, by + 1.6 * U, bx - 1.2 * U, by);
      ctx.fill();
      break;
    }
    case 'weiss-ring': {
      // a thin glial ring floating in front of the disc: translucent, out of focus (soft-edged),
      // with a faint shadow just below it
      const x = a.disc.x - a.nasal * 0.04;
      const y = a.disc.y - 0.03;
      const wr = createRng(L.seed).fork('weiss');
      const wob = Array.from({ length: 12 }, () => 1 + wr.float(-0.035, 0.035));
      const ring = (ox: number, oy: number, arc: number) => () => {
        const pts: [number, number][] = [];
        const n = 36;
        for (let i = 0; i <= Math.round(n * arc); i++) {
          const th = (i / n) * TAU;
          const f = (i / n) * 12;
          const k0 = wob[Math.floor(f) % 12]!;
          const k = k0 + (wob[(Math.floor(f) + 1) % 12]! - k0) * (f - Math.floor(f));
          const ex = Math.cos(th) * 0.045 * k;
          const ey = Math.sin(th) * 0.036 * k;
          pts.push([x + ox + ex * Math.cos(0.4) - ey * Math.sin(0.4), y + oy + ex * Math.sin(0.4) + ey * Math.cos(0.4)]);
        }
        smoothOpenPath(ctx, pts);
      };
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      softStroke(ring(0.006, 0.011, 1), '34,18,14', 0.17, 0.2);
      softStroke(ring(0, 0, 0.95), '236,230,222', 0.13, 0.5);
      break;
    }
    case 'floaters':
    case 'pigment-shafer':
    case 'cells': {
      if (vit === 'cells') {
        ctx.fillStyle = 'rgba(235,225,220,0.22)';
        ctx.fillRect(-1, -1, 3, 3);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < (vit === 'floaters' ? 5 : 2); i++) {
        let x = rng.float(0.25, 0.75);
        let y = rng.float(0.25, 0.75);
        let h = rng.float(0, TAU);
        const wMm = rng.float(0.12, 0.3);
        const pts: [number, number][] = [[x, y]];
        for (let k = 0; k < 14; k++) {
          h += rng.float(-0.5, 0.5);
          x += Math.cos(h) * 0.012;
          y += Math.sin(h) * 0.012;
          pts.push([x, y]);
        }
        softStroke(() => smoothOpenPath(ctx, pts), '40,25,25', wMm, 0.3);
      }
      if (vit === 'pigment-shafer') {
        for (let i = 0; i < 120; i++) {
          ctx.fillStyle = 'rgba(70,40,20,0.55)';
          ctx.beginPath();
          ctx.arc(rng.float(0.1, 0.9), rng.float(0.1, 0.9), Math.max(0.02 * U, 0.6 / S), 0, TAU);
          ctx.fill();
        }
      }
      break;
    }
  }
  ctx.restore();
}

/**
 * Flash illumination falls off toward the periphery, and it does so for
 * everything in the picture — vessels and lesions as well as the background.
 */
function paintIllumination(ctx: Ctx, L: FundusLayout): void {
  const { a } = L;
  const cx = (a.fovea.x + a.disc.x) / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const g = ctx.createRadialGradient(cx, a.fovea.y, 0.02, cx, 0.5, 0.62);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.42, '#fbf6f0');
  g.addColorStop(0.75, '#cdb2a5');
  g.addColorStop(1, '#96736a');
  ctx.fillStyle = g;
  ctx.fillRect(-0.5, -0.5, 2, 2);
  ctx.restore();
}

/**
 * Red-free (green) filter, from the green channel: v = 0.05R + 0.9G + 0.05B,
 * black point 8 %, a little gamma, green-grey tint. Blood and vessels go
 * near-black, exudates and the nerve-fibre layer stay bright. Done with
 * whole-canvas blend fills only — no pixel read-back.
 */
function redFreeFilter(ctx: Ctx, w: number, h: number): void {
  ctx.save();
  const pass = (op: GlobalCompositeOperation, fill: string) => {
    ctx.globalCompositeOperation = op;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
  };
  pass('multiply', 'rgb(28,255,76)'); // luminance is now 0.656 × v
  pass('saturation', '#808080'); // → neutral grey of that luminance
  pass('color-dodge', 'rgb(104,104,104)'); // ÷ 0.59 → v, a little over-exposed as these plates are
  pass('color-burn', 'rgb(235,235,235)'); // black point: (v − 0.08) / 0.92
  pass('soft-light', 'rgb(159,159,159)'); // ≈ gamma 0.85
  pass('multiply', 'rgb(209,255,219)'); // tint (0.82, 1, 0.86)
  ctx.restore();
}

/** All world layers, under the world→canvas transform. No camera optics. */
function paintWorld(ctx: Ctx, w: number, h: number, L: FundusLayout, view: FundusViewport, redFree: boolean, vitreous: boolean): void {
  const S = viewScale(w, h, view);
  const bounds = [view.cx - w / 2 / S, view.cy - h / 2 / S, view.cx + w / 2 / S, view.cy + h / 2 / S] as const;
  ctx.save();
  ctx.translate(w / 2 - view.cx * S, h / 2 - view.cy * S);
  ctx.scale(S, S);
  paintBackground(ctx, L, redFree);
  paintChoroid(ctx, L, redFree);
  paintMacula(ctx, L);
  paintNfl(ctx, L, S, redFree);
  paintDetail(ctx, S, -0.5, -0.5, 2, 2);
  paintFovealReflex(ctx, L, S);
  for (const l of L.lesions) if (DEEP.has(l.type)) paintLesion(ctx, l, L, S);
  paintDisc(ctx, L, S);
  paintVessels(ctx, L, S, { bounds });
  paintCupVeil(ctx, L);
  paintStemShadow(ctx, L);
  paintDiscOedemaVeil(ctx, L, S);
  for (const l of L.lesions) if (!DEEP.has(l.type)) paintLesion(ctx, l, L, S);
  paintDetachment(ctx, L, S, bounds);
  paintIllumination(ctx, L);
  if (vitreous) paintVitreous(ctx, L, S);
  ctx.restore();
}

export interface FundusOptics {
  /** circular camera aperture with a black surround */
  frame: boolean;
  zoom: number;
  /** convert what `world` painted to red-free (leave false when it is already converted) */
  redFree?: boolean;
  /** sensor grain over the picture (default true; off when `world` blits a texture that already carries it) */
  grain?: boolean;
}

/** Edge fall-off (and, with a frame, the soft aperture edge) drawn directly: only darkens. */
function paintFalloff(ctx: Ctx, w: number, h: number, frame: boolean): void {
  const R = (Math.min(w, h) / 2) * 0.985;
  if (frame) {
    // brightness falls away over the last tenth of the field
    const vg = ctx.createRadialGradient(w / 2, h / 2, R * 0.5, w / 2, h / 2, R);
    vg.addColorStop(0, 'rgba(6,0,0,0)');
    vg.addColorStop(0.6, 'rgba(6,0,0,0.04)');
    vg.addColorStop(0.84, 'rgba(6,0,0,0.2)');
    vg.addColorStop(1, 'rgba(6,0,0,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    // soft aperture edge
    const eg = ctx.createRadialGradient(w / 2, h / 2, R * 0.94, w / 2, h / 2, R * 1.005);
    eg.addColorStop(0, 'rgba(0,0,0,0)');
    eg.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, R * 1.01, 0, TAU);
    ctx.fill();
  } else {
    const vg = ctx.createRadialGradient(w / 2, h / 2, R * 0.6, w / 2, h / 2, Math.hypot(w, h) / 2);
    vg.addColorStop(0, 'rgba(8,0,0,0)');
    vg.addColorStop(1, 'rgba(8,0,0,0.42)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }
}

// The fall-off depends only on the view's shape, so it is kept as one small overlay per
// aspect ratio and laid over each frame with a single drawImage (a pan/zoom frame is then
// one texture blit plus this).
const falloffCache = new Map<string, HTMLCanvasElement | OffscreenCanvas | null>();
function falloffOverlay(w: number, h: number, frame: boolean): HTMLCanvasElement | OffscreenCanvas | null {
  const k = 384 / Math.max(w, h);
  const ow = Math.max(8, Math.round(w * k));
  const oh = Math.max(8, Math.round(h * k));
  const key = `${frame ? 'f' : 'n'}|${ow}x${oh}`;
  if (falloffCache.has(key)) return falloffCache.get(key)!;
  const c = makeCanvas(ow, oh);
  if (c) paintFalloff(c.ctx, ow, oh, frame);
  while (falloffCache.size >= 6) falloffCache.delete(falloffCache.keys().next().value as string);
  falloffCache.set(key, c ? c.canvas : null);
  return c ? c.canvas : null;
}

/**
 * The camera around a fundus image: black surround, optional aperture, then —
 * over whatever `world` paints into (0,0,w,h) — red-free conversion, edge
 * fall-off and sensor grain. The fall-off belongs to the camera, not to the
 * retina: at the aperture it is always there; without one it fades out as the
 * view zooms in, so magnified views have no dark rim.
 */
export function composeFundus(ctx: CanvasRenderingContext2D, w: number, h: number, o: FundusOptics, world: () => void): void {
  const R = (Math.min(w, h) / 2) * 0.985;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  if (o.frame) {
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, R, 0, TAU);
    ctx.clip();
  }
  world();
  if (o.redFree) redFreeFilter(ctx, w, h);
  const k = o.frame ? 1 : clamp01((3 - o.zoom) / 2);
  if (k > 0.01) {
    ctx.globalAlpha = k;
    const overlay = falloffOverlay(w, h, o.frame);
    if (overlay) {
      ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(overlay as CanvasImageSource, 0, 0, w, h);
    } else {
      paintFalloff(ctx, w, h, o.frame);
    }
    ctx.globalAlpha = 1;
  }
  if (o.grain ?? true) paintGrain(ctx, w, h);
  ctx.restore();
}

function paintGrain(ctx: Ctx, w: number, h: number): void {
  const grain = grainPattern(ctx, 0.05);
  if (!grain) return;
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = grain;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * Paint a fundus into (0,0,w,h). Returns the FundusMap (normalised world
 * coordinates; use fundusToCanvas / canvasToFundus with the same view).
 */
export function paintFundus(ctx: CanvasRenderingContext2D, w: number, h: number, post: PosteriorSegment, opts: PaintFundusOptions): FundusMap {
  const view: FundusViewport = opts.view ?? { cx: 0.5, cy: 0.5, zoom: 1 };
  const L = layoutFor(post, opts.eye, opts.seed);
  const map = layoutToMap(L, view);
  composeFundus(ctx, w, h, { frame: opts.frame ?? true, zoom: view.zoom, redFree: opts.redFree }, () =>
    paintWorld(ctx, w, h, L, view, !!opts.redFree, opts.vitreous ?? true));
  return map;
}

/**
 * The whole world square painted into (0,0,size,size) with no camera optics:
 * the texture a viewer pans and zooms (it then applies composeFundus, with
 * `grain: false`, around each blit). Red-free, if asked for, is baked in —
 * converted once here.
 */
export function paintFundusTexture(ctx: CanvasRenderingContext2D, size: number, post: PosteriorSegment, opts: Pick<PaintFundusOptions, 'eye' | 'seed' | 'redFree' | 'vitreous'>): void {
  const L = layoutFor(post, opts.eye, opts.seed);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.clip();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  paintWorld(ctx, size, size, L, { cx: 0.5, cy: 0.5, zoom: 1 }, !!opts.redFree, opts.vitreous ?? true);
  if (opts.redFree) redFreeFilter(ctx, size, size);
  // sensor grain rides along in the texture, so a pan/zoom frame need not blend it again
  paintGrain(ctx, size, size);
  ctx.restore();
}

/** The map alone (no canvas) — for hit-testing / scoring logic and tests. */
export function fundusMap(post: PosteriorSegment, eye: PaintFundusOptions['eye'], seed: number, view: FundusViewport = { cx: 0.5, cy: 0.5, zoom: 1 }): FundusMap {
  return layoutToMap(layoutFor(post, eye, seed), view);
}
