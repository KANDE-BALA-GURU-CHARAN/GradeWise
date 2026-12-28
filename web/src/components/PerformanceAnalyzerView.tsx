import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, TrendingUp } from 'lucide-react';
import type { EnrichedSemester, ScreenId, StudentProfile, TargetPlanState } from '../types';
import { EmptyState, KindTag, PageHeader, SectionCard } from './ui';

interface PerformanceAnalyzerViewProps {
  user: StudentProfile;
  semesters: EnrichedSemester[];
  selectedSemesterId: string | null;
  onSelectSemester: (id: string) => void;
  targetPlan: TargetPlanState | null;
  defaultMode?: 'target' | 'comparison';
  onNavigate: (screen: ScreenId) => void;
}

export function PerformanceAnalyzerView({
  user,
  semesters,
  selectedSemesterId,
  onSelectSemester,
  targetPlan,
  defaultMode = 'target',
  onNavigate,
}: PerformanceAnalyzerViewProps) {
  const [mode, setMode] = useState<'target' | 'comparison'>(defaultMode);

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

  if (!activeSemester) {
    return (
      <EmptyState
        title="No semester data yet"
        description="Add subjects and marks in Overview to analyze strengths and gaps."
      />
    );
  }

  // Target Gap data
  const targetMap = new Map(
    targetPlan && targetPlan.semesterId === activeSemester.id
      ? targetPlan.subjects.map((s) => [s.subjectId, s])
      : [],
  );

  const targetChartData = activeSemester.activeCalculation.subjectOutcomes.map((o) => {
    const tgt = targetMap.get(o.subjectId);
    const currentPt = o.estimatedGradePoint ?? 0;
    const targetPt = tgt ? tgt.gradePoint : Math.min(10, Math.max(currentPt, 8));
    return {
      code: o.code,
      name: o.name,
      current: currentPt,
      target: targetPt,
      gap: targetPt - currentPt,
      currentGrade: o.estimatedGrade ?? '—',
      targetGrade: tgt?.gradeLabel ?? (targetPt >= 9 ? 'A+' : 'A'),
    };
  });

  const needsImprovement = targetChartData.filter((d) => d.gap > 0);
  const alreadyStrong = targetChartData.filter((d) => d.gap <= 0 && d.current >= 8);

  // Estimate vs Actual comparison data
  const comparisonRows = activeSemester.comparison?.rows ?? [];
  const comparisonChartData = comparisonRows.map((r) => ({
    code: r.code,
    name: r.name,
    expected: r.estimatedGradePoint ?? 0,
    actual: r.actualGradePoint ?? 0,
    delta: r.gradePointDelta ?? 0,
    classification: r.classification,
    estimatedGrade: r.estimatedGrade ?? '—',
    actualGrade: r.actualGrade ?? '—',
  }));

  const trendData = visibleSemesters.map((s) => ({
    semester: `Sem ${s.semesterNumber}`,
    expectedSgpa: s.activeCalculation.estimatedSgpa ?? undefined,
    officialSgpa:
      s.officialResult?.officialSgpa ?? s.officialResult?.computedSgpaFromPoints ?? undefined,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Performance Analyzer"
        description="Spot where you are strong, where you need to improve for your target grade, and where your estimates were right or off."
        actions={
          <select
            value={activeSemester.id}
            onChange={(e) => onSelectSemester(e.target.value)}
            aria-label="Select semester for analysis"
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

      {/* Mode Switcher */}
      <div className="inline-flex rounded-xl border border-gw-border bg-gw-surface p-1 gap-1">
        <button
          type="button"
          onClick={() => setMode('target')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'target'
              ? 'bg-gw-accent text-white'
              : 'text-gw-muted hover:text-gw-text hover:bg-gw-surface-2'
          }`}
        >
          Target Gap Analysis
        </button>
        <button
          type="button"
          onClick={() => setMode('comparison')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'comparison'
              ? 'bg-gw-accent text-white'
              : 'text-gw-muted hover:text-gw-text hover:bg-gw-surface-2'
          }`}
        >
          Estimate vs Actual Analysis
        </button>
      </div>

      {mode === 'target' ? (
        targetChartData.length === 0 ? (
          <EmptyState
            title={`No subjects added for Semester ${activeSemester.semesterNumber} yet`}
            description="Add your subjects manually in Overview first to see strengths, target gaps, and grade comparisons."
            action={
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="rounded-lg bg-gw-accent px-4 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover cursor-pointer"
              >
                Go to Overview
              </button>
            }
          />
        ) : (
        <>
          <SectionCard>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-semibold text-gw-text">
                  Current vs Target Grade Points (Sem {activeSemester.semesterNumber})
                </h2>
                <p className="text-xs text-gw-muted mt-0.5">
                  {targetPlan && targetPlan.semesterId === activeSemester.id
                    ? `Comparing Overview marks against your Target Grade plan (${targetPlan.targetSgpa.toFixed(1)} SGPA goal).`
                    : 'Set custom grades in Target Grade to personalize this comparison.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('target')}
                className="text-xs font-medium text-gw-accent hover:underline cursor-pointer"
              >
                Edit Target Grade
              </button>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={targetChartData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--gw-border)" />
                  <XAxis dataKey="code" tick={{ fill: 'var(--gw-muted)', fontSize: 11 }} />
                  <YAxis domain={[0, 10]} tick={{ fill: 'var(--gw-muted)', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--gw-surface)',
                      border: '1px solid var(--gw-border-strong)',
                      borderRadius: 8,
                      fontSize: 12,
                      color: 'var(--gw-text)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="current" name="Current (Est.)" fill="#34d399" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="target" name="Target Goal" fill="#e07b67" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SectionCard>
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="h-4 w-4 text-gw-estimate shrink-0" />
                <h3 className="text-sm font-semibold text-gw-text">
                  Subjects to improve ({needsImprovement.length})
                </h3>
              </div>
              {needsImprovement.length === 0 ? (
                <p className="text-xs text-gw-muted">
                  You are already on pace with every target grade for this semester.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {needsImprovement.map((d) => (
                    <li key={d.code} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-gw-text font-medium truncate">
                        {d.code} · {d.name}
                      </span>
                      <KindTag kind="estimate" label={`Need +${d.gap} pt (${d.targetGrade})`} />
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard>
              <div className="flex items-center gap-2 mb-3">
                <TrendingUp className="h-4 w-4 text-gw-actual shrink-0" />
                <h3 className="text-sm font-semibold text-gw-text">
                  Strong subjects ({alreadyStrong.length})
                </h3>
              </div>
              {alreadyStrong.length === 0 ? (
                <p className="text-xs text-gw-muted">
                  Once your marks reach A (8) or above, strong subjects appear here.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {alreadyStrong.map((d) => (
                    <li key={d.code} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-gw-text font-medium truncate">
                        {d.code} · {d.name}
                      </span>
                      <KindTag kind="actual" label={`${d.currentGrade} (${d.current})`} />
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </>
        )
      ) : (
        <>
          {activeSemester.comparison && comparisonRows.length > 0 ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <SectionCard className="p-4">
                  <p className="text-[11px] uppercase tracking-wider text-gw-muted font-medium">
                    Right Predictions
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gw-actual tabular-nums">
                    {activeSemester.comparison.counts.accurate}
                  </p>
                  <p className="text-xs text-gw-muted mt-0.5">Matched official grade</p>
                </SectionCard>
                <SectionCard className="p-4">
                  <p className="text-[11px] uppercase tracking-wider text-gw-muted font-medium">
                    Estimated Higher
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gw-danger tabular-nums">
                    {activeSemester.comparison.counts.estimatedHigher}
                  </p>
                  <p className="text-xs text-gw-muted mt-0.5">Actual came in lower</p>
                </SectionCard>
                <SectionCard className="p-4">
                  <p className="text-[11px] uppercase tracking-wider text-gw-muted font-medium">
                    Estimated Lower
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gw-estimate tabular-nums">
                    {activeSemester.comparison.counts.estimatedLower}
                  </p>
                  <p className="text-xs text-gw-muted mt-0.5">Beat your own forecast</p>
                </SectionCard>
              </div>

              <SectionCard>
                <h2 className="text-base font-semibold text-gw-text mb-1">
                  Expected vs Official Grade Points (Sem {activeSemester.semesterNumber})
                </h2>
                <p className="text-xs text-gw-muted mb-4">
                  See exactly which subjects matched your estimate and where actual results differed.
                </p>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={comparisonChartData}
                      margin={{ top: 8, right: 12, left: -12, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--gw-border)" />
                      <XAxis dataKey="code" tick={{ fill: 'var(--gw-muted)', fontSize: 11 }} />
                      <YAxis domain={[0, 10]} tick={{ fill: 'var(--gw-muted)', fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--gw-surface)',
                          border: '1px solid var(--gw-border-strong)',
                          borderRadius: 8,
                          fontSize: 12,
                          color: 'var(--gw-text)',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="expected" name="Expected" fill="#fbbf24" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="actual" name="Actual Official" fill="#34d399" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </SectionCard>

              <SectionCard>
                <div className="flex items-center gap-2 mb-3">
                  <CheckCircle2 className="h-4 w-4 text-gw-accent shrink-0" />
                  <h3 className="text-sm font-semibold text-gw-text">Rights & Wrongs Breakdown</h3>
                </div>
                <div className="divide-y divide-gw-border">
                  {comparisonChartData.map((r) => (
                    <div
                      key={r.code}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-gw-text">
                        {r.code} — {r.name}
                      </span>
                      <div className="flex items-center gap-2 whitespace-nowrap tabular-nums">
                        <span className="text-gw-muted">
                          Est: <strong className="text-gw-text">{r.estimatedGrade}</strong> · Actual:{' '}
                          <strong className="text-gw-text">{r.actualGrade}</strong>
                        </span>
                        <KindTag
                          kind={
                            r.classification === 'accurate'
                              ? 'actual'
                              : r.classification === 'estimated_higher'
                                ? 'danger'
                                : r.classification === 'estimated_lower'
                                  ? 'estimate'
                                  : 'neutral'
                          }
                          label={
                            r.classification === 'accurate'
                              ? 'Right'
                              : r.classification === 'estimated_higher'
                                ? 'Est. too high'
                                : r.classification === 'estimated_lower'
                                  ? 'Scored higher'
                                  : 'Pending'
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </>
          ) : (
            <EmptyState
              title={`No official results entered for Sem ${activeSemester.semesterNumber} yet`}
              description="Enter your official university grades in Estimate vs Actual to review where your predictions were right or off."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('comparison')}
                  className="rounded-lg bg-gw-accent px-4 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover cursor-pointer"
                >
                  Open Estimate vs Actual
                </button>
              }
            />
          )}

          {/* Multi-semester SGPA trend across visible semesters only */}
          {trendData.length > 1 && (
            <SectionCard>
              <h2 className="text-base font-semibold text-gw-text mb-1">
                SGPA Trend (Sem 1–{user.presentSemester})
              </h2>
              <p className="text-xs text-gw-muted mb-4">
                Comparing your expected and official SGPA across semesters so far.
              </p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--gw-border)" />
                    <XAxis dataKey="semester" tick={{ fill: 'var(--gw-muted)', fontSize: 11 }} />
                    <YAxis domain={[0, 10]} tick={{ fill: 'var(--gw-muted)', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--gw-surface)',
                        border: '1px solid var(--gw-border-strong)',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'var(--gw-text)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="expectedSgpa"
                      name="Expected SGPA"
                      stroke="#fbbf24"
                      strokeWidth={2}
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      dataKey="officialSgpa"
                      name="Official SGPA"
                      stroke="#34d399"
                      strokeWidth={2}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
