/**
 * Hebrew content gate. A case, diagnosis or chart row with no Hebrew would otherwise fall back to English
 * silently in the Hebrew edition (src/app/discover.ts registers the English item, src/core/i18n.ts keeps
 * every missing field in English, src/scenes/exam/chartHe.ts passes unknown phrases through), so this file
 * requires, for every case and diagnosis that exists (data-driven, no pinned counts):
 *   - exactly one Hebrew overlay, keyed by the English id;
 *   - every player-facing text field the English item has, present and written in Hebrew;
 *   - every chart row each mini-game reports for the case, readable in Hebrew (no leftover English words
 *     beyond the clinical abbreviations and units Israeli clinicians write in Latin letters).
 *   npx vitest run tests/content-he.test.ts
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CaseText, ClinicalCase, Diagnosis, DiagnosisText, MiniGameModule } from '../src/core';
import { localizeFinding } from '../src/scenes/exam/chartHe';
import { APP_TEXT } from '../src/app/strings';

type Mod = { default?: unknown };
const items = <T>(glob: Record<string, Mod>) =>
  Object.entries(glob).flatMap(([file, m]) =>
    m.default === undefined ? [] : (Array.isArray(m.default) ? m.default : [m.default]).map((item) => ({ file, item: item as T })),
  );

const cases = items<ClinicalCase>(import.meta.glob(['../src/content/cases/**/*.ts', '!**/*.test.ts'], { eager: true }));
const diagnoses = items<Diagnosis>(import.meta.glob(['../src/content/diagnoses/**/*.ts', '!**/*.test.ts'], { eager: true }));
const caseText = items<CaseText>(import.meta.glob(['../src/content/he/cases/**/*.ts', '!**/*.test.ts'], { eager: true }));
const dxText = items<DiagnosisText>(import.meta.glob(['../src/content/he/diagnoses/**/*.ts', '!**/*.test.ts'], { eager: true }));
const minigames = items<MiniGameModule>(
  import.meta.glob(['../src/minigames/*/index.ts', '../src/minigames/*/index.tsx'], { eager: true }),
).filter(({ item }) => typeof item?.report === 'function');

const HEBREW = /[֐-׿]/;
const SIN_HE = /(חטא|חטאים|שבעת החטאים|גרגרנות|תאוותנות|חמדנות)/;

/** Collects every failure of a sweep so one run lists all the gaps, not just the first. */
function gaps() {
  const out: string[] = [];
  return {
    out,
    /** The field must exist and contain Hebrew letters. */
    he(where: string, v: unknown) {
      if (typeof v !== 'string' || !v.trim()) out.push(`${where}: missing`);
      else if (!HEBREW.test(v)) out.push(`${where}: not Hebrew: ${JSON.stringify(v)}`);
    },
    check(ok: boolean, msg: string) { if (!ok) out.push(msg); },
  };
}

describe('Hebrew diagnosis overlays', () => {
  const ids = new Set(diagnoses.map((d) => d.item.id));
  it('every diagnosis has exactly one overlay, and only known ids have one', () => {
    const have = dxText.map((t) => t.item.id);
    expect(have.filter((id) => !ids.has(id)), 'overlays for unknown diagnosis ids').toEqual([]);
    expect(have.filter((id, i) => have.indexOf(id) !== i), 'duplicate diagnosis overlays').toEqual([]);
    expect([...ids].filter((id) => !have.includes(id)).sort(), 'diagnoses with no Hebrew overlay').toEqual([]);
  });
  it('every text field is present and written in Hebrew', () => {
    const g = gaps();
    const byId = new Map(diagnoses.map((d) => [d.item.id, d.item]));
    for (const { file, item: t } of dxText) {
      const w = `${file}:${t.id}`;
      const en = byId.get(t.id);
      if (!en) continue;
      g.he(`${w} name`, t.name);
      g.he(`${w} summary`, t.summary);
      g.check(t.keyFindings?.length === en.keyFindings.length, `${w} keyFindings: ${t.keyFindings?.length} for ${en.keyFindings.length} English`);
      g.check(t.pearls?.length === en.pearls.length, `${w} pearls: ${t.pearls?.length} for ${en.pearls.length} English`);
      (t.keyFindings ?? []).forEach((s, i) => g.he(`${w} keyFindings[${i}]`, s));
      (t.pearls ?? []).forEach((s, i) => g.he(`${w} pearls[${i}]`, s));
      if (en.aka?.length) g.check(t.aka !== undefined, `${w} aka: missing (English has ${en.aka.length})`);
      g.check(!SIN_HE.test(JSON.stringify(t)), `${w} sin language`);
    }
    expect(g.out).toEqual([]);
  });
});

describe('Hebrew case overlays', () => {
  const ids = new Set(cases.map((c) => c.item.id));
  it('every case has exactly one overlay, and only known ids have one', () => {
    const have = caseText.map((t) => t.item.id);
    expect(have.filter((id) => !ids.has(id)), 'overlays for unknown case ids').toEqual([]);
    expect(have.filter((id, i) => have.indexOf(id) !== i), 'duplicate case overlays').toEqual([]);
    expect([...ids].filter((id) => !have.includes(id)).sort(), 'cases with no Hebrew overlay').toEqual([]);
  });
  it('every text field the English case has is present and written in Hebrew', () => {
    const g = gaps();
    const byId = new Map(cases.map((c) => [c.item.id, c.item]));
    for (const { file, item: t } of caseText) {
      const w = `${file}:${t.id}`;
      const en = byId.get(t.id);
      if (!en) continue;
      g.he(`${w} chiefComplaint`, t.chiefComplaint);
      if (en.triageNote) g.he(`${w} triageNote`, t.triageNote);
      g.he(`${w} management`, t.management);
      g.check(t.teachingPoints?.length === en.teachingPoints.length, `${w} teachingPoints: ${t.teachingPoints?.length} for ${en.teachingPoints.length} English`);
      (t.teachingPoints ?? []).forEach((s, i) => g.he(`${w} teachingPoints[${i}]`, s));
      if (en.redFlags?.length) {
        g.check(t.redFlags?.length === en.redFlags.length, `${w} redFlags: ${t.redFlags?.length ?? 'missing'} for ${en.redFlags.length} English`);
        (t.redFlags ?? []).forEach((s, i) => g.he(`${w} redFlags[${i}]`, s));
      }
      for (const h of en.history) {
        const r = t.history?.[h.id];
        if (!r) { g.check(false, `${w} history.${h.id}: missing`); continue; }
        g.he(`${w} history.${h.id}.q`, r.q);
        g.he(`${w} history.${h.id}.a`, r.a);
      }
      for (const k of Object.keys(t.history ?? {})) g.check(en.history.some((h) => h.id === k), `${w} history.${k}: no such English question`);
      for (const k of ['name', 'occupation', 'personality'] as const) if (en.patient[k]) g.he(`${w} patient.${k}`, t.patient?.[k]);
      g.check(!SIN_HE.test(JSON.stringify(t)), `${w} sin language`);
    }
    expect(g.out).toEqual([]);
  });
});

/**
 * Latin-letter words a Hebrew chart row may keep: the abbreviations and units Israeli optometrists write in
 * English (docs/LOCALIZATION.md §2), optotype letters and eponymous sign names have their own Hebrew.
 */
const LATIN_OK = new Set([
  'OD', 'OS', 'OU', 'RAPD', 'IOP', 'VA', 'logMAR', 'mmHg', 'D', 'DS', 'DC', 'C', 'A', 'V', 'NPC', 'TBUT', 'PD',
  'K1', 'K2', 'SE', 'SAFE', 'ISNT', 'GCA', 'CRAO', 'IOL', 'BCVA', 'CF', 'HM', 'LP', 'NLP', 'AC', 'MGD', 'CI',
  // "pl" (plano) in a written Rx, as src/core/va.ts formats it for both editions
  'pl',
  // positions of gaze in an H-pattern grading ("UL −2, L −3"), as the motility instrument writes them in Hebrew too
  'U', 'R', 'L', 'UR', 'UL', 'DR', 'DL',
]);
const strip = (s: string) => s.replace(/[⁦-⁩]/g, '');
const latinLeft = (s: string) => (strip(s).match(/[A-Za-z][A-Za-z0-9]*/g) ?? []).filter((w) => !LATIN_OK.has(w));

describe('Hebrew chart rows', () => {
  it('finds the mini-games', () => expect(minigames.length).toBeGreaterThan(0));
  it('every row every mini-game reports for every case reads in Hebrew', () => {
    const leaks = new Map<string, string[]>();
    for (const { item: mg } of minigames) {
      for (const { item: c } of cases) {
        for (const f of mg.report(c.findings, c.patient)) {
          const he = localizeFinding(f, 'he');
          for (const [part, en, out] of [['label', f.label, he.label], ['value', f.value, he.value]] as const) {
            const left = latinLeft(out);
            if (!left.length) continue;
            const k = `${mg.id} ${part} ${JSON.stringify(en)} -> ${JSON.stringify(strip(out))} [${left.join(' ')}]`;
            leaks.set(k, [...(leaks.get(k) ?? []), c.id]);
          }
        }
      }
    }
    expect([...leaks].map(([k, ids]) => `${k} (${ids.length} case${ids.length > 1 ? 's' : ''}, e.g. ${ids[0]})`).sort()).toEqual([]);
  });
  it('the allow-list check itself catches English', () => {
    expect(latinLeft(localizeFinding({ label: 'Made-up row', value: 'Some new finding' }, 'he').value)).toEqual(['Some', 'new', 'finding']);
    expect(latinLeft('⁦IOP 24 mmHg⁩ ב־OD')).toEqual([]);
  });
});

describe('Hebrew chart wording', () => {
  const v = (s: string) => strip(localizeFinding({ label: 'x', value: s }, 'he').value);
  it('uses the instruments’ own Hebrew for the newer findings', () => {
    expect(v('Tonic (slow, segmental)')).toBe('טונית (איטית, סגמנטלית)');
    expect(v('Light-near dissociation (poor to light, constricts to near)')).toBe('דיסוציאציה אור-קרוב (תגובה חלשה לאור, מתכווץ לקרוב)');
    expect(v('Distance > near: divergence excess pattern')).toBe('רחוק גדול מקרוב: דפוס של עודף התבדרות');
    expect(v('Distance > near: divergence insufficiency pattern')).toBe('רחוק גדול מקרוב: דפוס של אי־ספיקת התבדרות');
    expect(v('Near > distance: convergence insufficiency pattern')).toBe('קרוב גדול מרחוק: דפוס של אי־ספיקת התכנסות');
    expect(v('Anterior blepharitis, Chalazion')).toBe('בלפריטיס קדמית, כלזיון');
    expect(v('Hordeolum (stye)')).toBe('שעורה');
    expect(v('Paracentral scotoma — superonasal, 4° across')).toBe('סקוטומה פרה־מרכזית ברביע האפי העליון, ברוחב 4°');
    expect(v('Paracentral scotoma — temporal, 6° across')).toBe('סקוטומה פרה־מרכזית בצד הרקה, ברוחב 6°');
    expect(v('Grade 2 (narrow), shallow chamber')).toBe('דרגה 2 (צרה), לשכה רדודה');
    expect(v('Grade 1 (closure possible), shallow chamber')).toBe('דרגה 1 (סגירה אפשרית), לשכה רדודה');
    expect(v('Cells 3+, flare 2+, hypopyon')).toBe('תאים 3+, פלייר 2+, היפופיון');
    expect(v('Cup filled in by swelling')).toBe('הקעירה התמלאה מהנפיחות');
    // Acuity is shown in the player's units: metric by default, US notation by choice (src/core/units.ts).
    expect(v('20/20 (6/6) · improves from 20/32')).toBe('6/6 · משתפרת מ־6/9.5');
    expect(strip(localizeFinding({ label: 'x', value: '20/20 (6/6) · improves from 20/32' }, 'he', 'us').value)).toBe('20/20 · משתפרת מ־20/32');
  });
  it('keeps the standard terms', () => {
    expect(v('optic nerve head ischaemia (exclude giant cell arteritis) or branch artery occlusion')).toContain('דלקת עורקים של תאי ענק');
  });
  it('wraps numbers in isolates so an RTL row keeps "+0.5" and "+1" whole', () => {
    expect(localizeFinding({ label: 'AC cells / flare', value: 'Cells 0.5+, flare 1+' }, 'he').value).toBe('תאים ⁦0.5+⁩, פלייר ⁦1+⁩');
  });
});

describe('Hebrew number elements keep an explicit direction', () => {
  // The chart sets dir="rtl" on a Hebrew value that holds numbers ("תאים 0.5+, פלייר 1+"). A CSS `direction` on
  // .lm-num beats the HTML attribute, so the utility may only force LTR where no dir attribute was given.
  const css = readFileSync(resolve(__dirname, '../src/ui-kit/styles/base.css'), 'utf8');
  it('.lm-num forces LTR only when the element has no dir attribute', () => {
    const rules = [...css.matchAll(/([^{}]*\.lm-num[^{}]*)\{([^}]*)\}/g)].filter(([, , body]) => /\bdirection\s*:/.test(body!));
    expect(rules.length).toBeGreaterThan(0);
    for (const [, sel] of rules) for (const s of sel!.split(',')) if (s.includes('.lm-num')) expect(s.trim()).toMatch(/\.lm-num:not\(\[dir\]\)/);
  });
});

describe('Hebrew page shell', () => {
  it('the Hebrew build emits a Hebrew, right-to-left index.html', async () => {
    const { editionShell } = await import('../vite.config');
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
    const run = (locale: string | undefined) => {
      const hook = editionShell(locale).transformIndexHtml as (h: string) => string;
      return hook(html);
    };
    const he = run('he');
    expect(he).toMatch(/<html lang="he" dir="rtl">/);
    expect(he).toContain(`<title>${APP_TEXT.he.title}</title>`);
    expect(he).toContain(`<meta name="description" content="${APP_TEXT.he.description}"`);
    const en = run(undefined);
    expect(en).toMatch(/<html lang="en" dir="ltr">/);
    expect(en).toContain(`<title>${APP_TEXT.en.title}</title>`);
    expect(en).toContain(`<meta name="description" content="${APP_TEXT.en.description}"`);
    // the bright Clinic Glass page background (--lm-canvas), not the old dark night colour
    const canvas = readFileSync(resolve(__dirname, '../src/ui-kit/styles/tokens.css'), 'utf8').match(/--lm-canvas:\s*(#[0-9a-f]{3,8})/i)?.[1];
    expect(html).toContain(`<meta name="theme-color" content="${canvas}"`);
  });
});

describe('Hebrew chart isolates', () => {
  it('keeps sentence punctuation outside the number isolate', () => {
    expect(localizeFinding({ label: 'Colour plates', value: '10/10 (R-G 8/8, B-Y 2/2)' }, 'he').value)
      .toBe('⁦10/10⁩ (אדום־ירוק ⁦8/8⁩, כחול־צהוב ⁦2/2⁩)');
    expect(localizeFinding({ label: 'Cup:disc', value: '0.3, ISNT rim intact' }, 'he').value).toBe('⁦0.3⁩, טבעת העצב שומרת על כלל ⁦ISNT⁩');
  });
});
