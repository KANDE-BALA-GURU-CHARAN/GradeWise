import type {
  AssessmentKey,
  BranchOption,
  CohortStatsResult,
  CourseMode,
  CourseStatus,
  EstimateVsActualSummary,
  GradingMode,
  GradingRuleConfig,
  OfficialResultRecord,
  StageSnapshot,
  StudentProfile,
  SubjectCalculation,
  SubjectDefinition,
  SubjectMarkRecord,
  SubjectPrediction,
  TargetSgpaResult,
  WorkflowStage,
} from '../../backend/types';

export type {
  AssessmentKey,
  BranchOption,
  CohortStatsResult,
  CourseMode,
  CourseStatus,
  EstimateVsActualSummary,
  GradingMode,
  GradingRuleConfig,
  OfficialResultRecord,
  StageSnapshot,
  StudentProfile,
  SubjectCalculation,
  SubjectDefinition,
  SubjectMarkRecord,
  SubjectPrediction,
  TargetSgpaResult,
  WorkflowStage,
};

export interface EnrichedSemester {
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
  subjects: SubjectDefinition[];
  activeCalculation: {
    ruleId: string;
    ruleName: string;
    ruleMode: GradingMode;
    isConfirmedByUniversity: boolean;
    disclaimer: string;
    estimatedSgpa: number | null;
    subjectOutcomes: SubjectCalculation[];
  };
  comparison: EstimateVsActualSummary | null;
}

export interface CgpaSummary {
  officialCgpa: number | null;
  completedSemesters: number;
  totalCreditsCounted: number;
}

export interface PredictionPayload {
  engine: 'python_predictor' | 'local_statistical_fallback';
  engineLabel: string;
  ruleDisclaimer: string;
  predictions: SubjectPrediction[];
  isSynthetic: boolean;
}

export type ScreenId =
  | 'overview'
  | 'target'
  | 'analyzer'
  | 'predictor'
  | 'comparison'
  | 'rules';

export interface TargetSubjectDraft {
  subjectId: string;
  code: string;
  name: string;
  credits: number;
  gradeLabel: string;
  gradePoint: number;
  roughScorePercent: number;
}

export interface TargetPlanState {
  semesterId: string;
  targetSgpa: number;
  subjects: TargetSubjectDraft[];
}

export type ImportMode = 'marks' | 'official' | 'both';

export interface ScannedMarks {
  cat1: number | null;
  cat2: number | null;
  abl: number | null;
  lab: number | null;
  sem: number | null;
}

export interface ScannedSubjectItem {
  code: string;
  name: string;
  credits: number;
  courseMode: CourseMode;
  marks: ScannedMarks;
  actualGrade: string | null;
  actualGradePoint: number | null;
  status: CourseStatus;
}

export interface ScannedStudentMeta {
  name: string | null;
  hallTicketNo: string | null;
  branch: string | null;
  semesterNumber: number | null;
  sgpa: number | null;
}

export interface ScannedResultPayload {
  sourceSummary: string;
  student: ScannedStudentMeta;
  subjects: ScannedSubjectItem[];
  warnings: string[];
}

