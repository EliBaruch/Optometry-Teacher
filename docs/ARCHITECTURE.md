# Lumen — Architecture

> **Rule zero: nothing is a monolith.** Every feature is a plugin in its own folder. Delete the
> folder (or list it in `src/app/plugins.config.ts`) and the game still builds and runs.
> `npm run check:boundaries` enforces this on every build.

## Layers

```
src/
├── core/        Engine & contracts. Pure TS, zero UI/framework deps. The shared language.
├── ui-kit/      Design system (tokens, components, hooks). Depends on core.
├── render/      Procedural art: FX layer, patient avatars, eye & fundus painters. Depends on core.
├── audio/       Procedural WebAudio SFX + generative music (AudioPort adapter). Depends on core.
├── learning/    Spaced repetition / mastery (LearningPort adapter). Depends on core.
├── content/     Pure data: diagnoses/ and cases/. Depends on core types only.
├── modes/<m>/   Game modes (run rules + case picking). Depends on core.
├── minigames/<g>/  One folder per clinical test mini-game.  → core, ui-kit, render
├── systems/<s>/    One folder per engagement system (ranks, economy, rivals, streaks, collection, emergencies, comfort). → core, ui-kit, render
├── scenes/<s>/  Screens (title, hub, exam room, results…).     → core, ui-kit, render
└── app/         Composition root: discovery, adapters, shell, sandbox. May import anything.
```

| layer | may import |
|---|---|
| core | nothing |
| render, audio, learning, ui-kit, content, modes | core |
| minigames/*, systems/*, scenes/* | core, ui-kit, render — **and only their own folder** (no sibling plugins) |
| app | anything |

Third-party packages outside `app/`: `preact` only.

## How plugins connect (without knowing each other)

* **Registries** (`services.registries.*`): minigames, cases, diagnoses, systems, scenes, modes, hud, hub.
  `src/app/discover.ts` auto-discovers folders by convention, loads each independently
  (`Promise.allSettled`) and registers its `default` export. A plugin that throws is skipped.
  Boot renders first (`app/main.tsx`, `app/first-paint.ts`): a cold start loads only the title scene,
  paints it, then loads everything else; `window.__lumen` and `app:ready` come once all is registered.
  A route whose scene has not arrived yet shows a placeholder (`Shell`'s `loading` signal). A save
  holding a shift in progress loads everything before the first render, so the title never flashes.
  Build: content is grouped into the `content` chunk and Hebrew overlays into `content-he` (`vite.config.ts`).
* **Event bus** (`services.bus`, catalogue in `core/events.ts`): e.g. the exam scene emits
  `case:completed`; the economy pays coins, ranks grant XP, streaks bump the combo — none of them
  know the others exist. Handlers are isolated: one throwing handler can't break the rest.
* **Ports** (`core/ports.ts`): `AudioPort`, `FxPort`, `LearningPort`. Null adapters exist for each,
  so any adapter can be removed/replaced in `app/main.tsx`.
* **HUD slots & hub entries**: scenes render `<HudSlot slot="topbar-left"/>`; systems register widgets
  into slots. The hub renders every registered `HubEntry` + every `ModeModule`.
* **Persistence**: `services.save.slot(namespace, initial, {version, migrate})` — each module owns a
  namespaced, versioned slice. No shared save blob to corrupt.
  See "Saving" below for `flush`, `sync` and the rule that a system sanitises its own slice.
* **Clinical model** (`core/clinical.ts`): content *produces* `PatientFindings`; mini-games
  *consume* the slices they need. `buildFindings(age, sparsePatch)` gives a normal exam + overrides.

## Runtime behaviour a builder must know

These were added in the reliability round. The code comments in the named files are the source of truth.

### The case clock (`core/session.ts`)

One clock per case, read through the session, never from `startedAt` and the wall clock.

| reading | meaning |
|---|---|
| `elapsedSec()` | Time the case clock has run: real time since the case started, minus every **hold**. |
| holds: `hold(reason)` / `release(reason)` | `'hidden'` (tab or app in the background; wired in `app/lifecycle.ts`), `'tutorial'` (a mini-game's how-to overlay is open), `'away'` (the exam room is not on screen, or a restored case is waiting for the player). The clock runs only while no hold is active. Held time is not part of the case at all. |
| `stageSec()` | Time inside hand-played instruments (`beginStage()` / `endStage()`, called by the exam room around the instrument stage). |
| `decisionSec()` | `elapsedSec − stageSec`: talking to the patient, reading the chart, deciding. **Speed** is graded on it against `parTimeSec` (`core/scoring.ts`). |
| `countdown()` | The emergency countdown, or `null` when the case has no time limit: `{ limitSec, usedSec, remainingSec, paused }`. |

The emergency countdown is a **decision clock**: it runs on decision time, so it stands still while the
player is hands-on inside an instrument (`paused: 'examining'`) and during any hold (`paused: 'held'`).
`session.countdown()` is the **one source** for every countdown on screen (exam bar, diagnosis board,
instrument stage, Code Red widget), for the heartbeat, and for the timeout (the exam room fails the case
when `remainingSec` reaches 0). Anything that shows a paused countdown must say that it is paused.
The rule lives in one function, `countdownUsedSec`, behind one switch, `COUNTDOWN_PAUSES_IN_INSTRUMENTS`.
Countdown lengths are `emergencyCountdownSec(difficulty)` in `core/scoring.ts` (150 s up to difficulty 3,
180 s above); each timed case states its own `emergency.timeLimitSec`, and `src/app/countdown.test.tsx`
keeps the two in step. Emergency par is 60% of the countdown.

Mini-games hold their how-to with `useHowTo(ctx, storageKey)` (ui-kit guidance), which reports it
through `useTutorialPause` and so calls `ctx.onTutorial(open)`; the exam room turns that into the
`'tutorial'` hold. A game does not call `useTutorialPause` itself.

### A shift survives a reload (`core/play-state.ts`)

`trackPlay(services)` mirrors the run and the case on the chair into the save slot `core:play` as they
change. `restorePlay(services)` is called at boot (`app/main.tsx`), after plugins are registered, and
returns where the player lands: the exam room, a case's results, the hub between patients, or the
end-of-run report. What a system must know:

* A restored run is announced as **`mode:resumed`** `{ modeId, seen }`, never `mode:started`.
* A restored case is put back with the clock held (`'away'`). When the player carries on, it is
  announced as **`case:started` with `resumed: true`**. Nothing else is re-emitted: a case that was
  signed off before the reload is never completed again, so nothing is paid twice.
* `mode:ended` carries **`finished`**: true only when the run reached its natural end (every patient
  seen, lives spent, or no patient left), false when the player left.
* A system that keeps in-run state in memory (a combo, fee momentum, hints covered) must mirror it into
  its own save slice and re-arm it from `mode:resumed` / `case:started.resumed`, without counting or
  paying anything. `systems/streaks` and `systems/economy` show the pattern.

### Saving (`core/save.ts`)

Slots write after a short debounce. `save.flush()` writes everything pending now (the app calls it when
the page is hidden or closed, and core calls it after a case is signed off). `save.sync(key)` re-reads
slots another tab has written. The save service repairs only top-level types against a slot's
defaults: a system whose slice holds records or lists must **sanitise its own slice on load**, so a
damaged or hand-edited save can never crash a scene (`sanitizeState` in `systems/collection/model.ts`,
`systems/economy/store.ts`, `systems/rivals/league.ts`; `sanitize` in streaks and comfort).

### System Back (`core/router.ts`, `app/history.ts`)

The browser / Android Back button stays inside the game. `router.systemBack(dismiss)` asks, in order:
the `'overlay'` interceptors, the host's `dismiss` (closes the top-most ui-kit `Modal`), the `'scene'`
interceptors, then goes to the previous scene. `router.intercept(handler)` registers an interceptor;
the most recently added is asked first.

* A ui-kit `Modal` needs nothing: the host closes it.
* Any other overlay (a full-screen theatre, a ceremony, a popover) must close on Back: call
  **`useBackClose(active, onBack)`** (ui-kit).
* A scene that must not be walked out of (the exam room) answers the `'scene'` stage itself.

### Shared progress rules (`core/progress.ts`)

Pure rules several systems share, so they agree without importing each other: `diagnosesWithCases` /
`playableDiagnosisIds` (completion totals count only diagnoses that have a patient), `repeatsToday` /
`noteRepeat` / `repeatFactor` (the Nth same-day replay of a case pays × 0.5^(N−1)), `noteMet` /
`leastRecentlyMet` (which patient of a diagnosis to bring back), and `masteryStars` (how many stars a
diagnosis shows, the same in the Career map, the codex and the results).

### Scene error boundary (`app/SceneBoundary.tsx`)

The shell wraps the current scene in a boundary. A scene that throws while rendering shows a plain
recovery screen (back to the clinic; reset the saved data, keeping settings) instead of a blank page.
It is a last resort, not a substitute for sanitising a save slice.

## Plugin contracts (see `core/*.ts` for the source of truth)

| plugin | file | default export |
|---|---|---|
| mini-game | `src/minigames/<test-id>/index.ts` | `MiniGameModule` (`mount(host, ctx, done) → cleanup`, `report()`, `practice()`) |
| engagement system | `src/systems/<id>/index.ts` | `SystemModule` (`install(services) → uninstall`) |
| scene | `src/scenes/<id>/index.ts(x)` | `SceneModule` or `SceneModule[]` |
| mode | `src/modes/<id>/index.ts` | `ModeModule` |
| cases | `src/content/cases/*.ts` | `ClinicalCase[]` |
| diagnoses | `src/content/diagnoses/*.ts` | `Diagnosis[]` |

Mini-games are framework-agnostic: they receive a DOM `host` and may use canvas, SVG, or Preact
(`render(<Game/>, host)`). They must clean up everything they create.

## Developer tools

```bash
npm run dev                                   # game at http://localhost:5173
npm run check:mod -- src/minigames/tonometry  # typecheck, report only your module
npm run check:boundaries                      # architecture guard
npm run verify                                # typecheck + boundaries + tests + build
node scripts/shot.cjs "?sandbox=minigame/tonometry" out.png   # screenshot one plugin in isolation
```

Sandbox URLs: `?sandbox=index`, `?sandbox=minigame/<id>[&case=<caseId>]`, `?sandbox=scene/<id>`,
`?sandbox=page/<name>` (pages are files in `src/app/sandbox/pages/`).
