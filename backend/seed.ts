import {
  DEFAULT_GRADING_RULE,
  getSubjectsForBranchSemester,
} from './config/branches.js';
import { calculateSemesterFromMarks, calculateSgpa } from './gradingEngine.js';
import type {
  CohortDataset,
  OfficialResultRecord,
  SemesterRecord,
  StageSnapshot,
  SubjectMarkRecord,
  WorkflowStage,
} from './types';

function deterministicScores(seed: number, count: number, mean: number, spread: number): number[] {
  const out: number[] = [];
  let state = seed >>> 0;
  const next = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
  for (let i = 0; i < count; i++) {
    // Sum of 3 uniforms minus 1.5 approximates a modest bell-like synthetic spread (strictly demo data)
    const u = (next() + next() + next()) / 3 - 0.5;
    const raw = Math.round(mean + u * spread * 2.8);
    out.push(Math.max(22, Math.min(98, raw)));
  }
  return out;
}

export function buildSyntheticCohorts(): CohortDataset[] {
  const cse5 = getSubjectsForBranchSemester('cse', 5);
  const configs: Array<{ code: string; sampleSize: number; mean: number; spread: number; seed: number }> = [
    { code: 'CS501', sampleSize: 48, mean: 72, spread: 14, seed: 501 },
    { code: 'CS502', sampleSize: 42, mean: 66, spread: 15, seed: 502 },
    { code: 'CS503', sampleSize: 38, mean: 78, spread: 12, seed: 503 },
    { code: 'CS504', sampleSize: 11, mean: 64, spread: 16, seed: 504 }, // intentionally < minCohortSize (20)
    { code: 'CS505', sampleSize: 34, mean: 70, spread: 13, seed: 505 },
    { code: 'CS506L', sampleSize: 44, mean: 84, spread: 9, seed: 506 },
  ];

  const list: CohortDataset[] = [];
  for (const cfg of configs) {
    const subj = cse5.find((s) => s.code === cfg.code);
    if (!subj) continue;
    list.push({
      id: `syn-cohort-cse-s5-${cfg.code.toLowerCase()}`,
      subjectCode: subj.code,
      subjectName: subj.name,
      branchId: 'cse',
      semesterNumber: 5,
      academicYear: '2026-27',
      batch: '2024-28',
      schemeId: subj.scheme.id,
      sampleSize: cfg.sampleSize,
      scores: deterministicScores(cfg.seed, cfg.sampleSize, cfg.mean, cfg.spread),
      isSynthetic: true,
      sourceLabel: 'Synthetic demonstration cohort (not VVITU student records)',
    });
  }
  return list;
}

function makeSnapshot(
  stage: WorkflowStage,
  label: string,
  savedAt: string,
  branchId: string,
  semesterNumber: number,
  academicYear: string,
  batch: string,
  entries: SubjectMarkRecord[],
  cohorts: CohortDataset[],
  note: string,
): StageSnapshot {
  const subjects = getSubjectsForBranchSemester(branchId, semesterNumber);
  const { subjectOutcomes, estimatedSgpa } = calculateSemesterFromMarks(
    subjects,
    entries,
    DEFAULT_GRADING_RULE,
    cohorts,
    { branchId, semesterNumber, academicYear, batch },
  );
  return {
    id: `snap-s${semesterNumber}-st${stage}`,
    stage,
    label,
    savedAt,
    ruleId: DEFAULT_GRADING_RULE.id,
    ruleMode: DEFAULT_GRADING_RULE.mode,
    ruleConfirmed: false,
    entries: structuredClone(entries),
    estimatedSgpa,
    subjectOutcomes,
    note,
    isSynthetic: true,
  };
}

function makeOfficialResult(
  id: string,
  enteredAt: string,
  branchId: string,
  semesterNumber: number,
  entries: Array<{ subjectId: string; grade: string; point: number | null; status?: 'graded' | 'non_graded' }>,
): OfficialResultRecord {
  const subjects = getSubjectsForBranchSemester(branchId, semesterNumber);
  const subjMap = new Map(subjects.map((s) => [s.id, s]));
  const items = entries.map((e) => ({
    subjectId: e.subjectId,
    actualGrade: e.grade,
    actualGradePoint: e.point,
    status: e.status ?? 'graded',
    attemptNumber: 1,
    isOfficialEntry: true,
    enteredAt,
  }));

  const computed = calculateSgpa(
    items.map((it) => {
      const s = subjMap.get(it.subjectId);
      return {
        credits: s?.credits ?? 0,
        gradePoint: it.actualGradePoint,
        included: Boolean(s?.isGraded && it.status === 'graded' && it.actualGradePoint !== null),
      };
    }),
    2,
  );

  return {
    id,
    enteredAt,
    officialSgpa: computed,
    computedSgpaFromPoints: computed,
    subjects: items,
    correctionLog: [],
    isSynthetic: true,
  };
}

export function buildDemoSemesters(cohorts: CohortDataset[]): SemesterRecord[] {
  // --- Semester 3 (Completed synthetic history) ---
  const s3Subj = getSubjectsForBranchSemester('cse', 3);
  const s3Id = (code: string) => s3Subj.find((s) => s.code === code)!.id;

  const s3Stage4Entries: SubjectMarkRecord[] = [
    { subjectId: s3Id('CS301'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 24, kind: 'actual' }, cat2: { value: 26, kind: 'actual' }, abl: { value: 18, kind: 'actual' }, lab: { value: 44, kind: 'actual' }, sem: { value: 84, kind: 'estimate' } } },
    { subjectId: s3Id('CS302'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 20, kind: 'actual' }, cat2: { value: 19, kind: 'actual' }, abl: { value: 15, kind: 'actual' }, sem: { value: 70, kind: 'estimate' } } },
    { subjectId: s3Id('CS303'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 22, kind: 'actual' }, cat2: { value: 23, kind: 'actual' }, abl: { value: 16, kind: 'actual' }, sem: { value: 76, kind: 'estimate' } } },
    { subjectId: s3Id('CS304'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 25, kind: 'actual' }, cat2: { value: 24, kind: 'actual' }, abl: { value: 17, kind: 'actual' }, lab: { value: 45, kind: 'actual' }, sem: { value: 80, kind: 'estimate' } } },
    { subjectId: s3Id('CS305'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 23, kind: 'actual' }, cat2: { value: 25, kind: 'actual' }, abl: { value: 17, kind: 'actual' }, sem: { value: 78, kind: 'estimate' } } },
    { subjectId: s3Id('CS306L'), status: 'graded', attemptNumber: 1, marks: { lab: { value: 44, kind: 'actual' }, sem: { value: 45, kind: 'estimate' } } },
    { subjectId: s3Id('MC301'), status: 'non_graded', attemptNumber: 1, marks: { cat1: { value: 21, kind: 'actual' }, cat2: { value: 20, kind: 'actual' }, abl: { value: 42, kind: 'actual' } } },
  ];

  const sem3: SemesterRecord = {
    id: 'demo-cse-sem-3',
    branchId: 'cse',
    semesterNumber: 3,
    academicYear: '2025-26',
    regulation: 'DEMO-REG (Unconfirmed)',
    batch: '2024-28',
    currentStage: 5,
    draftEntries: s3Stage4Entries,
    snapshots: [
      makeSnapshot(4, 'Post-exam estimate', '2025-12-08T10:00:00.000Z', 'cse', 3, '2025-26', '2024-28', s3Stage4Entries, cohorts, 'Synthetic Stage 4 estimate before official results.'),
    ],
    officialResult: makeOfficialResult('off-demo-s3', '2026-01-12T09:00:00.000Z', 'cse', 3, [
      { subjectId: s3Id('CS301'), grade: 'A+', point: 9 },
      { subjectId: s3Id('CS302'), grade: 'B+', point: 7 },
      { subjectId: s3Id('CS303'), grade: 'A', point: 8 },
      { subjectId: s3Id('CS304'), grade: 'A+', point: 9 },
      { subjectId: s3Id('CS305'), grade: 'A', point: 8 },
      { subjectId: s3Id('CS306L'), grade: 'O', point: 10 },
      { subjectId: s3Id('MC301'), grade: 'P', point: null, status: 'non_graded' },
    ]),
    isSynthetic: true,
    updatedAt: '2026-01-12T09:00:00.000Z',
  };

  // --- Semester 4 (Completed synthetic history with Stage 1..5 snapshots) ---
  const s4Subj = getSubjectsForBranchSemester('cse', 4);
  const s4Id = (code: string) => s4Subj.find((s) => s.code === code)!.id;

  const s4Stage1: SubjectMarkRecord[] = [
    { subjectId: s4Id('CS401'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 23, kind: 'actual' }, cat2: { value: 24, kind: 'estimate' }, abl: { value: 16, kind: 'estimate' }, sem: { value: 78, kind: 'estimate' } } },
    { subjectId: s4Id('CS402'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 22, kind: 'actual' }, cat2: { value: 23, kind: 'estimate' }, abl: { value: 16, kind: 'estimate' }, lab: { value: 42, kind: 'estimate' }, sem: { value: 76, kind: 'estimate' } } },
    { subjectId: s4Id('CS403'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 21, kind: 'actual' }, cat2: { value: 22, kind: 'estimate' }, abl: { value: 15, kind: 'estimate' }, sem: { value: 74, kind: 'estimate' } } },
    { subjectId: s4Id('CS404'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 25, kind: 'actual' }, cat2: { value: 25, kind: 'estimate' }, abl: { value: 25, kind: 'estimate' }, lab: { value: 35, kind: 'estimate' }, sem: { value: 84, kind: 'estimate' } } },
    { subjectId: s4Id('CS405'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 19, kind: 'actual' }, cat2: { value: 21, kind: 'estimate' }, abl: { value: 15, kind: 'estimate' }, sem: { value: 68, kind: 'estimate' } } },
    { subjectId: s4Id('CS406L'), status: 'graded', attemptNumber: 1, marks: { lab: { value: 43, kind: 'estimate' }, sem: { value: 43, kind: 'estimate' } } },
  ];

  const s4Stage4: SubjectMarkRecord[] = [
    { subjectId: s4Id('CS401'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 23, kind: 'actual' }, cat2: { value: 26, kind: 'actual' }, abl: { value: 17, kind: 'actual' }, sem: { value: 82, kind: 'estimate' } } },
    { subjectId: s4Id('CS402'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 22, kind: 'actual' }, cat2: { value: 25, kind: 'actual' }, abl: { value: 18, kind: 'actual' }, lab: { value: 45, kind: 'actual' }, sem: { value: 74, kind: 'estimate' } } },
    { subjectId: s4Id('CS403'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 21, kind: 'actual' }, cat2: { value: 20, kind: 'actual' }, abl: { value: 16, kind: 'actual' }, sem: { value: 81, kind: 'estimate' } } },
    { subjectId: s4Id('CS404'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 25, kind: 'actual' }, cat2: { value: 26, kind: 'actual' }, abl: { value: 27, kind: 'actual' }, lab: { value: 36, kind: 'actual' }, sem: { value: 86, kind: 'estimate' } } },
    { subjectId: s4Id('CS405'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 19, kind: 'actual' }, cat2: { value: 18, kind: 'actual' }, abl: { value: 14, kind: 'actual' }, sem: { value: 64, kind: 'estimate' } } },
    { subjectId: s4Id('CS406L'), status: 'graded', attemptNumber: 1, marks: { lab: { value: 44, kind: 'actual' }, sem: { value: 46, kind: 'estimate' } } },
  ];

  const sem4: SemesterRecord = {
    id: 'demo-cse-sem-4',
    branchId: 'cse',
    semesterNumber: 4,
    academicYear: '2025-26',
    regulation: 'DEMO-REG (Unconfirmed)',
    batch: '2024-28',
    currentStage: 5,
    draftEntries: s4Stage4,
    snapshots: [
      makeSnapshot(1, 'CAT 1 entered', '2026-02-18T10:00:00.000Z', 'cse', 4, '2025-26', '2024-28', s4Stage1, cohorts, 'Synthetic early forecast after CAT 1.'),
      makeSnapshot(4, 'Post-exam estimate', '2026-05-14T10:00:00.000Z', 'cse', 4, '2025-26', '2024-28', s4Stage4, cohorts, 'Synthetic post-exam estimate saved before results.'),
    ],
    officialResult: makeOfficialResult('off-demo-s4', '2026-06-20T09:00:00.000Z', 'cse', 4, [
      { subjectId: s4Id('CS401'), grade: 'A+', point: 9 }, // est 80.5 -> A+ (9) accurate
      { subjectId: s4Id('CS402'), grade: 'A', point: 8 },  // est 81.2 -> A+ (9) estimated higher
      { subjectId: s4Id('CS403'), grade: 'A', point: 8 },  // est 77.1 -> A (8) accurate
      { subjectId: s4Id('CS404'), grade: 'O', point: 10 }, // est 86.8 -> A+ (9) estimated lower
      { subjectId: s4Id('CS405'), grade: 'B', point: 6 },  // est 63.9 -> B+ (7) estimated higher
      { subjectId: s4Id('CS406L'), grade: 'O', point: 10 }, // est 90 -> O (10) accurate
    ]),
    isSynthetic: true,
    updatedAt: '2026-06-20T09:00:00.000Z',
  };

  // --- Semester 5 (Active synthetic demo at Stage 3) ---
  const s5Subj = getSubjectsForBranchSemester('cse', 5);
  const s5Id = (code: string) => s5Subj.find((s) => s.code === code)!.id;

  const s5Stage1: SubjectMarkRecord[] = [
    { subjectId: s5Id('CS501'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 25, kind: 'actual' }, cat2: { value: 25, kind: 'estimate' }, abl: { value: 16, kind: 'estimate' }, lab: { value: 42, kind: 'estimate' }, sem: { value: 78, kind: 'estimate' } } },
    { subjectId: s5Id('CS502'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 19, kind: 'actual' }, cat2: { value: 22, kind: 'estimate' }, abl: { value: 15, kind: 'estimate' }, sem: { value: 72, kind: 'estimate' } } },
    { subjectId: s5Id('CS503'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 27, kind: 'actual' }, cat2: { value: 26, kind: 'estimate' }, abl: { value: 25, kind: 'estimate' }, lab: { value: 35, kind: 'estimate' }, sem: { value: 84, kind: 'estimate' } } },
    { subjectId: s5Id('CS504'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 21, kind: 'actual' }, cat2: { value: 22, kind: 'estimate' }, abl: { value: 16, kind: 'estimate' }, sem: { value: 70, kind: 'estimate' } } },
    { subjectId: s5Id('CS505'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 24, kind: 'actual' }, cat2: { value: 23, kind: 'estimate' }, abl: { value: 16, kind: 'estimate' }, sem: { value: 76, kind: 'estimate' } } },
    { subjectId: s5Id('CS506L'), status: 'graded', attemptNumber: 1, marks: { lab: { value: 44, kind: 'estimate' }, sem: { value: 44, kind: 'estimate' } } },
    { subjectId: s5Id('MC501'), status: 'non_graded', attemptNumber: 1, marks: { cat1: { value: 20, kind: 'actual' }, cat2: { value: 21, kind: 'estimate' }, abl: { value: 40, kind: 'estimate' } } },
  ];

  const s5Stage2: SubjectMarkRecord[] = [
    { subjectId: s5Id('CS501'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 25, kind: 'actual' }, cat2: { value: 26, kind: 'actual' }, abl: { value: 17, kind: 'estimate' }, lab: { value: 44, kind: 'estimate' }, sem: { value: 80, kind: 'estimate' } } },
    { subjectId: s5Id('CS502'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 19, kind: 'actual' }, cat2: { value: 20, kind: 'actual' }, abl: { value: 15, kind: 'estimate' }, sem: { value: 68, kind: 'estimate' } } },
    { subjectId: s5Id('CS503'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 27, kind: 'actual' }, cat2: { value: 28, kind: 'actual' }, abl: { value: 26, kind: 'estimate' }, lab: { value: 36, kind: 'estimate' }, sem: { value: 86, kind: 'estimate' } } },
    { subjectId: s5Id('CS504'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 21, kind: 'actual' }, cat2: { value: 23, kind: 'actual' }, abl: { value: 16, kind: 'estimate' }, sem: { value: 72, kind: 'estimate' } } },
    { subjectId: s5Id('CS505'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 24, kind: 'actual' }, cat2: { value: 22, kind: 'actual' }, abl: { value: 16, kind: 'estimate' }, sem: { value: 75, kind: 'estimate' } } },
    { subjectId: s5Id('CS506L'), status: 'graded', attemptNumber: 1, marks: { lab: { value: 45, kind: 'estimate' }, sem: { value: 44, kind: 'estimate' } } },
    { subjectId: s5Id('MC501'), status: 'non_graded', attemptNumber: 1, marks: { cat1: { value: 20, kind: 'actual' }, cat2: { value: 22, kind: 'actual' }, abl: { value: 41, kind: 'estimate' } } },
  ];

  const s5Stage3: SubjectMarkRecord[] = [
    { subjectId: s5Id('CS501'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 25, kind: 'actual' }, cat2: { value: 26, kind: 'actual' }, abl: { value: 18, kind: 'actual' }, lab: { value: 45, kind: 'actual' }, sem: { value: 82, kind: 'estimate' } } },
    { subjectId: s5Id('CS502'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 19, kind: 'actual' }, cat2: { value: 20, kind: 'actual' }, abl: { value: 16, kind: 'actual' }, sem: { value: 70, kind: 'estimate' } } },
    { subjectId: s5Id('CS503'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 27, kind: 'actual' }, cat2: { value: 28, kind: 'actual' }, abl: { value: 27, kind: 'actual' }, lab: { value: 37, kind: 'actual' }, sem: { value: 88, kind: 'estimate' } } },
    { subjectId: s5Id('CS504'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 21, kind: 'actual' }, cat2: { value: 23, kind: 'actual' }, abl: { value: 17, kind: 'actual' }, sem: { value: 73, kind: 'estimate' } } },
    { subjectId: s5Id('CS505'), status: 'graded', attemptNumber: 1, marks: { cat1: { value: 24, kind: 'actual' }, cat2: { value: 22, kind: 'actual' }, abl: { value: 17, kind: 'actual' }, sem: { value: 76, kind: 'estimate' } } },
    { subjectId: s5Id('CS506L'), status: 'graded', attemptNumber: 1, marks: { lab: { value: 46, kind: 'actual' }, sem: { value: 45, kind: 'estimate' } } },
    { subjectId: s5Id('MC501'), status: 'non_graded', attemptNumber: 1, marks: { cat1: { value: 20, kind: 'actual' }, cat2: { value: 22, kind: 'actual' }, abl: { value: 44, kind: 'actual' } } },
  ];

  const sem5: SemesterRecord = {
    id: 'demo-cse-sem-5',
    branchId: 'cse',
    semesterNumber: 5,
    academicYear: '2026-27',
    regulation: 'DEMO-REG (Unconfirmed)',
    batch: '2024-28',
    currentStage: 3,
    draftEntries: s5Stage3,
    snapshots: [
      makeSnapshot(1, 'CAT 1 entered', '2026-09-10T09:00:00.000Z', 'cse', 5, '2026-27', '2024-28', s5Stage1, cohorts, 'Synthetic Stage 1 rough estimate after CAT 1.'),
      makeSnapshot(2, 'CAT 2 actual entered', '2026-11-04T09:00:00.000Z', 'cse', 5, '2026-27', '2024-28', s5Stage2, cohorts, 'Synthetic Stage 2 forecast updated with CAT 2 actuals.'),
      makeSnapshot(3, 'ABL/lab actual entered', '2026-12-08T09:00:00.000Z', 'cse', 5, '2026-27', '2024-28', s5Stage3, cohorts, 'Synthetic Stage 3 forecast with internal/lab actuals finalized.'),
    ],
    officialResult: null,
    isSynthetic: true,
    updatedAt: '2026-12-08T09:00:00.000Z',
  };

  return [sem3, sem4, sem5];
}
