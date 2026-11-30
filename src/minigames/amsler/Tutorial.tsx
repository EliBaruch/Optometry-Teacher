import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Icon } from '@ui-kit';
import type { Locale } from '@core';
import { T } from './strings';

/** The how-to: the shell opens it the first time and from its "How to" button; closing it is `onClose`. */
export function Tutorial({ onClose, reducedMotion, locale = 'en' }: { onClose: () => void; reducedMotion: boolean; locale?: Locale }) {
  const t = T(locale);
  const STEPS = t.tutSteps;
  const [i, setI] = useState(0);
  const btn = useRef<HTMLDivElement>(null);
  useEffect(() => {
    btn.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [i]);
  const step = STEPS[i]!;
  const last = i === STEPS.length - 1;
  return (
    <div
      class={`amsler-tutorial${reducedMotion ? ' is-reduced' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t.tutAria}
    >
      <div class="amsler-tutorial__card" key={i}>
        <div class="amsler-tutorial__icon"><Icon name={step.icon} size={26} /></div>
        <p class="amsler-tutorial__step">{t.tutStep(i + 1, STEPS.length)}</p>
        <h3>{step.title}</h3>
        <p class="amsler-tutorial__body">{step.body}</p>
        <div class="amsler-tutorial__dots" aria-hidden="true">
          {STEPS.map((_, k) => <i key={k} class={k === i ? 'is-on' : ''} />)}
        </div>
        <div class="amsler-tutorial__actions" ref={btn}>
          <Button variant="primary" sfx={false} onClick={() => (last ? onClose() : setI(i + 1))} data-testid="amsler-tutorial-next">
            {last ? t.begin : t.next}
          </Button>
          {!last && <Button variant="ghost" sfx={false} onClick={onClose} data-testid="amsler-tutorial-skip">{t.skip}</Button>}
        </div>
      </div>
    </div>
  );
}
