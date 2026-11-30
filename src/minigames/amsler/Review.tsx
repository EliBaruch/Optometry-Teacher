import { EYES, type Eye, type MiniGameContext } from '@core';
import { Icon, ReviewDone } from '@ui-kit';
import { Card } from './Card';
import { classOf, type EyeScore, type Mask } from './geometry';
import type { buildChallenge } from './practice';
import { describeAmsler } from './report';
import { T } from './strings';
import type { AmslerClass } from './geometry';

/** What the player did on one eye (kept by the game; the review only reads it). */
export interface EyeWork {
  asked: boolean;
  cls: AmslerClass | null;
  mask: Mask;
  version: number;
  history: Mask[];
}

type Challenge = ReturnType<typeof buildChallenge>;

export interface ReviewProps {
  ctx: MiniGameContext;
  /** `challenge` is the practice quiz; `debrief` is the review proper, which ends with Done. */
  phase: 'challenge' | 'debrief';
  scores: Record<Eye, EyeScore>;
  work: Record<Eye, EyeWork>;
  challenge: Challenge | null;
  choice: string | null;
  eye: Eye;
  onEye: (e: Eye) => void;
  onAnswer: (id: string) => void;
  onDone: () => void;
}

function teachFor(ctx: MiniGameContext): string {
  const kinds = EYES.map((e) => classOf(ctx.findings.amsler[e] ?? { result: 'normal' }));
  const t = T(ctx.locale);
  if (kinds.includes('metamorphopsia')) return ctx.patient.age >= 50 ? t.teachMetaOld : t.teachMetaYoung;
  if (kinds.includes('scotoma')) return t.teachScotoma;
  return t.teachNormal;
}

/**
 * After Record: the grid the player mapped (with the true defect once the quiz is answered) beside the
 * quiz or the debrief. The result is already in the chart; Done only closes the review.
 */
export function Review(p: ReviewProps) {
  const { ctx, phase, scores, work, challenge, choice, eye } = p;
  const loc = ctx.locale;
  const t = T(loc);
  const w = work[eye];
  const finding = ctx.findings.amsler[eye] ?? { result: 'normal' as const };
  const picked = challenge?.options.find((o) => o.id === choice);
  const right = challenge?.options.find((o) => o.correct);
  const debrief = phase === 'debrief';
  return (
    <div class="amsler-review" role="dialog" aria-modal="true" aria-label={debrief ? t.reviewTitle : t.reviewQuiz}>
      <div class="amsler-review__card">
        <div class="amsler-review__grid">
          <Card
            finding={finding}
            eye={eye}
            perception={1}
            strength={1}
            rippleKey={0}
            mask={w.mask}
            maskKey={`review:${eye}:${w.version}`}
            sideLabels="field"
            locale={loc}
            showTruth={debrief}
            idle={false}
            tool="paint"
            brush={1.5}
            interactive={false}
            reducedMotion={ctx.reducedMotion}
            onStroke={() => {}}
            onStrokeEnd={() => {}}
            onKey={() => false}
            label={t.cardLabel(t.eyeName[eye], true)}
          />
        </div>
        <div class="amsler-review__body">
          <p class="amsler-review__eyebrow">{debrief ? t.reviewTitle : t.reviewQuiz}</p>
          {phase === 'challenge' && challenge && (
            <div class="amsler-quiz">
              <h3>{challenge.question}</h3>
              <div class="amsler-quiz__opts">
                {challenge.options.map((o, i) => (
                  <button key={o.id} type="button" class="amsler-quiz__opt" onClick={() => p.onAnswer(o.id)} data-testid={`amsler-quiz-${i}`}>
                    <span class="amsler-quiz__n">{String.fromCharCode(65 + i)}</span>
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {debrief && (
            <div class="amsler-debrief">
              {challenge && picked && (
                <div class={`amsler-verdict ${picked.correct ? 'is-good' : 'is-bad'}`}>
                  <strong>{picked.correct ? t.correct : t.notQuite}</strong>
                  {!picked.correct && right && <span>{t.answer} {right.label}</span>}
                  <p>{challenge.explanation}</p>
                </div>
              )}
              <ul class="amsler-debrief__eyes">
                {EYES.map((e) => {
                  const s = scores[e];
                  const truth = ctx.findings.amsler[e] ?? { result: 'normal' as const };
                  const yours = work[e].cls;
                  const undone = yours === null && s.area === 0;
                  return (
                    <li key={e}>
                      <button type="button" class={`amsler-debrief__eye${eye === e ? ' is-on' : ''}`} onClick={() => p.onEye(e)}>
                        <span class="amsler-debrief__code">{e}</span>
                        <span class="amsler-debrief__body">
                          <span class="amsler-debrief__truth">{describeAmsler(truth, e, loc)}</span>
                          <span class="amsler-debrief__you">
                            <span class={s.classOk ? 'ok' : 'bad'}>
                              <Icon name={s.classOk ? 'check' : 'x'} size={13} /> {yours ? t.classShort[yours] : '—'}
                            </span>
                            {undone
                              ? <span class="bad">{t.notDone}</span>
                              : s.iou !== null
                                ? <span class={s.region >= 0.999 ? 'ok' : s.region > 0.5 ? 'meh' : 'bad'}>{t.overlap(Math.round(s.iou * 100))}</span>
                                : <span class={s.region >= 0.999 ? 'ok' : 'bad'}>{s.region >= 0.999 ? t.cleanMap : t.stray}</span>}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p class="amsler-debrief__legend">
                <span><i class="sw sw--you" /> {t.legendYou}</span>
                <span><i class="sw sw--truth" /> {t.legendTruth}</span>
                <span>{t.legendScale}</span>
              </p>
              {!challenge && <p class="amsler-debrief__teach">{teachFor(ctx)}</p>}
            </div>
          )}
        </div>
        {/* The result is already recorded: one plain Done ends the review. */}
        {debrief && <ReviewDone class="amsler-review__done" locale={loc} onDone={p.onDone} />}
      </div>
    </div>
  );
}
