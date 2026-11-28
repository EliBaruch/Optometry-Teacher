import { describe, expect, it } from 'vitest';
import { abandonRun, advanceRun, beginRun, buildFindings, createServices, nullLearning, type ClinicalCase, type GameEvents, type GameServices, type ModeModule } from '@core';
import ranks from './index';
import { buildEnv, startEngine, type Moment } from './engine';
import { ACHIEVEMENT_BY_ID } from './model/achievements';
import { ranksSlot } from './model/state';
import { xpAtLevel } from './model/ladder';
import { score } from './model/fixtures';
import { xpForCase } from './model/xp';

function kase(id: string, diagnosis: string, p: Partial<ClinicalCase> = {}): ClinicalCase {
  return {
    id, difficulty: 2, tags: [], diagnosis, differentials: ['healthy-eyes'], urgency: 'routine',
    patient: { name: 'Pat', age: 50, sex: 'X', avatar: { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#345' } },
    chiefComplaint: '', history: [], findings: buildFindings(50), essentialTests: [], helpfulTests: [],
    management: '', teachingPoints: [], ...p,
  };
}

function setup() {
  const services = createServices();
  services.registries.diagnoses.register({ id: 'poag', name: 'Primary open-angle glaucoma', category: 'glaucoma', summary: '', keyFindings: [], typicalUrgency: 'routine', pearls: [], rarity: 'common' });
  services.registries.diagnoses.register({ id: 'crao', name: 'CRAO', category: 'retina', summary: '', keyFindings: [], typicalUrgency: 'emergency', pearls: [], rarity: 'rare' });
  services.registries.cases.register(kase('c-poag', 'poag'));
  services.registries.cases.register(kase('c-crao', 'crao', { urgency: 'emergency', emergency: { timeLimitSec: 120 }, difficulty: 4 }));
  return services;
}

/** XP of a repeat-free, bonus-free case in the 'c-poag' fixtures (difficulty 2, not an emergency). */
const xpOf = (sc: ReturnType<typeof score>) => xpForCase(sc, { difficulty: 2, emergency: false, firstCorrect: false, review: false }).total;

function record(services: GameServices) {
  const seen: { [K in keyof GameEvents]?: GameEvents[K][] } = {};
  services.bus.onAny((e, p) => {
    ((seen as Record<string, unknown[]>)[e] ??= []).push(p);
  });
  return seen;
}

describe('ranks system', () => {
  it('declares a clinic-themed identity', () => {
    expect(ranks.id).toBe('ranks');
    expect(ranks.name).toBe('Career');
    expect(ranks.drive).toBe('pride');
  });

  it('registers its scene, hub tile and HUD widgets once (idempotent install)', () => {
    const s = setup();
    const a = ranks.install(s);
    const b = ranks.install(s);
    expect(b).toBe(a);
    expect(s.registries.scenes.has('career')).toBe(true);
    expect(s.registries.hub.get('career')?.sceneId).toBe('career');
    const slots = s.registries.hud.all().map((w) => w.slot).sort();
    expect(slots).toEqual(['hub-sidebar', 'profile', 'results-extra', 'topbar-left']);
    s.bus.emit('case:completed', { caseId: 'c-poag', modeId: 'shift', score: score() });
    expect(ranksSlot(s).get().cases).toBe(1); // handled once, not twice
    a();
  });

  it('awards XP, announces it, and unlocks trophies on a case', () => {
    const s = setup();
    const ev = record(s);
    const off = ranks.install(s);
    s.bus.emit('diagnosis:submitted', { caseId: 'c-poag', diagnosisId: 'poag', correct: true, urgency: 'routine', urgencyCorrect: true, confidence: 'certain' });
    s.bus.emit('case:completed', { caseId: 'c-poag', modeId: 'shift', score: score({ grade: 'S', perfect: true }) });
    const st = ranksSlot(s).get();
    expect(st.xp).toBeGreaterThan(200);
    expect(st.lastGain?.lines.some((l) => l.id === 'calibrated')).toBe(true);
    expect(ev['reward:granted']?.some((r) => r.source === 'ranks' && r.value === `+${st.xp} XP`)).toBe(true);
    const ids = ev['achievement:unlocked']!.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['first-light', 'gold-standard', 'flawless']));
    expect(st.unseen).toEqual(expect.arrayContaining(ids));
    expect(s.registries.hub.get('career')!.badge!(s)).toBe(`${st.unseen.length} NEW`);
    off();
  });

  it('emits rank:changed and stages a ceremony on promotion', () => {
    const s = setup();
    const ev = record(s);
    const moments: Moment[] = [];
    const eng = startEngine(s, { present: (m) => moments.push(m) });
    s.bus.emit('xp:grant', { amount: xpAtLevel(3) + 1, reason: 'Gift' });
    expect(ev['rank:changed']).toEqual([{ level: 4, title: 'Intern I' }]);
    const rank = moments.find((m) => m.kind === 'rank');
    expect(rank && rank.kind === 'rank' && rank.newRank).toBe(true);
    expect(moments.some((m) => m.kind === 'trophy' && m.def.id === 'rank-intern')).toBe(true);
    eng.stop();
  });

  it('a tier inside the same rank is a light moment, not a promotion', () => {
    const s = setup();
    const ev = record(s);
    const moments: Moment[] = [];
    const eng = startEngine(s, { present: (m) => moments.push(m) });
    s.bus.emit('xp:grant', { amount: xpAtLevel(1), reason: 'Gift' });
    expect(ev['rank:changed']).toEqual([{ level: 2, title: 'Student II' }]);
    const m = moments.find((x) => x.kind === 'rank');
    expect(m && m.kind === 'rank' && m.newRank).toBe(false);
    expect(ev['reward:granted']?.some((r) => r.label === 'Career level' && r.rarity === 'rare')).toBe(true);
    // No level change: no moment, no event.
    moments.length = 0;
    s.bus.emit('xp:grant', { amount: 1, reason: 'Gift' });
    expect(moments).toEqual([]);
    expect(ev['rank:changed']).toHaveLength(1);
    eng.stop();
  });

  it('emergency triage, comeback and pending grants', () => {
    const s = setup();
    const off = ranks.install(s);
    s.bus.emit('case:completed', { caseId: 'c-crao', modeId: 'code-red', score: score({ correctDiagnosisId: 'crao', chosenDiagnosisId: 'poag', diagnosisCorrect: false, grade: 'D' }) });
    expect(ranksSlot(s).get().dx['crao']?.missed).toBe(1);
    s.bus.emit('case:completed', { caseId: 'c-crao', modeId: 'code-red', score: score({ correctDiagnosisId: 'crao', chosenDiagnosisId: 'crao' }) });
    const st = ranksSlot(s).get();
    expect(st.comebacks).toBe(1);
    expect(st.triaged).toContain('crao');
    expect(st.achievements['sight-saver']).toBeDefined();
    expect(st.achievements['crao-triage']).toBeDefined();
    expect(st.achievements['on-call-ready']).toBeDefined();
    expect(st.lastGain?.lines.some((l) => l.id === 'triage')).toBe(true);
    off();
  });

  it('attaches xp:grant to the case on the results screen', () => {
    const s = setup();
    const off = ranks.install(s);
    const k = s.registries.cases.get('c-poag')!;
    s.session.start(k, 'shift');
    s.session.submit('poag', 'routine');
    const before = ranksSlot(s).get().lastGain!;
    s.bus.emit('xp:grant', { amount: 40, reason: 'Combo bonus' });
    const after = ranksSlot(s).get().lastGain!;
    expect(after.toXp - after.fromXp).toBe(before.toXp - before.fromXp + 40);
    expect(after.lines.at(-1)?.label).toBe('Combo bonus');
    off();
  });

  it('a grant that lands before the case handler is folded in afterwards', () => {
    const s = setup();
    const k = s.registries.cases.get('c-poag')!;
    // Another system grants XP from its own case:completed handler, registered before ours.
    s.bus.on('case:completed', () => s.bus.emit('xp:grant', { amount: 25, reason: 'Streak' }));
    const off = ranks.install(s);
    s.session.start(k, 'shift');
    s.session.submit('poag', 'routine');
    const g = ranksSlot(s).get().lastGain!;
    expect(g.lines.at(-1)).toEqual({ id: 'bonus', label: 'Streak', xp: 25 });
    expect(g.toXp - g.fromXp).toBe(g.lines.reduce((a, l) => a + l.xp, 0));
    off();
  });

  it('tests, practice and runs feed technique trophies; auto-run does not', () => {
    const s = setup();
    const off = ranks.install(s);
    s.bus.emit('test:completed', { caseId: 'c-poag', result: { testId: 'tonometry', accuracy: 1, timeMs: 1, findings: [], autoRun: true } });
    expect(ranksSlot(s).get().tests.tonometry).toBeUndefined();
    s.bus.emit('practice:completed', { testId: 'tonometry', result: { testId: 'tonometry', accuracy: 1, timeMs: 1, findings: [], perfect: true } });
    expect(ranksSlot(s).get().achievements['technique-tonometry']).toBeDefined();
    s.bus.emit('mode:ended', { modeId: 'shift', casesCompleted: 3, totalScore: 100, finished: true });
    expect(ranksSlot(s).get().achievements['full-shift']).toBeDefined();
    off();
  });

  it('run trophies need a run seen through to its end: an abandoned run earns none', () => {
    const s = setup();
    const off = ranks.install(s);
    // Walked out after three correct patients (abandonRun emits finished: false).
    s.bus.emit('mode:ended', { modeId: 'shift', casesCompleted: 3, totalScore: 3000, finished: false });
    // An emitter that does not say (older code): not known to be finished, so no trophy either.
    s.bus.emit('mode:ended', { modeId: 'daily', casesCompleted: 3, totalScore: 3000 });
    s.bus.emit('mode:ended', { modeId: 'code-red', casesCompleted: 2, totalScore: 2000, finished: false });
    let st = ranksSlot(s).get();
    expect(st.runs).toEqual({});
    expect(st.achievements['full-shift']).toBeUndefined();
    expect(st.achievements['daily-rounds']).toBeUndefined();
    expect(st.achievements['code-red-veteran']).toBeUndefined();
    // A finished run with no correct call still earns nothing; a finished run with one does.
    s.bus.emit('mode:ended', { modeId: 'shift', casesCompleted: 0, totalScore: 0, finished: true });
    expect(ranksSlot(s).get().achievements['full-shift']).toBeUndefined();
    s.bus.emit('mode:ended', { modeId: 'shift', casesCompleted: 1, totalScore: 900, finished: true });
    st = ranksSlot(s).get();
    expect(st.runs).toEqual({ shift: 1 });
    expect(st.achievements['full-shift']).toBeDefined();
    off();
  });

  it('through the real run flow: leaving a shift early gives no "End of Shift", finishing it does', () => {
    const s = setup();
    const shift: ModeModule = {
      id: 'shift', title: 'Clinic Shift', tagline: '', icon: '', accent: '', order: 1, rules: { length: 2 },
      pickNext: (svc, run) => svc.registries.cases.all().find((c) => !run.completed.includes(c.id) && !run.failed.includes(c.id)) ?? null,
    };
    s.registries.modes.register(shift);
    const off = ranks.install(s);
    const playOne = () => {
      const sess = s.session.state.get()!;
      const k = s.registries.cases.get(sess.caseId)!;
      s.run.report(k.id, s.session.submit(k.diagnosis, k.urgency));
    };
    beginRun(s, 'shift');
    playOne();
    abandonRun(s);
    expect(ranksSlot(s).get().achievements['full-shift']).toBeUndefined();
    beginRun(s, 'shift');
    playOne();
    advanceRun(s);
    playOne();
    advanceRun(s); // no patient left: the run ends naturally
    expect(ranksSlot(s).get().achievements['full-shift']).toBeDefined();
    off();
  });

  it('pays "Spaced review" only when the diagnosis was actually due when the case started', () => {
    const s = setup();
    let due: string[] = [];
    s.learning = { ...nullLearning, due: () => due };
    const off = ranks.install(s);
    const k = s.registries.cases.get('c-poag')!;
    const reviewLine = () => ranksSlot(s).get().lastGain!.lines.some((l) => l.id === 'review');
    // Second Opinion with nothing due: no bonus.
    s.session.start(k, 'review');
    s.session.submit('poag', 'routine');
    expect(reviewLine()).toBe(false);
    // Due when the case starts, and no longer due by the time it completes (the learning port has
    // recorded it by then): the bonus is still paid, because "due" is read at the start.
    due = ['poag'];
    s.session.clear();
    s.session.start(k, 'review');
    due = [];
    s.session.submit('poag', 'routine');
    expect(reviewLine()).toBe(true);
    // Due, but played outside Second Opinion: an ordinary case.
    due = ['poag'];
    s.session.clear();
    s.session.start(k, 'shift');
    s.session.submit('poag', 'routine');
    expect(reviewLine()).toBe(false);
    // Became due only AFTER the case started: not a spaced review.
    due = [];
    s.session.clear();
    s.session.start(k, 'review');
    due = ['poag'];
    s.session.submit('poag', 'routine');
    expect(reviewLine()).toBe(false);
    off();
  });

  it('a blind correct guess earns no mastery star, no first-diagnosis bonus and no trophy progress', () => {
    const s = setup();
    s.registries.cases.register(kase('c-poag-tests', 'poag', { essentialTests: ['tonometry'], history: [{ id: 'q', category: 'onset', q: '?', a: '.', relevance: 'key' }] }));
    const ev = record(s);
    const off = ranks.install(s);
    const k = s.registries.cases.get('c-poag-tests')!;
    s.session.start(k, 'shift');
    const guess = s.session.submit('poag', 'routine', 'certain');
    expect(guess.diagnosisCorrect).toBe(true);
    expect(guess.guessed).toBe(true);
    let st = ranksSlot(s).get();
    expect(st.dx['poag']).toMatchObject({ seen: 1, correct: 0, missed: 0, best: null, bestStars: 0 });
    expect(st.correct).toBe(0);
    expect(st.correctStreak).toBe(0);
    expect(st.triaged).toEqual([]);
    expect(st.certainCorrect).toBe(0);
    expect(st.achievements['first-light']).toBeUndefined();
    expect(st.lastGain!.lines.map((l) => l.id)).toEqual(['performance', 'difficulty']);
    expect(ev['reward:granted']!.some((r) => r.icon === 'star' && String(r.value).includes('★'))).toBe(false);
    // The same call backed by the essential test earns the star and the bonus.
    s.session.clear();
    s.session.start(k, 'shift');
    s.session.ask('q');
    s.session.recordTest({ testId: 'tonometry', accuracy: 0.9, timeMs: 1, findings: [] });
    s.session.submit('poag', 'routine', 'certain');
    st = ranksSlot(s).get();
    expect(st.dx['poag']).toMatchObject({ seen: 2, correct: 1, bestStars: 1 });
    expect(st.correct).toBe(1);
    expect(st.achievements['first-light']).toBeDefined();
    expect(st.lastGain!.lines.some((l) => l.id === 'first')).toBe(true);
    expect(ev['reward:granted']!.some((r) => String(r.value) === '★')).toBe(true);
    off();
  });

  it('replaying one case on the same day halves its XP each time; another day or another case pays in full', () => {
    let now = new Date(2026, 10, 28, 9).getTime();
    const s = createServices({ now: () => now });
    s.registries.diagnoses.register({ id: 'poag', name: 'POAG', category: 'glaucoma', summary: '', keyFindings: [], typicalUrgency: 'routine', pearls: [], rarity: 'common' });
    s.registries.cases.register(kase('c-poag', 'poag'));
    s.registries.cases.register(kase('c-poag-b', 'poag'));
    const ev = record(s);
    const off = ranks.install(s);
    const play = (caseId = 'c-poag') => {
      const before = ranksSlot(s).get().xp;
      s.bus.emit('case:completed', { caseId, modeId: 'single', score: score() });
      return ranksSlot(s).get().xp - before;
    };
    play(); // first ever: carries the one-off "New diagnosis" bonus
    now += 60_000;
    const full = xpOf(score());
    const second = play();
    expect(second).toBe(Math.round(full / 2));
    expect(play()).toBe(Math.round(full / 4));
    // The reward chip tells the truth about the reduced amount.
    expect(ev['reward:granted']!.filter((r) => r.label === 'Career XP').at(-1)!.value).toBe(`+${Math.round(full / 4)} XP`);
    const g = ranksSlot(s).get().lastGain!;
    expect(g.lines.at(-1)).toMatchObject({ id: 'repeat' });
    expect(g.lines.at(-1)!.xp).toBeLessThan(0);
    expect(g.lines.reduce((a, l) => a + l.xp, 0)).toBe(g.toXp - g.fromXp);
    // A different case of the same diagnosis pays in full...
    expect(play('c-poag-b')).toBe(full);
    // ...and so does the same case tomorrow: spaced repetition stays fully rewarded.
    now += 24 * 3600_000;
    expect(play()).toBe(full);
    // 25 replays in one evening earn about two full cases (a halving series), not 25.
    let farmed = 0;
    for (let i = 0; i < 25; i++) farmed += play('c-poag-b');
    expect(farmed).toBeLessThanOrEqual(2 * full + 3); // + rounding
    expect(farmed).toBeLessThan(25 * full * 0.1);
    off();
  });

  it('trophy totals count only diagnoses that have a patient', () => {
    const s = setup();
    // A glaucoma diagnosis nobody can meet yet: no case uses it.
    s.registries.diagnoses.register({ id: 'ocular-hypertension', name: 'OHT', category: 'glaucoma', summary: '', keyFindings: [], typicalUrgency: 'routine', pearls: [], rarity: 'common' });
    const off = ranks.install(s);
    const env = buildEnv(s, ranksSlot(s).get());
    expect(env.diagnoses.map((d) => d.id).sort()).toEqual(['crao', 'poag']);
    expect(ACHIEVEMENT_BY_ID.get('living-atlas')!.progress(ranksSlot(s).get(), env)).toEqual([0, 2]);
    s.bus.emit('case:completed', { caseId: 'c-poag', modeId: 'shift', score: score() });
    // POAG is the only glaucoma diagnosis with a patient: its crest is earned, not blocked for ever.
    expect(ranksSlot(s).get().achievements['crest-glaucoma']).toBeDefined();
    s.bus.emit('case:completed', { caseId: 'c-crao', modeId: 'shift', score: score({ correctDiagnosisId: 'crao', chosenDiagnosisId: 'crao' }) });
    expect(ranksSlot(s).get().achievements['living-atlas']).toBeDefined();
    off();
  });

  it('uninstall unsubscribes everything', () => {
    const s = setup();
    const off = ranks.install(s);
    off();
    s.bus.emit('case:completed', { caseId: 'c-poag', modeId: 'shift', score: score() });
    s.bus.emit('xp:grant', { amount: 100, reason: 'x' });
    expect(ranksSlot(s).get().xp).toBe(0);
    // reinstall works
    const again = ranks.install(s);
    s.bus.emit('xp:grant', { amount: 100, reason: 'x' });
    expect(ranksSlot(s).get().xp).toBe(100);
    again();
  });

  it('timeouts break streaks but never take XP', () => {
    const s = setup();
    const off = ranks.install(s);
    s.bus.emit('case:completed', { caseId: 'c-poag', modeId: 'shift', score: score() });
    const xp = ranksSlot(s).get().xp;
    s.bus.emit('case:failed', { caseId: 'c-poag', modeId: 'shift', reason: 'timeout' });
    expect(ranksSlot(s).get().correctStreak).toBe(0);
    expect(ranksSlot(s).get().xp).toBe(xp);
    off();
  });
});
