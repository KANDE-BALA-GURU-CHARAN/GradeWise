import type {
  AssessmentKey,
  CohortDataset,
  CohortStatsResult,
  EstimateVsActualRow,
  EstimateVsActualSummary,
  GradeBand,
  GradingRuleConfig,
  OfficialResultRecord,
  SemesterRecord,
  StageSnapshot,
  SubjectCalculation,
  SubjectDefinition,
  SubjectMarkRecord,
  TargetSemRequirement,
  TargetSgpaResult,
} from './types';
import { getSchemeForCourseMode } from './config/branches.js';

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** Math.max(0, Math.min(4, decimals));
  return Math.round(val * factor) / factor;
}

export function clampMark(value: number, maxMarks: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(maxMarks, value));
}

export function validateMarkEntry(
  value: number | null | undefined,
  maxMarks: number,
  label: string,
): { valid: boolean; error?: string } {
  if (value === null || value === undefined) return { valid: true };
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    return { valid: false, error: `${label} must be a valid number.` };
  }
  if (value < 0) return { valid: false, error: `${label} cannot be negative.` };
  if (value > maxMarks) return { valid: false, error: `${label} cannot exceed ${maxMarks}.` };
  return { valid: true };
}

export function computeMean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function computeStdDev(values: number[], mean?: number): number {
  if (values.length < 2) return 0;
  const m = mean ?? computeMean(values);
  const variance = values.reduce((acc, v) => acc + (v - m) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function computePercentileRank(values: number[], score: number): number {
  if (values.length === 0) return 0;
  const countBelowOrEqual = values.filter((v) => v <= score).length;
  return roundTo((countBelowOrEqual / values.length) * 100, 1);
}

export function evaluateCohortStats(
  studentPercent: number | null,
  cohort: CohortDataset | null | undefined,
  subject: SubjectDefinition,
  rule: GradingRuleConfig,
  branchId: string,
  semesterNumber: number,
  academicYear: string,
  batch: string,
): CohortStatsResult {
  if (!cohort) {
    return {
      eligible: false,
      reason: 'Not enough comparable cohort data for a relative-grade estimate.',
      sampleSize: 0,
      minRequired: rule.minCohortSize,
      mean: null,
      stdDev: null,
      median: null,
      zScore: null,
      percentileEstimate: null,
      isSynthetic: true,
      sourceLabel: 'No matching cohort dataset',
    };
  }

  const mismatchedScheme = cohort.schemeId !== subject.scheme.id;
  const mismatchedContext =
    cohort.branchId !== branchId ||
    cohort.semesterNumber !== semesterNumber ||
    cohort.academicYear !== academicYear ||
    cohort.batch !== batch;

  if (mismatchedScheme || mismatchedContext) {
    return {
      eligible: false,
      reason: 'Not enough comparable cohort data for a relative-grade estimate (cohort scheme or batch does not match).',
      sampleSize: 0,
      minRequired: rule.minCohortSize,
      mean: null,
      stdDev: null,
      median: null,
      zScore: null,
      percentileEstimate: null,
      isSynthetic: cohort.isSynthetic,
      sourceLabel: cohort.sourceLabel,
    };
  }

  if (cohort.sampleSize < rule.minCohortSize || cohort.scores.length < rule.minCohortSize) {
    return {
      eligible: false,
      reason: `Not enough comparable cohort data for a relative-grade estimate. (${cohort.sampleSize} comparable records; minimum ${rule.minCohortSize} required to preserve privacy and stability.)`,
      sampleSize: cohort.sampleSize,
      minRequired: rule.minCohortSize,
      mean: null,
      stdDev: null,
      median: null,
      zScore: null,
      percentileEstimate: null,
      isSynthetic: cohort.isSynthetic,
      sourceLabel: cohort.sourceLabel,
    };
  }

  const mean = computeMean(cohort.scores);
  const stdDev = computeStdDev(cohort.scores, mean);
  const median = computeMedian(cohort.scores);
  const zScore = studentPercent !== null && stdDev > 0 ? (studentPercent - mean) / stdDev : studentPercent !== null ? 0 : null;
  const percentileEstimate = studentPercent !== null ? computePercentileRank(cohort.scores, studentPercent) : null;

  // Build 10-point histogram bins strictly aggregated — never exposes individual student scores
  const bins = [
    { min: 0, max: 30, label: '<30' },
    { min: 30, max: 40, label: '30–39' },
    { min: 40, max: 50, label: '40–49' },
    { min: 50, max: 60, label: '50–59' },
    { min: 60, max: 70, label: '60–69' },
    { min: 70, max: 80, label: '70–79' },
    { min: 80, max: 90, label: '80–89' },
    { min: 90, max: 101, label: '90–100' },
  ];

  const histogram = bins.map((b) => ({
    bin: b.label,
    min: b.min,
    max: b.max === 101 ? 100 : b.max - 1,
    count: cohort.scores.filter((s) => s >= b.min && s < b.max).length,
    isStudentBin: studentPercent !== null && studentPercent >= b.min && studentPercent < b.max,
  }));

  return {
    eligible: true,
    sampleSize: cohort.sampleSize,
    minRequired: rule.minCohortSize,
    mean: roundTo(mean, 2),
    stdDev: roundTo(stdDev, 2),
    median: roundTo(median, 2),
    zScore: zScore !== null ? roundTo(zScore, 2) : null,
    percentileEstimate,
    isSynthetic: cohort.isSynthetic,
    sourceLabel: cohort.sourceLabel,
    histogram,
  };
}

export function resolveGradeBand(
  totalPercent: number,
  rule: GradingRuleConfig,
  cohortStats: CohortStatsResult | null,
  passed: boolean,
): { band: GradeBand; sourceLabel: string } {
  const failingBand =
    rule.gradeBands.find((b) => !b.isPass) ??
    { label: 'F', gradePoint: 0, minPercent: 0, minZScore: -99, isPass: false };

  if (!passed) {
    return {
      band: failingBand,
      sourceLabel: rule.isConfirmedByUniversity ? 'Configured pass rule' : 'Illustrative pass rule (unconfirmed)',
    };
  }

  if (rule.mode === 'relative') {
    if (cohortStats && cohortStats.eligible && cohortStats.zScore !== null) {
      const sorted = [...rule.gradeBands]
        .filter((b) => b.isPass)
        .sort((a, b) => b.minZScore - a.minZScore);
      const matched = sorted.find((b) => cohortStats.zScore! >= b.minZScore) ?? sorted[sorted.length - 1];
      return {
        band: matched ?? failingBand,
        sourceLabel: cohortStats.isSynthetic
          ? 'Relative z-score (synthetic demo cohort)'
          : 'Relative z-score (configured cohort)',
      };
    }
    // Honest fallback when cohort data is insufficient: do not silently fabricate a bell curve.
    const sortedAbs = [...rule.gradeBands]
      .filter((b) => b.isPass)
      .sort((a, b) => b.minPercent - a.minPercent);
    const provisional = sortedAbs.find((b) => totalPercent >= b.minPercent) ?? failingBand;
    return {
      band: provisional,
      sourceLabel: 'Provisional assumed cutoffs — insufficient cohort data for relative grading',
    };
  }

  const sortedAbs = [...rule.gradeBands]
    .filter((b) => b.isPass)
    .sort((a, b) => b.minPercent - a.minPercent);
  const matched = sortedAbs.find((b) => totalPercent >= b.minPercent) ?? failingBand;
  return {
    band: matched,
    sourceLabel:
      rule.mode === 'custom'
        ? 'Custom configured cutoffs'
        : rule.isConfirmedByUniversity
          ? 'Configured absolute cutoffs'
          : 'Fixed assumed cutoffs (unconfirmed)',
  };
}

export function calculateSubject(
  subject: SubjectDefinition,
  record: SubjectMarkRecord | undefined,
  rule: GradingRuleConfig,
  cohort: CohortDataset | null | undefined,
  context: { branchId: string; semesterNumber: number; academicYear: string; batch: string },
): SubjectCalculation {
  const effectiveCode = record?.customCode?.trim() || subject.code;
  const effectiveName = record?.customName?.trim() || subject.name;
  const effectiveCredits =
    typeof record?.customCredits === 'number' && Number.isFinite(record.customCredits) && record.customCredits >= 0
      ? record.customCredits
      : subject.credits;
  const effectiveScheme = record?.courseMode
    ? getSchemeForCourseMode(record.courseMode)
    : subject.scheme;
  const activeComponents = effectiveScheme.components.filter((c) => c.enabled && c.maxMarks > 0 && c.weightPercent > 0);
  const marksMap = record?.marks ?? {};
  const status = record?.status ?? (subject.isGraded ? 'graded' : 'non_graded');

  let totalWeightAvailable = 0;
  let totalWeightedSum = 0;
  let internalWeightMax = 0;
  let internalWeightedSum = 0;
  let semWeightMax = 0;
  let semWeightedSum = 0;
  let hasAnyEstimate = false;
  const missingComponents: AssessmentKey[] = [];

  const componentBreakdown = activeComponents.map((comp) => {
    const entry = marksMap[comp.key];
    const rawMarks = entry?.value ?? null;
    const isPresent = rawMarks !== null && Number.isFinite(rawMarks);
    const clamped = isPresent ? clampMark(rawMarks, comp.maxMarks) : null;
    const weightedContribution = clamped !== null ? (clamped / comp.maxMarks) * comp.weightPercent : null;
    const kind: 'actual' | 'estimate' | 'missing' = !isPresent ? 'missing' : entry?.kind ?? 'estimate';

    if (!isPresent) {
      missingComponents.push(comp.key);
    } else {
      if (kind === 'estimate') hasAnyEstimate = true;
      totalWeightAvailable += comp.weightPercent;
      totalWeightedSum += weightedContribution!;
      if (comp.key === 'sem') {
        semWeightMax += comp.weightPercent;
        semWeightedSum += weightedContribution!;
      } else {
        internalWeightMax += comp.weightPercent;
        internalWeightedSum += weightedContribution!;
      }
    }

    return {
      key: comp.key,
      label: comp.label,
      rawMarks: clamped,
      maxMarks: comp.maxMarks,
      weightPercent: comp.weightPercent,
      weightedContribution: weightedContribution !== null ? roundTo(weightedContribution, 2) : null,
      kind,
    };
  });

  const expectedTotalWeight = activeComponents.reduce((acc, c) => acc + c.weightPercent, 0) || 100;
  const allComponentsEntered = activeComponents.length > 0 && missingComponents.length === 0;
  // Never compute a final percentage or grade from partial marks (e.g., CAT-1 alone without CAT-2, ABL, SEM)
  const totalPercent = allComponentsEntered
    ? roundTo((totalWeightedSum / expectedTotalWeight) * 100, 2)
    : null;

  const internalWeightedPercent =
    internalWeightMax > 0 ? roundTo((internalWeightedSum / internalWeightMax) * 100, 2) : null;
  const semWeightedPercent =
    semWeightMax > 0 ? roundTo((semWeightedSum / semWeightMax) * 100, 2) : null;

  const passReasons: string[] = [];
  let passed = true;

  if (status === 'absent') {
    passed = false;
    passReasons.push('Marked absent (AB).');
  } else if (status === 'incomplete') {
    passed = false;
    passReasons.push('Marked incomplete (I).');
  } else if (status === 'failed') {
    passed = false;
    passReasons.push('Marked failed (F).');
  } else if (totalPercent !== null) {
    if (
      rule.passRules.minInternalPercent !== null &&
      internalWeightedPercent !== null &&
      internalWeightedPercent < rule.passRules.minInternalPercent
    ) {
      passed = false;
      passReasons.push(`Internal ${internalWeightedPercent}% below configured minimum ${rule.passRules.minInternalPercent}%.`);
    }
    if (
      rule.passRules.minSemPercent !== null &&
      semWeightedPercent !== null &&
      semWeightedPercent < rule.passRules.minSemPercent
    ) {
      passed = false;
      passReasons.push(`SEM ${semWeightedPercent}% below configured minimum ${rule.passRules.minSemPercent}%.`);
    }
    if (totalPercent < rule.passRules.minTotalPercent) {
      passed = false;
      passReasons.push(`Total ${totalPercent}% below configured minimum ${rule.passRules.minTotalPercent}%.`);
    }
  }

  const cohortStats =
    rule.mode === 'relative' || cohort
      ? evaluateCohortStats(
          totalPercent,
          cohort,
          subject,
          rule,
          context.branchId,
          context.semesterNumber,
          context.academicYear,
          context.batch,
        )
      : null;

  let estimatedGrade: string | null = null;
  let estimatedGradePoint: number | null = null;
  let gradingSourceLabel = rule.isConfirmedByUniversity
    ? 'Configured rule'
    : 'Illustrative estimate — grading rules not confirmed.';

  if (!subject.isGraded || status === 'non_graded') {
    if (totalPercent !== null) {
      estimatedGrade = passed ? 'P' : 'NP';
      estimatedGradePoint = null;
      gradingSourceLabel = 'Mandatory non-graded course (excluded from SGPA unless rule changes)';
    } else if (totalWeightAvailable > 0) {
      gradingSourceLabel = 'Incomplete marks — enter all exam components to calculate status';
    }
  } else if (status === 'absent') {
    estimatedGrade = 'AB';
    estimatedGradePoint = 0;
    gradingSourceLabel = 'Absent status rule';
  } else if (status === 'incomplete') {
    estimatedGrade = 'I';
    estimatedGradePoint = null;
    gradingSourceLabel = 'Incomplete marks — awaiting entry';
  } else if (totalPercent !== null) {
    const resolved = resolveGradeBand(totalPercent, rule, cohortStats, passed);
    estimatedGrade = resolved.band.label;
    estimatedGradePoint = resolved.band.gradePoint;
    gradingSourceLabel = resolved.sourceLabel;
  } else if (totalWeightAvailable > 0) {
    gradingSourceLabel = 'Incomplete marks — enter all exam components to calculate grade';
  }

  const isIncludedInSgpa = (() => {
    if (!subject.isGraded || status === 'non_graded') return rule.includeNonGradedInSgpa && estimatedGradePoint !== null;
    if (status === 'incomplete') return false;
    if (status === 'absent') return rule.includeAbsentCreditsInDenominator && effectiveCredits > 0;
    if (status === 'failed' || (estimatedGradePoint === 0 && estimatedGrade !== null)) {
      return rule.includeFailedCreditsInDenominator && effectiveCredits > 0;
    }
    return estimatedGradePoint !== null && effectiveCredits > 0;
  })();

  return {
    subjectId: subject.id,
    code: effectiveCode,
    name: effectiveName,
    credits: effectiveCredits,
    isGraded: subject.isGraded,
    schemeName: effectiveScheme.name,
    componentBreakdown,
    internalWeightedPercent,
    semWeightedPercent,
    totalPercent,
    hasAnyEstimate,
    hasMissingComponents: missingComponents.length > 0,
    missingComponents,
    status,
    passCheck: { passed, reasons: passReasons },
    estimatedGrade,
    estimatedGradePoint,
    gradingSourceLabel,
    ruleDisclaimer: rule.isConfirmedByUniversity
      ? 'Rule confirmed'
      : 'Illustrative estimate — grading rules not confirmed.',
    cohortStats,
    isIncludedInSgpa,
  };
}

/**
 * SGPA = sum(credits * grade_points) / sum(credits included in SGPA)
 */
export function calculateSgpa(
  items: Array<{ credits: number; gradePoint: number | null; included: boolean }>,
  roundingDecimals = 2,
): number | null {
  let weightedPoints = 0;
  let totalCredits = 0;
  for (const item of items) {
    if (!item.included || item.credits <= 0 || item.gradePoint === null || !Number.isFinite(item.gradePoint)) {
      continue;
    }
    weightedPoints += item.credits * item.gradePoint;
    totalCredits += item.credits;
  }
  if (totalCredits === 0) return null;
  return roundTo(weightedPoints / totalCredits, roundingDecimals);
}

export function calculateSemesterFromMarks(
  subjects: SubjectDefinition[],
  entries: SubjectMarkRecord[],
  rule: GradingRuleConfig,
  cohorts: CohortDataset[],
  context: { branchId: string; semesterNumber: number; academicYear: string; batch: string },
): { subjectOutcomes: SubjectCalculation[]; estimatedSgpa: number | null } {
  const byId = new Map(entries.map((e) => [e.subjectId, e]));
  const subjectOutcomes = subjects.map((subject) => {
    const cohort = cohorts.find(
      (c) =>
        c.subjectCode === subject.code &&
        c.branchId === context.branchId &&
        c.semesterNumber === context.semesterNumber,
    );
    return calculateSubject(subject, byId.get(subject.id), rule, cohort, context);
  });

  const estimatedSgpa = calculateSgpa(
    subjectOutcomes.map((o) => ({
      credits: o.credits,
      gradePoint: o.estimatedGradePoint,
      included: o.isIncludedInSgpa,
    })),
    rule.roundingDecimals,
  );

  return { subjectOutcomes, estimatedSgpa };
}

/**
 * CGPA across completed semesters with configurable retake handling.
 * Only uses official results if available; otherwise returns null for official CGPA.
 */
export function calculateCgpa(
  semesters: SemesterRecord[],
  subjectLookup: Map<string, SubjectDefinition>,
  rule: GradingRuleConfig,
): { officialCgpa: number | null; completedSemesters: number; totalCreditsCounted: number } {
  const attemptsByCourseCode = new Map<string, Array<{ credits: number; gradePoint: number; included: boolean; seq: number }>>();
  let completedSemesters = 0;

  const sorted = [...semesters].sort((a, b) => a.semesterNumber - b.semesterNumber);
  for (const sem of sorted) {
    if (!sem.officialResult) continue;
    completedSemesters += 1;
    for (const res of sem.officialResult.subjects) {
      const subj = subjectLookup.get(res.subjectId);
      if (!subj || !subj.isGraded || res.status === 'non_graded' || res.status === 'incomplete') continue;
      if (res.actualGradePoint === null) continue;
      const included =
        res.status === 'absent'
          ? rule.includeAbsentCreditsInDenominator
          : res.status === 'failed' || res.actualGradePoint === 0
            ? rule.includeFailedCreditsInDenominator
            : true;

      const list = attemptsByCourseCode.get(subj.code) ?? [];
      list.push({
        credits: subj.credits,
        gradePoint: res.actualGradePoint,
        included,
        seq: sem.semesterNumber * 100 + res.attemptNumber,
      });
      attemptsByCourseCode.set(subj.code, list);
    }
  }

  const finalItems: Array<{ credits: number; gradePoint: number; included: boolean }> = [];
  for (const list of attemptsByCourseCode.values()) {
    if (list.length === 0) continue;
    if (rule.retakePolicy === 'replace_previous') {
      const best = list.reduce((acc, cur) => (cur.gradePoint >= acc.gradePoint ? cur : acc));
      finalItems.push(best);
    } else if (rule.retakePolicy === 'latest_attempt') {
      const latest = list.reduce((acc, cur) => (cur.seq >= acc.seq ? cur : acc));
      finalItems.push(latest);
    } else {
      const avg = computeMean(list.map((i) => i.gradePoint));
      finalItems.push({ credits: list[0].credits, gradePoint: avg, included: list[list.length - 1].included });
    }
  }

  const totalCreditsCounted = finalItems.reduce((acc, i) => (i.included ? acc + i.credits : acc), 0);
  const officialCgpa = calculateSgpa(finalItems, rule.roundingDecimals);
  return { officialCgpa, completedSemesters, totalCreditsCounted: roundTo(totalCreditsCounted, 1) };
}

/**
 * Target SGPA Simulator: computes required grade points & exact SEM marks needed per subject
 * given actual/draft internal marks and the configured assessment scheme.
 */
export function simulateTargetSgpa(
  subjects: SubjectDefinition[],
  entries: SubjectMarkRecord[],
  rule: GradingRuleConfig,
  targetSgpa: number,
  cohorts: CohortDataset[],
  context: { branchId: string; semesterNumber: number; academicYear: string; batch: string },
): TargetSgpaResult {
  const { subjectOutcomes, estimatedSgpa } = calculateSemesterFromMarks(subjects, entries, rule, cohorts, context);
  const graded = subjects.filter((s) => s.isGraded && s.credits > 0);
  const passBands = [...rule.gradeBands]
    .filter((b) => b.isPass)
    .sort((a, b) => a.gradePoint - b.gradePoint);
  const maxGradePoint = passBands.length > 0 ? passBands[passBands.length - 1].gradePoint : 10;

  if (graded.length === 0) {
    return {
      targetSgpa,
      achievable: false,
      maxPossibleSgpa: null,
      currentEstimatedSgpa: estimatedSgpa,
      summary: 'No graded credit-bearing subjects configured for this semester.',
      requirements: [],
    };
  }

  const byEntry = new Map(entries.map((e) => [e.subjectId, e]));
  const totalCredits = graded.reduce((acc, s) => acc + s.credits, 0);

  // Determine the maximum achievable SGPA using current actual/draft internal marks + 100% SEM
  const maxOutcomes = graded.map((subj) => {
    const rec = byEntry.get(subj.id);
    const semComp = subj.scheme.components.find((c) => c.key === 'sem' && c.enabled && c.maxMarks > 0);
    const internalSum = subj.scheme.components
      .filter((c) => c.enabled && c.key !== 'sem' && c.maxMarks > 0)
      .reduce((acc, c) => {
        const val = rec?.marks[c.key]?.value;
        return acc + (val !== null && val !== undefined ? (clampMark(val, c.maxMarks) / c.maxMarks) * c.weightPercent : 0);
      }, 0);
    const maxTotal = semComp ? internalSum + semComp.weightPercent : internalSum;
    const minSemOk = rule.passRules.minSemPercent === null || (semComp ? 100 >= rule.passRules.minSemPercent : true);
    const bestBand =
      minSemOk && maxTotal >= rule.passRules.minTotalPercent
        ? [...passBands].reverse().find((b) => maxTotal >= b.minPercent)
        : undefined;
    return {
      subject: subj,
      internalSum,
      semComp,
      maxTotal,
      maxPoint: bestBand ? bestBand.gradePoint : 0,
    };
  });

  const maxPossibleSgpa = calculateSgpa(
    maxOutcomes.map((m) => ({ credits: m.subject.credits, gradePoint: m.maxPoint, included: true })),
    rule.roundingDecimals,
  );

  // Evenly distribute required grade point across all graded subjects, raising to feasible bands
  const targetWeightedSum = targetSgpa * totalCredits;
  const allocated = maxOutcomes.map((m) => ({
    ...m,
    assignedBand: passBands.find((b) => b.gradePoint >= Math.min(Math.ceil(targetSgpa), m.maxPoint)) ?? passBands[0],
  }));

  // Respect individual subject maxPoint cap
  for (const item of allocated) {
    if (item.assignedBand.gradePoint > item.maxPoint) {
      item.assignedBand =
        [...passBands].reverse().find((b) => b.gradePoint <= item.maxPoint) ?? passBands[0];
    }
  }

  // Iteratively step up subjects with headroom until targetWeightedSum is met
  let currentSum = allocated.reduce((acc, a) => acc + a.subject.credits * a.assignedBand.gradePoint, 0);
  let guard = 0;
  while (currentSum < targetWeightedSum - 1e-6 && guard < 100) {
    guard += 1;
    let stepped = false;
    // Prefer higher-credit subjects with headroom for smallest mark jump
    const candidates = allocated
      .filter((a) => {
        const next = passBands.find((b) => b.gradePoint > a.assignedBand.gradePoint && b.gradePoint <= a.maxPoint);
        return Boolean(next);
      })
      .sort((a, b) => b.subject.credits - a.subject.credits || b.internalSum - a.internalSum);

    if (candidates.length === 0) break;
    const chosen = candidates[0];
    const nextBand = passBands.find((b) => b.gradePoint > chosen.assignedBand.gradePoint && b.gradePoint <= chosen.maxPoint)!;
    currentSum += chosen.subject.credits * (nextBand.gradePoint - chosen.assignedBand.gradePoint);
    chosen.assignedBand = nextBand;
    stepped = true;
    if (!stepped) break;
  }

  // Also try stepping down subjects if we significantly overshoot
  guard = 0;
  while (guard < 100) {
    guard += 1;
    const reducible = allocated
      .map((a) => {
        const prev = [...passBands].reverse().find((b) => b.gradePoint < a.assignedBand.gradePoint);
        return { a, prev };
      })
      .filter((x) => x.prev && currentSum - x.a.subject.credits * (x.a.assignedBand.gradePoint - x.prev.gradePoint) >= targetWeightedSum - 1e-6)
      .sort((x, y) => x.a.internalSum - y.a.internalSum);

    if (reducible.length === 0) break;
    const pick = reducible[0];
    currentSum -= pick.a.subject.credits * (pick.a.assignedBand.gradePoint - pick.prev!.gradePoint);
    pick.a.assignedBand = pick.prev!;
  }

  const achievable = currentSum >= targetWeightedSum - 1e-6 && targetSgpa <= maxGradePoint;

  const requirements: TargetSemRequirement[] = allocated.map((a) => {
    const semComp = a.semComp;
    const requiredTotal = a.assignedBand.minPercent;
    if (!semComp) {
      return {
        subjectId: a.subject.id,
        code: a.subject.code,
        name: a.subject.name,
        credits: a.subject.credits,
        semMaxMarks: 0,
        semWeightPercent: 0,
        currentInternalContribution: roundTo(a.internalSum, 2),
        requiredTotalPercent: requiredTotal,
        requiredSemMarks: null,
        requiredGradeLabel: a.assignedBand.label,
        requiredGradePoint: a.assignedBand.gradePoint,
        achievable: a.internalSum >= requiredTotal,
        note: 'No SEM component in this assessment scheme.',
      };
    }

    const neededWeightFromSem = Math.max(0, requiredTotal - a.internalSum);
    let rawNeeded = (neededWeightFromSem / semComp.weightPercent) * semComp.maxMarks;
    if (rule.passRules.minSemPercent !== null) {
      const minSemMarks = (rule.passRules.minSemPercent / 100) * semComp.maxMarks;
      rawNeeded = Math.max(rawNeeded, minSemMarks);
    }
    const roundedNeeded = Math.ceil(rawNeeded);
    const subjAchievable = rawNeeded <= semComp.maxMarks;
    const note = !subjAchievable
      ? `Requires ${roundedNeeded}/${semComp.maxMarks}, exceeding maximum SEM marks.`
      : rawNeeded <= 0
        ? `Target band met on internal marks alone (still subject to SEM pass rule).`
        : rule.mode === 'relative'
          ? `Estimated using illustrative absolute cutoffs; relative target depends on final cohort.`
          : `Needs at least ${roundedNeeded}/${semComp.maxMarks} in SEM.`;

    return {
      subjectId: a.subject.id,
      code: a.subject.code,
      name: a.subject.name,
      credits: a.subject.credits,
      semMaxMarks: semComp.maxMarks,
      semWeightPercent: semComp.weightPercent,
      currentInternalContribution: roundTo(a.internalSum, 2),
      requiredTotalPercent: requiredTotal,
      requiredSemMarks: roundTo(Math.max(0, roundedNeeded), 1),
      requiredGradeLabel: a.assignedBand.label,
      requiredGradePoint: a.assignedBand.gradePoint,
      achievable: subjAchievable,
      note,
    };
  });

  const summary = achievable
    ? `Target SGPA ${targetSgpa.toFixed(2)} is reachable under current illustrative cutoffs (max possible: ${maxPossibleSgpa?.toFixed(2) ?? 'N/A'}).`
    : `Target SGPA ${targetSgpa.toFixed(2)} exceeds the maximum achievable SGPA (${maxPossibleSgpa?.toFixed(2) ?? 'N/A'}) from current internal marks and configured rules.`;

  return {
    targetSgpa: roundTo(targetSgpa, 2),
    achievable,
    maxPossibleSgpa,
    currentEstimatedSgpa: estimatedSgpa,
    summary,
    requirements,
  };
}

/**
 * Compares saved Stage 4 post-exam estimate (or any selected baseline stage) against Stage 5 official results.
 */
export function compareEstimateVsActual(
  semester: SemesterRecord,
  baselineSnapshot: StageSnapshot | null,
  official: OfficialResultRecord,
  subjects: SubjectDefinition[],
  roundingDecimals = 2,
): EstimateVsActualSummary {
  const estBySubj = new Map((baselineSnapshot?.subjectOutcomes ?? []).map((o) => [o.subjectId, o]));
  const actBySubj = new Map(official.subjects.map((o) => [o.subjectId, o]));

  let accurate = 0;
  let estimatedHigher = 0;
  let estimatedLower = 0;
  let missingData = 0;

  const rows: EstimateVsActualRow[] = subjects.map((subj) => {
    const est = estBySubj.get(subj.id);
    const act = actBySubj.get(subj.id);
    if (!subj.isGraded || act?.status === 'non_graded') {
      return {
        subjectId: subj.id,
        code: subj.code,
        name: subj.name,
        credits: subj.credits,
        isGraded: false,
        postExamTotalPercent: est?.totalPercent ?? null,
        estimatedGrade: est?.estimatedGrade ?? null,
        estimatedGradePoint: null,
        actualGrade: act?.actualGrade ?? null,
        actualGradePoint: null,
        gradePointDelta: null,
        classification: 'non_graded',
      };
    }

    const estPt = est?.estimatedGradePoint ?? null;
    const actPt = act?.actualGradePoint ?? null;
    if (estPt === null || actPt === null) {
      missingData += 1;
      return {
        subjectId: subj.id,
        code: subj.code,
        name: subj.name,
        credits: subj.credits,
        isGraded: true,
        postExamTotalPercent: est?.totalPercent ?? null,
        estimatedGrade: est?.estimatedGrade ?? null,
        estimatedGradePoint: estPt,
        actualGrade: act?.actualGrade ?? null,
        actualGradePoint: actPt,
        gradePointDelta: null,
        classification: 'missing_data',
      };
    }

    const delta = roundTo(actPt - estPt, 2);
    let classification: EstimateVsActualRow['classification'] = 'accurate';
    if (delta === 0) {
      accurate += 1;
      classification = 'accurate';
    } else if (delta < 0) {
      estimatedHigher += 1;
      classification = 'estimated_higher';
    } else {
      estimatedLower += 1;
      classification = 'estimated_lower';
    }

    return {
      subjectId: subj.id,
      code: subj.code,
      name: subj.name,
      credits: subj.credits,
      isGraded: true,
      postExamTotalPercent: est?.totalPercent ?? null,
      estimatedGrade: est?.estimatedGrade ?? null,
      estimatedGradePoint: estPt,
      actualGrade: act?.actualGrade ?? null,
      actualGradePoint: actPt,
      gradePointDelta: delta,
      classification,
    };
  });

  const estimatedSgpa = baselineSnapshot?.estimatedSgpa ?? null;
  const actualSgpa = official.officialSgpa ?? official.computedSgpaFromPoints;
  const sgpaDelta =
    estimatedSgpa !== null && actualSgpa !== null ? roundTo(actualSgpa - estimatedSgpa, roundingDecimals) : null;

  return {
    semesterId: semester.id,
    semesterNumber: semester.semesterNumber,
    baselineStage: baselineSnapshot?.stage ?? 4,
    estimatedSgpa,
    actualSgpa,
    sgpaDelta,
    rows,
    counts: { accurate, estimatedHigher, estimatedLower, missingData },
    isSynthetic: semester.isSynthetic || official.isSynthetic,
  };
}
