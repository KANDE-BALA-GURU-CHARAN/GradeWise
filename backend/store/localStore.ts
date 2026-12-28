import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GRADING_RULE,
  ILLUSTRATIVE_RELATIVE_RULE,
  OFFICIAL_BRANCHES,
} from '../config/branches.js';
import type {
  BranchOption,
  CohortDataset,
  GradingRuleConfig,
  SemesterRecord,
  StudentProfile,
  SubjectDefinition,
} from '../types';

export interface StoredUser extends StudentProfile {
  passwordHash: string; // scrypt salt:derivedHex (never plaintext)
}

export interface GradeWiseDatabase {
  version: number;
  users: StoredUser[];
  branches: BranchOption[];
  customSubjects: SubjectDefinition[];
  gradingRules: GradingRuleConfig[];
  activeRuleIdByUser: Record<string, string>;
  semestersByUser: Record<string, SemesterRecord[]>;
  cohorts: CohortDataset[];
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'gradewise-data')
  : path.resolve(process.cwd(), 'api', 'data');
const DATA_FILE = path.join(DATA_DIR, 'gradewise.local.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const revokedTokens = new Set<string>();

export function issueSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, iat: Date.now(), exp: Date.now() + 7 * 24 * 60 * 60 * 1000 }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!data.uid || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return data.uid;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  revokedTokens.add(token);
}

function buildInitialDatabase(): GradeWiseDatabase {
  return {
    version: 4,
    users: [],
    branches: structuredClone(OFFICIAL_BRANCHES),
    customSubjects: [],
    gradingRules: [structuredClone(DEFAULT_GRADING_RULE), structuredClone(ILLUSTRATIVE_RELATIVE_RULE)],
    activeRuleIdByUser: {},
    semestersByUser: {},
    cohorts: [],
  };
}

let memoryDb: GradeWiseDatabase | null = null;

function ensureLoaded(): GradeWiseDatabase {
  if (memoryDb) return memoryDb;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as GradeWiseDatabase;
      if (parsed && parsed.version === 4 && Array.isArray(parsed.users) && Array.isArray(parsed.gradingRules)) {
        memoryDb = parsed;
        return memoryDb;
      }
    }
  } catch {
    // Re-initialize cleanly if file is unreadable or malformed
  }
  memoryDb = buildInitialDatabase();
  saveDatabase();
  return memoryDb;
}

export function saveDatabase(): void {
  if (!memoryDb) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(memoryDb, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Keep operating from memoryDb if disk write fails in read-only environment
  }
}

export function getDb(): GradeWiseDatabase {
  return ensureLoaded();
}

export function sanitizeUser(user: StoredUser): StudentProfile {
  const { passwordHash: _ignored, ...safe } = user;
  return safe;
}
