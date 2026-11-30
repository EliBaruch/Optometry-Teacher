import type { Eye } from '@core';
import type { PointResult } from './patient';
import type { ExamScore, TechniqueScore } from './scoring';

/** What the player's probes found on one eye. */
export interface EyeWork {
  results: Map<string, PointResult>;
  catches: { trials: number; losses: number };
  stimuli: number;
}

export interface VfScores {
  technique: Record<Eye, TechniqueScore>;
  classify: Record<Eye, number>;
  exam: ExamScore;
}
