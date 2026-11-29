/**
 * computeFundusLayout — every geometric decision about a fundus, made once,
 * deterministically, with no canvas: disc/cup profile, vasculature, lesion
 * instances, detachment outline. Painting and hit-testing both read this.
 */
import { createRng, type Eye, type LesionType, type PosteriorSegment, type Rng, type Zone } from '@core';
import { anatomy, inZone, samplePoint, type Anatomy } from './geometry';
import { U, type FundusMap, type FundusMark, type FundusViewport } from './types';
import { buildVessels, findCrossings, type VesselTree } from './vessels';

export interface LesionInst extends Omit<FundusMark, 'type'> {
  type: LesionType;
  /** orientation (radians) */
  a: number;
  /** per-instance seed for shape detail */
  seed: number;
  /** pattern variant, e.g. 'star' | 'circinate' | 'nvd' | 'prp' | 'sector' */
  variant?: string;
}

export interface CupProfile {
  /** cup radius as a fraction of the disc radius in direction θ (image angle, +y down) */
  r(theta: number): number;
  /** centre offset in disc-radius units (temporal shift) */
  dx: number;
  dy: number;
  verticalCdr: number;
}

export interface FundusLayout {
  a: Anatomy;
  post: PosteriorSegment;
  seed: number;
  swelling: number;
  cup: CupProfile;
  tree: VesselTree;
  lesions: LesionInst[];
  beads: { x: number; y: number; r: number }[];
  detachment?: { zones: Zone[]; maculaOff: boolean; polygon: [number, number][] };
}

export function cupProfile(post: PosteriorSegment, nasal: 1 | -1): CupProfile {
  const d = post.disc;
  const swollen = !!d.edema || d.margins === 'elevated';
  let cdr = Math.max(0.05, Math.min(0.95, d.cdr));
  if (swollen) cdr = Math.min(cdr, 0.12); // the cup fills in as the nerve head swells
  const thin = d.rimThinning ?? 'none';
  const shift = thin === 'inferior' ? 0.13 : thin === 'superior' ? -0.13 : thin === 'diffuse' ? 0 : -0.04;
  const top = Math.min(0.95, cdr * (1 - shift));
  const bottom = Math.min(0.95, cdr * (1 + shift));
  const hz = cdr * (cdr > 0.6 ? 0.88 : 1.05);
  const tOff = 0.07; // cups sit slightly temporal
  const temporal = Math.min(0.95, hz + tOff);
  const nasalR = Math.max(0.04, hz - tOff);
  const notchAt = thin === 'inferior' ? Math.PI / 2 : thin === 'superior' ? -Math.PI / 2 : NaN;
  const notchTheta = Number.isNaN(notchAt) ? NaN : Math.atan2(Math.sin(notchAt) * 0.9, -nasal * 0.45);
  return {
    dx: 0,
    dy: 0,
    verticalCdr: (top + bottom) / 2,
    r(theta: number) {
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const rx = c * nasal > 0 ? nasalR : temporal;
      const ry = s > 0 ? bottom : top;
      let r = 1 / Math.sqrt((c / rx) ** 2 + (s / ry) ** 2);
      if (!Number.isNaN(notchTheta) && cdr >= 0.6) {
        let dt = theta - notchTheta;
        while (dt > Math.PI) dt -= Math.PI * 2;
        while (dt < -Math.PI) dt += Math.PI * 2;
        r = Math.min(0.95, r + 0.1 * Math.exp(-(dt * dt) / 0.06));
      }
      return r;
    },
  };
}

/** Painting depth rank (stable sort; unlisted = superficial, kept in case order). */
const LAYER: Partial<Record<LesionType, number>> = {
  'nevus': 0, 'laser-scars': 0, 'lattice': 0, 'retinal-tear': 0,
  'drusen-small': 1, 'drusen-large': 1, 'geographic-atrophy': 2, 'pigment-clumping': 3,
  'subretinal-hemorrhage': 4, 'macular-hole': 4,
  'hard-exudate': 5, 'dot-blot-hemorrhage': 5, 'microaneurysm': 5, 'macular-edema': 5, 'irma': 5,
  'retinal-whitening': 6, 'cherry-red-spot': 7,
};

const COUNT: Partial<Record<LesionType, (d: number) => number>> = {
  'microaneurysm': (d) => 6 * d,
  'dot-blot-hemorrhage': (d) => 4 * d,
  'flame-hemorrhage': (d) => 3 * d + 1,
  'irma': (d) => 2 * d,
  'preretinal-hemorrhage': (d) => (d > 3 ? 2 : 1),
  'cotton-wool-spot': (d) => Math.min(8, d + 1),
  'hard-exudate': (d) => d,
  'drusen-small': (d) => 14 * d,
  'drusen-large': (d) => 6 * d,
  'pigment-clumping': (d) => 3 * d,
  'lattice': (d) => d,
  'retinal-tear': (d) => (d > 3 ? 2 : 1),
  'neovascularization': (d) => Math.max(1, Math.ceil(d / 2)),
  'hollenhorst-plaque': (d) => Math.min(3, d),
  'disc-hemorrhage': (d) => (d > 2 ? 2 : 1),
};

function quadrantOk(a: Anatomy, zone: Zone, x: number, y: number): boolean {
  if (zone === 'periphery' || zone === 'diffuse' || zone === 'macula' || zone === 'disc') return true;
  const sup = y < a.fovea.y;
  const temporal = (x - a.disc.x) * a.nasal < 0;
  if (zone === 'superotemporal') return sup && temporal;
  if (zone === 'inferotemporal') return !sup && temporal;
  if (zone === 'superonasal') return sup && !temporal;
  return !sup && !temporal;
}

/** Distance (world units) from the disc centre to its margin in image direction θ. */
export function marginDist(a: Anatomy, th: number): number {
  return 1 / Math.hypot(Math.cos(th) / a.disc.rx, Math.sin(th) / a.disc.ry);
}

/**
 * Signed side of the horizontal raphe (the disc–fovea line, extended): < 0 superior, > 0 inferior.
 * Arterial territories and nerve-fibre arcs do not cross it temporally.
 */
export function rapheSide(a: Anatomy, x: number, y: number): number {
  const slope = (a.fovea.y - a.disc.y) / (a.fovea.x - a.disc.x);
  return y - (a.disc.y + slope * (x - a.disc.x));
}

/** A spatial hash of the major (depth 0–1) vessels: is (x,y) within `clear` of a vessel wall? */
function majorVesselProximity(tree: VesselTree): (x: number, y: number, clear: number) => boolean {
  const cell = 0.025;
  const grid = new Map<number, number[]>(); // flat [x, y, halfWidth, …]
  const key = (gx: number, gy: number) => gx * 4096 + gy;
  for (const v of tree.vessels) {
    if (v.depth > 1) continue;
    v.pts.forEach(([x, y], i) => {
      const k = key(Math.floor(x / cell), Math.floor(y / cell));
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(x, y, (v.w[i] ?? 0) / 2);
    });
  }
  return (x, y, clear) => {
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const list = grid.get(key(gx + ox, gy + oy));
      if (!list) continue;
      for (let i = 0; i < list.length; i += 3) if (Math.hypot(list[i]! - x, list[i + 1]! - y) < clear + list[i + 2]!) return true;
    }
    return false;
  };
}

export interface BranchPoint { x: number; y: number; vessel: number; idx: number; heading: number }

/**
 * Parent links of the arterial tree: every artery branch (depth ≥ 1) starts on (or within
 * 0.03 mm of) a point of a shallower artery. Tolerance-based, so it survives smoothing of courses.
 */
function arterialLinks(tree: VesselTree): { child: number; parent: number; idx: number }[] {
  const cell = 0.004;
  const tol = 0.03 * U;
  const grid = new Map<number, number[]>(); // flat [vessel, idx, …]
  const key = (gx: number, gy: number) => gx * 8192 + gy;
  tree.vessels.forEach((v, vi) => {
    if (v.kind !== 'artery') return;
    v.pts.forEach(([x, y], i) => {
      const k = key(Math.floor(x / cell), Math.floor(y / cell));
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(vi, i);
    });
  });
  const out: { child: number; parent: number; idx: number }[] = [];
  tree.vessels.forEach((c, ci) => {
    if (c.kind !== 'artery' || c.depth === 0) return;
    const [x, y] = c.pts[0]!;
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    let best: { parent: number; idx: number; d: number } | null = null;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const list = grid.get(key(gx + ox, gy + oy));
      if (!list) continue;
      for (let j = 0; j < list.length; j += 2) {
        const pv = list[j]!;
        const P = tree.vessels[pv]!;
        if (pv === ci || P.depth >= c.depth) continue;
        const q = P.pts[list[j + 1]!]!;
        const d = Math.hypot(q[0] - x, q[1] - y);
        if (d <= tol && (!best || d < best.d || (d === best.d && P.depth < tree.vessels[best.parent]!.depth))) best = { parent: pv, idx: list[j + 1]!, d };
      }
    }
    if (best) out.push({ child: ci, parent: best.parent, idx: best.idx });
  });
  return out;
}

/** Arterial branch points: a parent (depth 0–1) artery point where a child artery (depth 1–2) starts. */
export function arterialBifurcations(tree: VesselTree): BranchPoint[] {
  const out: BranchPoint[] = [];
  const seen = new Set<string>();
  for (const { child, parent, idx } of arterialLinks(tree)) {
    const P = tree.vessels[parent]!;
    if (P.depth > 1 || tree.vessels[child]!.depth > 2 || idx < 1 || idx >= P.pts.length - 1 || seen.has(`${parent}:${idx}`)) continue;
    seen.add(`${parent}:${idx}`);
    const p = P.pts[idx]!;
    const q = P.pts[idx + 1]!;
    out.push({ x: p[0], y: p[1], vessel: parent, idx, heading: Math.atan2(q[1] - p[1], q[0] - p[0]) });
  }
  return out;
}

/**
 * Where an embolus lodges for a case charted in `zone` (deterministic per seed + zone, so a
 * Hollenhorst plaque and the branch whitening of the same zone agree): an arteriolar bifurcation
 * on a main arcade within the zone, or — for the disc — the artery where it crosses the margin.
 */
export function occlusionSite(a: Anatomy, tree: VesselTree, zone: Zone, seed: number): BranchPoint | null {
  const rng = createRng(seed).fork(`occl-${zone}`);
  if (zone === 'disc') {
    const cands: BranchPoint[] = [];
    tree.vessels.forEach((v, vi) => {
      if (v.kind !== 'artery' || v.depth !== 0 || (v.w[0] ?? 0) < 0.08 * U) return;
      const i = v.pts.findIndex(([x, y]) => Math.hypot((x - a.disc.x) / a.disc.rx, (y - a.disc.y) / a.disc.ry) >= 0.92);
      if (i < 1 || i >= v.pts.length - 1) return;
      const [x, y] = v.pts[i]!;
      if (!inZone(a, 'disc', x, y)) return;
      const q = v.pts[i + 1]!;
      cands.push({ x, y, vessel: vi, idx: i, heading: Math.atan2(q[1] - y, q[0] - x) });
    });
    return cands.length ? cands[rng.int(0, cands.length - 1)]! : null;
  }
  const all = arterialBifurcations(tree).filter((b) => {
    const dMm = Math.hypot(b.x - a.disc.x, b.y - a.disc.y) / U;
    return inZone(a, zone, b.x, b.y) && dMm > 1.4 && dMm < 5.5;
  });
  const main = all.filter((b) => tree.vessels[b.vessel]!.depth === 0);
  const pool = main.length ? main : all;
  return pool.length ? pool[rng.int(0, pool.length - 1)]! : null;
}

/**
 * The retina an occluded branch supplies: the parent artery downstream of the site plus every
 * descendant artery, cut at the horizontal raphe (points on the far side are dropped).
 */
export function occlusionTerritory(a: Anatomy, tree: VesselTree, zone: Zone, seed: number): { site: BranchPoint; lines: [number, number][][] } | null {
  const site = occlusionSite(a, tree, zone, seed);
  if (!site) return null;
  const kids = new Map<number, { child: number; idx: number }[]>();
  for (const k of arterialLinks(tree)) (kids.get(k.parent) ?? kids.set(k.parent, []).get(k.parent)!).push(k);
  const raw: [number, number][][] = [];
  const seen = new Set<number>([site.vessel]);
  const queue: [number, number][] = [[site.vessel, site.idx]];
  while (queue.length) {
    const [vi, from] = queue.shift()!;
    raw.push(tree.vessels[vi]!.pts.slice(from));
    for (const k of kids.get(vi) ?? []) {
      if (k.idx < from || seen.has(k.child)) continue;
      seen.add(k.child);
      queue.push([k.child, 0]);
    }
  }
  const side = Math.sign(rapheSide(a, site.x, site.y)) || -1;
  const lines: [number, number][][] = [];
  for (const line of raw) {
    let cur: [number, number][] = [];
    for (const p of line) {
      if (Math.sign(rapheSide(a, p[0], p[1])) === side) cur.push(p);
      else { if (cur.length > 1) lines.push(cur); cur = []; }
    }
    if (cur.length > 1) lines.push(cur);
  }
  return { site, lines };
}

function placeLesions(a: Anatomy, post: PosteriorSegment, tree: VesselTree, seed: number): { lesions: LesionInst[]; beads: { x: number; y: number; r: number }[] } {
  const lesions: LesionInst[] = [];
  const beads: { x: number; y: number; r: number }[] = [];
  const nflAngle = (x: number, y: number) => Math.atan2(y - a.disc.y, x - a.disc.x);
  const hypertensive = post.vessels.copperWiring || post.vessels.avNicking || !!post.disc.edema;
  post.lesions.forEach((L, src) => {
    const rng: Rng = createRng(seed).fork(`les-${src}-${L.type}`);
    const d = Math.max(1, Math.min(5, Math.round(L.density)));
    const zone = L.zone;
    const push = (x: number, y: number, rMm: number, extra: Partial<LesionInst> = {}) =>
      lesions.push({ type: L.type, zone, x, y, r: rMm * U, source: src, a: extra.a ?? 0, seed: rng.int(1, 1e9), ...extra });
    const n = COUNT[L.type]?.(d) ?? 1;
    const pt = (accept?: (x: number, y: number) => boolean) => samplePoint(a, zone, rng, accept);
    /** a point on (or just beside) a retinal vessel inside the zone; falls back to any zone point */
    const nearVessel = (kind: 'artery' | 'vein' | 'any', maxDepth: number, offMm: number): [number, number] => {
      const pool = tree.vessels.filter((v) => (kind === 'any' || v.kind === kind) && v.depth <= maxDepth);
      for (let k = 0; k < 80 && pool.length; k++) {
        const v = pool[rng.int(0, pool.length - 1)]!;
        const i = rng.int(Math.floor(v.pts.length * 0.1), v.pts.length - 2);
        const p = v.pts[i]!;
        const q = v.pts[i + 1]!;
        const h = Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI / 2;
        const o = rng.float(-offMm, offMm) * U;
        const x = p[0] + Math.cos(h) * o;
        const y = p[1] + Math.sin(h) * o;
        if (zone === 'disc' || zone === 'macula' ? inZone(a, zone, x, y) : inZone(a, zone, x, y) && quadrantOk(a, zone, x, y)) return [x, y];
      }
      return pt();
    };
    switch (L.type) {
      case 'microaneurysm':
        for (let i = 0; i < n; i++) { const [x, y] = pt(); push(x, y, rng.float(0.035, 0.06)); }
        break;
      case 'dot-blot-hemorrhage':
        // log-normal-ish sizes: many small dots, fewer large irregular blots (up to ~0.25 DD)
        for (let i = 0; i < n; i++) { const [x, y] = pt(); push(x, y, 0.05 + 0.17 * rng.next() ** 2.2); }
        break;
      case 'flame-hemorrhage':
        if (zone === 'disc') {
          // peripapillary splinters: they start AT the disc margin and run radially outward
          // through the swollen nerve-fibre layer (never inside the rim), mostly at the poles
          for (let i = 0; i < n; i++) {
            const th = rng.chance(0.7) ? (rng.chance(0.5) ? 1 : -1) * Math.PI / 2 + rng.float(-0.95, 0.95) : rng.float(0, Math.PI * 2);
            const t = marginDist(a, th);
            const rMm = Math.min(rng.float(0.17, 0.27), (0.22 * t) / U / 1.06);
            const dist = t + rMm * U * 1.06;
            const x = a.disc.x + Math.cos(th) * dist;
            const y = a.disc.y + Math.sin(th) * dist;
            push(x, y, rMm, { a: nflAngle(x, y), variant: 'peripapillary' });
          }
        } else if (zone === 'diffuse' && post.vessels.venousDilation) {
          // CRVO, "blood and thunder": flames in all four quadrants, densest around the disc
          // (uniform radius ⇒ areal density ∝ 1/distance), most of them along the veins
          const veins = tree.vessels.filter((v) => v.kind === 'vein' && v.depth <= 1);
          const m = 10 * d + 6;
          for (let i = 0; i < m; i++) {
            const sup = i % 4 < 2;
            const temporal = i % 2 === 0;
            const inQuad = (x: number, y: number) => (y < a.disc.y) === sup && ((x - a.disc.x) * a.nasal < 0) === temporal && inZone(a, 'diffuse', x, y);
            let p: [number, number] | null = null;
            for (let k = 0; k < 240 && !p; k++) {
              let x: number;
              let y: number;
              if (k < 120 && rng.chance(0.65) && veins.length) {
                const v = veins[rng.int(0, veins.length - 1)]!;
                const q = v.pts[rng.int(0, v.pts.length - 1)]!;
                const off = rng.float(-0.35, 0.35) * U;
                x = q[0] + off * 0.7;
                y = q[1] + off * 0.7;
                const r = Math.hypot(x - a.disc.x, y - a.disc.y) / U;
                if (!rng.chance(Math.min(1, 1.9 / Math.max(1.9, r)))) continue; // 1/r density along the veins too
              } else {
                const r = rng.float(1.8, 7.2) * U;
                const phi = rng.float(0.06, Math.PI / 2 - 0.06);
                x = a.disc.x + (temporal ? -a.nasal : a.nasal) * Math.cos(phi) * r;
                y = a.disc.y + (sup ? -1 : 1) * Math.sin(phi) * r;
              }
              if (inQuad(x, y)) p = [x, y];
            }
            const [x, y] = p ?? pt();
            push(x, y, rng.float(0.3, 0.62), { a: nflAngle(x, y), variant: 'crvo' });
          }
        } else {
          // NFL haemorrhages: most hug the veins, all follow the nerve-fibre direction
          for (let i = 0; i < n; i++) {
            const [x, y] = rng.chance(0.65) ? nearVessel('vein', 1, 0.45) : pt();
            push(x, y, rng.float(0.25, 0.6), { a: nflAngle(x, y) });
          }
        }
        break;
      case 'irma':
        // intraretinal microvascular abnormalities: tortuous shunt vessels beside small vessels
        for (let i = 0; i < n; i++) {
          const [x, y] = nearVessel('any', 2, 0.35);
          push(x, y, rng.float(0.35, 0.6), { a: rng.float(0, Math.PI * 2) });
        }
        break;
      case 'preretinal-hemorrhage':
        for (let i = 0; i < n; i++) {
          let x: number;
          let y: number;
          if (zone === 'macula') { x = a.fovea.x + rng.float(-0.3, 0.3) * U; y = a.fovea.y - rng.float(0.2, 0.6) * U; }
          else if (zone === 'disc') { x = a.disc.x - a.nasal * rng.float(1.3, 1.8) * U; y = a.disc.y + rng.float(-0.4, 0.6) * U; }
          else [x, y] = nearVessel('vein', 0, 0.3);
          push(x, y, 0.45 + 0.16 * d, { variant: 'boat' });
        }
        break;
      case 'cotton-wool-spot':
        for (let i = 0; i < n; i++) {
          // CWS cluster along the arcades / around the disc
          const [x, y] = pt((px, py) => Math.hypot(px - a.disc.x, py - a.disc.y) < 6 * U);
          push(x, y, rng.float(0.24, 0.42), { a: nflAngle(x, y) });
        }
        break;
      case 'hard-exudate': {
        const star = zone === 'macula' && hypertensive;
        if (star) {
          push(a.fovea.x, a.fovea.y, 1.5, { variant: 'star' });
        } else {
          for (let i = 0; i < n; i++) {
            const [x, y] = pt();
            push(x, y, rng.float(0.45, 0.95), { variant: rng.chance(0.6) ? 'circinate' : 'cluster' });
          }
        }
        break;
      }
      case 'drusen-small':
      case 'drusen-large': {
        const big = L.type === 'drusen-large';
        for (let i = 0; i < n; i++) {
          const [x, y] = zone === 'macula'
            ? (() => { const ang = rng.float(0, Math.PI * 2); const r = (0.15 + Math.pow(rng.next(), 0.95) * (big ? 1.45 : 1.7)) * U; return [a.fovea.x + Math.cos(ang) * r, a.fovea.y + Math.sin(ang) * r * 0.85] as [number, number]; })()
            : pt();
          push(x, y, big ? rng.float(0.07, 0.15) : rng.float(0.022, 0.045));
        }
        break;
      }
      case 'geographic-atrophy': {
        const ang = rng.float(0, Math.PI * 2);
        const off = rng.float(0.1, 0.5) * U;
        push(a.fovea.x + Math.cos(ang) * off, a.fovea.y + Math.sin(ang) * off, 0.45 + 0.28 * d);
        break;
      }
      case 'subretinal-hemorrhage': {
        const [x, y] = zone === 'macula' ? [a.fovea.x + rng.float(-0.3, 0.3) * U, a.fovea.y + rng.float(-0.2, 0.3) * U] : pt();
        push(x, y, 0.6 + 0.32 * d);
        break;
      }
      case 'neovascularization':
        if (zone === 'disc') {
          push(a.disc.x, a.disc.y, 1.0 + 0.1 * d, { variant: 'nvd' });
        } else {
          for (let i = 0; i < n; i++) {
            // NVE grows from veins, usually along the arcades
            const veins = tree.vessels.filter((v) => v.kind === 'vein' && v.depth === 0);
            let best: [number, number] | null = null;
            for (let k = 0; k < 60 && !best; k++) {
              const v = veins[rng.int(0, veins.length - 1)]!;
              const p = v.pts[rng.int(Math.floor(v.pts.length * 0.15), v.pts.length - 1)]!;
              if (inZone(a, zone === 'periphery' ? 'diffuse' : zone, p[0], p[1]) || zone === 'diffuse') best = p;
            }
            const [x, y] = best ?? pt();
            push(x, y, rng.float(0.45, 0.8), { variant: 'nve' });
          }
        }
        break;
      case 'retinal-tear':
        for (let i = 0; i < n; i++) {
          const [x, y] = pt((px, py) => Math.hypot(px - 0.5, py - 0.5) > 0.36);
          push(x, y, rng.float(0.55, 0.85), { a: Math.atan2(0.5 - y, 0.5 - x) });
        }
        break;
      case 'lattice':
        for (let i = 0; i < n; i++) {
          // equatorial degeneration: as far out as the photographed field allows, circumferential
          const [x, y] = pt((px, py) => {
            const dC = Math.hypot(px - 0.5, py - 0.5);
            return zone === 'periphery' ? dC > 0.418 && dC < 0.442 : dC > 0.36;
          });
          push(x, y, rng.float(0.9, 1.6), { a: Math.atan2(y - 0.5, x - 0.5) + Math.PI / 2 });
        }
        break;
      case 'nevus': {
        const [x, y] = pt();
        push(x, y, rng.float(0.8, 1.3));
        break;
      }
      case 'pigment-clumping':
        for (let i = 0; i < n; i++) { const [x, y] = pt(); push(x, y, rng.float(0.08, 0.28), { a: rng.float(0, Math.PI) }); }
        break;
      case 'laser-scars':
        if (zone === 'macula') {
          for (let i = 0; i < 10 * d; i++) {
            const ang = rng.float(0, Math.PI * 2);
            const r = rng.float(0.7, 2.0) * U;
            push(a.fovea.x + Math.cos(ang) * r, a.fovea.y + Math.sin(ang) * r, rng.float(0.05, 0.08), { variant: 'grid' });
          }
        } else {
          // PRP: burns one burn-width apart, outside the arcades, sparing the disc & macula
          const sp = 0.62 * U;
          const jit = createRng(seed ^ 0x9e9);
          const keep = 0.35 + d * 0.13;
          const nearMajor = majorVesselProximity(tree);
          for (let gy = 0.03; gy < 0.97; gy += sp * 0.87) {
            for (let gx = 0.03 + ((Math.round(gy / sp) % 2) * sp) / 2; gx < 0.97; gx += sp) {
              const x = gx + jit.float(-0.12, 0.12) * sp;
              const y = gy + jit.float(-0.12, 0.12) * sp;
              if (Math.hypot(x - 0.5, y - 0.5) > 0.47) continue;
              if (Math.hypot(x - a.fovea.x, y - a.fovea.y) < 3.6 * U) continue;
              if (Math.hypot(x - a.disc.x, y - a.disc.y) < 2.6 * U) continue;
              if (!quadrantOk(a, zone, x, y)) continue;
              if (jit.next() > keep) continue;
              // burns vary in size (≈ 200–500 µm) and the laser avoids the major vessels
              const r = 0.21 * jit.float(0.6, 1.2);
              if (nearMajor(x, y, 1.5 * r * U)) continue;
              push(x, y, r, { variant: 'prp' });
            }
          }
        }
        break;
      case 'hollenhorst-plaque': {
        // the first plaque sits where the occluded branch starts (shared with any sector whitening);
        // further emboli lodge at other arteriolar bifurcations in the same zone
        const site = occlusionSite(a, tree, zone, seed);
        const cands = arterialBifurcations(tree).filter((b) => inZone(a, zone, b.x, b.y) && Math.hypot(b.x - a.disc.x, b.y - a.disc.y) > 1.2 * U);
        for (let i = 0; i < n; i++) {
          const b = i === 0 && site ? site : cands.length ? cands[rng.int(0, cands.length - 1)]! : null;
          if (b) push(b.x, b.y, 0.07, { a: b.heading });
          else { const [x, y] = pt(); push(x, y, 0.07); }
        }
        break;
      }
      case 'retinal-whitening':
        if (zone === 'macula' || zone === 'diffuse' || zone === 'disc') {
          push((a.fovea.x + a.disc.x) / 2, a.fovea.y, 4.2, { variant: 'pole' });
        } else {
          // branch occlusion: the territory downstream of the occlusion site, on its side of the raphe
          const terr = occlusionTerritory(a, tree, zone, seed);
          const ptsIn = terr ? terr.lines.flat().filter(([x, y]) => Math.hypot(x - 0.5, y - 0.5) < 0.4) : [];
          let placed = false;
          if (terr && ptsIn.length > 4) {
            const cx = ptsIn.reduce((s2, p) => s2 + p[0], 0) / ptsIn.length;
            const cy = ptsIn.reduce((s2, p) => s2 + p[1], 0) / ptsIn.length;
            const rms = Math.sqrt(ptsIn.reduce((s2, p) => s2 + (p[0] - cx) ** 2 + (p[1] - cy) ** 2, 0) / ptsIn.length);
            const at: [number, number] | undefined = inZone(a, zone, cx, cy) ? [cx, cy] : ptsIn
              .filter(([x, y]) => inZone(a, zone, x, y))
              .sort((p, q) => Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy))[0];
            if (at) {
              push(at[0], at[1], Math.max(1.2, Math.min(3.2, (rms / U) * 1.1)), { variant: 'sector', a: terr.site.heading });
              placed = true;
            }
          }
          if (!placed) {
            const [x, y] = pt((px, py) => Math.hypot(px - a.fovea.x, py - a.fovea.y) < 4.5 * U);
            push(x, y, 1.8 + 0.25 * d, { variant: 'sector', a: Math.atan2(y - a.disc.y, x - a.disc.x) });
          }
        }
        break;
      case 'cherry-red-spot':
        push(a.fovea.x, a.fovea.y, 0.32);
        break;
      case 'macular-edema':
        push(a.fovea.x, a.fovea.y, 1.0 + 0.2 * d);
        break;
      case 'epiretinal-membrane':
        push(a.fovea.x + rng.float(-0.4, 0.4) * U, a.fovea.y + rng.float(-0.3, 0.3) * U, 1.4 + 0.15 * d, { a: rng.float(0, Math.PI) });
        break;
      case 'macular-hole':
        push(a.fovea.x, a.fovea.y, Math.max(0.15, 0.14 + 0.04 * d));
        break;
      case 'disc-hemorrhage':
        for (let i = 0; i < n; i++) {
          // splinter haemorrhage crossing the rim, classically inferotemporal
          // at the thinned rim if there is one; classically inferotemporal
          const thin = post.disc.rimThinning;
          const inferior = i === 0 ? thin !== 'superior' : !(thin !== 'superior');
          const ang = Math.atan2(inferior ? 0.85 : -0.85, -a.nasal * 0.55) + rng.float(-0.25, 0.25);
          const rr = 1.02;
          push(a.disc.x + Math.cos(ang) * a.disc.rx * rr, a.disc.y + Math.sin(ang) * a.disc.ry * rr, 0.22, { a: ang, zone: 'disc' });
        }
        break;
      case 'venous-beading': {
        const veins = tree.vessels.filter((v) => v.kind === 'vein' && v.depth <= 1);
        let placed = 0;
        for (let k = 0; k < 400 && placed < Math.max(1, d); k++) {
          const v = veins[rng.int(0, veins.length - 1)]!;
          const p = v.pts[rng.int(Math.floor(v.pts.length * 0.2), v.pts.length - 1)]!;
          if (!quadrantOk(a, zone, p[0], p[1]) || Math.hypot(p[0] - 0.5, p[1] - 0.5) > 0.44) continue;
          beads.push({ x: p[0], y: p[1], r: 0.9 * U });
          push(p[0], p[1], 0.9);
          placed++;
        }
        break;
      }
    }
  });
  return { lesions, beads };
}

/**
 * Boundary of the still-ATTACHED retina, as a closed polar curve around the
 * world centre. Retina outside this curve is detached. Detached quadrants pull
 * the boundary inward with smooth edges; macula-off sends a tongue through the
 * fovea.
 */
export function detachmentBoundary(a: Anatomy, zones: Zone[], maculaOff: boolean, seed: number): [number, number][] {
  const rng = createRng(seed ^ 0x7d7d);
  const T = a.nasal > 0 ? Math.PI : 0; // temporal direction
  const N = a.nasal > 0 ? 0 : Math.PI;
  const centres: number[] = [];
  let total = false;
  for (const z of zones) {
    if (z === 'superotemporal') centres.push(Math.atan2(-1, Math.cos(T)));
    else if (z === 'inferotemporal') centres.push(Math.atan2(1, Math.cos(T)));
    else if (z === 'superonasal') centres.push(Math.atan2(-1, Math.cos(N)));
    else if (z === 'inferonasal') centres.push(Math.atan2(1, Math.cos(N)));
    else if (z === 'macula') centres.push(T);
    else total = true; // diffuse / periphery → total detachment
  }
  if (!centres.length && !total) centres.push(-Math.PI / 2);
  const angDist = (x: number, y: number) => {
    let d = Math.abs(x - y) % (Math.PI * 2);
    return d > Math.PI ? Math.PI * 2 - d : d;
  };
  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const fovAng = Math.atan2(a.fovea.y - 0.5, a.fovea.x - 0.5);
  const fovR = Math.hypot(a.fovea.x - 0.5, a.fovea.y - 0.5);
  const ph = rng.float(0, 6.28);
  const pts: [number, number][] = [];
  const steps = 96;
  for (let i = 0; i < steps; i++) {
    const ang = (i / steps) * Math.PI * 2 - Math.PI;
    // membership: 1 inside a detached quadrant (±45°), falling off smoothly beyond
    let m = total ? 1 : 0;
    for (const c of centres) m = Math.max(m, 1 - smoothstep(0.75, 1.35, angDist(ang, c)));
    const rDet = (total ? 0.15 : 0.25) + 0.025 * Math.sin(ang * 3 + ph) + 0.012 * Math.sin(ang * 7 + ph * 2);
    let r = 0.8 + (rDet - 0.8) * m;
    if (maculaOff) {
      // the detachment balloons through the macula: a broad lobe past the fovea
      const lobe = 1 - smoothstep(0.45, 1.5, angDist(ang, fovAng));
      r = Math.min(r, r + (fovR - 0.085 - r) * lobe);
    } else {
      // macula-on: keep the boundary clear of the fovea
      const near = 1 - smoothstep(0.2, 0.9, angDist(ang, fovAng));
      r = Math.max(r, (fovR + 0.08) * near);
    }
    pts.push([0.5 + Math.cos(ang) * Math.max(0.04, r), 0.5 + Math.sin(ang) * Math.max(0.04, r)]);
  }
  return pts;
}

/** Point-in-polygon (even-odd). */
export function pointInPolygon(poly: ReadonlyArray<readonly [number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function computeFundusLayout(post: PosteriorSegment, eye: Eye, seed: number): FundusLayout {
  const swelling = post.disc.edema || post.disc.margins === 'elevated' ? 1.22 : 1;
  const a = anatomy(eye, swelling);
  const cup = cupProfile(post, a.nasal);
  const rxMm = a.disc.rx / U;
  const ryMm = a.disc.ry / U;
  const cupMm = (tx: number, ty: number) => {
    const th = Math.atan2(ty / ryMm, (-a.nasal * tx) / rxMm);
    return cup.r(th) * Math.hypot(Math.cos(th) * rxMm, Math.sin(th) * ryMm);
  };
  const tree = buildVessels(a, post, seed, { cupMm, cdr: cup.verticalCdr });
  if (post.vessels.avNicking) tree.crossings = findCrossings(tree);
  const { lesions, beads } = placeLesions(a, post, tree, seed);
  // paint (and list) deeper layers first, so e.g. sub-retinal blood hides drusen, GA covers them,
  // and the cherry-red spot sits on the whitening; the array order is otherwise the case's
  lesions.sort((p, q) => (LAYER[p.type] ?? 9) - (LAYER[q.type] ?? 9));
  const det = post.detachment;
  const totalLike = det?.zones.some((z) => z === 'diffuse');
  return {
    a, post, seed, swelling,
    cup,
    tree, lesions, beads,
    detachment: det && det.zones.length ? { zones: det.zones, maculaOff: det.maculaOff, polygon: detachmentBoundary(a, totalLike ? ['diffuse'] : det.zones, det.maculaOff, seed) } : undefined,
  };
}

/** The public, normalised hit-test map. */
export function layoutToMap(L: FundusLayout, view: FundusViewport): FundusMap {
  const { a, cup } = L;
  const r = (a.disc.rx + a.disc.ry) / 2;
  // measure the cup from its actual profile
  const top = cup.r(-Math.PI / 2);
  const bottom = cup.r(Math.PI / 2);
  const left = cup.r(Math.PI);
  const right = cup.r(0);
  const cx = a.disc.x + ((right - left) / 2) * a.disc.rx;
  const cy = a.disc.y + ((bottom - top) / 2) * a.disc.ry;
  const marks: FundusMark[] = L.lesions.map(({ type, zone, x, y, r: rr, source }) => ({ type, zone, x, y, r: rr, source }));
  if (L.detachment) {
    const poly = L.detachment.polygon;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let gy = 0.05; gy < 1; gy += 0.05) for (let gx = 0.05; gx < 1; gx += 0.05) {
      if (Math.hypot(gx - 0.5, gy - 0.5) > 0.48 || pointInPolygon(poly, gx, gy)) continue;
      sx += gx; sy += gy; n++;
    }
    if (n) marks.push({ type: 'retinal-detachment', zone: L.detachment.zones[0] ?? 'periphery', x: sx / n, y: sy / n, r: Math.min(0.4, Math.sqrt(n * 0.0025 / Math.PI)), source: -1 });
  }
  if (L.post.vitreous === 'hemorrhage') marks.push({ type: 'vitreous-hemorrhage', zone: 'diffuse', x: 0.5, y: 0.6, r: 0.35, source: -1 });
  if (L.post.vitreous === 'weiss-ring') marks.push({ type: 'weiss-ring', zone: 'disc', x: a.disc.x - a.nasal * 0.04, y: a.disc.y - 0.03, r: 0.05, source: -1 });
  return {
    eye: a.eye,
    seed: L.seed,
    mmPerUnit: 1 / U,
    disc: { x: a.disc.x, y: a.disc.y, rx: a.disc.rx, ry: a.disc.ry, r },
    cup: { x: cx, y: cy, rx: ((left + right) / 2) * a.disc.rx, ry: ((top + bottom) / 2) * a.disc.ry, cdr: (top + bottom) / 2 },
    macula: { x: a.fovea.x, y: a.fovea.y, r: 2.75 * U },
    fovea: { x: a.fovea.x, y: a.fovea.y, r: 0.75 * U },
    lesions: marks,
    detachment: L.detachment ? { ...L.detachment } : undefined,
    view,
  };
}

/** True when the world point lies on detached retina in this map. */
export function isDetachedAt(map: Pick<FundusMap, 'detachment'>, x: number, y: number): boolean {
  return !!map.detachment && !pointInPolygon(map.detachment.polygon, x, y);
}
