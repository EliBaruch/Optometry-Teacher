import { describe, expect, it } from 'vitest';
import { buildFindings, createRng } from '@core';
import { BLUR_REPORT_D, NODES, nodeNearPx, PUSHUP_FAR_CM, classifyMotility, emptyGrid, convTruth, ConvSim, convergenceDeg, defocusD, expectedPushupD, eyeGazeAt, misalignment, multiplierGrid, recoveryFor, trueGrid } from './model';
import { motilityScenario, convergenceScenario, classifyConvergence, motilityChallenge, convergenceChallenge } from './practice';
import { reportConvergence, reportMotility } from './report';
import { GAZE_IDS } from './model';
import { gradingScore, convergenceAccuracy, missedDeficitShare, motilityAccuracy, pushupScore, rulerScore } from './scoring';

describe('motility model', () => {
  it('normal findings give full equal gaze and no misalignment', () => {
    const f = buildFindings(30);
    const od = eyeGazeAt(multiplierGrid(f, 'OD'), 1, 0), os = eyeGazeAt(multiplierGrid(f, 'OS'), 1, 0);
    expect(od).toEqual(os);
    expect(misalignment(od, os).kind).toBeNull();
  });
  it('a CN6 abduction deficit shortens the abducting eye and makes horizontal diplopia', () => {
    const f = buildFindings(60, { motility: { versions: { left: { OS: -3 } } } });
    const od = eyeGazeAt(multiplierGrid(f, 'OD'), 1, 0), os = eyeGazeAt(multiplierGrid(f, 'OS'), 1, 0);
    expect(Math.abs(os.x)).toBeLessThan(Math.abs(od.x) * 0.6);
    expect(misalignment(od, os).kind).toBe('horizontal');
    // straight ahead is aligned: incomitant
    expect(misalignment(eyeGazeAt(multiplierGrid(f, 'OD'), 0, 0), eyeGazeAt(multiplierGrid(f, 'OS'), 0, 0)).kind).toBeNull();
  });
  it('overaction overshoots', () => {
    const f = buildFindings(30, { motility: { versions: { upLeft: { OD: 3 } } } });
    expect(Math.abs(eyeGazeAt(multiplierGrid(f, 'OD'), 1, -1).y)).toBeGreaterThan(Math.abs(eyeGazeAt(multiplierGrid(f, 'OS'), 1, -1).y));
  });
  // the case patterns, as charted in src/content/cases/vision-binocular-neuro
  const at = (f: ReturnType<typeof buildFindings>, e: 'OD' | 'OS', u: number, v: number) => eyeGazeAt(multiplierGrid(f, e), u, v);
  const cn6 = () => buildFindings(60, { motility: { versions: { left: { OD: 0, OS: -3 }, upLeft: { OD: 0, OS: -2 }, downLeft: { OD: 0, OS: -2 } } } });
  it('a lateral rectus palsy limits abduction in all three abducting positions, with no vertical limitation', () => {
    const f = cn6();
    for (const v of [-1, 0, 1]) {
      const od = at(f, 'OD', 1, v), os = at(f, 'OS', 1, v);
      expect(Math.abs(os.x)).toBeLessThan(Math.abs(od.x) * 0.65);
      expect(os.y).toBeCloseTo(od.y, 6);
      expect(misalignment(od, os).kind).toBe('horizontal');
    }
    // the other side and straight up/down are untouched
    for (const [u, v] of [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1]] as const) expect(misalignment(at(f, 'OD', u, v), at(f, 'OS', u, v)).kind).toBeNull();
  });
  it('a medial rectus palsy (CN III) cannot adduct in any position; abduction stays full', () => {
    const f = buildFindings(60, { motility: { versions: {
      right: { OD: 0, OS: -4 }, upRight: { OD: 0, OS: -4 }, up: { OD: 0, OS: -4 }, upLeft: { OD: 0, OS: -4 },
      downLeft: { OD: 0, OS: -3 }, down: { OD: 0, OS: -2 }, downRight: { OD: 0, OS: -2 },
    } } });
    for (const v of [-1, 0, 1]) expect(Math.abs(at(f, 'OS', -1, v).x)).toBeLessThan(Math.abs(at(f, 'OD', -1, v).x) * 0.3);
    for (const v of [-1, 1]) {
      expect(at(f, 'OS', 1, v).x).toBeCloseTo(at(f, 'OD', 1, v).x, 6); // lateral rectus intact
      expect(Math.abs(at(f, 'OS', 1, v).y)).toBeLessThan(Math.abs(at(f, 'OD', 1, v).y)); // elevation / depression lost
    }
    expect(misalignment(at(f, 'OD', -1, -1), at(f, 'OS', -1, -1)).kind).toBe('oblique');
  });
  it('a CN IV pattern: the + grade in straight adduction is an upshoot, not over-adduction', () => {
    const f = buildFindings(40, { motility: { versions: { downLeft: { OD: -2, OS: 0 }, upLeft: { OD: 2, OS: 0 }, left: { OD: 1, OS: 0 } } } });
    const od = at(f, 'OD', 1, 0), os = at(f, 'OS', 1, 0);
    expect(od.x).toBeCloseTo(os.x, 6);
    expect(od.y).toBeLessThan(os.y - 0.1); // OD higher (- is up)
    expect(misalignment(od, os).kind).toBe('vertical');
    // depression in adduction fails, inferior oblique overshoots; both purely vertical
    const dl = misalignment(at(f, 'OD', 1, 1), at(f, 'OS', 1, 1)), ul = misalignment(at(f, 'OD', 1, -1), at(f, 'OS', 1, -1));
    expect(dl.kind).toBe('vertical'); expect(ul.kind).toBe('vertical');
    expect(at(f, 'OD', 1, 1).y).toBeLessThan(at(f, 'OS', 1, 1).y);
    expect(misalignment(at(f, 'OD', -1, 0), at(f, 'OS', -1, 0)).kind).toBeNull();
    // without an oblique pattern a + grade in adduction stays horizontal
    const plain = buildFindings(40, { motility: { versions: { left: { OD: 1 } } } });
    expect(misalignment(at(plain, 'OD', 1, 0), at(plain, 'OS', 1, 0)).kind).toBe('horizontal');
  });
  it('every practice pattern renders the deficit in the right plane', () => {
    for (let i = 0; i < 6; i++) {
      for (const k of ['cn6', 'cn4', 'restrictive'] as const) {
        const s = motilityScenario(createRng(`r${k}${i}`), 0.5, k);
        const e = classifyMotility(s.findings).eye!;
        const side = (e === 'OD') === (k === 'cn6') ? -1 : 1; // cn6: abducting side; cn4/restrictive checked on the adducting/up side
        const other = e === 'OD' ? 'OS' : 'OD';
        if (k === 'cn6') for (const v of [-1, 0, 1]) expect(misalignment(at(s.findings, 'OD', side, v), at(s.findings, 'OS', side, v)).kind).toBe('horizontal');
        if (k === 'cn4') for (const v of [-1, 0, 1]) expect(misalignment(at(s.findings, e, side, v), at(s.findings, other, side, v)).kind).toBe('vertical');
        if (k === 'restrictive') for (const u of [-1, 0, 1]) expect(misalignment(at(s.findings, 'OD', u, -1), at(s.findings, 'OS', u, -1)).kind).toBe('vertical');
      }
    }
  });
  it('practice scenarios classify back to their kind', () => {
    for (const k of ['normal', 'cn6', 'cn4', 'cn3', 'restrictive', 'pain'] as const) {
      for (let i = 0; i < 6; i++) {
        const s = motilityScenario(createRng(`m${k}${i}`), 0.5, k);
        expect(classifyMotility(s.findings).id).toBe(k);
      }
    }
  });
  it('random scenarios are coherent and the challenge contains the answer once', () => {
    for (let i = 0; i < 30; i++) {
      const rng = createRng(i);
      const s = motilityScenario(rng, i / 30);
      const c = motilityChallenge(s.findings, rng);
      expect(new Set(c.options).size).toBe(4);
      expect(c.options[c.correct]!.toLowerCase()).toContain(classifyMotility(s.findings).label.split(' ')[0]!);
    }
  });
});

describe('motility report', () => {
  it('normal', () => expect(reportMotility(buildFindings(30))[0]).toMatchObject({ label: 'Versions', flag: 'normal' }));
  it('CN6 case lines', () => {
    const f = buildFindings(64, { motility: { versions: { left: { OS: -3 } }, diplopia: 'horizontal', headPosture: 'turn-left' } });
    const r = reportMotility(f);
    expect(r.find((x) => x.label === 'Versions')).toMatchObject({ eye: 'OS', value: 'L −3', flag: 'abnormal' });
    expect(r.some((x) => x.label === 'Pattern' && x.value.startsWith('Abduction deficit OS'))).toBe(true);
    expect(r.some((x) => x.label === 'Diplopia')).toBe(true);
    expect(trueGrid(f).OS.left).toBe(-3);
  });
  it('pain on movement', () => {
    expect(reportMotility(buildFindings(30, { motility: { painOnMovement: true } })).some((x) => x.label === 'Pain on eye movement')).toBe(true);
  });
});

describe('convergence', () => {
  it('geometry', () => { expect(convergenceDeg(5)).toBeGreaterThan(30); expect(convergenceDeg(40)).toBeLessThan(5); });
  it('sim breaks and recovers with hysteresis', () => {
    const f = buildFindings(25, { motility: { npcCm: 12 } });
    const s = new ConvSim(convTruth(f, createRng(1), 0));
    expect(s.step(16, 20)).toBe('fused');
    expect(s.step(16, 11)).toBe('broken');
    expect(s.step(16, 14)).toBe('broken');
    expect(s.step(16, recoveryFor(12) + 0.1)).toBe('fused');
  });
  it('report flags receded NPC and low amplitude', () => {
    const f = buildFindings(25, { motility: { npcCm: 14 }, accommodation: { amplitudeD: { OD: 4, OS: 4 } } });
    const r = reportConvergence(f, { age: 25 } as never);
    expect(r[0]).toMatchObject({ label: 'NPC break', flag: 'abnormal' });
    expect(r.filter((x) => x.label === 'Accommodative amplitude').every((x) => x.flag === 'abnormal')).toBe(true);
    expect(reportConvergence(buildFindings(30), { age: 30 } as never).every((x) => x.flag === 'normal')).toBe(true);
  });
  it('scenarios classify as intended', () => {
    for (const k of ['normal', 'ci', 'ai', 'both'] as const) for (let i = 0; i < 8; i++) {
      const s = convergenceScenario(createRng(`c${k}${i}`), 0.6, k);
      expect(classifyConvergence(s.findings, s.patient.age)).toBe(k);
      const c = convergenceChallenge(s.findings, s.patient.age, createRng(i));
      expect(c.options).toHaveLength(4);
    }
  });
});

describe('scoring', () => {
  it('perfect grading is 1 and all-zero fails an abnormal case', () => {
    const f = buildFindings(50, { motility: { versions: { right: { OD: -3 } } } });
    const t = trueGrid(f);
    expect(gradingScore(t, t)).toBe(1);
    expect(gradingScore(trueGrid(buildFindings(50)), t)).toBeLessThan(0.8);
    expect(motilityAccuracy({ grading: 1, visited: 9, seconds: 30 })).toBeCloseTo(1);
  });
  it('convergence accuracy', () => {
    expect(convergenceAccuracy({ breakErr: 0, recoveryErr: 0, breakCm: 6, recoveryCm: 7.5, ampErr: [{ cm: 0, d: 0 }, { cm: 0, d: 0 }], fastShare: 0, trials: 1 })).toBeCloseTo(1);
    expect(convergenceAccuracy({ breakErr: 8, recoveryErr: null, breakCm: 6, recoveryCm: 7.5, ampErr: [], fastShare: 1, trials: 3 })).toBeLessThan(0.1);
    expect(rulerScore(1)).toBe(1);
    expect(rulerScore(-1)).toBe(1);
    expect(rulerScore(2)).toBeCloseTo(0.5);
    expect(rulerScore(3)).toBe(0);
    expect(pushupScore({ cm: -4, d: 0.12 })).toBe(1); // presbyope: tiny in dioptres
    expect(pushupScore({ cm: -0.9, d: 2 })).toBe(1); // high amplitude: tiny on the ruler
    expect(pushupScore({ cm: -3, d: 1.5 })).toBe(0);
  });
  /**
   * A flawless run at the taught steady pace (3 cm/s) with a normal 0.3 s reaction: the break and
   * the push-up blur are marked 0.3 s after they happen, the recovery 0.3 s after fusion returns.
   */
  function humanRun(age: number, npcCm: number) {
    const REACT = 0.3, V = 3, dt = 1 / 120;
    const f = buildFindings(age, { motility: { npcCm } });
    const t = convTruth(f, createRng(2), 0);
    const sim = new ConvSim(t);
    let d = 40, at = -1;
    while (at < 0 || d > 0) { d -= V * dt; if (sim.step(dt * 1000, d) === 'broken' && at < 0) at = 0; if (at >= 0 && (at += dt) >= REACT) break; }
    const brk = d;
    at = -1;
    while (d < 40) { d += V * dt; if (sim.step(dt * 1000, d) === 'fused' && at < 0) at = 0; if (at >= 0 && (at += dt) >= REACT) break; }
    const rec = d;
    const ampD = f.accommodation.amplitudeD.OD;
    d = PUSHUP_FAR_CM; at = -1;
    while (d > 1.5) { d -= V * dt; if (defocusD(d, ampD) >= BLUR_REPORT_D && at < 0) at = 0; if (at >= 0 && (at += dt) >= REACT) break; }
    const ampErr = { cm: d - 100 / expectedPushupD(ampD), d: 100 / d - expectedPushupD(ampD) };
    return convergenceAccuracy({ breakErr: brk - t.breakCm, recoveryErr: rec - t.recoveryCm, breakCm: t.breakCm, recoveryCm: t.recoveryCm, ampErr: [ampErr, ampErr], fastShare: 0, trials: 1 });
  }
  it('a flawless run with a human 0.3 s reaction at the taught pace scores at least 0.9', () => {
    expect(humanRun(30, 6)).toBeGreaterThanOrEqual(0.9);
    expect(humanRun(12, 5)).toBeGreaterThanOrEqual(0.9); // ~15 D of accommodation
    expect(humanRun(8, 4)).toBeGreaterThanOrEqual(0.9);
    expect(humanRun(25, 14)).toBeGreaterThanOrEqual(0.9); // receded NPC
    expect(humanRun(55, 8)).toBeGreaterThanOrEqual(0.9); // presbyope, blur at the far end
  });
});

describe('missed deficits', () => {
  it('caps technique when an abnormal eye is graded as normal', () => {
    const truth = { OD: Object.fromEntries(GAZE_IDS.map((g) => [g, 0])), OS: Object.fromEntries(GAZE_IDS.map((g) => [g, 0])) } as unknown as Parameters<typeof missedDeficitShare>[1];
    (truth.OS as Record<string, number>)[GAZE_IDS[0]!] = -3;
    (truth.OS as Record<string, number>)[GAZE_IDS[1]!] = -2;
    const allZero = { OD: { ...truth.OD }, OS: Object.fromEntries(GAZE_IDS.map((g) => [g, 0])) } as typeof truth;
    expect(missedDeficitShare(allZero, truth)).toBe(1);
    expect(motilityAccuracy({ grading: 0.9, visited: 9, seconds: 30, missedShare: 1 })).toBeLessThanOrEqual(0.5);
    expect(missedDeficitShare(truth, truth)).toBe(0);
  });
});

describe('"Record anyway" and untouched cells', () => {
  it('an untouched grid is the all-full chart: right for a normal patient, a missed deficit for an abnormal one', () => {
    const normal = trueGrid(buildFindings(30));
    expect(gradingScore(emptyGrid(), normal)).toBe(1);
    expect(missedDeficitShare(emptyGrid(), normal)).toBe(0);
    const palsy = trueGrid(buildFindings(60, { motility: { versions: { left: { OD: 0, OS: -3 }, upLeft: { OD: 0, OS: -2 } } } }));
    expect(gradingScore(emptyGrid(), palsy)).toBeLessThan(0.75);
    expect(missedDeficitShare(emptyGrid(), palsy)).toBe(1);
    // ...so a completed sweep with nothing graded caps technique at 50 %
    expect(motilityAccuracy({ grading: gradingScore(emptyGrid(), palsy), visited: 9, seconds: 20, missedShare: 1 })).toBeLessThanOrEqual(0.5);
  });
  it('recording with nothing done is a finite score, not a crash', () => {
    const t = motilityAccuracy({ grading: gradingScore(emptyGrid(), trueGrid(buildFindings(30))), visited: 0, seconds: 0, missedShare: 0 });
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(0.8);
    expect(convergenceAccuracy({ breakErr: null, recoveryErr: null, breakCm: 6, recoveryCm: 7.5, ampErr: [null, null], fastShare: 0, trials: 1 })).toBeLessThan(0.2);
  });
  it('the nine positions are laid out as the examiner sees them: the patient\'s right on the examiner\'s left, keypad numbers', () => {
    const at = (id: string) => NODES.find((n) => n.id === id)!;
    expect([at('right').u, at('right').key]).toEqual([-1, '4']);
    expect([at('left').u, at('left').key]).toEqual([1, '6']);
    expect([at('upRight').u, at('upRight').v, at('upRight').key]).toEqual([-1, -1, '7']);
    expect([at('downLeft').u, at('downLeft').v, at('downLeft').key]).toEqual([1, 1, '3']);
  });
});

describe('resting on a position', () => {
  it('a fixed pixel radius finds the position on a short phone stage as well as on a desktop one', () => {
    // 339 x 147 px stage: a 12 px slip down from position 6 is still position 6, and the middle of the stage is the centre one
    expect(nodeNearPx(1, 12 / (0.38 * 147), 339, 147)?.key).toBe('6');
    expect(nodeNearPx(0, 0, 339, 147)?.key).toBe('5');
    expect(nodeNearPx(0.5, 0.5, 339, 147)).toBeNull();
    // never ambiguous: each of the nine is the nearest to its own point
    for (const n of NODES) expect(nodeNearPx(n.u, n.v, 339, 147)?.id).toBe(n.id);
  });
});
