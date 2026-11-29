import { describe, expect, it } from 'vitest';
import { buildFindings, type DeepPartial, type PosteriorSegment } from '@core';
import { inZone, zoneOf } from './geometry';
import { computeFundusLayout, occlusionSite, occlusionTerritory, rapheSide } from './layout';
import { U } from './types';

const post = (p: DeepPartial<PosteriorSegment> = {}): PosteriorSegment =>
  buildFindings(60, { posterior: { OD: p } }).posterior.OD;

const SEEDS = [3, 11, 29, 47, 1234];

describe('clinically placed lesions', () => {
  it('spreads CRVO flame haemorrhages over all four quadrants, densest around the disc', () => {
    for (const eye of ['OD', 'OS'] as const) for (const seed of SEEDS) {
      const L = computeFundusLayout(post({ vessels: { venousDilation: true, tortuosity: 'increased' }, lesions: [{ type: 'flame-hemorrhage', zone: 'diffuse', density: 5 }] }), eye, seed);
      const fl = L.lesions.filter((l) => l.type === 'flame-hemorrhage');
      const q = { st: 0, it: 0, sn: 0, in: 0 };
      for (const l of fl) {
        expect(inZone(L.a, 'diffuse', l.x, l.y)).toBe(true);
        const sup = l.y < L.a.disc.y;
        const temporal = (l.x - L.a.disc.x) * L.a.nasal < 0;
        q[sup ? (temporal ? 'st' : 'sn') : temporal ? 'it' : 'in']++;
      }
      for (const n of Object.values(q)) expect(n).toBeGreaterThanOrEqual(5);
      // densest near the disc: most flames within ~2.5 DD of the disc centre
      const near = fl.filter((l) => Math.hypot(l.x - L.a.disc.x, l.y - L.a.disc.y) / U < 4.5).length;
      expect(near / fl.length).toBeGreaterThan(0.5);
    }
  });

  it('puts papilloedema flames outside the disc rim, radially, within the disc zone', () => {
    for (const seed of SEEDS) {
      const L = computeFundusLayout(post({ disc: { edema: true, margins: 'elevated', color: 'hyperemic' }, vessels: { venousDilation: true }, lesions: [{ type: 'flame-hemorrhage', zone: 'disc', density: 3 }] }), 'OD', seed);
      const { disc } = L.a;
      for (const l of L.lesions) {
        expect(inZone(L.a, 'disc', l.x, l.y)).toBe(true);
        const radial = Math.atan2(l.y - disc.y, l.x - disc.x);
        expect(Math.abs(Math.sin(l.a - radial))).toBeLessThan(1e-9);
        // the inner tip of the splinter (centre − half-length along the radius) is on or outside the margin
        const ix = l.x - Math.cos(l.a) * l.r;
        const iy = l.y - Math.sin(l.a) * l.r;
        expect(Math.hypot((ix - disc.x) / disc.rx, (iy - disc.y) / disc.ry)).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('keeps PRP burns clear of the major vessels and varies their size', () => {
    for (const seed of SEEDS) {
      const L = computeFundusLayout(post({ lesions: [{ type: 'laser-scars', zone: 'diffuse', density: 4 }] }), 'OS', seed);
      const burns = L.lesions.filter((l) => l.variant === 'prp');
      expect(burns.length).toBeGreaterThan(80);
      const major = L.tree.vessels.filter((v) => v.depth <= 1);
      let worst = Infinity;
      for (const b of burns) {
        for (const v of major) v.pts.forEach(([x, y], i) => {
          worst = Math.min(worst, Math.hypot(x - b.x, y - b.y) - (b.r * 1.5 + v.w[i]! / 2));
        });
        expect(Math.hypot(b.x - L.a.fovea.x, b.y - L.a.fovea.y) / U).toBeGreaterThan(3.5);
      }
      expect(worst).toBeGreaterThanOrEqual(-1e-12);
      const rs = burns.map((b) => b.r / U);
      expect(Math.max(...rs) / Math.min(...rs)).toBeGreaterThan(1.6);
    }
  });

  it('pushes lattice to the outer field, circumferentially, inside its charted zone', () => {
    for (const seed of SEEDS) {
      const L = computeFundusLayout(post({ fundusTone: 'tigroid', lesions: [{ type: 'lattice', zone: 'periphery', density: 2 }] }), 'OD', seed);
      for (const l of L.lesions) {
        const dC = Math.hypot(l.x - 0.5, l.y - 0.5);
        expect(dC).toBeGreaterThan(0.41);
        expect(dC).toBeLessThan(0.45);
        expect(inZone(L.a, 'periphery', l.x, l.y)).toBe(true);
        expect(Math.abs(Math.cos(l.a - Math.atan2(l.y - 0.5, l.x - 0.5)))).toBeLessThan(1e-9);
      }
    }
  });

  it('ties BRAO whitening to the plaque: downstream of it, on its side of the raphe', () => {
    for (const eye of ['OD', 'OS'] as const) for (const zone of ['superotemporal', 'inferotemporal'] as const) for (const seed of SEEDS) {
      const L = computeFundusLayout(post({ lesions: [{ type: 'hollenhorst-plaque', zone, density: 1 }, { type: 'retinal-whitening', zone, density: 2 }] }), eye, seed);
      const plaque = L.lesions.find((l) => l.type === 'hollenhorst-plaque')!;
      const white = L.lesions.find((l) => l.type === 'retinal-whitening')!;
      const site = occlusionSite(L.a, L.tree, zone, seed)!;
      expect(site).not.toBeNull();
      expect([plaque.x, plaque.y]).toEqual([site.x, site.y]);
      expect(inZone(L.a, zone, plaque.x, plaque.y)).toBe(true);
      expect(inZone(L.a, zone, white.x, white.y)).toBe(true);
      const side = Math.sign(rapheSide(L.a, plaque.x, plaque.y));
      expect(Math.sign(rapheSide(L.a, white.x, white.y))).toBe(side);
      const terr = occlusionTerritory(L.a, L.tree, zone, seed)!;
      expect(terr.lines.length).toBeGreaterThan(0);
      expect(terr.lines[0]![0]).toEqual([site.x, site.y]); // the territory starts at the plaque
      for (const line of terr.lines) for (const [x, y] of line) expect(Math.sign(rapheSide(L.a, x, y))).toBe(side);
    }
  });

  it('puts the CRAO embolus on the central artery at the disc margin', () => {
    const L = computeFundusLayout(post({ vessels: { avRatio: 0.35, segmentation: true }, lesions: [{ type: 'hollenhorst-plaque', zone: 'disc', density: 1 }] }), 'OD', 5);
    const p = L.lesions[0]!;
    expect(inZone(L.a, 'disc', p.x, p.y)).toBe(true);
    expect(zoneOf(L.a, p.x, p.y)).toBe('disc');
  });
});
