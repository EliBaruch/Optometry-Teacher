import { describe, expect, it } from 'vitest';
import { createRng, pickStrings } from '@core';
import { CHART_LINES, lensFromRx, makeEyeModel, perceivedVA, smallestLine, snapLens, type Lens } from './optics';
import { autorefraction } from './practice';
import { initSession, recordAsk, stages, stepSphere } from './session';
import { S } from './strings';

/** Index of the smallest line read (0 = the big letter; -1 = not even that). */
const lineOf = (va: number) => {
  const l = smallestLine(va);
  return l ? CHART_LINES.indexOf(l) : -1;
};

describe('fog step: what the guidance asks for is what the game counts (PHO-2)', () => {
  it('adding plus until the letters blur by about three lines always counts as fogged', () => {
    const rng = createRng('fog-sweep');
    let cases = 0;
    for (let i = 0; i < 400; i++) {
      const rx = { sphere: rng.pick([-6, -3.5, -2, -0.75, 0, 0.5, 1.5, 3]), cylinder: rng.pick([0, -0.5, -1, -2.25]), axis: rng.int(1, 180) };
      const best = rng.pick([-0.1, 0, 0.1, 0.3]);
      const age = rng.int(8, 70);
      const amp = Math.max(0.5, 15 - 0.25 * age);
      const uncorrected = rng.pick([undefined, 0.2, 0.6, 1.0]);
      const eye = makeEyeModel(rx, best, amp, uncorrected);
      const truth = snapLens(lensFromRx(rx));
      const start: Lens = autorefraction(truth, age, rng.next(), rng.fork(`a${i}`));
      const models = { OD: eye, OS: eye };
      let s = initSession({ OD: start, OS: start }, models);
      if (stages(s, 'OD').fog) continue; // the autorefraction already fogs this eye: nothing to follow
      const startLine = lineOf(perceivedVA(eye, start));
      // the player follows the detail: Sphere + until the letters are about three lines worse than at the start
      let guard = 0;
      while (lineOf(perceivedVA(eye, s.lenses.OD)) > startLine - 3 && lineOf(perceivedVA(eye, s.lenses.OD)) > 0 && guard++ < 40) s = stepSphere(s, 1, models);
      expect(stages(s, 'OD').fog, `rx ${JSON.stringify(rx)} best ${best} start ${JSON.stringify(start)}`).toBe(true);
      cases++;
    }
    expect(cases).toBeGreaterThan(150);
  });

  it('the fog detail no longer promises a fixed "+0.75" that may not be enough', () => {
    for (const loc of ['en', 'he'] as const) {
      const t = pickStrings(S, loc);
      expect(t.detailFog).not.toMatch(/0\.75/);
      expect(t.detailFogMore).not.toMatch(/0\.75/);
    }
  });
});

describe('unfog step', () => {
  it('is done after two sphere comparisons made once the eye is fogged, not before', () => {
    const eye = makeEyeModel({ sphere: -2, cylinder: 0, axis: 180 }, 0, 6);
    const models = { OD: eye, OS: eye };
    let s = initSession({ OD: { sphere: -2, cyl: 0, axis: 180 }, OS: { sphere: -2, cyl: 0, axis: 180 } }, models);
    // two comparisons before fogging do not unfog anything
    s = recordAsk(stepSphere(s, -1, models), 'lens');
    s = recordAsk(stepSphere(s, 1, models), 'lens');
    expect(stages(s, 'OD').sphere).toBe(false);
    for (let i = 0; i < 4; i++) s = stepSphere(s, 1, models);
    expect(stages(s, 'OD').fog).toBe(true);
    s = recordAsk(stepSphere(s, -1, models), 'lens');
    expect(stages(s, 'OD').sphere).toBe(false);
    s = recordAsk(stepSphere(s, -1, models), 'lens');
    expect(stages(s, 'OD').sphere).toBe(true);
    // a cross-cylinder flip is not a sphere comparison
    expect(s.unfogAsks.OS).toBe(0);
  });
});
