import { DEFAULT_UNITS, isUnitSystem, type UnitSystem } from './units';

export interface Settings {
  /** The player's own name; '' until they set one. The clinic never calls the player "Doctor". */
  playerName: string;
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  reducedMotion: boolean;
  /**
   * Units for visual acuity and distances: 'metric' (Snellen 6/x, metres; the default in both editions,
   * as in Israel) or 'us' (Snellen 20/x, feet). Read it with `unitsOf(settings)`; see core/units.ts.
   */
  units: UnitSystem;
  highContrast: boolean;
  /** Has the player finished onboarding? */
  onboarded: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  playerName: '',
  masterVolume: 0.8,
  sfxVolume: 0.9,
  musicVolume: 0.5,
  reducedMotion: false,
  units: DEFAULT_UNITS,
  highContrast: false,
  onboarded: false,
};

/**
 * Version of the `settings` save slice. v1 held `metricVA: boolean` (default false, i.e. 20/x).
 * v2 holds `units`; every v1 save starts on the metric default, whatever it held.
 */
export const SETTINGS_VERSION = 2;

/** An older settings record brought up to the current shape (see SETTINGS_VERSION). */
export function migrateSettings(old: unknown, _oldVersion: number): Settings {
  const rec = typeof old === 'object' && old !== null && !Array.isArray(old) ? (old as Record<string, unknown>) : {};
  const { metricVA: _legacy, ...rest } = rec;
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = rest[k];
    if (v !== undefined && typeof v === typeof def && (typeof v !== 'number' || Number.isFinite(v))) out[k] = v;
  }
  for (const [k, v] of Object.entries(rest)) if (!(k in out)) out[k] = v;
  out.units = isUnitSystem(rest.units) ? rest.units : DEFAULT_UNITS;
  return out as unknown as Settings;
}

/**
 * Older saves stored a placeholder title instead of a name ("Doctor", or its Hebrew
 * rendering). Those are not names: treat them as "no name yet".
 */
const LEGACY_PLACEHOLDER_NAMES = new Set(['doctor', 'דוקטור', 'dr', 'dr.', 'ד״ר']);

/** The player's chosen name, or '' when they have not set one (legacy placeholders count as unset). */
export function playerNameOf(raw: string | null | undefined): string {
  const name = (raw ?? '').trim();
  return LEGACY_PLACEHOLDER_NAMES.has(name.toLowerCase()) ? '' : name;
}
