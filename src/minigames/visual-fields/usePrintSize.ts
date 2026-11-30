import { useEffect, useState } from 'preact/hooks';

/** The size of an element, kept up to date (null until it has been measured). */
export function useBox(ref: { current: HTMLElement | null }): { w: number; h: number } {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((b) => (b.w === Math.round(r.width) && b.h === Math.round(r.height) ? b : { w: Math.round(r.width), h: Math.round(r.height) }));
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  return box;
}

/** Edge of the live plot beside the test console: smaller on a short stage or a phone, so the console fits under it. */
export function livePlotSize(stage: { w: number; h: number }): number {
  if (!stage.w) return 200;
  if (stage.w <= 720) return 128;
  return stage.h <= 660 ? 168 : 232;
}

/**
 * Edge of each of the two plots read side by side (interpretation and review): as large as the area allows,
 * after the paper margins (~48px across, ~104px down for the heading, the counters and the caption).
 */
export function readPlotSize(area: { w: number; h: number }, gap = 22, caption = 28): number {
  if (!area.w) return 160;
  const across = Math.floor((area.w - gap - 2 * 48) / 2);
  const down = Math.floor(area.h - 104 - caption);
  return Math.max(84, Math.min(330, across, down));
}
