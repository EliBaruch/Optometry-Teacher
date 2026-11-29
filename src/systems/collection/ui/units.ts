import { signal, unitsOf, type UnitSystem } from '@core';
import { useOptionalServices, useSignal } from '@ui-kit';

const NO_SETTINGS = signal<{ units?: unknown }>({});

/** The player's acuity notation and distance units (Settings); re-renders when it changes. Metric outside the game. */
export function useUnits(): UnitSystem {
  const services = useOptionalServices();
  return unitsOf(useSignal<{ units?: unknown }>(services?.settings ?? NO_SETTINGS));
}
