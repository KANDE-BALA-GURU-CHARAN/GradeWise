import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Save, ScanLine } from 'lucide-react';
import type { EnrichedSemester, ScreenId, StudentProfile } from '../types';
import { api } from '../lib/api';
import { EmptyState, KindTag, PageHeader, SectionCard } from './ui';

interface EstimateVsActualViewProps {
  user: StudentProfile;
  semesters: EnrichedSemester[];
  selectedSemesterId: string | null;
  onSelectSemester: (id: string) => void;
  onSemesterUpdated: (sem: EnrichedSemester) => void;
  onOpenAnalyzerComparison: () => void;
  onOpenImport?: () => void;
  onNavigate: (screen: ScreenId) => void;
}

const OFFICIAL_GRADES: Array<{ label: string; point: number }> = [
  { label: 'A+', point: 10 },
  { label: 'A', point: 9 },
  { label: 'B+', point: 8 },
  { label: 'B', point: 7 },
  { label: 'C+', point: 6 },
  { label: 'C', point: 5 },
  { label: 'D', point: 3 },
  { label: 'E', point: 2 },
  { label: 'F', point: 0 },
];

export function EstimateVsActualView({
  user,
  semesters,
  selectedSemesterId,
  onSelectSemester,
  onSemesterUpdated,
  onOpenAnalyzerComparison,
  onOpenImport,
  onNavigate,
}: EstimateVsActualViewProps) {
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

  const [entries, setEntries] = useState<
    Record<string, { grade: string; point: string }>
  >({});
  const [officialSgpaInput, setOfficialSgpaInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSemester) return;
    const map: Record<string, { grade: string; point: string }> = {};
    activeSemester.subjects.forEach((sub) => {
      const existing = activeSemester.officialResult?.subjects.find((o) => o.subjectId === sub.id);
      map[sub.id] = {
        grade: existing?.actualGrade ?? '',
        point:
          existing?.actualGradePoint !== null && existing?.actualGradePoint !== undefined
            ? String(existing.actualGradePoint)
            : '',
      };
    });
    setEntries(map);
    setOfficialSgpaInput(
      activeSemester.officialResult?.officialSgpa != null
        ? String(activeSemester.officialResult.officialSgpa)
        : '',
    );
    setMessage(null);
    setError(null);
  }, [activeSemester?.id, activeSemester?.officialResult?.enteredAt]);

  if (!activeSemester) {
    return (
      <EmptyState
        title="No semesters available"
        description="Add subjects and marks in Overview first."
      />
    );
  }

  function handleGradePick(subjectId: string, grade: string) {
    const matched = OFFICIAL_GRADES.find((g) => g.label === grade);
    setEntries((prev) => ({
      ...prev,
      [subjectId]: {
        grade,
        point: matched ? String(matched.point) : '',
      },
    }));
    setMessage(null);
  }

  async function handleSaveOfficial() {
    if (!activeSemester) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const subjects = activeSemester.subjects.map((sub) => {
        const row = entries[sub.id] ?? { grade: '', point: '' };
        const pt = row.point.trim() === '' ? null : Number(row.point);
        return {
          subjectId: sub.id,
          actualGrade: row.grade || null,
          actualGradePoint: pt !== null && Number.isFinite(pt) ? pt : null,
          status: sub.isGraded ? (row.grade === 'F' ? 'failed' : 'graded') : 'non_graded',
          attemptNumber: 1,
        };
      });
      const sgpaVal = officialSgpaInput.trim() === '' ? null : Number(officialSgpaInput);
      const res = await api.saveOfficialResult(activeSemester.id, {
        subjects,
        officialSgpa: sgpaVal !== null && Number.isFinite(sgpaVal) ? sgpaVal : null,
      });
      onSemesterUpdated(res.semester);
      setMessage('Official results saved. Original Overview estimates remain preserved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save official results.');
    } finally {
      setSaving(false);
    }
  }

  const comparison = activeSemester.comparison;
  const estMap = new Map(
    activeSemester.activeCalculation.subjectOutcomes.map((o) => [o.subjectId, o]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estimate vs Actual"
        description="Compare your expected grades from Overview against the official results once released. Your original estimates are never overwritten."
        actions={
          <>
            <select
              value={activeSemester.id}
              onChange={(e) => onSelectSemester(e.target.value)}
              aria-label="Select semester to compare"
              className="rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-2 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
            >
              {visibleSemesters.map((s) => (
                <option key={s.id} value={s.id}>
                  Semester {s.semesterNumber}
                  {s.semesterNumber === user.presentSemester ? ' (Current)' : ' (Results out)'}
                </option>
              ))}
            </select>
            {onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gw-accent/40 bg-gw-accent-soft px-3 py-2 text-xs font-semibold text-gw-accent hover:bg-gw-accent/20 cursor-pointer"
              >
                <ScanLine className="h-3.5 w-3.5" />
                Scan Result
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAnalyzerComparison}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover cursor-pointer"
            >
              Analyze Rights & Wrongs
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />

      {/* SGPA Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SectionCard className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-gw-muted font-medium">
            Expected SGPA (Overview)
          </p>
          <p className="mt-1 text-2xl font-bold text-gw-estimate tabular-nums">
            {activeSemester.activeCalculation.estimatedSgpa !== null
              ? activeSemester.activeCalculation.estimatedSgpa.toFixed(2)
              : '—'}
          </p>
        </SectionCard>
        <SectionCard className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-gw-muted font-medium">
            Official SGPA
          </p>
          <p className="mt-1 text-2xl font-bold text-gw-actual tabular-nums">
            {comparison?.actualSgpa !== null && comparison?.actualSgpa !== undefined
              ? comparison.actualSgpa.toFixed(2)
              : 'Pending'}
          </p>
        </SectionCard>
        <SectionCard className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-gw-muted font-medium">
            Difference (Actual − Est.)
          </p>
          <p className="mt-1 text-2xl font-bold text-gw-text tabular-nums">
            {comparison?.sgpaDelta !== null && comparison?.sgpaDelta !== undefined
              ? `${comparison.sgpaDelta >= 0 ? '+' : ''}${comparison.sgpaDelta.toFixed(2)}`
              : '—'}
          </p>
        </SectionCard>
      </div>

      {message && (
        <div className="rounded-lg border border-gw-actual/30 bg-gw-actual-soft px-3.5 py-2 text-xs text-gw-actual flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-gw-danger/40 bg-gw-danger-soft px-3.5 py-2 text-xs text-gw-danger">
          {error}
        </div>
      )}

      {/* Side-by-side comparison and official entry */}
      <SectionCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-gw-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-gw-text">
              Semester {activeSemester.semesterNumber} — Expected vs Official Grades
            </h2>
            <p className="text-xs text-gw-muted mt-0.5">
              Enter your official university grade once results are announced.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="off-sgpa" className="text-xs text-gw-muted whitespace-nowrap">
              Official SGPA:
            </label>
            <input
              id="off-sgpa"
              type="number"
              min="0"
              max="10"
              step="0.01"
              value={officialSgpaInput}
              onChange={(e) => setOfficialSgpaInput(e.target.value)}
              placeholder="0.00–10.00"
              className="w-24 rounded-lg border border-gw-border-strong bg-gw-canvas px-2.5 py-1.5 text-xs font-semibold text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
            />
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveOfficial}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-gw-accent-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Actual'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-gw-border bg-gw-surface-2">
                <th className="py-2.5 px-5 text-[11px] font-semibold uppercase tracking-wider text-gw-muted">
                  Subject
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center whitespace-nowrap">
                  Expected (Overview)
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center whitespace-nowrap">
                  Actual Grade
                </th>
                <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center whitespace-nowrap">
                  Outcome
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gw-border">
              {activeSemester.subjects.map((sub) => {
                const est = estMap.get(sub.id);
                const row = entries[sub.id] ?? { grade: '', point: '' };
                const actualPt = row.point.trim() === '' ? null : Number(row.point);
                const estPt = est?.estimatedGradePoint ?? null;
                let tag: React.ReactNode = <KindTag kind="neutral" label="Pending" />;
                if (actualPt !== null && estPt !== null) {
                  if (actualPt === estPt) tag = <KindTag kind="actual" label="Right" />;
                  else if (actualPt < estPt)
                    tag = <KindTag kind="danger" label={`-${estPt - actualPt} pt`} />;
                  else tag = <KindTag kind="estimate" label={`+${actualPt - estPt} pt`} />;
                }

                return (
                  <tr key={sub.id} className="hover:bg-gw-surface-2/40">
                    <td className="py-3 px-5 min-w-[190px]">
                      <p className="text-sm font-semibold text-gw-text uppercase leading-snug">
                        {est?.name ?? sub.name}
                      </p>
                      <p className="text-xs text-gw-muted tabular-nums">
                        {est?.code ?? sub.code} · {est?.credits ?? sub.credits} cr
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap text-sm font-semibold text-gw-estimate tabular-nums">
                      {est?.estimatedGrade ? `${est.estimatedGrade} (${est.estimatedGradePoint})` : '—'}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <select
                        value={row.grade}
                        onChange={(e) => handleGradePick(sub.id, e.target.value)}
                        aria-label={`Official grade for ${sub.code}`}
                        className="rounded-lg border border-gw-border-strong bg-gw-canvas px-2.5 py-1 text-xs font-semibold text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                      >
                        <option value="">Select</option>
                        {OFFICIAL_GRADES.map((g) => (
                          <option key={g.label} value={g.label}>
                            {g.label} ({g.point})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">{tag}</td>
                  </tr>
                );
              })}
              {activeSemester.subjects.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-10 px-6 text-center">
                    <p className="text-sm font-medium text-gw-text">
                      No subjects added for Semester {activeSemester.semesterNumber} yet
                    </p>
                    <p className="mt-1 text-xs text-gw-muted">
                      Add your subjects manually in Overview to compare expected and official grades here.
                    </p>
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      {onOpenImport && (
                        <button
                          type="button"
                          onClick={onOpenImport}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover cursor-pointer"
                        >
                          <ScanLine className="h-3.5 w-3.5" />
                          Scan / Paste Result
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate('overview')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gw-border-strong bg-gw-surface px-3.5 py-2 text-xs font-medium text-gw-text hover:bg-gw-surface-hover cursor-pointer"
                      >
                        Go to Overview
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
