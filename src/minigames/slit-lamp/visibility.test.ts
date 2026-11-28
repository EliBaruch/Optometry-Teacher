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
import { buildSites, clarity, defaultSetting, fissureMm, isResolvable, judgeTag, presetSetting, RESOLVABLE, techniqueHint, zoneOf, type LampSetting, type Site, type Technique } from './model';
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
};

/** Is this sign actually painted in the gated eye state? (Signs drawn by the lamp's own overlays → true.) */
function drawn(sign: string, st: EyeState): boolean {
  switch (sign) {
    case 'lids/vesicles': return !!st.vesicles;
    case 'lids/lid-edema': return (st.lidSwelling ?? 0) >= 0.5;
    case 'lids/hordeolum': return !!st.hordeolum;
    case 'lids/chalazion': return !!st.chalazion;
    case 'conj/papillae': return !!st.papillae && (st.lowerLidDown ?? 0) > 0;
    case 'conj/giant-papillae': return !!st.giantPapillae && (st.lowerLidDown ?? 0) > 0;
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
        for (const lidDown of [false, true]) {
          for (const lightsOff of [false, true]) {
            for (const filter of ['white', 'cobalt'] as const) out.push({ ...presetSetting(t, defaultSetting(eye)), mag, lidDown, lightsOff, filter });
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
