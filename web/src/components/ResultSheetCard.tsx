import React from 'react';
import { Printer } from 'lucide-react';
import { BrandMark, KindTag } from './ui';

export interface ResultSheetRow {
  id: string;
  name: string;
  code: string;
  grade: string | null;
  gradePoint: number | null;
  credits: number;
  note?: string;
}

interface ResultSheetCardProps {
  title: string;
  subtitle: string;
  badgeKind: 'estimate' | 'neutral' | 'actual';
  badgeLabel: string;
  studentName: string;
  hallTicketNo: string;
  program: string;
  branchAbbreviation: string;
  branchFullName?: string;
  semesterNumber: number;
  rows: ResultSheetRow[];
  sgpa: number | null;
  footnote?: string;
  showPrint?: boolean;
  onPrint?: () => void;
}

export function ResultSheetCard({
  title,
  subtitle,
  badgeKind,
  badgeLabel,
  studentName,
  hallTicketNo,
  program,
  branchAbbreviation,
  branchFullName,
  semesterNumber,
  rows,
  sgpa,
  footnote,
  showPrint = true,
  onPrint,
}: ResultSheetCardProps) {
  const totalCredits = rows.reduce((sum, r) => sum + (Number.isFinite(r.credits) ? r.credits : 0), 0);

  return (
    <div className="gw-print-sheet rounded-xl border border-gw-border-strong bg-gw-surface overflow-hidden">
      {/* Header banner mimicking an academic grade sheet */}
      <div className="border-b border-gw-border bg-gw-surface-2 px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandMark size="sheet" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-semibold tracking-tight text-gw-text">
                  {title}
                </h2>
                <KindTag kind={badgeKind} label={badgeLabel} />
              </div>
              <p className="mt-0.5 text-xs text-gw-muted">{subtitle}</p>
            </div>
          </div>
          {showPrint && (
            <button
              type="button"
              onClick={onPrint ?? (() => window.print())}
              className="gw-no-print inline-flex items-center justify-center gap-1.5 rounded-lg border border-gw-border-strong bg-gw-surface px-3 py-1.5 text-xs font-medium text-gw-text hover:bg-gw-surface-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print sheet
            </button>
          )}
        </div>
      </div>

      {/* Student identity block matching requested format */}
      <div className="border-b border-gw-border px-5 py-4 sm:px-6 bg-gw-surface">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-gw-muted">NAME</p>
            <p className="mt-0.5 text-sm font-semibold text-gw-text uppercase truncate">
              {studentName || 'Student'}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-gw-muted">
              Hall Ticket No
            </p>
            <p className="mt-0.5 text-sm font-semibold text-gw-text tabular-nums tracking-wide">
              {hallTicketNo || 'Not entered'}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-gw-muted">
              Program
            </p>
            <p className="mt-0.5 text-sm font-semibold text-gw-text">
              {program || 'B.Tech'} · Sem {semesterNumber}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-gw-muted">
              Branch
            </p>
            <p className="mt-0.5 text-sm font-semibold text-gw-text" title={branchFullName}>
              {branchAbbreviation}
            </p>
          </div>
        </div>
      </div>

      {/* Subject rows matching requested Grade / Grade Points / Credits layout */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-gw-border bg-gw-surface-2/60">
              <th className="py-2.5 px-5 sm:px-6 text-[11px] font-semibold uppercase tracking-wider text-gw-muted">
                Subject & Course Code
              </th>
              <th className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center whitespace-nowrap">
                Grade
              </th>
              <th className="py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-center whitespace-nowrap">
                Grade Points
              </th>
              <th className="py-2.5 px-5 sm:px-6 text-[11px] font-semibold uppercase tracking-wider text-gw-muted text-right whitespace-nowrap">
                Credits
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gw-border">
            {rows.map((row) => {
              const isFail = row.grade === 'F' || row.grade === 'Ab';
              return (
                <tr key={row.id} className="hover:bg-gw-surface-2/40 transition-colors">
                  <td className="py-3.5 px-5 sm:px-6 min-w-[200px]">
                    <p className="text-sm font-semibold text-gw-text uppercase leading-snug">
                      {row.name}
                    </p>
                    <p className="mt-0.5 text-xs text-gw-muted tabular-nums tracking-wide">
                      {row.code}
                      {row.note ? ` · ${row.note}` : ''}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-center whitespace-nowrap">
                    <span
                      className={`inline-flex items-center justify-center min-w-[2.25rem] px-2 py-0.5 rounded text-sm font-semibold tabular-nums ${
                        !row.grade
                          ? 'text-gw-muted bg-gw-surface-2'
                          : isFail
                            ? 'text-gw-danger bg-gw-danger-soft'
                            : 'text-gw-text bg-gw-surface-2 border border-gw-border'
                      }`}
                    >
                      {row.grade ?? '—'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-center text-sm font-semibold text-gw-text tabular-nums whitespace-nowrap">
                    {row.gradePoint !== null && row.gradePoint !== undefined
                      ? row.gradePoint
                      : '—'}
                  </td>
                  <td className="py-3.5 px-5 sm:px-6 text-right text-sm font-medium text-gw-text tabular-nums whitespace-nowrap">
                    {row.credits}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="py-8 px-6 text-center text-sm text-gw-muted">
                  No subjects added for this semester yet. Enter subjects and scores in Overview.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* SGPA summary footer */}
      <div className="border-t border-gw-border-strong bg-gw-surface-2 px-5 py-4 sm:px-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-gw-muted">
            Semester Grade Point Average (SGPA)
          </p>
          <p className="text-[11px] text-gw-muted tabular-nums">
            Total credits listed: {totalCredits.toFixed(totalCredits % 1 === 0 ? 0 : 1)}
          </p>
        </div>
        <div className="text-3xl font-bold tracking-tight text-gw-accent tabular-nums">
          {sgpa !== null && Number.isFinite(sgpa) ? sgpa.toFixed(2) : '—'}
        </div>
      </div>

      {footnote && (
        <div className="border-t border-gw-border px-5 py-3 sm:px-6 bg-gw-surface">
          <p className="text-[11px] text-gw-muted leading-relaxed">{footnote}</p>
        </div>
      )}
    </div>
  );
}
