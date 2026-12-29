import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import type { BranchOption, EnrichedSemester, ScreenId, StudentProfile } from '../types';
import { ResultSheetCard } from './ResultSheetCard';
import { EmptyState, PageHeader, SectionCard } from './ui';

interface GradePredictorViewProps {
  user: StudentProfile;
  branches: BranchOption[];
  semesters: EnrichedSemester[];
  selectedSemesterId: string | null;
  onSelectSemester: (id: string) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function GradePredictorView({
  user,
  branches,
  semesters,
  selectedSemesterId,
  onSelectSemester,
  onNavigate,
}: GradePredictorViewProps) {
  const [showDetails, setShowDetails] = useState(false);

  const visibleSemesters = useMemo(
    () =>
      semesters
        .filter((s) => s.semesterNumber >= 1 && s.semesterNumber <= user.presentSemester)
        .sort((a, b) => a.semesterNumber - b.semesterNumber),
    [semesters, user.presentSemester],
  );

  const activeSemester =
    visibleSemesters.find((s) => s.id === selectedSemesterId) ??
    visibleSemesters[visibleSemesters.length - 1] ??
    null;

  const branch = branches.find((b) => b.id === user.branchId);

  if (!activeSemester) {
    return (
      <EmptyState
        title="No semester selected"
        description="Add subjects and marks in Overview to see your expected grade sheet."
      />
    );
  }

  const COMPONENT_LABELS: Record<string, string> = {
    cat1: 'CAT-1',
    cat2: 'CAT-2',
    abl: 'ABL',
    lab: 'Lab Internals',
    sem: 'SEM',
  };

  const sheetRows = activeSemester.activeCalculation.subjectOutcomes.map((o) => {
    const hasAnyEntered = o.componentBreakdown.some((c) => c.rawMarks !== null);
    return {
      id: o.subjectId,
      name: o.name,
      code: o.code,
      grade: o.estimatedGrade,
      gradePoint: o.estimatedGradePoint,
      credits: o.credits,
      note:
        o.hasMissingComponents && hasAnyEntered
          ? `Incomplete — enter ${o.missingComponents.map((k) => COMPONENT_LABELS[k] ?? k.toUpperCase()).join(', ')}`
          : o.totalPercent === null
            ? 'No marks entered yet'
            : o.hasAnyEstimate
              ? `Expected score (${o.totalPercent.toFixed(1)}%)`
              : `All actual (${o.totalPercent.toFixed(1)}%)`,
    };
  });

  const hasAnyGrades = sheetRows.some((r) => r.grade !== null);
  const hasPartialMarks = activeSemester.activeCalculation.subjectOutcomes.some(
    (o) => o.hasMissingComponents && o.componentBreakdown.some((c) => c.rawMarks !== null),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Grade Predictor"
        description="Your expected grade sheet generated from the scores entered in Overview. Highest grade is A+ (10); there is no O grade."
        actions={
          <>
            <select
              value={activeSemester.id}
              onChange={(e) => onSelectSemester(e.target.value)}
              aria-label="Select semester for grade sheet"
              className="rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-2 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
            >
              {visibleSemesters.map((s) => (
                <option key={s.id} value={s.id}>
                  Semester {s.semesterNumber}
                  {s.semesterNumber === user.presentSemester ? ' (Current)' : ' (Results out)'}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onNavigate('target')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover transition-colors cursor-pointer"
            >
              Try Target Grade
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />

      {!hasAnyGrades && (
        <div className="rounded-xl border border-gw-border bg-gw-surface-2 px-4 py-3 text-xs text-gw-muted flex flex-wrap items-center justify-between gap-2">
          <span>
            {sheetRows.length === 0
              ? `No subjects added for Semester ${activeSemester.semesterNumber} yet. Add your subjects manually in Overview to generate your expected grade sheet.`
              : hasPartialMarks
                ? `Grades stay hidden until all exam marks are entered (CAT-1, CAT-2, ABL, SEM for Regular; Lab Internals, SEM for Lab). Complete the remaining marks in Overview.`
                : `No marks entered for Semester ${activeSemester.semesterNumber} yet. Enter all CAT, ABL, Lab, and SEM scores in Overview to calculate your expected grades.`}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-gw-accent font-semibold hover:underline whitespace-nowrap cursor-pointer"
          >
            Go to Overview →
          </button>
        </div>
      )}

      <ResultSheetCard
        title="Expected Grade Sheet (Unofficial Estimate)"
        subtitle={`${activeSemester.activeCalculation.ruleMode === 'relative' ? 'Bell-curve relative scale' : 'VVITU estimator scale (A+ = 10 to F = 0)'} · Academic Year ${activeSemester.academicYear}`}
        badgeKind="estimate"
        badgeLabel="Expected Estimate"
        studentName={user.name}
        hallTicketNo={user.hallTicketNo}
        program={user.program || 'B.Tech'}
        branchAbbreviation={branch?.abbreviation ?? user.branchId.toUpperCase()}
        branchFullName={branch?.name}
        semesterNumber={activeSemester.semesterNumber}
        rows={sheetRows}
        sgpa={activeSemester.activeCalculation.estimatedSgpa}
        footnote="Unofficial student calculator output. Highest grade is A+ (10); there is no O grade. Expected grades and SGPA are NOT original VVITU university results."
      />

      {/* Quiet collapsible assumptions disclosure */}
      <SectionCard className="p-0 overflow-hidden gw-no-print">
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-gw-surface-2 transition-colors cursor-pointer"
        >
          <span className="text-xs font-semibold text-gw-text">
            How this expected grade sheet was calculated
          </span>
          {showDetails ? (
            <ChevronUp className="h-4 w-4 text-gw-muted" />
          ) : (
            <ChevronDown className="h-4 w-4 text-gw-muted" />
          )}
        </button>
        {showDetails && (
          <div className="px-5 pb-4 pt-1 border-t border-gw-border text-xs text-gw-muted space-y-2">
            <p>
              Grading method:{' '}
              <strong className="text-gw-text">{activeSemester.activeCalculation.ruleName}</strong>.
            </p>
            <p>
              Marks & Weights: Regular (CAT-1: 45→15, CAT-2: 45→15, ABL: 30/30 raw, SEM: 100→60 — total 120 scaled to 100%) · Lab (Lab Internals: 40/40, SEM: 100→60 — total 100).
            </p>
            <p>
              Visit{' '}
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="text-gw-accent font-medium hover:underline cursor-pointer"
              >
                Rules of Grading
              </button>{' '}
              to review the full grade scale and bell-curve explanation.
            </p>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
