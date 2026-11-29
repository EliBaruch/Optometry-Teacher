/**
 * Clinical-consistency checks for the anterior-segment / glaucoma case group.
 * Complements tests/content.test.ts (which also needs the Diagnosis registry).
 */
import { describe, expect, it } from 'vitest';
import { ALL_TESTS, EYES, URGENCIES, type ClinicalCase, type Eye } from '@core';

const mods = import.meta.glob<{ default: ClinicalCase | ClinicalCase[] }>('./*.ts', { eager: true });
const cases: ClinicalCase[] = Object.entries(mods)
  .filter(([f]) => !f.includes('.test.'))
  .flatMap(([, m]) => (Array.isArray(m.default) ? m.default : [m.default]));
/** Every case of a diagnosis (a common diagnosis may have a second patient). */
const casesOf = (dx: string) => cases.filter((c) => c.diagnosis === dx);
/** THE case of a diagnosis that has exactly one patient (fails loudly if a second one appears). */
const byDx = (dx: string) => {
  const xs = casesOf(dx);
  expect(xs.map((c) => c.id), `${dx} should have exactly one case here; use casesOf()`).toHaveLength(1);
  return xs[0]!;
};
/** Diagnoses with a second patient in this folder, and how many cases each now has. */
const SECOND_PATIENTS = ['dry-eye', 'allergic-conjunctivitis', 'cataract', 'anterior-uveitis', 'poag', 'acute-angle-closure'] as const;
const historyOf = (c: ClinicalCase) => c.history.map((h) => `${h.q} ${h.a}`).join(' ');

/**
 * Typical unaided logMAR for a given dioptric blur in an otherwise healthy eye (clinical rule of
 * thumb: -1.00 ≈ 6/15, -2.00 ≈ 6/36, -3.00 ≈ 6/90, then flattening out around 6/120–6/180).
 */
function expectedBlurLogMAR(blurD: number): number {
  return blurD <= 3.25 ? 0.4 * blurD : Math.min(1.6, 1.3 + 0.05 * (blurD - 3.25));
}
/** Dioptric blur strength of a minus-cyl Rx: √(SE² + (cyl/2)²). */
function blurStrength(sphere: number, cylinder: number): number {
  const se = sphere + cylinder / 2;
  return Math.sqrt(se * se + (cylinder / 2) ** 2);
}

const SIN_WORDS = /\b(sins?|deadly|vices?|pride|greed|envy|gluttony|lust|wrath|sloth)\b/i;
const RELIGIOUS = /\b(god|lord|church|hymn|pray|prayer|heaven|hell|christening)\b/i;

describe('anterior case group', () => {
  it('has 29 cases with unique ids: 23 diagnoses, six of them with a second patient', () => {
    expect(cases).toHaveLength(29);
    expect(new Set(cases.map((c) => c.id)).size).toBe(29);
    expect(new Set(cases.map((c) => c.diagnosis)).size).toBe(23);
    const counts = new Map<string, number>();
    for (const c of cases) counts.set(c.diagnosis, (counts.get(c.diagnosis) ?? 0) + 1);
    for (const [dx, n] of counts) expect(n, dx).toBeLessThanOrEqual(2);
    expect([...counts].filter(([, n]) => n === 2).map(([dx]) => dx).sort()).toEqual([...SECOND_PATIENTS].sort());
  });

  it.each(SECOND_PATIENTS.map((dx) => [dx] as const))('%s: the two patients are genuinely different people and presentations', (dx) => {
    const [a, b] = casesOf(dx);
    expect(a && b, dx).toBeTruthy();
    // Different person: name, occupation, and an age band or sex apart.
    expect(a!.patient.name).not.toBe(b!.patient.name);
    expect(a!.patient.occupation).not.toBe(b!.patient.occupation);
    const ageBand = (age: number) => (age < 18 ? 'child' : age < 40 ? 'young' : age < 65 ? 'middle' : 'older');
    expect(ageBand(a!.patient.age) !== ageBand(b!.patient.age) || a!.patient.sex !== b!.patient.sex, `${dx}: same age band and sex`).toBe(true);
    // Different story and a different answer board.
    expect(a!.chiefComplaint).not.toBe(b!.chiefComplaint);
    expect(a!.differentials.filter((d) => !b!.differentials.includes(d)).length, `${dx}: identical differentials`).toBeGreaterThan(0);
    expect(b!.differentials.filter((d) => !a!.differentials.includes(d)).length, `${dx}: identical differentials`).toBeGreaterThan(0);
    // Different patient avatar, so the face is not the giveaway either.
    expect(JSON.stringify(a!.patient.avatar)).not.toBe(JSON.stringify(b!.patient.avatar));
  });

  it('second patients take the difficulty the brief set, and one-eyed diseases arrive in the other eye', () => {
    const second: Record<string, [string, number]> = {
      'dry-eye': ['ant-dry-eye-isotretinoin', 1],
      'allergic-conjunctivitis': ['ant-allergic-conj-dog-groomer', 1],
      'cataract': ['ant-cataract-tennis-coach', 2],
      'anterior-uveitis': ['ant-uveitis-ceramicist', 3],
      'poag': ['ant-poag-midwife', 3],
      'acute-angle-closure': ['ant-angle-closure-power-cut', 4],
    };
    for (const [dx, [id, difficulty]] of Object.entries(second)) {
      const c = cases.find((x) => x.id === id);
      expect(c?.diagnosis, id).toBe(dx);
      expect(c?.difficulty, id).toBe(difficulty);
    }
    const hotEye = (c: ClinicalCase) => EYES.filter((e) => (c.findings.external?.redEye ?? []).includes(e));
    for (const dx of ['anterior-uveitis', 'acute-angle-closure']) {
      const [a, b] = casesOf(dx).map(hotEye);
      expect(a, dx).toHaveLength(1);
      expect(b, dx).toHaveLength(1);
      expect(a![0], dx).not.toBe(b![0]);
    }
  });

  it('every lid, surface and glaucoma diagnosis of the codex has a patient', () => {
    const dxs = new Set(cases.map((c) => c.diagnosis));
    for (const dx of ['blepharitis', 'hordeolum', 'chalazion', 'pinguecula', 'episcleritis', 'ocular-hypertension', 'normal-tension-glaucoma']) {
      expect(dxs.has(dx), dx).toBe(true);
    }
  });

  it('spreads difficulty 1..5 and covers every urgency tier', () => {
    expect(new Set(cases.map((c) => c.difficulty))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(new Set(cases.map((c) => c.urgency))).toEqual(new Set(URGENCIES));
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s is well-formed', (_id, c) => {
    expect(c.history.length).toBeGreaterThanOrEqual(6);
    expect(c.history.length).toBeLessThanOrEqual(10);
    expect(c.history.filter((h) => h.relevance === 'key').length).toBeGreaterThanOrEqual(2);
    expect(c.history.some((h) => h.relevance === 'red-herring' || h.relevance === 'neutral')).toBe(true);
    expect(c.differentials.length).toBeGreaterThanOrEqual(3);
    expect(c.differentials.length).toBeLessThanOrEqual(5);
    expect(c.teachingPoints.length).toBeGreaterThanOrEqual(3);
    expect(c.teachingPoints.length).toBeLessThanOrEqual(5);
    expect(c.sources?.length ?? 0).toBeGreaterThanOrEqual(1);
    for (const s of c.sources ?? []) expect(s).toMatch(/^https:\/\//);
    for (const t of [...c.essentialTests, ...c.helpfulTests]) expect(ALL_TESTS).toContain(t);
    expect(c.essentialTests.filter((t) => c.helpfulTests.includes(t))).toEqual([]);
    const text = JSON.stringify(c);
    expect(text).not.toMatch(SIN_WORDS);
    expect(text).not.toMatch(RELIGIOUS);
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s has internally consistent findings', (_id, c) => {
    const f = c.findings;
    for (const eye of EYES) {
      const va = f.va[eye];
      expect(va.bestCorrected).toBeLessThanOrEqual(va.uncorrected + 1e-9);
      if (va.pinhole !== undefined) expect(va.pinhole).toBeLessThanOrEqual(va.uncorrected + 1e-9);
      expect(f.refraction[eye].cylinder).toBeLessThanOrEqual(0);
      // Keratometric astigmatism should roughly track refractive cylinder.
      const k = f.keratometry[eye];
      expect(k.k2).toBeGreaterThanOrEqual(k.k1);
      const cyl = Math.abs(f.refraction[eye].cylinder);
      if (cyl >= 1) expect(Math.abs(k.k2 - k.k1 - cyl)).toBeLessThanOrEqual(0.75);
      const ac = f.anterior[eye].anteriorChamber;
      if (ac.cells > 0 || ac.flare > 0) expect(f.anterior[eye].conjunctiva.some((s) => s !== 'normal')).toBe(true);
      if (f.anterior[eye].tbutSec !== undefined && f.anterior[eye].tbutSec! < 10) {
        expect(f.anterior[eye].cornea).toContain('reduced-tbut');
      }
    }
    // Every externally red eye must have an abnormal conjunctiva on that eye.
    for (const eye of f.external?.redEye ?? []) {
      expect(f.anterior[eye].conjunctiva.some((s) => s !== 'normal'), `${eye} red but conj normal`).toBe(true);
    }
    if (c.emergency) {
      expect(['urgent', 'emergency']).toContain(c.urgency);
      expect(c.emergency.timeLimitSec).toBeGreaterThanOrEqual(90);
      expect(c.emergency.timeLimitSec).toBeLessThanOrEqual(180);
    }
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s: unaided acuity matches the myopic/astigmatic error', (_id, c) => {
    for (const eye of EYES) {
      const rx = c.findings.refraction[eye];
      const va = c.findings.va[eye];
      const se = rx.sphere + rx.cylinder / 2;
      const blur = blurStrength(rx.sphere, rx.cylinder);
      if (se > 0 || blur < 0.75) continue; // hyperopes depend on accommodation; skip trivial errors
      const refractiveOnly = expectedBlurLogMAR(blur);
      // Never better than refraction or pathology alone allows (−0.15), never worse than both stacked (+0.3).
      const floor = Math.max(va.bestCorrected, refractiveOnly) - 0.15;
      const ceiling = va.bestCorrected + refractiveOnly + 0.3;
      expect(va.uncorrected, `${eye} unaided ${va.uncorrected} vs blur ${blur.toFixed(2)} D`).toBeGreaterThanOrEqual(floor);
      expect(va.uncorrected, `${eye} unaided ${va.uncorrected} vs blur ${blur.toFixed(2)} D`).toBeLessThanOrEqual(ceiling);
    }
  });

  it('acuity rule of thumb is sane', () => {
    expect(expectedBlurLogMAR(1)).toBeCloseTo(0.4);
    expect(expectedBlurLogMAR(3)).toBeCloseTo(1.2);
    expect(expectedBlurLogMAR(6)).toBeLessThanOrEqual(1.6);
    expect(blurStrength(-1.5, -2)).toBeCloseTo(Math.sqrt(2.5 ** 2 + 1));
  });

  it('a fixed pupil is the same size in light and dark', () => {
    for (const c of cases) {
      for (const eye of EYES) {
        if (c.findings.pupils.reactivity[eye] !== 'fixed') continue;
        expect(c.findings.pupils.sizeDarkMm[eye], c.id).toBe(c.findings.pupils.sizeLightMm[eye]);
      }
    }
  });

  it('corneal foreign body: fragment visible, stains, and the intraocular check is essential', () => {
    const c = byDx('corneal-foreign-body');
    const os = c.findings.anterior.OS;
    expect(os.cornea).toContain('foreign-body');
    expect(os.fluorescein).not.toBe('none');
    expect(c.findings.anterior.OD.fluorescein).toBe('none');
    expect(c.essentialTests).toEqual(expect.arrayContaining(['fluorescein', 'ophthalmoscopy', 'slit-lamp']));
    const text = JSON.stringify(c);
    expect(text).toMatch(/grind[^.]*high-velocity/i);
    expect(text).toMatch(/Seidel/);
    expect(text).toMatch(/never MRI/i);
  });

  it('grinding is treated as high-velocity in both trauma cases', () => {
    for (const dx of ['corneal-abrasion', 'corneal-foreign-body']) {
      expect(JSON.stringify(byDx(dx)), dx).toMatch(/grind/i);
    }
  });

  it('only true time-critical cases carry a timer', () => {
    const timed = [...new Set(cases.filter((c) => c.emergency).map((c) => c.diagnosis))].sort();
    expect(timed).toEqual(['acute-angle-closure', 'microbial-keratitis']);
    for (const c of casesOf('acute-angle-closure')) expect(c.emergency, c.id).toBeDefined();
  });

  it.each(casesOf('acute-angle-closure').map((c) => [c.id, c] as const))('angle closure %s: high IOP, fixed mid-dilated pupil, oedema, narrow fellow angle', (_id, c) => {
    const f = c.findings;
    const eye: Eye = f.iop.OD >= f.iop.OS ? 'OD' : 'OS';
    const fellow: Eye = eye === 'OD' ? 'OS' : 'OD';
    expect(f.iop[eye]).toBeGreaterThanOrEqual(40);
    expect(f.iop[fellow]).toBeLessThanOrEqual(21);
    expect(f.pupils.reactivity[eye]).toBe('fixed');
    expect(f.pupils.shape?.[eye]).toBe('mid-dilated');
    expect(f.pupils.reactivity[fellow]).toBe('brisk');
    expect(f.anterior[eye].cornea).toContain('edema');
    expect(f.anterior[eye].anteriorChamber.vanHerick).toBe(1);
    expect(f.anterior[fellow].anteriorChamber.vanHerick).toBeLessThanOrEqual(2);
    expect(f.refraction[fellow].sphere).toBeGreaterThan(0); // hyperope
    expect(f.external?.redEye).toEqual([eye]);
    expect(c.urgency).toBe('emergency');
    expect(c.essentialTests).toEqual(expect.arrayContaining(['tonometry', 'slit-lamp', 'pupils']));
    expect(c.differentials).toContain('anterior-uveitis');
    // A trigger that dilates the pupil, and the warning spells that came before.
    expect(historyOf(c)).toMatch(/dark/i);
    expect(historyOf(c)).toMatch(/cold-and-flu|antihistamine|amitriptyline/i);
    expect(historyOf(c)).toMatch(/before|fortnight/i);
  });

  it('the second angle closure is triggered by a tricyclic antidepressant, which management stops', () => {
    const c = cases.find((x) => x.id === 'ant-angle-closure-power-cut')!;
    expect(historyOf(c)).toMatch(/amitriptyline/i);
    expect(c.management).toMatch(/stop the amitriptyline/i);
    expect(c.teachingPoints.join(' ')).toMatch(/anticholinergic/i);
  });

  it.each(casesOf('anterior-uveitis').map((c) => [c.id, c] as const))('uveitis %s: small pupil, cells/flare, KPs, clear cornea, low-normal IOP', (_id, c) => {
    const f = c.findings;
    const eye: Eye = f.anterior.OD.anteriorChamber.cells > 0 ? 'OD' : 'OS';
    const fellow: Eye = eye === 'OD' ? 'OS' : 'OD';
    expect(f.anterior[fellow].anteriorChamber.cells).toBe(0);
    expect(f.pupils.sizeLightMm[eye]).toBeLessThan(f.pupils.sizeLightMm[fellow]);
    expect(f.pupils.shape?.[eye]).not.toBe('mid-dilated');
    expect(f.anterior[eye].anteriorChamber.cells).toBeGreaterThanOrEqual(1);
    expect(f.anterior[eye].conjunctiva).toContain('ciliary-flush');
    expect(f.anterior[eye].cornea).toContain('keratic-precipitates');
    for (const s of ['infiltrate', 'ulcer', 'abrasion', 'dendrite'] as const) expect(f.anterior[eye].cornea).not.toContain(s);
    expect(f.anterior[eye].fluorescein).toBe('none');
    expect(f.iop[eye]).toBeLessThanOrEqual(f.iop[fellow]);
    expect(f.external?.photophobia).toBe(true);
    expect(c.urgency).toBe('urgent');
  });

  it('uveitis in a lens wearer with Crohn’s: keratitis and episcleritis are on the board and ruled out', () => {
    const c = cases.find((x) => x.id === 'ant-uveitis-ceramicist')!;
    expect(c.differentials).toEqual(expect.arrayContaining(['microbial-keratitis', 'episcleritis']));
    expect(c.essentialTests).toContain('fluorescein');
    expect(historyOf(c)).toMatch(/Crohn/);
    expect(historyOf(c)).toMatch(/lens/i);
    expect(c.management).toMatch(/No contact lenses/);
    // Seen before synechiae: the pupil is still round, so the cycloplegic is preventive.
    expect(c.findings.anterior.OS.iris).toEqual(['normal']);
    expect(c.findings.pupils.shape?.OS).toBe('round');
  });

  it.each(casesOf('cataract').map((c) => [c.id, c] as const))('cataract %s: a graded lens opacity, pinhole gives little or no gain, no RAPD', (_id, c) => {
    const f = c.findings;
    for (const eye of EYES) expect(f.va[eye].pinhole).toBeGreaterThanOrEqual(f.va[eye].bestCorrected);
    expect(f.pupils.rapd).toBe('none');
    expect(EYES.some((e) => (f.anterior[e].lensGrade ?? 0) >= 2 && f.anterior[e].lens.some((l) => l !== 'clear' && l !== 'iol'))).toBe(true);
    expect(EYES.some((e) => f.redReflex[e] === 'dull')).toBe(true);
    expect(c.essentialTests).toEqual(expect.arrayContaining(['slit-lamp', 'visual-acuity']));
    expect(c.helpfulTests).toEqual(expect.arrayContaining(['pupils', 'ophthalmoscopy', 'amsler']));
  });

  it('young steroid cataract: posterior subcapsular, near worse than distance, steroid history, pressure checked', () => {
    const c = cases.find((x) => x.id === 'ant-cataract-tennis-coach')!;
    const f = c.findings;
    expect(c.patient.age).toBeLessThan(50);
    for (const eye of EYES) expect(f.anterior[eye].lens).toEqual(['posterior-subcapsular']);
    expect(f.anterior.OS.lensGrade!).toBeGreaterThan(f.anterior.OD.lensGrade!);
    expect(f.va.OS.nearUncorrected!).toBeGreaterThan(f.va.OS.uncorrected);
    // No presbyopia to blame for the near blur at 36.
    expect(f.refraction.OS.add ?? 0).toBe(0);
    expect(historyOf(c)).toMatch(/prednisolone/i);
    expect(c.helpfulTests).toContain('tonometry');
    for (const eye of EYES) expect(f.iop[eye]).toBeLessThanOrEqual(21);
    // The macula and nerve are healthy, so CSC and optic neuritis are excluded by the tests on offer.
    expect(c.differentials).toEqual(expect.arrayContaining(['central-serous', 'optic-neuritis']));
    for (const eye of EYES) {
      expect(f.amsler[eye].result).toBe('normal');
      expect(f.posterior[eye].detachment).toBeUndefined();
      expect(f.colorVision[eye].type).toBe('normal');
    }
  });

  it.each(casesOf('poag').map((c) => [c.id, c] as const))('POAG %s: rim thinning pairs with the matching field defect in the same eye', (_id, c) => {
    const f = c.findings;
    // Inferior rim → superior field (arcuate or the game's superior nasal step); superior rim → inferior arcuate.
    const matches: Record<string, string[]> = { inferior: ['superior-arcuate', 'nasal-step'], superior: ['inferior-arcuate'] };
    const damaged = EYES.filter((e) => (f.posterior[e].disc.rimThinning ?? 'none') !== 'none');
    expect(damaged.length).toBeGreaterThan(0);
    for (const e of damaged) expect(matches[f.posterior[e].disc.rimThinning!], `${e}`).toContain(f.fields[e]);
    const worse: Eye = f.posterior.OD.disc.cdr >= f.posterior.OS.disc.cdr ? 'OD' : 'OS';
    expect(f.posterior[worse].disc.cdr).toBeGreaterThanOrEqual(0.7);
    expect(f.iop[worse]).toBeGreaterThan(21);
    expect(f.pupils.rapd).toBe(worse);
    for (const e of EYES) expect(f.va[e].bestCorrected, e).toBeLessThanOrEqual(0);
    expect(c.urgency).toBe('routine');
  });

  it('the routine-check POAG is bilateral, worse on the left, with a different disc and field pattern from the first', () => {
    const first = cases.find((x) => x.id === 'ant-poag-night-bus')!.findings;
    const c = cases.find((x) => x.id === 'ant-poag-midwife')!;
    const f = c.findings;
    expect(f.fields.OS).toBe('inferior-arcuate');
    expect(f.posterior.OS.disc.rimThinning).toBe('superior');
    expect(EYES.every((e) => f.fields[e] !== 'full')).toBe(true);
    expect(EYES.every((e) => f.iop[e] > 21)).toBe(true);
    expect(f.fields.OS).not.toBe(first.fields.OD);
    expect(f.posterior.OS.lesions.some((l) => l.type === 'disc-hemorrhage')).toBe(false);
    // A branch vein occlusion is the field mimic on her board, and her fundus has no haemorrhages.
    expect(c.differentials).toContain('brvo');
    for (const e of EYES) expect(f.posterior[e].lesions).toEqual([]);
    expect(c.triageNote).toMatch(/corneal thickness/i);
  });

  it.each(casesOf('dry-eye').map((c) => [c.id, c] as const))('dry eye %s: fast tear break-up and staining in both eyes, quiet conjunctiva, no itch', (_id, c) => {
    for (const eye of EYES) {
      const a = c.findings.anterior[eye];
      expect(a.tbutSec!, eye).toBeLessThan(10);
      expect(a.fluorescein, eye).not.toBe('none');
      expect(a.conjunctiva.filter((s) => ['papillae', 'giant-papillae', 'follicles', 'discharge-mucopurulent', 'preauricular-node'].includes(s)), eye).toEqual([]);
      expect(a.cornea.filter((s) => ['infiltrate', 'ulcer', 'dendrite'].includes(s)), eye).toEqual([]);
    }
    expect(c.essentialTests).toEqual(expect.arrayContaining(['slit-lamp', 'fluorescein']));
    expect(c.differentials).toContain('allergic-conjunctivitis');
    expect(historyOf(c)).toMatch(/not itchy/i);
  });

  it('drug-induced dry eye: isotretinoin, meibomian glands, and the course is not stopped', () => {
    const c = cases.find((x) => x.id === 'ant-dry-eye-isotretinoin')!;
    expect(historyOf(c)).toMatch(/isotretinoin/i);
    for (const eye of EYES) expect(c.findings.anterior[eye].lids).toContain('meibomian-dysfunction');
    expect(c.management).toMatch(/no reason to stop/i);
    expect(c.differentials).toContain('microbial-keratitis');
  });

  it.each(casesOf('allergic-conjunctivitis').map((c) => [c.id, c] as const))('allergy %s: bilateral papillae and chemosis, no follicles or node, clear cornea, itch', (_id, c) => {
    for (const eye of EYES) {
      const a = c.findings.anterior[eye];
      expect(a.conjunctiva, eye).toEqual(expect.arrayContaining(['papillae', 'chemosis']));
      expect(a.conjunctiva, eye).not.toContain('follicles');
      expect(a.conjunctiva, eye).not.toContain('preauricular-node');
      expect(a.conjunctiva, eye).not.toContain('discharge-mucopurulent');
      expect(a.cornea, eye).toEqual(['clear']);
      expect(a.tbutSec ?? 12, eye).toBeGreaterThanOrEqual(10);
    }
    expect(c.findings.external?.redEye).toEqual(['OD', 'OS']);
    expect(c.differentials).toContain('viral-conjunctivitis');
    expect(historyOf(c)).toMatch(/itch/i);
  });

  it('perennial adult allergy: all year, better away from work, rebound from decongestant drops', () => {
    const c = cases.find((x) => x.id === 'ant-allergic-conj-dog-groomer')!;
    expect(c.patient.age).toBeGreaterThanOrEqual(18);
    expect(historyOf(c)).toMatch(/all year/i);
    expect(historyOf(c)).toMatch(/redness-relief/i);
    expect(c.management).toMatch(/^Stop the decongestant/);
    expect(c.tags).toContain('perennial');
  });

  it('keratitis cases stain with the right pattern on the affected eye only', () => {
    const pairs: [string, Eye, string][] = [
      ['hsv-keratitis', 'OD', 'dendritic'],
      ['microbial-keratitis', 'OD', 'round-ulcer'],
      ['corneal-abrasion', 'OD', 'linear-abrasion'],
    ];
    for (const [dx, eye, pattern] of pairs) {
      const f = byDx(dx).findings;
      expect(f.anterior[eye].fluorescein, dx).toBe(pattern);
      expect(f.anterior[eye === 'OD' ? 'OS' : 'OD'].fluorescein, dx).toBe('none');
    }
  });
});

/** The lid lumps, surface lesions and pressure/nerve cases must show exactly the sign that separates them. */
describe('anterior case group: lids, surface and the glaucoma spectrum', () => {
  const quietChamber = (c: ClinicalCase) =>
    EYES.every((e) => c.findings.anterior[e].anteriorChamber.cells === 0 && c.findings.anterior[e].anteriorChamber.flare === 0);
  const historyText = (c: ClinicalCase) => c.history.map((h) => `${h.q} ${h.a}`).join(' ');

  it('blepharitis: both lid margins, white eyes, stable tear film (so it is not dry eye)', () => {
    const c = byDx('blepharitis');
    for (const eye of EYES) {
      const a = c.findings.anterior[eye];
      expect(a.lids, eye).toContain('anterior-blepharitis');
      expect(a.conjunctiva, eye).toEqual(['normal']);
      expect(a.fluorescein, eye).toBe('none');
      expect(a.tbutSec ?? 12, eye).toBeGreaterThanOrEqual(10);
    }
    expect(c.essentialTests).toContain('slit-lamp');
    expect(c.differentials).toContain('dry-eye');
    expect(historyText(c)).toMatch(/morning/i);
  });

  it('hordeolum vs chalazion: one lid lump each, tender and acute vs painless and weeks old', () => {
    const h = byDx('hordeolum');
    const ch = byDx('chalazion');
    const lumps = (c: ClinicalCase, sign: 'hordeolum' | 'chalazion') => EYES.filter((e) => c.findings.anterior[e].lids.includes(sign));
    expect(lumps(h, 'hordeolum')).toEqual(['OS']);
    expect(lumps(h, 'chalazion')).toEqual([]);
    expect(lumps(ch, 'chalazion')).toEqual(['OD']);
    expect(lumps(ch, 'hordeolum')).toEqual([]);
    expect(h.differentials).toContain('chalazion');
    expect(ch.differentials).toContain('hordeolum');
    expect(historyText(h)).toMatch(/throbs|tender|sore/i);
    expect(historyText(ch)).toMatch(/not at all|feel nothing/i);
    expect(historyText(ch)).toMatch(/five weeks/i);
    // A stye is checked for orbital spread: eyes move fully, no RAPD, and those tests count.
    expect(h.findings.pupils.rapd).toBe('none');
    expect(h.findings.motility.painOnMovement ?? false).toBe(false);
    expect(h.helpfulTests).toEqual(expect.arrayContaining(['motility', 'pupils']));
    for (const c of [h, ch]) {
      expect(c.findings.external?.redEye ?? [], c.id).toEqual([]);
      expect(quietChamber(c), c.id).toBe(true);
    }
  });

  it('pinguecula: bilateral, never a pterygium, and the cornea stays regular', () => {
    const c = byDx('pinguecula');
    for (const eye of EYES) {
      expect(c.findings.anterior[eye].conjunctiva, eye).toContain('pinguecula');
      expect(c.findings.anterior[eye].conjunctiva, eye).not.toContain('pterygium');
      expect(c.findings.keratometry[eye].mires, eye).toBe('regular');
      expect(Math.abs(c.findings.refraction[eye].cylinder), eye).toBeLessThanOrEqual(0.5);
    }
    expect(c.differentials).toContain('pterygium');
    expect(c.helpfulTests).toContain('keratometry');
  });

  it('episcleritis: one sectoral red eye with a quiet chamber, clear cornea, normal pupils and vision', () => {
    const c = byDx('episcleritis');
    const f = c.findings;
    expect(f.external?.redEye).toEqual(['OS']);
    expect(f.anterior.OS.conjunctiva).toContain('sectoral-injection');
    expect(f.anterior.OS.conjunctiva.filter((s) => s.startsWith('discharge') || s === 'follicles' || s === 'papillae')).toEqual([]);
    expect(f.anterior.OS.cornea).toEqual(['clear']);
    expect(f.anterior.OS.fluorescein).toBe('none');
    expect(quietChamber(c)).toBe(true);
    expect(f.pupils.reactivity.OS).toBe('brisk');
    expect(f.pupils.sizeLightMm.OS).toBe(f.pupils.sizeLightMm.OD);
    expect(f.va.OS.bestCorrected).toBeLessThanOrEqual(0);
    expect(f.external?.photophobia ?? false).toBe(false);
    expect(c.differentials).toEqual(expect.arrayContaining(['anterior-uveitis', 'viral-conjunctivitis']));
    // The scleritis red flag is taught even though scleritis is not a codex entry.
    expect([...c.teachingPoints, ...(c.redFlags ?? [])].join(' ')).toMatch(/scleritis/i);
  });

  it('ocular hypertension: high pressure, healthy symmetric nerves, full fields, open angles', () => {
    const c = byDx('ocular-hypertension');
    const f = c.findings;
    for (const eye of EYES) {
      expect(f.iop[eye], eye).toBeGreaterThan(21);
      expect(f.iop[eye], eye).toBeLessThan(35);
      expect(f.posterior[eye].disc.cdr, eye).toBeLessThanOrEqual(0.4);
      expect(f.posterior[eye].disc.rimThinning ?? 'none', eye).toBe('none');
      expect(f.posterior[eye].lesions.some((l) => l.type === 'disc-hemorrhage'), eye).toBe(false);
      expect(f.fields[eye], eye).toBe('full');
      expect(f.anterior[eye].anteriorChamber.vanHerick, eye).toBeGreaterThanOrEqual(3);
    }
    expect(Math.abs(f.posterior.OD.disc.cdr - f.posterior.OS.disc.cdr)).toBeLessThan(0.2);
    expect(f.pupils.rapd).toBe('none');
    expect(c.essentialTests).toEqual(expect.arrayContaining(['tonometry', 'ophthalmoscopy', 'visual-fields']));
    expect(c.triageNote).toMatch(/corneal thickness/i);
    expect(c.differentials).toEqual(expect.arrayContaining(['poag', 'normal-tension-glaucoma']));
  });

  it('normal-tension glaucoma: glaucomatous disc and matching field with pressure ≤ 21, no neuro mimic signs', () => {
    const c = byDx('normal-tension-glaucoma');
    const f = c.findings;
    for (const eye of EYES) {
      expect(f.iop[eye], eye).toBeLessThanOrEqual(21);
      expect(f.posterior[eye].disc.color, eye).toBe('pink');
      expect(f.va[eye].bestCorrected, eye).toBeLessThanOrEqual(0);
      expect(f.colorVision[eye].type, eye).toBe('normal');
    }
    expect(f.posterior.OS.disc.rimThinning).toBe('inferior');
    expect(f.posterior.OS.disc.cdr).toBeGreaterThanOrEqual(0.7);
    expect(f.posterior.OS.lesions.some((l) => l.type === 'disc-hemorrhage')).toBe(true);
    expect(f.fields.OS).toBe('superior-arcuate');
    expect(f.fields.OD).toBe('full');
    // Paracentral loss near fixation (her "smudge above the words") sits in the same, superior hemifield.
    expect(f.amsler.OS.result).toBe('paracentral-scotoma');
    expect(f.amsler.OS.center?.y ?? 0).toBeGreaterThan(0);
    expect(f.amsler.OD.result).toBe('normal');
    expect(f.pupils.rapd).toBe('OS' satisfies Eye);
    expect(c.essentialTests).toEqual(expect.arrayContaining(['tonometry', 'ophthalmoscopy', 'visual-fields']));
    expect(c.helpfulTests).toEqual(expect.arrayContaining(['pupils', 'color-vision']));
    expect(c.differentials).toEqual(expect.arrayContaining(['poag', 'ocular-hypertension']));
    expect(historyText(c)).toMatch(/migraine/i);
  });

  it('the three pressure/nerve cases are told apart by IOP and the nerve alone', () => {
    const glaucomatous = (c: ClinicalCase) => EYES.some((e) => c.findings.fields[e] !== 'full' && (c.findings.posterior[e].disc.rimThinning ?? 'none') !== 'none');
    const highIop = (c: ClinicalCase) => EYES.some((e) => c.findings.iop[e] > 21);
    const oht = byDx('ocular-hypertension');
    const ntg = byDx('normal-tension-glaucoma');
    for (const poag of casesOf('poag')) {
      expect([glaucomatous(poag), highIop(poag)], poag.id).toEqual([true, true]);
      expect(poag.differentials, poag.id).toEqual(expect.arrayContaining(['ocular-hypertension', 'normal-tension-glaucoma']));
    }
    expect([glaucomatous(oht), highIop(oht)]).toEqual([false, true]);
    expect([glaucomatous(ntg), highIop(ntg)]).toEqual([true, false]);
  });
});

/**
 * Fair grading: a test a careful clinician would do for the presentation must count as relevant
 * (essential or helpful), otherwise scoring marks it "unnecessary" (−25, no perfect).
 */
describe('anterior case group: fair work-up', () => {
  const relevant = (c: ClinicalCase) => new Set([...c.essentialTests, ...c.helpfulTests]);
  const irregularCornea = (c: ClinicalCase) => EYES.some((e) => c.findings.keratometry[e].mires !== 'regular');

  it.each(cases.map((c) => [c.id, c] as const))('%s: pinhole counts wherever it unmasks refractive blur', (_id, c) => {
    const r = relevant(c);
    if (!r.has('visual-acuity')) return;
    const unmasks = EYES.some((e) => c.findings.va[e].uncorrected - (c.findings.va[e].pinhole ?? c.findings.va[e].uncorrected) >= 0.3 - 1e-9);
    if (unmasks) expect([...r], 'pinhole must be essential or helpful').toContain('pinhole');
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s: pupils count wherever best-corrected acuity is reduced', (_id, c) => {
    const r = relevant(c);
    if (!r.has('visual-acuity') || irregularCornea(c)) return;
    if (EYES.some((e) => c.findings.va[e].bestCorrected >= 0.2 - 1e-9)) expect([...r]).toContain('pupils');
  });

  it('cataract counts tonometry (phacomorphic angle-closure red flag); POAG counts the refraction for his near blur', () => {
    for (const c of casesOf('cataract')) expect(c.helpfulTests, c.id).toContain('tonometry');
    for (const c of casesOf('poag')) expect(c.helpfulTests, c.id).toContain('phoropter');
  });

  it('microbial keratitis is triaged as an emergency, matching its timer and wording', () => {
    const c = byDx('microbial-keratitis');
    expect(c.emergency).toBeDefined();
    expect(c.urgency).toBe('emergency');
    expect(c.management).toMatch(/^Emergency/);
    expect(c.management).not.toMatch(/same-day referral/i);
  });

  it('progressing keratoconus is fast-tracked within days to 2 weeks, matching "soon"', () => {
    const c = byDx('keratoconus');
    expect(c.urgency).toBe('soon');
    const text = [c.management, ...c.teachingPoints].join(' ');
    expect(text).toMatch(/within days to 2 weeks/);
    expect(text).not.toMatch(/seen within weeks/);
  });
});
