# Lumen — working rules for Claude

Lumen is an optometry teaching game (TypeScript + Preact + Vite). Two editions are built from the
same code: English, and Hebrew (`VITE_LOCALE=he`; `?lang=he` / `?lang=en` switch at runtime).

## How the owner wants work done

* **Deploy agents for the work, each with the right model and effort.** For anything larger than a
  small edit, split the job into workstreams and hand each to a subagent. Always set the agent's
  `model` and `effort` explicitly, matched to the task: the strongest model at high effort for
  design-sensitive or cross-cutting logic (scoring, core, persistence) and for clinical/optical
  correctness; a strong model for clinical or Hebrew writing; a lighter model at medium effort for
  mechanical, well-specified edits. Never leave model and effort to the default.
* Give agents working in parallel disjoint file ownership, and verify their work yourself
  (`npm run verify` plus a browser play-through) before reporting it as done.
* **Every fix covers both editions** (English and Hebrew) unless the problem is in the Hebrew text itself.
* **Never title the player or the optometrist colleagues "Doctor", "Dr.", "Doc", "דוקטור" or "ד״ר".**
  Optometrists are not doctors. Patients may mention their own GP or eye doctor.
* **Look:** bright, modern "Clinic Glass" (see `docs/DESIGN_SYSTEM.md`). Never dark, night, rain,
  candle or serif motifs.
* No player-facing mention of sins or vices (see `docs/GAME_DESIGN.md`).
* Clinical content must be correct: "an optometrist must nod, not wince."
* **Units: metric / Israeli by default** (acuity 6/6, distances in m and cm) in both editions; US notation
  (20/20, feet) only through the Settings switch. Convert at display time with `src/core/units.ts`.

## Commands

```bash
npm run dev                # game at http://localhost:5173
npm run verify             # typecheck + module boundaries + tests + build (must pass before merging)
npm run check:mod -- src/minigames/tonometry   # typecheck, report only one module
npx vitest run <path>      # run one test file or folder
node scripts/shot.cjs "?sandbox=minigame/tonometry" out.png   # screenshot one plugin in isolation
```

`window.__lumen` (router, session, registries) is available in the running app for scripted play-tests.

* While several agents are editing the tree, run scripted in-game checks against a scratch build served
  with `vite preview` (`npx vite build --outDir <scratch>/dist`, then `npx vite preview --outDir <scratch>/dist --port <port>`):
  the dev server hot-reloads on every save and resets the game under the script.
* `npm run check:mod` can print a false "no type errors" when any file has a syntax error. Confirm with
  `npx tsc --noEmit -p tsconfig.json`.

## Where things are

Architecture and layer rules: `docs/ARCHITECTURE.md` (enforced by `npm run check:boundaries`).
Game design: `docs/GAME_DESIGN.md`. Hebrew writing rules: `docs/LOCALIZATION.md`.
Content: `src/content/cases/**` (English, with clinical data) and `src/content/he/cases/**`
(Hebrew text overlays by case id); diagnoses likewise.

## Shipping

`main` is production: the Vercel projects for both editions build it. Do not merge to `main`
until the work is finished and verified.
