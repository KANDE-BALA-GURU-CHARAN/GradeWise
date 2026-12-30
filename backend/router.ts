import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getSchemeForCourseMode, getSubjectsForBranchSemester, SUBJECT_CATALOG } from './config/branches.js';
import {
  calculateCgpa,
  calculateSemesterFromMarks,
  calculateSgpa,
  clampMark,
  compareEstimateVsActual,
  evaluateCohortStats,
  simulateTargetSgpa,
} from './gradingEngine.js';
import {
  getDb,
  hashPassword,
  issueSessionToken,
  revokeSessionToken,
  sanitizeUser,
  saveDatabase,
  verifyPassword,
  verifySessionToken,
} from './store/localStore.js';
import { verifyFirebaseIdToken } from './firebaseAuth.js';
import {
  MAX_SCAN_SUBJECTS,
  ScanError,
  scanResultDocument,
  type ScannedMarks,
} from './resultScanner.js';
import type {
  AssessmentKey,
  CourseMode,
  CourseStatus,
  GradingRuleConfig,
  OfficialSubjectResult,
  SemesterRecord,
  StageSnapshot,
  SubjectDefinition,
  SubjectMarkRecord,
  SubjectPrediction,
  WorkflowStage,
} from './types';

interface AuthedRequest extends Request {
  userId?: string;
  bearerToken?: string;
}

const STAGE_LABELS: Record<WorkflowStage, string> = {
  1: 'CAT 1 entered; later marks estimated',
  2: 'CAT 2 actual entered',
  3: 'ABL/lab actual entered',
  4: 'Post-exam estimate',
  5: 'Actual results entered',
};

const PREDICTOR_URL = (process.env.PREDICTOR_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const uid = verifySessionToken(token);
  if (!uid) {
    res.status(401).json({ error: 'Authentication required. Please sign in or enter the local demo profile.' });
    return;
  }
  const db = getDb();
  if (!db.users.some((u) => u.id === uid)) {
    res.status(401).json({ error: 'Session user not found.' });
    return;
  }
  req.userId = uid;
  req.bearerToken = token;
  next();
}

function getActiveRule(userId: string, requestedRuleId?: string): GradingRuleConfig {
  const db = getDb();
  if (requestedRuleId) {
    const found = db.gradingRules.find((r) => r.id === requestedRuleId);
    if (found) return found;
  }
  const activeId = db.activeRuleIdByUser[userId];
  return db.gradingRules.find((r) => r.id === activeId) ?? db.gradingRules[0];
}

function getUserSemesters(userId: string): SemesterRecord[] {
  const db = getDb();
  if (!db.semestersByUser[userId]) {
    db.semestersByUser[userId] = [];
  }
  return db.semestersByUser[userId];
}

function ensureUserSemesters(user: {
  id: string;
  branchId: string;
  presentSemester: number;
  joinedYear: string;
  batch: string;
  regulation: string;
  onboardingComplete: boolean;
}): boolean {
  if (!user.onboardingComplete || !user.branchId || user.presentSemester < 1) return false;
  const db = getDb();
  if (!db.branches.some((b) => b.id === user.branchId)) return false;
  const list = getUserSemesters(user.id);
  let createdAny = false;
  const maxSem = Math.min(8, Math.max(1, Math.trunc(user.presentSemester)));
  for (let semNum = 1; semNum <= maxSem; semNum++) {
    const existing = list.find((s) => s.branchId === user.branchId && s.semesterNumber === semNum);
    if (!existing) {
      const semId = `sem-${crypto.randomUUID().slice(0, 8)}`;
      const subjects = getSubjectsForBranchSemester(user.branchId, semNum, db.customSubjects, semId);
      const draftEntries: SubjectMarkRecord[] = subjects.map((s) => ({
        subjectId: s.id,
        customCode: s.code,
        customName: s.name,
        customCredits: s.credits,
        courseMode: s.category === 'Laboratory' ? 'lab' : 'regular',
        status: s.isGraded ? 'graded' : 'non_graded',
        attemptNumber: 1,
        marks: {},
      }));
      const yearOffset = Math.floor((semNum - 1) / 2);
      const baseYear = Number(user.joinedYear);
      const academicYear =
        Number.isFinite(baseYear) && baseYear >= 2000
          ? `${baseYear + yearOffset}-${String(baseYear + yearOffset + 1).slice(-2)}`
          : '';
      list.push({
        id: semId,
        branchId: user.branchId,
        semesterNumber: semNum,
        academicYear,
        batch: user.batch,
        regulation: user.regulation,
        currentStage: semNum < maxSem ? 5 : 1,
        draftEntries,
        snapshots: [],
        officialResult: null,
        isSynthetic: false,
        updatedAt: new Date().toISOString(),
      });
      createdAny = true;
    }
  }
  if (createdAny) {
    list.sort((a, b) => a.semesterNumber - b.semesterNumber);
    saveDatabase();
  }
  return createdAny;
}

function buildSubjectLookup(branchId?: string): Map<string, SubjectDefinition> {
  const db = getDb();
  const map = new Map<string, SubjectDefinition>();
  for (const s of [...SUBJECT_CATALOG, ...db.customSubjects]) {
    if (!branchId || s.branchId === branchId) map.set(s.id, s);
  }
  return map;
}

function enrichSemester(sem: SemesterRecord, rule: GradingRuleConfig) {
  const db = getDb();
  const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
  const { subjectOutcomes, estimatedSgpa } = calculateSemesterFromMarks(
    subjects,
    sem.draftEntries,
    rule,
    db.cohorts,
    {
      branchId: sem.branchId,
      semesterNumber: sem.semesterNumber,
      academicYear: sem.academicYear,
      batch: sem.batch,
    },
  );
  const stage4 = sem.snapshots.find((sn) => sn.stage === 4) ?? sem.snapshots[sem.snapshots.length - 1] ?? null;
  const comparison =
    sem.officialResult ? compareEstimateVsActual(sem, stage4, sem.officialResult, subjects, rule.roundingDecimals) : null;

  return {
    ...sem,
    subjects,
    activeCalculation: {
      ruleId: rule.id,
      ruleName: rule.name,
      ruleMode: rule.mode,
      isConfirmedByUniversity: rule.isConfirmedByUniversity,
      disclaimer: rule.disclaimer,
      estimatedSgpa,
      subjectOutcomes,
    },
    comparison,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    let predictorOnline = false;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 800);
      const resp = await fetch(`${PREDICTOR_URL}/health`, { signal: ctrl.signal });
      clearTimeout(timer);
      predictorOnline = resp.ok;
    } catch {
      predictorOnline = false;
    }
    res.json({
      ok: true,
      service: 'gradewise-api',
      storage: 'local_json_prototype',
      plannedDatabase: 'postgresql_neon',
      predictorService: predictorOnline ? 'online' : 'offline_using_local_fallback',
    });
  });

  // --- Auth (Local prototype with scrypt password hashing; structured for future server auth) ---

  router.post('/auth/guest', (_req, res) => {
    const db = getDb();
    const id = `guest-${crypto.randomUUID().slice(0, 8)}`;
    const guestUser = {
      id,
      name: '',
      email: `guest-${id}@local.session`,
      authProvider: 'guest' as const,
      hallTicketNo: '',
      program: '',
      branchId: '',
      section: '',
      presentSemester: 0,
      joinedYear: '',
      expectedGradYear: '',
      batch: '',
      regulation: 'DEMO-REG (Unconfirmed)',
      onboardingComplete: false,
      isDemo: false,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    };
    db.users.push(guestUser);
    db.activeRuleIdByUser[id] = db.gradingRules[0].id;
    db.semestersByUser[id] = [];
    saveDatabase();
    const token = issueSessionToken(id);
    res.status(201).json({ token, user: sanitizeUser(guestUser) });
  });

  router.post('/auth/google-local', (req, res) => {
    const { email, name } = req.body ?? {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid Google email address.' });
      return;
    }
    const db = getDb();
    const normalized = email.trim().toLowerCase();
    let user = db.users.find((u) => u.email.toLowerCase() === normalized);
    if (!user) {
      const id = `gusr-${crypto.randomUUID().slice(0, 8)}`;
      user = {
        id,
        name: typeof name === 'string' && name.trim().length >= 2 ? name.trim().toUpperCase().slice(0, 80) : '',
        email: normalized,
        authProvider: 'google',
        hallTicketNo: '',
        program: '',
        branchId: '',
        section: '',
        presentSemester: 0,
        joinedYear: '',
        expectedGradYear: '',
        batch: '',
        regulation: 'DEMO-REG (Unconfirmed)',
        onboardingComplete: false,
        isDemo: false,
        createdAt: new Date().toISOString(),
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
      };
      db.users.push(user);
      db.activeRuleIdByUser[id] = db.gradingRules[0].id;
      db.semestersByUser[id] = [];
      saveDatabase();
    }
    const token = issueSessionToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  // Real Firebase Google Sign-In (cryptographically verifies RS256 Firebase ID token)
  router.post('/auth/firebase-google', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
    let verified;
    try {
      verified = await verifyFirebaseIdToken(idToken);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Invalid Google authentication token.',
      });
      return;
    }

    const db = getDb();
    const expectedId = `fb-${verified.uid}`;
    let user =
      db.users.find((u) => u.id === expectedId) ??
      db.users.find((u) => u.email.toLowerCase() === verified.email);

    if (!user) {
      user = {
        id: expectedId,
        name: verified.name ? verified.name.toUpperCase().slice(0, 80) : '',
        email: verified.email,
        authProvider: 'google',
        hallTicketNo: '',
        program: '',
        branchId: '',
        section: '',
        presentSemester: 0,
        joinedYear: '',
        expectedGradYear: '',
        batch: '',
        regulation: 'DEMO-REG (Unconfirmed)',
        onboardingComplete: false,
        isDemo: false,
        createdAt: new Date().toISOString(),
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
      };
      db.users.push(user);
      db.activeRuleIdByUser[user.id] = db.gradingRules[0].id;
      db.semestersByUser[user.id] = [];
      saveDatabase();
    } else if (user.authProvider !== 'google') {
      user.authProvider = 'google';
      saveDatabase();
    }

    const token = issueSessionToken(user.id);
    res.json({ token, user: sanitizeUser(user), firebaseUid: verified.uid });
  });

  // Hydrate server session from Firestore for returning Firebase Google users (e.g. after Vercel cold start)
  router.post('/auth/firebase-sync', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.userId)!;
    if (user.authProvider !== 'google') {
      res.status(403).json({ error: 'Firestore sync is only available for Google accounts.' });
      return;
    }

    const rawProfile = req.body?.profile;
    if (rawProfile && typeof rawProfile === 'object') {
      const p = rawProfile as Record<string, unknown>;
      const branchOk =
        typeof p.branchId === 'string' && db.branches.some((b) => b.id === p.branchId);
      const semNum = Number(p.presentSemester);
      if (p.onboardingComplete === true && branchOk && Number.isInteger(semNum) && semNum >= 1 && semNum <= 8) {
        user.name = typeof p.name === 'string' ? p.name.trim().toUpperCase().slice(0, 80) : user.name;
        user.hallTicketNo =
          typeof p.hallTicketNo === 'string'
            ? p.hallTicketNo.trim().toUpperCase().slice(0, 24)
            : user.hallTicketNo;
        user.program = typeof p.program === 'string' ? p.program.trim().slice(0, 24) : user.program;
        user.branchId = p.branchId as string;
        user.section =
          typeof p.section === 'string' ? p.section.replace(/[^0-9]/g, '').slice(0, 12) : '';
        user.presentSemester = semNum;
        user.joinedYear =
          typeof p.joinedYear === 'string' && /^\d{4}$/.test(p.joinedYear.trim())
            ? p.joinedYear.trim()
            : '';
        user.expectedGradYear =
          typeof p.expectedGradYear === 'string' && /^\d{4}$/.test(p.expectedGradYear.trim())
            ? p.expectedGradYear.trim()
            : '';
        user.batch =
          user.joinedYear && user.expectedGradYear
            ? `${user.joinedYear}-${user.expectedGradYear.slice(-2)}`
            : '';
        user.onboardingComplete = true;
      }
    }

    const rawSemesters = Array.isArray(req.body?.semesters) ? req.body.semesters.slice(0, 20) : [];
    if (rawSemesters.length > 0) {
      const restored: SemesterRecord[] = [];
      for (const item of rawSemesters) {
        if (!item || typeof item !== 'object') continue;
        const s = item as Record<string, unknown>;
        const semId =
          typeof s.semesterId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s.semesterId)
            ? s.semesterId
            : '';
        const semNum = Number(s.semesterNumber);
        if (!semId || !Number.isInteger(semNum) || semNum < 1 || semNum > 8) continue;

        const branchId =
          typeof s.branchId === 'string' && db.branches.some((b) => b.id === s.branchId)
            ? s.branchId
            : user.branchId || db.branches[0].id;

        const subjectsRaw = Array.isArray(s.subjects) ? s.subjects.slice(0, 20) : [];
        for (const subj of subjectsRaw) {
          if (!subj || typeof subj !== 'object') continue;
          const sd = subj as SubjectDefinition;
          if (!sd.id || typeof sd.id !== 'string' || !sd.code || !sd.name) continue;
          const ownedCopy: SubjectDefinition = {
            ...sd,
            branchId,
            semesterNumber: semNum,
            ownerUserId: user.id,
            semesterId: semId,
            scheme: getSchemeForCourseMode(sd.category === 'Laboratory' ? 'lab' : 'regular'),
          };
          const existingIdx = db.customSubjects.findIndex(
            (cs) => cs.id === ownedCopy.id && cs.ownerUserId === user.id,
          );
          if (existingIdx >= 0) {
            db.customSubjects[existingIdx] = ownedCopy;
          } else {
            db.customSubjects.push(ownedCopy);
          }
        }

        const draftEntries = Array.isArray(s.draftEntries)
          ? (s.draftEntries.slice(0, 20) as SubjectMarkRecord[])
          : [];
        const stageNum = Math.max(1, Math.min(5, Number(s.stage) || 1)) as WorkflowStage;

        restored.push({
          id: semId,
          branchId,
          semesterNumber: semNum,
          academicYear:
            typeof s.academicYear === 'string' ? s.academicYear.slice(0, 20) : '',
          batch: typeof s.batch === 'string' ? s.batch.slice(0, 20) : user.batch,
          regulation: user.regulation,
          currentStage: stageNum,
          draftEntries,
          snapshots: [],
          officialResult:
            s.officialResult && typeof s.officialResult === 'object'
              ? (s.officialResult as SemesterRecord['officialResult'])
              : null,
          isSynthetic: false,
          updatedAt: new Date().toISOString(),
        });
      }

      if (restored.length > 0) {
        restored.sort((a, b) => a.semesterNumber - b.semesterNumber);
        db.semestersByUser[user.id] = restored;
      }
    }

    ensureUserSemesters(user);
    saveDatabase();
    const rule = getActiveRule(user.id);
    const maxSem = user.presentSemester || 4;
    const activeSemesters = getUserSemesters(user.id)
      .filter((s) => s.semesterNumber >= 1 && s.semesterNumber <= maxSem && (!user.onboardingComplete || s.branchId === user.branchId || user.isDemo))
      .sort((a, b) => a.semesterNumber - b.semesterNumber)
      .map((sem) => enrichSemester(sem, rule));
    res.json({
      user: sanitizeUser(user),
      semesters: activeSemesters,
      rules: db.gradingRules,
      activeRuleId: rule.id,
    });
  });

  router.post('/auth/register', (req, res) => {
    const { name, email, password, branchId, batch } = req.body ?? {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
      return;
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid VVITU or personal email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    const db = getDb();
    const normalizedEmail = email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists locally.' });
      return;
    }
    const validBranch = db.branches.find((b) => b.id === branchId) ?? db.branches[0];
    const id = `usr-${crypto.randomUUID()}`;
    const newUser = {
      id,
      name: name.trim().slice(0, 80),
      email: normalizedEmail,
      authProvider: 'vvitu_email' as const,
      hallTicketNo: '',
      program: 'B.Tech',
      branchId: validBranch.id,
      section: '',
      presentSemester: 4,
      joinedYear: '2024',
      expectedGradYear: '2028',
      batch: typeof batch === 'string' && batch.trim() ? batch.trim().slice(0, 20) : '2024-28',
      regulation: 'DEMO-REG (Unconfirmed)',
      onboardingComplete: false,
      isDemo: false,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(password),
    };
    db.users.push(newUser);
    db.activeRuleIdByUser[id] = db.gradingRules[0].id;
    db.semestersByUser[id] = [];
    saveDatabase();

    const token = issueSessionToken(id);
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  router.post('/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user || user.isDemo || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = issueSessionToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.bearerToken) revokeSessionToken(req.bearerToken);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.userId)!;
    res.json({ user: sanitizeUser(user) });
  });

  // Save college details and automatically provision semesters 1..presentSemester ONLY
  router.put('/profile/details', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.userId)!;
    const body = req.body ?? {};

    if (typeof body.name !== 'string' || body.name.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (typeof body.hallTicketNo !== 'string' || body.hallTicketNo.trim().length < 4) {
      res.status(400).json({ error: 'Please enter your roll / hall ticket number.' });
      return;
    }
    const branch = db.branches.find((b) => b.id === body.branchId);
    if (!branch) {
      res.status(400).json({ error: 'Please choose a valid B.Tech branch.' });
      return;
    }
    const presentSemester = Number(body.presentSemester);
    if (!Number.isInteger(presentSemester) || presentSemester < 1 || presentSemester > 8) {
      res.status(400).json({ error: 'Present semester must be between 1 and 8.' });
      return;
    }

    const joinedYear = typeof body.joinedYear === 'string' && /^\d{4}$/.test(body.joinedYear.trim())
      ? body.joinedYear.trim()
      : '';
    const expectedGradYear = typeof body.expectedGradYear === 'string' && /^\d{4}$/.test(body.expectedGradYear.trim())
      ? body.expectedGradYear.trim()
      : joinedYear
        ? String(Number(joinedYear) + 4)
        : '';
    const cleanedSection = typeof body.section === 'string'
      ? body.section.replace(/[^0-9]/g, '').slice(0, 12)
      : '';

    user.name = body.name.trim().toUpperCase().slice(0, 80);
    user.hallTicketNo = body.hallTicketNo.trim().toUpperCase().slice(0, 24);
    user.program = typeof body.program === 'string' && body.program.trim() ? body.program.trim().slice(0, 24) : '';
    user.branchId = branch.id;
    user.section = cleanedSection;
    user.presentSemester = presentSemester;
    user.joinedYear = joinedYear;
    user.expectedGradYear = expectedGradYear;
    user.batch = joinedYear && expectedGradYear ? `${joinedYear}-${expectedGradYear.slice(-2)}` : '';
    user.onboardingComplete = true;

    ensureUserSemesters(user);
    saveDatabase();
    res.json({ user: sanitizeUser(user) });
  });

  router.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.userId)!;
    const { branchId, batch, name } = req.body ?? {};
    if (typeof branchId === 'string' && db.branches.some((b) => b.id === branchId)) {
      user.branchId = branchId;
    }
    if (typeof batch === 'string' && batch.trim()) {
      user.batch = batch.trim().slice(0, 20);
    }
    if (typeof name === 'string' && name.trim().length >= 2) {
      user.name = name.trim().slice(0, 80);
    }
    saveDatabase();
    res.json({ user: sanitizeUser(user) });
  });

  // --- Reference data (official branch list & grading rules) ---
  router.get('/branches', (_req, res) => {
    const db = getDb();
    res.json({ branches: db.branches });
  });

  router.get('/subjects', (req, res) => {
    const db = getDb();
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : 'cse';
    const sem = Number(req.query.semesterNumber || 5);
    const subjects = getSubjectsForBranchSemester(branchId, Number.isFinite(sem) ? sem : 5, db.customSubjects);
    res.json({ subjects, isSyntheticCatalog: false });
  });

  router.get('/rules', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const activeRuleId = db.activeRuleIdByUser[req.userId!] ?? db.gradingRules[0].id;
    res.json({ rules: db.gradingRules, activeRuleId });
  });

  router.post('/rules/select', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const { ruleId } = req.body ?? {};
    if (typeof ruleId !== 'string' || !db.gradingRules.some((r) => r.id === ruleId)) {
      res.status(400).json({ error: 'Selected grading rule not found.' });
      return;
    }
    db.activeRuleIdByUser[req.userId!] = ruleId;
    saveDatabase();
    res.json({ activeRuleId: ruleId });
  });

  router.put('/rules/:ruleId', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.gradingRules.findIndex((r) => r.id === req.params.ruleId);
    if (idx === -1) {
      res.status(404).json({ error: 'Grading rule not found.' });
      return;
    }
    const body = req.body;
    if (!isPlainObject(body)) {
      res.status(400).json({ error: 'Invalid grading rule payload.' });
      return;
    }
    const existing = db.gradingRules[idx];
    const mode = body.mode === 'relative' || body.mode === 'custom' || body.mode === 'absolute' ? body.mode : existing.mode;
    const minCohortSize = Math.max(5, Math.min(200, Number(body.minCohortSize ?? existing.minCohortSize)));
    const passRules = isPlainObject(body.passRules)
      ? {
          minInternalPercent:
            body.passRules.minInternalPercent === null || body.passRules.minInternalPercent === ''
              ? null
              : Math.max(0, Math.min(100, Number(body.passRules.minInternalPercent))),
          minSemPercent:
            body.passRules.minSemPercent === null || body.passRules.minSemPercent === ''
              ? null
              : Math.max(0, Math.min(100, Number(body.passRules.minSemPercent))),
          minTotalPercent: Math.max(0, Math.min(100, Number(body.passRules.minTotalPercent ?? existing.passRules.minTotalPercent))),
        }
      : existing.passRules;

    const gradeBands = Array.isArray(body.gradeBands) && body.gradeBands.length >= 2
      ? body.gradeBands
          .filter(isPlainObject)
          .map((b) => ({
            label: String(b.label || 'G').trim().slice(0, 6),
            gradePoint: Math.max(0, Math.min(10, Number(b.gradePoint ?? 0))),
            minPercent: Math.max(0, Math.min(100, Number(b.minPercent ?? 0))),
            minZScore: Number.isFinite(Number(b.minZScore)) ? Number(b.minZScore) : -99,
            isPass: Boolean(b.isPass),
          }))
      : existing.gradeBands;

    const updated: GradingRuleConfig = {
      ...existing,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 100) : existing.name,
      mode,
      minCohortSize,
      forceDistribution: Boolean(body.forceDistribution),
      includeNonGradedInSgpa: Boolean(body.includeNonGradedInSgpa ?? existing.includeNonGradedInSgpa),
      includeFailedCreditsInDenominator: Boolean(body.includeFailedCreditsInDenominator ?? existing.includeFailedCreditsInDenominator),
      includeAbsentCreditsInDenominator: Boolean(body.includeAbsentCreditsInDenominator ?? existing.includeAbsentCreditsInDenominator),
      retakePolicy:
        body.retakePolicy === 'latest_attempt' || body.retakePolicy === 'average_attempts' || body.retakePolicy === 'replace_previous'
          ? body.retakePolicy
          : existing.retakePolicy,
      academicYear: typeof body.academicYear === 'string' ? body.academicYear.slice(0, 20) : existing.academicYear,
      regulation: typeof body.regulation === 'string' ? body.regulation.slice(0, 40) : existing.regulation,
      batch: typeof body.batch === 'string' ? body.batch.slice(0, 20) : existing.batch,
      // Local prototype never marks rules as officially confirmed by VVITU automatically
      isConfirmedByUniversity: false,
      disclaimer:
        'Illustrative estimate — grading rules not confirmed. Local configuration saved for review.',
      passRules,
      gradeBands,
      updatedAt: new Date().toISOString(),
    };

    db.gradingRules[idx] = updated;
    saveDatabase();
    res.json({ rule: updated });
  });

  // --- Semesters CRUD (strictly capped to 1..user.presentSemester so future sems never appear) ---
  router.get('/semesters', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.users.find((u) => u.id === req.userId!)!;
    ensureUserSemesters(user);
    const rule = getActiveRule(req.userId!, typeof req.query.ruleId === 'string' ? req.query.ruleId : undefined);
    const maxSem = user.presentSemester || 4;
    const semesters = getUserSemesters(req.userId!)
      .filter((s) => s.semesterNumber >= 1 && s.semesterNumber <= maxSem && (!user.onboardingComplete || s.branchId === user.branchId || user.isDemo))
      .sort((a, b) => a.semesterNumber - b.semesterNumber);
    const lookup = new Map<string, SubjectDefinition>();
    for (const s of [...SUBJECT_CATALOG, ...db.customSubjects]) lookup.set(s.id, s);
    for (const sem of semesters) {
      for (const s of getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id)) {
        lookup.set(s.id, s);
      }
    }

    const enriched = semesters.map((sem) => enrichSemester(sem, rule));
    const cgpa = calculateCgpa(semesters, lookup, rule);
    res.json({ semesters: enriched, cgpa, activeRule: rule });
  });

  router.post('/semesters', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const { branchId, semesterNumber, academicYear, batch, regulation } = req.body ?? {};
    const validBranch = db.branches.find((b) => b.id === branchId);
    if (!validBranch) {
      res.status(400).json({ error: 'Please select a valid VVITU branch option.' });
      return;
    }
    const semNum = Number(semesterNumber);
    if (!Number.isInteger(semNum) || semNum < 1 || semNum > 8) {
      res.status(400).json({ error: 'Semester number must be between 1 and 8.' });
      return;
    }

    const userSemesters = getUserSemesters(req.userId!);
    const existing = userSemesters.find((s) => s.branchId === branchId && s.semesterNumber === semNum);
    if (existing) {
      const rule = getActiveRule(req.userId!);
      res.json({ semester: enrichSemester(existing, rule), existed: true });
      return;
    }

    const subjects = getSubjectsForBranchSemester(branchId, semNum, db.customSubjects);
    const draftEntries: SubjectMarkRecord[] = subjects.map((s) => ({
      subjectId: s.id,
      status: s.isGraded ? 'graded' : 'non_graded',
      attemptNumber: 1,
      marks: {},
    }));

    const created: SemesterRecord = {
      id: `sem-${crypto.randomUUID().slice(0, 8)}`,
      branchId,
      semesterNumber: semNum,
      academicYear: typeof academicYear === 'string' && academicYear.trim() ? academicYear.trim().slice(0, 20) : '2026-27',
      batch: typeof batch === 'string' && batch.trim() ? batch.trim().slice(0, 20) : '2024-28',
      regulation: typeof regulation === 'string' && regulation.trim() ? regulation.trim().slice(0, 40) : 'DEMO-REG (Unconfirmed)',
      currentStage: 1,
      draftEntries,
      snapshots: [],
      officialResult: null,
      isSynthetic: false,
      updatedAt: new Date().toISOString(),
    };
    userSemesters.push(created);
    saveDatabase();

    const rule = getActiveRule(req.userId!);
    res.status(201).json({ semester: enrichSemester(created, rule), existed: false });
  });

  // Update draft marks for current stage
  router.put('/semesters/:id/draft', requireAuth, (req: AuthedRequest, res) => {
    const userSemesters = getUserSemesters(req.userId!);
    const sem = userSemesters.find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester record not found for your account.' });
      return;
    }
    const db = getDb();
    const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const subjMap = new Map(subjects.map((s) => [s.id, s]));
    const incoming = req.body?.entries;
    const stage = Number(req.body?.stage ?? sem.currentStage);

    if (!Array.isArray(incoming)) {
      res.status(400).json({ error: 'Invalid marks payload.' });
      return;
    }

    const validated: SubjectMarkRecord[] = [];
    const allowedStatuses: CourseStatus[] = ['graded', 'non_graded', 'absent', 'incomplete', 'failed'];
    const allowedModes: CourseMode[] = ['regular', 'lab'];

    for (const raw of incoming) {
      if (!isPlainObject(raw) || typeof raw.subjectId !== 'string') continue;
      const subj = subjMap.get(raw.subjectId);
      if (!subj) continue;
      const status: CourseStatus = allowedStatuses.includes(raw.status as CourseStatus)
        ? (raw.status as CourseStatus)
        : subj.isGraded
          ? 'graded'
          : 'non_graded';

      const courseMode: CourseMode = allowedModes.includes(raw.courseMode as CourseMode)
        ? (raw.courseMode as CourseMode)
        : subj.category === 'Laboratory'
          ? 'lab'
          : 'regular';
      const effectiveScheme = getSchemeForCourseMode(courseMode);

      const marksObj: SubjectMarkRecord['marks'] = {};
      if (isPlainObject(raw.marks)) {
        for (const comp of effectiveScheme.components) {
          if (!comp.enabled || comp.maxMarks <= 0) continue;
          const m = raw.marks[comp.key];
          if (!isPlainObject(m)) continue;
          const rawVal = m.value;
          if (rawVal === null || rawVal === '' || rawVal === undefined) continue;
          const num = Number(rawVal);
          if (!Number.isFinite(num)) continue;
          marksObj[comp.key as AssessmentKey] = {
            value: clampMark(num, comp.maxMarks),
            kind: m.kind === 'actual' ? 'actual' : 'estimate',
          };
        }
      }

      validated.push({
        subjectId: subj.id,
        customCode:
          typeof raw.customCode === 'string' && raw.customCode.trim()
            ? raw.customCode.trim().toUpperCase().slice(0, 16)
            : undefined,
        customName:
          typeof raw.customName === 'string' && raw.customName.trim()
            ? raw.customName.trim().slice(0, 80)
            : undefined,
        customCredits:
          raw.customCredits !== undefined && raw.customCredits !== null && raw.customCredits !== ''
            ? Math.max(0, Math.min(10, Number(raw.customCredits)))
            : undefined,
        courseMode,
        status,
        attemptNumber: Math.max(1, Number(raw.attemptNumber ?? 1)),
        marks: marksObj,
        notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 240) : undefined,
      });
    }

    sem.draftEntries = validated;
    if (stage >= 1 && stage <= 5) {
      sem.currentStage = stage as WorkflowStage;
    }
    sem.updatedAt = new Date().toISOString();
    saveDatabase();

    const rule = getActiveRule(req.userId!);
    res.json({ semester: enrichSemester(sem, rule) });
  });

  // Allow students to add a custom subject row to their own semester
  router.post('/semesters/:id/subjects', requireAuth, (req: AuthedRequest, res) => {
    const userSemesters = getUserSemesters(req.userId!);
    const sem = userSemesters.find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }
    const { code, name, credits, hasLab, courseMode } = req.body ?? {};
    if (typeof code !== 'string' || code.trim().length < 2) {
      res.status(400).json({ error: 'Enter a subject course code.' });
      return;
    }
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Enter a subject name.' });
      return;
    }
    const cr = Number(credits);
    if (!Number.isFinite(cr) || cr < 0 || cr > 10) {
      res.status(400).json({ error: 'Credits must be between 0 and 10.' });
      return;
    }

    const mode: CourseMode = courseMode === 'lab' ? 'lab' : 'regular';

    const db = getDb();
    const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
    const newSubj: SubjectDefinition = {
      id,
      code: code.trim().toUpperCase().slice(0, 16),
      name: name.trim().slice(0, 80),
      branchId: sem.branchId,
      semesterNumber: sem.semesterNumber,
      credits: cr,
      category: mode === 'lab' ? 'Laboratory' : cr === 0 ? 'Mandatory Non-Graded' : 'Core Theory',
      isGraded: cr > 0,
      isSyntheticCatalog: false,
      ownerUserId: req.userId,
      semesterId: sem.id,
      scheme: getSchemeForCourseMode(mode),
    };
    db.customSubjects.push(newSubj);
    sem.draftEntries.push({
      subjectId: id,
      customCode: newSubj.code,
      customName: newSubj.name,
      customCredits: newSubj.credits,
      courseMode: mode,
      status: newSubj.isGraded ? 'graded' : 'non_graded',
      attemptNumber: 1,
      marks: {},
    });
    sem.updatedAt = new Date().toISOString();
    saveDatabase();

    const rule = getActiveRule(req.userId!);
    res.status(201).json({ semester: enrichSemester(sem, rule) });
  });

  // Delete a custom subject from a semester
  router.delete('/semesters/:id/subjects/:subjectId', requireAuth, (req: AuthedRequest, res) => {
    const userSemesters = getUserSemesters(req.userId!);
    const sem = userSemesters.find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }
    const db = getDb();
    const idx = db.customSubjects.findIndex(
      (s) => s.id === req.params.subjectId && s.semesterId === sem.id && s.ownerUserId === req.userId,
    );
    if (idx !== -1) {
      db.customSubjects.splice(idx, 1);
    }
    sem.draftEntries = sem.draftEntries.filter((e) => e.subjectId !== req.params.subjectId);
    if (sem.officialResult) {
      sem.officialResult.subjects = sem.officialResult.subjects.filter(
        (o) => o.subjectId !== req.params.subjectId,
      );
    }
    sem.updatedAt = new Date().toISOString();
    saveDatabase();
    const rule = getActiveRule(req.userId!);
    res.json({ semester: enrichSemester(sem, rule) });
  });

  // --- One-Tap Result Scan / Paste Import (server-side Gemini Interactions API) ---
  router.post('/import/scan', requireAuth, async (req: AuthedRequest, res) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const semNum = Number(body.semesterNumber);
    try {
      const result = await scanResultDocument({
        fileDataBase64: typeof body.fileDataBase64 === 'string' ? body.fileDataBase64 : undefined,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        pastedText: typeof body.pastedText === 'string' ? body.pastedText : undefined,
        semesterNumber: Number.isInteger(semNum) && semNum >= 1 && semNum <= 8 ? semNum : undefined,
        branchHint: typeof body.branchHint === 'string' ? body.branchHint : undefined,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof ScanError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to scan this document right now. Please try again.' });
    }
  });

  // Atomically import reviewed subjects, marks, and/or official grades into a semester
  router.post('/semesters/:id/import', requireAuth, (req: AuthedRequest, res) => {
    const userSemesters = getUserSemesters(req.userId!);
    const sem = userSemesters.find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }

    const body = isPlainObject(req.body) ? req.body : {};
    const mode = body.mode === 'marks' || body.mode === 'official' || body.mode === 'both' ? body.mode : 'both';
    const markKind: 'actual' | 'estimate' = body.markKind === 'estimate' ? 'estimate' : 'actual';
    const incoming = Array.isArray(body.subjects) ? body.subjects : [];
    if (incoming.length === 0) {
      res.status(400).json({ error: 'No subjects to import.' });
      return;
    }

    const db = getDb();
    const existingSubjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const byCode = new Map(existingSubjects.map((s) => [s.code.trim().toUpperCase(), s]));
    const allowedStatuses: CourseStatus[] = ['graded', 'non_graded', 'absent', 'incomplete', 'failed'];

    let importedCount = 0;
    let marksImportedCount = 0;
    let officialImportedCount = 0;
    const now = new Date().toISOString();

    const importedOfficialRows: OfficialSubjectResult[] = [];
    const seenSubjectIds = new Set<string>();

    for (const raw of incoming.slice(0, MAX_SCAN_SUBJECTS)) {
      if (!isPlainObject(raw)) continue;
      const code = typeof raw.code === 'string' ? raw.code.trim().toUpperCase().replace(/[<>]/g, '').slice(0, 16) : '';
      const name = typeof raw.name === 'string' ? raw.name.trim().toUpperCase().replace(/[<>]/g, '').slice(0, 80) : '';
      if (!code || !name) continue;

      const courseMode: CourseMode = raw.courseMode === 'lab' ? 'lab' : 'regular';
      const creditsNum = Number(raw.credits);
      const credits = Number.isFinite(creditsNum) ? Math.max(0, Math.min(10, creditsNum)) : courseMode === 'lab' ? 1.5 : 3;
      const isGraded = credits > 0;
      const status: CourseStatus = allowedStatuses.includes(raw.status as CourseStatus)
        ? (raw.status as CourseStatus)
        : isGraded
          ? 'graded'
          : 'non_graded';

      let subj = byCode.get(code);
      if (!subj) {
        if (existingSubjects.length >= MAX_SCAN_SUBJECTS) continue;
        const newId = `custom-${crypto.randomUUID().slice(0, 8)}`;
        subj = {
          id: newId,
          code,
          name,
          branchId: sem.branchId,
          semesterNumber: sem.semesterNumber,
          credits,
          category: courseMode === 'lab' ? 'Laboratory' : credits === 0 ? 'Mandatory Non-Graded' : 'Core Theory',
          isGraded,
          isSyntheticCatalog: false,
          ownerUserId: req.userId,
          semesterId: sem.id,
          scheme: getSchemeForCourseMode(courseMode),
        };
        db.customSubjects.push(subj);
        existingSubjects.push(subj);
        byCode.set(code, subj);
      } else if (subj.ownerUserId === req.userId) {
        const csIdx = db.customSubjects.findIndex((cs) => cs.id === subj!.id && cs.ownerUserId === req.userId);
        if (csIdx >= 0) {
          db.customSubjects[csIdx] = {
            ...db.customSubjects[csIdx],
            name,
            credits,
            category: courseMode === 'lab' ? 'Laboratory' : credits === 0 ? 'Mandatory Non-Graded' : 'Core Theory',
            isGraded,
            scheme: getSchemeForCourseMode(courseMode),
          };
          subj = db.customSubjects[csIdx];
        }
      }

      if (seenSubjectIds.has(subj.id)) continue;
      seenSubjectIds.add(subj.id);
      importedCount += 1;

      let entry = sem.draftEntries.find((e) => e.subjectId === subj!.id);
      if (!entry) {
        entry = {
          subjectId: subj.id,
          customCode: code,
          customName: name,
          customCredits: credits,
          courseMode,
          status: isGraded ? 'graded' : 'non_graded',
          attemptNumber: 1,
          marks: {},
        };
        sem.draftEntries.push(entry);
      } else if (mode === 'marks' || mode === 'both') {
        entry.customCode = code;
        entry.customName = name;
        entry.customCredits = credits;
        entry.courseMode = courseMode;
      }

      if ((mode === 'marks' || mode === 'both') && isPlainObject(raw.marks)) {
        const rawMarks = raw.marks as Partial<ScannedMarks>;
        const effectiveScheme = getSchemeForCourseMode(courseMode);
        let touched = false;
        for (const comp of effectiveScheme.components) {
          if (!comp.enabled || comp.maxMarks <= 0) continue;
          const v = rawMarks[comp.key as keyof ScannedMarks];
          if (v === null || v === undefined || (v as unknown) === '') continue;
          const num = Number(v);
          if (!Number.isFinite(num)) continue;
          entry.marks[comp.key as AssessmentKey] = {
            value: clampMark(num, comp.maxMarks),
            kind: markKind,
          };
          touched = true;
        }
        if (touched) marksImportedCount += 1;
      }

      if (mode === 'official' || mode === 'both') {
        const rawGrade = typeof raw.actualGrade === 'string' && raw.actualGrade.trim()
          ? raw.actualGrade.trim().toUpperCase().slice(0, 6)
          : null;
        const rawPt = raw.actualGradePoint === null || raw.actualGradePoint === undefined || raw.actualGradePoint === ''
          ? null
          : Math.max(0, Math.min(10, Number(raw.actualGradePoint)));
        const validPt = rawPt !== null && Number.isFinite(rawPt) ? rawPt : null;
        if (rawGrade !== null || validPt !== null || status === 'absent' || status === 'failed' || status === 'non_graded') {
          importedOfficialRows.push({
            subjectId: subj.id,
            actualGrade: rawGrade,
            actualGradePoint: validPt,
            status,
            attemptNumber: 1,
            isOfficialEntry: true,
            enteredAt: now,
          });
          officialImportedCount += 1;
        }
      }
    }

    const rule = getActiveRule(req.userId!);

    if ((mode === 'official' || mode === 'both') && importedOfficialRows.length > 0) {
      const mergedMap = new Map<string, OfficialSubjectResult>();
      if (sem.officialResult) {
        for (const existingRow of sem.officialResult.subjects) {
          mergedMap.set(existingRow.subjectId, existingRow);
        }
      }
      for (const newRow of importedOfficialRows) {
        mergedMap.set(newRow.subjectId, newRow);
      }
      const merged = Array.from(mergedMap.values());
      const subjLookup = new Map(existingSubjects.map((s) => [s.id, s]));
      const computedSgpa = calculateSgpa(
        merged.map((it) => {
          const s = subjLookup.get(it.subjectId);
          const included =
            Boolean(s?.isGraded) &&
            it.status !== 'non_graded' &&
            it.status !== 'incomplete' &&
            (it.status === 'absent' ? rule.includeAbsentCreditsInDenominator : true) &&
            (it.status === 'failed' || it.actualGradePoint === 0 ? rule.includeFailedCreditsInDenominator : true) &&
            it.actualGradePoint !== null;
          return { credits: s?.credits ?? 0, gradePoint: it.actualGradePoint, included };
        }),
        rule.roundingDecimals,
      );

      const officialSgpaInput = body.officialSgpa;
      const parsedOfficialSgpa =
        officialSgpaInput === null || officialSgpaInput === undefined || officialSgpaInput === ''
          ? computedSgpa
          : Number(officialSgpaInput);
      const finalOfficialSgpa =
        parsedOfficialSgpa !== null && Number.isFinite(parsedOfficialSgpa)
          ? Math.max(0, Math.min(10, Math.round(parsedOfficialSgpa * 100) / 100))
          : computedSgpa;

      const correctionLog = sem.officialResult ? [...sem.officialResult.correctionLog] : [];
      if (sem.officialResult) {
        correctionLog.push({
          correctedAt: now,
          reason: 'Imported via One-Tap Result Scan',
          previousSgpa: sem.officialResult.officialSgpa,
        });
      }

      sem.officialResult = {
        id: sem.officialResult?.id ?? `off-${crypto.randomUUID().slice(0, 8)}`,
        enteredAt: now,
        officialSgpa: finalOfficialSgpa,
        computedSgpaFromPoints: computedSgpa,
        subjects: merged,
        correctionLog,
        isSynthetic: false,
      };
      sem.currentStage = 5;
    }

    sem.updatedAt = now;
    saveDatabase();

    res.status(201).json({
      semester: enrichSemester(sem, rule),
      importedCount,
      marksImportedCount,
      officialImportedCount,
    });
  });

  // Save an immutable stage snapshot (Stages 1..4) without overwriting prior stages
  router.post('/semesters/:id/snapshots', requireAuth, (req: AuthedRequest, res) => {
    const userSemesters = getUserSemesters(req.userId!);
    const sem = userSemesters.find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester record not found for your account.' });
      return;
    }
    const stage = Number(req.body?.stage) as WorkflowStage;
    if (![1, 2, 3, 4].includes(stage)) {
      res.status(400).json({ error: 'Stage snapshots support stages 1 through 4. Use official results for Stage 5.' });
      return;
    }

    const db = getDb();
    const rule = getActiveRule(req.userId!);
    const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const entries = structuredClone(sem.draftEntries);
    const { subjectOutcomes, estimatedSgpa } = calculateSemesterFromMarks(
      subjects,
      entries,
      rule,
      db.cohorts,
      {
        branchId: sem.branchId,
        semesterNumber: sem.semesterNumber,
        academicYear: sem.academicYear,
        batch: sem.batch,
      },
    );

    const snapshot: StageSnapshot = {
      id: `snap-${crypto.randomUUID().slice(0, 8)}`,
      stage,
      label: STAGE_LABELS[stage],
      savedAt: new Date().toISOString(),
      ruleId: rule.id,
      ruleMode: rule.mode,
      ruleConfirmed: rule.isConfirmedByUniversity,
      entries,
      estimatedSgpa,
      subjectOutcomes,
      note: typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : undefined,
      isSynthetic: sem.isSynthetic,
    };

    // Preserve previous history — append new snapshot; never mutate prior Stage 4 when saving Stage 5
    sem.snapshots.push(snapshot);
    sem.currentStage = Math.max(sem.currentStage, stage) as WorkflowStage;
    sem.updatedAt = new Date().toISOString();
    saveDatabase();

    res.status(201).json({ snapshot, semester: enrichSemester(sem, rule) });
  });

  // Save or correct Stage 5 official results without touching Stage 4 post-exam estimate
  router.put('/semesters/:id/official-result', requireAuth, (req: AuthedRequest, res) => {
    const userSemesters = getUserSemesters(req.userId!);
    const sem = userSemesters.find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester record not found for your account.' });
      return;
    }
    const db = getDb();
    const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const subjMap = new Map(subjects.map((s) => [s.id, s]));
    const incomingSubjects = req.body?.subjects;
    if (!Array.isArray(incomingSubjects)) {
      res.status(400).json({ error: 'Subject official results list is required.' });
      return;
    }

    const now = new Date().toISOString();
    const cleaned: OfficialSubjectResult[] = [];
    for (const raw of incomingSubjects) {
      if (!isPlainObject(raw) || typeof raw.subjectId !== 'string') continue;
      const subj = subjMap.get(raw.subjectId);
      if (!subj) continue;
      const status: CourseStatus =
        raw.status === 'non_graded' || raw.status === 'absent' || raw.status === 'incomplete' || raw.status === 'failed'
          ? raw.status
          : subj.isGraded
            ? 'graded'
            : 'non_graded';
      const gradePoint =
        raw.actualGradePoint === null || raw.actualGradePoint === '' || raw.actualGradePoint === undefined
          ? null
          : Math.max(0, Math.min(10, Number(raw.actualGradePoint)));
      cleaned.push({
        subjectId: subj.id,
        actualGrade: typeof raw.actualGrade === 'string' && raw.actualGrade.trim() ? raw.actualGrade.trim().slice(0, 6) : null,
        actualGradePoint: gradePoint !== null && Number.isFinite(gradePoint) ? gradePoint : null,
        status,
        attemptNumber: Math.max(1, Number(raw.attemptNumber ?? 1)),
        isOfficialEntry: true,
        enteredAt: now,
      });
    }

    const rule = getActiveRule(req.userId!);
    const computedSgpa = calculateSgpa(
      cleaned.map((it) => {
        const s = subjMap.get(it.subjectId);
        const included =
          Boolean(s?.isGraded) &&
          it.status !== 'non_graded' &&
          it.status !== 'incomplete' &&
          (it.status === 'absent' ? rule.includeAbsentCreditsInDenominator : true) &&
          (it.status === 'failed' || it.actualGradePoint === 0 ? rule.includeFailedCreditsInDenominator : true) &&
          it.actualGradePoint !== null;
        return { credits: s?.credits ?? 0, gradePoint: it.actualGradePoint, included };
      }),
      rule.roundingDecimals,
    );

    const officialSgpaInput = req.body?.officialSgpa;
    const officialSgpa =
      officialSgpaInput === null || officialSgpaInput === '' || officialSgpaInput === undefined
        ? computedSgpa
        : Math.max(0, Math.min(10, Number(officialSgpaInput)));

    const correctionLog = sem.officialResult ? [...sem.officialResult.correctionLog] : [];
    if (sem.officialResult) {
      correctionLog.push({
        correctedAt: now,
        reason: typeof req.body?.correctionReason === 'string' && req.body.correctionReason.trim()
          ? req.body.correctionReason.trim().slice(0, 180)
          : 'Updated official result entry',
        previousSgpa: sem.officialResult.officialSgpa,
      });
    }

    sem.officialResult = {
      id: sem.officialResult?.id ?? `off-${crypto.randomUUID().slice(0, 8)}`,
      enteredAt: now,
      officialSgpa: Number.isFinite(officialSgpa) ? officialSgpa : computedSgpa,
      computedSgpaFromPoints: computedSgpa,
      subjects: cleaned,
      correctionLog,
      isSynthetic: false,
    };
    sem.currentStage = 5;
    sem.updatedAt = now;
    saveDatabase();

    res.json({ semester: enrichSemester(sem, rule) });
  });

  // Target SGPA simulator
  router.post('/semesters/:id/simulate-target', requireAuth, (req: AuthedRequest, res) => {
    const sem = getUserSemesters(req.userId!).find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }
    const target = Number(req.body?.targetSgpa);
    if (!Number.isFinite(target) || target < 0 || target > 10) {
      res.status(400).json({ error: 'Target SGPA must be between 0.0 and 10.0.' });
      return;
    }
    const db = getDb();
    const rule = getActiveRule(req.userId!, typeof req.body?.ruleId === 'string' ? req.body.ruleId : undefined);
    const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const result = simulateTargetSgpa(subjects, sem.draftEntries, rule, target, db.cohorts, {
      branchId: sem.branchId,
      semesterNumber: sem.semesterNumber,
      academicYear: sem.academicYear,
      batch: sem.batch,
    });
    res.json({ result, rule: { id: rule.id, name: rule.name, mode: rule.mode, disclaimer: rule.disclaimer } });
  });

  // Estimate vs Actual comparison with selectable baseline stage
  router.get('/semesters/:id/compare', requireAuth, (req: AuthedRequest, res) => {
    const sem = getUserSemesters(req.userId!).find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }
    if (!sem.officialResult) {
      res.status(404).json({ error: 'No official result entered for this semester yet.' });
      return;
    }
    const stageParam = Number(req.query.baselineStage || 4);
    const matches = sem.snapshots.filter((sn) => sn.stage === stageParam);
    const baseline = matches.length > 0 ? matches[matches.length - 1] : sem.snapshots[sem.snapshots.length - 1] ?? null;
    const db = getDb();
    const rule = getActiveRule(req.userId!);
    const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const summary = compareEstimateVsActual(sem, baseline, sem.officialResult, subjects, rule.roundingDecimals);
    res.json({ summary });
  });

  // Grade Predictor — calls Python FastAPI predictor when running; honest statistical fallback otherwise
  router.get('/semesters/:id/predict', requireAuth, async (req: AuthedRequest, res) => {
    const sem = getUserSemesters(req.userId!).find((s) => s.id === req.params.id);
    if (!sem) {
      res.status(404).json({ error: 'Semester not found.' });
      return;
    }
    const db = getDb();
    const rule = getActiveRule(req.userId!, typeof req.query.ruleId === 'string' ? req.query.ruleId : undefined);
    const subjects = getSubjectsForBranchSemester(sem.branchId, sem.semesterNumber, db.customSubjects, sem.id);
    const { subjectOutcomes } = calculateSemesterFromMarks(subjects, sem.draftEntries, rule, db.cohorts, {
      branchId: sem.branchId,
      semesterNumber: sem.semesterNumber,
      academicYear: sem.academicYear,
      batch: sem.batch,
    });

    // Try Python FastAPI predictor microservice first
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1800);
      const pyResp = await fetch(`${PREDICTOR_URL}/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          branchId: sem.branchId,
          semesterNumber: sem.semesterNumber,
          academicYear: sem.academicYear,
          batch: sem.batch,
          ruleMode: rule.mode,
          minCohortSize: rule.minCohortSize,
          gradeBands: rule.gradeBands,
          subjects: subjects.map((s) => {
            const out = subjectOutcomes.find((o) => o.subjectId === s.id);
            const cohort = db.cohorts.find(
              (c) => c.subjectCode === s.code && c.branchId === sem.branchId && c.semesterNumber === sem.semesterNumber,
            );
            return {
              subjectId: s.id,
              code: s.code,
              name: s.name,
              credits: s.credits,
              isGraded: s.isGraded,
              currentTotalPercent: out?.totalPercent ?? null,
              hasAnyEstimate: out?.hasAnyEstimate ?? true,
              cohortScores: cohort && cohort.sampleSize >= rule.minCohortSize ? cohort.scores : [],
              cohortSampleSize: cohort?.sampleSize ?? 0,
              isSynthetic: true,
            };
          }),
        }),
      });
      clearTimeout(timer);
      if (pyResp.ok) {
        const pyData = await pyResp.json();
        res.json({
          engine: 'python_predictor',
          engineLabel: 'Python FastAPI prediction service (Pandas / NumPy / scikit-learn)',
          ruleDisclaimer: rule.disclaimer,
          predictions: pyData.predictions,
          isSynthetic: true,
        });
        return;
      }
    } catch {
      // Fall through cleanly to explicit local statistical fallback
    }

    // Transparent local fallback (never pretends Python ML ran)
    const findBand = (pct: number) => {
      const sorted = [...rule.gradeBands].filter((b) => b.isPass).sort((a, b) => b.minPercent - a.minPercent);
      return sorted.find((b) => pct >= b.minPercent) ?? rule.gradeBands[rule.gradeBands.length - 1];
    };

    const predictions: SubjectPrediction[] = subjectOutcomes.map((out) => {
      if (!out.isGraded || out.totalPercent === null) {
        return {
          subjectId: out.subjectId,
          code: out.code,
          name: out.name,
          credits: out.credits,
          lowGrade: null,
          expectedGrade: null,
          highGrade: null,
          lowPoint: null,
          expectedPoint: null,
          highPoint: null,
          lowPercent: null,
          expectedPercent: out.totalPercent,
          highPercent: null,
          uncertaintyLabel: 'Insufficient data',
          dataSource: 'insufficient_data',
          cohortMessage: out.isGraded
            ? 'Enter at least one assessment mark to generate a provisional range.'
            : 'Non-graded course (excluded from SGPA calculation).',
          isSynthetic: true,
          assumptions: [rule.disclaimer],
        };
      }

      const spread = out.hasMissingComponents ? 9 : out.hasAnyEstimate ? 6 : 2.5;
      const lowPct = Math.max(0, Math.round((out.totalPercent - spread) * 10) / 10);
      const highPct = Math.min(100, Math.round((out.totalPercent + spread) * 10) / 10);
      const lowB = findBand(lowPct);
      const expB = findBand(out.totalPercent);
      const highB = findBand(highPct);

      const hasEligibleCohort = Boolean(out.cohortStats?.eligible);
      const dataSource: SubjectPrediction['dataSource'] = hasEligibleCohort
        ? 'local_statistical_fallback'
        : 'fixed_assumed_cutoffs';

      const cohortMessage = hasEligibleCohort
        ? `Synthetic cohort (n=${out.cohortStats!.sampleSize}): mean ${out.cohortStats!.mean}%, std dev ${out.cohortStats!.stdDev}%, z-score ${out.cohortStats!.zScore}.`
        : out.cohortStats?.reason ?? 'No comparable cohort dataset available; using fixed assumed cutoffs.';

      return {
        subjectId: out.subjectId,
        code: out.code,
        name: out.name,
        credits: out.credits,
        lowGrade: lowB.label,
        expectedGrade: expB.label,
        highGrade: highB.label,
        lowPoint: lowB.gradePoint,
        expectedPoint: expB.gradePoint,
        highPoint: highB.gradePoint,
        lowPercent: lowPct,
        expectedPercent: out.totalPercent,
        highPercent: highPct,
        uncertaintyLabel: out.hasMissingComponents ? 'High' : out.hasAnyEstimate ? 'Moderate' : 'Low',
        dataSource,
        cohortMessage,
        isSynthetic: true,
        assumptions: [
          rule.disclaimer,
          hasEligibleCohort
            ? 'Provisional range derived from synthetic cohort spread (Python FastAPI predictor offline).'
            : 'Provisional range uses fixed assumed cutoffs (no sufficient cohort distribution).',
        ],
      };
    });

    res.json({
      engine: 'local_statistical_fallback',
      engineLabel: 'Local statistical fallback (Python FastAPI predictor offline in this runtime)',
      ruleDisclaimer: rule.disclaimer,
      predictions,
      isSynthetic: true,
    });
  });

  // Aggregated cohort statistics (strictly anonymized; suppressed if < minCohortSize)
  router.get('/cohorts', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const rule = getActiveRule(req.userId!);
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : 'cse';
    const semesterNumber = Number(req.query.semesterNumber || 5);
    const subjects = getSubjectsForBranchSemester(branchId, semesterNumber, db.customSubjects);
    const list = subjects.map((subj) => {
      const cohort = db.cohorts.find(
        (c) => c.subjectCode === subj.code && c.branchId === branchId && c.semesterNumber === semesterNumber,
      );
      const stats = evaluateCohortStats(null, cohort, subj, rule, branchId, semesterNumber, '2026-27', '2024-28');
      return {
        subjectCode: subj.code,
        subjectName: subj.name,
        stats,
      };
    });
    res.json({ cohorts: list, minCohortSize: rule.minCohortSize, isSynthetic: false });
  });

  return router;
}
