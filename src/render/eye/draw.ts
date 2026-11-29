/**
 * drawEye — the clinical close-up of one eye. Layers, back to front:
 * skin → (fissure clip: sclera & conjunctiva → caruncle → iris/pupil/lens → cornea & AC
 * findings → lid shadows, tear meniscus) → lid margins & lashes → lighting →
 * fluorescein (cobalt) → corneal reflections (window / penlight / Hirschberg).
 *
 * The eye is repainted every frame, so the static, expensive pictures (skin, the globe with its
 * vessels, the iris, the caruncle, a pterygium) are cached layers; only what follows the lids,
 * the light and the tear film is painted per frame.
 */
import { grainPattern, noiseFill, softStroke } from './color';
import { drawCornealFindings, drawLensInPupil, drawStain } from './cornea';
import { eyeGeometry, type EyeGeometry } from './geometry';
import { drawCaruncle, drawGlobe, drawPterygium } from './globe';
import { drawIrisTexture, paintIris, type IrisPaintOptions } from './iris';
import { drawLayer } from './layers';
import { drawLidLesionsOver, drawLidLesionsUnder } from './lid-lesions';
import { drawLidMargins, drawLidShadows, drawSkin, drawStringyMucus, fillAll, fissurePath, lidCurves } from './lids';
import { drawPalpebralConj } from './palpebral';
import { drawSlitBeam, type SlitBeam } from './slit';
import { drawEvertedTarsus } from './tarsal';
import type { EyeState } from './types';

const TAU = Math.PI * 2;

const LENS_BRIGHTNESS: Record<EyeState['lighting'], number> = { room: 0.75, penlight: 1.15, slit: 0.5, cobalt: 0.35, dim: 0.45 };

function drawIrisLayer(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const R = g.irisR;
  const u = g.pxmm;
  ctx.save();
  ctx.translate(g.ix, g.iy);
  ctx.scale(g.foreX, g.foreY);
  const opts: IrisPaintOptions = {
    color: s.irisColor, seed: s.irisSeed, pupilShape: s.pupilShape ?? 'round',
    rubeosis: s.irisNeovascularization, nevus: s.irisNevus,
  };
  const iris = (c: CanvasRenderingContext2D) => {
    if (!drawIrisTexture(c, 0, 0, R, g.pupilR, opts)) paintIris(c, 0, 0, R, g.pupilR, opts);
  };
  const haze = Math.round(Math.min(1, s.cornealHaze) * 20) / 20;
  if (haze > 0.15) {
    // a steamy cornea blurs the iris detail: keep a low-resolution copy and let the blit soften it
    const blur = haze * R * 0.018;
    const key = ['hazy-iris', R.toFixed(2), (Math.round(g.pupilR * 2) / 2).toFixed(1), opts.color, opts.seed, opts.pupilShape, opts.rubeosis ? 1 : 0, opts.nevus ? 1 : 0, haze].join('|');
    drawLayer(ctx, key, { x: -R - 1, y: -R - 1, w: R * 2 + 2, h: R * 2 + 2 }, iris, { res: 1 / Math.max(1, blur * 1.7) });
  } else iris(ctx);

  drawLensInPupil(ctx, s, u, g.pupilR, LENS_BRIGHTNESS[s.lighting]);

  // limbus: translucent sclera overlaps the clear cornea in a soft 0.5–1 mm grey-white transition,
  // wider above and below (the visible cornea is horizontally oval). No dark edge: the dark limbal
  // ring belongs to the iris periphery.
  ctx.save();
  const oval = 0.95;
  ctx.scale(1, oval);
  const r0 = R - u * 0.22;
  const r1 = R / oval + u * 0.5;
  const at = (r: number) => Math.max(0, Math.min(1, (r - r0) / (r1 - r0)));
  const lim = ctx.createRadialGradient(0, 0, r0, 0, 0, r1);
  lim.addColorStop(0, 'rgba(170,178,190,0)');
  lim.addColorStop(at(R - u * 0.04), 'rgba(190,196,204,0.4)');
  lim.addColorStop(at(R + u * 0.1), 'rgba(228,226,224,0.56)');
  lim.addColorStop(at(R + u * 0.34), 'rgba(238,232,226,0.2)');
  lim.addColorStop(1, 'rgba(238,232,226,0)');
  ctx.fillStyle = lim;
  ctx.beginPath();
  ctx.arc(0, 0, r1, 0, TAU);
  ctx.arc(0, 0, r0, 0, TAU, true);
  ctx.fill('evenodd');
  ctx.restore();

  drawCornealFindings(ctx, s, u, R);

  // corneal dome: the wet surface faintly mirrors the bright surroundings, mostly over its upper half
  const dome = ctx.createRadialGradient(-R * 0.3, -R * 0.45, R * 0.1, 0, -R * 0.1, R * 1.02);
  dome.addColorStop(0, 'rgba(255,255,255,0.09)');
  dome.addColorStop(0.6, 'rgba(255,255,255,0.035)');
  dome.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = dome;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function applyLighting(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState): void {
  const { ix, iy, pxmm, cx, cy } = g;
  ctx.save();
  switch (s.lighting) {
    case 'room': {
      // bright, diffuse, warm-neutral: only a light, warm fall-off toward the corners
      const v = ctx.createRadialGradient(cx - pxmm * 3, cy - pxmm * 3, pxmm * 7, cx, cy, pxmm * 23);
      v.addColorStop(0, 'rgba(45,28,22,0)');
      v.addColorStop(0.6, 'rgba(45,28,22,0.08)');
      v.addColorStop(1, 'rgba(45,28,22,0.25)');
      ctx.fillStyle = v;
      fillAll(ctx, g);
      break;
    }
    case 'penlight': {
      // a pool of warm halogen light centred on the cornea, falling off over the lids
      ctx.globalCompositeOperation = 'multiply';
      const v = ctx.createRadialGradient(ix, iy, pxmm * 2.5, ix, iy, pxmm * 16);
      v.addColorStop(0, 'rgb(255,238,215)');
      v.addColorStop(0.18, 'rgb(244,222,198)');
      v.addColorStop(0.38, 'rgb(196,170,156)');
      v.addColorStop(0.6, 'rgb(136,116,112)');
      v.addColorStop(0.82, 'rgb(78,64,68)');
      v.addColorStop(1, 'rgb(46,36,44)');
      ctx.fillStyle = v;
      fillAll(ctx, g);
      // dither the fall-off so it does not band on the skin
      noiseFill(ctx, 'fine', g.cx - pxmm * 24, g.cy - pxmm * 16, pxmm * 48, pxmm * 32, 1, 0.045);
      ctx.globalCompositeOperation = 'screen';
      const w = ctx.createRadialGradient(ix, iy, 0, ix, iy, pxmm * 8);
      w.addColorStop(0, 'rgba(255,235,200,0.12)');
      w.addColorStop(1, 'rgba(255,235,200,0)');
      ctx.fillStyle = w;
      fillAll(ctx, g);
      break;
    }
    case 'dim': {
      // room lights off: neutral low key
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(78,74,72)';
      fillAll(ctx, g);
      break;
    }
    case 'slit': {
      // the lamp's low diffuse fill: neutral, lids and sclera at about a tenth of full brightness
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(34,33,36)';
      fillAll(ctx, g);
      break;
    }
    case 'cobalt': {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(60,80,215)';
      fillAll(ctx, g);
      ctx.globalCompositeOperation = 'source-over';
      const v = ctx.createRadialGradient(ix, iy, pxmm * 4, ix, iy, pxmm * 18);
      v.addColorStop(0, 'rgba(10,14,60,0.1)');
      v.addColorStop(1, 'rgba(6,8,40,0.7)');
      ctx.fillStyle = v;
      fillAll(ctx, g);
      break;
    }
  }
  ctx.restore();
}

const frac = (x: number) => x - Math.floor(x);
const hash = (i: number, seed: number) => frac(Math.sin(i * 127.1 + seed * 311.7) * 43758.5453);

function drawReflections(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState, t: number): void {
  const { pxmm, ix, iy, irisR } = g;
  if (s.lidAperture < 0.12) return;
  const haze = Math.max(0, Math.min(1, s.cornealHaze));
  const shimmer = Math.sin(t * 1.9) * 0.04 * pxmm;
  if (s.lighting === 'room') {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ix, iy, irisR * g.foreX * 1.02, irisR * g.foreY * 1.02, 0, 0, TAU);
    ctx.clip();
    // the window: one small, bright catch-light on the upper paracentral cornea, bowed by the dome
    const base = g.reflex ?? { x: ix, y: iy };
    const wx = base.x - pxmm * 1.7 + shimmer;
    const wy = base.y - pxmm * 1.9;
    const a = 0.9 * (1 - 0.7 * haze);
    const W = pxmm * 0.92;
    const H = pxmm * 0.72;
    ctx.save();
    ctx.translate(wx, wy);
    ctx.transform(1, 0.06, -0.1, 1, 0, 0);
    ctx.shadowColor = `rgba(255,255,255,${(a * 0.8).toFixed(3)})`;
    if (haze <= 0.15) {
      const gap = Math.max(0.6, pxmm * 0.07);
      ctx.shadowBlur = pxmm * 0.1 * ctxScale(ctx);
      // brightest at the centre, a little weaker at the panes' outer edges
      const wg = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.62);
      wg.addColorStop(0, `rgba(255,255,255,${a})`);
      wg.addColorStop(1, `rgba(255,255,255,${a * 0.66})`);
      ctx.fillStyle = wg;
      for (const [qx, qy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const x = -W / 2 + qx * (W / 2 + gap / 2);
        const y = -H / 2 + qy * (H / 2 + gap / 2);
        ctx.beginPath();
        ctx.roundRect?.(x, y, W / 2 - gap / 2, H / 2 - gap / 2, pxmm * 0.05);
        if (!ctx.roundRect) ctx.rect(x, y, W / 2 - gap / 2, H / 2 - gap / 2);
        ctx.fill();
      }
    } else {
      // corneal oedema: the reflex is dull and broken up into irregular fragments
      ctx.shadowBlur = pxmm * (0.12 + 0.3 * haze) * ctxScale(ctx);
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      const n = 6 + Math.round(haze * 4);
      for (let i = 0; i < n; i++) {
        const fx = (hash(i, s.irisSeed) - 0.5) * W * (1.1 + haze * 0.9);
        const fy = (hash(i + 40, s.irisSeed) - 0.5) * H * (1.1 + haze * 0.9);
        const fr = pxmm * (0.07 + 0.11 * hash(i + 80, s.irisSeed));
        ctx.beginPath();
        ctx.ellipse(fx, fy, fr * (1 + hash(i + 120, s.irisSeed)), fr, hash(i + 160, s.irisSeed) * 3, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
    // secondary soft highlight lower-right (fill light)
    const fa = 0.13 * (1 - 0.5 * haze);
    const f = ctx.createRadialGradient(ix + pxmm * 2.2, iy + pxmm * 2.6, 0, ix + pxmm * 2.2, iy + pxmm * 2.6, pxmm * 1.4);
    f.addColorStop(0, `rgba(255,255,255,${fa})`);
    f.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = f;
    ctx.fillRect(ix, iy, pxmm * 5, pxmm * 5);
    ctx.restore();
  }

  // Hirschberg reflex (penlight / dim / cobalt) — a crisp catch-light; in the dim room it is the only one
  if (g.reflex && s.lighting !== 'room' && s.lighting !== 'slit') {
    const { x, y } = g.reflex;
    const col = s.lighting === 'cobalt' ? '170,190,255' : '255,255,255';
    const k = s.lighting === 'dim' ? 0.7 : 1;
    // through a steamy cornea the reflex is blurred and dull
    const dull = haze > 0.4 ? (haze - 0.4) / 0.6 : 0;
    const gr = pxmm * (1.1 + 0.9 * dull) * k;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, gr);
    glow.addColorStop(0, `rgba(${col},${0.9 - 0.3 * dull})`);
    glow.addColorStop(0.25 + 0.2 * dull, `rgba(${col},${0.35 + 0.1 * dull})`);
    glow.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, gr, 0, TAU);
    ctx.fill();
    if (dull > 0) {
      ctx.fillStyle = `rgba(${col},${0.55 - 0.2 * dull})`;
      for (let i = 0; i < 5; i++) {
        const a = hash(i, s.irisSeed + 3) * TAU;
        const d = pxmm * (0.25 + 0.45 * hash(i + 9, s.irisSeed + 3)) * (0.6 + dull);
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(1, pxmm * 0.09), 0, TAU);
        ctx.fill();
      }
    }
    ctx.fillStyle = `rgba(${col},${1 - 0.55 * dull})`;
    ctx.beginPath();
    ctx.arc(x + shimmer * 0.3, y, Math.max(1.5, pxmm * 0.22 * k) * (1 + 0.5 * dull), 0, TAU);
    ctx.fill();
  }
}

/** shadowBlur is in device pixels and ignores the transform: scale it by hand. */
function ctxScale(ctx: CanvasRenderingContext2D): number {
  try {
    const m = ctx.getTransform?.();
    if (m) {
      const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
      if (Number.isFinite(k) && k > 0) return k;
    }
  } catch {
    /* ignore */
  }
  return 1;
}

function drawScene(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState, t: number, w: number, h: number): void {
  drawSkin(ctx, g, s, w, h);
  // lid lumps and vesicles sit on the skin of a lid in place; the everted lid shows its conjunctival face
  if (!g.tarsus) drawLidLesionsUnder(ctx, g, s);
  ctx.save();
  ctx.beginPath();
  fissurePath(ctx, g);
  ctx.clip();
  drawGlobe(ctx, g, s);
  drawCaruncle(ctx, g, s);
  drawIrisLayer(ctx, g, s);
  if (s.pterygium) drawPterygium(ctx, g, s.irisSeed);
  drawPalpebralConj(ctx, g, s);
  // (in the down-gaze of an everted lid the strands would lie across the cornea: left out)
  if (s.discharge === 'stringy' && !g.tarsus) drawStringyMucus(ctx, g);
  drawLidShadows(ctx, g, s, t);
  ctx.restore();
  drawLidMargins(ctx, g, s);
  if (g.tarsus) drawEvertedTarsus(ctx, g, s);
  else drawLidLesionsOver(ctx, g, s);
}

/**
 * Paint a clinically faithful eye close-up filling (0,0,w,h).
 * `t` (seconds) drives tear-film shimmer and AC cell drift in slit views.
 */
export function drawEye(ctx: CanvasRenderingContext2D, w: number, h: number, s: EyeState, t = 0): void {
  const g = eyeGeometry(w, h, s);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  drawScene(ctx, g, s, t, w, h);
  applyLighting(ctx, g, s);
  if (s.lighting === 'slit') {
    ctx.save();
    ctx.beginPath();
    fissurePath(ctx, g);
    ctx.clip();
    drawSlitBeam(ctx, g, s, { x: -0.25 * g.nasal, width: 1.2, angleDeg: 40 * g.nasal }, t);
    ctx.restore();
  }
  if (s.lighting === 'cobalt') {
    ctx.save();
    ctx.beginPath();
    fissurePath(ctx, g);
    ctx.clip();
    ctx.translate(g.ix, g.iy);
    ctx.scale(g.foreX, g.foreY);
    drawStain(ctx, s, g.pxmm, g.irisR, t);
    ctx.restore();
    // fluorescein pools in the tear meniscus along both lid margins (drawStain paints the film over
    // the cornea). Source-over, so it stays yellow-green on the blue scene.
    ctx.save();
    ctx.beginPath();
    fissurePath(ctx, g);
    ctx.clip();
    const { upper, lower } = lidCurves(g);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const lo = lower.slice(7, -3).map(([x, y]) => [x, y - g.pxmm * 0.16] as [number, number]);
    const up = upper.slice(3, -8).map(([x, y]) => [x, y + g.pxmm * 0.1] as [number, number]);
    softStroke(ctx, lo, g.pxmm * 0.8, [150, 255, 80], 0.2, 2);
    softStroke(ctx, lo, g.pxmm * 0.34, [176, 255, 84], 0.62, 2);
    softStroke(ctx, up, g.pxmm * 0.22, [168, 255, 80], 0.4, 2);
    ctx.restore();
  }
  ctx.save();
  ctx.beginPath();
  fissurePath(ctx, g);
  ctx.clip();
  drawReflections(ctx, g, s, t);
  ctx.restore();
  const grain = grainPattern(ctx, 0.05);
  if (grain) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Slit-lamp optical section: the eye under dark-room slit illumination with the
 * given beam (see SlitBeam). Use beam.x ≈ ±0.95, width 0.15, angle 60 for a
 * Van Herick estimate; a central 0.2 mm conical/1 mm beam for cells & flare.
 */
export function drawSlitSection(ctx: CanvasRenderingContext2D, w: number, h: number, s: EyeState, beam: SlitBeam, t = 0): void {
  const st: EyeState = { ...s, lighting: 'slit' };
  const g = eyeGeometry(w, h, st);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.fillStyle = '#050307';
  ctx.fillRect(0, 0, w, h);
  const mag = Math.max(1, beam.mag ?? 1);
  if (mag > 1) {
    // magnify around the point where the beam meets the cornea
    const fx = g.ix + Math.max(-1, Math.min(1, beam.x)) * g.irisR * g.foreX;
    const shift = Math.sign(beam.angleDeg || 1) * g.pxmm * 0.8;
    ctx.translate(w / 2, h / 2);
    ctx.scale(mag, mag);
    ctx.translate(-(fx + shift), -g.iy);
  }
  drawScene(ctx, g, st, t, w, h);
  applyLighting(ctx, g, st);
  ctx.save();
  ctx.beginPath();
  fissurePath(ctx, g);
  ctx.clip();
  drawSlitBeam(ctx, g, st, beam, t);
  ctx.restore();
  ctx.restore();
}

export type { SlitBeam };
