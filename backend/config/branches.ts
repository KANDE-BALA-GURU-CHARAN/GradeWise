import type {
  AssessmentScheme,
  BranchOption,
  GradingRuleConfig,
  SubjectDefinition,
} from '../types';

/**
 * Official B.Tech UG engineering programme list from VVITU UG programmes reference.
 * Configurable here so abbreviations and offerings can be updated without changing logic.
 */
export const OFFICIAL_BRANCHES: BranchOption[] = [
  {
    id: 'cse',
    name: 'Computer Science and Engineering',
    abbreviation: 'CSE',
    shortLabel: 'CSE',
    departmentNote: 'Core computing, algorithms, systems, and software engineering.',
    enabled: true,
  },
  {
    id: 'cse-aiml',
    name: 'CSE (Artificial Intelligence and Machine Learning)',
    abbreviation: 'CAI',
    shortLabel: 'CAI',
    departmentNote: 'Machine learning foundations, neural systems, and applied AI labs.',
    enabled: true,
  },
  {
    id: 'cse-aids',
    name: 'CSE (Artificial Intelligence and Data Science)',
    abbreviation: 'CAD',
    shortLabel: 'CAD',
    departmentNote: 'Statistical modeling, data engineering, and intelligent analytics.',
    enabled: true,
  },
  {
    id: 'cse-icbt',
    name: 'CSE (IoT and Cyber Security including Blockchain Technology)',
    abbreviation: 'CIC',
    shortLabel: 'CIC',
    departmentNote: 'Connected devices, network security, cryptography, and ledger systems.',
    enabled: true,
  },
  {
    id: 'ece',
    name: 'Electronics and Communication Engineering',
    abbreviation: 'ECE',
    shortLabel: 'ECE',
    departmentNote: 'VLSI, signal processing, embedded systems, and communication networks.',
    enabled: true,
  },
  {
    id: 'eee',
    name: 'Electrical and Electronics Engineering',
    abbreviation: 'EEE',
    shortLabel: 'EEE',
    departmentNote: 'Power systems, electrical machines, drives, and control engineering.',
    enabled: true,
  },
  {
    id: 'me',
    name: 'Mechanical Engineering',
    abbreviation: 'ME',
    shortLabel: 'ME',
    departmentNote: 'Thermodynamics, mechanics, manufacturing, and engineering design.',
    enabled: true,
  },
  {
    id: 'ce',
    name: 'Civil Engineering',
    abbreviation: 'CE',
    shortLabel: 'CE',
    departmentNote: 'Structural analysis, geotechnics, surveying, and sustainable infrastructure.',
    enabled: true,
  },
];

export const ASSESSMENT_SCHEMES: Record<string, AssessmentScheme> = {
  theory_standard: {
    id: 'theory_standard',
    name: 'Regular (CAT 1/2: 45→15, ABL: 30/30, SEM: 100→60 · scaled to 100%)',
    academicYear: '2026-27',
    hasLab: false,
    isIllustrative: false,
    totalWeightPercent: 120,
    components: [
      { key: 'cat1', label: 'CAT 1', maxMarks: 45, weightPercent: 15, enabled: true },
      { key: 'cat2', label: 'CAT 2', maxMarks: 45, weightPercent: 15, enabled: true },
      { key: 'abl', label: 'ABL', maxMarks: 30, weightPercent: 30, enabled: true },
      { key: 'lab', label: 'Lab', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'sem', label: 'SEM', maxMarks: 100, weightPercent: 60, enabled: true },
    ],
  },
  theory_integrated_lab: {
    id: 'theory_standard',
    name: 'Regular (CAT 1/2: 45→15, ABL: 30/30, SEM: 100→60 · scaled to 100%)',
    academicYear: '2026-27',
    hasLab: false,
    isIllustrative: false,
    totalWeightPercent: 120,
    components: [
      { key: 'cat1', label: 'CAT 1', maxMarks: 45, weightPercent: 15, enabled: true },
      { key: 'cat2', label: 'CAT 2', maxMarks: 45, weightPercent: 15, enabled: true },
      { key: 'abl', label: 'ABL', maxMarks: 30, weightPercent: 30, enabled: true },
      { key: 'lab', label: 'Lab', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'sem', label: 'SEM', maxMarks: 100, weightPercent: 60, enabled: true },
    ],
  },
  lab_only: {
    id: 'lab_only',
    name: 'Lab (Lab Internals: 40→40wt, SEM: 100→60wt)',
    academicYear: '2026-27',
    hasLab: true,
    isIllustrative: false,
    totalWeightPercent: 100,
    components: [
      { key: 'cat1', label: 'CAT 1', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'cat2', label: 'CAT 2', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'abl', label: 'ABL', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'lab', label: 'Lab Internals', maxMarks: 40, weightPercent: 40, enabled: true },
      { key: 'sem', label: 'SEM', maxMarks: 100, weightPercent: 60, enabled: true },
    ],
  },
  project_heavy: {
    id: 'theory_standard',
    name: 'Regular (CAT 1/2: 45→15, ABL: 30/30, SEM: 100→60 · scaled to 100%)',
    academicYear: '2026-27',
    hasLab: false,
    isIllustrative: false,
    totalWeightPercent: 120,
    components: [
      { key: 'cat1', label: 'CAT 1', maxMarks: 45, weightPercent: 15, enabled: true },
      { key: 'cat2', label: 'CAT 2', maxMarks: 45, weightPercent: 15, enabled: true },
      { key: 'abl', label: 'ABL', maxMarks: 30, weightPercent: 30, enabled: true },
      { key: 'lab', label: 'Lab', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'sem', label: 'SEM', maxMarks: 100, weightPercent: 60, enabled: true },
    ],
  },
  non_graded_audit: {
    id: 'non_graded_audit',
    name: 'Mandatory Non-Graded (Illustrative Pass/Fail)',
    academicYear: '2026-27',
    hasLab: false,
    isIllustrative: true,
    totalWeightPercent: 100,
    components: [
      { key: 'cat1', label: 'CAT 1', maxMarks: 45, weightPercent: 35, enabled: true },
      { key: 'cat2', label: 'CAT 2', maxMarks: 45, weightPercent: 35, enabled: true },
      { key: 'abl', label: 'ABL', maxMarks: 30, weightPercent: 30, enabled: true },
      { key: 'lab', label: 'Lab', maxMarks: 0, weightPercent: 0, enabled: false },
      { key: 'sem', label: 'SEM', maxMarks: 0, weightPercent: 0, enabled: false },
    ],
  },
};

export function getSchemeForCourseMode(mode: 'regular' | 'lab'): AssessmentScheme {
  if (mode === 'lab') return structuredClone(ASSESSMENT_SCHEMES.lab_only);
  return structuredClone(ASSESSMENT_SCHEMES.theory_standard);
}

export const DEFAULT_GRADING_RULE: GradingRuleConfig = {
  id: 'vvitu-aplus-scale',
  name: 'VVITU Estimator Scale (A+ = 10 to F = 0)',
  mode: 'absolute',
  academicYear: '2026-27',
  regulation: 'Student Estimator Scale',
  batch: '2024-28',
  branchId: 'all',
  semesterNumber: 'all',
  courseId: 'all',
  isConfirmedByUniversity: false,
  disclaimer:
    'Unofficial calculator estimate only — NOT official VVITU results. Highest grade is A+ (10); there is no O grade.',
  minCohortSize: 20,
  forceDistribution: false,
  retakePolicy: 'replace_previous',
  includeNonGradedInSgpa: false,
  includeFailedCreditsInDenominator: true,
  includeAbsentCreditsInDenominator: true,
  roundingDecimals: 2,
  passRules: {
    minInternalPercent: null,
    minSemPercent: 35,
    minTotalPercent: 30,
  },
  gradeBands: [
    { label: 'A+', gradePoint: 10, minPercent: 90, minZScore: 1.5, isPass: true },
    { label: 'A', gradePoint: 9, minPercent: 80, minZScore: 0.9, isPass: true },
    { label: 'B+', gradePoint: 8, minPercent: 70, minZScore: 0.3, isPass: true },
    { label: 'B', gradePoint: 7, minPercent: 60, minZScore: -0.3, isPass: true },
    { label: 'C+', gradePoint: 6, minPercent: 50, minZScore: -0.8, isPass: true },
    { label: 'C', gradePoint: 5, minPercent: 40, minZScore: -1.2, isPass: true },
    { label: 'D', gradePoint: 3, minPercent: 35, minZScore: -1.6, isPass: true },
    { label: 'E', gradePoint: 2, minPercent: 30, minZScore: -2.0, isPass: true },
    { label: 'F', gradePoint: 0, minPercent: 0, minZScore: -99, isPass: false },
  ],
  updatedAt: '2026-12-28T00:00:00.000Z',
};

export const ILLUSTRATIVE_RELATIVE_RULE: GradingRuleConfig = {
  ...DEFAULT_GRADING_RULE,
  id: 'vvitu-relative-bell-curve',
  name: 'Bell-Curve Relative Scale (A+ = 10 to F = 0)',
  mode: 'relative',
  isConfirmedByUniversity: false,
  disclaimer:
    'Unofficial calculator estimate using illustrative bell-curve cutoffs — NOT official VVITU results. Highest grade is A+ (10); there is no O grade.',
  minCohortSize: 20,
  forceDistribution: false,
};

/**
 * No pre-populated subjects. Students add their own course codes, subject names,
 * credits, and Regular / Lab exam types manually inside Overview.
 */
export const SUBJECT_CATALOG: SubjectDefinition[] = [];

export function getSubjectsForBranchSemester(
  branchId: string,
  semesterNumber: number,
  customSubjects: SubjectDefinition[] = [],
  semesterId?: string,
): SubjectDefinition[] {
  return customSubjects.filter((s) =>
    semesterId
      ? s.semesterId === semesterId
      : !s.semesterId && s.branchId === branchId && s.semesterNumber === semesterNumber,
  );
}

