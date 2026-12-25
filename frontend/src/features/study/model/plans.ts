/**
 * The ways to divide a study session into work and breaks (Strategy pattern, as data).
 *
 * Every plan links to where it comes from, and `evidence` says no more than that source does. No source
 * shows that one plan suits a subject better than another, so nothing here may claim it.
 */
import type { StudyPlanId } from '@/services/persistence';

export interface StudyPlan {
  id: StudyPlanId;
  name: string;
  /** The rhythm in a few words. */
  rhythm: string;
  /** When somebody would pick it. */
  goodFor: string;
  evidence: string;
  sources: ReadonlyArray<{ label: string; url: string }>;
  /** Null for work without an end, which counts up and has no breaks. */
  focusMinutes: number | null;
  breakMinutes: number;
  /** After every `longBreakEvery`-th round, the break is this long instead. */
  longBreakMinutes?: number;
  longBreakEvery?: number;
}

export const STUDY_PLANS: readonly StudyPlan[] = [
  {
    id: 'pomodoro',
    name: 'Pomodoro',
    rhythm: '25 min work, 5 break',
    goodFor: 'Getting started when you do not feel like it.',
    evidence:
      'In a study with 87 students, planned breaks like these went along with less fatigue and better focus than breaks taken at will. They got as much done, in less time.',
    sources: [
      { label: 'The study', url: 'https://doi.org/10.1111/bjep.12593' },
      { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Pomodoro_Technique' },
    ],
    focusMinutes: 25,
    breakMinutes: 5,
    longBreakMinutes: 15,
    longBreakEvery: 4,
  },
  {
    id: 'deep-work',
    name: 'Deep work',
    rhythm: '90 min work, 20 break',
    goodFor: 'One hard thing that takes a while to get into.',
    evidence:
      'An idea from Cal Newport’s book: long stretches without distraction. The 90 minutes are a rule of thumb, not a finding.',
    sources: [{ label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Cal_Newport' }],
    focusMinutes: 90,
    breakMinutes: 20,
  },
  {
    id: 'on-and-off',
    name: 'On and off',
    rhythm: '50 min work, 10 break',
    goodFor: 'A long day with several sessions.',
    evidence:
      'Across 22 studies, breaks of up to 10 minutes left people a little fresher and less tired. They did not clearly improve results in demanding tasks.',
    sources: [{ label: 'The review', url: 'https://doi.org/10.1371/journal.pone.0272460' }],
    focusMinutes: 50,
    breakMinutes: 10,
  },
  {
    id: 'freestyle',
    name: 'Freestyle',
    rhythm: 'Counts up, no bell',
    goodFor: 'When you are in the flow and a bell would only disturb you.',
    evidence:
      'In a study with 94 students, those who took breaks when they wanted got as much done as those with a timer.',
    sources: [{ label: 'The study', url: 'https://doi.org/10.3390/bs15070861' }],
    focusMinutes: null,
    breakMinutes: 0,
  },
];

export function getPlan(id: StudyPlanId): StudyPlan {
  const plan = STUDY_PLANS.find((candidate) => candidate.id === id);
  if (!plan) throw new Error(`Unknown study plan: ${id}`);
  return plan;
}

/** In seconds. `round` counts from 1. */
export function breakSeconds(plan: StudyPlan, round: number): number {
  const isLong = plan.longBreakEvery !== undefined && round % plan.longBreakEvery === 0;
  return 60 * ((isLong ? plan.longBreakMinutes : undefined) ?? plan.breakMinutes);
}
