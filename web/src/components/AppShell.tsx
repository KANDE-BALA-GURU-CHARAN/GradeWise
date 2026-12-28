import React, { useState } from 'react';
import {
  Activity,
  BookOpenCheck,
  GitCompareArrows,
  LayoutDashboard,
  Menu,
  Moon,
  ScrollText,
  Sun,
  Target,
  UserCircle2,
  X,
} from 'lucide-react';
import type { BranchOption, ScreenId, StudentProfile } from '../types';
import { BrandMark } from './ui';

interface AppShellProps {
  activeScreen: ScreenId;
  onSelectScreen: (screen: ScreenId) => void;
  user: StudentProfile;
  branches: BranchOption[];
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenAccount: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: ScreenId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'target', label: 'Target Grade', icon: Target },
  { id: 'analyzer', label: 'Performance Analyzer', icon: Activity },
  { id: 'predictor', label: 'Grade Predictor', icon: ScrollText },
  { id: 'comparison', label: 'Estimate vs Actual', icon: GitCompareArrows },
  { id: 'rules', label: 'Rules of Grading', icon: BookOpenCheck },
];

const TICKER_TEXT =
  'CAUTION: Expected grades and SGPA shown in this app are unofficial calculator estimates only — NOT official VVITU university results. Always verify final grades on the official university portal.';

export function AppShell({
  activeScreen,
  onSelectScreen,
  user,
  branches,
  theme,
  onToggleTheme,
  onOpenAccount,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const branch = branches.find((b) => b.id === user.branchId);

  function handleNav(screen: ScreenId) {
    onSelectScreen(screen);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen bg-gw-canvas text-gw-text flex flex-col">
      {/* Compact top header */}
      <header className="sticky top-0 z-30 h-14 border-b border-gw-border bg-gw-surface/95 backdrop-blur-sm px-3 sm:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gw-border bg-gw-surface-2 text-gw-text hover:bg-gw-surface-hover shrink-0 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => handleNav('overview')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            aria-label="Go to Overview"
          >
            <BrandMark size="header" />
            <span className="hidden sm:inline text-sm font-semibold tracking-tight text-gw-text whitespace-nowrap">
              Student Grade Estimator
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAccount}
            className="inline-flex items-center gap-2 rounded-lg border border-gw-border bg-gw-surface-2 px-2.5 py-1.5 text-xs font-medium text-gw-text hover:bg-gw-surface-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            <UserCircle2 className="h-4 w-4 text-gw-accent shrink-0" />
            <span className="max-w-[110px] sm:max-w-[160px] truncate">{user.name}</span>
            <span className="hidden md:inline text-gw-muted">
              · {branch?.abbreviation ?? 'B.Tech'} Sem {user.presentSemester}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gw-border bg-gw-surface-2 text-gw-text hover:bg-gw-surface-hover transition-colors shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Slim status strip */}
      <div className="border-b border-gw-border bg-gw-surface-2 px-4 sm:px-6 py-1.5 text-[11px] text-gw-muted flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5">
        <span className="truncate">
          Unofficial student tool · Present Semester:{' '}
          <strong className="font-semibold text-gw-text">Sem {user.presentSemester}</strong>
          {user.hallTicketNo ? (
            <>
              <span className="hidden sm:inline mx-1.5">·</span>
              <span className="hidden sm:inline tabular-nums">{user.hallTicketNo}</span>
            </>
          ) : null}
        </span>
        <span className="hidden md:inline text-gw-muted">
          Showing Sem 1{user.presentSemester > 1 ? `–${user.presentSemester}` : ''} only (future semesters hidden)
        </span>
      </div>

      {/* Main layout */}
      <div className="flex-1 flex min-w-0">
        {/* Desktop left rail */}
        <aside className="hidden lg:flex lg:flex-col lg:w-60 shrink-0 border-r border-gw-border bg-gw-surface sticky top-14 h-[calc(100vh-7.5rem)] overflow-y-auto px-3 py-4">
          <nav aria-label="Main navigation" className="space-y-1 flex-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors text-left whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-gw-accent-soft text-gw-accent-text border border-gw-accent/30'
                      : 'text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 border border-transparent'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-gw-accent' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-4 pt-4 border-t border-gw-border px-2 pb-1">
            <p className="text-[11px] font-semibold text-gw-text">
              {user.program} · {branch?.abbreviation ?? user.branchId.toUpperCase()}
            </p>
            <p className="mt-0.5 text-[11px] text-gw-muted">
              Batch {user.joinedYear}–{user.expectedGradYear}
              {user.section ? ` · Sec ${user.section}` : ''}
            </p>
            <button
              type="button"
              onClick={onOpenAccount}
              className="mt-2 text-[11px] font-medium text-gw-accent hover:underline cursor-pointer"
            >
              Edit college details
            </button>
          </div>
        </aside>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/55 backdrop-blur-[1px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative w-64 max-w-[82vw] bg-gw-surface border-r border-gw-border h-full flex flex-col p-4 pb-12 z-50">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gw-border">
                <BrandMark size="header" />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav aria-label="Mobile navigation" className="space-y-1 flex-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeScreen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNav(item.id)}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors text-left cursor-pointer ${
                        active
                          ? 'bg-gw-accent-soft text-gw-accent-text border border-gw-accent/30'
                          : 'text-gw-muted hover:text-gw-text hover:bg-gw-surface-2 border border-transparent'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-gw-accent' : ''}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAccount();
                }}
                className="mt-4 w-full rounded-lg border border-gw-border bg-gw-surface-2 px-3 py-2 text-xs font-medium text-gw-text hover:bg-gw-surface-hover cursor-pointer"
              >
                Edit profile / switch account
              </button>
            </aside>
          </div>
        )}

        {/* Scrollable main content with bottom clearance for fixed ticker */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 pb-16 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Bottom rolling caution headline ticker */}
      <footer
        aria-label="Important caution ticker"
        className="gw-ticker-wrap fixed bottom-0 left-0 right-0 z-30 h-9 border-t border-gw-estimate/40 bg-gw-surface/95 backdrop-blur-sm flex items-center overflow-hidden"
      >
        <div className="relative z-10 shrink-0 h-full px-3.5 bg-gw-estimate text-black text-[11px] font-bold uppercase tracking-wider flex items-center whitespace-nowrap border-r border-black/15">
          Caution
        </div>
        <div className="flex-1 overflow-hidden relative">
          <div className="gw-ticker-track">
            <span className="text-xs font-medium text-gw-estimate whitespace-nowrap px-6">
              {TICKER_TEXT}
            </span>
            <span className="text-xs font-medium text-gw-estimate whitespace-nowrap px-6" aria-hidden="true">
              {TICKER_TEXT}
            </span>
            <span className="text-xs font-medium text-gw-estimate whitespace-nowrap px-6" aria-hidden="true">
              {TICKER_TEXT}
            </span>
            <span className="text-xs font-medium text-gw-estimate whitespace-nowrap px-6" aria-hidden="true">
              {TICKER_TEXT}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
