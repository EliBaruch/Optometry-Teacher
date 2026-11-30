import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Icon, type IconName } from '@ui-kit';
import { useVf } from './useVf';

/** The how-to: the shell opens it the first time and from its "How to" button; closing it is `onClose`. */
export function Tutorial({ onClose, reducedMotion }: { onClose: () => void; reducedMotion: boolean }) {
  const t = useVf();
  const STEPS = t.tutSteps;
  const [i, setI] = useState(0);
  const btn = useRef<HTMLDivElement>(null);
  useEffect(() => {
    btn.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [i]);
  const step = STEPS[i]!;
  const last = i === STEPS.length - 1;
  return (
    <div class={`vf-tutorial${reducedMotion ? ' is-reduced' : ''}`} role="dialog" aria-modal="true" aria-label={t.tutAria}>
      <div class="vf-tutorial__card" key={i}>
        <div class="vf-tutorial__icon"><Icon name={step.icon as IconName} size={26} /></div>
        <p class="vf-tutorial__step">{t.tutStep(i + 1, STEPS.length)}</p>
        <h3>{step.title}</h3>
        <p class="vf-tutorial__body">{step.body}</p>
        <div class="vf-tutorial__dots" aria-hidden="true">
          {STEPS.map((_, k) => <i key={k} class={k === i ? 'is-on' : ''} />)}
        </div>
        <div class="vf-tutorial__actions" ref={btn}>
          <Button variant="primary" sfx={false} onClick={() => (last ? onClose() : setI(i + 1))} data-testid="vf-tutorial-next">
            {last ? t.begin : t.next}
          </Button>
          {!last && <Button variant="ghost" sfx={false} onClick={onClose} data-testid="vf-tutorial-skip">{t.skip}</Button>}
        </div>
      </div>
    </div>
  );
}
