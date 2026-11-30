import { describe, expect, it } from 'vitest';
import { buildFindings, type DeepPartial, type Eye, type PatientFindings } from '@core';
import { ophGuide, type OphGuideInput } from './steps';
import { S, fix } from './strings';
import { seedFor, truthFor, type EyeWork } from './model';

const findings = buildFindings(60, { posterior: { OD: { lesions: [{ type: 'cotton-wool-spot', zone: 'superotemporal', density: 2 }] } } } as DeepPartial<PatientFindings>);
const truths = { OD: truthFor(findings, 'OD', seedFor('T', 'OD')), OS: truthFor(findings, 'OS', seedFor('T', 'OS')) };
const blank = (): EyeWork => ({ reflex: null, disc: null, vessels: null, vitreous: null, tags: [], misfires: 0 });
const examined = (e: Eye): EyeWork => ({
  ...blank(), reflex: 'normal', disc: { cdr: 0.3, color: 'pink', margins: 'sharp', rim: 'none' },
  vessels: { bucket: 'normal', nicking: false, copper: false, venous: false, segmentation: false },
  tags: [{ id: 1, kind: 'macula-ok', x: truths[e].map.fovea.x, y: truths[e].map.fovea.y }],
});
const input = (over: Partial<OphGuideInput> = {}, locale: 'en' | 'he' = 'en'): OphGuideInput => ({
  eye: 'OD', phase: 'exam', lit: true, sheet: null, work: { OD: blank(), OS: blank() }, truths, finished: { OD: false, OS: false },
  quiz: false, quizAnswered: false, t: S[locale] as OphGuideInput['t'], fix: (s) => fix(locale, s), ...over,
});

describe('ophthalmoscopy step model', () => {
  it('starts with the red reflex of both eyes, then the disc, vessels, macula and lesions of each eye', () => {
    const g = ophGuide(input({ phase: 'reflex', lit: false }));
    expect(g.current!.id).toBe('reflex');
    expect(g.current!.detail).toContain('Shine the light');
    expect(g.steps.map((s) => s.id)).toEqual([
      'reflex', 'OD:disc', 'OD:vessels', 'OD:macula', 'OD:vitreous', 'OD:lesions', 'OS:disc', 'OS:vessels', 'OS:macula', 'OS:vitreous', 'OS:lesions',
    ]);
    // the vitreous is listed but never asked for by the Record gate (unset counts as clear)
    expect(g.missing.map((s) => s.id)).not.toContain('OD:vitreous');
    expect(g.total).toBe(9);
  });

  it('the disc step says to tap the disc itself; the macula step names the choices that exist (OPH-3, OPH-5)', () => {
    const w = { OD: { ...blank(), reflex: 'normal' as const }, OS: { ...blank(), reflex: 'normal' as const } };
    const g = ophGuide(input({ work: w }));
    expect(g.current!.id).toBe('OD:disc');
    expect(g.current!.detail).toMatch(/Tap the disc itself/);
    const mac = g.steps.find((s) => s.id === 'OD:macula')!;
    expect(mac.detail).toContain('Macula healthy');
    expect(mac.detail).toContain('tag the lesion you see on it');
    expect(mac.detail).not.toMatch(/abnormal/i);
  });

  it('a finished eye hands over to the other eye in words; nothing switches by itself (OPH-2)', () => {
    const work = { OD: examined('OD'), OS: { ...blank(), reflex: 'normal' as const } };
    const g = ophGuide(input({ work, finished: { OD: true, OS: false } }));
    expect(g.current).toBeNull();
    expect(g.handover).toBe('OS');
    // recording now lists only the left eye
    expect(new Set(g.missing.map((s) => s.eye))).toEqual(new Set(['OS']));
    const os = ophGuide(input({ work, finished: { OD: true, OS: false }, eye: 'OS' }));
    expect(os.arrived).toBe(true);
    expect(os.current!.id).toBe('OS:disc');
  });

  it('the macula counts as assessed with "Macula healthy" or with a lesion tagged on it', () => {
    const fov = truths.OD.map.fovea;
    const lesionOnMacula: EyeWork = { ...blank(), tags: [{ id: 2, kind: 'macular-edema', x: fov.x, y: fov.y }] };
    const g = ophGuide(input({ work: { OD: lesionOnMacula, OS: blank() } }));
    const mac = g.steps.find((s) => s.id === 'OD:macula')!;
    expect(mac.done).toBe(true);
    expect(mac.value).toBe('lesion tagged');
  });

  it('practice: naming the picture comes after both eyes, never before the hand-over', () => {
    const work = { OD: examined('OD'), OS: examined('OS') };
    const half = ophGuide(input({ work, finished: { OD: true, OS: false }, quiz: true }));
    expect(half.handover).toBe('OS');
    expect(half.current).toBeNull();
    expect(half.missing.map((s) => s.id)).toContain('quiz');
    const all = ophGuide(input({ work, finished: { OD: true, OS: true }, quiz: true, eye: 'OS' }));
    expect(all.current!.id).toBe('quiz');
    const answered = ophGuide(input({ work, finished: { OD: true, OS: true }, quiz: true, quizAnswered: true }));
    expect(answered.complete).toBe(true);
  });

  it('Hebrew: the same steps, with Latin runs kept in order', () => {
    const g = ophGuide(input({ phase: 'reflex', lit: true }, 'he'));
    expect(g.current!.label).toBe('השוו את הרפלקס האדום בשתי העיניים');
    expect(g.current!.detail).toContain('⁦OD⁩');
    const disc = ophGuide(input({}, 'he')).steps.find((s) => s.id === 'OD:disc')!;
    expect(disc.detail).toContain('⁦C/D⁩');
  });
});
