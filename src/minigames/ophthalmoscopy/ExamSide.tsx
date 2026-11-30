import type { Eye } from '@core';
import { Icon, guideTarget } from '@ui-kit';
import { type EyeWork } from './model';
import { useLocale, useT } from './locale';
import { fix } from './strings';

export type SheetTarget = 'disc' | 'vessels' | 'vitreous';

export interface ExamPanelProps {
  eye: Eye;
  work: EyeWork;
  onSheet: (s: SheetTarget) => void;
  onRemove: (tagId: number) => void;
}

/**
 * What the player has called for the eye on the instrument, with the controls that open each
 * grading sheet, and the tags placed so far. It states results, never what to do next: that is the
 * shell's next-step line.
 */
export function ExamPanel({ eye, work: w, onSheet, onRemove }: ExamPanelProps) {
  const t = useT();
  const loc = useLocale();
  return (
    <>
      <section class="oph-calls" aria-label={t.callsAria(eye)}>
        <h3 class="oph-k">{t.callsTitle} <bdi dir="ltr">{eye}</bdi></h3>
        <div class="oph-calls__row">
          {w.disc && (
            <button type="button" class="oph-call is-done" onClick={() => onSheet('disc')} data-testid="oph-edit-disc">
              <Icon name="check" size={13} /><b>{t.discShort}</b> <bdi dir="ltr">{fix(loc, `C/D ${w.disc.cdr.toFixed(2)}`)}</bdi> <em>{t.edit}</em>
            </button>
          )}
          <button type="button" class={`oph-call${w.vessels ? ' is-done' : ''}`} onClick={() => onSheet('vessels')} data-testid="oph-open-vessels" {...guideTarget(`${eye}:vessels`)}>
            {w.vessels ? <Icon name="check" size={13} /> : <Icon name="eye" size={13} />}
            <b>{w.vessels ? t.vesselsShort : t.gradeVessels}</b>
            {w.vessels && <> <bdi dir="ltr">{fix(loc, `A:V ${t.bucket[w.vessels.bucket].split(' ')[0]}`)}</bdi> <em>{t.edit}</em></>}
          </button>
          <button type="button" class={`oph-call${w.vitreous ? ' is-done' : ''}`} onClick={() => onSheet('vitreous')} data-testid="oph-open-vitreous" {...guideTarget(`${eye}:vitreous`)}>
            {w.vitreous ? <Icon name="check" size={13} /> : <Icon name="info" size={13} />}
            <b>{t.ckVitreous}</b> {w.vitreous ? t.vitreousShort[w.vitreous] : <span class="oph-call__opt">{t.ckOptional}</span>}
            <em>{w.vitreous ? t.edit : t.set}</em>
          </button>
        </div>
      </section>
      <section class="oph-tags" aria-label={t.tagsHeading}>
        <h3 class="oph-k">{t.tagsHeading} <em>{w.tags.length}</em></h3>
        {w.tags.length === 0 ? <p class="oph-tags__empty">{t.tagsNone(eye)}</p> : (
          <ul>
            {w.tags.map((tg) => (
              <li key={tg.id}>
                <span>{t.tags[tg.kind].label}</span>
                <button type="button" class="oph-tags__x" aria-label={t.removeTag(t.tags[tg.kind].label)} onClick={() => onRemove(tg.id)}><Icon name="close" size={12} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
