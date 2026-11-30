import type { Eye } from '@core';
import { guideTarget } from '@ui-kit';
import { Pathway } from './Pathway';
import { Picker } from './Picker';
import type { Localisation, Pattern } from './interpret';
import { useVf } from './useVf';

export interface InterpretPaneProps {
  eye: Eye;
  picks: Record<Eye, Pattern | null>;
  loc: Localisation | null;
  practice: boolean;
  /** The patterns are named: the pathway (the last choice) comes in under the list. Before that the list has the panel to itself. */
  showPathway: boolean;
  onPick: (p: Pattern) => void;
  onLoc: (l: Localisation) => void;
}

/**
 * The interpretation controls: name the pattern of the eye on the instrument, then place the lesion on the pathway.
 * Both are step controls: the shell rings the one that is next and scrolls it into view, so the pathway (the last
 * choice) never waits below the fold.
 */
export function InterpretPane({ eye, picks, loc, practice, showPathway, onPick, onLoc }: InterpretPaneProps) {
  const t = useVf();
  return (
    <>
      <div class="vf-section" {...guideTarget(`${eye}:pattern`)}>
        <h3>{t.patternOf(eye, t.eyeName[eye])}</h3>
        <Picker eye={eye} value={picks[eye]} onChange={onPick} />
      </div>
      {showPathway && (
        <div class="vf-section vf-section--path" {...guideTarget('loc')}>
          <h3>{practice ? t.challenge : ''}{t.whereLesion}</h3>
          <Pathway value={loc} onChange={onLoc} />
        </div>
      )}
    </>
  );
}
