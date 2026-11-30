import { EYES, pickStrings, type Eye, type Locale } from '@core';
import { Icon, ReviewDone, guideTarget } from '@ui-kit';
import type { Challenge } from './practice';
import type { Assessment, EyeMeasure } from './scoring';
import { dyeState, fmtGrams, CONTACT_WARN_S, CENTRE_TOL } from './optics';
import { fix, S } from './strings';
import { useLocale } from './locale';

export interface DebriefProps {
  assessment: Assessment;
  measures: Partial<Record<Eye, EyeMeasure>>;
  challenge: Challenge | null;
  /** The answer given before Record (practice), or null. */
  pick: number | null;
  onDone: () => void;
}

const stars = (a: number) => (a >= 0.9 ? 3 : a >= 0.65 ? 2 : a >= 0.35 ? 1 : 0);

function notes(m: EyeMeasure, err: number, locale: Locale): string[] {
  const t = pickStrings(S, locale);
  const out: string[] = [];
  const a = Math.abs(err);
  out.push(a <= 1 ? t.noteExact : t.noteOff(a, err > 0, m.method === 'goldmann'));
  if (m.method === 'goldmann') {
    const s = dyeState(m.dye);
    if (s === 'thick') out.push(t.noteThick);
    if (s === 'thin') out.push(t.noteThin);
    if (m.centreErr > CENTRE_TOL) out.push(t.noteCentre);
    if (m.contactS > CONTACT_WARN_S) out.push(t.noteContact);
  } else if (m.centreErr > 0.2) out.push(t.noteShots);
  return out.map((n) => fix(locale, n));
}

/** The review after Record: each eye against the truth, the practice answer explained, one Done. */
export function Debrief({ assessment, measures, challenge, pick, onDone }: DebriefProps) {
  const locale = useLocale();
  const t = pickStrings(S, locale);
  const correct = challenge && pick !== null ? pick === challenge.correct : null;
  return (
    <div class="tn-overlay tn-overlay--debrief" role="dialog" aria-modal="true" aria-labelledby="tn-deb-title" data-testid="tn-review">
      <div class="tn-card tn-card--wide">
        <p class="tn-eyebrow">{t.reviewEyebrow}</p>
        <h3 id="tn-deb-title" class="tn-card__title">{t.recorded}</h3>
        <div class="tn-deb" dir="ltr">
          {EYES.map((eye) => {
            const m = measures[eye];
            const e = assessment.eyes.find((x) => x.eye === eye);
            return (
              <div key={eye} class={`tn-deb__eye${m ? '' : ' is-empty'}`} dir={locale === 'he' ? 'rtl' : 'ltr'}>
                <div class="tn-deb__row">
                  <span class="tn-deb__eye-name">{eye}</span>
                  {m && e ? (
                    <>
                      <span class="tn-deb__val tn-num" dir="ltr">{m.reading}<small> mmHg</small></span>
                      <span class="tn-deb__truth">{t.trueVal(m.truth)}</span>
                      <span class="tn-stars" dir="ltr" aria-label={t.starsAria(stars(e.score))}>{[0, 1, 2].map((i) => <Icon key={i} name="star" class={i < stars(e.score) ? 'is-on' : ''} />)}</span>
                    </>
                  ) : <span class="tn-deb__val">{t.notMeasured}</span>}
                </div>
                {m && e && (
                  <>
                    <p class="tn-deb__meta">{t.methodLabel[m.method]}{fix(locale, m.method === 'goldmann' ? t.drumAt(fmtGrams(m.reading)) : t.shotsAveraged(m.shots ?? 6))}</p>
                    <ul class="tn-deb__notes">{notes(m, e.err, locale).map((n) => <li key={n}>{n}</li>)}</ul>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p class="tn-deb__tip">{fix(locale, t.tip)}</p>
        {challenge && (
          <div class="tn-quiz">
            <h4>{challenge.question}</h4>
            <p class="tn-quiz__explain" role="status">
              <strong>{correct === null ? t.quizSkipped : correct ? t.correct : t.notQuite}</strong>
              {challenge.explain}
            </p>
          </div>
        )}
        {/* The result is already recorded: one plain Done ends the review. */}
        <ReviewDone locale={locale} onDone={onDone} />
      </div>
    </div>
  );
}

/** Practice only: the pressure question is scored, so it is a step before Record. The answer can change until Record. */
export function QuizCard({ challenge, pick, onPick }: { challenge: Challenge; pick: number | null; onPick: (i: number) => void }) {
  const locale = useLocale();
  const t = pickStrings(S, locale);
  return (
    <div class="tn-quiz tn-quizcard" data-testid="tn-quiz" {...guideTarget('quiz')}>
      <p class="tn-eyebrow">{t.quizEyebrow}</p>
      <h4>{challenge.question}</h4>
      <div class="tn-quiz__opts" role="radiogroup" aria-label={challenge.question}>
        {challenge.options.map((o, i) => (
          <button key={o} type="button" role="radio" aria-checked={pick === i} class={`tn-opt${pick === i ? ' is-on' : ''}`} onClick={() => onPick(i)}>{o}</button>
        ))}
      </div>
    </div>
  );
}
