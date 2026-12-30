import type {
  BranchOption,
  CgpaSummary,
  CohortStatsResult,
  EnrichedSemester,
  EstimateVsActualSummary,
  GradingRuleConfig,
  ImportMode,
  PredictionPayload,
  ScannedResultPayload,
  ScannedSubjectItem,
  StudentProfile,
  SubjectMarkRecord,
  TargetSgpaResult,
  WorkflowStage,
} from '../types';

// Keep auth session token strictly in JS memory — never in localStorage or sessionStorage
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const resp = await fetch(`/api${path}`, { ...init, headers });
  const text = await resp.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!resp.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Request failed (${resp.status}).`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  health: () =>
    request<{ ok: boolean; storage: string; plannedDatabase: string; predictorService: string }>('/health'),

  guestLogin: async () => {
    const res = await request<{ token: string; user: StudentProfile }>('/auth/guest', { method: 'POST' });
    setAuthToken(res.token);
    return res.user;
  },

  googleLocalLogin: async (email: string, name?: string) => {
    const res = await request<{ token: string; user: StudentProfile }>('/auth/google-local', {
      method: 'POST',
      body: JSON.stringify({ email, name }),
    });
    setAuthToken(res.token);
    return res.user;
  },

  firebaseGoogleLogin: async (idToken: string) => {
    const res = await request<{ token: string; user: StudentProfile; firebaseUid: string }>(
      '/auth/firebase-google',
      {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      },
    );
    setAuthToken(res.token);
    return { user: res.user, firebaseUid: res.firebaseUid };
  },

  firebaseSyncWorkspace: (payload: {
    profile?: {
      name: string;
      hallTicketNo: string;
      program: string;
      branchId: string;
      section: string;
      presentSemester: number;
      joinedYear: string;
      expectedGradYear: string;
      onboardingComplete: boolean;
    };
    semesters?: Array<{
      semesterId: string;
      semesterNumber: number;
      branchId: string;
      academicYear: string;
      batch: string;
      stage: WorkflowStage;
      subjects: unknown[];
      draftEntries: SubjectMarkRecord[];
      officialResult: unknown;
    }>;
  }) =>
    request<{
      user: StudentProfile;
      semesters: EnrichedSemester[];
      rules: GradingRuleConfig[];
      activeRuleId: string;
    }>('/auth/firebase-sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: async (email: string, password: string) => {
    const res = await request<{ token: string; user: StudentProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    return res.user;
  },

  register: async (payload: { name: string; email: string; password: string; branchId: string; batch: string }) => {
    const res = await request<{ token: string; user: StudentProfile }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    return res.user;
  },

  logout: async () => {
    try {
      await request('/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },

  saveProfileDetails: (payload: {
    name: string;
    hallTicketNo: string;
    program: string;
    branchId: string;
    section: string;
    presentSemester: number;
    joinedYear: string;
    expectedGradYear: string;
  }) => request<{ user: StudentProfile }>('/profile/details', { method: 'PUT', body: JSON.stringify(payload) }),

  updateProfile: (payload: { branchId?: string; batch?: string; name?: string }) =>
    request<{ user: StudentProfile }>('/profile', { method: 'PATCH', body: JSON.stringify(payload) }),

  addSubject: (
    semesterId: string,
    payload: { code: string; name: string; credits: number; courseMode: 'regular' | 'lab' },
  ) =>
    request<{ semester: EnrichedSemester }>(`/semesters/${encodeURIComponent(semesterId)}/subjects`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteSubject: (semesterId: string, subjectId: string) =>
    request<{ semester: EnrichedSemester }>(
      `/semesters/${encodeURIComponent(semesterId)}/subjects/${encodeURIComponent(subjectId)}`,
      { method: 'DELETE' },
    ),

  branches: () => request<{ branches: BranchOption[] }>('/branches'),

  rules: () => request<{ rules: GradingRuleConfig[]; activeRuleId: string }>('/rules'),

  selectRule: (ruleId: string) =>
    request<{ activeRuleId: string }>('/rules/select', { method: 'POST', body: JSON.stringify({ ruleId }) }),

  updateRule: (ruleId: string, payload: Partial<GradingRuleConfig>) =>
    request<{ rule: GradingRuleConfig }>(`/rules/${encodeURIComponent(ruleId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  semesters: () =>
    request<{ semesters: EnrichedSemester[]; cgpa: CgpaSummary; activeRule: GradingRuleConfig }>('/semesters'),

  createSemester: (payload: {
    branchId: string;
    semesterNumber: number;
    academicYear: string;
    batch: string;
  }) => request<{ semester: EnrichedSemester; existed: boolean }>('/semesters', { method: 'POST', body: JSON.stringify(payload) }),

  saveDraft: (semesterId: string, entries: SubjectMarkRecord[], stage: WorkflowStage) =>
    request<{ semester: EnrichedSemester }>(`/semesters/${encodeURIComponent(semesterId)}/draft`, {
      method: 'PUT',
      body: JSON.stringify({ entries, stage }),
    }),

  saveSnapshot: (semesterId: string, stage: WorkflowStage, note?: string) =>
    request<{ semester: EnrichedSemester }>(`/semesters/${encodeURIComponent(semesterId)}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({ stage, note }),
    }),

  saveOfficialResult: (
    semesterId: string,
    payload: {
      subjects: Array<{
        subjectId: string;
        actualGrade: string | null;
        actualGradePoint: number | null;
        status: string;
        attemptNumber: number;
      }>;
      officialSgpa: number | null;
      correctionReason?: string;
    },
  ) =>
    request<{ semester: EnrichedSemester }>(`/semesters/${encodeURIComponent(semesterId)}/official-result`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  simulateTarget: (semesterId: string, targetSgpa: number) =>
    request<{ result: TargetSgpaResult; rule: { id: string; name: string; mode: string; disclaimer: string } }>(
      `/semesters/${encodeURIComponent(semesterId)}/simulate-target`,
      { method: 'POST', body: JSON.stringify({ targetSgpa }) },
    ),

  compare: (semesterId: string, baselineStage: WorkflowStage) =>
    request<{ summary: EstimateVsActualSummary }>(
      `/semesters/${encodeURIComponent(semesterId)}/compare?baselineStage=${baselineStage}`,
    ),

  predict: (semesterId: string) =>
    request<PredictionPayload>(`/semesters/${encodeURIComponent(semesterId)}/predict`),

  cohorts: (branchId: string, semesterNumber: number) =>
    request<{
      cohorts: Array<{ subjectCode: string; subjectName: string; stats: CohortStatsResult }>;
      minCohortSize: number;
      isSynthetic: boolean;
    }>(`/cohorts?branchId=${encodeURIComponent(branchId)}&semesterNumber=${semesterNumber}`),

  scanResult: (payload: {
    fileDataBase64?: string;
    mimeType?: string;
    pastedText?: string;
    semesterNumber?: number;
    branchHint?: string;
  }) =>
    request<ScannedResultPayload>('/import/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importSemesterData: (
    semesterId: string,
    payload: {
      mode: ImportMode;
      markKind: 'actual' | 'estimate';
      officialSgpa: number | null;
      subjects: ScannedSubjectItem[];
    },
  ) =>
    request<{
      semester: EnrichedSemester;
      importedCount: number;
      marksImportedCount: number;
      officialImportedCount: number;
    }>(`/semesters/${encodeURIComponent(semesterId)}/import`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

