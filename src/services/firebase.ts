import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CategoryRecord,
  ChapterProgressRecord,
  HistoryRecord,
  LibraryRecord,
  UserPreferences,
} from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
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

let connectionTested = false;
export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 120);
  return cleaned || 'item';
}

export function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

function clampString(value: string, max: number): string {
  return String(value ?? '').slice(0, max);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(Math.round(value), min), max);
}

export async function ensureUserProfile(
  user: User,
  fallbackPrefs: UserPreferences
): Promise<UserPreferences> {
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : fallbackPrefs.theme,
        defaultReaderMode:
          data.defaultReaderMode === 'webtoon' ||
          data.defaultReaderMode === 'ltr' ||
          data.defaultReaderMode === 'rtl'
            ? data.defaultReaderMode
            : fallbackPrefs.defaultReaderMode,
        fitMode:
          data.fitMode === 'width' || data.fitMode === 'height' || data.fitMode === 'original'
            ? data.fitMode
            : fallbackPrefs.fitMode,
        imageQuality:
          data.imageQuality === 'data' || data.imageQuality === 'data-saver'
            ? data.imageQuality
            : fallbackPrefs.imageQuality,
      };
    }
    await setDoc(ref, {
      ownerId: user.uid,
      displayName: clampString(user.displayName || 'Reader', 120),
      theme: fallbackPrefs.theme,
      defaultReaderMode: fallbackPrefs.defaultReaderMode,
      fitMode: fallbackPrefs.fitMode,
      imageQuality: fallbackPrefs.imageQuality,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fallbackPrefs;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserPreferences(
  uid: string,
  prefs: UserPreferences
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    await updateDoc(ref, {
      theme: prefs.theme,
      defaultReaderMode: prefs.defaultReaderMode,
      fitMode: prefs.fitMode,
      imageQuality: prefs.imageQuality,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserData(uid: string): Promise<{
  categories: CategoryRecord[];
  library: LibraryRecord[];
  progress: ChapterProgressRecord[];
  history: HistoryRecord[];
}> {
  const categoriesPath = `users/${uid}/categories`;
  const libraryPath = `users/${uid}/library`;
  const progressPath = `users/${uid}/progress`;
  const historyPath = `users/${uid}/history`;

  try {
    const [catSnap, libSnap, progSnap, histSnap] = await Promise.all([
      getDocs(query(collection(db, categoriesPath), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, libraryPath), where('ownerId', '==', uid), limit(200))),
      getDocs(query(collection(db, progressPath), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, historyPath), where('ownerId', '==', uid), limit(150))),
    ]);

    const categories: CategoryRecord[] = catSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || 'Category'),
          sortOrder: Number(data.sortOrder ?? 0),
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const library: LibraryRecord[] = libSnap.docs.map((d) => {
      const data = d.data();
      return {
        mangaId: String(data.mangaId || d.id),
        sourceId: (data.sourceId === 'local'
          ? 'local'
          : data.sourceId === 'xkcd'
            ? 'xkcd'
            : data.sourceId === 'archive'
              ? 'archive'
              : data.sourceId === 'extension'
                ? 'extension'
                : 'mangadex') as 'mangadex' | 'local' | 'xkcd' | 'archive' | 'extension',
        title: String(data.title || 'Untitled'),
        coverUrl: String(data.coverUrl || ''),
        author: String(data.author || 'Unknown'),
        status: String(data.status || 'ongoing'),
        categoryId: String(data.categoryId || 'reading'),
        description: String(data.description || ''),
        genres: Array.isArray(data.genres) ? data.genres.map(String).slice(0, 20) : [],
        lastChapterId: String(data.lastChapterId || ''),
        lastChapterNumber: String(data.lastChapterNumber || ''),
        lastChapterTitle: String(data.lastChapterTitle || ''),
        lastPage: Number(data.lastPage ?? 0),
        totalPages: Number(data.totalPages ?? 0),
        unreadCount: Number(data.unreadCount ?? 0),
        isFavorite: Boolean(data.isFavorite),
        addedAtMs: toMillis(data.addedAt),
        lastReadAtMs: toMillis(data.lastReadAt),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });

    const progress: ChapterProgressRecord[] = progSnap.docs.map((d) => {
      const data = d.data();
      return {
        chapterKey: d.id,
        mangaId: String(data.mangaId || ''),
        chapterId: String(data.chapterId || ''),
        chapterNumber: String(data.chapterNumber || '0'),
        chapterTitle: String(data.chapterTitle || ''),
        page: Number(data.page ?? 0),
        totalPages: Number(data.totalPages ?? 0),
        completed: Boolean(data.completed),
        readAtMs: toMillis(data.readAt),
      };
    });

    const history: HistoryRecord[] = histSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          mangaId: String(data.mangaId || ''),
          sourceId: (data.sourceId === 'local'
            ? 'local'
            : data.sourceId === 'xkcd'
              ? 'xkcd'
              : data.sourceId === 'archive'
                ? 'archive'
                : data.sourceId === 'extension'
                  ? 'extension'
                  : 'mangadex') as 'mangadex' | 'local' | 'xkcd' | 'archive' | 'extension',
          mangaTitle: String(data.mangaTitle || 'Untitled'),
          coverUrl: String(data.coverUrl || ''),
          chapterId: String(data.chapterId || ''),
          chapterNumber: String(data.chapterNumber || '0'),
          chapterTitle: String(data.chapterTitle || ''),
          page: Number(data.page ?? 0),
          totalPages: Number(data.totalPages ?? 0),
          readAtMs: toMillis(data.readAt),
        };
      })
      .sort((a, b) => b.readAtMs - a.readAtMs);

    return { categories, library, progress, history };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, libraryPath);
  }
}

export async function upsertCategory(uid: string, category: CategoryRecord): Promise<void> {
  const id = sanitizeFirestoreId(category.id);
  const path = `users/${uid}/categories/${id}`;
  try {
    const ref = doc(db, 'users', uid, 'categories', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: clampString(category.name.trim() || 'Category', 48),
        sortOrder: clampNumber(category.sortOrder, 0, 10000),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        name: clampString(category.name.trim() || 'Category', 48),
        sortOrder: clampNumber(category.sortOrder, 0, 10000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeCategory(uid: string, categoryId: string): Promise<void> {
  const id = sanitizeFirestoreId(categoryId);
  const path = `users/${uid}/categories/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createLibraryEntry(uid: string, entry: LibraryRecord): Promise<void> {
  const mangaId = sanitizeFirestoreId(entry.mangaId);
  const path = `users/${uid}/library/${mangaId}`;
  try {
    const safeCover = entry.coverUrl.startsWith('blob:') ? '' : clampString(entry.coverUrl, 600);
    await setDoc(doc(db, 'users', uid, 'library', mangaId), {
      ownerId: uid,
      mangaId,
      sourceId:
        entry.sourceId === 'local'
          ? 'local'
          : entry.sourceId === 'xkcd'
            ? 'xkcd'
            : entry.sourceId === 'archive'
              ? 'archive'
              : entry.sourceId === 'extension'
                ? 'extension'
                : 'mangadex',
      title: clampString(entry.title || 'Untitled', 240),
      coverUrl: safeCover,
      author: clampString(entry.author || 'Unknown', 160),
      status: clampString(entry.status || 'ongoing', 40),
      categoryId: sanitizeFirestoreId(entry.categoryId || 'reading'),
      description: clampString(entry.description || '', 2500),
      genres: entry.genres.map((g) => clampString(g, 40)).slice(0, 20),
      lastChapterId: entry.lastChapterId ? sanitizeFirestoreId(entry.lastChapterId) : '',
      lastChapterNumber: clampString(entry.lastChapterNumber || '', 32),
      lastChapterTitle: clampString(entry.lastChapterTitle || '', 200),
      lastPage: clampNumber(entry.lastPage, 0, 10000),
      totalPages: clampNumber(entry.totalPages, 0, 10000),
      unreadCount: clampNumber(entry.unreadCount, 0, 100000),
      isFavorite: Boolean(entry.isFavorite),
      addedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLibraryMeta(
  uid: string,
  mangaIdRaw: string,
  patch: { categoryId: string; isFavorite: boolean }
): Promise<void> {
  const mangaId = sanitizeFirestoreId(mangaIdRaw);
  const path = `users/${uid}/library/${mangaId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'library', mangaId), {
      categoryId: sanitizeFirestoreId(patch.categoryId),
      isFavorite: Boolean(patch.isFavorite),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateLibraryProgress(
  uid: string,
  mangaIdRaw: string,
  patch: {
    lastChapterId: string;
    lastChapterNumber: string;
    lastChapterTitle: string;
    lastPage: number;
    totalPages: number;
    unreadCount: number;
  }
): Promise<void> {
  const mangaId = sanitizeFirestoreId(mangaIdRaw);
  const path = `users/${uid}/library/${mangaId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'library', mangaId), {
      lastChapterId: sanitizeFirestoreId(patch.lastChapterId),
      lastChapterNumber: clampString(patch.lastChapterNumber, 32),
      lastChapterTitle: clampString(patch.lastChapterTitle, 200),
      lastPage: clampNumber(patch.lastPage, 0, 10000),
      totalPages: clampNumber(patch.totalPages, 0, 10000),
      unreadCount: clampNumber(patch.unreadCount, 0, 100000),
      lastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeLibraryEntry(uid: string, mangaIdRaw: string): Promise<void> {
  const mangaId = sanitizeFirestoreId(mangaIdRaw);
  const path = `users/${uid}/library/${mangaId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'library', mangaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertChapterProgress(
  uid: string,
  progress: ChapterProgressRecord
): Promise<void> {
  const key = sanitizeFirestoreId(progress.chapterKey);
  const path = `users/${uid}/progress/${key}`;
  try {
    const ref = doc(db, 'users', uid, 'progress', key);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        chapterNumber: clampString(progress.chapterNumber, 32),
        chapterTitle: clampString(progress.chapterTitle, 200),
        page: clampNumber(progress.page, 0, 10000),
        totalPages: clampNumber(progress.totalPages, 0, 10000),
        completed: Boolean(progress.completed),
        readAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        mangaId: sanitizeFirestoreId(progress.mangaId),
        chapterId: sanitizeFirestoreId(progress.chapterId),
        chapterNumber: clampString(progress.chapterNumber, 32),
        chapterTitle: clampString(progress.chapterTitle, 200),
        page: clampNumber(progress.page, 0, 10000),
        totalPages: clampNumber(progress.totalPages, 0, 10000),
        completed: Boolean(progress.completed),
        readAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertHistoryEntry(
  uid: string,
  record: HistoryRecord
): Promise<void> {
  const id = sanitizeFirestoreId(record.id);
  const path = `users/${uid}/history/${id}`;
  try {
    const ref = doc(db, 'users', uid, 'history', id);
    const safeCover = record.coverUrl.startsWith('blob:') ? '' : clampString(record.coverUrl, 600);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        mangaTitle: clampString(record.mangaTitle || 'Untitled', 240),
        coverUrl: safeCover,
        chapterNumber: clampString(record.chapterNumber, 32),
        chapterTitle: clampString(record.chapterTitle, 200),
        page: clampNumber(record.page, 0, 10000),
        totalPages: clampNumber(record.totalPages, 0, 10000),
        readAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        mangaId: sanitizeFirestoreId(record.mangaId),
        sourceId:
          record.sourceId === 'local'
            ? 'local'
            : record.sourceId === 'xkcd'
              ? 'xkcd'
              : record.sourceId === 'archive'
                ? 'archive'
                : record.sourceId === 'extension'
                  ? 'extension'
                  : 'mangadex',
        mangaTitle: clampString(record.mangaTitle || 'Untitled', 240),
        coverUrl: safeCover,
        chapterId: sanitizeFirestoreId(record.chapterId),
        chapterNumber: clampString(record.chapterNumber, 32),
        chapterTitle: clampString(record.chapterTitle, 200),
        page: clampNumber(record.page, 0, 10000),
        totalPages: clampNumber(record.totalPages, 0, 10000),
        readAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeHistoryEntry(uid: string, historyId: string): Promise<void> {
  const id = sanitizeFirestoreId(historyId);
  const path = `users/${uid}/history/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'history', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
