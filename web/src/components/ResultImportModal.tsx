import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  ScanLine,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CourseMode,
  CourseStatus,
  EnrichedSemester,
  ImportMode,
  ScannedMarks,
  ScannedResultPayload,
  ScannedSubjectItem,
  ScreenId,
  TargetPlanState,
  TargetSubjectDraft,
} from '../types';
import { api } from '../lib/api';

interface ResultImportModalProps {
  semesters: EnrichedSemester[];
  initialSemesterId: string | null;
  branchHint?: string;
  defaultImportMode?: ImportMode;
  onClose: () => void;
  onImported: (result: {
    semester: EnrichedSemester;
    targetPlan?: TargetPlanState;
    navigateTo?: ScreenId;
    analyzerMode?: 'target' | 'comparison';
  }) => void;
}

const GRADE_OPTIONS: Array<{ label: string; point: number; minPercent: number }> = [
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

const MAX_BINARY_BYTES = 3_500_000;
const MAX_TEXT_CHARS = 100_000;
const IMAGE_OR_PDF_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

function clampOptionalNumber(raw: string, max: number): number | null {
  let cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) cleaned = `${parts[0]}.${parts.slice(1).join('')}`;
  if (cleaned === '' || cleaned === '.') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(0, n));
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function inferDefaultTargetGrade(targetSgpa: number): { label: string; point: number; minPercent: number } {
  const rounded = Math.max(5, Math.min(10, Math.round(targetSgpa)));
  return GRADE_OPTIONS.find((g) => g.point === rounded) ?? GRADE_OPTIONS[1];
}

function buildTargetPlan(
  semester: EnrichedSemester,
  targetSgpa: number,
  targetGradesByCode: Record<string, string>,
): TargetPlanState {
  const fallback = inferDefaultTargetGrade(targetSgpa);
  const subjects: TargetSubjectDraft[] = semester.activeCalculation.subjectOutcomes.map((out) => {
    const chosenLabel = targetGradesByCode[out.code.toUpperCase()];
    const chosen = GRADE_OPTIONS.find((g) => g.label === chosenLabel) ?? fallback;
    return {
      subjectId: out.subjectId,
      code: out.code,
      name: out.name,
      credits: out.credits,
      gradeLabel: chosen.label,
      gradePoint: chosen.point,
      roughScorePercent: out.totalPercent !== null ? Math.round(out.totalPercent) : chosen.minPercent,
    };
  });
  return {
    semesterId: semester.id,
    targetSgpa: Math.max(5, Math.min(10, Math.round(targetSgpa * 100) / 100)),
    subjects,
  };
}

export function ResultImportModal({
  semesters,
  initialSemesterId,
  branchHint,
  defaultImportMode = 'both',
  onClose,
  onImported,
}: ResultImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<'input' | 'review' | 'done'>('input');
  const [inputTab, setInputTab] = useState<'file' | 'paste'>('file');
  const [targetSemesterId, setTargetSemesterId] = useState<string>(
    initialSemesterId && semesters.some((s) => s.id === initialSemesterId)
      ? initialSemesterId
      : semesters[semesters.length - 1]?.id ?? '',
  );

  // Step 1 inputs
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [selectedFileSize, setSelectedFileSize] = useState<number>(0);
  const [fileMimeType, setFileMimeType] = useState<string | null>(null);
  const [fileBase64, setFileBase64] = useState<string | null>(null);
  const [fileText, setFileText] = useState<string>('');
  const [pastedText, setPastedText] = useState<string>('');
  const [targetSgpaInput, setTargetSgpaInput] = useState<string>('');
  const [dragActive, setDragActive] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 2 reviewed data
  const [scanMeta, setScanMeta] = useState<ScannedResultPayload | null>(null);
  const [rows, setRows] = useState<ScannedSubjectItem[]>([]);
  const [targetGrades, setTargetGrades] = useState<Record<string, string>>({});
  const [importMode, setImportMode] = useState<ImportMode>(defaultImportMode);
  const [markKind, setMarkKind] = useState<'actual' | 'estimate'>('actual');
  const [officialSgpaDraft, setOfficialSgpaDraft] = useState<string>('');

  // Step 3 result summary
  const [summary, setSummary] = useState<{
    semester: EnrichedSemester;
    importedCount: number;
    marksImportedCount: number;
    officialImportedCount: number;
    targetPlan?: TargetPlanState;
  } | null>(null);

  const selectedSemester = useMemo(
    () => semesters.find((s) => s.id === targetSemesterId) ?? semesters[0] ?? null,
    [semesters, targetSemesterId],
  );

  const hasAnyMarksInRows = useMemo(
    () =>
      rows.some(
        (r) =>
          r.marks.cat1 !== null ||
          r.marks.cat2 !== null ||
          r.marks.abl !== null ||
          r.marks.lab !== null ||
          r.marks.sem !== null,
      ),
    [rows],
  );

  const hasAnyOfficialInRows = useMemo(
    () => rows.some((r) => r.actualGrade !== null || r.actualGradePoint !== null),
    [rows],
  );

  async function acceptFile(file: File) {
    setError(null);
    const nameLower = file.name.toLowerCase();
    const isTextSheet =
      nameLower.endsWith('.csv') ||
      nameLower.endsWith('.tsv') ||
      nameLower.endsWith('.txt') ||
      file.type.startsWith('text/');

    if (isTextSheet) {
      if (file.size > MAX_TEXT_CHARS * 2) {
        setError('Spreadsheet text file is too large. Export just one semester sheet and try again.');
        return;
      }
      const text = await file.text();
      if (!text.trim()) {
        setError('This file looks empty. Choose a file with marks or grades.');
        return;
      }
      setFileBase64(null);
      setFileMimeType(null);
      setFileText(text.slice(0, MAX_TEXT_CHARS));
      setSelectedFileName(file.name);
      setSelectedFileSize(file.size);
      return;
    }

    let resolvedMime = file.type;
    if (!resolvedMime) {
      if (nameLower.endsWith('.pdf')) resolvedMime = 'application/pdf';
      else if (nameLower.endsWith('.png')) resolvedMime = 'image/png';
      else if (nameLower.endsWith('.jpg') || nameLower.endsWith('.jpeg')) resolvedMime = 'image/jpeg';
      else if (nameLower.endsWith('.webp')) resolvedMime = 'image/webp';
    }

    if (!IMAGE_OR_PDF_TYPES.has(resolvedMime)) {
      setError('Supported files: PNG, JPG, WEBP, PDF, CSV, TSV, or TXT. For Excel/Sheets, export as CSV or copy-paste cells.');
      return;
    }

    if (file.size > MAX_BINARY_BYTES) {
      setError('File is larger than 3.5 MB. Crop or compress the image/PDF and try again.');
      return;
    }

    try {
      const b64 = await readFileAsBase64(file);
      setFileBase64(b64);
      setFileMimeType(resolvedMime);
      setFileText('');
      setSelectedFileName(file.name);
      setSelectedFileSize(file.size);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read the file.');
    }
  }

  async function handleScan() {
    setError(null);
    const combinedText = inputTab === 'paste' ? pastedText.trim() : fileText.trim();
    const sendFile = inputTab === 'file' && fileBase64 && fileMimeType;

    if (!sendFile && !combinedText) {
      setError(
        inputTab === 'file'
          ? 'Select a PNG, JPG, WEBP, PDF, or CSV marksheet first.'
          : 'Paste your marksheet or spreadsheet rows first.',
      );
      return;
    }

    setScanning(true);
    try {
      const res = await api.scanResult({
        fileDataBase64: sendFile ? fileBase64! : undefined,
        mimeType: sendFile ? fileMimeType! : undefined,
        pastedText: combinedText || undefined,
        semesterNumber: selectedSemester?.semesterNumber,
        branchHint,
      });

      if (res.subjects.length === 0) {
        setError('No subjects could be detected. Try a sharper screenshot, PDF, or paste the table text directly.');
        return;
      }

      setScanMeta(res);
      setRows(res.subjects);
      setOfficialSgpaDraft(res.student.sgpa !== null ? String(res.student.sgpa) : '');

      // Auto-select matching semester if student header detected one inside allowed range
      if (res.student.semesterNumber) {
        const matched = semesters.find((s) => s.semesterNumber === res.student.semesterNumber);
        if (matched) setTargetSemesterId(matched.id);
      }

      // Smart default destination based on what was actually found
      const detectedMarks = res.subjects.some(
        (r) =>
          r.marks.cat1 !== null ||
          r.marks.cat2 !== null ||
          r.marks.abl !== null ||
          r.marks.lab !== null ||
          r.marks.sem !== null,
      );
      const detectedOfficial = res.subjects.some(
        (r) => r.actualGrade !== null || r.actualGradePoint !== null,
      );
      if (defaultImportMode === 'official') {
        setImportMode('official');
      } else if (detectedMarks && detectedOfficial) {
        setImportMode('both');
      } else if (detectedOfficial && !detectedMarks) {
        setImportMode('official');
      } else {
        setImportMode('marks');
      }

      // Seed optional target grades if student entered Target SGPA before scanning
      const parsedTarget = Number(targetSgpaInput);
      if (Number.isFinite(parsedTarget) && parsedTarget >= 5 && parsedTarget <= 10) {
        const def = inferDefaultTargetGrade(parsedTarget);
        const map: Record<string, string> = {};
        res.subjects.forEach((s) => {
          map[s.code.toUpperCase()] = def.label;
        });
        setTargetGrades(map);
      } else {
        setTargetGrades({});
      }

      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan the document.');
    } finally {
      setScanning(false);
    }
  }

  function updateRow(index: number, patch: Partial<ScannedSubjectItem>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function updateRowMark(index: number, key: keyof ScannedMarks, raw: string, max: number) {
    const val = clampOptionalNumber(raw, max);
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, marks: { ...r.marks, [key]: val } } : r)),
    );
  }

  function updateRowGrade(index: number, label: string) {
    if (label === '') {
      updateRow(index, { actualGrade: null, actualGradePoint: null, status: 'graded' });
      return;
    }
    if (label === 'AB') {
      updateRow(index, { actualGrade: 'F', actualGradePoint: 0, status: 'absent' });
      return;
    }
    const found = GRADE_OPTIONS.find((g) => g.label === label);
    if (!found) return;
    const status: CourseStatus = found.point === 0 ? 'failed' : 'graded';
    updateRow(index, { actualGrade: found.label, actualGradePoint: found.point, status });
  }

  function addEmptyRow() {
    setRows((prev) => [
      ...prev,
      {
        code: '',
        name: '',
        credits: 3,
        courseMode: 'regular',
        marks: { cat1: null, cat2: null, abl: null, lab: null, sem: null },
        actualGrade: null,
        actualGradePoint: null,
        status: 'graded',
      },
    ]);
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleConfirmImport() {
    if (!selectedSemester) return;
    const cleanedRows = rows
      .map((r) => ({
        ...r,
        code: r.code.trim().toUpperCase(),
        name: r.name.trim().toUpperCase(),
      }))
      .filter((r) => r.code.length > 0 && r.name.length > 0);

    if (cleanedRows.length === 0) {
      setError('Keep at least one subject with both a Course Code and Subject Name.');
      return;
    }

    setImporting(true);
    setError(null);
    try {
      const sgpaVal = officialSgpaDraft.trim() === '' ? null : Number(officialSgpaDraft);
      const res = await api.importSemesterData(selectedSemester.id, {
        mode: importMode,
        markKind,
        officialSgpa: sgpaVal !== null && Number.isFinite(sgpaVal) ? sgpaVal : null,
        subjects: cleanedRows,
      });

      const parsedTarget = Number(targetSgpaInput);
      const hasTarget =
        (Number.isFinite(parsedTarget) && parsedTarget >= 5 && parsedTarget <= 10) ||
        Object.values(targetGrades).some(Boolean);
      const targetPlan = hasTarget
        ? buildTargetPlan(
            res.semester,
            Number.isFinite(parsedTarget) && parsedTarget >= 5 && parsedTarget <= 10 ? parsedTarget : 8.5,
            targetGrades,
          )
        : undefined;

      onImported({
        semester: res.semester,
        targetPlan,
      });
      setSummary({
        semester: res.semester,
        importedCount: res.importedCount,
        marksImportedCount: res.marksImportedCount,
        officialImportedCount: res.officialImportedCount,
        targetPlan,
      });
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import subjects.');
    } finally {
      setImporting(false);
    }
  }

  function finishAndNavigate(screen: ScreenId, analyzerMode?: 'target' | 'comparison') {
    if (!summary) return;
    onImported({
      semester: summary.semester,
      targetPlan: summary.targetPlan,
      navigateTo: screen,
      analyzerMode,
    });
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-import-title"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-gw-border-strong bg-gw-surface shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gw-border flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-xl bg-gw-accent-soft border border-gw-accent/30 flex items-center justify-center text-gw-accent shrink-0">
              <ScanLine className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 id="result-import-title" className="text-base font-semibold text-gw-text">
                One-Tap Result Scan & Import
              </h2>
              <p className="text-xs text-gw-muted mt-0.5">
                Upload a marksheet image, PDF, or CSV — or paste rows from a portal or spreadsheet to auto-fill your semester.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close result scanner"
            className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-gw-muted hover:text-gw-text hover:bg-gw-surface-hover cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="rounded-xl border border-gw-danger/40 bg-gw-danger-soft px-3.5 py-2.5 text-xs text-gw-danger flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'input' && (
            <>
              {/* Semester + optional Target SGPA row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="import-sem-select" className="block text-[11px] font-medium text-gw-muted mb-1">
                    Import into Semester
                  </label>
                  <select
                    id="import-sem-select"
                    value={targetSemesterId}
                    onChange={(e) => setTargetSemesterId(e.target.value)}
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
                  >
                    {semesters.map((s) => (
                      <option key={s.id} value={s.id}>
                        Semester {s.semesterNumber}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="import-target-sgpa" className="block text-[11px] font-medium text-gw-muted mb-1">
                    Optional Target SGPA (for Performance Analyzer)
                  </label>
                  <input
                    id="import-target-sgpa"
                    type="text"
                    inputMode="decimal"
                    value={targetSgpaInput}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                      const parts = cleaned.split('.');
                      const norm = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
                      const n = Number(norm);
                      if (norm === '' || (Number.isFinite(n) && n <= 10)) setTargetSgpaInput(norm);
                    }}
                    placeholder="e.g. 8.50 (leave blank to skip)"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                  />
                </div>
              </div>

              {/* Input mode switcher */}
              <div className="inline-flex rounded-xl border border-gw-border bg-gw-surface-2 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setInputTab('file');
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    inputTab === 'file' ? 'bg-gw-accent text-white' : 'text-gw-muted hover:text-gw-text'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInputTab('paste');
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    inputTab === 'paste' ? 'bg-gw-accent text-white' : 'text-gw-muted hover:text-gw-text'
                  }`}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Paste Text / Sheet
                </button>
              </div>

              {inputTab === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void acceptFile(f);
                  }}
                  className={`rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
                    dragActive
                      ? 'border-gw-accent bg-gw-accent-soft'
                      : 'border-gw-border-strong bg-gw-surface-2/60'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf,.csv,.tsv,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void acceptFile(f);
                      e.target.value = '';
                    }}
                  />
                  <div className="mx-auto h-11 w-11 rounded-xl bg-gw-surface border border-gw-border flex items-center justify-center text-gw-accent mb-3">
                    {selectedFileName?.toLowerCase().endsWith('.csv') ||
                    selectedFileName?.toLowerCase().endsWith('.tsv') ? (
                      <FileSpreadsheet className="h-5 w-5" />
                    ) : selectedFileName?.toLowerCase().endsWith('.pdf') ? (
                      <FileText className="h-5 w-5" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </div>
                  {selectedFileName ? (
                    <>
                      <p className="text-sm font-semibold text-gw-text">{selectedFileName}</p>
                      <p className="text-xs text-gw-muted mt-1">
                        {(selectedFileSize / 1024).toFixed(0)} KB · Ready to extract subjects, marks, credits & grades
                      </p>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-3 rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-1.5 text-xs font-medium text-gw-text hover:bg-gw-surface-hover cursor-pointer"
                      >
                        Choose a different file
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-gw-text">
                        Drop your result PDF, screenshot, or CSV here
                      </p>
                      <p className="text-xs text-gw-muted mt-1">
                        Supports PNG, JPG, WEBP, PDF (up to 3.5 MB) and CSV, TSV, TXT exports. For Excel or Google Sheets, export as CSV or use Paste Text.
                      </p>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-gw-surface border border-gw-border-strong px-4 py-2 text-xs font-semibold text-gw-text hover:bg-gw-surface-hover cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Browse file
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="paste-result-area" className="block text-xs font-medium text-gw-text">
                    Paste copied rows from your university portal, PDF, Excel, or Google Sheet
                  </label>
                  <textarea
                    id="paste-result-area"
                    rows={8}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="Example: copy all columns including Course Code, Subject Name, Credits, CAT-1 / CAT-2 / ABL / Lab / SEM marks, or official Grades and paste here..."
                    className="w-full rounded-xl border border-gw-border-strong bg-gw-canvas px-3.5 py-3 text-xs text-gw-text leading-relaxed focus:outline-none focus:border-gw-accent font-mono"
                  />
                  <p className="text-[11px] text-gw-muted">
                    Uploads and pasted text are processed solely to extract your grades and are never stored by the scanner.
                  </p>
                </div>
              )}
            </>
          )}

          {step === 'review' && scanMeta && (
            <div className="space-y-4">
              {/* Detected student banner */}
              <div className="rounded-xl border border-gw-border bg-gw-surface-2 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-gw-text">{scanMeta.sourceSummary}</p>
                  <p className="text-[11px] text-gw-muted">
                    {[
                      scanMeta.student.name,
                      scanMeta.student.hallTicketNo,
                      scanMeta.student.branch,
                      scanMeta.student.semesterNumber ? `Sem ${scanMeta.student.semesterNumber}` : null,
                      scanMeta.student.sgpa !== null ? `SGPA ${scanMeta.student.sgpa}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Review the extracted rows below before importing'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('input')}
                  className="text-xs font-medium text-gw-accent hover:underline cursor-pointer"
                >
                  Scan another file
                </button>
              </div>

              {scanMeta.warnings.length > 0 && (
                <div className="rounded-xl border border-gw-estimate/35 bg-gw-estimate-soft px-3.5 py-2.5 text-xs text-gw-estimate space-y-1">
                  {scanMeta.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              {/* Import options */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-gw-border bg-gw-surface-2/60 p-3">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-gw-muted mb-1">
                    Save to
                  </span>
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as ImportMode)}
                    aria-label="Choose import destination"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-2.5 py-1.5 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
                  >
                    <option value="both">Marks + Official Results</option>
                    <option value="marks">Marks only (Overview)</option>
                    <option value="official">Official Grades only</option>
                  </select>
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-gw-muted mb-1">
                    {importMode === 'official' ? 'Official SGPA' : 'Mark Type'}
                  </span>
                  {importMode === 'official' ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={officialSgpaDraft}
                      onChange={(e) => {
                        const val = clampOptionalNumber(e.target.value, 10);
                        setOfficialSgpaDraft(val === null ? '' : e.target.value.replace(/[^0-9.]/g, ''));
                      }}
                      placeholder="Auto from grades"
                      className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-2.5 py-1.5 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                    />
                  ) : (
                    <div className="inline-flex rounded-lg border border-gw-border bg-gw-canvas p-0.5 w-full">
                      <button
                        type="button"
                        onClick={() => setMarkKind('actual')}
                        className={`flex-1 rounded-md py-1 text-[11px] font-semibold cursor-pointer ${
                          markKind === 'actual' ? 'bg-gw-actual-soft text-gw-actual' : 'text-gw-muted'
                        }`}
                      >
                        Actual
                      </button>
                      <button
                        type="button"
                        onClick={() => setMarkKind('estimate')}
                        className={`flex-1 rounded-md py-1 text-[11px] font-semibold cursor-pointer ${
                          markKind === 'estimate' ? 'bg-gw-estimate-soft text-gw-estimate' : 'text-gw-muted'
                        }`}
                      >
                        Expected
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-gw-muted mb-1">
                    Target SGPA (optional)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={targetSgpaInput}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9.]/g, '');
                      const n = Number(raw);
                      if (raw === '' || (Number.isFinite(n) && n <= 10)) setTargetSgpaInput(raw);
                    }}
                    placeholder="e.g. 8.5"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-2.5 py-1.5 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                  />
                </div>
              </div>

              {importMode === 'official' && (
                <p className="text-[11px] text-gw-muted">
                  Official Grades mode preserves your existing Overview estimates so Estimate vs Actual comparisons remain accurate.
                </p>
              )}

              {/* Editable subjects list */}
              <div className="space-y-2.5">
                {rows.map((row, idx) => {
                  const showMarks = importMode === 'marks' || importMode === 'both';
                  const showOfficial = importMode === 'official' || importMode === 'both';
                  const gradeSelectValue =
                    row.status === 'absent' ? 'AB' : row.actualGrade ?? '';
                  return (
                    <div
                      key={`${row.code}-${idx}`}
                      className="rounded-xl border border-gw-border bg-gw-surface-2/50 p-3 space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-medium text-gw-muted mb-0.5">Code</label>
                          <input
                            type="text"
                            value={row.code}
                            onChange={(e) => updateRow(idx, { code: e.target.value.toUpperCase() })}
                            className="w-full rounded-md border border-gw-border-strong bg-gw-canvas px-2 py-1 text-xs font-semibold text-gw-text uppercase tabular-nums focus:outline-none focus:border-gw-accent"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <label className="block text-[10px] font-medium text-gw-muted mb-0.5">Subject Name</label>
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) => updateRow(idx, { name: e.target.value.toUpperCase() })}
                            className="w-full rounded-md border border-gw-border-strong bg-gw-canvas px-2 py-1 text-xs font-semibold text-gw-text uppercase focus:outline-none focus:border-gw-accent"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-medium text-gw-muted mb-0.5">Credits</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={String(row.credits)}
                            onChange={(e) => {
                              const n = clampOptionalNumber(e.target.value, 10);
                              updateRow(idx, { credits: n ?? 0 });
                            }}
                            className="w-full rounded-md border border-gw-border-strong bg-gw-canvas px-2 py-1 text-xs font-semibold text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-medium text-gw-muted mb-0.5">Type</label>
                          <select
                            value={row.courseMode}
                            onChange={(e) => updateRow(idx, { courseMode: e.target.value as CourseMode })}
                            className="w-full rounded-md border border-gw-border-strong bg-gw-canvas px-2 py-1 text-xs font-medium text-gw-text focus:outline-none focus:border-gw-accent"
                          >
                            <option value="regular">Regular</option>
                            <option value="lab">Lab</option>
                          </select>
                        </div>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            aria-label={`Remove ${row.code || 'row'}`}
                            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-gw-muted hover:text-gw-danger hover:bg-gw-danger-soft cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                        {showMarks && row.courseMode === 'regular' && (
                          <>
                            <div>
                              <label className="block text-[10px] text-gw-muted mb-0.5">CAT-1 (45)</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.marks.cat1 === null ? '' : String(row.marks.cat1)}
                                onChange={(e) => updateRowMark(idx, 'cat1', e.target.value, 45)}
                                placeholder="—"
                                className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-gw-muted mb-0.5">CAT-2 (45)</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.marks.cat2 === null ? '' : String(row.marks.cat2)}
                                onChange={(e) => updateRowMark(idx, 'cat2', e.target.value, 45)}
                                placeholder="—"
                                className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-gw-muted mb-0.5">ABL (30)</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.marks.abl === null ? '' : String(row.marks.abl)}
                                onChange={(e) => updateRowMark(idx, 'abl', e.target.value, 30)}
                                placeholder="—"
                                className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-gw-muted mb-0.5">SEM (100)</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.marks.sem === null ? '' : String(row.marks.sem)}
                                onChange={(e) => updateRowMark(idx, 'sem', e.target.value, 100)}
                                placeholder="—"
                                className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                              />
                            </div>
                          </>
                        )}

                        {showMarks && row.courseMode === 'lab' && (
                          <>
                            <div className="col-span-1 sm:col-span-2">
                              <label className="block text-[10px] text-gw-muted mb-0.5">Lab Internals (40)</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.marks.lab === null ? '' : String(row.marks.lab)}
                                onChange={(e) => updateRowMark(idx, 'lab', e.target.value, 40)}
                                placeholder="—"
                                className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                              />
                            </div>
                            <div className="col-span-1 sm:col-span-2">
                              <label className="block text-[10px] text-gw-muted mb-0.5">SEM (100)</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.marks.sem === null ? '' : String(row.marks.sem)}
                                onChange={(e) => updateRowMark(idx, 'sem', e.target.value, 100)}
                                placeholder="—"
                                className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                              />
                            </div>
                          </>
                        )}

                        {showOfficial && (
                          <div>
                            <label className="block text-[10px] text-gw-muted mb-0.5">Official Grade</label>
                            <select
                              value={gradeSelectValue}
                              onChange={(e) => updateRowGrade(idx, e.target.value)}
                              className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs font-semibold text-gw-text focus:outline-none focus:border-gw-accent"
                            >
                              <option value="">None</option>
                              {GRADE_OPTIONS.map((g) => (
                                <option key={g.label} value={g.label}>
                                  {g.label} ({g.point})
                                </option>
                              ))}
                              <option value="AB">Absent (0)</option>
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="block text-[10px] text-gw-muted mb-0.5">Target Grade</label>
                          <select
                            value={targetGrades[row.code.toUpperCase()] ?? ''}
                            onChange={(e) =>
                              setTargetGrades((prev) => ({
                                ...prev,
                                [row.code.toUpperCase()]: e.target.value,
                              }))
                            }
                            className="w-full rounded-md border border-gw-border bg-gw-canvas px-2 py-1 text-xs text-gw-text focus:outline-none focus:border-gw-accent"
                          >
                            <option value="">Auto</option>
                            {GRADE_OPTIONS.map((g) => (
                              <option key={g.label} value={g.label}>
                                {g.label} ({g.point})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={addEmptyRow}
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gw-border-strong px-3 py-1.5 text-xs font-medium text-gw-muted hover:text-gw-text hover:bg-gw-surface-hover cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add missing subject
              </button>

              {!hasAnyMarksInRows && importMode === 'marks' && (
                <p className="text-[11px] text-gw-estimate">
                  No component marks were detected in this sheet — subjects will be added so you can enter marks manually.
                </p>
              )}
              {!hasAnyOfficialInRows && importMode === 'official' && (
                <p className="text-[11px] text-gw-estimate">
                  No official grades were detected — pick grades above before saving to Estimate vs Actual.
                </p>
              )}
            </div>
          )}

          {step === 'done' && summary && (
            <div className="py-4 text-center space-y-4">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-gw-actual-soft border border-gw-actual/30 flex items-center justify-center text-gw-actual">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-gw-text">
                  Imported {summary.importedCount} subject{summary.importedCount === 1 ? '' : 's'} into Semester{' '}
                  {summary.semester.semesterNumber}
                </h3>
                <p className="text-xs text-gw-muted mt-1">
                  {[
                    summary.marksImportedCount > 0 ? `${summary.marksImportedCount} with marks` : null,
                    summary.officialImportedCount > 0
                      ? `${summary.officialImportedCount} official grade${summary.officialImportedCount === 1 ? '' : 's'}`
                      : null,
                    summary.targetPlan ? `Target SGPA ${summary.targetPlan.targetSgpa.toFixed(2)} ready` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Subjects added to your workspace.'}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    finishAndNavigate(
                      'analyzer',
                      summary.officialImportedCount > 0 && !summary.targetPlan ? 'comparison' : 'target',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-4 py-2 text-xs font-semibold text-white hover:bg-gw-accent-hover cursor-pointer"
                >
                  Open Performance Analyzer
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => finishAndNavigate('comparison')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gw-border-strong bg-gw-surface-2 px-4 py-2 text-xs font-semibold text-gw-text hover:bg-gw-surface-hover cursor-pointer"
                >
                  Estimate vs Actual
                </button>
                <button
                  type="button"
                  onClick={() => finishAndNavigate('overview')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gw-border-strong bg-gw-surface-2 px-4 py-2 text-xs font-semibold text-gw-text hover:bg-gw-surface-hover cursor-pointer"
                >
                  View Overview
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-gw-border flex items-center justify-between gap-3 shrink-0 bg-gw-surface-2/40">
          {step === 'input' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gw-border px-3.5 py-2 text-xs font-medium text-gw-muted hover:text-gw-text cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={scanning || !selectedSemester}
                onClick={() => void handleScan()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-4 py-2 text-xs font-semibold text-white hover:bg-gw-accent-hover disabled:opacity-50 cursor-pointer"
              >
                {scanning ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Scanning result...
                  </>
                ) : (
                  <>
                    <ScanLine className="h-3.5 w-3.5" />
                    Scan & Extract Data
                  </>
                )}
              </button>
            </>
          )}

          {step === 'review' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setStep('input');
                  setError(null);
                }}
                className="rounded-lg border border-gw-border px-3.5 py-2 text-xs font-medium text-gw-muted hover:text-gw-text cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                disabled={importing || rows.length === 0 || !selectedSemester}
                onClick={() => void handleConfirmImport()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gw-accent px-4 py-2 text-xs font-semibold text-white hover:bg-gw-accent-hover disabled:opacity-50 cursor-pointer"
              >
                {importing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Importing...
                  </>
                ) : (
                  <>
                    Import {rows.length} Subject{rows.length === 1 ? '' : 's'} to Sem{' '}
                    {selectedSemester?.semesterNumber ?? ''}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </>
          )}

          {step === 'done' && (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gw-border-strong bg-gw-surface px-4 py-2 text-xs font-medium text-gw-text hover:bg-gw-surface-hover cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
