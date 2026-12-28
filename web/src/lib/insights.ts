import type { EnrichedSemester } from '../types';

export interface InsightItem {
  code: string;
  name: string;
  semesterNumber: number;
  detail: string;
  valueLabel: string;
}

export interface StudentInsightsReport {
  strongestSubjects: InsightItem[];
  focusSubjects: InsightItem[];
  componentShifts: Array<{
    code: string;
    name: string;
    semesterNumber: number;
    cat1Pct: number | null;
    cat2Pct: number | null;
    deltaCat1ToCat2: number | null;
    ablPct: number | null;
    semPct: number | null;
    finalOutcome: string;
    observation: string;
  }>;
  crossSemesterPatterns: string[];
  nextSteps: string[];
  missingAndUncertainty: string[];
  hasActualResults: boolean;
}

export function buildInsightsReport(semesters: EnrichedSemester[]): StudentInsightsReport {
  const completed = semesters.filter((s) => Boolean(s.officialResult));
  const gradedOutcomes: Array<{ code: string; name: string; semesterNumber: number; point: number; grade: string }> = [];

  for (const sem of completed) {
    const subjMap = new Map(sem.subjects.map((s) => [s.id, s]));
    for (const res of sem.officialResult?.subjects ?? []) {
      const subj = subjMap.get(res.subjectId);
      if (!subj || !subj.isGraded || res.actualGradePoint === null) continue;
      gradedOutcomes.push({
        code: subj.code,
        name: subj.name,
        semesterNumber: sem.semesterNumber,
        point: res.actualGradePoint,
        grade: res.actualGrade ?? `${res.actualGradePoint}`,
      });
    }
  }

  const sortedHigh = [...gradedOutcomes].sort((a, b) => b.point - a.point);
  const sortedLow = [...gradedOutcomes].sort((a, b) => a.point - b.point);

  const strongestSubjects: InsightItem[] = sortedHigh.slice(0, 3).map((x) => ({
    code: x.code,
    name: x.name,
    semesterNumber: x.semesterNumber,
    detail: `Actual recorded grade in Semester ${x.semesterNumber}`,
    valueLabel: `${x.grade} (${x.point})`,
  }));

  const focusSubjects: InsightItem[] = sortedLow.slice(0, 3).map((x) => ({
    code: x.code,
    name: x.name,
    semesterNumber: x.semesterNumber,
    detail: `Lowest actual grade point recorded in Semester ${x.semesterNumber}`,
    valueLabel: `${x.grade} (${x.point})`,
  }));

  const componentShifts: StudentInsightsReport['componentShifts'] = [];
  const missingAndUncertainty: string[] = [];

  for (const sem of [...semesters].sort((a, b) => b.semesterNumber - a.semesterNumber)) {
    for (const outcome of sem.activeCalculation.subjectOutcomes) {
      if (!outcome.isGraded) continue;
      const byKey = new Map(outcome.componentBreakdown.map((c) => [c.key, c]));
      const pct = (key: 'cat1' | 'cat2' | 'abl' | 'sem') => {
        const c = byKey.get(key);
        if (!c || c.rawMarks === null || c.maxMarks === 0) return null;
        return Math.round((c.rawMarks / c.maxMarks) * 100);
      };
      const cat1Pct = pct('cat1');
      const cat2Pct = pct('cat2');
      const ablPct = pct('abl');
      const semPct = pct('sem');
      const deltaCat1ToCat2 = cat1Pct !== null && cat2Pct !== null ? cat2Pct - cat1Pct : null;

      let observation = 'Steady across recorded assessments.';
      if (deltaCat1ToCat2 !== null && deltaCat1ToCat2 >= 5) {
        observation = `Improved by +${deltaCat1ToCat2} percentage points from CAT 1 to CAT 2.`;
      } else if (deltaCat1ToCat2 !== null && deltaCat1ToCat2 <= -5) {
        observation = `Decreased by ${deltaCat1ToCat2} percentage points from CAT 1 to CAT 2.`;
      } else if (outcome.hasAnyEstimate) {
        observation = 'Includes student-entered estimated marks for pending assessments.';
      }

      const officialSubj = sem.officialResult?.subjects.find((r) => r.subjectId === outcome.subjectId);
      componentShifts.push({
        code: outcome.code,
        name: outcome.name,
        semesterNumber: sem.semesterNumber,
        cat1Pct,
        cat2Pct,
        deltaCat1ToCat2,
        ablPct,
        semPct,
        finalOutcome: officialSubj?.actualGrade
          ? `${officialSubj.actualGrade} (Official)`
          : outcome.estimatedGrade
            ? `${outcome.estimatedGrade} (Estimate)`
            : 'Pending',
        observation,
      });

      if (outcome.hasMissingComponents) {
        missingAndUncertainty.push(
          `Sem ${sem.semesterNumber} ${outcome.code}: missing ${outcome.missingComponents.join(', ').toUpperCase()} marks.`,
        );
      }
    }
  }

  const crossSemesterPatterns: string[] = [];
  if (completed.length >= 2) {
    const sgpas = completed
      .map((s) => ({ sem: s.semesterNumber, val: s.officialResult?.officialSgpa ?? s.officialResult?.computedSgpaFromPoints }))
      .filter((x): x is { sem: number; val: number } => x.val !== null);
    if (sgpas.length >= 2) {
      const first = sgpas[0];
      const last = sgpas[sgpas.length - 1];
      const diff = Math.round((last.val - first.val) * 100) / 100;
      crossSemesterPatterns.push(
        `Across completed Sem ${first.sem} to Sem ${last.sem}, official SGPA moved from ${first.val.toFixed(2)} to ${last.val.toFixed(2)} (${diff >= 0 ? '+' : ''}${diff.toFixed(2)}).`,
      );
    }

    const deltas = completed
      .map((s) => s.comparison?.sgpaDelta)
      .filter((d): d is number => typeof d === 'number');
    if (deltas.length > 0) {
      const avgDelta = deltas.reduce((a, b) => a + b, 0) / deltas.length;
      if (avgDelta < -0.15) {
        crossSemesterPatterns.push(
          `Recent Stage 4 estimates tended to run higher than official SGPA by an average of ${Math.abs(avgDelta).toFixed(2)} points.`,
        );
      } else if (avgDelta > 0.15) {
        crossSemesterPatterns.push(
          `Recent Stage 4 estimates tended to run lower than official SGPA by an average of ${avgDelta.toFixed(2)} points.`,
        );
      } else {
        crossSemesterPatterns.push(
          'Stage 4 post-exam estimates have tracked close to official SGPA across entered semesters.',
        );
      }
    }
  } else {
    crossSemesterPatterns.push(
      'Enter official results for at least two semesters to inspect cross-semester patterns.',
    );
  }

  const nextSteps: string[] = [];
  const active = semesters.find((s) => !s.officialResult);
  if (active) {
    const lowCurrent = active.activeCalculation.subjectOutcomes
      .filter((o) => o.isGraded && o.totalPercent !== null)
      .sort((a, b) => (a.totalPercent ?? 0) - (b.totalPercent ?? 0))[0];
    if (lowCurrent) {
      nextSteps.push(
        `In Sem ${active.semesterNumber}, ${lowCurrent.code} (${lowCurrent.name}) currently carries the lowest projected total (${lowCurrent.totalPercent}%). Review its assessment breakdown in the Target SGPA Simulator.`,
      );
    }
    if (active.currentStage < 4) {
      nextSteps.push(
        `Update remaining expected marks with actuals as they are released, and save a Stage ${active.currentStage + 1} snapshot to keep your forecast history intact.`,
      );
    }
  }

  if (sortedLow.length > 0) {
    const lowest = sortedLow[0];
    nextSteps.push(
      `Compare your CAT 1, CAT 2, and SEM percentages in ${lowest.code} (${lowest.name}) to see which assessment component contributed most to the grade gap.`,
    );
  }
  nextSteps.push(
    'Keep Stage 4 post-exam estimates unchanged after exams finish so comparisons with official results stay objective.',
  );

  if (semesters.some((s) => s.isSynthetic)) {
    missingAndUncertainty.push(
      'Demo semester records and grading cutoffs shown here are synthetic and unconfirmed by VVITU.',
    );
  }

  return {
    strongestSubjects,
    focusSubjects,
    componentShifts,
    crossSemesterPatterns,
    nextSteps,
    missingAndUncertainty,
    hasActualResults: completed.length > 0,
  };
}
