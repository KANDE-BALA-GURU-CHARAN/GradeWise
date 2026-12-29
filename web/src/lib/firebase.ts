import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';
import type { EnrichedSemester, OfficialResultRecord, StudentProfile, SubjectDefinition, SubjectMarkRecord, WorkflowStage } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeFirebaseAuth(callback: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `This domain (${host}) is not authorized for Google Sign-In yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error during Google Sign-In. Please check your internet connection.';
  }
  return error instanceof Error ? error.message : 'Google Sign-In failed. Please try again.';
}

export async function signInWithGoogle(): Promise<{ user: FirebaseUser; idToken: string }> {
  const cred = await signInWithPopup(auth, googleProvider);
  const idToken = await cred.user.getIdToken(true);
  return { user: cred.user, idToken };
}

export async function signOutFirebase(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // Ignore sign-out errors if user was signed in locally (guest / VVITU email)
  }
}

export interface StoredFirestoreProfile {
  uid: string;
  email: string;
  name: string;
  hallTicketNo: string;
  program: string;
  branchId: string;
  section: string;
  presentSemester: number;
  joinedYear: string;
  expectedGradYear: string;
  onboardingComplete: boolean;
  authProvider: 'google';
}

export interface StoredFirestoreSemester {
  ownerUid: string;
  semesterId: string;
  semesterNumber: number;
  branchId: string;
  academicYear: string;
  batch: string;
  stage: WorkflowStage;
  subjects: SubjectDefinition[];
  draftEntries: SubjectMarkRecord[];
  officialResult: OfficialResultRecord | null;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function clampStr(val: unknown, max: number): string {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function digitsOnly(val: unknown, max: number): string {
  return typeof val === 'string' ? val.replace(/[^0-9]/g, '').slice(0, max) : '';
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as T;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function loadFirestoreUserProfile(uid: string): Promise<StoredFirestoreProfile | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !VALID_ID_RE.test(uid)) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      uid: clampStr(data.uid, 128),
      email: clampStr(data.email, 200),
      name: clampStr(data.name, 80).toUpperCase(),
      hallTicketNo: clampStr(data.hallTicketNo, 40).toUpperCase(),
      program: clampStr(data.program, 60),
      branchId: clampStr(data.branchId, 40),
      section: digitsOnly(data.section, 10),
      presentSemester:
        typeof data.presentSemester === 'number' && Number.isInteger(data.presentSemester)
          ? Math.max(0, Math.min(8, data.presentSemester))
          : 0,
      joinedYear: digitsOnly(data.joinedYear, 4),
      expectedGradYear: digitsOnly(data.expectedGradYear, 4),
      onboardingComplete: Boolean(data.onboardingComplete),
      authProvider: 'google',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveFirestoreUserProfile(
  uid: string,
  profile: StudentProfile,
): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.email || !VALID_ID_RE.test(uid)) return;

  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  const payloadBase = {
    uid,
    email: current.email.trim().toLowerCase().slice(0, 200),
    name: clampStr(profile.name, 80).toUpperCase(),
    hallTicketNo: clampStr(profile.hallTicketNo, 40).toUpperCase(),
    program: clampStr(profile.program, 60),
    branchId: clampStr(profile.branchId, 40),
    section: digitsOnly(profile.section, 10),
    presentSemester: Math.max(
      0,
      Math.min(8, Number.isInteger(profile.presentSemester) ? profile.presentSemester : 0),
    ),
    joinedYear: digitsOnly(profile.joinedYear, 4),
    expectedGradYear: digitsOnly(profile.expectedGradYear, 4),
    onboardingComplete: Boolean(profile.onboardingComplete),
    authProvider: 'google' as const,
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await setDoc(
        docRef,
        {
          ...payloadBase,
          createdAt: existing.data().createdAt,
        },
      );
    } else {
      await setDoc(docRef, {
        ...payloadBase,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadFirestoreSemesters(uid: string): Promise<StoredFirestoreSemester[]> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !VALID_ID_RE.test(uid)) return [];
  const path = `users/${uid}/semesters`;
  try {
    const q = query(
      collection(db, 'users', uid, 'semesters'),
      where('ownerUid', '==', uid),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ownerUid: uid,
        semesterId: clampStr(data.semesterId || d.id, 128),
        semesterNumber: Math.max(1, Math.min(8, Number(data.semesterNumber) || 1)),
        branchId: clampStr(data.branchId, 40),
        academicYear: clampStr(data.academicYear, 20),
        batch: clampStr(data.batch, 20),
        stage: Math.max(1, Math.min(5, Number(data.stage) || 1)) as WorkflowStage,
        subjects: Array.isArray(data.subjects) ? (data.subjects.slice(0, 20) as SubjectDefinition[]) : [],
        draftEntries: Array.isArray(data.draftEntries)
          ? (data.draftEntries.slice(0, 20) as SubjectMarkRecord[])
          : [],
        officialResult:
          data.officialResult && typeof data.officialResult === 'object'
            ? (data.officialResult as OfficialResultRecord)
            : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFirestoreSemester(
  uid: string,
  semester: EnrichedSemester,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== uid ||
    !VALID_ID_RE.test(uid) ||
    !VALID_ID_RE.test(semester.id)
  ) {
    return;
  }
  const path = `users/${uid}/semesters/${semester.id}`;
  const payload = {
    ...stripUndefined({
      ownerUid: uid,
      semesterId: semester.id,
      semesterNumber: Math.max(1, Math.min(8, Math.trunc(semester.semesterNumber))),
      branchId: clampStr(semester.branchId, 40),
      academicYear: clampStr(semester.academicYear, 20),
      batch: clampStr(semester.batch, 20),
      stage: Math.max(1, Math.min(5, Math.trunc(semester.currentStage))),
      subjects: semester.subjects.slice(0, 20),
      draftEntries: semester.draftEntries.slice(0, 20),
      officialResult: semester.officialResult ?? null,
    }),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'semesters', semester.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFirestoreSemester(uid: string, semesterId: string): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== uid ||
    !VALID_ID_RE.test(uid) ||
    !VALID_ID_RE.test(semesterId)
  ) {
    return;
  }
  const path = `users/${uid}/semesters/${semesterId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'semesters', semesterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
