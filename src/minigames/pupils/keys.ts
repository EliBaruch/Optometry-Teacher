/** Keyboard bindings for the exam. */
export interface KeyActions {
  active(): boolean;
  aim(eye: 'OD' | 'OS'): void;
  swing(): void;
  toggleRoom(): void;
  toggleNear(): void;
  gaugeBy(dir: 1 | -1): void;
  /** Record the size at the gauge: presses the pinned step action, so a blocked one explains itself. */
  record(): void;
  otherEye(): void;
}

/** The key handler of the exam: give it to the shell's `onKeyDown` (the shell holds it back while its Record gate is open). */
export function keyHandler(a: KeyActions): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.defaultPrevented || !a.active() || e.ctrlKey || e.metaKey || e.altKey) return;
    const onCtl = !!(e.target as HTMLElement).closest('button, [role=slider]');
    const k = e.key;
    const take = () => e.preventDefault();
    if ((k === 'ArrowLeft' || k === 'ArrowUp') && !onCtl) { take(); a.aim('OD'); }
    else if ((k === 'ArrowRight' || k === 'ArrowDown') && !onCtl) { take(); a.aim('OS'); }
    else if (k === ' ' && !onCtl) { take(); a.swing(); }
    else if (k === 'b' || k === 'B') a.toggleRoom();
    else if (k === 'n' || k === 'N') a.toggleNear();
    else if (k === '+' || k === '=') a.gaugeBy(1);
    else if (k === '-' || k === '_') a.gaugeBy(-1);
    else if ((k === 'Enter' && !onCtl) || k === 'm' || k === 'M') { take(); a.record(); }
    else if (k === 'o' || k === 'O') a.otherEye();
  };
}

/** Bind the exam's keys on an element. Returns an unbind function. */
export function bindKeys(root: HTMLElement, a: KeyActions): () => void {
  const down = keyHandler(a);
  root.addEventListener('keydown', down);
  return () => root.removeEventListener('keydown', down);
}
