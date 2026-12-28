import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BranchOption,
  EnrichedSemester,
  GradingRuleConfig,
  ScreenId,
  StudentProfile,
  TargetPlanState,
} from './types';
import { api, setAuthToken } from './lib/api';
import { AppShell } from './components/AppShell';
import { OnboardingView } from './components/OnboardingView';
import { OverviewView } from './components/OverviewView';
import { GradePredictorView } from './components/GradePredictorView';
import { TargetSgpaView } from './components/TargetSgpaView';
import { PerformanceAnalyzerView } from './components/PerformanceAnalyzerView';
import { EstimateVsActualView } from './components/EstimateVsActualView';
import { GradingRulesView } from './components/GradingRulesView';
import { AccountModal } from './components/AccountModal';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('vvitu-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [rules, setRules] = useState<GradingRuleConfig[]>([]);
  const [activeRuleId, setActiveRuleId] = useState<string>('vvitu-aplus-scale');

  const [user, setUser] = useState<StudentProfile | null>(null);
  const [semesters, setSemesters] = useState<EnrichedSemester[]>([]);
  const [selectedSemesterId, setSelectedSemesterId] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<ScreenId>('overview');
  const [analyzerMode, setAnalyzerMode] = useState<'target' | 'comparison'>('target');
  const [targetPlan, setTargetPlan] = useState<TargetPlanState | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  // Flush pending Overview draft marks before navigating to any other screen (fixes Grade Predictor stale empty state!)
  const overviewFlushRef = useRef<(() => Promise<void>) | null>(null);
  const registerFlushHandler = useCallback((fn: (() => Promise<void>) | null) => {
    overviewFlushRef.current = fn;
  }, []);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('vvitu-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const loadWorkspace = useCallback(async (preferredSemNumber?: number) => {
    const [semRes, ruleRes] = await Promise.all([api.semesters(), api.rules()]);
    setSemesters(semRes.semesters);
    setRules(ruleRes.rules);
    setActiveRuleId(ruleRes.activeRuleId);

    setSelectedSemesterId((prev) => {
      if (prev && semRes.semesters.some((s) => s.id === prev)) return prev;
      if (preferredSemNumber) {
        const match = semRes.semesters.find((s) => s.semesterNumber === preferredSemNumber);
        if (match) return match.id;
      }
      return semRes.semesters[semRes.semesters.length - 1]?.id ?? null;
    });
  }, []);

  // Initial load: fetch branches only (no demo auto-login!)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const br = await api.branches();
        if (!active) return;
        setBranches(br.branches);
      } catch (err) {
        if (!active) return;
        setBootError(err instanceof Error ? err.message : 'Unable to reach local server.');
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const navigateTo = useCallback(
    async (screen: ScreenId, nextAnalyzerMode?: 'target' | 'comparison') => {
      if (activeScreen === 'overview' && screen !== 'overview' && overviewFlushRef.current) {
        await overviewFlushRef.current();
      }
      if (screen === 'analyzer') {
        setAnalyzerMode(nextAnalyzerMode ?? 'target');
      }
      setActiveScreen(screen);
    },
    [activeScreen],
  );

  const handleAuthSuccess = useCallback(
    async (loggedInUser: StudentProfile) => {
      setUser(loggedInUser);
      setTargetPlan(null);
      setActiveScreen('overview');
      if (loggedInUser.onboardingComplete) {
        await loadWorkspace(loggedInUser.presentSemester);
      }
    },
    [loadWorkspace],
  );

  const handleDetailsSaved = useCallback(
    async (updatedUser: StudentProfile) => {
      setUser(updatedUser);
      setTargetPlan(null);
      setSelectedSemesterId(null);
      await loadWorkspace(updatedUser.presentSemester);
      setActiveScreen('overview');
    },
    [loadWorkspace],
  );

  const handleSemesterUpdated = useCallback((updated: EnrichedSemester) => {
    setSemesters((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  }, []);

  const handleRuleChanged = useCallback(
    async (ruleId: string) => {
      setActiveRuleId(ruleId);
      await loadWorkspace(user?.presentSemester);
    },
    [loadWorkspace, user?.presentSemester],
  );

  const handleSignOut = useCallback(async () => {
    await api.logout();
    setAuthToken(null);
    setUser(null);
    setSemesters([]);
    setSelectedSemesterId(null);
    setTargetPlan(null);
    setAccountOpen(false);
    setActiveScreen('overview');
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  if (booting) {
    return (
      <div className="min-h-screen bg-gw-canvas text-gw-text flex items-center justify-center">
        <p className="text-sm text-gw-muted">Loading student grade workspace...</p>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen bg-gw-canvas text-gw-text flex items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-gw-danger/40 bg-gw-surface p-6 text-center">
          <h1 className="text-base font-semibold text-gw-text">Local server not responding</h1>
          <p className="mt-2 text-xs text-gw-muted">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <OnboardingView
        step="auth"
        user={null}
        branches={branches}
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthSuccess={handleAuthSuccess}
        onDetailsSaved={handleDetailsSaved}
      />
    );
  }

  if (!user.onboardingComplete) {
    return (
      <OnboardingView
        step="details"
        user={user}
        branches={branches}
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthSuccess={handleAuthSuccess}
        onDetailsSaved={handleDetailsSaved}
      />
    );
  }

  return (
    <AppShell
      activeScreen={activeScreen}
      onSelectScreen={(screen) => {
        void navigateTo(screen, screen === 'analyzer' ? 'target' : undefined);
      }}
      user={user}
      branches={branches}
      theme={theme}
      onToggleTheme={toggleTheme}
      onOpenAccount={() => setAccountOpen(true)}
    >
      {activeScreen === 'overview' && (
        <OverviewView
          user={user}
          branches={branches}
          semesters={semesters}
          selectedSemesterId={selectedSemesterId}
          onSelectSemester={setSelectedSemesterId}
          onSemesterUpdated={handleSemesterUpdated}
          onNavigate={(screen) => void navigateTo(screen)}
          registerFlushHandler={registerFlushHandler}
        />
      )}

      {activeScreen === 'predictor' && (
        <GradePredictorView
          user={user}
          branches={branches}
          semesters={semesters}
          selectedSemesterId={selectedSemesterId}
          onSelectSemester={setSelectedSemesterId}
          onNavigate={(screen) => void navigateTo(screen)}
        />
      )}

      {activeScreen === 'target' && (
        <TargetSgpaView
          user={user}
          branches={branches}
          semesters={semesters}
          selectedSemesterId={selectedSemesterId}
          onSelectSemester={setSelectedSemesterId}
          targetPlan={targetPlan}
          onChangeTargetPlan={setTargetPlan}
          onNavigate={(screen) =>
            void navigateTo(screen, screen === 'analyzer' ? 'target' : undefined)
          }
        />
      )}

      {activeScreen === 'analyzer' && (
        <PerformanceAnalyzerView
          key={analyzerMode}
          user={user}
          semesters={semesters}
          selectedSemesterId={selectedSemesterId}
          onSelectSemester={setSelectedSemesterId}
          targetPlan={targetPlan}
          defaultMode={analyzerMode}
          onNavigate={(screen) => void navigateTo(screen)}
        />
      )}

      {activeScreen === 'comparison' && (
        <EstimateVsActualView
          user={user}
          semesters={semesters}
          selectedSemesterId={selectedSemesterId}
          onSelectSemester={setSelectedSemesterId}
          onSemesterUpdated={handleSemesterUpdated}
          onOpenAnalyzerComparison={() => void navigateTo('analyzer', 'comparison')}
          onNavigate={(screen) => void navigateTo(screen)}
        />
      )}

      {activeScreen === 'rules' && (
        <GradingRulesView
          rules={rules}
          activeRuleId={activeRuleId}
          onRuleChanged={handleRuleChanged}
        />
      )}

      {accountOpen && (
        <AccountModal
          user={user}
          branches={branches}
          onClose={() => setAccountOpen(false)}
          onUpdated={handleDetailsSaved}
          onSignOut={handleSignOut}
        />
      )}
    </AppShell>
  );
}
