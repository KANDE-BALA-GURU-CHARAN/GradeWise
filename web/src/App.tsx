import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BranchOption,
  EnrichedSemester,
  GradingRuleConfig,
  ImportMode,
  ScreenId,
  StudentProfile,
  TargetPlanState,
} from './types';
import { api, setAuthToken } from './lib/api';
import {
  loadFirestoreSemesters,
  loadFirestoreUserProfile,
  saveFirestoreSemester,
  saveFirestoreUserProfile,
  signOutFirebase,
  subscribeFirebaseAuth,
} from './lib/firebase';
import { AppShell } from './components/AppShell';
import { OnboardingView } from './components/OnboardingView';
import { OverviewView } from './components/OverviewView';
import { GradePredictorView } from './components/GradePredictorView';
import { TargetSgpaView } from './components/TargetSgpaView';
import { PerformanceAnalyzerView } from './components/PerformanceAnalyzerView';
import { EstimateVsActualView } from './components/EstimateVsActualView';
import { GradingRulesView } from './components/GradingRulesView';
import { AccountModal } from './components/AccountModal';
import { ResultImportModal } from './components/ResultImportModal';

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
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [semesters, setSemesters] = useState<EnrichedSemester[]>([]);
  const [selectedSemesterId, setSelectedSemesterId] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<ScreenId>('overview');
  const [analyzerMode, setAnalyzerMode] = useState<'target' | 'comparison'>('target');
  const [targetPlan, setTargetPlan] = useState<TargetPlanState | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [importModal, setImportModal] = useState<{ open: boolean; mode: ImportMode }>({
    open: false,
    mode: 'both',
  });
  const [importRevision, setImportRevision] = useState(0);

  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const semesterSyncTimers = useRef<Record<string, number>>({});
  const restoredOnceRef = useRef(false);
  const currentUserRef = useRef<StudentProfile | null>(null);

  useEffect(() => {
    currentUserRef.current = user;
  }, [user]);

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

  const loadWorkspace = useCallback(async (preferredSemNumber?: number): Promise<EnrichedSemester[]> => {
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
    return semRes.semesters;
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
    async (loggedInUser: StudentProfile, nextFirebaseUid?: string) => {
      setTargetPlan(null);
      setActiveScreen('overview');
      setFirebaseUid(nextFirebaseUid ?? null);

      let effectiveUser = loggedInUser;
      let preloaded = false;
      if (nextFirebaseUid) {
        try {
          const [remoteProfile, remoteSemesters] = await Promise.all([
            loadFirestoreUserProfile(nextFirebaseUid),
            loadFirestoreSemesters(nextFirebaseUid),
          ]);
          if (remoteProfile?.onboardingComplete || remoteSemesters.length > 0) {
            const synced = await api.firebaseSyncWorkspace({
              profile: remoteProfile
                ? {
                    name: remoteProfile.name,
                    hallTicketNo: remoteProfile.hallTicketNo,
                    program: remoteProfile.program,
                    branchId: remoteProfile.branchId,
                    section: remoteProfile.section,
                    presentSemester: remoteProfile.presentSemester,
                    joinedYear: remoteProfile.joinedYear,
                    expectedGradYear: remoteProfile.expectedGradYear,
                    onboardingComplete: remoteProfile.onboardingComplete,
                  }
                : undefined,
              semesters: remoteSemesters.map((s) => ({
                semesterId: s.semesterId,
                semesterNumber: s.semesterNumber,
                branchId: s.branchId,
                academicYear: s.academicYear,
                batch: s.batch,
                stage: s.stage,
                subjects: s.subjects,
                draftEntries: s.draftEntries,
                officialResult: s.officialResult,
              })),
            });
            effectiveUser = synced.user;
            if (Array.isArray(synced.semesters) && Array.isArray(synced.rules)) {
              setSemesters(synced.semesters);
              setRules(synced.rules);
              setActiveRuleId(synced.activeRuleId);
              setSelectedSemesterId(
                synced.semesters.find((s) => s.semesterNumber === effectiveUser.presentSemester)?.id ??
                  synced.semesters[synced.semesters.length - 1]?.id ??
                  null,
              );
              preloaded = true;

              // Backfill any missing semester documents into Firestore in the background
              if (remoteProfile?.onboardingComplete && synced.semesters.length > remoteSemesters.length) {
                const remoteIds = new Set(remoteSemesters.map((rs) => rs.semesterId));
                for (const s of synced.semesters) {
                  if (!remoteIds.has(s.id)) {
                    void saveFirestoreSemester(nextFirebaseUid, s).catch(() => {});
                  }
                }
              }
            }
          }
        } catch (err) {
          console.error('Could not restore Firestore workspace:', err);
        }
      }

      if (!preloaded && effectiveUser.onboardingComplete) {
        await loadWorkspace(effectiveUser.presentSemester);
      }
      setUser(effectiveUser);
    },
    [loadWorkspace],
  );

  // Restore persisted Firebase Google session automatically on browser refresh
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeFirebaseAuth((fbUser) => {
      if (!active) return;
      if (restoredOnceRef.current) {
        setAuthReady(true);
        return;
      }
      restoredOnceRef.current = true;

      if (!fbUser || !fbUser.emailVerified || currentUserRef.current) {
        setAuthReady(true);
        return;
      }

      void (async () => {
        try {
          const idToken = await fbUser.getIdToken();
          const { user: restoredUser, firebaseUid: uid } = await api.firebaseGoogleLogin(idToken);
          if (!active) return;
          if (!currentUserRef.current) {
            await handleAuthSuccess(restoredUser, uid);
          }
        } catch (err) {
          console.error('Could not restore Firebase session on refresh:', err);
        } finally {
          if (active) setAuthReady(true);
        }
      })();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [handleAuthSuccess]);

  const handleDetailsSaved = useCallback(
    async (updatedUser: StudentProfile) => {
      setTargetPlan(null);
      setSelectedSemesterId(null);
      const loadedSemesters = await loadWorkspace(updatedUser.presentSemester);
      setUser(updatedUser);
      setActiveScreen('overview');
      if (firebaseUid && updatedUser.authProvider === 'google') {
        void (async () => {
          try {
            await saveFirestoreUserProfile(firebaseUid, updatedUser);
            await Promise.all(loadedSemesters.map((s) => saveFirestoreSemester(firebaseUid, s)));
          } catch (err) {
            console.error('Could not sync profile to Firestore:', err);
          }
        })();
      }
    },
    [firebaseUid, loadWorkspace],
  );

  const handleSemesterUpdated = useCallback(
    (updated: EnrichedSemester) => {
      setSemesters((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      if (firebaseUid && user?.authProvider === 'google') {
        const existingTimer = semesterSyncTimers.current[updated.id];
        if (existingTimer) window.clearTimeout(existingTimer);
        semesterSyncTimers.current[updated.id] = window.setTimeout(() => {
          void saveFirestoreSemester(firebaseUid, updated).catch((err) => {
            console.error('Could not sync semester to Firestore:', err);
          });
          delete semesterSyncTimers.current[updated.id];
        }, 1200);
      }
    },
    [firebaseUid, user?.authProvider],
  );

  const handleRuleChanged = useCallback(
    async (ruleId: string) => {
      setActiveRuleId(ruleId);
      await loadWorkspace(user?.presentSemester);
    },
    [loadWorkspace, user?.presentSemester],
  );

  const handleSignOut = useCallback(async () => {
    Object.values(semesterSyncTimers.current).forEach((t) => window.clearTimeout(t));
    semesterSyncTimers.current = {};
    await Promise.all([api.logout(), signOutFirebase()]);
    setAuthToken(null);
    setFirebaseUid(null);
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

  if (booting || !authReady) {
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
          onOpenImport={() => setImportModal({ open: true, mode: 'both' })}
          importRevision={importRevision}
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
          onOpenImport={() => setImportModal({ open: true, mode: 'official' })}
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

      {importModal.open && (
        <ResultImportModal
          semesters={semesters.filter(
            (s) => s.semesterNumber >= 1 && s.semesterNumber <= user.presentSemester,
          )}
          initialSemesterId={selectedSemesterId}
          branchHint={branches.find((b) => b.id === user.branchId)?.abbreviation ?? user.branchId}
          defaultImportMode={importModal.mode}
          onClose={() => setImportModal((prev) => ({ ...prev, open: false }))}
          onImported={({ semester, targetPlan: nextPlan, navigateTo: nextScreen, analyzerMode: nextAnalyzerMode }) => {
            handleSemesterUpdated(semester);
            setSelectedSemesterId(semester.id);
            setImportRevision((r) => r + 1);
            if (nextPlan) {
              setTargetPlan(nextPlan);
            }
            if (nextScreen) {
              void navigateTo(nextScreen, nextAnalyzerMode);
            }
          }}
        />
      )}
    </AppShell>
  );
}
