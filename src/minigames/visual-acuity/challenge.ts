/**
 * Practice-mode recognition challenges with a short teaching explanation.
 * Pure (seeded rng) and unit-tested.
 */
import { DEFAULT_UNITS, formatAcuity, pickStrings, snellen, type Eye, type Locale, type PatientFindings, type Rng, type UnitSystem } from '@core';
import { formatLogmar2, lowVisionLevel, snellenFeet } from './notation';
import { pinholeLogmar } from './optics';
import { PINHOLE_INDICATED, pinholeVerdict } from './report';
import { S } from './strings';

export interface Challenge {
  prompt: string;
  options: string[];
  answer: number;
  explain: string;
}

function shuffleWithAnswer(rng: Rng, correct: string, distractors: string[]): { options: string[]; answer: number } {
  const options = rng.shuffle([correct, ...distractors.filter((d) => d !== correct).slice(0, 3)]);
  return { options, answer: options.indexOf(correct) };
}

function worseEye(f: PatientFindings): Eye {
  return f.va.OD.uncorrected >= f.va.OS.uncorrected ? 'OD' : 'OS';
}

/** Every acuity in a challenge is written in the player's notation (`units`); the wording that teaches the notation itself differs per notation. */
export function acuityChallenge(f: PatientFindings, rng: Rng, locale: Locale = 'en', units: UnitSystem = DEFAULT_UNITS): Challenge {
  const t = pickStrings(S, locale);
  const metric = units === 'metric';
  const frac = (feetDen: number) => snellen(feetDen, units);
  const eye = worseEye(f);
  const v = f.va[eye].uncorrected;
  const onChart = lowVisionLevel(v) === null;
  const types: ('logmar' | 'metric' | 'driving' | 'next')[] = onChart ? ['logmar', 'metric', 'driving'] : ['driving'];
  if (v > PINHOLE_INDICATED) types.push('next');
  const type = rng.pick(types);
  const feet = snellenFeet(v);

  if (type === 'logmar') {
    const lm = Math.round(Math.log10(feet / 20) * 10) / 10;
    const correct = formatLogmar2(lm);
    const opts = [lm + 0.2, lm - 0.2, lm + 0.4, lm - 0.1, lm + 0.1].map((x) => formatLogmar2(Math.round(x * 10) / 10));
    const { options, answer } = shuffleWithAnswer(rng, correct, rng.shuffle(opts));
    // MAR in minutes of arc: the denominator over the test distance (6 m or 20 ft)
    const mar = metric ? `${snellen(feet, 'metric').slice(2)}/6` : `${feet}/20`;
    return {
      prompt: t.chLogmarPrompt(eye, frac(feet)), options, answer,
      explain: t.chLogmarExplain(metric, frac(feet), mar, correct),
    };
  }
  if (type === 'metric') {
    // converting between the notations: a metric player is asked for the feet form, a US player for the metric one
    const other: UnitSystem = metric ? 'us' : 'metric';
    const correct = snellen(feet, other);
    const near = [feet * 2, feet / 2, feet * 1.25, feet / 1.25].map((d) => snellen(snellenFeet(Math.log10(d / 20)), other));
    const { options, answer } = shuffleWithAnswer(rng, correct, rng.shuffle([...new Set(near)]));
    return {
      prompt: t.chMetricPrompt(metric, eye, frac(feet)), options, answer,
      explain: t.chMetricExplain(frac(feet), correct),
    };
  }
  if (type === 'driving') {
    const better = Math.min(f.va.OD.uncorrected, f.va.OS.uncorrected);
    const meets = better <= 0.3 + 1e-9;
    const std = frac(40);
    return {
      prompt: t.chDrivingPrompt(std), options: t.chDrivingOptions(std), answer: meets ? 0 : 1,
      explain: t.chDrivingExplain(metric, formatAcuity(better, units), meets),
    };
  }
  return {
    prompt: t.chNextPrompt(eye, formatAcuity(v, units)), options: t.chNextOptions, answer: 0,
    explain: t.chNextExplain,
  };
}

export function pinholeChallenge(f: PatientFindings, locale: Locale = 'en', units: UnitSystem = DEFAULT_UNITS): Challenge {
  const t = pickStrings(S, locale);
  const limit = snellen(25, units);
  const eye = worseEye(f);
  const sc = f.va[eye].uncorrected;
  if (sc <= PINHOLE_INDICATED) {
    return {
      prompt: t.chPhNoneNeededPrompt(limit),
      options: t.chPhNoneNeededOptions,
      answer: 0,
      explain: t.chPhNoneNeededExplain(`${snellen(20, units)}–${limit}`),
    };
  }
  const ph = pinholeLogmar(f, eye);
  const improves = pinholeVerdict(f, eye) === 'improves';
  return {
    prompt: t.chPhPrompt(eye, formatAcuity(sc, units), formatAcuity(ph, units)),
    options: t.chPhOptions,
    answer: improves ? 0 : 1,
    explain: improves ? t.chPhExplainImproves : t.chPhExplainNi,
  };
}
