import React, { useEffect, useMemo } from 'react';
import { ArrowRight, RotateCcw, TrendingUp, AlertTriangle } from 'lucide-react';
import type {
  BranchOption,
  EnrichedSemester,
  ScreenId,
  StudentProfile,
  TargetPlanState,
  TargetSubjectDraft,
} from '../types';
import { ResultSheetCard } from './ResultSheetCard';
import { EmptyState, KindTag, PageHeader, SectionCard } from './ui';

interface TargetSgpaViewProps {
  user: StudentProfile;
  branches: BranchOption[];
  semesters: EnrichedSemester[];
  selectedSemesterId: string | null;
  onSelectSemester: (id: string) => void;
  targetPlan: TargetPlanState | null;
  onChangeTargetPlan: (plan: TargetPlanState) => void;
  onNavigate: (screen: ScreenId) => void;
}

const GRADE_OPTIONS = [
  { label: 'A+', point: 10, minPercent: 90 },
  { label: 'A', point: 9, minPercent: 80 },
  { label: 'B+', point: 8, minPercent: 70 },
  { label: 'B', point: 7, minPercent: 60 },
  { label: 'C+', point: 6, minPercent: 50 },
  { label: 'C', point: 5, minPercent: 40 },
  { label: 'D', point: 3, minPercent: 35 },
  { label: 'E', point: 2, minPercent: 30 },
  { label: 'F', point: 0, minPercent: 0 },
];

function computeWeightedSgpa(subjects: TargetSubjectDraft[]): number | null {
  let num = 0;
  let den = 0;
  subjects.forEach((s) => {
    if (s.credits > 0) {
      num += s.gradePoint * s.credits;
      den += s.credits;
    }
  });
  return den > 0 ? Number((num / den).toFixed(2)) : null;
}

export function TargetSgpaView({
  user,
  branches,
  semesters,
  selectedSemesterId,
  onSelectSemester,
  targetPlan,
  onChangeTargetPlan,
  onNavigate,
}: TargetSgpaViewProps) {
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

  function buildInitialPlan(sem: EnrichedSemester, desiredSgpa = 8.5): TargetPlanState {
    const subjects: TargetSubjectDraft[] = sem.activeCalculation.subjectOutcomes.map((o) => {
      const currentPt = o.estimatedGradePoint ?? 8;
      const gradeObj = GRADE_OPTIONS.find((g) => g.point === currentPt) ?? GRADE_OPTIONS[2];
      return {
        subjectId: o.subjectId,
        code: o.code,
        name: o.name,
        credits: o.credits,
        gradeLabel: gradeObj.label,
        gradePoint: gradeObj.point,
        roughScorePercent: o.totalPercent !== null ? Math.round(o.totalPercent) : gradeObj.minPercent,
      };
    });
    return { semesterId: sem.id, targetSgpa: desiredSgpa, subjects };
  }

  useEffect(() => {
    if (!activeSemester) return;
    if (!targetPlan || targetPlan.semesterId !== activeSemester.id) {
      const current = activeSemester.activeCalculation.estimatedSgpa ?? 7.5;
      onChangeTargetPlan(buildInitialPlan(activeSemester, Math.min(10, Number((current + 0.5).toFixed(1)))));
    }
  }, [activeSemester?.id]);

  if (!activeSemester || !targetPlan || targetPlan.semesterId !== activeSemester.id) {
    return (
      <EmptyState
        title="Loading Target Grade calculator..."
        description="Enter subjects in Overview first if this semester is empty."
      />
    );
  }

  if (activeSemester.subjects.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Target Grade"
          description="Safe what-if scratchpad calculator. Add your subjects manually in Overview first to set target grades."
          actions={
            <select
              value={activeSemester.id}
              onChange={(e) => onSelectSemester(e.target.value)}
              aria-label="Select semester for target grade"
              className="rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-2 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
            >
              {visibleSemesters.map((s) => (
                <option key={s.id} value={s.id}>
                  Semester {s.semesterNumber}
                </option>
              ))}
            </select>
          }
        />
        <EmptyState
          title={`No subjects added for Semester ${activeSemester.semesterNumber} yet`}
          description="Add your course codes, subject names, credits, and exam types manually in Overview before running target grade simulations."
          action={
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-4 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover cursor-pointer"
            >
              Go to Overview
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        />
      </div>
    );
  }

  const simulatedSgpa = computeWeightedSgpa(targetPlan.subjects);
  const currentOutcomes = new Map(
    activeSemester.activeCalculation.subjectOutcomes.map((o) => [o.subjectId, o]),
  );

  function handleSubjectGradeChange(subjectId: string, gradeLabel: string) {
    if (!targetPlan) return;
    const found = GRADE_OPTIONS.find((g) => g.label === gradeLabel);
    if (!found) return;
    const updated = targetPlan.subjects.map((s) =>
      s.subjectId === subjectId
        ? { ...s, gradeLabel: found.label, gradePoint: found.point, roughScorePercent: found.minPercent }
        : s,
    );
    onChangeTargetPlan({ ...targetPlan, subjects: updated });
  }

  function handleApplyAutoTarget(desired: number) {
    if (!targetPlan) return;
    const roundedTarget = Math.min(10, Math.max(5, Math.round(desired)));
    const targetGradeObj = GRADE_OPTIONS.find((g) => g.point === roundedTarget) ?? GRADE_OPTIONS[1];
    const upperObj = GRADE_OPTIONS.find((g) => g.point === Math.min(10, roundedTarget + 1)) ?? targetGradeObj;

    // Give higher-credit subjects the upper grade first to achieve desired SGPA naturally
    const sortedIds = [...targetPlan.subjects]
      .sort((a, b) => b.credits - a.credits)
      .map((s) => s.subjectId);

    const updated = targetPlan.subjects.map((s) => ({
      ...s,
      gradeLabel: targetGradeObj.label,
      gradePoint: targetGradeObj.point,
      roughScorePercent: targetGradeObj.minPercent,
    }));

    for (const id of sortedIds) {
      const calc = computeWeightedSgpa(updated);
      if (calc !== null && calc >= desired) break;
      const idx = updated.findIndex((u) => u.subjectId === id);
      if (idx >= 0 && updated[idx].credits > 0) {
        updated[idx] = {
          ...updated[idx],
          gradeLabel: upperObj.label,
          gradePoint: upperObj.point,
          roughScorePercent: upperObj.minPercent,
        };
      }
    }

    onChangeTargetPlan({ ...targetPlan, targetSgpa: desired, subjects: updated });
  }

  // Classify subjects: Already strong vs Improve first
  const strongSubjects = targetPlan.subjects.filter((s) => {
    const cur = currentOutcomes.get(s.subjectId);
    const curPt = cur?.estimatedGradePoint ?? 0;
    return curPt >= s.gradePoint && curPt >= 8;
  });
  const improveSubjects = targetPlan.subjects.filter((s) => {
    const cur = currentOutcomes.get(s.subjectId);
    const curPt = cur?.estimatedGradePoint ?? 0;
    return curPt < s.gradePoint;
  });

  const sheetRows = targetPlan.subjects.map((s) => {
    const cur = currentOutcomes.get(s.subjectId);
    const diff = cur?.estimatedGradePoint != null ? s.gradePoint - cur.estimatedGradePoint : null;
    return {
      id: s.subjectId,
      name: s.name,
      code: s.code,
      grade: s.gradeLabel,
      gradePoint: s.gradePoint,
      credits: s.credits,
      note:
        diff === null
          ? 'What-if grade'
          : diff > 0
            ? `Needs +${diff} grade point${diff > 1 ? 's' : ''}`
            : diff === 0
              ? 'Already on target'
              : 'Above current target',
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Target Grade"
        description="Safe what-if scratchpad calculator. Test rough or target grades here without changing your saved marks in Overview."
        actions={
          <>
            <select
              value={activeSemester.id}
              onChange={(e) => onSelectSemester(e.target.value)}
              aria-label="Select semester for target grade"
              className="rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-2 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
            >
              {visibleSemesters.map((s) => (
                <option key={s.id} value={s.id}>
                  Semester {s.semesterNumber}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onChangeTargetPlan(buildInitialPlan(activeSemester, targetPlan.targetSgpa))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-2 text-xs font-medium text-gw-text hover:bg-gw-surface-hover cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset from Overview
            </button>
            <button
              type="button"
              onClick={() => onNavigate('analyzer')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover cursor-pointer"
            >
              Open Performance Analyzer
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />

      {/* Interactive calculator controls */}
      <SectionCard className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-gw-border">
          <div>
            <label htmlFor="target-sgpa-slider" className="text-sm font-semibold text-gw-text">
              Desired Target SGPA:{' '}
              <span className="text-gw-accent tabular-nums">{targetPlan.targetSgpa.toFixed(1)}</span>
            </label>
            <p className="text-xs text-gw-muted mt-0.5">
              Slide to auto-suggest grades across high-credit subjects, or pick individual grades below.
            </p>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-64">
            <input
              id="target-sgpa-slider"
              type="range"
              min="5"
              max="10"
              step="0.1"
              value={targetPlan.targetSgpa}
              onChange={(e) => handleApplyAutoTarget(Number(e.target.value))}
              className="w-full accent-[#e07b67]"
            />
            <span className="text-xs font-semibold text-gw-text tabular-nums w-8 text-right">
              10.0
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {targetPlan.subjects.map((sub) => {
            const cur = currentOutcomes.get(sub.subjectId);
            const curPt = cur?.estimatedGradePoint;
            const gap = curPt !== null && curPt !== undefined ? sub.gradePoint - curPt : null;
            return (
              <div
                key={sub.subjectId}
                className="flex items-center justify-between gap-3 rounded-lg border border-gw-border bg-gw-surface-2 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-gw-text truncate uppercase">
                    {sub.name}
                  </p>
                  <p className="text-[11px] text-gw-muted tabular-nums">
                    {sub.code} · {sub.credits} cr · Now:{' '}
                    {cur?.estimatedGrade ? `${cur.estimatedGrade} (${cur.estimatedGradePoint})` : '—'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {gap !== null && gap > 0 ? (
                    <KindTag kind="estimate" label={`+${gap} pt`} />
                  ) : curPt !== null && curPt !== undefined && curPt >= 8 ? (
                    <KindTag kind="actual" label="Strong" />
                  ) : null}
                  <select
                    value={sub.gradeLabel}
                    onChange={(e) => handleSubjectGradeChange(sub.subjectId, e.target.value)}
                    aria-label={`Target grade for ${sub.code}`}
                    className="rounded-md border border-gw-border-strong bg-gw-canvas px-2 py-1 text-xs font-semibold text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                  >
                    {GRADE_OPTIONS.map((g) => (
                      <option key={g.label} value={g.label}>
                        {g.label} ({g.point})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* Strengths vs needs improvement summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SectionCard>
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="h-4 w-4 text-gw-estimate shrink-0" />
            <h2 className="text-sm font-semibold text-gw-text">
              Where to improve ({improveSubjects.length})
            </h2>
          </div>
          {improveSubjects.length === 0 ? (
            <p className="text-xs text-gw-muted">
              Your current Overview grades already meet or exceed every target you set here.
            </p>
          ) : (
            <ul className="space-y-2">
              {improveSubjects.map((s) => {
                const cur = currentOutcomes.get(s.subjectId);
                return (
                  <li key={s.subjectId} className="text-xs flex items-center justify-between gap-2">
                    <span className="text-gw-text font-medium truncate">
                      {s.code} — {s.name}
                    </span>
                    <span className="text-gw-estimate font-semibold whitespace-nowrap tabular-nums">
                      {cur?.estimatedGrade ?? '—'} → {s.gradeLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard>
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp className="h-4 w-4 text-gw-actual shrink-0" />
            <h2 className="text-sm font-semibold text-gw-text">
              Already strong ({strongSubjects.length})
            </h2>
          </div>
          {strongSubjects.length === 0 ? (
            <p className="text-xs text-gw-muted">
              Enter your current marks in Overview to highlight strong subjects automatically.
            </p>
          ) : (
            <ul className="space-y-2">
              {strongSubjects.map((s) => {
                const cur = currentOutcomes.get(s.subjectId);
                return (
                  <li key={s.subjectId} className="text-xs flex items-center justify-between gap-2">
                    <span className="text-gw-text font-medium truncate">
                      {s.code} — {s.name}
                    </span>
                    <span className="text-gw-actual font-semibold whitespace-nowrap tabular-nums">
                      {cur?.estimatedGrade} ({cur?.estimatedGradePoint})
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      {/* Exact same Result Sheet outcome as Grade Predictor */}
      <ResultSheetCard
        title="Target Grade Sheet (What-If Simulation)"
        subtitle="Scratchpad target outcome — does not alter your saved Overview marks"
        badgeKind="neutral"
        badgeLabel="What-If Simulation"
        studentName={user.name}
        hallTicketNo={user.hallTicketNo}
        program={user.program || 'B.Tech'}
        branchAbbreviation={branch?.abbreviation ?? user.branchId.toUpperCase()}
        branchFullName={branch?.name}
        semesterNumber={activeSemester.semesterNumber}
        rows={sheetRows}
        sgpa={simulatedSgpa}
        footnote="Calculator simulation only. Adjusting grades here helps plan study priorities and does not modify your official or saved Overview records."
      />
    </div>
  );
}
