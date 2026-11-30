import { EYES, type Eye, type PatientFindings, type PatientProfile } from '@core';
import { GuideWhy } from '@ui-kit';
import { REFLEX_CHOICES, reflexTruth, type ReflexChoice } from './model';
import { useT } from './locale';

type Tone = NonNullable<PatientFindings['posterior']['OD']['fundusTone']>;

/** Normal reflex colour follows the fundus pigmentation (centre → edge of the pupil). */
const TONE: Record<Tone, [string, string]> = {
  light: ['#f08a3c', '#d0581e'],
  tigroid: ['#f08a3c', '#d0581e'],
  medium: ['#d86428', '#a83c14'],
  dark: ['#9a3a1e', '#6a2410'],
};
const DULL: Record<Tone, [string, string]> = {
  light: ['#9a5232', '#6e321c'],
  tigroid: ['#9a5232', '#6e321c'],
  medium: ['#8a4428', '#5e2816'],
  dark: ['#5e2c1a', '#3e1c10'],
};

/**
 * One pupil seen from arm's length (Brückner). The glow fills the pupil to the iris margin with
 * only a slightly brighter centre and a 1–1.5 px darker rim; nothing spills onto the iris. One
 * corneal light reflex, at the same place in both eyes.
 */
function Pupil({ eye, truth, tone, iris, reduced, lit }: { eye: Eye; truth: ReflexChoice; tone: Tone; iris: string; reduced: boolean; lit: boolean }) {
  const t = useT();
  const id = `oph-rr-${eye}`;
  const state: ReflexChoice = lit ? truth : 'absent';
  const [a, b] = state === 'normal' ? TONE[tone] : state === 'dull' ? DULL[tone] : state === 'leukocoria' ? ['#f4ecd8', '#d8cbb0'] : ['#120808', '#080404'];
  const glowing = state !== 'absent';
  // leukocoria is often eccentric: the white fills most of the pupil, a dull-orange crescent remains
  const leuko = state === 'leukocoria';
  return (
    <svg viewBox="-100 -100 200 200" class="oph-pupil" role="img" aria-label={t.pupilAria(t.eyeSide[eye])}>
      <defs>
        <radialGradient id={`${id}-iris`} r="1">
          <stop offset="0.3" stop-color="#05030a" />
          <stop offset="0.38" stop-color={iris} stop-opacity="0.9" />
          <stop offset="0.8" stop-color={iris} stop-opacity="0.6" />
          <stop offset="1" stop-color="#0a0612" />
        </radialGradient>
        <radialGradient id={`${id}-glow`} cx={leuko ? '42%' : '50%'} cy={leuko ? '44%' : '50%'} r={leuko ? '0.62' : '0.5'}>
          <stop offset="0" stop-color={a} />
          <stop offset="0.9" stop-color={b} />
          <stop offset="1" stop-color={b} />
        </radialGradient>
        <radialGradient id={`${id}-shade`} r="0.5">
          <stop offset="0" stop-color="#1a0a06" stop-opacity="0.45" />
          <stop offset="1" stop-color="#1a0a06" stop-opacity="0" />
        </radialGradient>
        <clipPath id={`${id}-clip`}><circle r="34" /></clipPath>
      </defs>
      <circle r="98" fill="#0b1226" opacity="0.5" />
      <circle r="78" fill={`url(#${id}-iris)`} />
      <g opacity="0.35" stroke="#000" stroke-width="0.8">
        {Array.from({ length: 48 }, (_, i) => <line key={i} x1="0" y1="-34" x2="0" y2="-76" transform={`rotate(${i * 7.5})`} />)}
      </g>
      <g clip-path={`url(#${id}-clip)`} class={glowing && !reduced ? 'oph-pupil__pulse' : ''}>
        <circle r="34" fill={leuko ? '#8a4a2c' : `url(#${id}-glow)`} />
        {leuko && <ellipse cx="-5" cy="-4" rx="31" ry="30" fill={`url(#${id}-glow)`} />}
        {state === 'dull' && (
          // media opacity: an uneven, darker glow with soft shadows across the pupil
          <g>
            <circle cx="-10" cy="8" r="16" fill={`url(#${id}-shade)`} />
            <circle cx="12" cy="-9" r="12" fill={`url(#${id}-shade)`} />
          </g>
        )}
      </g>
      {/* thin darker rim at the pupil margin only */}
      <circle r="33.4" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="1.3" />
      {/* the single corneal light reflex — identical position in both eyes */}
      <circle cx="-5" cy="-6" r="3.6" fill="#fff" opacity="0.85" />
    </svg>
  );
}

export interface ReflexViewProps {
  findings: PatientFindings;
  patient: PatientProfile;
  reducedMotion: boolean;
  lit: boolean;
}

/** The instrument view of the first step: both pupils from arm's length (clinical space, never mirrored). */
export function ReflexView({ findings, patient, reducedMotion, lit }: ReflexViewProps) {
  const t = useT();
  return (
    <div class="oph-reflex__scope">
      <div class="oph-reflex__eyes" dir="ltr">
        {EYES.map((e) => (
          <figure key={e} class="oph-reflex__eye">
            <Pupil eye={e} truth={reflexTruth(findings.redReflex[e])} tone={findings.posterior[e].fundusTone ?? 'medium'} iris={patient.avatar.irisColor} reduced={reducedMotion} lit={lit} />
            <figcaption><b>{e}</b> {t.pupilCaption[e]}</figcaption>
          </figure>
        ))}
      </div>
      {!lit && <span class="oph-reflex__off">{t.lightOff}</span>}
    </div>
  );
}

export interface ReflexChoicesProps {
  calls: Record<Eye, ReflexChoice | null>;
  onCall: (eye: Eye, c: ReflexChoice) => void;
  lit: boolean;
}

/**
 * The reflex calls, one row per eye. Until the light is on the chips stay pressable but do nothing
 * (aria-disabled), and say why beside them.
 */
export function ReflexChoices({ calls, onCall, lit }: ReflexChoicesProps) {
  const t = useT();
  return (
    <div class="oph-reflex__panel">
      <p class="oph-reflex__body">{t.reflexBody}</p>
      {EYES.map((e) => (
        <div class="oph-reflex__row" key={e} role="radiogroup" aria-label={t.reflexRowAria(e)} aria-describedby={lit ? undefined : 'oph-reflex-why'} dir="ltr">
          <span class="oph-reflex__eyecode">{e}</span>
          {REFLEX_CHOICES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={calls[e] === c}
              aria-disabled={lit ? undefined : 'true'}
              class={`oph-chip${calls[e] === c ? ' is-on' : ''}${lit ? '' : ' is-off'}`}
              onClick={() => { if (lit) onCall(e, c); }}
              data-testid={`oph-reflex-${e}-${c}`}
              dir="auto"
            >
              <strong>{t.reflexChoice[c].title}</strong>
              <small>{t.reflexChoice[c].sub}</small>
            </button>
          ))}
        </div>
      ))}
      {!lit && <GuideWhy id="oph-reflex-why">{t.needLight}</GuideWhy>}
    </div>
  );
}
