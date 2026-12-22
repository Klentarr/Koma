import JSZip from 'jszip';
import type { ChapterItem, DownloadedChapterMeta, MangaItem } from '../types';
import { fetchChapterPages } from './mangadex';

const DB_NAME = 'koma-offline-v1';
const DB_VERSION = 1;
const STORE_CHAPTERS = 'chapters';
const STORE_PAGES = 'pages';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
        db.createObjectStore(STORE_CHAPTERS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_PAGES)) {
        db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open offline storage.'));
  });
}

export function offlineChapterKey(mangaId: string, chapterId: string): string {
  return `${mangaId}__${chapterId}`;
}

export async function listDownloadedChapters(): Promise<DownloadedChapterMeta[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).getAll();
      req.onsuccess = () => {
        const list = (req.result || []) as DownloadedChapterMeta[];
        list.sort((a, b) => b.downloadedAtMs - a.downloadedAtMs);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getOfflineChapterPages(
  mangaId: string,
  chapterId: string
): Promise<{ meta: DownloadedChapterMeta; pageUrls: string[]; revoke: () => void } | null> {
  try {
    const db = await openDb();
    const key = offlineChapterKey(mangaId, chapterId);
    const meta = await new Promise<DownloadedChapterMeta | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).get(key);
      req.onsuccess = () => resolve(req.result as DownloadedChapterMeta | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!meta || meta.pageCount <= 0) return null;

    const blobs: Blob[] = [];
    for (let i = 0; i < meta.pageCount; i++) {
      const rec = await new Promise<{ blob?: Blob } | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_PAGES, 'readonly');
        const req = tx.objectStore(STORE_PAGES).get(`${key}__${i}`);
        req.onsuccess = () => resolve(req.result as { blob?: Blob } | undefined);
        req.onerror = () => reject(req.error);
      });
      if (!rec?.blob) return null;
      blobs.push(rec.blob);
    }

    const pageUrls = blobs.map((b) => URL.createObjectURL(b));
    return {
      meta,
      pageUrls,
      revoke: () => pageUrls.forEach((u) => URL.revokeObjectURL(u)),
    };
  } catch {
    return null;
  }
}

export async function deleteDownloadedChapter(mangaId: string, chapterId: string): Promise<void> {
  const db = await openDb();
  const key = offlineChapterKey(mangaId, chapterId);
  const meta = await new Promise<DownloadedChapterMeta | undefined>((resolve) => {
    const tx = db.transaction(STORE_CHAPTERS, 'readonly');
    const req = tx.objectStore(STORE_CHAPTERS).get(key);
    req.onsuccess = () => resolve(req.result as DownloadedChapterMeta | undefined);
    req.onerror = () => resolve(undefined);
  });

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_CHAPTERS, STORE_PAGES], 'readwrite');
    tx.objectStore(STORE_CHAPTERS).delete(key);
    const pagesStore = tx.objectStore(STORE_PAGES);
    const count = meta?.pageCount ?? 300;
    for (let i = 0; i < count; i++) {
      pagesStore.delete(`${key}__${i}`);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteDownloadedSeries(mangaId: string): Promise<void> {
  const all = await listDownloadedChapters();
  for (const ch of all) {
    if (ch.mangaId === mangaId) {
      await deleteDownloadedChapter(ch.mangaId, ch.chapterId);
    }
  }
}

export async function downloadChapterForOffline(
  manga: MangaItem,
  chapter: ChapterItem,
  imageQuality: 'data' | 'data-saver',
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<DownloadedChapterMeta> {
  let pageUrls: string[] = [];
  if (chapter.localPageUrls && chapter.localPageUrls.length > 0) {
    pageUrls = chapter.localPageUrls;
  } else {
    const pages = await fetchChapterPages(chapter.id);
    pageUrls =
      imageQuality === 'data-saver' && pages.dataSaver.length > 0
        ? pages.dataSaver
        : pages.data.length > 0
          ? pages.data
          : pages.dataSaver;
  }

  if (pageUrls.length === 0) {
    throw new Error('No pages available to download for this chapter.');
  }

  const key = offlineChapterKey(manga.id, chapter.id);
  const db = await openDb();
  let totalBytes = 0;

  // Fetch pages in small batches of 3 for fast yet polite downloading
  for (let i = 0; i < pageUrls.length; i += 3) {
    if (signal?.aborted) {
      throw new Error('Download cancelled.');
    }
    const batch = pageUrls.slice(i, i + 3);
    const results = await Promise.all(
      batch.map(async (url, idx) => {
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error(`Failed to download page ${i + idx + 1}.`);
        const blob = await res.blob();
        return { index: i + idx, blob };
      })
    );

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PAGES, 'readwrite');
      const store = tx.objectStore(STORE_PAGES);
      for (const item of results) {
        totalBytes += item.blob.size;
        store.put({ id: `${key}__${item.index}`, key, index: item.index, blob: item.blob });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    onProgress?.(Math.min(i + batch.length, pageUrls.length), pageUrls.length);
  }

  const meta: DownloadedChapterMeta = {
    key,
    mangaId: manga.id,
    sourceId: manga.sourceId,
    mangaTitle: manga.title,
    mangaAuthor: manga.author,
    mangaStatus: manga.status,
    mangaDescription: manga.description,
    mangaGenres: manga.genres,
    coverUrl: manga.coverUrl.startsWith('blob:') ? '' : manga.coverUrl,
    chapterId: chapter.id,
    chapterNumber: chapter.chapter,
    chapterTitle: chapter.title,
    volume: chapter.volume,
    groupName: chapter.groupName,
    publishAt: chapter.publishAt,
    pageCount: pageUrls.length,
    bytes: totalBytes,
    downloadedAtMs: Date.now(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return meta;
}

export async function exportDownloadedChapterAsCbz(
  mangaId: string,
  chapterId: string
): Promise<void> {
  const db = await openDb();
  const key = offlineChapterKey(mangaId, chapterId);
  const meta = await new Promise<DownloadedChapterMeta | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_CHAPTERS, 'readonly');
    const req = tx.objectStore(STORE_CHAPTERS).get(key);
    req.onsuccess = () => resolve(req.result as DownloadedChapterMeta | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!meta) throw new Error('Chapter is not downloaded.');

  const zip = new JSZip();
  for (let i = 0; i < meta.pageCount; i++) {
    const rec = await new Promise<{ blob?: Blob } | undefined>((resolve) => {
      const tx = db.transaction(STORE_PAGES, 'readonly');
      const req = tx.objectStore(STORE_PAGES).get(`${key}__${i}`);
      req.onsuccess = () => resolve(req.result as { blob?: Blob } | undefined);
      req.onerror = () => resolve(undefined);
    });
    if (!rec?.blob) continue;
    const type = rec.blob.type;
    const ext = type.includes('png')
      ? 'png'
      : type.includes('webp')
        ? 'webp'
        : type.includes('svg')
          ? 'svg'
          : 'jpg';
    const num = String(i + 1).padStart(3, '0');
    zip.file(`${num}.${ext}`, rec.blob);
  }

  const outBlob = await zip.generateAsync({ type: 'blob' });
  const safeTitle = meta.mangaTitle.replace(/[^a-zA-Z0-9 _-]+/g, '').trim() || 'manga';
  const url = URL.createObjectURL(outBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle} - Ch ${meta.chapterNumber}.cbz`;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
