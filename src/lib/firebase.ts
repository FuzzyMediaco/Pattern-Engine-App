import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  DriveFileNode,
  IntakeMessage,
  QaComparisonResult,
  UniversalPatternBundle,
} from '../types/pattern';

const app = initializeApp(firebaseConfig);
const firestoreDbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-91cc2a7d-b4c0-4fa5-a854-1212f91971dc';
export const db = getFirestore(app, firestoreDbId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/drive');

// Strict in-memory token caching (never localStorage / sessionStorage)
let cachedDriveAccessToken: string | null = null;
let isSigningIn = false;

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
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

export function subscribeAuthState(
  onUserChanged: (user: User | null, driveToken: string | null) => void
): Unsubscribe {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      cachedDriveAccessToken = null;
    }
    onUserChanged(user, user ? cachedDriveAccessToken : null);
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  driveAccessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedDriveAccessToken = credential?.accessToken ?? null;
    await ensureUserProfile(result.user);
    return { user: result.user, driveAccessToken: cachedDriveAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutUser(): Promise<void> {
  cachedDriveAccessToken = null;
  await signOut(auth);
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: (user.email || '').slice(0, 254),
        displayName: (user.displayName || 'Maker').slice(0, 120),
        preferredUnit: 'in',
        preferredPaper: 'letter',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: (user.displayName || 'Maker').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  preferredUnit: 'in' | 'mm',
  preferredPaper: 'letter' | 'a4' | 'a0'
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredUnit,
      preferredPaper,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function savePatternToFirestore(
  uid: string,
  bundle: UniversalPatternBundle,
  driveBuildFileId?: string
): Promise<void> {
  const safeId = bundle.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `users/${uid}/patterns/${safeId}`;
  try {
    const ref = doc(db, 'users', uid, 'patterns', safeId);
    const existing = await getDoc(ref);
    const safePreviewUrl =
      bundle.finishedPreviewImageUrl && bundle.finishedPreviewImageUrl.length < 220000
        ? bundle.finishedPreviewImageUrl
        : undefined;

    const patternDataPayload = {
      id: bundle.id,
      title: bundle.title.slice(0, 160),
      category: bundle.category.slice(0, 80),
      subSilhouette: bundle.subSilhouette.slice(0, 140),
      primaryColor: bundle.primaryColor.slice(0, 60),
      sourceType: bundle.sourceType,
      proficiencyLevel: bundle.proficiencyLevel ?? 5,
      ...(safePreviewUrl ? { finishedPreviewImageUrl: safePreviewUrl } : {}),
      ...(bundle.finishedPreviewCaption
        ? { finishedPreviewCaption: bundle.finishedPreviewCaption.slice(0, 300) }
        : {}),
      unitSystem: bundle.unitSystem,
      baseSize: bundle.baseSize.slice(0, 32),
      seamAllowanceMm: bundle.seamAllowanceMm,
      availableSizes: bundle.availableSizes,
      driveReferencesUsed: bundle.driveReferencesUsed.slice(0, 16),
      searchCitations: bundle.searchCitations.slice(0, 10),
      pieces: bundle.pieces.slice(0, 40),
      techPack: bundle.techPack,
      validation: bundle.validation,
      createdAt: bundle.createdAt,
    };

    if (!existing.exists()) {
      await setDoc(ref, {
        userId: uid,
        title: bundle.title.slice(0, 160),
        category: bundle.category.slice(0, 80),
        subSilhouette: bundle.subSilhouette.slice(0, 140),
        primaryColor: bundle.primaryColor.slice(0, 60),
        sourceType: bundle.sourceType,
        unitSystem: bundle.unitSystem,
        baseSize: bundle.baseSize.slice(0, 32),
        seamAllowanceMm: bundle.seamAllowanceMm,
        pieceCount: Math.max(1, Math.min(60, bundle.pieces.length)),
        maxSeamDeltaMm: bundle.validation.maxDeltaMm,
        validationPassed: bundle.validation.passed,
        ...(driveBuildFileId ? { driveBuildFileId: driveBuildFileId.slice(0, 200) } : {}),
        patternData: patternDataPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: bundle.title.slice(0, 160),
        ...(driveBuildFileId ? { driveBuildFileId: driveBuildFileId.slice(0, 200) } : {}),
        unitSystem: bundle.unitSystem,
        seamAllowanceMm: bundle.seamAllowanceMm,
        patternData: patternDataPayload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeUserPatterns(
  uid: string,
  onPatterns: (patterns: Array<UniversalPatternBundle & { driveBuildFileId?: string }>) => void
): Unsubscribe {
  const path = `users/${uid}/patterns`;
  const q = query(
    collection(db, 'users', uid, 'patterns'),
    where('userId', '==', uid),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Array<UniversalPatternBundle & { driveBuildFileId?: string }> = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data?.patternData) {
          items.push({
            ...(data.patternData as UniversalPatternBundle),
            driveBuildFileId: data.driveBuildFileId as string | undefined,
          });
        }
      });
      onPatterns(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveSessionToFirestore(
  uid: string,
  sessionId: string,
  params: {
    title: string;
    mode: 'chat' | 'quiz';
    rejectionCount: number;
    activeObjectName?: string;
    quizStep: number;
    status: 'active' | 'drafted' | 'archived';
    messages: IntakeMessage[];
  }
): Promise<void> {
  const safeSessionId = sessionId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `users/${uid}/sessions/${safeSessionId}`;
  try {
    const ref = doc(db, 'users', uid, 'sessions', safeSessionId);
    const snap = await getDoc(ref);
    // Strip heavy base64 data URLs before persisting to Firestore so doc stays lightweight (<1MB)
    const sanitizedMessages = params.messages.slice(-30).map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text.slice(0, 4000),
      ...(m.identifiedObject ? { identifiedObject: m.identifiedObject } : {}),
      ...(m.quickOptions ? { quickOptions: m.quickOptions.slice(0, 6) } : {}),
      ...(m.searchCitations ? { searchCitations: m.searchCitations.slice(0, 6) } : {}),
      timestamp: m.timestamp,
    }));

    if (!snap.exists()) {
      await setDoc(ref, {
        userId: uid,
        title: params.title.slice(0, 140),
        mode: params.mode,
        rejectionCount: Math.min(50, Math.max(0, params.rejectionCount)),
        ...(params.activeObjectName
          ? { activeObjectName: params.activeObjectName.slice(0, 140) }
          : {}),
        quizStep: Math.min(10, Math.max(0, params.quizStep)),
        status: params.status,
        messages: sanitizedMessages,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data()?.status !== 'archived') {
      await updateDoc(ref, {
        title: params.title.slice(0, 140),
        mode: params.mode,
        rejectionCount: Math.min(50, Math.max(0, params.rejectionCount)),
        ...(params.activeObjectName
          ? { activeObjectName: params.activeObjectName.slice(0, 140) }
          : {}),
        quizStep: Math.min(10, Math.max(0, params.quizStep)),
        status: params.status,
        messages: sanitizedMessages,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveQaComparisonToFirestore(
  uid: string,
  qa: QaComparisonResult
): Promise<void> {
  const safeId = qa.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const safePatId = qa.patternId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `users/${uid}/qaComparisons/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'qaComparisons', safeId), {
      userId: uid,
      patternId: safePatId,
      patternTitle: qa.patternTitle.slice(0, 160),
      referenceDriveFileId: qa.referenceDriveFileId.slice(0, 200),
      referenceFileName: qa.referenceFileName.slice(0, 200),
      seamParityScore: Math.max(0, Math.min(100, qa.seamParityScore)),
      symbolCoverageScore: Math.max(0, Math.min(100, qa.symbolCoverageScore)),
      visualNotes: qa.visualNotes.slice(0, 2000),
      ...(qa.driveTestFileId ? { driveTestFileId: qa.driveTestFileId.slice(0, 200) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveDriveResearchBatch(
  uid: string,
  files: DriveFileNode[],
  summaryNotes: string
): Promise<void> {
  const subset = files.slice(0, 25);
  for (const file of subset) {
    const safeId = file.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const path = `users/${uid}/driveResearch/${safeId}`;
    try {
      await setDoc(doc(db, 'users', uid, 'driveResearch', safeId), {
        userId: uid,
        driveFileId: file.id.slice(0, 200),
        fileName: file.name.slice(0, 240),
        folderCategory: (file.category || file.folderRole || 'Data').slice(0, 80),
        subCategory: (file.subCategory || 'General').slice(0, 100),
        mimeType: file.mimeType.slice(0, 140),
        summaryNotes: summaryNotes.slice(0, 1800),
        indexedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}
