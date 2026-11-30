import type { Eye } from '@core';
import { guideTarget } from '@ui-kit';
import { Pathway } from './Pathway';
import { Picker } from './Picker';
import { FAMILY_SIDES, type Localisation, type Pattern } from './interpret';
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
  const fam = picks[eye]?.family;
  // A family with sides is not named until its side is: that row is then the control the step needs (the shell rings
  // it and scrolls it into view); before that, and for families without sides, the whole picker is.
  const sidesShown = !!fam && FAMILY_SIDES[fam].length > 0;
  return (
    <>
      <div class="vf-section" {...(sidesShown ? {} : guideTarget(`${eye}:pattern`))}>
        <h3>{t.patternOf(eye, t.eyeName[eye])}</h3>
        <Picker eye={eye} value={picks[eye]} onChange={onPick} sideTarget={sidesShown ? `${eye}:pattern` : undefined} />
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
