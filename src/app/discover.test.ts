import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServices, memoryStorage, type Locale } from '@core';
import { discoverPlugins, onlyScenes } from './discover';

/*
 * Boot loads in two steps (see main.tsx): the title scene alone, to paint the first screen, then
 * everything else. The two steps must add up to exactly one full discovery, with nothing loaded twice.
 */
describe('discoverPlugins in two steps', () => {
  const uninstalls: (() => void)[] = [];
  afterEach(() => {
    uninstalls.splice(0).forEach((u) => u());
    vi.restoreAllMocks();
  });
  const services = (locale: Locale = 'en') => createServices({ storage: memoryStorage(), locale });

  it('the first step loads only the scenes asked for: no content, mini-games, modes or systems', async () => {
    const s = services();
    const first = await discoverPlugins(s, { filter: onlyScenes(['scenes/title']) });
    uninstalls.push(first.uninstall);
    expect([...first.loaded]).toEqual(['scenes/title']);
    expect(s.registries.scenes.all().map((x) => x.id)).toEqual(['title']);
    expect(first.report).toMatchObject({ cases: 0, diagnoses: 0, minigames: 0, modes: 0, systems: 0, scenes: 1 });
  });

  it('the second step loads the remainder once, and together they match a single full discovery', async () => {
    const warn = vi.spyOn(console, 'warn');
    const full = services();
    const all = await discoverPlugins(full);
    uninstalls.push(all.uninstall);

    const s = services();
    const first = await discoverPlugins(s, { filter: onlyScenes(['scenes/title']) });
    const register = vi.spyOn(s.registries.scenes, 'register');
    const rest = await discoverPlugins(s, { skip: first.loaded });
    uninstalls.push(first.uninstall, rest.uninstall);

    expect(register.mock.calls.map(([scene]) => scene.id)).not.toContain('title');
    expect(warn.mock.calls.some((c) => String(c[0]).includes('duplicate'))).toBe(false);
    expect(rest.report).toEqual(all.report);
    expect(rest.report.cases).toBeGreaterThan(0);
    expect(rest.report.diagnoses).toBeGreaterThan(0);
    expect(rest.report.minigames).toBeGreaterThan(0);
    expect(rest.report.modes).toBeGreaterThan(0);
    expect(rest.report.systems).toBeGreaterThan(0);
    expect(new Set(s.registries.scenes.all().map((x) => x.id))).toEqual(new Set(full.registries.scenes.all().map((x) => x.id)));
    expect([...rest.loaded].sort()).toEqual([...all.loaded].sort());
    // A third call with everything skipped loads and registers nothing.
    const none = vi.spyOn(s.registries.cases, 'register');
    const again = await discoverPlugins(s, { skip: rest.loaded });
    uninstalls.push(again.uninstall);
    expect(none).not.toHaveBeenCalled();
  }, 60_000);

  it('in the Hebrew edition every case and diagnosis is registered already in Hebrew, never in English first', async () => {
    const s = services('he');
    const hebrew = /[֐-׿]/;
    const seen: string[] = [];
    const cases = s.registries.cases;
    const register = cases.register.bind(cases);
    vi.spyOn(cases, 'register').mockImplementation((c) => {
      if (!hebrew.test(c.chiefComplaint)) seen.push(c.id);
      register(c);
    });
    const first = await discoverPlugins(s, { filter: onlyScenes(['scenes/title']) });
    const rest = await discoverPlugins(s, { skip: first.loaded });
    uninstalls.push(first.uninstall, rest.uninstall);
    expect(rest.report.cases).toBeGreaterThan(0);
    expect(seen).toEqual([]);
    expect(s.registries.diagnoses.all().every((d) => hebrew.test(d.name))).toBe(true);
  }, 60_000);
});
