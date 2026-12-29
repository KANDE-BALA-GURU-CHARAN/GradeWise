import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GRADING_RULE,
  ILLUSTRATIVE_RELATIVE_RULE,
  ASSESSMENT_SCHEMES,
  SUBJECT_CATALOG,
  getSubjectsForBranchSemester,
} from './config/branches.js';
import {
  calculateCgpa,
  calculateSemesterFromMarks,
  calculateSgpa,
  calculateSubject,
  clampMark,
  compareEstimateVsActual,
  evaluateCohortStats,
  simulateTargetSgpa,
} from './gradingEngine.js';
import type { CohortDataset, SemesterRecord, SubjectDefinition } from './types';

const theorySubj: SubjectDefinition = {
  id: 'cse-s5-t1',
  code: 'CS501',
  name: 'Algorithms',
  branchId: 'cse',
  semesterNumber: 5,
  credits: 4,
  category: 'Core Theory',
  isGraded: true,
  scheme: structuredClone(ASSESSMENT_SCHEMES.theory_standard),
  isSyntheticCatalog: true,
};

const labSubj: SubjectDefinition = {
  id: 'cse-s5-l1',
  code: 'CS506L',
  name: 'Systems Lab',
  branchId: 'cse',
  semesterNumber: 5,
  credits: 2,
  category: 'Laboratory',
  isGraded: true,
  scheme: structuredClone(ASSESSMENT_SCHEMES.lab_only),
  isSyntheticCatalog: true,
};

const auditSubj: SubjectDefinition = {
  id: 'cse-s5-m1',
  code: 'MC501',
  name: 'Ethics',
  branchId: 'cse',
  semesterNumber: 5,
  credits: 0,
  category: 'Mandatory Non-Graded',
  isGraded: false,
  scheme: structuredClone(ASSESSMENT_SCHEMES.non_graded_audit),
  isSyntheticCatalog: true,
};

const ctx = {
  branchId: 'cse',
  semesterNumber: 5,
  academicYear: '2026-27',
  batch: '2024-28',
};

test('clampMark caps out-of-range marks to maxMarks and rejects negatives', () => {
  assert.equal(clampMark(60, 45), 45);
  assert.equal(clampMark(-5, 45), 0);
  assert.equal(clampMark(32.5, 45), 32.5);
  assert.equal(clampMark(Number.NaN, 45), 0);
});

test('calculateSubject uses exact Regular weights (CAT1/2: 45->15, ABL: 30/30 raw, SEM: 100->60, scaled to 100%) and A+(10)..F(0) scale with no O', () => {
  // CAT1: 45/45 (15), CAT2: 45/45 (15), ABL: 30/30 (30), SEM: 90/100 (54) => 114/120 = 95% -> A+ (10)
  const top = calculateSubject(
    theorySubj,
    {
      subjectId: theorySubj.id,
      courseMode: 'regular',
      status: 'graded',
      attemptNumber: 1,
      marks: {
        cat1: { value: 45, kind: 'actual' },
        cat2: { value: 45, kind: 'actual' },
        abl: { value: 30, kind: 'actual' },
        sem: { value: 90, kind: 'estimate' },
      },
    },
    DEFAULT_GRADING_RULE,
    null,
    ctx,
  );
  assert.equal(top.totalPercent, 95);
  assert.equal(top.estimatedGrade, 'A+');
  assert.equal(top.estimatedGradePoint, 10);

  // CAT1: 36/45 (12), CAT2: 36/45 (12), ABL: 24/30 (24), SEM: 80/100 (48) => 96/120 = 80% -> A (9)
  const aGrade = calculateSubject(
    theorySubj,
    {
      subjectId: theorySubj.id,
      courseMode: 'regular',
      status: 'graded',
      attemptNumber: 1,
      marks: {
        cat1: { value: 36, kind: 'actual' },
        cat2: { value: 36, kind: 'actual' },
        abl: { value: 24, kind: 'actual' },
        sem: { value: 80, kind: 'estimate' },
      },
    },
    DEFAULT_GRADING_RULE,
    null,
    ctx,
  );
  assert.equal(aGrade.totalPercent, 80);
  assert.equal(aGrade.estimatedGrade, 'A');
  assert.equal(aGrade.estimatedGradePoint, 9);
});

test('calculateSubject supports strictly regular (15+15+30+60=120 scaled to 100%) and lab (40+60=100) with no extra lab box', () => {
  const regRes = calculateSubject(
    theorySubj,
    {
      subjectId: theorySubj.id,
      courseMode: 'regular',
      status: 'graded',
      attemptNumber: 1,
      marks: {
        cat1: { value: 45, kind: 'actual' }, // 15
        cat2: { value: 45, kind: 'actual' }, // 15
        abl: { value: 30, kind: 'actual' },  // 30 (raw, no reduction)
        lab: { value: 30, kind: 'actual' },  // ignored on regular
        sem: { value: 100, kind: 'estimate' }, // 60
      },
    },
    DEFAULT_GRADING_RULE,
    null,
    ctx,
  );
  assert.equal(regRes.totalPercent, 100);
  assert.equal(regRes.estimatedGrade, 'A+');
  assert.equal(regRes.estimatedGradePoint, 10);
  assert.equal(regRes.componentBreakdown.length, 4);

  const labOnlyRes = calculateSubject(
    theorySubj,
    {
      subjectId: theorySubj.id,
      courseMode: 'lab',
      status: 'graded',
      attemptNumber: 1,
      marks: {
        lab: { value: 32, kind: 'actual' },  // 32/40 * 40 = 32
        sem: { value: 80, kind: 'estimate' }, // 80/100 * 60 = 48
      },
    },
    DEFAULT_GRADING_RULE,
    null,
    ctx,
  );
  assert.equal(labOnlyRes.componentBreakdown.length, 2);
  assert.equal(labOnlyRes.totalPercent, 80);
  assert.equal(labOnlyRes.estimatedGrade, 'A');
  assert.equal(labOnlyRes.estimatedGradePoint, 9);
});

test('calculateSubject enforces SEM minimum pass rule', () => {
  const res = calculateSubject(
    theorySubj,
    {
      subjectId: theorySubj.id,
      courseMode: 'regular',
      status: 'graded',
      attemptNumber: 1,
      marks: {
        cat1: { value: 45, kind: 'actual' },
        cat2: { value: 45, kind: 'actual' },
        abl: { value: 30, kind: 'actual' },
        sem: { value: 25, kind: 'actual' }, // below 35% SEM minimum
      },
    },
    DEFAULT_GRADING_RULE,
    null,
    ctx,
  );
  assert.equal(res.passCheck.passed, false);
  assert.equal(res.estimatedGrade, 'F');
  assert.equal(res.estimatedGradePoint, 0);
});

test('DEFAULT_GRADING_RULE excludes O grade and maps D=3, E=2, C=5, C+=6, B=7, B+=8, A=9, A+=10, F=0', () => {
  const labels = DEFAULT_GRADING_RULE.gradeBands.map((b) => b.label);
  assert.equal(labels.includes('O'), false);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'A+')?.gradePoint, 10);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'A')?.gradePoint, 9);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'B+')?.gradePoint, 8);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'B')?.gradePoint, 7);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'C+')?.gradePoint, 6);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'C')?.gradePoint, 5);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'D')?.gradePoint, 3);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'E')?.gradePoint, 2);
  assert.equal(DEFAULT_GRADING_RULE.gradeBands.find((b) => b.label === 'F')?.gradePoint, 0);
});

test('calculateSgpa handles credits, non-graded, absent, and incomplete rules', () => {
  const sgpa = calculateSgpa([
    { credits: 4, gradePoint: 9, included: true },
    { credits: 2, gradePoint: 8, included: true },
    { credits: 0, gradePoint: null, included: false },
    { credits: 3, gradePoint: 0, included: false },
  ]);
  assert.equal(sgpa, 8.67);
});

test('evaluateCohortStats suppresses small cohorts and computes z-score when sufficient', () => {
  const smallCohort: CohortDataset = {
    id: 'small',
    subjectCode: 'CS501',
    subjectName: 'Algorithms',
    branchId: 'cse',
    semesterNumber: 5,
    academicYear: '2026-27',
    batch: '2024-28',
    schemeId: theorySubj.scheme.id,
    sampleSize: 12,
    scores: [55, 60, 62, 65, 70, 72, 74, 75, 78, 80, 82, 85],
    isSynthetic: true,
    sourceLabel: 'Synthetic demo',
  };
  const suppressed = evaluateCohortStats(78, smallCohort, theorySubj, ILLUSTRATIVE_RELATIVE_RULE, 'cse', 5, '2026-27', '2024-28');
  assert.equal(suppressed.eligible, false);

  const scores = Array.from({ length: 25 }, (_, i) => 50 + i * 2);
  const okCohort: CohortDataset = { ...smallCohort, id: 'ok', sampleSize: scores.length, scores };
  const stats = evaluateCohortStats(90, okCohort, theorySubj, ILLUSTRATIVE_RELATIVE_RULE, 'cse', 5, '2026-27', '2024-28');
  assert.equal(stats.eligible, true);
  assert.equal(stats.mean, 74);
  assert.ok((stats.zScore ?? 0) > 1.0);
});

test('simulateTargetSgpa computes reachable SEM marks and flags impossible targets', () => {
  const entries = [
    {
      subjectId: theorySubj.id,
      courseMode: 'regular' as const,
      status: 'graded' as const,
      attemptNumber: 1,
      marks: {
        cat1: { value: 36, kind: 'actual' as const },
        cat2: { value: 36, kind: 'actual' as const },
        abl: { value: 24, kind: 'actual' as const },
        sem: { value: 70, kind: 'estimate' as const },
      },
    },
    {
      subjectId: labSubj.id,
      courseMode: 'lab' as const,
      status: 'graded' as const,
      attemptNumber: 1,
      marks: {
        lab: { value: 35, kind: 'actual' as const },
        sem: { value: 80, kind: 'estimate' as const },
      },
    },
    {
      subjectId: auditSubj.id,
      status: 'non_graded' as const,
      attemptNumber: 1,
      marks: { cat1: { value: 30, kind: 'actual' as const } },
    },
  ];
  const feasible = simulateTargetSgpa([theorySubj, labSubj, auditSubj], entries, DEFAULT_GRADING_RULE, 8.0, [], ctx);
  assert.equal(feasible.achievable, true);

  const lowInternal = [
    {
      subjectId: theorySubj.id,
      courseMode: 'regular' as const,
      status: 'graded' as const,
      attemptNumber: 1,
      marks: {
        cat1: { value: 5, kind: 'actual' as const },
        cat2: { value: 5, kind: 'actual' as const },
        abl: { value: 5, kind: 'actual' as const },
      },
    },
  ];
  const impossible = simulateTargetSgpa([theorySubj], lowInternal, DEFAULT_GRADING_RULE, 9.5, [], ctx);
  assert.equal(impossible.achievable, false);
});

test('calculateCgpa respects retake replacement policy', () => {
  const lookup = new Map([[theorySubj.id, theorySubj]]);
  const sem1: SemesterRecord = {
    id: 's1',
    branchId: 'cse',
    semesterNumber: 1,
    academicYear: '2025-26',
    regulation: 'DEMO',
    batch: '2024-28',
    currentStage: 5,
    draftEntries: [],
    snapshots: [],
    isSynthetic: true,
    updatedAt: '2026-01-01',
    officialResult: {
      id: 'r1',
      enteredAt: '2026-01-01',
      officialSgpa: 6,
      computedSgpaFromPoints: 6,
      isSynthetic: true,
      correctionLog: [],
      subjects: [
        { subjectId: theorySubj.id, actualGrade: 'C+', actualGradePoint: 6, status: 'graded', attemptNumber: 1, isOfficialEntry: true, enteredAt: '2026-01-01' },
      ],
    },
  };
  const sem2: SemesterRecord = {
    ...sem1,
    id: 's2',
    semesterNumber: 2,
    officialResult: {
      ...sem1.officialResult!,
      id: 'r2',
      officialSgpa: 10,
      computedSgpaFromPoints: 10,
      subjects: [
        { subjectId: theorySubj.id, actualGrade: 'A+', actualGradePoint: 10, status: 'graded', attemptNumber: 2, isOfficialEntry: true, enteredAt: '2026-06-01' },
      ],
    },
  };
  const cgpa = calculateCgpa([sem1, sem2], lookup, { ...DEFAULT_GRADING_RULE, retakePolicy: 'replace_previous' });
  assert.equal(cgpa.officialCgpa, 10);
});

test('compareEstimateVsActual classifies higher, lower, and accurate estimates', () => {
  const calc = calculateSemesterFromMarks(
    [theorySubj, labSubj],
    [
      {
        subjectId: theorySubj.id,
        courseMode: 'regular',
        status: 'graded',
        attemptNumber: 1,
        marks: { cat1: { value: 36, kind: 'actual' }, cat2: { value: 36, kind: 'actual' }, abl: { value: 24, kind: 'actual' }, sem: { value: 82, kind: 'estimate' } }, // 81.2 -> A (9)
      },
      {
        subjectId: labSubj.id,
        courseMode: 'lab',
        status: 'graded',
        attemptNumber: 1,
        marks: { lab: { value: 34, kind: 'actual' }, sem: { value: 82, kind: 'estimate' } }, // 83.2 -> A (9)
      },
    ],
    DEFAULT_GRADING_RULE,
    [],
    ctx,
  );
  const sem: SemesterRecord = {
    id: 's5',
    branchId: 'cse',
    semesterNumber: 5,
    academicYear: '2026-27',
    regulation: 'DEMO',
    batch: '2024-28',
    currentStage: 5,
    draftEntries: [],
    snapshots: [],
    officialResult: null,
    isSynthetic: true,
    updatedAt: '2026-12-01',
  };
  const baseline = {
    id: 'snap4',
    stage: 4 as const,
    label: 'Post-exam estimate',
    savedAt: '2026-12-01',
    ruleId: DEFAULT_GRADING_RULE.id,
    ruleMode: DEFAULT_GRADING_RULE.mode,
    ruleConfirmed: false,
    entries: [],
    estimatedSgpa: calc.estimatedSgpa,
    subjectOutcomes: calc.subjectOutcomes,
    isSynthetic: true,
  };
  const official = {
    id: 'off1',
    enteredAt: '2026-12-20',
    officialSgpa: 8.67,
    computedSgpaFromPoints: 8.67,
    correctionLog: [],
    isSynthetic: true,
    subjects: [
      { subjectId: theorySubj.id, actualGrade: 'B+', actualGradePoint: 8, status: 'graded' as const, attemptNumber: 1, isOfficialEntry: true, enteredAt: '2026-12-20' }, // est 9 -> estimated_higher
      { subjectId: labSubj.id, actualGrade: 'A+', actualGradePoint: 10, status: 'graded' as const, attemptNumber: 1, isOfficialEntry: true, enteredAt: '2026-12-20' }, // est 9 -> estimated_lower
    ],
  };
  const summary = compareEstimateVsActual(sem, baseline, official, [theorySubj, labSubj]);
  assert.equal(summary.counts.estimatedHigher, 1);
  assert.equal(summary.counts.estimatedLower, 1);
  assert.equal(summary.counts.accurate, 0);
});

test('No pre-populated subjects: semesters start completely empty until student adds manually', () => {
  assert.equal(SUBJECT_CATALOG.length, 0);
  for (const branch of ['cse', 'cse-aiml', 'cse-aids', 'cse-icbt', 'ece', 'eee', 'me', 'ce']) {
    for (let sem = 1; sem <= 8; sem++) {
      assert.deepEqual(getSubjectsForBranchSemester(branch, sem, [], `sem-${branch}-${sem}`), []);
    }
  }
  const manual: SubjectDefinition = {
    ...theorySubj,
    id: 'custom-1234',
    semesterId: 'sem-cse-1',
    isSyntheticCatalog: false,
  };
  assert.equal(getSubjectsForBranchSemester('cse', 1, [manual], 'sem-cse-1').length, 1);
  assert.equal(getSubjectsForBranchSemester('cse', 2, [manual], 'sem-cse-2').length, 0);
});

test('Incomplete marks do not produce a grade or enter SGPA until all required components are entered', () => {
  const partialCases: Array<{ label: string; marks: Record<string, { value: number; kind: 'actual' | 'estimate' }>; mode: 'regular' | 'lab' }> = [
    { label: 'Regular CAT-1 only', mode: 'regular', marks: { cat1: { value: 42, kind: 'actual' } } },
    { label: 'Regular CAT-1 + CAT-2 + ABL (no SEM)', mode: 'regular', marks: { cat1: { value: 40, kind: 'actual' }, cat2: { value: 38, kind: 'actual' }, abl: { value: 28, kind: 'actual' } } },
    { label: 'Regular SEM only', mode: 'regular', marks: { sem: { value: 85, kind: 'estimate' } } },
    { label: 'Lab Internals only (no SEM)', mode: 'lab', marks: { lab: { value: 36, kind: 'actual' } } },
    { label: 'Lab SEM only', mode: 'lab', marks: { sem: { value: 82, kind: 'estimate' } } },
  ];

  for (const tc of partialCases) {
    const out = calculateSubject(
      tc.mode === 'lab' ? labSubj : theorySubj,
      {
        subjectId: tc.mode === 'lab' ? labSubj.id : theorySubj.id,
        courseMode: tc.mode,
        status: 'graded',
        attemptNumber: 1,
        marks: tc.marks,
      },
      DEFAULT_GRADING_RULE,
      null,
      ctx,
    );
    assert.equal(out.hasMissingComponents, true, tc.label);
    assert.equal(out.totalPercent, null, tc.label);
    assert.equal(out.estimatedGrade, null, tc.label);
    assert.equal(out.estimatedGradePoint, null, tc.label);
    assert.equal(out.isIncludedInSgpa, false, tc.label);
  }

  // Mixed semester: 1 complete subject (A = 9) + 1 partial CAT-1-only subject => SGPA uses ONLY complete subject
  const mixed = calculateSemesterFromMarks(
    [theorySubj, labSubj],
    [
      {
        subjectId: labSubj.id,
        courseMode: 'lab',
        status: 'graded',
        attemptNumber: 1,
        marks: { lab: { value: 32, kind: 'actual' }, sem: { value: 80, kind: 'actual' } }, // 80% -> A (9)
      },
      {
        subjectId: theorySubj.id,
        courseMode: 'regular',
        status: 'graded',
        attemptNumber: 1,
        marks: { cat1: { value: 45, kind: 'actual' } }, // incomplete -> excluded
      },
    ],
    DEFAULT_GRADING_RULE,
    [],
    ctx,
  );
  assert.equal(mixed.estimatedSgpa, 9);
});


