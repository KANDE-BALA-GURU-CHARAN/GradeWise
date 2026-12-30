import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Plus, Save, ScanLine, Trash2 } from 'lucide-react';
import type {
  AssessmentKey,
  BranchOption,
  CourseMode,
  EnrichedSemester,
  ScreenId,
  StudentProfile,
  SubjectMarkRecord,
} from '../types';
import { api } from '../lib/api';
import { EmptyState, KindTag, PageHeader, SectionCard } from './ui';

interface OverviewViewProps {
  user: StudentProfile;
  branches: BranchOption[];
  semesters: EnrichedSemester[];
  selectedSemesterId: string | null;
  onSelectSemester: (id: string) => void;
  onSemesterUpdated: (sem: EnrichedSemester) => void;
  onNavigate: (screen: ScreenId) => void;
  onOpenImport?: () => void;
  importRevision?: number;
  registerFlushHandler?: (fn: (() => Promise<void>) | null) => void;
}

interface ComponentSpec {
  key: AssessmentKey;
  label: string;
  maxMarks: number;
  weightPercent: number;
  hint?: string;
}

function getComponentsForMode(mode: CourseMode): ComponentSpec[] {
  if (mode === 'lab') {
    return [
      { key: 'lab', label: 'Lab Internals', maxMarks: 40, weightPercent: 40 },
      { key: 'sem', label: 'SEM', maxMarks: 100, weightPercent: 60 },
    ];
  }
  return [
    { key: 'cat1', label: 'CAT 1', maxMarks: 45, weightPercent: 15 },
    { key: 'cat2', label: 'CAT 2', maxMarks: 45, weightPercent: 15 },
    { key: 'abl', label: 'ABL', maxMarks: 30, weightPercent: 30, hint: 'raw marks (no weight reduction)' },
    { key: 'sem', label: 'SEM', maxMarks: 100, weightPercent: 40 },
  ];
}

/**
 * Strip all non-numeric characters (letters, symbols, minus, plus, 'e')
 * and immediately clamp values greater than maxMarks down to maxMarks.
 */
function sanitizeAndClampInput(raw: string, maxMarks: number): { text: string; num: number | null } {
  let cleaned = raw.replace(/[^0-9.]/g, '');
  const dotParts = cleaned.split('.');
  if (dotParts.length > 2) {
    cleaned = `${dotParts[0]}.${dotParts.slice(1).join('')}`;
  }
  if (cleaned === '' || cleaned === '.') {
    return { text: '', num: null };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return { text: '', num: null };
  }
  if (parsed > maxMarks) {
    return { text: String(maxMarks), num: maxMarks };
  }
  return { text: cleaned, num: parsed };
}

function getLiveGradeFromPercent(pct: number | null, semPct: number | null): { grade: string; point: number } | null {
  if (pct === null) return null;
  if (semPct !== null && semPct < 35) return { grade: 'F', point: 0 };
  if (pct >= 90) return { grade: 'A+', point: 10 };
  if (pct >= 80) return { grade: 'A', point: 9 };
  if (pct >= 70) return { grade: 'B+', point: 8 };
  if (pct >= 60) return { grade: 'B', point: 7 };
  if (pct >= 50) return { grade: 'C+', point: 6 };
  if (pct >= 40) return { grade: 'C', point: 5 };
  if (pct >= 35) return { grade: 'D', point: 3 };
  if (pct >= 30) return { grade: 'E', point: 2 };
  return { grade: 'F', point: 0 };
}

function computeLiveSubjectPreview(entry: SubjectMarkRecord, mode: CourseMode) {
  const comps = getComponentsForMode(mode);
  let availWt = 0;
  let earnedWt = 0;
  let semPct: number | null = null;
  let enteredCount = 0;
  const missingLabels: string[] = [];
  for (const c of comps) {
    const val = entry.marks[c.key]?.value;
    if (val === null || val === undefined || !Number.isFinite(val)) {
      missingLabels.push(c.label);
      continue;
    }
    enteredCount += 1;
    const clamped = Math.max(0, Math.min(c.maxMarks, val));
    availWt += c.weightPercent;
    earnedWt += (clamped / c.maxMarks) * c.weightPercent;
    if (c.key === 'sem') semPct = (clamped / c.maxMarks) * 100;
  }
  const totalCount = comps.length;
  const isComplete = totalCount > 0 && missingLabels.length === 0;
  if (!isComplete || availWt === 0) {
    return { percent: null, gradeObj: null, enteredCount, totalCount, missingLabels };
  }
  const pct = Math.round((earnedWt / availWt) * 10000) / 100;
  return {
    percent: pct,
    gradeObj: getLiveGradeFromPercent(pct, semPct),
    enteredCount,
    totalCount,
    missingLabels,
  };
}

export function OverviewView({
  user,
  branches,
  semesters,
  selectedSemesterId,
  onSelectSemester,
  onSemesterUpdated,
  onNavigate,
  onOpenImport,
  importRevision = 0,
  registerFlushHandler,
}: OverviewViewProps) {
  // Strictly cap displayed semesters to 1..presentSemester (never show future semesters)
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

  const [draft, setDraft] = useState<SubjectMarkRecord[]>([]);
  // Keep raw text mirror for decimal typing like "12." without losing trailing dot
  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftRef = useRef<SubjectMarkRecord[]>(draft);
  const dirtyRef = useRef<boolean>(dirty);
  const activeSemRef = useRef<EnrichedSemester | null>(activeSemester);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  draftRef.current = draft;
  dirtyRef.current = dirty;
  activeSemRef.current = activeSemester;

  // Add custom subject form
  const [addingSubject, setAddingSubject] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCredits, setNewCredits] = useState('3');
  const [newMode, setNewMode] = useState<CourseMode>('regular');
  const [addingBusy, setAddingBusy] = useState(false);

  const isPastSemester = activeSemester ? activeSemester.semesterNumber < user.presentSemester : false;

  // Initialize draft when switching semester (or when subject list changes)
  const subjectIdsKey = activeSemester ? activeSemester.subjects.map((s) => s.id).join(',') : '';
  useEffect(() => {
    if (!activeSemester) {
      setDraft([]);
      setRawInputs({});
      setDirty(false);
      return;
    }
    const entries: SubjectMarkRecord[] = activeSemester.subjects.map((sub) => {
      const existing = activeSemester.draftEntries.find((d) => d.subjectId === sub.id);
      const defaultMode: CourseMode = sub.category === 'Laboratory' ? 'lab' : 'regular';
      if (existing) {
        return {
          ...structuredClone(existing),
          courseMode: existing.courseMode === 'lab' ? 'lab' : existing.courseMode === 'regular' ? 'regular' : defaultMode,
        };
      }
      return {
        subjectId: sub.id,
        customCode: sub.code,
        customName: sub.name,
        customCredits: sub.credits,
        courseMode: defaultMode,
        marks: {},
        status: (sub.isGraded ? 'graded' : 'non_graded') as SubjectMarkRecord['status'],
        attemptNumber: 1,
      };
    });
    const nextRaw: Record<string, string> = {};
    for (const e of entries) {
      (['cat1', 'cat2', 'abl', 'lab', 'sem'] as AssessmentKey[]).forEach((k) => {
        const val = e.marks[k]?.value;
        if (val !== null && val !== undefined) {
          nextRaw[`${e.subjectId}:${k}`] = String(val);
        }
      });
    }
    setDraft(entries);
    setRawInputs(nextRaw);
    setDirty(false);
    setMessage(null);
    setError(null);
    if (entries.length === 0) {
      setAddingSubject(true);
    }
  }, [activeSemester?.id, subjectIdsKey, importRevision]);

  const commitSave = useCallback(
    async (silent = false) => {
      const sem = activeSemRef.current;
      if (!sem || !dirtyRef.current) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setSaving(true);
      setError(null);
      try {
        const past = sem.semesterNumber < user.presentSemester;
        const res = await api.saveDraft(sem.id, draftRef.current, past ? 5 : sem.currentStage);
        onSemesterUpdated(res.semester);
        setDirty(false);
        if (!silent) setMessage('Marks saved and Grade Predictor updated.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save marks.');
      } finally {
        setSaving(false);
      }
    },
    [onSemesterUpdated, user.presentSemester],
  );

  // Register flush handler so sidebar navigation saves pending marks BEFORE switching screens
  useEffect(() => {
    if (!registerFlushHandler) return;
    registerFlushHandler(async () => {
      if (dirtyRef.current) {
        await commitSave(true);
      }
    });
    return () => registerFlushHandler(null);
  }, [commitSave, registerFlushHandler]);

  // Debounced autosave (400ms after student stops typing)
  useEffect(() => {
    if (!dirty || !activeSemester) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void commitSave(true);
    }, 450);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [dirty, draft, activeSemester?.id, commitSave]);

  const branch = branches.find((b) => b.id === user.branchId);

  function updateEntryField(
    subjectId: string,
    patch: Partial<Pick<SubjectMarkRecord, 'customCode' | 'customName' | 'customCredits'>>,
  ) {
    setDraft((prev) => prev.map((e) => (e.subjectId === subjectId ? { ...e, ...patch } : e)));
    setDirty(true);
    setMessage(null);
  }

  function selectCourseMode(subjectId: string, nextMode: CourseMode) {
    setDraft((prev) =>
      prev.map((e) => {
        if (e.subjectId !== subjectId) return e;
        if (e.courseMode === nextMode) return e;
        // Keep marks strictly valid for the newly selected mode
        const nextComps = getComponentsForMode(nextMode);
        const nextMarks = { ...e.marks };
        for (const c of nextComps) {
          const existing = nextMarks[c.key];
          if (existing?.value !== null && existing?.value !== undefined && existing.value > c.maxMarks) {
            nextMarks[c.key] = { ...existing, value: c.maxMarks };
            setRawInputs((r) => ({ ...r, [`${subjectId}:${c.key}`]: String(c.maxMarks) }));
          }
        }
        return { ...e, courseMode: nextMode, marks: nextMarks };
      }),
    );
    setDirty(true);
    setMessage(null);
  }

  function handleMarkChange(
    subjectId: string,
    key: AssessmentKey,
    raw: string,
    maxMarks: number,
    defaultKind: 'actual' | 'estimate',
  ) {
    const { text, num } = sanitizeAndClampInput(raw, maxMarks);
    setRawInputs((prev) => ({ ...prev, [`${subjectId}:${key}`]: text }));
    setDraft((prev) =>
      prev.map((e) => {
        if (e.subjectId !== subjectId) return e;
        const current = e.marks[key];
        return {
          ...e,
          marks: {
            ...e.marks,
            [key]: { value: num, kind: current?.kind ?? defaultKind },
          },
        };
      }),
    );
    setDirty(true);
    setMessage(null);
  }

  function updateMarkKind(subjectId: string, key: AssessmentKey, kind: 'actual' | 'estimate') {
    setDraft((prev) =>
      prev.map((e) => {
        if (e.subjectId !== subjectId) return e;
        const current = e.marks[key] ?? { value: null, kind };
        return {
          ...e,
          marks: {
            ...e.marks,
            [key]: { value: current.value, kind },
          },
        };
      }),
    );
    setDirty(true);
    setMessage(null);
  }

  function setSubjectAllKind(subjectId: string, kind: 'actual' | 'estimate') {
    setDraft((prev) =>
      prev.map((e) => {
        if (e.subjectId !== subjectId) return e;
        const nextMarks = { ...e.marks };
        (['cat1', 'cat2', 'abl', 'lab', 'sem'] as AssessmentKey[]).forEach((k) => {
          nextMarks[k] = { value: nextMarks[k]?.value ?? null, kind };
        });
        return { ...e, marks: nextMarks };
      }),
    );
    setDirty(true);
    setMessage(null);
  }

  async function handleGoToPredictor() {
    if (dirtyRef.current) {
      await commitSave(true);
    }
    onNavigate('predictor');
  }

  async function handleSelectSem(id: string) {
    if (dirtyRef.current) {
      await commitSave(true);
    }
    onSelectSemester(id);
  }

  async function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSemester || !newCode.trim() || !newName.trim()) return;
    setAddingBusy(true);
    setError(null);
    try {
      if (dirtyRef.current) await commitSave(true);
      const { num: cr } = sanitizeAndClampInput(newCredits, 10);
      const res = await api.addSubject(activeSemester.id, {
        code: newCode.trim().toUpperCase(),
        name: newName.trim().toUpperCase(),
        credits: cr ?? 3,
        courseMode: newMode,
      });
      onSemesterUpdated(res.semester);
      setNewCode('');
      setNewName('');
      setNewCredits('3');
      setNewMode('regular');
      setAddingSubject(false);
      setMessage('Subject added to semester. Enter your marks below or add another subject.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add subject.');
    } finally {
      setAddingBusy(false);
    }
  }

  async function handleDeleteSubject(subjectId: string) {
    if (!activeSemester) return;
    setError(null);
    try {
      const res = await api.deleteSubject(activeSemester.id, subjectId);
      onSemesterUpdated(res.semester);
      setMessage('Subject removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove subject.');
    }
  }

  // Live SGPA across draft (instant feedback while typing!)
  const liveSgpa = useMemo(() => {
    let num = 0;
    let den = 0;
    for (const e of draft) {
      const mode: CourseMode = e.courseMode ?? 'regular';
      const { gradeObj } = computeLiveSubjectPreview(e, mode);
      const cr = e.customCredits ?? 0;
      if (gradeObj && cr > 0) {
        num += gradeObj.point * cr;
        den += cr;
      }
    }
    return den > 0 ? num / den : null;
  }, [draft]);

  if (visibleSemesters.length === 0) {
    return (
      <EmptyState
        title="No semesters available yet"
        description="Check your Present Semester inside Profile Details to load your semester list."
      />
    );
  }

  const pastCount = Math.max(0, user.presentSemester - 1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={
          pastCount > 0
            ? `Showing Sem 1–${user.presentSemester} for ${user.program} ${branch?.abbreviation ?? ''}. Earlier semesters (Sem 1–${pastCount}) already have results out. Add your subjects manually and enter marks below.`
            : `Showing Semester 1 only for ${user.program} ${branch?.abbreviation ?? ''}. Add your subjects manually with course code, name, credits, and Regular / Lab exam type.`
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void commitSave(false)}
              disabled={saving || !dirty}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : dirty ? 'Save marks' : 'Saved'}
            </button>
            <button
              type="button"
              onClick={() => void handleGoToPredictor()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gw-border-strong bg-gw-surface px-3.5 py-2 text-xs font-medium text-gw-text hover:bg-gw-surface-hover transition-colors cursor-pointer"
            >
              View Grade Predictor
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />

      {/* Dynamic semester selector strictly capped 1..presentSemester */}
      <SectionCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gw-muted">
              Select Semester (1 to {user.presentSemester})
            </p>
            <p className="text-xs text-gw-muted mt-0.5">
              Future semesters after Sem {user.presentSemester} stay hidden. Marks autosave and clamp automatically to max values.
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wider text-gw-muted">
              {isPastSemester ? 'Recorded SGPA' : 'Estimated SGPA'}
            </p>
            <p className="text-2xl font-bold text-gw-accent tabular-nums leading-none mt-0.5">
              {liveSgpa !== null ? liveSgpa.toFixed(2) : '—'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {visibleSemesters.map((sem) => {
            const isActive = sem.id === activeSemester?.id;
            const isCurrent = sem.semesterNumber === user.presentSemester;
            return (
              <button
                key={sem.id}
                type="button"
                onClick={() => void handleSelectSem(sem.id)}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'border-gw-accent bg-gw-accent-soft'
                    : 'border-gw-border bg-gw-surface-2 hover:bg-gw-surface-hover'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-sm font-semibold text-gw-text whitespace-nowrap">
                    Sem {sem.semesterNumber}
                  </span>
                  <KindTag
                    kind={isCurrent ? 'estimate' : 'actual'}
                    label={isCurrent ? 'Current' : 'Results out'}
                  />
                </div>
                <p className="mt-1 text-[11px] text-gw-muted truncate">
                  {isCurrent ? 'Actual & expected marks' : 'Optional actual scores'}
                </p>
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* Weight reminder & Add subject button */}
      {activeSemester && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            isPastSemester
              ? 'border-gw-actual/30 bg-gw-actual-soft text-gw-text'
              : 'border-gw-border bg-gw-surface-2 text-gw-muted'
          }`}
        >
          <span>
            <strong className="font-semibold text-gw-text">Marks & Weights:</strong> Regular — CAT-1 (45→15), CAT-2 (45→15), ABL (30/30, raw), SEM (100→40) · total 100. Lab — Lab Internals (40/40), SEM (100→60).
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex items-center gap-1 rounded-lg border border-gw-accent/40 bg-gw-accent-soft px-2.5 py-1 text-xs font-semibold text-gw-accent hover:bg-gw-accent/20 whitespace-nowrap cursor-pointer"
              >
                <ScanLine className="h-3.5 w-3.5" />
                Scan / Paste Result
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddingSubject((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-gw-border-strong bg-gw-surface px-2.5 py-1 text-xs font-medium text-gw-text hover:bg-gw-surface-hover whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add subject
            </button>
          </div>
        </div>
      )}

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

      {/* Empty semester notice when student hasn't added any subjects yet */}
      {activeSemester && activeSemester.subjects.length === 0 && (
        <div className="rounded-xl border border-gw-border bg-gw-surface-2/70 px-4 py-3 text-xs text-gw-muted">
          No subjects added for <strong className="text-gw-text">Semester {activeSemester.semesterNumber}</strong> yet.
          Enter your course code, subject name, credits, and choose <strong className="text-gw-text">Regular</strong> or{' '}
          <strong className="text-gw-text">Lab</strong> below.
        </div>
      )}

      {/* Inline add subject form with Regular / Lab buttons */}
      {addingSubject && activeSemester && (
        <SectionCard className="border-gw-accent/40">
          <form onSubmit={handleAddSubject} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-gw-muted mb-1" htmlFor="new-sub-code">
                Course Code
              </label>
              <input
                id="new-sub-code"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                placeholder="Enter course code"
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-1.5 text-sm text-gw-text uppercase tabular-nums focus:outline-none focus:border-gw-accent"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-gw-muted mb-1" htmlFor="new-sub-name">
                Subject Name
              </label>
              <input
                id="new-sub-name"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter subject name"
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-1.5 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-gw-muted mb-1" htmlFor="new-sub-credits">
                Credits
              </label>
              <input
                id="new-sub-credits"
                type="text"
                inputMode="decimal"
                value={newCredits}
                onChange={(e) => setNewCredits(sanitizeAndClampInput(e.target.value, 10).text)}
                placeholder="Credits"
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-1.5 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
              />
            </div>
            <div className="sm:col-span-3">
              <span className="block text-[11px] font-medium text-gw-muted mb-1">Exam Type</span>
              <div className="inline-flex rounded-lg border border-gw-border bg-gw-surface-2 p-0.5 w-full">
                <button
                  type="button"
                  onClick={() => setNewMode('regular')}
                  aria-pressed={newMode === 'regular'}
                  className={`flex-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    newMode === 'regular' ? 'bg-gw-accent text-white' : 'text-gw-muted hover:text-gw-text'
                  }`}
                >
                  Regular
                </button>
                <button
                  type="button"
                  onClick={() => setNewMode('lab')}
                  aria-pressed={newMode === 'lab'}
                  className={`flex-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    newMode === 'lab' ? 'bg-gw-accent text-white' : 'text-gw-muted hover:text-gw-text'
                  }`}
                >
                  Lab
                </button>
              </div>
            </div>
            <div className="sm:col-span-12 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingSubject(false)}
                className="rounded-lg border border-gw-border px-3 py-1.5 text-xs font-medium text-gw-muted hover:text-gw-text cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingBusy}
                className="rounded-lg bg-gw-accent px-3.5 py-1.5 text-xs font-medium text-white hover:bg-gw-accent-hover disabled:opacity-50 cursor-pointer"
              >
                {addingBusy ? 'Adding...' : 'Add to semester'}
              </button>
            </div>
          </form>
        </SectionCard>
      )}

      {/* Subject cards */}
      {activeSemester && (
        <div className="space-y-4">
          {activeSemester.subjects.map((sub) => {
            const entry = draft.find((d) => d.subjectId === sub.id);
            if (!entry) return null;
            const mode: CourseMode = entry.courseMode === 'lab' ? 'lab' : 'regular';
            const components = getComponentsForMode(mode);
            const { gradeObj, enteredCount, totalCount, missingLabels } =
              computeLiveSubjectPreview(entry, mode);
            const defaultKind: 'actual' | 'estimate' = isPastSemester ? 'actual' : 'estimate';

            return (
              <SectionCard key={sub.id} className="p-4 sm:p-5">
                {/* Editable Subject identity + Regular/Lab toggle + quick Actual/Expected */}
                <div className="flex flex-col gap-3 pb-3.5 border-b border-gw-border">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-medium uppercase tracking-wider text-gw-muted mb-1">
                        Course Code
                      </label>
                      <input
                        type="text"
                        value={entry.customCode ?? sub.code}
                        onChange={(e) =>
                          updateEntryField(sub.id, { customCode: e.target.value.toUpperCase() })
                        }
                        aria-label={`Course code for ${sub.name}`}
                        className="w-full rounded-lg border border-gw-border bg-gw-canvas px-2.5 py-1.5 text-xs font-semibold text-gw-text uppercase tabular-nums focus:outline-none focus:border-gw-accent"
                      />
                    </div>
                    <div className="sm:col-span-7">
                      <label className="block text-[10px] font-medium uppercase tracking-wider text-gw-muted mb-1">
                        Subject Name
                      </label>
                      <input
                        type="text"
                        value={entry.customName ?? sub.name}
                        onChange={(e) => updateEntryField(sub.id, { customName: e.target.value })}
                        aria-label={`Subject name for ${sub.code}`}
                        className="w-full rounded-lg border border-gw-border bg-gw-canvas px-2.5 py-1.5 text-xs font-semibold text-gw-text focus:outline-none focus:border-gw-accent"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-medium uppercase tracking-wider text-gw-muted mb-1">
                        Credits
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={String(entry.customCredits ?? sub.credits)}
                        onChange={(e) => {
                          const { num } = sanitizeAndClampInput(e.target.value, 10);
                          updateEntryField(sub.id, { customCredits: num ?? 0 });
                        }}
                        aria-label={`Credits for ${sub.code}`}
                        className="w-full rounded-lg border border-gw-border bg-gw-canvas px-2.5 py-1.5 text-xs font-semibold text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                      />
                    </div>
                  </div>

                  {/* Row 2: Regular / Lab toggles + All Actual / All Expected + Est. Grade */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-gw-muted">Exam Type:</span>
                      <div className="inline-flex rounded-lg border border-gw-border-strong bg-gw-surface-2 p-0.5 gap-0.5">
                        <button
                          type="button"
                          onClick={() => selectCourseMode(sub.id, 'regular')}
                          aria-pressed={mode === 'regular'}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            mode === 'regular'
                              ? 'bg-gw-accent text-white'
                              : 'text-gw-muted hover:text-gw-text'
                          }`}
                        >
                          Regular
                        </button>
                        <button
                          type="button"
                          onClick={() => selectCourseMode(sub.id, 'lab')}
                          aria-pressed={mode === 'lab'}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            mode === 'lab'
                              ? 'bg-gw-accent text-white'
                              : 'text-gw-muted hover:text-gw-text'
                          }`}
                        >
                          Lab
                        </button>
                      </div>
                      <span className="hidden md:inline text-[11px] text-gw-muted">
                        {mode === 'lab'
                          ? 'Lab Internals + SEM'
                          : 'CAT 1 + CAT 2 + ABL + SEM'}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="inline-flex rounded-lg border border-gw-border bg-gw-surface-2 p-0.5">
                        <button
                          type="button"
                          onClick={() => setSubjectAllKind(sub.id, 'actual')}
                          className="rounded-md px-2 py-1 text-[11px] font-medium text-gw-actual hover:bg-gw-actual-soft transition-colors whitespace-nowrap cursor-pointer"
                        >
                          All Actual
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubjectAllKind(sub.id, 'estimate')}
                          className="rounded-md px-2 py-1 text-[11px] font-medium text-gw-estimate hover:bg-gw-estimate-soft transition-colors whitespace-nowrap cursor-pointer"
                        >
                          All Expected
                        </button>
                      </div>

                      <div className="text-right min-w-[92px]">
                        <p className="text-[10px] uppercase tracking-wider text-gw-muted">
                          Est. Grade
                        </p>
                        <p
                          className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                            gradeObj ? 'text-gw-text' : 'text-gw-muted'
                          }`}
                          title={
                            missingLabels.length > 0
                              ? `Enter ${missingLabels.join(', ')} to calculate grade`
                              : undefined
                          }
                        >
                          {gradeObj
                            ? `${gradeObj.grade} (${gradeObj.point})`
                            : enteredCount > 0
                              ? `Pending (${enteredCount}/${totalCount})`
                              : '—'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteSubject(sub.id)}
                        aria-label={`Remove ${entry.customCode ?? sub.code}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gw-muted hover:text-gw-danger hover:bg-gw-danger-soft cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Assessment components with strict numeric sanitizing + auto-clamping + live weight math */}
                <div
                  className={`pt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 ${
                    components.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-2'
                  }`}
                >
                  {components.map((comp) => {
                    const m = entry.marks[comp.key];
                    const kind = m?.kind ?? defaultKind;
                    const inputKey = `${sub.id}:${comp.key}`;
                    const valueStr =
                      rawInputs[inputKey] !== undefined
                        ? rawInputs[inputKey]
                        : m?.value === null || m?.value === undefined
                          ? ''
                          : String(m.value);
                    const earnedWeight =
                      m?.value !== null && m?.value !== undefined && comp.maxMarks > 0
                        ? (Math.min(comp.maxMarks, m.value) / comp.maxMarks) * comp.weightPercent
                        : null;

                    return (
                      <div
                        key={comp.key}
                        className="rounded-lg border border-gw-border bg-gw-surface-2/70 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-medium text-gw-text truncate">
                            {comp.label}
                          </span>
                          <span className="text-[10px] text-gw-muted tabular-nums whitespace-nowrap">
                            max {comp.maxMarks}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={valueStr}
                            onChange={(e) =>
                              handleMarkChange(
                                sub.id,
                                comp.key,
                                e.target.value,
                                comp.maxMarks,
                                defaultKind,
                              )
                            }
                            placeholder={`0–${comp.maxMarks}`}
                            aria-label={`${comp.label} score for ${entry.customCode ?? sub.code}`}
                            className="w-full min-w-0 rounded-md border border-gw-border-strong bg-gw-canvas px-2 py-1.5 text-sm font-semibold text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateMarkKind(
                                sub.id,
                                comp.key,
                                kind === 'actual' ? 'estimate' : 'actual',
                              )
                            }
                            title="Click to toggle Actual vs Expected"
                            className={`rounded-md px-2 py-1.5 text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              kind === 'actual'
                                ? 'bg-gw-actual-soft text-gw-actual border-gw-actual/40'
                                : 'bg-gw-estimate-soft text-gw-estimate border-gw-estimate/40'
                            }`}
                          >
                            {kind === 'actual' ? 'Actual' : 'Expected'}
                          </button>
                        </div>

                        <p className="mt-1.5 text-[10px] text-gw-muted tabular-nums truncate" title={comp.hint}>
                          {earnedWeight !== null
                            ? `${m?.value}/${comp.maxMarks} → ${earnedWeight.toFixed(1)} / ${comp.weightPercent} wt`
                            : `Weight: ${comp.weightPercent} wt${comp.hint ? ` · ${comp.hint}` : ''}`}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
