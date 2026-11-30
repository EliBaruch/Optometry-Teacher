# Lumen design system — "Clinic Glass"

> The owner's brief: a **modern, bright, professional optometry clinic**. Daylight, not night.
> It must look like a $1M product that a 22-year-old who lives in modern apps and chatbots uses
> without thinking. Inspiration, explicitly named by the owner:
> * **Apple Liquid Glass** (iOS/macOS 26): layered translucent glass over a living, colourful backdrop;
>   bright specular rims; big continuous corner radii; controls that float as glass capsules detached
>   from the edges; springy, fluid motion.
> * **Monday.com**: joyful, vivid colour-coded status labels and pills; friendly bold type; clear boards;
>   colour carries meaning at a glance.
> * **McKinsey & Co.**: editorial authority — deep navy ink, electric blue accent, huge confident headlines,
>   generous whitespace, thin hairline rules, numbered sections, big data numerals, zero clutter.
> * Also: **Linear** (precision, crisp details), **Stripe** (mesh gradients behind glass), **Arc**, **Notion**.
> **No rain, no darkness, no candles, no night, no gothic/observatory/stained-glass/brass motifs, no serif.**
> Game logic, systems, content and engagement design are unchanged — visual and UI-copy-tone redesign only.

Source of truth for values: `src/ui-kit/styles/tokens.css` (CSS) and `src/ui-kit/lib/palette.ts` (canvas/SVG).
Reference implementations: `src/ui-kit/components/{Button,GlassPanel,IconButton,Screen,Backdrop}.css`,
`src/ui-kit/styles/base.css` (`.lm-glass`, `.lm-label` utilities).

## 1. Materials
* **Backdrop**: a luminous daylight mesh (azure, aqua, lilac, peach blobs on `#eef2fa`) — the glass needs
  colour behind it to look like glass. Provided by `<Backdrop>` / the body background. Don't paint opaque
  full-bleed slabs over it.
* **Liquid Glass** (primary surface for cards, panels, toolbars, chips, HUD widgets, sheets):
  `background: var(--lm-glass); backdrop-filter: var(--lm-glass-blur); box-shadow: var(--lm-glass-highlight), var(--lm-glass-shadow);`
  (= `.lm-glass` utility). Stronger/opaque variant for dense reading areas & modals: `--lm-glass-bg-strong`.
  Radii 18–32px for cards, pills for controls. The specular rim (`--lm-glass-highlight`) is what makes it read
  as glass — keep it.
* **Opaque white** (`--lm-surface`) only where legibility demands it: inputs, long text, data tables inside glass.
* **Floating controls**: top bars are not slabs; HUD items float as individual glass capsules.

## 2. Colour
* **Ink**: deep navy `--lm-ink #0a1633` (headings), `--lm-ink-2` body, `--lm-ink-3` secondary (AA), `--lm-ink-4` decorative only.
* **Brand**: electric azure. Fill `--lm-brand-600 #2257f0` / `--lm-accent-gradient` (white text); accent text
  `--lm-brand-700`; tints `--lm-brand-50/100`. Primary actions = azure capsules with a liquid top highlight.
* **Vivid status palette (Monday)**: `--lm-vivid-green/lime/yellow/orange/red/pink/purple/blue/sky/teal`. Use as
  **fills of labels, pills, progress segments, tags, avatars, charts** with **navy text** on them (`.lm-label`,
  `--label: var(--lm-vivid-green)`), never white text on the light vivids. Colour-code meaning consistently:
  green = done/normal, orange = attention/abnormal, red = critical/urgent, blue = info/in progress,
  purple = career/mastery, pink = gallery, yellow = rewards.
* **Deep accents** for text/icons on white: career `#7c3aed`, economy `#d97706`, rivals `#059669`, streaks `#ea580c`,
  gallery `#db2777`, code red `#e11d48`, lounge `#0284c7`. Clinical: normal `#059669`, abnormal `#d97706`,
  critical `#e11d48`, info `#2257f0`, each with a `-soft` background.
* **Gold is only for coins/rewards/legendary**: `--lm-coin`, `--lm-coin-deep`, `--lm-coin-soft`.

## 3. Type (editorial)
* Display = **Plus Jakarta Sans** 700–800, tight tracking `--lm-tracking-display`. Big, confident headlines
  (McKinsey). UI = **Inter**. Numbers = **Space Grotesk** tabular — use BIG numerals for stats/scores.
* Eyebrows: small, tracked, azure or ink-3; can be numbered ("01 — Instruments"). Hairline rules
  (`--lm-rule`) to separate sections editorially. No italics flourishes, no serif, no text glows.
* Hebrew: Heebo for display and UI (tracking/caps neutralised automatically).

## 4. Legacy token names (already remapped — know what they mean now)
| old name | now means |
|---|---|
| `--lm-ivory`, `--lm-text` | navy ink text |
| `--lm-ivory-dim` | body ink |
| `--lm-muted`, `--lm-text-muted` | secondary ink |
| `--lm-gold`, `--lm-gold-500/300` | brand azure (accent) |
| `--lm-gold-200`, `--lm-gold-600` | brand azure **text** (dark, readable) |
| `--lm-gold-100` | azure tint (`brand-50`) |
| `--lm-text-on-gold` | white (text on brand fill) |
| `--lm-ink-900/850/800`, `--lm-aubergine-*`, `--lm-plum-*` | light canvas / surface greys |
| `--lm-glass-bg(-strong)` | translucent white glass |
| `--lm-hairline`, `--lm-glass-border` | rules / rims |

Prefer the new names (`--lm-glass`, `--lm-surface`, `--lm-border`, `--lm-rule`, `--lm-ink*`, `--lm-accent*`,
`--lm-brand-*`, `--lm-vivid-*`, `--lm-coin*`, `--lm-*-soft`). Never hardcode old night colours
(`rgba(255,210,122,…)`, `rgba(255,236,210,…)`, `rgba(3,1,8,…)`, `#0b0716`, `#1a0f2e`, aubergine/plum purples)
or the abandoned first-pass teal (`#087882`, `#0b929b`, `rgba(8,120,130,…)`).

## 5. Instrument viewports stay clinically true
Slit-lamp beam, retinoscope reflex, ophthalmoscope/fundus, cobalt-blue fluorescein, dim-room pupil tests,
perimetry bowl, the projected acuity chart: these renderings stay as they are (clinical accuracy). Present
each as a crisp rounded "screen" (20–24px radius) set inside a glass frame — like a camera viewfinder in
iOS. Everything around it (controls, readouts, dials, instructions) is Clinic Glass. Device hardware looks
like modern premium clinical devices (white / silver / graphite, azure accents), never brass.

## 6. Copy tone
Warm, modern, professional, a little witty; a bright daytime clinic. Replace night/candle/rain/after-hours/
midnight/gothic imagery in **UI copy**. Patient case stories and clinical content are NOT touched. Every
English copy change needs the matching **Hebrew** change in the same strings file (`docs/LOCALIZATION.md`:
native Israeli Hebrew, plural imperative). Player-facing text never mentions sins/vices.

## 7. Checklist for every screen
1. Daylight mesh behind; glass surfaces with specular rims; no dark areas except instrument viewports.
2. Contrast ≥ 4.5:1 for text (≥ 3:1 for ≥ 18px bold) — check text on glass over the brightest/most
   saturated part of the mesh, and navy text on vivid labels.
3. One azure primary capsule per view; secondary = glass capsule; tertiary = ghost.
4. Meaning carried by vivid colour-coded labels/pills (Monday); big numerals for stats (McKinsey).
5. Hover: lift 1–3px + deeper shadow; press: spring down. Motion fluid, reduced-motion honoured.
6. Works at 375px wide and in RTL (Hebrew: `?lang=he`); focus visible; no console errors.

## 8. Mini-game guidance

Every clinical test is built in the same frame, `GuideShell` (`src/ui-kit/guide`, exported from `@ui-kit`).
The player always finds the same thing in the same place, in the same words: what to do next (top), the
instrument and its controls (middle), the action of the current step and Record (bottom, pinned).
Reference conversion: `src/minigames/retinoscopy`. Live demo: `?sandbox=page/ui-kit`, section 13.

```
┌ title │ NEXT [OD] label ─ detail            │ [OD|OS] [●●○○ 2/10 ⌄] [? How to] ┐  always visible, wraps, never cut
├───────────────────────────────┬───────────────────────────────────────────────┤
│ instrument view               │ controls                                      │  view never scrolls;
│ (never scrolls)               │ (GuideScroll: "More below", ringed control)   │  phone: view above, controls under it
├───────────────────────────────┴───────────────────────────────────────────────┤
│ status (if room) …        [quiet action] (reason) [Step action] [Record findings] │  pinned
└────────────────────────────────────────────────────────────────────────────────┘
```

### 8.1 Rules (what the player is promised)

1. **One step model.** A game states its steps and which are done, from its own state, on every render
   (`buildGuide`). The next-step line, the checklist, the reason at a blocked action, the "now the other eye"
   hand-over and the Record gate are all drawn from it. A game shows no other hint, tip line or toast that says
   what to do next. Delete the old header hint.
2. **A step is done when its result exists**, never because a control was touched. "Focus" is done when the
   image is in focus, not after the first click on the focus knob.
3. **Every step the game requires or scores is in the list.** If the debrief can say "missed", the list had to
   ask for it. Steps that are neither required nor scored are `optional: true`.
4. **The next-step line is always on screen, in full**, at every size and in both languages. No game CSS may
   hide, clamp or truncate it (it cannot: the shell owns it, and a test fails a stylesheet that touches it).
5. **The control of the current step is on screen without scrolling by hand.** Three mechanisms, all built in:
   step-advancing actions (Lock, Continue, Confirm, Next eye, Record) live in the pinned bar; the instrument
   view lives in the `view` slot and never scrolls; every other control is marked with `guideTarget(stepId)`
   and the shell rings it and scrolls it into view inside its `GuideScroll` when the step changes, when a
   different control becomes the one the step needs, and when that control (or a row around it) changes size
   or moves, until the player scrolls the region by hand. A game never calls `revealInScroll` for this. The
   ring follows the control's own corners (a round view gets a round ring). All the controls of one step must
   fit the controls region together (budget in 8.5).
6. **A blocked action says why, at the control.** Never a silently disabled button, never a toast, never a
   reason that exists only in the how-to. Pinned actions: `needs` / `blocked`. Controls in the panel: keep
   them pressable (`aria-disabled="true"`) with a `<GuideWhy>` beside them.
7. **Record is always pressable.** With steps missing it lists exactly those and offers "Keep examining" (the
   default) and "Record anyway". The shell does this; a game never disables or hides Record, and its
   `onRecord` must work with nothing done (unfinished parts score as not done).
8. **The result is recorded at the first Record.** `chart.record(result)` there; after it only a review may
   follow, ending with one plain Done (`<ReviewDone>`). No "Add to chart", "Close & chart", "Write to chart",
   "Finish exam". Everything the player must decide (a pattern, a lesion site, a diagnosis of the test) is a
   step BEFORE Record. Closing the review any other way loses nothing: the host already holds the result.
9. **The how-to can be reopened at any time** from the shell's "How to" button (same place in every test) or
   the `?` key; Escape closes it and returns to the test. The shell moves focus into the how-to when it opens
   (its `autofocus` or primary button) and back to the test when it closes, so a game's how-to needs no focus
   code of its own. Anything the player must know to pass a step is also
   in that step's `detail`.
10. **One eye at a time, handed over in words.** The shell draws the OD | OS switch and, when an eye is
    finished, says "Now the left eye" and offers "Go to the left eye (OS)" as the pinned action. A game does
    not change eye by itself.
11. **Fixed words come from ui-kit** (`guideStrings(locale)`): Next, Now the right/left eye, Still to do, Keep
    examining, Record anyway, Record findings, How to, More below, Done, Findings recorded. A game writes only
    its step labels, details, action labels and reasons, in English and Hebrew, in its own `strings.ts`.

### 8.2 The pieces

| piece | where | what it is |
|---|---|---|
| `buildGuide({ steps, eye, current?, eyesFirst? })` | `guide/model.ts` | The step model. `steps`: `{ id, label, done, detail?, eye?, optional?, value? }`. Returns `{ steps (with status done / current / todo), current, handover, arrived, missing, done, total, complete }`. |
| `<GuideShell>` | `guide/GuideShell.tsx` | The frame: title, next-step line, eye switch, step counter + checklist, "How to", view + controls, pinned actions, Record gate, overlays. |
| `GuideAction` | same | `{ label, onPress, icon?, step?, needs?, blocked? }`: a pinned step action, or the quiet `secondary` one (its reason is shown the same way). |
| `guideTarget(...stepIds)` | same | Spread on the element that holds a step's control: `<div {...guideTarget(`${eye}:wd`)}>`. |
| `<GuideScroll>` | `guide/GuideScroll.tsx` | The only kind of region that may scroll: "More below / above" cue, reveal of the current control. The shell already wraps the controls in one. |
| `<GuideWhy id>` | `guide/GuideShell.tsx` | The reason beside a blocked control inside the panel. |
| `useHowTo(ctx, storageKey)` | `guide/hooks.ts` | How-to state: opens the first time, reopens on demand, holds the case clock (`useTutorialPause` is called for you), `heldMs()` to keep reading time out of the test time. |
| `useRecordOnce(ctx, done)` | same | `record(result)` at the first Record, `finish()` from Done. `done` is called exactly once, by `finish`. |
| `<ReviewDone locale onDone>` | `guide/GuideShell.tsx` | The end of every review: "Findings recorded" and one Done. |
| `guideStrings(locale)`, `guideDir(locale)` | `guide/strings.ts`, shell | The fixed words; the text direction for control text. |
| `window.__lumenGuideProbe()` | `guide/probe.ts` | For play-tests: `{ ok, problems, step, next }` for the screen as it is now (8.7). `step` is the shell's current step (null at a hand-over or when all is done). |

### 8.3 Converting a game, step by step (retinoscopy as the example)

**Step 1. List the steps, from state.** Per-eye steps carry `eye` and an id that contains the eye. The list
order is the recommended order. When a state changes what is needed (an eye with no reflex needs no
meridians), return a different list; do not keep impossible steps.

```tsx
const stepsOf = (e: Eye): GuideStepInput[] => {
  const s = eyes[e];
  const reflex = { id: `${e}:reflex`, eye: e, label: t.stepReflex, detail: t.detailReflex, done: !!s.reflex };
  if (s.noReflex || (s.reflex === 'absent' && s.step !== 'done')) {
    return [reflex, { id: `${e}:none`, eye: e, label: t.stepNone, detail: t.detailNone, done: s.step === 'done' }];
  }
  return [
    reflex,
    { id: `${e}:m1`, eye: e, label: t.stepM(1), detail: t.detailM1, done: !!s.m1, value: lockValue(s.m1) },
    { id: `${e}:m2`, eye: e, label: t.stepM(2), detail: t.detailM2, done: !!s.m2, value: lockValue(s.m2) },
    { id: `${e}:wd`, eye: e, label: t.stepWd, detail: t.detailWd(wdCm), done: s.wd !== null },
    { id: `${e}:confirm`, eye: e, label: t.stepConfirm, detail: t.detailConfirm, done: s.step === 'done' },
  ];
};
const guide = buildGuide({ steps: EYES.flatMap(stepsOf), eye });   // eye = the eye on the instrument now
```

* `label`: what to do, imperative, no full stop, the same words every time ("Neutralise meridian 1 and lock it").
* `detail`: how, in one or two short sentences (aim for under 130 characters; it shows in full and wraps). It
  may change with the state of that step ("The whole pupil floods at once: that is neutral. Lock this
  meridian."), but it never names a different step.
* `value`: the result of a finished step, shown in the checklist.
* `optional: true`: listed, never asked for by the Record gate.
* A test whose steps can be done in any order may pass `current: '<id of the step being worked on>'`.
  Otherwise leave it out: the next step is the first unfinished one of the eye on the instrument.
* Steps for the whole test (no `eye`, or `eye: 'OU'`) listed after the per-eye work (red cap, interpretation,
  a practice quiz): pass `eyesFirst: true`. Finishing one eye then hands over to the other instead of jumping
  to such a step. Whole-test steps listed before the eyes (numb, dye) are asked for first either way.
* An `OU` group in the Record gate always lists its missing steps; only a single eye never started is named
  as a whole ("not examined yet").
* An `optional` step the game passes as `current` is shown as the next step, without the "Optional" tag.
* A test not done per eye leaves `eye` out of the steps and out of `buildGuide`.
* `buildGuide` throws on a duplicate id; an action that `needs` an unknown id throws too.

**Step 2. The how-to and the record hooks**, at the top of the component:

```tsx
const howTo = useHowTo(ctx, 'lumen.retinoscopy.tutorial.v1');   // null instead of a key = show every time
const chart = useRecordOnce(ctx, done);
const busy = howTo.open || phase !== 'measure';                 // the game's own "takes no input" flag
const elapsed = () => performance.now() - t0.current - howTo.heldMs();
```

Remove the game's own "tutorial seen" storage code and its `useTutorialPause` call.

**Step 3. The pinned actions of the present state.** Exactly one step action at a time (or none), chosen
from state; `step` is the id it completes; `needs` are the ids that must be done first.

```tsx
const action: GuideAction | null = cur.step === 'done' ? null                    // the shell offers "Go to the left eye"
  : cur.step === 'm1' ? { label: t.lockM(1, axis), icon: 'lock', step: `${eye}:m1`, onPress: lockMeridian }
  : cur.step === 'm2' ? { label: t.lockM(2, axis), icon: 'lock', step: `${eye}:m2`, onPress: lockMeridian }
  : { label: t.confirmNet, icon: 'check', step: `${eye}:confirm`, needs: [`${eye}:reflex`, `${eye}:wd`], onPress: confirmEye };
const secondary = cur.step === 'done' ? { label: t.reMeasure(eye), icon: 'refresh', onPress: resetEye } : null;
```

* `secondary` takes `needs` / `blocked` too; its reason is shown in the bar beside it, like the primary's.

* Never pass `disabled`. An action that cannot go ahead has `needs` (the reason is then written for you:
  "First: Describe the reflex · Subtract the working-distance lens") or `blocked: '<one short sentence>'` for a
  reason that is not a step ("Take the near target away first."). Pressing a blocked action does not call
  `onPress`; it points at the first missing control.
* When the eye on the instrument is finished pass `action: null`; with the `eye` prop set the shell shows
  "Go to the left eye (OS)" itself.
* A keyboard shortcut for the step action presses the shell's button, so a blocked action explains itself the
  same way: `rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="guide-action"]')?.click()`.
  `?` is taken by the how-to.

**Step 4. Render the shell.** The game's root class goes on the shell; the old header, footer, eye switch,
Record button and hint line are deleted.

```tsx
<GuideShell
  ctx={ctx} class="rt-root" rootRef={rootRef} onKeyDown={onKey}
  title={t.title} icon="retinoscopy"
  guide={guide}
  howTo={howTo} tutorial={<Tutorial onClose={howTo.close} />}     // the shell handles focus both ways
  eye={{ value: eye, onChange: switchEye }}
  action={action} secondary={secondary} onRecord={record}
  status={<ResultsSoFar />}                      // optional readout; hidden on phones; never instructions; OD left of OS (dir="ltr")
  view={<section class="rt-scope">…the instrument…</section>}
  controlsLabel={t.controls} busy={phase !== 'measure'}
  overlay={phase === 'debrief' && result ? <Debrief … onDone={finish} /> : null}
>
  <div class="rt-reflex" {...guideTarget(`${eye}:reflex`)}>…chips…</div>
  <div class="rt-row--dial" {...guideTarget(`${eye}:m1`)}>…dial…</div>
  <div class="rt-lens" {...guideTarget(`${eye}:m1`, `${eye}:m2`)}>…lens…</div>
  {cur.step === 'wd' && <div class="rt-wd" {...guideTarget(`${eye}:wd`)}>…chips…</div>}
</GuideShell>
```

* `view`: the instrument (canvas, face, bowl). It is clinical space: the shell keeps it `dir="ltr"` in Hebrew.
  Feedback about what just happened ("Neutral at +2.25 D, locked") belongs on the view, which is always seen.
* `onKeyDown` gets every key that bubbles up to the shell (not while the Record gate is open); `onKeyUp` gets
  every key release, for held-key controls.
* `children`: the controls. They follow the language direction (`guideDir`); keep `dir="ltr"` on rulers,
  drums, dials, signed numbers and anything spatial, as before.
* Put the controls in step order, top to bottom. Every control group of a step gets `guideTarget`. A step
  completed only by the pinned action needs no target.
* Controls inside tabs or collapsed sections: open the tab of the current step yourself when
  `guide.current?.id` changes. A current control that is not rendered cannot be brought into view.
* A layout the split cannot express: pass `custom` and lay out `children` yourself. Then every region that
  scrolls must be a `<GuideScroll locale={ctx.locale} dir={guideDir(ctx.locale)}>` and the instrument must
  stay outside it.
* A control in the panel that cannot be used right now: `aria-disabled="true"` (not `disabled`),
  `aria-describedby={id}` and `<GuideWhy id={id}>{reason}</GuideWhy>` directly under it. It stays where you put
  it at every size (no wrapper needed): only the action bar's own reasons move to their own row on phones.

**Step 5. Record, then the review.** `onRecord` is called by the shell, at once when nothing is missing or
after "Record anyway". Build the final result there and hand it over; only then show the review.

```tsx
const record = () => {
  const a = assess(…everything measured so far, unfinished eyes as null…);
  setResult(a);
  chart.record(resultOf(a, null));          // first Record: the host has the result from here
  setPhase(challenge ? 'challenge' : 'debrief');
};
const finish = () => { if (result) chart.finish(resultOf(result, answer)); };   // the review's one Done
```

* `chart.finish(amended)` may pass an amended result only for a practice quiz that changes the score; once a
  host has taken the result (the exam room) the amendment is ignored. In a case there is nothing after Record
  that can change the result.
* The review ends with `<ReviewDone locale={ctx.locale} onDone={finish} />` and has no other closing button.
  Its Done is the fixed word; delete the game's own "Done / Finish / Add to chart" strings.
* Do not call `done` yourself and do not read `ctx.onRecord`: `useRecordOnce` is the only way out.

**Step 6. Strings.** Add step labels and details, action labels and reasons to the game's `strings.ts` in
both languages (Hebrew: plural imperative, `docs/LOCALIZATION.md`). Remove the hint strings, the eye-group
label, "Record findings" and the review's Done. If a required idea was only in the how-to, it now also has a
step `detail`; if a scored idea was in neither, add it to both.

**Step 7. CSS.** Delete the root grid, the header, the hint, the eye switch, the footer and the Record
button styles. What a game stylesheet must not do any more (the first two are checked for every game by
`src/ui-kit/guide/guide.test.tsx`, which fails the test run):

* no selector on `.lm-guide…` or `.lm-gscroll…` (to size the layout set `--lm-guide-view-fr`,
  `--lm-guide-controls-fr` or, for phones, `--lm-guide-view-share` on the game's root class);
* no `position: sticky`, and no `overflow: auto | scroll` outside an after-Record overlay or card (a selector
  containing `overlay`, `card`, `review`, `debrief`, `tutorial`, `howto` or `quiz`);
* no rule that hides, clamps or truncates an instruction at any width (`display: none`, `-webkit-line-clamp`,
  `text-overflow: ellipsis` on text the player needs). Shrinking a decorative or duplicate control on a small
  stage is fine; say why in a comment;
* no tag-wide rules under the root (`.xx-root button { … }`): style your own classes;
* nothing pinned over the controls, and no fixed heights that clip the last control.

Container queries use the shell's container: `@container lm-guide (max-width: 720px)` is the phone layout
(view above controls), `@container lm-guide (max-height: 660px)` a short stage.

**Step 8. Tests.** Update the game's mount test: Record is found as `[data-testid="guide-record"]` (its text
is still "Record findings"), a blocked action is `aria-disabled="true"` with `[data-testid="guide-why"]`,
the eye switch is `.lm-guide__eyebtn`, the review's button is "Done". Add at least: Record with nothing done
opens the gate and "Keep examining" calls nothing; the result reaches `ctx.onRecord` at Record and `done` once
at Done; the next-step line follows a full run; the how-to reopens. `src/minigames/retinoscopy/mount.test.tsx`
has each of these.

### 8.4 Hosts

The exam room and the arcade mount every game in the stage modal (`Modal size="stage"`): one compact header
row, full height on short or narrow screens (a game gets 656 px of a 1280×720 screen, where it had about 580). The exam room's
`TestStage` gives the game `onRecord` (type `RecordingContext`) and delivers a recorded result exactly once,
however the review ends: Done, the close button, Escape, the backdrop, or the exam room itself going away.
A host without `onRecord` (arcade, sandbox) receives the result from Done.

### 8.5 Room to work with

| stage | game area | controls region (split layout) | all controls of one step must fit in |
|---|---|---|---|
| exam room, 1280×720 | 1180 × 656 | 522 × 482 | 480 px |
| exam room or arcade, 1440×900 | 1180 × 780 | 522 × 606 | 600 px |
| exam room, phone 390×844 | 370 × 780 | 354 × 342 | 278 px |
| exam room, small phone 375×667 | 355 × 603 | 339 × 229 | 165 px |

Measured on retinoscopy (a three-line detail on phones). A region that scrolls keeps 32 px at each end for its
"More above / below" cue, which is why the last column is smaller on phones.

When the controls of a step cannot fit, make them more compact on that stage (smaller dial, one row of chips,
drop a duplicate input) rather than letting one of them fall under the fold. In development the shell warns in
the console: `[guide] the controls of step "…" need 290px but their scroll region shows 230px`.

### 8.6 Words

One word per action, the same in every test:

* **Record** (Hebrew `רשמו את הממצאים`) is only the shell's Record. A capture inside a test is **Lock**
  ("Lock OD", "Lock match") or, in visual acuity, **Chart** (Hebrew `תעדו`).
* **Tap** a point on the instrument view, **press** a button; name a key in brackets. Hebrew: `לחצו` for
  taps and buttons, `הקישו` for keyboard keys only.
* Name a button by its real label, in quotes; Hebrew quotes are ״…״.
* A step label is an imperative that names the clinical act ("Grade the vessels"); its detail names the
  control to use. A reason beside a blocked control says what to do first.
* A note that only explains how to do something optional is a quiet hint, not a `GuideWhy`: amber is for
  an action that is blocked.

### 8.7 Verify before reporting

Build a scratch copy (`npx vite build --outDir <scratch>/dist`, `npx vite preview --outDir <scratch>/dist --port <port>`)
and play the test to the end with Playwright in the sandbox (`?sandbox=minigame/<id>&case=<caseId>`) and in the
exam room, at 1280×720, 1440×900 and 390×844, in English and Hebrew (`?lang=he`). At every step:

```js
const r = await page.evaluate(() => window.__lumenGuideProbe());
// r.ok must be true; r.problems says what is cut off, covered, clipped or missing; r.next is the line shown
```

Press controls where they are on screen (`page.mouse.click(x, y)` / `page.touchscreen.tap(x, y)` at the centre
of the element's box): `locator.click()` scrolls the control into view first and hides exactly the problem
being tested. Also check: Record with nothing done lists everything; Record after one eye lists only the
other; a blocked action shows its reason; "How to" reopens the how-to; after Record, closing the exam-room
stage with its close button still charts the result (`__lumen.session.state.get().testsDone`). Look at the
screenshots yourself, in both languages.
