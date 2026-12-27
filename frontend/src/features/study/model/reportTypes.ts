import type { StudyPlanId } from '@/services/persistence';
import type { PartOfDay } from './insights';

export type HighlightCategory = 'strength' | 'pattern' | 'warning' | 'experiment';

export type DataSufficiency = 'sufficient' | 'limited' | 'insufficient';

export type ChartTone = 'accent' | 'studied' | 'warning' | 'danger';

export type DataQuality = 'empty' | 'sparse' | 'moderate' | 'rich';

export interface ResolvedModel {
  id: string;
  label: string;
  isFree: boolean;
  service?: string;
}

export interface ComparisonToPrevious {
  summary: string;
  improved: string[];
  worsening: string[];
  steady: string[];
}

export interface ReportHighlight {
  category: HighlightCategory;
  title: string;
  evidence: string;
  detail: string;
  action: string;
}

export interface BarChartItem {
  label: string;
  value: number;
  detail?: string;
  tone?: ChartTone;
}

export interface BarChart {
  kind: 'bar';
  title: string;
  subtitle?: string;
  unit?: string;
  items: BarChartItem[];
}

export interface StackedBarItem {
  label: string;
  primary: number;
  secondary: number;
}

export interface StackedBarChart {
  kind: 'stacked_bar';
  title: string;
  subtitle?: string;
  unit?: string;
  series: [string, string];
  items: StackedBarItem[];
}

export interface TrendPoint {
  label: string;
  value: number;
}

export interface TrendChart {
  kind: 'trend';
  title: string;
  subtitle?: string;
  unit?: string;
  points: TrendPoint[];
}

export interface ColumnsChart {
  kind: 'columns';
  title: string;
  subtitle?: string;
  headers: string[];
  rows: string[][];
}

export type ReportChart = BarChart | StackedBarChart | TrendChart | ColumnsChart;

export interface ClosingQuote {
  leadIn: string;
  quote: string;
  author: string;
}

export interface StudyReportPayload {
  title: string;
  dataSufficiency: DataSufficiency;
  dataNotice: string | null;
  profileOverview: string;
  comparisonToPrevious: ComparisonToPrevious | null;
  highlights: ReportHighlight[];
  charts: ReportChart[];
  closingQuote: ClosingQuote;
}

export interface StudyTotalsDigest {
  focusMinutes: number;
  breakMinutes: number;
  focusSharePct: number | null;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  sessionCount: number;
  bookedCount: number;
  keptCount: number;
  missedCount: number;
  partlyCount: number;
  followThroughPct: number | null;
  avgSessionMinutes: number;
  plannedVsActualRatio: number | null;
}

export interface SubjectDigest {
  name: string;
  booked: number;
  kept: number;
  missed: number;
  followThroughPct: number | null;
  focusMinutes: number;
  avgCompletionPct: number | null;
  goalReachPct: number | null;
}

export interface TimeOfDayBucket {
  part: PartOfDay;
  label: string;
  hours: string;
  focusMinutes: number;
  sessionCount: number;
  booked: number;
  kept: number;
  followThroughPct: number | null;
}

export interface HourBucket {
  hour: number;
  label: string;
  focusMinutes: number;
  sessionCount: number;
  booked: number;
  kept: number;
  followThroughPct: number | null;
}

export interface DayOfWeekBucket {
  dayIndex: number;
  label: string;
  focusMinutes: number;
  sessionCount: number;
  booked: number;
  kept: number;
  followThroughPct: number | null;
}

export interface PlanDigest {
  plan: StudyPlanId;
  label: string;
  count: number;
  focusMinutes: number;
  keptPct: number | null;
  avgCompletionPct: number | null;
  breakAdherencePct: number | null;
}

export interface BreaksDigest {
  totalCount: number;
  totalMinutes: number;
  avgMinutes: number;
  plannedCount: number;
  midSessionCount: number;
  standaloneCount: number;
  onTargetPct: number | null;
  avgOverrunMinutes: number | null;
  breaksPerFocusHour: number | null;
}

export interface ReflectionGoalDigest {
  text: string;
  isReached: boolean | null;
  note: string;
}

export interface ReflectionEntry {
  date: string;
  subject: string;
  title: string;
  studiedMinutes: number;
  plannedMinutes: number | null;
  goals: ReflectionGoalDigest[];
}

export interface StudyAnalyticsDigest {
  totals: StudyTotalsDigest;
  subjects: SubjectDigest[];
  timeOfDay: TimeOfDayBucket[];
  hours: HourBucket[];
  bestHour: HourBucket | null;
  worstHour: HourBucket | null;
  daysOfWeek: DayOfWeekBucket[];
  plans: PlanDigest[];
  breaks: BreaksDigest;
  reflections: ReflectionEntry[];
  dataQuality: DataQuality;
}

export interface PreviousReportSummary {
  id: string;
  createdAt: string;
  rangeLabel: string;
  fromDate: string | null;
  toDate: string | null;
  title: string;
  profileOverview: string;
  strengths: string[];
  warnings: string[];
  focusMinutes: number;
  followThroughPct: number | null;
}

export interface StudyReviewRequest {
  model: string;
  rangeLabel: string;
  fromDate: string | null;
  toDate: string | null;
  analytics: StudyAnalyticsDigest;
  previousReports: PreviousReportSummary[];
}

export interface StudyReviewResponse {
  resolvedModel: ResolvedModel;
  report: StudyReportPayload;
}

export interface StudyChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface StudyChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  model?: ResolvedModel;
}

export interface StudyChatRequest {
  model: string;
  report: StudyReportPayload;
  rangeLabel: string;
  analytics: StudyAnalyticsDigest;
  previousReports: PreviousReportSummary[];
  history: StudyChatTurn[];
  message: string;
}

export type StudyChatEvent =
  | { type: 'run.started'; model: ResolvedModel }
  | { type: 'message.delta'; text: string }
  | { type: 'run.completed'; text: string }
  | { type: 'run.failed'; error: { code: string; message: string } };

export interface StoredStudyReport {
  id: string;
  accountId: string | null;
  createdAt: string;
  rangeLabel: string;
  fromDate: string | null;
  toDate: string | null;
  requestedModel: string;
  resolvedModel: ResolvedModel;
  analytics: StudyAnalyticsDigest;
  report: StudyReportPayload;
  chat: StudyChatMessage[];
}
