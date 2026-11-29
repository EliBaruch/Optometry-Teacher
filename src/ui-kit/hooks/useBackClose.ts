import { useEffect } from 'preact/hooks';
import { useOptionalServices } from '../context';
import { useLatest } from './timing';

/**
 * Let an overlay answer the system Back gesture (browser / Android Back button). While `active`,
 * Back calls `onBack` (close the overlay) instead of going to the previous scene. For anything a
 * scene or system draws on top of the game that is NOT a ui-kit Modal: a full-screen theatre, a
 * ceremony, a popover (the host already closes the top-most open Modal by itself).
 *
 * Built on the core router's `intercept`: the overlay opened last is asked first, and the handler
 * is removed when `active` turns false or the component unmounts. A no-op outside a
 * <ServicesProvider> (isolated previews).
 */
export function useBackClose(active: boolean, onBack: () => void): void {
  const services = useOptionalServices();
  const cb = useLatest(onBack);
  useEffect(() => {
    if (!active || !services) return;
    return services.router.intercept((stage) => {
      if (stage !== 'overlay') return false;
      cb.current();
      return true;
    });
  }, [active, services]);
}
