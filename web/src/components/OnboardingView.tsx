import React, { useState } from 'react';
import { ArrowRight, Mail, Moon, Sun, UserCheck } from 'lucide-react';
import type { BranchOption, StudentProfile } from '../types';
import { BrandMark } from './ui';
import { api } from '../lib/api';

interface OnboardingViewProps {
  step: 'auth' | 'details';
  user: StudentProfile | null;
  branches: BranchOption[];
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthSuccess: (user: StudentProfile) => void;
  onDetailsSaved: (user: StudentProfile) => void;
}

export function OnboardingView({
  step,
  user,
  branches,
  theme,
  onToggleTheme,
  onAuthSuccess,
  onDetailsSaved,
}: OnboardingViewProps) {
  const [authPanel, setAuthPanel] = useState<'choices' | 'google' | 'email'>('choices');
  const [emailMode, setEmailMode] = useState<'login' | 'register'>('register');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auth inputs
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');
  const [regName, setRegName] = useState('');

  // College details inputs (blank by default — no pre-filled examples)
  const [name, setName] = useState(
    user?.name && user.name !== 'Guest Student' ? user.name.toUpperCase() : '',
  );
  const [hallTicketNo, setHallTicketNo] = useState(user?.hallTicketNo ? user.hallTicketNo.toUpperCase() : '');
  const [program, setProgram] = useState(user?.onboardingComplete ? user.program : '');
  const [branchId, setBranchId] = useState(user?.onboardingComplete ? user.branchId : '');
  const [section, setSection] = useState(
    user?.section ? user.section.replace(/[^0-9]/g, '') : '',
  );
  const [presentSemester, setPresentSemester] = useState<string>(
    user?.onboardingComplete && user.presentSemester >= 1 ? String(user.presentSemester) : '',
  );
  const [joinedYear, setJoinedYear] = useState(
    user?.onboardingComplete ? user.joinedYear : '',
  );
  const [expectedGradYear, setExpectedGradYear] = useState(
    user?.onboardingComplete ? user.expectedGradYear : '',
  );

  async function runAction(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleJoinedYearChange(val: string) {
    const cleaned = val.replace(/[^0-9]/g, '').slice(0, 4);
    setJoinedYear(cleaned);
    if (cleaned.length === 4) {
      const num = Number(cleaned);
      if (Number.isInteger(num) && num >= 2015 && num <= 2035) {
        setExpectedGradYear(String(num + 4));
      }
    }
  }

  const handleGoogleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runAction(async () => {
      const next = await api.googleLocalLogin(googleEmail.trim(), googleName.trim() || undefined);
      onAuthSuccess(next);
    });
  };

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runAction(async () => {
      if (emailMode === 'login') {
        const next = await api.login(email.trim(), password);
        onAuthSuccess(next);
      } else {
        const next = await api.register({
          name: regName.trim() || email.split('@')[0] || 'Student',
          email: email.trim(),
          password,
          branchId: branchId || 'cse-aiml',
          batch: `${joinedYear}-${expectedGradYear.slice(-2)}`,
        });
        onAuthSuccess(next);
      }
    });
  };

  const handleGuest = () => {
    runAction(async () => {
      const next = await api.guestLogin();
      onAuthSuccess(next);
    });
  };

  const handleDetailsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const upperName = name.trim().toUpperCase();
    const upperRoll = hallTicketNo.trim().toUpperCase();
    const semNum = Number(presentSemester);
    if (!upperName) {
      setError('Please enter your full name.');
      return;
    }
    if (!upperRoll) {
      setError('Please enter your Hall Ticket / Roll Number.');
      return;
    }
    if (!branchId) {
      setError('Please select your branch.');
      return;
    }
    if (!Number.isInteger(semNum) || semNum < 1 || semNum > 8) {
      setError('Please select your present semester.');
      return;
    }
    runAction(async () => {
      const res = await api.saveProfileDetails({
        name: upperName,
        hallTicketNo: upperRoll,
        program: program.trim(),
        branchId,
        section: section.replace(/[^0-9]/g, ''),
        presentSemester: semNum,
        joinedYear: joinedYear.replace(/[^0-9]/g, '').slice(0, 4),
        expectedGradYear: expectedGradYear.replace(/[^0-9]/g, '').slice(0, 4),
      });
      onDetailsSaved(res.user);
    });
  };

  const parsedSem = Number(presentSemester);
  const pastSemList =
    Number.isInteger(parsedSem) && parsedSem > 1
      ? Array.from({ length: parsedSem - 1 }, (_, i) => i + 1)
      : [];

  return (
    <div className="min-h-screen bg-gw-canvas text-gw-text flex flex-col">
      {/* Slim header */}
      <header className="h-14 border-b border-gw-border bg-gw-surface px-4 sm:px-6 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size="header" />
          <span className="hidden sm:inline text-sm font-semibold text-gw-text truncate">
            Student Grade Estimator
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gw-border bg-gw-surface-2 text-gw-text hover:bg-gw-surface-3 transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      {/* Subtle notice bar */}
      <div className="border-b border-gw-border bg-gw-surface-2 px-4 sm:px-6 py-1.5 text-[11px] text-gw-muted text-center">
        Unofficial student calculator prototype · Expected grades are estimates only, not official VVITU results
      </div>

      {/* Main content */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-xl rounded-2xl border border-gw-border bg-gw-surface p-6 sm:p-8 shadow-lg">
          {/* Step indicator */}
          <div className="flex items-center justify-center gap-3 mb-6">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                step === 'auth' ? 'text-gw-accent' : 'text-gw-actual'
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold ${
                  step === 'auth'
                    ? 'bg-gw-accent text-white'
                    : 'bg-gw-actual-soft text-gw-actual'
                }`}
              >
                1
              </span>
              Account
            </span>
            <span className="h-px w-8 bg-gw-border-strong" />
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                step === 'details' ? 'text-gw-accent' : 'text-gw-muted'
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold ${
                  step === 'details'
                    ? 'bg-gw-accent text-white'
                    : 'bg-gw-surface-2 text-gw-muted border border-gw-border'
                }`}
              >
                2
              </span>
              College Details
            </span>
          </div>

          {step === 'auth' ? (
            <div>
              <div className="text-center mb-6">
                <div className="flex justify-center mb-4">
                  <BrandMark size="large" />
                </div>
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-gw-text">
                  Track your semester marks & grades
                </h1>
                <p className="mt-1.5 text-sm text-gw-muted max-w-md mx-auto">
                  Create a local profile to save your marks, predict SGPA, plan target grades, and compare with official results.
                </p>
              </div>

              {error && (
                <div className="mb-4 rounded-lg border border-gw-danger/40 bg-gw-danger-soft px-3.5 py-2.5 text-xs text-gw-danger">
                  {error}
                </div>
              )}

              {authPanel === 'choices' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setAuthPanel('google');
                    }}
                    className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-gw-border-strong bg-gw-surface-2 px-4 py-2.5 text-sm font-medium text-gw-text hover:bg-gw-surface-3 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M12 10.2v3.9h5.4c-.2 1.2-.9 2.3-2 3l3.2 2.5c1.9-1.7 3-4.3 3-7.4 0-.7-.1-1.4-.2-2H12z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6C4.7 19.8 8.1 22 12 22z"
                      />
                      <path
                        fill="#4A90E2"
                        d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1C2.4 8.8 2 10.4 2 12s.4 3.2 1.1 4.6L6.4 14z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9C17 2.9 14.7 2 12 2 8.1 2 4.7 4.2 3.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z"
                      />
                    </svg>
                    Continue with Google
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setAuthPanel('email');
                    }}
                    className="w-full flex items-center justify-center gap-2.5 rounded-lg bg-gw-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-gw-accent-hover transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Mail className="h-4 w-4 shrink-0" />
                    Sign in with VVITU Email
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGuest}
                    className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-gw-border bg-gw-surface px-4 py-2.5 text-sm font-medium text-gw-text hover:bg-gw-surface-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <UserCheck className="h-4 w-4 shrink-0 text-gw-muted" />
                    Continue as Guest
                  </button>
                </div>
              )}

              {authPanel === 'google' && (
                <form onSubmit={handleGoogleSubmit} className="space-y-4">
                  <div className="rounded-lg bg-gw-surface-2 border border-gw-border px-3.5 py-2.5 text-xs text-gw-muted">
                    Local profile mode: enter your Google email to store your semester records privately on this computer. Live Google OAuth can be connected later with a client ID.
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="google-email">
                      Google email
                    </label>
                    <input
                      id="google-email"
                      type="email"
                      required
                      value={googleEmail}
                      onChange={(e) => setGoogleEmail(e.target.value)}
                      placeholder="Enter your Google email"
                      className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="google-name">
                      Full name (optional)
                    </label>
                    <input
                      id="google-name"
                      type="text"
                      value={googleName}
                      onChange={(e) => setGoogleName(e.target.value.toUpperCase())}
                      placeholder="Enter your full name"
                      className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text uppercase focus:outline-none focus:border-gw-accent"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAuthPanel('choices')}
                      className="rounded-lg border border-gw-border px-4 py-2 text-sm font-medium text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-gw-accent px-4 py-2 text-sm font-medium text-white hover:bg-gw-accent-hover disabled:opacity-50 cursor-pointer"
                    >
                      Continue
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              )}

              {authPanel === 'email' && (
                <form onSubmit={handleEmailSubmit} className="space-y-4">
                  <div className="inline-flex w-full rounded-lg bg-gw-surface-2 p-1 border border-gw-border">
                    <button
                      type="button"
                      onClick={() => setEmailMode('register')}
                      className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        emailMode === 'register'
                          ? 'bg-gw-surface text-gw-text shadow-sm'
                          : 'text-gw-muted hover:text-gw-text'
                      }`}
                    >
                      Create Account
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmailMode('login')}
                      className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        emailMode === 'login'
                          ? 'bg-gw-surface text-gw-text shadow-sm'
                          : 'text-gw-muted hover:text-gw-text'
                      }`}
                    >
                      Sign In
                    </button>
                  </div>

                  {emailMode === 'register' && (
                    <div>
                      <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="reg-name">
                        Full name
                      </label>
                      <input
                        id="reg-name"
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value.toUpperCase())}
                        placeholder="Enter your full name"
                        className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text uppercase focus:outline-none focus:border-gw-accent"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="vvit-email">
                      VVITU Email
                    </label>
                    <input
                      id="vvit-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your college email"
                      className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="vvit-pass">
                      Password
                    </label>
                    <input
                      id="vvit-pass"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAuthPanel('choices')}
                      className="rounded-lg border border-gw-border px-4 py-2 text-sm font-medium text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-gw-accent px-4 py-2 text-sm font-medium text-white hover:bg-gw-accent-hover disabled:opacity-50 cursor-pointer"
                    >
                      {emailMode === 'register' ? 'Create profile' : 'Sign in'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleDetailsSubmit} className="space-y-4">
              <div className="text-center mb-4">
                <h1 className="text-xl font-semibold tracking-tight text-gw-text">
                  Enter your college details
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-gw-muted">
                  We use your present semester to show only your completed and current semesters.
                </p>
              </div>

              {error && (
                <div className="rounded-lg border border-gw-danger/40 bg-gw-danger-soft px-3.5 py-2.5 text-xs text-gw-danger">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-name">
                    Full Name
                  </label>
                  <input
                    id="det-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value.toUpperCase())}
                    placeholder="Enter your full name"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text uppercase focus:outline-none focus:border-gw-accent"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-roll">
                    Roll Number / Hall Ticket No
                  </label>
                  <input
                    id="det-roll"
                    type="text"
                    required
                    value={hallTicketNo}
                    onChange={(e) => setHallTicketNo(e.target.value.toUpperCase())}
                    placeholder="Enter hall ticket number"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums uppercase focus:outline-none focus:border-gw-accent"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-program">
                    Program
                  </label>
                  <input
                    id="det-program"
                    type="text"
                    required
                    value={program}
                    onChange={(e) => setProgram(e.target.value)}
                    placeholder="Enter program"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-branch">
                    Branch
                  </label>
                  <select
                    id="det-branch"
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
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-section">
                    Class / Section
                  </label>
                  <input
                    id="det-section"
                    type="text"
                    inputMode="numeric"
                    value={section}
                    onChange={(e) => setSection(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Enter number only"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-sem">
                    Present Semester
                  </label>
                  <select
                    id="det-sem"
                    required
                    value={presentSemester}
                    onChange={(e) => setPresentSemester(e.target.value)}
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text focus:outline-none focus:border-gw-accent"
                  >
                    <option value="">Select semester</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                      <option key={s} value={s}>
                        Semester {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-joined">
                    Joined Year
                  </label>
                  <input
                    id="det-joined"
                    type="text"
                    inputMode="numeric"
                    value={joinedYear}
                    onChange={(e) => handleJoinedYearChange(e.target.value)}
                    placeholder="Enter joined year"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gw-muted mb-1" htmlFor="det-grad">
                    Expected Graduation Year
                  </label>
                  <input
                    id="det-grad"
                    type="text"
                    inputMode="numeric"
                    value={expectedGradYear}
                    onChange={(e) => setExpectedGradYear(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                    placeholder="Enter graduation year"
                    className="w-full rounded-lg border border-gw-border-strong bg-gw-canvas px-3 py-2 text-sm text-gw-text tabular-nums focus:outline-none focus:border-gw-accent"
                  />
                </div>
              </div>

              {Number.isInteger(parsedSem) && parsedSem >= 1 && (
                <div className="rounded-lg bg-gw-surface-2 border border-gw-border px-3.5 py-2.5 text-xs text-gw-muted leading-relaxed">
                  {pastSemList.length > 0 ? (
                    <>
                      Your Overview will show{' '}
                      <span className="font-medium text-gw-text">
                        Sem {pastSemList.join(', ')}
                      </span>{' '}
                      (results out — enter actual scores if needed) and{' '}
                      <span className="font-medium text-gw-text">
                        Sem {parsedSem}
                      </span>{' '}
                      (current semester). Future semesters stay hidden.
                    </>
                  ) : (
                    <>
                      Your Overview will show{' '}
                      <span className="font-medium text-gw-text">Semester 1</span> only. Future
                      semesters stay hidden until you update your present semester.
                    </>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gw-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-gw-accent-hover transition-colors disabled:opacity-50 cursor-pointer"
              >
                Save & open Overview
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
