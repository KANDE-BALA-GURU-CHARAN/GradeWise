export type GradingMode = 'absolute' | 'relative' | 'custom';

export type DataKind = 'actual' | 'estimate' | 'official' | 'synthetic';

export type WorkflowStage = 1 | 2 | 3 | 4 | 5;

export type CourseStatus = 'graded' | 'non_graded' | 'absent' | 'incomplete' | 'failed';

export type AssessmentKey = 'cat1' | 'cat2' | 'abl' | 'lab' | 'sem';

export interface AssessmentComponentConfig {
  key: AssessmentKey;
  label: string;
  maxMarks: number;
  weightPercent: number;
  enabled: boolean;
}

export interface AssessmentScheme {
  id: string;
  name: string;
  academicYear: string;
  components: AssessmentComponentConfig[];
  totalWeightPercent: number;
  hasLab: boolean;
  isIllustrative: boolean;
}

export interface GradeBand {
  label: string;
  gradePoint: number;
  minPercent: number; // used for absolute / custom mode
  minZScore: number;  // used for relative mode
  isPass: boolean;
}

export interface PassRules {
  minInternalPercent: number | null;
  minSemPercent: number | null;
  minTotalPercent: number;
}

export interface GradingRuleConfig {
  id: string;
  name: string;
  mode: GradingMode;
  academicYear: string;
  regulation: string;
  batch: string;
  branchId: string | 'all';
  semesterNumber: number | 'all';
  courseId: string | 'all';
  isConfirmedByUniversity: boolean;
  disclaimer: string;
  minCohortSize: number;
  forceDistribution: boolean;
  forcedPercentages?: Record<string, number>;
  retakePolicy: 'replace_previous' | 'latest_attempt' | 'average_attempts';
  includeNonGradedInSgpa: boolean;
  includeFailedCreditsInDenominator: boolean;
  includeAbsentCreditsInDenominator: boolean;
  roundingDecimals: number;
  passRules: PassRules;
  gradeBands: GradeBand[];
  updatedAt: string;
}

export type CourseMode = 'regular' | 'lab';

export interface SubjectDefinition {
  id: string;
  code: string;
  name: string;
  branchId: string;
  semesterNumber: number;
  credits: number;
  category: 'Core Theory' | 'Theory + Lab' | 'Laboratory' | 'Mandatory Non-Graded';
  isGraded: boolean;
  scheme: AssessmentScheme;
  isSyntheticCatalog: boolean;
  ownerUserId?: string;
  semesterId?: string;
}

export interface BranchOption {
  id: string;
  name: string;
  abbreviation: string;
  shortLabel: string;
  departmentNote: string;
  enabled: boolean;
}

export interface ComponentMarkEntry {
  value: number | null;
  kind: 'actual' | 'estimate';
}

export interface SubjectMarkRecord {
  subjectId: string;
  customCode?: string;
  customName?: string;
  customCredits?: number;
  courseMode?: CourseMode;
  marks: Partial<Record<AssessmentKey, ComponentMarkEntry>>;
  status: CourseStatus;
  attemptNumber: number;
  notes?: string;
}

export interface OfficialSubjectResult {
  subjectId: string;
  actualGrade: string | null;
  actualGradePoint: number | null;
  status: CourseStatus;
  attemptNumber: number;
  isOfficialEntry: boolean;
  enteredAt: string;
}

export interface StageSnapshot {
  id: string;
  stage: WorkflowStage;
  label: string;
  savedAt: string;
  ruleId: string;
  ruleMode: GradingMode;
  ruleConfirmed: boolean;
  entries: SubjectMarkRecord[];
  estimatedSgpa: number | null;
  subjectOutcomes: SubjectCalculation[];
  note?: string;
  isSynthetic: boolean;
}

export interface OfficialResultRecord {
  id: string;
  enteredAt: string;
  officialSgpa: number | null;
  computedSgpaFromPoints: number | null;
  subjects: OfficialSubjectResult[];
  correctionLog: Array<{
    correctedAt: string;
    reason: string;
    previousSgpa: number | null;
  }>;
  isSynthetic: boolean;
}

export interface SemesterRecord {
  id: string;
  branchId: string;
  semesterNumber: number;
  academicYear: string;
  regulation: string;
  batch: string;
  currentStage: WorkflowStage;
  draftEntries: SubjectMarkRecord[];
  snapshots: StageSnapshot[];
  officialResult: OfficialResultRecord | null;
  isSynthetic: boolean;
  updatedAt: string;
}

export interface SubjectCalculation {
  subjectId: string;
  code: string;
  name: string;
  credits: number;
  isGraded: boolean;
  schemeName: string;
  componentBreakdown: Array<{
    key: AssessmentKey;
    label: string;
    rawMarks: number | null;
    maxMarks: number;
    weightPercent: number;
    weightedContribution: number | null;
    kind: 'actual' | 'estimate' | 'missing';
  }>;
  internalWeightedPercent: number | null;
  semWeightedPercent: number | null;
  totalPercent: number | null;
  hasAnyEstimate: boolean;
  hasMissingComponents: boolean;
  missingComponents: AssessmentKey[];
  status: CourseStatus;
  passCheck: {
    passed: boolean;
    reasons: string[];
  };
  estimatedGrade: string | null;
  estimatedGradePoint: number | null;
  gradingSourceLabel: string;
  ruleDisclaimer: string;
  cohortStats: CohortStatsResult | null;
  isIncludedInSgpa: boolean;
}

export interface CohortDataset {
  id: string;
  subjectCode: string;
  subjectName: string;
  branchId: string;
  semesterNumber: number;
  academicYear: string;
  batch: string;
  schemeId: string;
  sampleSize: number;
  scores: number[]; // aggregated distribution scores — zero student identifiers
  isSynthetic: true;
  sourceLabel: string;
}

export interface CohortStatsResult {
  eligible: boolean;
  reason?: string;
  sampleSize: number;
  minRequired: number;
  mean: number | null;
  stdDev: number | null;
  median: number | null;
  zScore: number | null;
  percentileEstimate: number | null;
  isSynthetic: boolean;
  sourceLabel: string;
  histogram?: Array<{ bin: string; min: number; max: number; count: number; isStudentBin: boolean }>;
}

export interface TargetSemRequirement {
  subjectId: string;
  code: string;
  name: string;
  credits: number;
  semMaxMarks: number;
  semWeightPercent: number;
  currentInternalContribution: number;
  requiredTotalPercent: number;
  requiredSemMarks: number | null;
  requiredGradeLabel: string;
  requiredGradePoint: number;
  achievable: boolean;
  note: string;
}

export interface TargetSgpaResult {
  targetSgpa: number;
  achievable: boolean;
  maxPossibleSgpa: number | null;
  currentEstimatedSgpa: number | null;
  summary: string;
  requirements: TargetSemRequirement[];
}

export interface EstimateVsActualRow {
  subjectId: string;
  code: string;
  name: string;
  credits: number;
  isGraded: boolean;
  postExamTotalPercent: number | null;
  estimatedGrade: string | null;
  estimatedGradePoint: number | null;
  actualGrade: string | null;
  actualGradePoint: number | null;
  gradePointDelta: number | null; // actual - estimate
  classification: 'accurate' | 'estimated_higher' | 'estimated_lower' | 'missing_data' | 'non_graded';
}

export interface EstimateVsActualSummary {
  semesterId: string;
  semesterNumber: number;
  baselineStage: WorkflowStage;
  estimatedSgpa: number | null;
  actualSgpa: number | null;
  sgpaDelta: number | null; // actual - estimate
  rows: EstimateVsActualRow[];
  counts: {
    accurate: number;
    estimatedHigher: number;
    estimatedLower: number;
    missingData: number;
  };
  isSynthetic: boolean;
}

export interface SubjectPrediction {
  subjectId: string;
  code: string;
  name: string;
  credits: number;
  lowGrade: string | null;
  expectedGrade: string | null;
  highGrade: string | null;
  lowPoint: number | null;
  expectedPoint: number | null;
  highPoint: number | null;
  lowPercent: number | null;
  expectedPercent: number | null;
  highPercent: number | null;
  uncertaintyLabel: 'Low' | 'Moderate' | 'High' | 'Insufficient data';
  dataSource: 'python_predictor' | 'local_statistical_fallback' | 'fixed_assumed_cutoffs' | 'insufficient_data';
  cohortMessage: string;
  isSynthetic: boolean;
  assumptions: string[];
}

export interface StudentProfile {
  id: string;
  name: string;
  email: string;
  authProvider: 'vvitu_email' | 'google' | 'guest' | 'demo';
  hallTicketNo: string;
  program: string;
  branchId: string;
  section: string;
  presentSemester: number; // strictly controls which semesters show (1..presentSemester)
  joinedYear: string;
  expectedGradYear: string;
  batch: string;
  regulation: string;
  onboardingComplete: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: StudentProfile;
}
