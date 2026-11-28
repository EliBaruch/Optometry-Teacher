import { describe, expect, it } from 'vitest';
import { ALL_TESTS, URGENCIES, type ClinicalCase, type Eye } from '@core';

/** Mirror of docs/GAME_DESIGN.md §8 (tests/content.test.ts is the authority; importing it would re-run its suites). */
const CANONICAL_DIAGNOSES = [
  'myopia', 'hyperopia', 'astigmatism', 'presbyopia', 'anisometropia', 'amblyopia',
  'convergence-insufficiency', 'accommodative-esotropia', 'intermittent-exotropia', 'cn6-palsy', 'cn4-palsy', 'cn3-palsy',
  'dry-eye', 'blepharitis', 'chalazion', 'hordeolum', 'bacterial-conjunctivitis', 'viral-conjunctivitis', 'allergic-conjunctivitis',
  'subconjunctival-hemorrhage', 'pinguecula', 'pterygium', 'episcleritis',
  'corneal-abrasion', 'corneal-foreign-body', 'hsv-keratitis', 'microbial-keratitis', 'keratoconus', 'herpes-zoster-ophthalmicus',
  'anterior-uveitis', 'acute-angle-closure', 'poag', 'ocular-hypertension', 'normal-tension-glaucoma',
  'cataract',
  'npdr', 'pdr', 'diabetic-macular-edema', 'hypertensive-retinopathy', 'dry-amd', 'wet-amd', 'retinal-detachment', 'pvd',
  'retinal-tear', 'crao', 'crvo', 'brvo', 'central-serous',
  'papilledema', 'optic-neuritis', 'giant-cell-arteritis', 'horner-syndrome', 'adie-pupil', 'pituitary-adenoma',
  'homonymous-hemianopia', 'congenital-color-deficiency',
  'healthy-eyes',
];

/**
 * tests/content.test.ts eagerly globs every file under src/content/cases (including this one) before
 * filtering, which would register these suites a second time inside the content gate. Only run them
 * when this file is the test file vitest is actually executing.
 */
const RUN_HERE = /retina-emergency\.test\.ts$/.test(expect.getState().testPath ?? '');

const mods = import.meta.glob<{ default: ClinicalCase }>(['./*.ts', '!./*.test.ts'], { eager: true });
const cases = Object.values(mods).map((m) => m.default);
/** Every case of a diagnosis (retinal detachment and wet AMD now have two patients each). */
const casesOf = (dx: string) => cases.filter((c) => c.diagnosis === dx);
/** THE case of a diagnosis that has exactly one; throws for a diagnosis with two, so its checks must use casesOf or byId. */
const byDx = (dx: string): ClinicalCase => {
  const all = casesOf(dx);
  if (all.length !== 1) throw new Error(`${all.length} cases for ${dx}: use casesOf() or byId()`);
  return all[0]!;
};
const byId = (id: string): ClinicalCase => {
  const c = cases.find((k) => k.id === id);
  if (!c) throw new Error(`no case ${id}`);
  return c;
};
/** Diagnoses with a second patient, and those patients' ids: [first, second]. */
const SECOND_PATIENTS: Record<string, [string, string]> = {
  'retinal-detachment': ['rd-macula-on', 'rd-macula-off-pseudophakic'],
  'wet-amd': ['wet-amd-carpenter', 'wet-amd-amsler-fridge'],
};
const PLAYER_FORBIDDEN = /\b(sins?|deadly|vice|pride|greed|envy|gluttony|lust|wrath|sloth)\b/i;

describe.runIf(RUN_HERE)('retina & emergency case group', () => {
  it('covers all 14 assigned diagnoses: each once, plus a second patient for retinal detachment and wet AMD', () => {
    const want = ['npdr', 'pdr', 'diabetic-macular-edema', 'hypertensive-retinopathy', 'dry-amd', 'wet-amd', 'retinal-detachment',
      'pvd', 'retinal-tear', 'crao', 'crvo', 'brvo', 'central-serous', 'healthy-eyes'];
    expect(cases).toHaveLength(16);
    expect([...new Set(cases.map((c) => c.diagnosis))].sort()).toEqual([...want].sort());
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const dx of want) {
      const ids = casesOf(dx).map((c) => c.id).sort();
      expect(ids, dx).toEqual(SECOND_PATIENTS[dx] ? [...SECOND_PATIENTS[dx]!].sort() : [expect.any(String)]);
    }
  });

  it('keeps graded urgency and management wording in agreement', () => {
    for (const wet of casesOf('wet-amd')) {
      expect(wet.urgency, wet.id).toBe('urgent');
      expect(wet.management, wet.id).not.toMatch(/within days\)|ideally within days/i);
    }
    const htn = byDx('hypertensive-retinopathy');
    expect(htn.teachingPoints.join(' ')).toMatch(/not required/i);
    // 'soon' = see within days: management must not promise only a multi-week window.
    for (const c of cases.filter((x) => x.urgency === 'soon')) {
      expect(c.management, c.id).not.toMatch(/within (a couple of|1\s*[-–]\s*2|two|few) weeks/i);
    }
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s satisfies the content contract', (_id, c) => {
    expect(CANONICAL_DIAGNOSES).toContain(c.diagnosis);
    expect(c.differentials.length).toBeGreaterThanOrEqual(3);
    expect(c.differentials.length).toBeLessThanOrEqual(5);
    expect(c.differentials).not.toContain(c.diagnosis);
    for (const d of c.differentials) expect(CANONICAL_DIAGNOSES).toContain(d);
    expect(new Set(c.differentials).size).toBe(c.differentials.length);
    for (const t of [...c.essentialTests, ...c.helpfulTests]) expect(ALL_TESTS).toContain(t);
    expect(c.essentialTests.filter((t) => c.helpfulTests.includes(t))).toEqual([]);
    expect(c.history.length).toBeGreaterThanOrEqual(6);
    expect(c.history.length).toBeLessThanOrEqual(10);
    expect(c.history.some((h) => h.relevance === 'key')).toBe(true);
    expect(new Set(c.history.map((h) => h.id)).size).toBe(c.history.length);
    expect(URGENCIES).toContain(c.urgency);
    expect(c.teachingPoints.length).toBeGreaterThanOrEqual(3);
    expect(c.teachingPoints.length).toBeLessThanOrEqual(5);
    expect(c.sources?.length ?? 0).toBeGreaterThanOrEqual(1);
    if (c.emergency) {
      expect(c.urgency).toBe('emergency');
      expect(c.emergency.timeLimitSec).toBeGreaterThanOrEqual(90);
      expect(c.emergency.timeLimitSec).toBeLessThanOrEqual(180);
    }
    for (const eye of ['OD', 'OS'] as Eye[]) {
      const f = c.findings;
      expect(f.va[eye].bestCorrected).toBeLessThanOrEqual(f.va[eye].uncorrected + 1e-9);
      expect(f.refraction[eye].cylinder).toBeLessThanOrEqual(0);
      expect(f.refraction[eye].axis).toBeGreaterThanOrEqual(1);
      expect(f.refraction[eye].axis).toBeLessThanOrEqual(180);
      expect(Number.isInteger(f.refraction[eye].sphere * 4)).toBe(true);
      // Uncorrected VA must match the refraction: myopic blur costs roughly 0.3+ logMAR per dioptre
      // on top of BCVA, and beyond ~-4.5 D the 40 cm near target sits well past the far point.
      const r = f.refraction[eye];
      const se = r.sphere + r.cylinder / 2;
      if (se <= -0.75) {
        expect(f.va[eye].uncorrected - f.va[eye].bestCorrected, `${c.id} ${eye} myopic blur`).toBeGreaterThanOrEqual(Math.min(1.5, 0.3 * -se) - 0.05);
      }
      if (se <= -4.5) expect(f.va[eye].nearUncorrected ?? 0, `${c.id} ${eye} near VA past the far point`).toBeGreaterThanOrEqual(0.8);
      // Near VA must never silently inherit buildFindings' healthy default (0.0) in a pathological eye:
      // macular disease, media opacity or detachment blurs 40 cm as much as 6 m.
      const post = f.posterior[eye];
      const pathological =
        post.lesions.some((l) => l.zone === 'macula') ||
        post.vitreous === 'hemorrhage' ||
        post.detachment !== undefined ||
        f.va[eye].bestCorrected >= 0.2;
      if (pathological) {
        // buildFindings back-fills 0.0, so the numeric floor below is what catches an inherited default.
        expect(f.va[eye].nearUncorrected, `${c.id} ${eye} near VA must be set`).toBeDefined();
        expect(f.va[eye].nearUncorrected!, `${c.id} ${eye} near VA vs BCVA`).toBeGreaterThanOrEqual(f.va[eye].bestCorrected - 0.1);
      }
      for (const l of f.posterior[eye].lesions) {
        expect(l.density).toBeGreaterThanOrEqual(1);
        expect(l.density).toBeLessThanOrEqual(5);
      }
    }
    const visible = JSON.stringify({ cc: c.chiefComplaint, h: c.history, tp: c.teachingPoints, m: c.management, p: c.patient, t: c.triageNote, r: c.redFlags, tags: c.tags });
    expect(visible).not.toMatch(PLAYER_FORBIDDEN);
  });

  it('has at least three timed emergencies including macula-on RD and CRAO', () => {
    const timed = cases.filter((c) => c.emergency);
    expect(timed.length).toBeGreaterThanOrEqual(3);
    for (const rd of casesOf('retinal-detachment')) {
      expect(rd.emergency, rd.id).toBeDefined();
      expect(rd.urgency, rd.id).toBe('emergency');
    }
    expect(byId('rd-macula-on').findings.posterior.OS.detachment?.maculaOff).toBe(false);
    expect(byId('rd-macula-off-pseudophakic').findings.posterior.OD.detachment?.maculaOff).toBe(true);
    expect(byDx('crao').emergency).toBeDefined();
  });

  it('spreads difficulty 1..5 and patient age from childhood to the 90s', () => {
    expect(new Set(cases.map((c) => c.difficulty))).toEqual(new Set([1, 2, 3, 4, 5]));
    const ages = cases.map((c) => c.patient.age);
    expect(Math.min(...ages)).toBeLessThan(18);
    expect(Math.max(...ages)).toBeGreaterThanOrEqual(90);
  });

  it('keeps hallmark signs clinically consistent', () => {
    const crao = byDx('crao').findings;
    expect(crao.pupils.rapd).toBe('OD');
    expect(crao.fields.OD).toBe('temporal-island'); // CF acuity without cilioretinal sparing: only a temporal island remains
    expect(crao.posterior.OD.lesions.map((l) => l.type)).toEqual(expect.arrayContaining(['cherry-red-spot', 'retinal-whitening']));
    expect(crao.posterior.OS.lesions).toEqual([]);

    const crvo = byDx('crvo').findings;
    expect(crvo.posterior.OD.vessels.venousDilation).toBe(true);
    expect(crvo.posterior.OS.vessels.venousDilation).toBe(false);
    expect(crvo.pupils.rapd).toBe('none'); // non-ischaemic

    const htn = byDx('hypertensive-retinopathy').findings;
    for (const eye of ['OD', 'OS'] as Eye[]) {
      expect(htn.posterior[eye].disc.edema).toBe(true);
      expect(htn.posterior[eye].vessels.avNicking).toBe(true);
    }

    const pvd = byDx('pvd').findings;
    expect(pvd.posterior.OD.vitreous).toBe('weiss-ring');
    expect(pvd.posterior.OD.lesions.some((l) => l.type === 'retinal-tear')).toBe(false);
    expect(pvd.fields.OD).toBe('full');

    const tear = byDx('retinal-tear').findings;
    expect(tear.posterior.OD.vitreous).toBe('pigment-shafer');
    expect(tear.posterior.OD.detachment).toBeUndefined();

    // superior detachment -> inferior field curtain
    const rd = byId('rd-macula-on').findings;
    expect(rd.posterior.OS.detachment?.zones.every((z) => z.startsWith('super'))).toBe(true);
    expect(rd.fields.OS).toBe('curtain-inferior');
    expect(rd.pupils.rapd).toBe('OS');

    // temporal detachment -> nasal field curtain; macula off -> central loss that pinhole cannot fix
    const off = byId('rd-macula-off-pseudophakic').findings;
    expect(off.posterior.OD.detachment?.zones.every((z) => z.endsWith('temporal'))).toBe(true);
    expect(off.fields.OD).toBe('curtain-nasal');
    expect(off.fields.OS).toBe('full');
    expect(off.pupils.rapd).toBe('OD');
    expect(off.iop.OD).toBeLessThan(off.iop.OS);
    expect(off.posterior.OD.vitreous).toBe('pigment-shafer');
    expect(off.posterior.OD.lesions.some((l) => l.type === 'retinal-tear' && l.zone === 'superotemporal')).toBe(true);
    expect(off.va.OD.bestCorrected).toBeGreaterThanOrEqual(1.0);
    expect(off.va.OD.pinhole).toBe(off.va.OD.bestCorrected);
    expect(off.amsler.OD.result).not.toBe('normal');
    expect(off.anterior.OD.lens).toEqual(['iol']); // the risk factor
    expect(off.posterior.OS.detachment).toBeUndefined();

    const csc = byDx('central-serous').findings;
    expect(csc.refraction.OS.sphere).toBeGreaterThan(csc.refraction.OD.sphere); // hyperopic shift
    expect(csc.pupils.rapd).toBe('none');

    // every wet-AMD patient: blood under the macula and Amsler distortion in the same eye, drusen in both
    for (const c of casesOf('wet-amd')) {
      const wet = c.findings;
      const eyes = (['OD', 'OS'] as Eye[]).filter((e) => wet.posterior[e].lesions.some((l) => l.type === 'subretinal-hemorrhage'));
      expect(eyes, c.id).toHaveLength(1);
      expect(wet.amsler[eyes[0]!].result, c.id).toBe('metamorphopsia');
      for (const e of ['OD', 'OS'] as Eye[]) expect(wet.posterior[e].lesions.some((l) => l.type === 'drusen-large'), `${c.id} ${e}`).toBe(true);
    }
    expect(byId('wet-amd-carpenter').findings.amsler.OS.result).toBe('metamorphopsia');

    const pdr = byDx('pdr').findings;
    expect(pdr.posterior.OS.lesions.some((l) => l.type === 'neovascularization' && l.zone === 'disc')).toBe(true);

    const healthy = byDx('healthy-eyes').findings;
    for (const eye of ['OD', 'OS'] as Eye[]) {
      expect(healthy.posterior[eye].lesions).toEqual([]);
      expect(healthy.posterior[eye].vitreous).toBe('clear');
      expect(healthy.fields[eye]).toBe('full');
    }
  });
});

/**
 * Fair grading: a test a careful clinician would do for the presentation must count as relevant
 * (essential or helpful), otherwise scoring marks it "unnecessary" (−25, no perfect).
 */
describe.runIf(RUN_HERE)('retina & emergency case group: fair work-up, triage and findings', () => {
  const relevant = (c: ClinicalCase) => [...c.essentialTests, ...c.helpfulTests];
  const EYES2: Eye[] = ['OD', 'OS'];

  it.each(cases.map((c) => [c.id, c] as const))('%s: pinhole counts wherever it unmasks refractive blur', (_id, c) => {
    if (!relevant(c).includes('visual-acuity')) return;
    const unmasks = EYES2.some((e) => c.findings.va[e].uncorrected - (c.findings.va[e].pinhole ?? c.findings.va[e].uncorrected) >= 0.3 - 1e-9);
    if (unmasks) expect(relevant(c)).toContain('pinhole');
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s: pupils count wherever best-corrected acuity is reduced', (_id, c) => {
    if (!relevant(c).includes('visual-acuity')) return;
    if (EYES2.some((e) => c.findings.va[e].bestCorrected >= 0.2 - 1e-9)) expect(relevant(c)).toContain('pupils');
  });

  it('DME does not offer NPDR as a wrong answer when its own management names background NPDR', () => {
    const c = byDx('diabetic-macular-edema');
    expect(c.management).toMatch(/NPDR/);
    expect(c.differentials).not.toContain('npdr');
  });

  it('a central grey patch in the story is a central scotoma on the field of that eye', () => {
    expect(byId('wet-amd-carpenter').findings.fields.OS).toBe('central-scotoma');
    expect(byId('wet-amd-carpenter').findings.fields.OD).toBe('full');
    expect(byDx('central-serous').findings.fields.OS).toBe('central-scotoma');
    expect(byDx('central-serous').findings.fields.OD).toBe('full');
  });

  it('PVD says the graded urgency is the same-day dilated exam, not the later recheck', () => {
    const c = byDx('pvd');
    expect(c.urgency).toBe('urgent');
    expect(c.management).toMatch(/acute flashes and floaters need a same-day dilated examination/);
    expect(c.management).not.toMatch(/which is what she got/);
  });
});

/** A second patient of a diagnosis must be a genuinely different presentation, still fairly diagnosable. */
describe.runIf(RUN_HERE)('retina & emergency case group: second patients', () => {
  const band = (age: number) => (age < 18 ? 'child' : age < 65 ? 'adult' : 'older');
  const affected = (c: ClinicalCase): Eye[] =>
    (['OD', 'OS'] as Eye[]).filter((e) => c.findings.posterior[e].detachment || c.findings.posterior[e].lesions.some((l) => l.type === 'subretinal-hemorrhage'));

  it.each(Object.entries(SECOND_PATIENTS))('%s: the two patients differ in person, eye, story and answer board', (_dx, [a, b]) => {
    const x = byId(a);
    const y = byId(b);
    expect(band(x.patient.age) !== band(y.patient.age) || x.patient.sex !== y.patient.sex).toBe(true);
    expect(x.patient.name).not.toBe(y.patient.name);
    expect(x.patient.occupation).not.toBe(y.patient.occupation);
    expect(x.chiefComplaint).not.toBe(y.chiefComplaint);
    expect(affected(x)).toHaveLength(1);
    expect(affected(y)).toHaveLength(1);
    expect(affected(y)[0]).not.toBe(affected(x)[0]); // the other eye
    expect(y.differentials.some((d) => !x.differentials.includes(d))).toBe(true);
    expect(y.difficulty).not.toBe(x.difficulty);
    for (const c of [x, y]) expect(c.essentialTests, c.id).toContain('ophthalmoscopy');
  });

  it('macula-off RD: a harder, timed emergency whose story dates the macula loss and names the pseudophakia', () => {
    const c = byId('rd-macula-off-pseudophakic');
    expect(c.difficulty).toBe(4);
    expect(c.emergency?.timeLimitSec).toBe(150);
    expect(c.urgency).toBe('emergency');
    expect(c.management).toMatch(/now/);
    expect(c.management).toMatch(/less than three days/);
    expect(c.history.find((h) => h.id === 'surgery')?.relevance).toBe('key');
    expect(c.history.find((h) => h.id === 'central')?.relevance).toBe('key');
    // the pseudophakic eye cannot be the cataract on the board; the fellow eye has one, so cataract stays off the board
    expect(c.differentials).not.toContain('cataract');
    expect(c.differentials).toEqual(expect.arrayContaining(['retinal-tear', 'wet-amd']));
    expect([...c.essentialTests, ...c.helpfulTests]).toEqual(expect.arrayContaining(['pupils', 'visual-fields', 'tonometry', 'pinhole']));
  });

  it('wet AMD fellow-eye conversion: known dry AMD, small Amsler change with good acuity, no scotoma, clear implants', () => {
    const c = byId('wet-amd-amsler-fridge');
    const x = c.findings;
    expect(c.difficulty).toBe(3);
    expect(c.history.find((h) => h.id === 'known-amd')?.relevance).toBe('key');
    expect(x.va.OD.bestCorrected).toBeLessThanOrEqual(0.3);
    expect(x.amsler.OD).toMatchObject({ result: 'metamorphopsia' });
    expect(x.amsler.OS.result).toBe('normal');
    expect(x.fields).toEqual({ OD: 'full', OS: 'full' });
    expect(x.posterior.OD.lesions.some((l) => l.type === 'macular-edema')).toBe(true);
    expect(x.posterior.OS.lesions.some((l) => ['subretinal-hemorrhage', 'macular-edema'].includes(l.type))).toBe(false);
    // cataract is on the board, so both lenses must be clear implants
    expect(c.differentials).toContain('cataract');
    for (const e of ['OD', 'OS'] as Eye[]) expect(x.anterior[e].lens).toEqual(['iol']);
    expect(c.differentials).toContain('dry-amd');
  });
});
