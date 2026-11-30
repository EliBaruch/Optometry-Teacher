import { useRef } from 'preact/hooks';
import { Kbd, ReviewDone } from '@ui-kit';
import type { Eye, MiniGameContext } from '@core';
import { Debrief } from './Debrief';
import { Pathway } from './Pathway';
import { Printout } from './Printout';
import type { Localisation, Pattern } from './interpret';
import { fieldOf } from './report';
import type { EyeWork, VfScores } from './types';
import { readPlotSize, useBox } from './usePrintSize';
import { useVf } from './useVf';

export interface ReviewProps {
  ctx: MiniGameContext;
  work: Record<Eye, EyeWork>;
  picks: Record<Eye, Pattern | null>;
  loc: Localisation | null;
  truthLoc: Localisation;
  scores: VfScores;
  view: 'grey' | 'numeric';
  onView: () => void;
  onDone: () => void;
}

/**
 * After Record: the plots with the true defect, the debrief and the pathway. The result is already in the chart;
 * Done only closes the review (it may scroll; Done stays in view).
 */
export function Review({ ctx, work, picks, loc, truthLoc, scores, view, onView, onDone }: ReviewProps) {
  const t = useVf();
  const area = useRef<HTMLDivElement>(null);
  const box = useBox(area);
  const size = readPlotSize(box, 16, 24);
  return (
    <div class="vf-review" role="dialog" aria-modal="true" aria-label={t.reviewTitle} onKeyDown={(e) => { if (e.key.toLowerCase() === 'g') onView(); }}>
      <div class="vf-review__card">
        <div class="vf-review__plots" ref={area}>
          <div class="vf__plots-row" dir="ltr">
            {(['OS', 'OD'] as const).map((e) => (
              <Printout
                key={e} eye={e} results={work[e].results} version={work[e].results.size + (e === 'OS' ? 100000 : 0)} view={view} size={size}
                stimuli={work[e].stimuli} catches={work[e].catches}
                truth={fieldOf(ctx.findings, e)} reduced={ctx.reducedMotion}
              />
            ))}
          </div>
          <p class="vf__plots-note"><bdi class="vf__plots-key"><Kbd>G</Kbd> {t.plotsKey}</bdi></p>
        </div>
        <div class="vf-review__body">
          <p class="vf-review__eyebrow">{t.reviewTitle}</p>
          <Debrief ctx={ctx} picks={picks} classify={scores.classify} technique={scores.technique} loc={loc} truthLoc={truthLoc} score={scores.exam} />
          <div class="vf-section vf-section--path">
            <Pathway value={loc} truth={truthLoc} disabled />
          </div>
        </div>
        {/* The result is already recorded: one plain Done ends the review. */}
        <ReviewDone class="vf-review__done" locale={ctx.locale} onDone={onDone} />
      </div>
    </div>
  );
}
