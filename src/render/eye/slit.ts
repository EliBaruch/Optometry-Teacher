/**
 * Slit-lamp optical section overlay, in the same geometry as drawEye.
 * Light from the side (angleDeg) makes deeper structures appear displaced away
 * from the source: cornea (parallelepiped / optic section) → dark anterior
 * chamber (flare haze + drifting cells) → iris band or lens section.
 * The peripheral AC gap vs corneal thickness reproduces the Van Herick grade.
 */
import { createRng } from '@core';
import { hexToRgb, mix, rgba } from './color';
import { kpDots, lesionSpot, sunCellCount, vanHerickRatio } from './features';
import type { EyeGeometry } from './geometry';
import { drawIrisTexture } from './iris';
import { ANATOMY, type EyeState } from './types';

export interface SlitBeam {
  /** −1..1 across the cornea (0 = centre, ±1 = limbus), image x. */
  x: number;
  /** beam width in mm (0.1 optic section … 2–4 parallelepiped) */
  width: number;
  /** angle between illumination and viewing axis; + = light from the viewer's left */
  angleDeg: number;
  /** beam height in mm (default 8) */
  height?: number;
  /** biomicroscope magnification relative to the default framing (default 1). */
  mag?: number;
}

const RC = 7.8; // anterior corneal radius of curvature, mm
const sag = (r: number) => RC - Math.sqrt(Math.max(0, RC * RC - r * r));

/** Central AC depth for a qualitative depth grade (mm). */
export function centralAcDepthMm(d: EyeState['acDepth']): number {
  return d === 'deep' ? 3.8 : d === 'shallow' ? 2.2 : d === 'flat' ? 0.6 : ANATOMY.centralAcDepth;
}

export function cornealThicknessMm(xn: number, haze: number): number {
  const ct = ANATOMY.centralCornealThickness + (ANATOMY.peripheralCornealThickness - ANATOMY.centralCornealThickness) * xn * xn;
  return ct * (1 + Math.min(1, haze) * 0.35);
}

/** AC depth (mm) at normalised corneal position xn (0 centre, 1 limbus). Peripheral value follows Van Herick. */
export function acDepthAtMm(xn: number, s: Pick<EyeState, 'acDepth' | 'vanHerick' | 'cornealHaze'>): number {
  const a = Math.min(1, Math.abs(xn));
  const central = centralAcDepthMm(s.acDepth);
  const vh = vanHerickRatio(s.vanHerick) * cornealThicknessMm(0.95, 0);
  // the chamber reaches its peripheral (Van Herick) depth over the outer ~1.5 mm before the limbus,
  // where the optic section is placed to grade it
  const u = Math.max(0, Math.min(1, (a - 0.2) / 0.62));
  const f = u * u * (3 - 2 * u);
  return central + (vh - central) * f;
}

/** Beams up to this width (mm) are optic sections: they add nothing to the apparent section widths. */
export const OPTIC_SECTION_MM = 0.4;

/**
 * Apparent widths (mm, in the image) of the lit corneal section and the dark anterior-chamber
 * gap behind it, for a beam of `beamMm` at `angleDeg`. Both scale with sin(angle), so for an
 * optic section their ratio is exactly AC depth : corneal thickness — the Van Herick reading.
 * A wider (parallelepiped) beam widens the corneal block and eats into the gap by its excess
 * width, as it does at the lamp, which is why Van Herick is graded with a thin section.
 */
export function sectionWidths(ctMm: number, acMm: number, beamMm: number, angleDeg: number): { cornea: number; gap: number } {
  const k = Math.sin((Math.min(80, Math.abs(angleDeg)) * Math.PI) / 180);
  const fold = Math.max(0, beamMm - OPTIC_SECTION_MM);
  return { cornea: ctMm * k + fold, gap: Math.max(0, acMm * k - fold) };
}

export function drawSlitBeam(ctx: CanvasRenderingContext2D, g: EyeGeometry, s: EyeState, beam: SlitBeam, t: number): void {
  const mag = Math.max(1, beam.mag ?? 1);
  const { pxmm, ix, iy, irisR } = g;
  const R = irisR;
  const xn = Math.max(-1.15, Math.min(1.15, beam.x));
  const bx = ix + xn * R * g.foreX;
  const dir = beam.angleDeg >= 0 ? 1 : -1;
  const k = Math.sin((Math.min(80, Math.abs(beam.angleDeg)) * Math.PI) / 180);
  const bw = Math.max(0.6, beam.width * pxmm);
  const halfH = ((beam.height ?? 8) / 2) * pxmm;
  const chord = Math.sqrt(Math.max(0, R * R - (bx - ix) ** 2));
  const y0 = iy - Math.min(halfH, chord);
  const y1 = iy + Math.min(halfH, chord);
  const xm = ((bx - ix) / pxmm);
  const ct = cornealThicknessMm(Math.abs(xn), s.cornealHaze);
  const haze = Math.min(1, s.cornealHaze);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // beam scatter on the conjunctiva / lids outside the cornea (soft, warm)
  const scat = ctx.createLinearGradient(0, iy - halfH, 0, iy + halfH);
  scat.addColorStop(0, 'rgba(255,240,210,0)');
  scat.addColorStop(0.3, 'rgba(255,240,210,0.1)');
  scat.addColorStop(0.7, 'rgba(255,240,210,0.1)');
  scat.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = scat;
  ctx.fillRect(bx - bw / 2, iy - halfH, bw, halfH * 2);
  if (y1 <= y0) {
    ctx.restore();
    return;
  }

  // sample the section row by row. Offsets are measured from the source-side
  // epithelial edge (e0) away from the light: cornea [e0,e1], AC gap [e1,i0], iris/lens [i0,i1].
  const step = Math.max(1, pxmm * 0.08);
  type Row = { y: number; e0: number; e1: number; i0: number; i1: number };
  const rows: Row[] = [];
  for (let y = y0; y <= y1; y += step) {
    const ym = (y - iy) / pxmm;
    const r = Math.sqrt(xm * xm + ym * ym);
    const bow = (sag(r) - sag(Math.abs(xm))) * k * pxmm * dir; // surface curvature
    const e0 = bx + bow - (dir * bw) / 2;
    const rn = Math.min(1, r / (ANATOMY.corneaDiameter / 2));
    const sec = sectionWidths(ct, acDepthAtMm(rn, s), beam.width, beam.angleDeg);
    const e1 = e0 + dir * sec.cornea * pxmm;
    const i0 = e1 + dir * sec.gap * pxmm;
    rows.push({ y, e0, e1, i0, i1: i0 + dir * bw });
  }
  const band = (a: (r: Row) => number, b: (r: Row) => number) => {
    ctx.beginPath();
    rows.forEach((r, i) => (i ? ctx.lineTo(a(r), r.y) : ctx.moveTo(a(r), r.y)));
    for (let i = rows.length - 1; i >= 0; i--) ctx.lineTo(b(rows[i]!), rows[i]!.y);
    ctx.closePath();
  };
  const fadeY = (alpha: number, rgb: readonly [number, number, number] | number[]) => {
    const c = rgb as [number, number, number];
    const gr = ctx.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, rgba(c, 0));
    gr.addColorStop(0.22, rgba(c, alpha));
    gr.addColorStop(0.78, rgba(c, alpha));
    gr.addColorStop(1, rgba(c, 0));
    return gr;
  };
  const lineW = Math.max(1, pxmm * 0.06);

  // 1 · corneal section: stroma glow, bright epithelium/tear film, fainter endothelium
  if ('filter' in ctx) {
    ctx.save();
    ctx.filter = `blur(${(pxmm * 0.25).toFixed(1)}px)`;
    band((r) => r.e0, (r) => r.e1);
    ctx.fillStyle = fadeY(0.25 + haze * 0.3, [190, 210, 255]);
    ctx.fill();
    ctx.restore();
  }
  band((r) => r.e0, (r) => r.e1);
  ctx.fillStyle = fadeY(0.3 + haze * 0.45, [200, 215, 235]);
  ctx.fill();
  band((r) => r.e0, (r) => r.e0 + dir * lineW * 1.3);
  ctx.fillStyle = fadeY(0.95, [255, 252, 240]);
  ctx.fill();
  band((r) => r.e1 - dir * lineW * 0.7, (r) => r.e1);
  ctx.fillStyle = fadeY(0.5, [220, 235, 255]);
  ctx.fill();

  const rowAt = (yy: number) => rows[Math.min(rows.length - 1, Math.max(0, Math.round((yy - y0) / step)))]!;
  // stromal opacity crossed by the beam
  if (s.ulcer && s.ulcer !== 'none') {
    const sp = lesionSpot(s.irisSeed, s.ulcer);
    const yy = iy + sp.y * pxmm;
    if (Math.abs(sp.x - xm) < sp.r * 1.2 && yy > y0 && yy < y1) {
      const row = rowAt(yy);
      const cxp = (row.e0 + row.e1) / 2;
      const gr = ctx.createRadialGradient(cxp, yy, 0, cxp, yy, sp.r * pxmm);
      gr.addColorStop(0, 'rgba(255,255,250,0.9)');
      gr.addColorStop(1, 'rgba(255,255,250,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.ellipse(cxp, yy, Math.abs(row.e1 - row.e0), sp.r * pxmm, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // KPs on the endothelium
  if (s.keraticPrecipitates) {
    for (const d of kpDots(s.irisSeed)) {
      if (Math.abs(d.x - xm) > beam.width / 2 + 0.3) continue;
      const yy = iy + d.y * pxmm;
      if (yy < y0 || yy > y1) continue;
      ctx.fillStyle = 'rgba(255,255,245,0.95)';
      ctx.beginPath();
      ctx.arc(rowAt(yy).e1, yy, Math.max(1, d.r * pxmm * 1.4), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2 · anterior chamber: optically empty unless flare (Tyndall haze) / cells
  const acBand = () => band((r) => r.e1, (r) => r.i0);
  if (s.acFlare > 0) {
    acBand();
    ctx.fillStyle = fadeY(0.04 + s.acFlare * 0.065, [215, 225, 255]);
    ctx.fill();
  }
  const cells = sunCellCount(s.acCells);
  if (cells > 0) {
    // SUN counts are per 1×1 mm field: scale to the visible beam area
    const area = Math.max(0.2, beam.width) * ((y1 - y0) / pxmm);
    const n = Math.round(cells * Math.min(4, area));
    const rng = createRng(s.irisSeed ^ 0xce11);
    const span = y1 - y0;
    ctx.save();
    band((r) => r.e1 - dir * bw * 0.5, (r) => r.i0 + dir * bw * 0.5);
    ctx.clip();
    for (let i = 0; i < n; i++) {
      const u = rng.next(); // 0 = cornea side … 1 = iris side
      const v = (u > 0.5 ? -1 : 1) * rng.float(0.15, 0.4) * pxmm; // convection current
      const yy = y0 + ((((rng.next() * span + v * t) % span) + span) % span);
      const row = rowAt(yy);
      const x = row.e1 + (row.i0 - row.e1) * u + Math.sin(t * 1.7 + i) * pxmm * 0.03;
      ctx.fillStyle = `rgba(255,255,250,${rng.float(0.7, 1).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, yy, Math.max(0.5 / mag, pxmm * rng.float(0.018, 0.035)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3 · iris band where the beam lands on the iris; lens section through the pupil
  ctx.save();
  band((r) => r.i0, (r) => r.i1);
  ctx.clip();
  ctx.save();
  ctx.beginPath();
  ctx.rect(ix - R * 2, iy - R * 2, R * 4, R * 4);
  ctx.arc(ix, iy, g.pupilR, 0, Math.PI * 2, true);
  ctx.clip('evenodd');
  drawIrisTexture(ctx, ix, iy, R, g.pupilR, { color: s.irisColor, seed: s.irisSeed, pupilShape: s.pupilShape ?? 'round' });
  ctx.fillStyle = fadeY(0.3, mix(hexToRgb(s.irisColor), [255, 240, 220], 0.45));
  ctx.fillRect(ix - R * 2, y0, R * 4, y1 - y0);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(ix, iy, g.pupilR, 0, Math.PI * 2);
  ctx.clip();
  const o = Math.max(0, Math.min(1, s.lensOpacity));
  const nuclear = s.lensType === 'nuclear';
  ctx.fillStyle = fadeY(0.16 + (nuclear ? o * 0.4 : s.lensType === 'none' ? 0 : 0.08), nuclear ? mix([200, 210, 230], [220, 165, 70], 0.3 + o * 0.6) : [190, 205, 235]);
  ctx.fillRect(ix - R, y0, R * 2, y1 - y0);
  band((r) => r.i0, (r) => r.i0 + dir * lineW);
  ctx.fillStyle = fadeY(0.8, [240, 245, 255]);
  ctx.fill();
  if (s.lensType === 'cortical' && o > 0) {
    const rng = createRng(s.irisSeed ^ 0xc0e7);
    for (let i = 0; i < 5 + o * 8; i++) {
      const yy = rng.float(y0, y1);
      ctx.fillStyle = `rgba(255,255,250,${(0.4 + o * 0.5).toFixed(2)})`;
      ctx.fillRect(ix - R, yy, R * 2, Math.max(1, pxmm * rng.float(0.05, 0.18)));
    }
  }
  ctx.restore();

  // 4 · gravity levels in the AC catch the beam
  for (const [frac, col] of [[s.hypopyon ?? 0, [255, 250, 235]], [s.hyphema ?? 0, [210, 40, 40]]] as const) {
    if (frac <= 0) continue;
    const top = iy + R - frac * 2 * R;
    ctx.save();
    acBand();
    ctx.clip();
    ctx.fillStyle = rgba(col as [number, number, number], 0.75);
    ctx.fillRect(ix - R * 2, top, R * 4, R * 2);
    ctx.restore();
  }
  ctx.restore();

  // specular reflection of the beam on the tear film
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = fadeY(0.25, [255, 255, 255]);
  ctx.globalAlpha = 0.5;
  ctx.fillRect(rows[0] ? rows[0].e0 - dir * pxmm * 0.25 : bx, y0, Math.max(1, bw * 0.3), y1 - y0);
  ctx.restore();
}
