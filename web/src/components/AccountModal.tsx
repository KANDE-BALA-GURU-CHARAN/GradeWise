import React, { useState } from 'react';
import { LogOut, X } from 'lucide-react';
import type { BranchOption, StudentProfile } from '../types';
import { api } from '../lib/api';

interface AccountModalProps {
  user: StudentProfile;
  branches: BranchOption[];
  onClose: () => void;
  onUpdated: (user: StudentProfile) => void;
  onSignOut: () => void;
}

export function AccountModal({
  user,
  branches,
  onClose,
  onUpdated,
  onSignOut,
}: AccountModalProps) {
  const [name, setName] = useState(user.name ? user.name.toUpperCase() : '');
  const [hallTicketNo, setHallTicketNo] = useState(user.hallTicketNo ? user.hallTicketNo.toUpperCase() : '');
  const [program, setProgram] = useState(user.program || '');
  const [branchId, setBranchId] = useState(user.branchId || '');
  const [section, setSection] = useState(user.section ? user.section.replace(/[^0-9]/g, '') : '');
  const [presentSemester, setPresentSemester] = useState(user.presentSemester || 1);
  const [joinedYear, setJoinedYear] = useState(user.joinedYear || '');
  const [expectedGradYear, setExpectedGradYear] = useState(user.expectedGradYear || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const providerLabel =
    user.authProvider === 'google'
      ? 'Google (local profile)'
      : user.authProvider === 'guest'
        ? 'Guest session'
        : user.authProvider === 'demo'
          ? 'Sample student demo'
          : 'VVITU Email';

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.saveProfileDetails({
        name: name.trim().toUpperCase(),
        hallTicketNo: hallTicketNo.trim().toUpperCase(),
        program: program.trim(),
        branchId,
        section: section.replace(/[^0-9]/g, ''),
        presentSemester,
        joinedYear: joinedYear.replace(/[^0-9]/g, '').slice(0, 4),
        expectedGradYear: expectedGradYear.replace(/[^0-9]/g, '').slice(0, 4),
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save details.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg rounded-2xl border border-gw-border-strong bg-gw-surface p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-gw-text">Student Profile & Details</h2>
            <p className="text-xs text-gw-muted mt-0.5">
              Signed in via {providerLabel}
              {user.email ? ` · ${user.email}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-lg border border-gw-danger/40 bg-gw-danger-soft px-3 py-2 text-xs text-gw-danger">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-name">
                Full Name
              </label>
              <input
                id="acc-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text uppercase focus:outline-none focus:border-gw-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-roll">
                Hall Ticket No
              </label>
              <input
                id="acc-roll"
                type="text"
                required
                value={hallTicketNo}
                onChange={(e) => setHallTicketNo(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums uppercase focus:outline-none focus:border-gw-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-prog">
                Program
              </label>
              <input
                id="acc-prog"
                type="text"
                value={program}
                onChange={(e) => setProgram(e.target.value)}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-branch">
                Branch
              </label>
              <select
                id="acc-branch"
                required
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
              >
                <option value="">Select your branch</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.abbreviation})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-sec">
                Class / Section
              </label>
              <input
                id="acc-sec"
                type="text"
                inputMode="numeric"
                value={section}
                onChange={(e) => setSection(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-sem">
                Present Semester
              </label>
              <select
                id="acc-sem"
                value={presentSemester}
                onChange={(e) => setPresentSemester(Number(e.target.value))}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={s}>
                    Semester {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-join">
                Joined Year
              </label>
              <input
                id="acc-join"
                type="text"
                inputMode="numeric"
                value={joinedYear}
                onChange={(e) => setJoinedYear(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="acc-grad">
                Expected Graduation Year
              </label>
              <input
                id="acc-grad"
                type="text"
                inputMode="numeric"
                value={expectedGradYear}
                onChange={(e) => setExpectedGradYear(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
              />
            </div>
          </div>

          <p className="text-[11px] text-gw-muted">
            Changing Present Semester updates which semesters appear across Overview and all screens (strictly 1 to Present Semester).
          </p>

          <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-gw-border">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gw-border px-3 py-2 text-xs font-medium text-gw-danger hover:bg-gw-danger-soft cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Switch account / Sign out
            </button>
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gw-border px-3.5 py-2 text-xs font-medium text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-gw-accent px-4 py-2 text-xs font-medium text-white hover:bg-gw-accent-hover disabled:opacity-50 cursor-pointer"
              >
                Save changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
