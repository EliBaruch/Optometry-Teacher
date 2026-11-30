/**
 * Mini-game guidance: the one pattern every test uses to say what to do next, keep the control of
 * the current step on screen, explain a blocked action, gate Record and reopen the how-to.
 * Recipe: docs/DESIGN_SYSTEM.md, "Mini-game guidance".
 */
export { buildGuide, groupSteps, openSteps, eyeComplete, type Guide, type GuideEye, type GuideGroup, type GuideInput, type GuideStatus, type GuideStep, type GuideStepInput } from './model';
export { GUIDE_STRINGS, guideStrings, type GuideStrings } from './strings';
export { useHowTo, useRecordOnce, type HowTo, type RecordOnce, type RecordingContext } from './hooks';
export { GuideScroll, fitsInScroll, revealInScroll, type GuideScrollProps } from './GuideScroll';
export { GuideShell, GuideWhy, ReviewDone, guideDir, guideTarget, nextLine, type GuideAction, type GuideShellProps } from './GuideShell';
export { probeGuide, type GuideProbe } from './probe';
