import { describe, expect, it } from 'vitest';
import { buildFindings, type StainPattern } from '@core';
import { acDepthAtMm, centralAcDepthMm, cornealThicknessMm, OPTIC_SECTION_MM, sectionWidths } from './slit';
import { kpDots, lesionSpot, stainGeometry, sunCellCount, vanHerickRatio } from './features';
import { eyeStateFromFindings } from './findings';
import { autoReflexMm, eyeGeometry, HIRSCHBERG_PD_PER_MM, nasalSign, prismToGaze } from './geometry';
import { eyeState } from './types';
import { drawEye, drawSlitSection } from './draw';
import { lidCurves } from './lids';
import { lumpAt, vesicleSites } from './lid-lesions';
import { bandDepth, follicleSites, papillaSites } from './palpebral';
import { lidYAt } from './geometry';

const ALL_STAINS: Record<StainPattern, true> = {
  'none': true, 'inferior-punctate': true, 'diffuse-punctate': true, 'linear-abrasion': true, 'dendritic': true,
  'round-ulcer': true, 'vertical-linear-scratches': true, 'interpalpebral': true, 'focal': true,
};

const centroid = (pts: [number, number][]) => pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);

describe('corneal feature geometry', () => {
  it('produces geometry for every fluorescein pattern (and nothing for none)', () => {
    for (const p of Object.keys(ALL_STAINS) as StainPattern[]) {
      const g = stainGeometry(p, 17);
      const n = g.dots.length + g.lines.length + g.blobs.length;
      if (p === 'none') expect(n).toBe(0);
      else expect(n, p).toBeGreaterThan(0);
      // everything stays on the cornea (radius 5.75 mm)
      const pts = [...g.dots.map((d) => [d.x, d.y]), ...g.lines.flatMap((l) => l.pts), ...g.blobs.flatMap((b) => b.pts)];
      for (const [x, y] of pts) expect(Math.hypot(x!, y!), p).toBeLessThan(6.2);
    }
  });

  it('stains the ulcer and the foreign body exactly where they are drawn in white light', () => {
    for (const seed of [1, 7, 99]) {
      const ulcer = lesionSpot(seed, 'ulcer');
      const [ux, uy] = centroid(stainGeometry('round-ulcer', seed).blobs[0]!.pts);
      expect(Math.hypot(ux - ulcer.x, uy - ulcer.y)).toBeLessThan(0.2);
      const fb = lesionSpot(seed, 'fb');
      const [fx, fy] = centroid(stainGeometry('focal', seed).blobs[0]!.pts);
      expect(Math.hypot(fx - fb.x, fy - fb.y)).toBeLessThan(0.15);
    }
  });

  it('keeps punctate patterns in their anatomical distribution', () => {
    const inf = stainGeometry('inferior-punctate', 3).dots;
    expect(inf.every((d) => d.y > 1.3)).toBe(true);
    const ip = stainGeometry('interpalpebral', 3).dots;
    expect(ip.every((d) => Math.abs(d.y) < 2.9)).toBe(true);
  });

  it('places KPs inferiorly (Arlt triangle) with larger ones lower', () => {
    const kp = kpDots(5);
    expect(kp.every((d) => d.y > 0)).toBe(true);
    const upper = kp.filter((d) => d.y < 2).map((d) => d.r);
    const lower = kp.filter((d) => d.y > 3.5).map((d) => d.r);
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    expect(avg(lower)).toBeGreaterThan(avg(upper));
  });

  it('is deterministic per seed', () => {
    expect(stainGeometry('dendritic', 42)).toEqual(stainGeometry('dendritic', 42));
    expect(stainGeometry('dendritic', 42)).not.toEqual(stainGeometry('dendritic', 43));
  });
});

describe('anterior chamber grading', () => {
  it('maps Van Herick grades to the right peripheral depth / corneal thickness ratio', () => {
    expect(vanHerickRatio(4)).toBeGreaterThanOrEqual(1);
    expect(vanHerickRatio(3)).toBeGreaterThanOrEqual(0.25);
    expect(vanHerickRatio(3)).toBeLessThanOrEqual(0.5);
    expect(vanHerickRatio(2)).toBeCloseTo(0.25, 5);
    expect(vanHerickRatio(1)).toBeLessThan(0.25);
  });

  it('shallows the periphery per grade while the centre follows the depth grade', () => {
    const base = { acDepth: 'normal' as const, cornealHaze: 0 };
    const p1 = acDepthAtMm(0.96, { ...base, vanHerick: 1 });
    const p4 = acDepthAtMm(0.96, { ...base, vanHerick: 4 });
    expect(p1).toBeLessThan(p4);
    expect(acDepthAtMm(0, { ...base, vanHerick: 1 })).toBeCloseTo(centralAcDepthMm('normal'), 5);
    expect(centralAcDepthMm('shallow')).toBeLessThan(centralAcDepthMm('normal'));
  });

  it('draws the Van Herick gap : cornea ratio of the true grade with the recommended thin section', () => {
    // grade bands: 4 ≥ 1 CT, 3 = ¼–½ CT, 2 = ¼ CT, 1 < ¼ CT
    const band: Record<1 | 2 | 3 | 4, [number, number]> = { 4: [1, 2], 3: [0.3, 0.5], 2: [0.2, 0.3], 1: [0, 0.18] };
    for (const angle of [40, 60]) {
      for (const width of [0.05, 0.15, 0.3]) {
        // xn 0.87 = where the slit-lamp game places the Van Herick site; 0.95 = right at the limbus
        for (const xn of [0.87, 0.95]) {
          for (const grade of [1, 2, 3, 4] as const) {
            const st = { acDepth: 'normal' as const, cornealHaze: 0, vanHerick: grade };
            const w = sectionWidths(cornealThicknessMm(xn, 0), acDepthAtMm(xn, st), width, angle);
            const ratio = w.gap / w.cornea;
            expect(ratio, `grade ${grade} at ${angle}°, ${width} mm, xn ${xn}`).toBeGreaterThanOrEqual(band[grade][0]);
            expect(ratio, `grade ${grade} at ${angle}°, ${width} mm, xn ${xn}`).toBeLessThan(band[grade][1]);
          }
        }
      }
    }
  });

  it('lets a wide parallelepiped beam widen the corneal block and close the gap', () => {
    const thin = sectionWidths(0.6, 0.6, 0.15, 45);
    const wide = sectionWidths(0.6, 0.6, 2, 45);
    expect(wide.cornea).toBeCloseTo(thin.cornea + 2 - OPTIC_SECTION_MM, 5);
    expect(wide.gap).toBe(0);
    // the section width grows with the angle while the ratio stays put
    const a40 = sectionWidths(0.6, 0.3, 0.15, 40);
    const a60 = sectionWidths(0.6, 0.3, 0.15, 60);
    expect(a60.cornea).toBeGreaterThan(a40.cornea);
    expect(a60.gap / a60.cornea).toBeCloseTo(a40.gap / a40.cornea, 5);
  });

  it('follows the SUN cell bands', () => {
    expect(sunCellCount(0)).toBe(0);
    expect(sunCellCount(0.5)).toBeGreaterThanOrEqual(1);
    expect(sunCellCount(0.5)).toBeLessThanOrEqual(5);
    expect(sunCellCount(1)).toBeGreaterThanOrEqual(6);
    expect(sunCellCount(1)).toBeLessThanOrEqual(15);
    expect(sunCellCount(2)).toBeGreaterThanOrEqual(16);
    expect(sunCellCount(3)).toBeGreaterThanOrEqual(26);
    expect(sunCellCount(4)).toBeGreaterThan(50);
  });
});

describe('findings → eye state', () => {
  it('draws the injection pattern that is charted, whatever the AC cells', () => {
    // zoster with a diffuse conjunctivitis and 1+ cells: diffuse injection, not a ciliary flush
    const hzo = buildFindings(70, { anterior: { OD: { conjunctiva: ['diffuse-injection'], anteriorChamber: { cells: 1, flare: 1 } } } });
    expect(eyeStateFromFindings(hzo, 'OD').rednessPattern).toBe('diffuse');
    // traumatic hyphaema with 2+ cells and diffuse injection
    const hy = buildFindings(25, { anterior: { OD: { conjunctiva: ['diffuse-injection'], anteriorChamber: { hyphema: true, cells: 2, flare: 1 } } } });
    expect(eyeStateFromFindings(hy, 'OD').rednessPattern).toBe('diffuse');
    // a charted ciliary flush is drawn as one
    const uv = buildFindings(35, { anterior: { OD: { conjunctiva: ['ciliary-flush'], anteriorChamber: { cells: 2, flare: 1 } } } });
    const st = eyeStateFromFindings(uv, 'OD');
    expect(st.rednessPattern).toBe('ciliary-flush');
    expect(st.redness).toBeGreaterThanOrEqual(0.8);
  });

  it('carries every lid and palpebral sign the slit lamp scores into the painter', () => {
    const f = buildFindings(40, { anterior: {
      OD: { lids: ['vesicles', 'lid-edema'], conjunctiva: ['follicles'] },
      OS: { lids: ['hordeolum'], conjunctiva: ['giant-papillae'] },
    } });
    const od = eyeStateFromFindings(f, 'OD');
    expect(od).toMatchObject({ vesicles: true, follicles: true, papillae: false });
    expect(od.lidSwelling).toBeCloseTo(0.6, 5);
    const os = eyeStateFromFindings(f, 'OS');
    expect(os).toMatchObject({ hordeolum: true, chalazion: false, papillae: true, giantPapillae: true });
    // a stye and a chalazion are not drawn as diffuse oedema
    expect(os.lidSwelling).toBeLessThan(0.3);
    const ch = eyeStateFromFindings(buildFindings(40, { anterior: { OD: { lids: ['chalazion'] } } }), 'OD');
    expect(ch.chalazion).toBe(true);
    expect(ch.lidSwelling).toBe(0);
  });
});

describe('lid and palpebral sign placement', () => {
  const W = 1200;
  it('exposes the fornix and palpebral conjunctiva only when the lower lid is drawn down', () => {
    const up = eyeGeometry(W, W, eyeState({ papillae: true }));
    expect(up.fornix).toBeNull();
    expect(papillaSites(up, 3)).toEqual([]);
    const down = eyeGeometry(W, W, eyeState({ lowerLidDown: 1 }));
    expect(down.fornix).not.toBeNull();
    // the margin moves ~4.6 mm down; the fornix lies between the resting and the pulled margin
    const mid = down.cx;
    expect((lidYAt(down.lower, mid) - lidYAt(up.lower, mid)) / down.pxmm).toBeGreaterThan(4);
    expect(lidYAt(down.fornix!, mid)).toBeGreaterThan(lidYAt(up.lower, mid));
    expect(lidYAt(down.fornix!, mid)).toBeLessThan(lidYAt(down.lower, mid));
  });

  it('tiles papillae across the tarsal band and gathers follicles toward the fornix', () => {
    const g = eyeGeometry(W, W, eyeState({ lowerLidDown: 1 }));
    const pap = papillaSites(g, 7);
    const fol = follicleSites(g, 7);
    expect(pap.length).toBeGreaterThan(150);
    expect(fol.length).toBeGreaterThan(20);
    for (const b of [...pap, ...fol]) expect(Number.isNaN(bandDepth(g, b.x, b.y))).toBe(false);
    // follicles are larger, papillae fine (< 1 mm) unless giant
    const mean = (xs: number[]) => xs.reduce((a, v) => a + v, 0) / xs.length;
    expect(mean(fol.map((b) => b.r))).toBeGreaterThan(mean(pap.map((b) => b.r)) * 1.5);
    expect(mean(pap.map((b) => b.r * 2)) / g.pxmm).toBeLessThan(0.6);
    expect(mean(papillaSites(g, 7, true).map((b) => b.r * 2)) / g.pxmm).toBeGreaterThan(1);
    expect(mean(fol.map((b) => bandDepth(g, b.x, b.y)))).toBeLessThan(0.45);
  });

  it('puts vesicles on the upper-lid skin, a stye at the margin and a chalazion in the tarsus above it', () => {
    for (const eye of ['OD', 'OS'] as const) {
      const g = eyeGeometry(W, W, eyeState({ eye, irisSeed: 9 }));
      const { vesicles } = vesicleSites(g, 9);
      expect(vesicles.length).toBeGreaterThan(20);
      for (const v of vesicles) expect(v.y).toBeLessThan(lidYAt(g.upper, v.x));
      expect(vesicles.some((v) => v.kind === 'crust' || v.kind === 'haemorrhagic-crust')).toBe(true);
      expect(vesicles.some((v) => v.kind === 'clear')).toBe(true);
      const sty = lumpAt(g, 9, 'hordeolum');
      expect(Math.abs(sty.marginY - sty.y) / g.pxmm).toBeLessThan(0.5);
      const ch = lumpAt(g, 9, 'chalazion');
      expect((ch.marginY - ch.y) / g.pxmm).toBeGreaterThan(2.5);
      expect((ch.marginY - ch.y - ch.r) / g.pxmm).toBeGreaterThan(1); // clear of the margin
    }
  });

  it('lets a stye push the upper lid margin down locally', () => {
    const plain = eyeGeometry(W, W, eyeState({ irisSeed: 9 }));
    const sty = eyeGeometry(W, W, eyeState({ irisSeed: 9, hordeolum: true }));
    const { x } = lumpAt(sty, 9, 'hordeolum');
    expect((lidYAt(sty.upper, x) - lidYAt(plain.upper, x)) / plain.pxmm).toBeGreaterThan(0.4);
    expect(lidYAt(sty.upper, plain.cx + plain.pxmm * 14 * plain.nasal)).toBeCloseTo(lidYAt(plain.upper, plain.cx + plain.pxmm * 14 * plain.nasal), 0);
  });
});

describe('eye geometry', () => {
  it('puts the nasal side on the viewer’s right for OD and left for OS', () => {
    expect(nasalSign('OD')).toBe(1);
    expect(nasalSign('OS')).toBe(-1);
    const od = eyeGeometry(680, 380, eyeState({ eye: 'OD' }));
    expect(od.medialCanthus[0]).toBeGreaterThan(od.lateralCanthus[0]);
    const os = eyeGeometry(680, 380, eyeState({ eye: 'OS' }));
    expect(os.medialCanthus[0]).toBeLessThan(os.lateralCanthus[0]);
  });

  it('scales the cornea to ~11.5 mm and the pupil proportionally', () => {
    const g = eyeGeometry(680, 380, eyeState({ pupilMm: 4 }));
    expect((g.irisR * 2) / g.pxmm).toBeCloseTo(11.5, 5);
    expect((g.pupilR * 2) / g.pxmm).toBeCloseTo(4, 5);
  });

  it('decentres the Hirschberg reflex opposite to the turn (~22Δ per mm)', () => {
    // OD turned nasally (eso) → the eye rotates to the viewer's right → reflex shifts temporally (left)
    const g = prismToGaze(22);
    const r = autoReflexMm('OD', { x: g, y: 0 });
    const r0 = autoReflexMm('OD', { x: 0, y: 0 });
    expect(r.x - r0.x).toBeLessThan(0);
    expect(Math.abs(r.x - r0.x) * HIRSCHBERG_PD_PER_MM).toBeGreaterThan(14);
    expect(Math.abs(r.x - r0.x) * HIRSCHBERG_PD_PER_MM).toBeLessThan(30);
    // normal positive angle kappa: reflex slightly nasal
    expect(r0.x).toBeGreaterThan(0);
    expect(autoReflexMm('OS', { x: 0, y: 0 }).x).toBeLessThan(0);
  });
});

describe('eyeStateFromFindings', () => {
  it('produces a quiet eye for a normal exam', () => {
    const s = eyeStateFromFindings(buildFindings(30), 'OD');
    expect(s.redness).toBeLessThan(0.2);
    expect(s.cornealHaze).toBe(0);
    expect(s.lensType).toBe('none');
    expect(s.stain).toBe('none');
    expect(s.pupilMm).toBe(3);
  });

  it('uses the dark pupil size in dim / slit lighting', () => {
    const f = buildFindings(30);
    expect(eyeStateFromFindings(f, 'OD', { lighting: 'dim' }).pupilMm).toBe(6);
    expect(eyeStateFromFindings(f, 'OD', { lighting: 'room' }).pupilMm).toBe(3);
  });

  it('translates acute angle closure', () => {
    const f = buildFindings(66, {
      anterior: { OD: { conjunctiva: ['ciliary-flush'], cornea: ['edema'], anteriorChamber: { depth: 'shallow', vanHerick: 1 } } },
      pupils: { sizeLightMm: { OD: 5.5 }, shape: { OD: 'mid-dilated' } },
    });
    const s = eyeStateFromFindings(f, 'OD');
    expect(s.rednessPattern).toBe('ciliary-flush');
    expect(s.cornealHaze).toBeGreaterThan(0.5);
    expect(s.vanHerick).toBe(1);
    expect(s.pupilMm).toBeGreaterThanOrEqual(5);
    // the other eye stays quiet
    expect(eyeStateFromFindings(f, 'OS').rednessPattern).toBe('diffuse');
  });

  it('maps lens, AC, cornea and stain findings', () => {
    const f = buildFindings(70, {
      anterior: { OS: {
        lens: ['cortical-cataract'], lensGrade: 4, cornea: ['rust-ring', 'keratic-precipitates'],
        anteriorChamber: { hypopyon: true, cells: 3, flare: 2 }, fluorescein: 'focal',
      } },
    });
    const s = eyeStateFromFindings(f, 'OS');
    expect(s.lensType).toBe('cortical');
    expect(s.lensOpacity).toBe(1);
    expect(s.foreignBody).toBe(false);
    expect(s.rustRing).toBe(true);
    expect(s.keraticPrecipitates).toBe(true);
    expect(s.hypopyon).toBeGreaterThan(0);
    expect(s.acCells).toBe(3);
    expect(s.stain).toBe('focal');
  });

  it('turns the deviating eye for a tropia so the reflex decentres', () => {
    const f = buildFindings(6, { motility: { distance: { horizontal: 30, vertical: 0, type: 'tropia', deviatingEye: 'OS' } } });
    const os = eyeStateFromFindings(f, 'OS');
    const od = eyeStateFromFindings(f, 'OD');
    expect(od.gaze.x).toBe(0);
    // OS esotropia: turned nasally = toward the viewer's left for a left eye
    expect(os.gaze.x).toBeLessThan(0);
  });
});

describe('base eye painter', () => {
  /** A 2D context that records nothing and supports neither ctx.filter nor roundRect (and no offscreen canvases in jsdom). */
  const stubContext = (): CanvasRenderingContext2D => {
    const gradient = { addColorStop: () => undefined };
    const state: Record<string | symbol, unknown> = { canvas: { width: 800, height: 450 }, globalAlpha: 1 };
    return new Proxy(state, {
      get(t, p) {
        if (p in t) return t[p];
        if (p === 'filter' || p === 'roundRect') return undefined;
        if (p === 'createRadialGradient' || p === 'createLinearGradient' || p === 'createConicGradient') return () => gradient;
        if (p === 'createPattern') return () => null;
        if (p === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        return () => undefined;
      },
      set(t, p, v) {
        t[p] = v;
        return true;
      },
      has: (_t, p) => p !== 'filter' && p !== 'roundRect',
    }) as unknown as CanvasRenderingContext2D;
  };

  it('paints every lighting mode and base-eye sign without canvas extras (no ctx.filter, no roundRect, no layers)', () => {
    const busy = eyeState({
      redness: 0.8, subconjHemorrhage: true, chemosis: 0.7, pinguecula: true, pterygium: true, discharge: 'stringy',
      lidSwelling: 0.8, lidMarginRed: true, irisNeovascularization: true, irisNevus: true, cornealHaze: 0.7, pupilShape: 'mid-dilated',
    });
    for (const lighting of ['room', 'penlight', 'dim', 'slit', 'cobalt'] as const) {
      for (const rednessPattern of ['diffuse', 'ciliary-flush', 'sectoral'] as const) {
        expect(() => drawEye(stubContext(), 800, 450, { ...busy, lighting, rednessPattern }, 1.3)).not.toThrow();
      }
    }
    expect(() => drawEye(stubContext(), 800, 450, eyeState({ eye: 'OS', lidAperture: 0.05, discharge: 'mucopurulent', lowerLidDown: 1 }))).not.toThrow();
    expect(() => drawEye(stubContext(), 800, 450, eyeState({ discharge: 'watery', gaze: { x: 0.8, y: -0.5 } }))).not.toThrow();
    expect(() => drawSlitSection(stubContext(), 800, 450, busy, { x: 0.9, width: 0.15, angleDeg: 60, mag: 4 }, 0.5)).not.toThrow();
  });

  it('rounds the medial canthus for painting only: the hit-test curves and both canthi stay where they are', () => {
    for (const eye of ['OD', 'OS'] as const) {
      const g = eyeGeometry(680, 380, eyeState({ eye }));
      const before = JSON.stringify([g.upper, g.lower]);
      const c = lidCurves(g);
      expect(JSON.stringify([g.upper, g.lower])).toBe(before);
      expect(c.upper[0]).toEqual(g.upper[0]);
      expect(c.upper[c.upper.length - 1]).toEqual(g.medialCanthus);
      expect(c.lower[0]).toEqual(g.medialCanthus);
      expect(c.lower[c.lower.length - 1]).toEqual(g.lower[g.lower.length - 1]);
      // the added points lie within the last sample spacing of the canthus and never leave the lids' side of it
      const extra = c.upper.slice(g.upper.length - 1, -1);
      expect(extra.length).toBeGreaterThan(2);
      for (const [x, y] of extra) {
        expect(Math.abs(x - g.medialCanthus[0]) / g.pxmm).toBeLessThan(1.2);
        expect(y).toBeLessThanOrEqual(g.medialCanthus[1] + 1e-6);
      }
      // same curves on every call for the same geometry
      expect(lidCurves(g)).toBe(c);
    }
  });
});
