import type { Eye, Locale } from '@core';
import { T } from './strings';
import { Button, GuideWhy } from '@ui-kit';
import { Dial } from './Dial';

export interface RedCapResult {
  done: boolean;
  match?: number;
}

const CAP_RED: [number, number, number] = [214, 38, 46];

/** CSS colour of the cap red at a given perceived saturation (equal-luminance grey mix). */
export function desaturatedRed(pct: number): string {
  const k = Math.max(0, Math.min(100, pct)) / 100;
  const y = 0.2126 * CAP_RED[0] + 0.7152 * CAP_RED[1] + 0.0722 * CAP_RED[2];
  const grey = Math.min(255, y * 1.35 + 18);
  const c = CAP_RED.map((v) => Math.round(grey + (v - grey) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function capRemark(pct: number, locale: Locale = 'en'): string {
  const r = T(locale).capRemarks;
  if (pct >= 95) return r[0]!;
  if (pct >= 65) return r[1]!;
  if (pct >= 40) return r[2]!;
  return r[3]!;
}

export function matchRemark(dial: number, target: number, locale: Locale = 'en'): { text: string; matched: boolean } {
  const r = T(locale).matchRemarks;
  if (Math.abs(dial - target) <= 7) return { text: r[0]!, matched: true };
  if (dial > target) return { text: r[1]!, matched: false };
  return { text: r[2]!, matched: false };
}

function Cap(props: { tint: string; lifted: boolean }) {
  return (
    <svg class={`cv-cap ${props.lifted ? 'is-lifted' : ''}`} viewBox="0 0 160 170" aria-hidden="true">
      <defs>
        <linearGradient id="cv-cap-body" x1="0" x2="1">
          <stop offset="0" stop-color="#000" stop-opacity="0.45" />
          <stop offset="0.22" stop-color="#fff" stop-opacity="0.28" />
          <stop offset="0.38" stop-color="#fff" stop-opacity="0.05" />
          <stop offset="0.8" stop-color="#000" stop-opacity="0.25" />
          <stop offset="1" stop-color="#000" stop-opacity="0.55" />
        </linearGradient>
        <pattern id="cv-cap-ridges" width="7" height="10" patternUnits="userSpaceOnUse">
          <rect width="3.2" height="10" fill="#000" opacity="0.16" />
        </pattern>
        <radialGradient id="cv-cap-top" cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stop-color="#fff" stop-opacity="0.55" />
          <stop offset="0.4" stop-color="#fff" stop-opacity="0.08" />
          <stop offset="1" stop-color="#000" stop-opacity="0.3" />
        </radialGradient>
        <radialGradient id="cv-cap-shadow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="#000" stop-opacity="0.55" />
          <stop offset="1" stop-color="#000" stop-opacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="80" cy="152" rx="64" ry="12" fill="url(#cv-cap-shadow)" />
      <g class="cv-cap__body">
        <path d="M26 46 L26 132 Q80 150 134 132 L134 46 Z" fill={props.tint} />
        <path d="M26 46 L26 132 Q80 150 134 132 L134 46 Z" fill="url(#cv-cap-ridges)" />
        <path d="M26 46 L26 132 Q80 150 134 132 L134 46 Z" fill="url(#cv-cap-body)" />
        <ellipse cx="80" cy="46" rx="54" ry="16" fill={props.tint} />
        <ellipse cx="80" cy="46" rx="54" ry="16" fill="url(#cv-cap-top)" />
        <path d="M44 40 Q70 32 104 36" stroke="#fff" stroke-opacity="0.6" stroke-width="3" fill="none" stroke-linecap="round" />
        <rect x="40" y="62" width="6" height="62" rx="3" fill="#fff" opacity="0.22" />
      </g>
    </svg>
  );
}

/** The red-cap comparison so far: which eyes have seen the cap, the dial, the recorded match. */
export interface CapState {
  shown: Eye[];
  active: Eye | null;
  dial: number;
  match?: number;
  feedback: string;
}
export const freshCap = (): CapState => ({ shown: [], active: null, dial: 100, feedback: '' });

/** The view while the red cap is out: the cap on its stand and the two swatches (reference, duller eye). */
export function RedCapView({ cap, locale = 'en' }: { cap: CapState; locale?: Locale }) {
  const t = T(locale);
  return (
    <div class="cv-capview">
      <div class="cv-capview__velvet" aria-hidden="true" />
      <Cap tint="rgb(214,38,46)" lifted={cap.active !== null} />
      <div class="cv-capview__swatches" dir="ltr">
        <figure>
          <span class="cv-swatch" style={{ background: desaturatedRed(100) }} />
          <figcaption dir="auto">{t.reference}</figcaption>
        </figure>
        <figure>
          <span class="cv-swatch" style={{ background: desaturatedRed(cap.dial) }} />
          <figcaption dir="auto">{t.dullerEye} <b dir="ltr">{cap.dial}%</b></figcaption>
        </figure>
      </div>
    </div>
  );
}

export interface RedCapControlsProps {
  cap: CapState;
  onShow: (eye: Eye) => void;
  onTurn: (pct: number) => void;
  locale?: Locale;
  /** guideTarget attributes for the two controls */
  showTarget: Record<string, string>;
  matchTarget: Record<string, string>;
}

/** Red-cap controls: show the cap to each eye, then match the duller eye's red on the dial. */
export function RedCapControls({ cap, onShow, onTurn, locale = 'en', showTarget, matchTarget }: RedCapControlsProps) {
  const t = T(locale);
  const both = cap.shown.length === 2;
  return (
    <>
      <div class="cv-capshow" role="group" aria-label={t.capTitle} {...showTarget}>
        {(['OD', 'OS'] as Eye[]).map((e) => (
          <Button key={e} variant={cap.active === e ? 'primary' : 'glass'} size="sm" sfx={false} icon={cap.shown.includes(e) ? 'check' : 'eye'} onClick={() => onShow(e)} data-testid={`cv-cap-${e}`}>
            {t.showTo(e)}
          </Button>
        ))}
      </div>
      <div class="cv-capmatch" {...matchTarget}>
        <div class="cv-capmatch__dial" aria-disabled={!both ? 'true' : undefined} aria-describedby={!both ? 'cv-cap-why' : undefined}>
          <Dial value={cap.dial} min={0} max={100} step={5} degPerStep={13.5} onChange={onTurn} label={t.dialLabel} valueText={t.percent(cap.dial)} size={72} />
          <div class="cv-capmatch__feedback" aria-live="polite">{both && cap.feedback ? cap.feedback : null}{cap.match !== undefined ? <b> {t.recorded(cap.match)}</b> : null}</div>
        </div>
        {!both && <GuideWhy id="cv-cap-why">{t.showBothFirst}</GuideWhy>}
      </div>
    </>
  );
}
