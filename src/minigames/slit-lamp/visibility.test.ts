/**
 * The picture and the scoring must agree: every sign the slit lamp scores has to be
 * drawn under some setting in which it is also resolvable, so a careful exam can reach
 * a full score without guessing. These findings mirror the five cases where the slit lamp
 * is essential (allergic, bacterial and viral conjunctivitis, zoster, keratoconus).
 */
import { describe, expect, it } from 'vitest';
import { buildFindings, type DeepPartial, type Eye, type PatientFindings } from '@core';
import { eyeStateFromFindings, type EyeState } from '@render';
import { gateState, presentOf } from './gate';
import {
  buildSites, clarity, defaultSetting, emptyCoverage, fissureMm, isResolvable, judgeTag, lidView, presetSetting, regionActive, RESOLVABLE, scoreSession,
  techniqueHint, zoneInView, zoneOf, type LampSetting, type Site, type Tag, type Technique,
} from './model';
import { createRng, EYES } from '@core';
import { makeSlitScenario } from './practice';
import { SL } from './strings';
import { HINT_HE } from './he';

const CASES: Record<string, DeepPartial<PatientFindings>> = {
  allergic: { anterior: {
    OD: { lids: ['lid-edema'], conjunctiva: ['diffuse-injection', 'papillae', 'chemosis', 'discharge-stringy'] },
    OS: { lids: ['lid-edema'], conjunctiva: ['diffuse-injection', 'papillae', 'chemosis', 'discharge-stringy'] },
  } },
  bacterial: { anterior: { OS: { lids: ['lid-edema'], conjunctiva: ['diffuse-injection', 'papillae', 'discharge-mucopurulent'] } } },
  viral: { anterior: {
    OD: { lids: ['lid-edema'], conjunctiva: ['diffuse-injection', 'follicles', 'discharge-watery', 'preauricular-node'], cornea: ['punctate-keratitis'] },
    OS: { conjunctiva: ['diffuse-injection', 'follicles', 'discharge-watery'] },
  } },
  hzo: { anterior: { OD: { lids: ['vesicles', 'lid-edema'], conjunctiva: ['diffuse-injection'], cornea: ['punctate-keratitis'], anteriorChamber: { cells: 1, flare: 1 } } } },
  keratoconus: { anterior: { OD: { conjunctiva: ['papillae'] }, OS: { conjunctiva: ['papillae'], cornea: ['cone-thinning', 'vogt-striae', 'fleischer-ring'] } } },
  lidLumps: { anterior: { OD: { lids: ['hordeolum'] }, OS: { lids: ['chalazion'] } } },
  vernal: { anterior: {
    OD: { conjunctiva: ['diffuse-injection', 'giant-papillae', 'discharge-stringy'] },
    OS: { conjunctiva: ['giant-papillae', 'papillae', 'chemosis'] },
  } },
};

/** Is this sign actually painted in the gated eye state? (Signs drawn by the lamp's own overlays → true.) */
function drawn(sign: string, st: EyeState): boolean {
  switch (sign) {
    case 'lids/vesicles': return !!st.vesicles;
    case 'lids/lid-edema': return (st.lidSwelling ?? 0) >= 0.5;
    case 'lids/hordeolum': return !!st.hordeolum;
    case 'lids/chalazion': return !!st.chalazion;
    case 'conj/papillae': return !!st.papillae && ((st.lowerLidDown ?? 0) > 0 || (st.upperLidEverted ?? 0) > 0);
    // the cobblestones are painted on the everted upper tarsal plate only (render/eye/tarsal.ts)
    case 'conj/giant-papillae': return !!st.giantPapillae && (st.upperLidEverted ?? 0) > 0;
    case 'conj/follicles': return !!st.follicles && (st.lowerLidDown ?? 0) > 0;
    case 'conj/injection/diffuse-injection': return st.rednessPattern === 'diffuse' && st.redness >= 0.5;
    case 'conj/injection/ciliary-flush': return st.rednessPattern === 'ciliary-flush';
    case 'conj/chemosis': return (st.chemosis ?? 0) > 0;
    case 'conj/discharge/discharge-stringy': return st.discharge === 'stringy';
    case 'conj/discharge/discharge-watery': return st.discharge === 'watery';
    case 'conj/discharge/discharge-mucopurulent': return st.discharge === 'mucopurulent';
    case 'cornea/epithelium/punctate-keratitis': return !!st.punctateKeratitis;
    case 'chamber/cells': return st.acCells > 0;
    case 'chamber/flare': return st.acFlare > 0;
    case 'chamber/van-herick': return true; // the optic section is always drawn
    case 'cornea/stroma/cone-thinning': case 'cornea/stroma/vogt-striae': case 'cornea/deposits/fleischer-ring': return true; // lamp overlays
    default: throw new Error(`no draw check for ${sign}`);
  }
}

const SETTINGS: LampSetting[] = (() => {
  const out: LampSetting[] = [];
  const techs: Technique[] = ['diffuse', 'broad', 'section', 'conical', 'retro'];
  for (const eye of ['OD', 'OS'] as Eye[]) {
    for (const t of techs) {
      for (const mag of [10, 16, 25] as const) {
        for (const lid of ['in-place', 'down', 'everted'] as const) {
          for (const lightsOff of [false, true]) {
            for (const filter of ['white', 'cobalt'] as const) out.push({ ...presetSetting(t, defaultSetting(eye)), mag, lidDown: lid === 'down', lidEverted: lid === 'everted', lightsOff, filter });
          }
        }
      }
    }
  }
  return out;
})();

function visibleSomewhere(f: PatientFindings, site: Site, seed: number): boolean {
  const base = eyeStateFromFindings(f, site.eye, { irisSeed: seed });
  const present = presentOf(buildSites(f, site.eye, seed));
  const sideOk = (s: LampSetting) => Math.sign(s.angle) === (site.eye === 'OD' ? 1 : -1);
  return SETTINGS.filter(sideOk).some((s) => {
    const px = site.zone ? (site.zone === 'lids' ? 0 : 8) : site.x;
    const py = site.zone ? (site.zone === 'lids' ? -6 : 0) : site.y;
    return isResolvable(site, s, px, py) && drawn(site.sign, gateState(base, s, present));
  });
}

describe('every scored sign can be seen', () => {
  for (const [name, patch] of Object.entries(CASES)) {
    it(`${name}: each site is drawn under a setting that resolves it`, () => {
      const f = buildFindings(40, patch);
      for (const eye of ['OD', 'OS'] as Eye[]) {
        const seed = eye === 'OD' ? 321 : 654;
        for (const site of buildSites(f, eye, seed)) expect(visibleSomewhere(f, site, seed), `${name} ${site.id}`).toBe(true);
      }
    });
  }
});

describe('palpebral signs need the lower lid drawn down', () => {
  const f = buildFindings(30, CASES.viral!);
  const base = eyeStateFromFindings(f, 'OD', { irisSeed: 5 });
  const present = presentOf(buildSites(f, 'OD', 5));
  const at16 = { ...defaultSetting('OD'), mag: 16 as const };
  it('hides papillae and follicles until the lid is drawn down at 16× or more', () => {
    expect(clarity('conj/follicles', at16)).toBeLessThan(RESOLVABLE);
    expect(clarity('conj/follicles', { ...at16, lidDown: true })).toBeGreaterThanOrEqual(RESOLVABLE);
    expect(clarity('conj/papillae', { ...at16, lidDown: true, mag: 10 })).toBeLessThan(RESOLVABLE);
    expect(gateState(base, at16, present).follicles).toBe(false);
    const down = gateState(base, { ...at16, lidDown: true }, present);
    expect(down.follicles).toBe(true);
    expect(down.lowerLidDown).toBe(1);
    expect(gateState(base, { ...at16, lidDown: true, mag: 10 }, present).follicles).toBe(false);
  });
  it('a tap on the exposed palpebral conjunctiva is a conjunctival tag, judged correct only with the lid down', () => {
    const sites = buildSites(f, 'OD', 5);
    const x = 1;
    const y = 8; // below the resting lid margin (~5.5 mm), inside the band exposed by the thumb
    expect(zoneOf(fissureMm(base), x, y)).toBe('lids');
    const zone = zoneOf(fissureMm({ ...base, lowerLidDown: 1 }), x, y);
    expect(zone).toBe('conj');
    const input = { eye: 'OD' as const, x, y, zone, leaf: 'conj/follicles' };
    expect(judgeTag(sites, new Set(), input, { ...at16, lidDown: true }, 0, 6).result).toBe('correct');
    expect(judgeTag(sites, new Set(), input, at16, 0, 6).result).toBe('unseen');
  });
  it('lid vesicles, styes and chalazia are gross signs, seen in diffuse light at low power', () => {
    const low = defaultSetting('OD');
    for (const sign of ['lids/vesicles', 'lids/hordeolum', 'lids/chalazion', 'lids/lid-edema']) expect(clarity(sign, low), sign).toBeGreaterThanOrEqual(RESOLVABLE);
  });
  it('tells the player how to bring them into view, in both editions', () => {
    expect(techniqueHint('conj/follicles')).toMatch(/lower lid/i);
    expect(techniqueHint('conj/papillae', 'he')).toBe(HINT_HE.palpebral);
    expect(techniqueHint('conj/pinguecula')).toMatch(/lower lid/i);
  });
});

/** Tag every site of a patient the way a careful examiner would; null when some site cannot be tagged correctly. */
function examine(f: PatientFindings, seedOf: (e: Eye) => number): { sites: Site[]; tags: Tag[] } | null {
  const sites: Site[] = [];
  const tags: Tag[] = [];
  for (const eye of EYES) {
    const seed = seedOf(eye);
    const mine = buildSites(f, eye, seed);
    sites.push(...mine);
    const view = lidView(eyeStateFromFindings(f, eye, { irisSeed: seed }));
    for (const site of mine) {
      const spots = site.zone ? [{ x: 0, y: -8.2 }, { x: 8, y: 0.5 }, { x: 0, y: -5 }, { x: 1, y: 8 }] : [{ x: site.x, y: site.y }];
      let done = false;
      for (const s of SETTINGS) {
        if (done || Math.sign(s.angle) !== (eye === 'OD' ? 1 : -1)) continue;
        for (const p of spots) {
          const zone = zoneInView(view, s, p.x, p.y);
          if (!zone) continue;
          const res = judgeTag(mine, new Set(), { eye, x: p.x, y: p.y, zone, leaf: site.grade ? `${site.sign}/${site.grade}` : site.sign }, s, p.x, p.y);
          if (res.result === 'correct' && res.siteId === site.id) { tags.push({ ...res, id: tags.length + 1 }); done = true; break; }
        }
      }
      if (!done) return null;
    }
  }
  return { sites, tags };
}

describe('giant papillae are an upper tarsal sign', () => {
  const f = buildFindings(14, CASES.vernal!);
  const seed = 77;
  const base = eyeStateFromFindings(f, 'OD', { irisSeed: seed });
  const sites = buildSites(f, 'OD', seed);
  const present = presentOf(sites);
  const view = lidView(base);
  const lamp = { ...defaultSetting('OD'), mag: 16 as const };
  const down: LampSetting = { ...lamp, lidDown: true };
  const everted: LampSetting = { ...lamp, lidEverted: true };

  it('cannot be resolved with the lid in place or the lower lid drawn down, at any power', () => {
    for (const mag of [10, 16, 25] as const) {
      expect(clarity('conj/giant-papillae', { ...lamp, mag })).toBeLessThan(RESOLVABLE);
      expect(clarity('conj/giant-papillae', { ...down, mag })).toBeLessThan(RESOLVABLE);
      expect(clarity('conj/giant-papillae', { ...everted, mag })).toBeGreaterThanOrEqual(RESOLVABLE);
    }
    // follicles stay a fornix sign; fine papillae may be read on either lid
    expect(clarity('conj/follicles', everted)).toBeLessThan(RESOLVABLE);
    expect(clarity('conj/papillae', everted)).toBeGreaterThanOrEqual(RESOLVABLE);
  });

  it('are painted only on the everted upper lid, and the lower lid shows no papillae the chart does not have', () => {
    expect(gateState(base, lamp, present).giantPapillae).toBe(false);
    const lower = gateState(base, down, present);
    expect(lower.giantPapillae).toBe(false);
    expect(lower.papillae).toBe(false); // OD charts giant papillae only
    expect(lower.upperLidEverted).toBeUndefined();
    const up = gateState(base, everted, present);
    expect(up.giantPapillae).toBe(true);
    expect(up.upperLidEverted).toBe(1);
    expect(up.lowerLidDown).toBe(0);
    // the other eye charts both: fine papillae on the lower lid, both on the upper
    const os = presentOf(buildSites(f, 'OS', seed));
    const osBase = eyeStateFromFindings(f, 'OS', { irisSeed: seed });
    expect(gateState(osBase, { ...down, angle: -30 }, os).papillae).toBe(true);
    expect(gateState(osBase, { ...everted, angle: -30 }, os)).toMatchObject({ papillae: true, giantPapillae: true });
  });

  it('can be tagged only on the everted tarsal plate', () => {
    const leaf = 'conj/giant-papillae';
    const plate = { x: 0, y: -5 };
    // lid in place: that spot is upper-lid skin; lower lid down: the palpebral conjunctiva is not where they are
    expect(zoneInView(view, lamp, plate.x, plate.y)).toBe('lids');
    expect(judgeTag(sites, new Set(), { eye: 'OD', ...plate, zone: 'lids', leaf }, lamp, 0, -5).result).toBe('wrong');
    const fornix = { x: 1, y: 8 };
    expect(zoneInView(view, down, fornix.x, fornix.y)).toBe('conj');
    expect(judgeTag(sites, new Set(), { eye: 'OD', ...fornix, zone: 'conj', leaf }, down, 0, 6).result).toBe('wrong');
    expect(judgeTag(sites, new Set(), { eye: 'OD', x: 9, y: 0, zone: 'conj', leaf }, lamp, 0, 0).result).toBe('wrong');
    // everted: the plate is the tarsal zone, and nothing else can be tagged
    expect(zoneInView(view, everted, plate.x, plate.y)).toBe('tarsal');
    expect(zoneInView(view, everted, 0, 3)).toBeNull();
    expect(zoneInView(view, everted, 0, -12)).toBeNull();
    expect(judgeTag(sites, new Set(), { eye: 'OD', ...plate, zone: 'tarsal', leaf }, everted, 0, -5).result).toBe('correct');
    // a plate tagged without the right light is "unseen", never credited
    expect(judgeTag(sites, new Set(), { eye: 'OD', ...plate, zone: 'tarsal', leaf }, { ...everted, filter: 'cobalt' }, 0, -5).result).toBe('unseen');
  });

  it('does not count the globe as examined while the lid is everted', () => {
    const broad: LampSetting = { ...presetSetting('broad', lamp), mag: 16 };
    expect(regionActive('cornea', broad, 0, 0)).toBe(true);
    expect(regionActive('cornea', { ...broad, lidEverted: true }, 0, 0)).toBe(false);
    expect(regionActive('lids', { ...lamp, lidEverted: true, mag: 10 }, 0, -3)).toBe(true);
  });

  it('tells the player to evert the upper lid, in both editions', () => {
    expect(techniqueHint('conj/giant-papillae')).toMatch(/evert the upper lid \(U\)/i);
    expect(techniqueHint('conj/giant-papillae')).not.toMatch(/lower lid/i);
    expect(techniqueHint('conj/giant-papillae', 'he')).toBe(HINT_HE.upperTarsal);
    expect(HINT_HE.upperTarsal).toContain('העפעף העליון');
    for (const k of ['upperLid', 'lidEverted', 'lidEvertedNote', 'evertedOnly'] as const) {
      expect(SL.en[k], k).toBeTruthy();
      expect(/[\u0590-\u05FF]/.test(SL.he[k]), k).toBe(true);
    }
    expect(JSON.stringify(SL)).not.toMatch(/Doctor|Dr\.|דוקטור|ד״ר/);
  });

  it('a practice allergic scenario with giant papillae can reach full marks', () => {
    let played = 0;
    for (let i = 1; i <= 400 && played < 6; i++) {
      const sc = makeSlitScenario(createRng(i), (i % 10) / 10);
      if (!EYES.some((e) => sc.findings.anterior[e].conjunctiva.includes('giant-papillae'))) continue;
      expect(sc.answer).toMatch(/^Allergic conjunctivitis\. .*giant papillae/);
      const run = examine(sc.findings, (e) => (e === 'OD' ? 321 : 654));
      expect(run, `scenario ${i}`).not.toBeNull();
      const full = { ...emptyCoverage(), lids: 9, conj: 9, cornea: 9, chamber: 9, iris: 9, lens: 9 };
      const score = scoreSession(run!.sites, run!.tags, { OD: full, OS: { ...full } }, 0, 60_000);
      expect(score.found).toBe(score.total);
      expect(score.recall).toBeCloseTo(1, 6);
      expect(score.wrong).toBe(0);
      expect(score.perfect).toBe(true);
      expect(score.accuracy).toBeCloseTo(1, 6);
      played++;
    }
    expect(played).toBeGreaterThanOrEqual(3);
  });

  it('every real-case pattern stays winnable with the new lid control', () => {
    for (const [name, patch] of Object.entries(CASES)) expect(examine(buildFindings(40, patch), (e) => (e === 'OD' ? 321 : 654)), name).not.toBeNull();
  });
});
