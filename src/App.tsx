import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bell,
  BookMarked,
  Clock,
  Compass,
  Download,
  LogIn,
  LogOut,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import {
  auth,
  createLibraryEntry,
  ensureUserProfile,
  fetchUserData,
  removeCategory,
  removeHistoryEntry,
  removeLibraryEntry,
  sanitizeFirestoreId,
  saveUserPreferences,
  signInWithGoogle,
  signOutAccount,
  testConnection,
  updateLibraryMeta,
  updateLibraryProgress,
  upsertCategory,
  upsertChapterProgress,
  upsertHistoryEntry,
} from './services/firebase';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PREFERENCES,
  loadLocalState,
  saveLocalCategories,
  saveLocalHistory,
  saveLocalLibrary,
  saveLocalPreferences,
  saveLocalProgress,
} from './services/storage';
import { getLocalBundle } from './services/localSource';
import { fetchMangaChapters } from './services/mangadex';
import {
  loadInstalledExtensions,
  loadSavedRepos,
  saveInstalledExtensions,
  saveReposToStorage,
} from './services/extensions';
import { fetchLatestXkcdBatch, xkcdToChapter } from './services/xkcd';
import { fetchArchiveItemChapter } from './services/archive';
import {
  deleteDownloadedChapter,
  deleteDownloadedSeries,
  downloadChapterForOffline,
  listDownloadedChapters,
  offlineChapterKey,
} from './services/offlineStore';
import type {
  BackupPayload,
  CategoryRecord,
  ChapterItem,
  ChapterProgressRecord,
  DownloadedChapterMeta,
  ExtensionItem,
  HistoryRecord,
  LibraryRecord,
  MangaItem,
  NavTab,
  SavedExtensionRepo,
  UpdateFeedItem,
  UserPreferences,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LibraryView } from './components/LibraryView';
import { BrowseView, type BrowseTab } from './components/BrowseView';
import { UpdatesView } from './components/UpdatesView';
import { DownloadsView } from './components/DownloadsView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { MangaDetailView } from './components/MangaDetailView';
import { ReaderOverlay } from './components/ReaderOverlay';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PullToRefresh } from './components/PullToRefresh';

interface ActiveReaderState {
  manga: MangaItem;
  chapter: ChapterItem;
  allChaptersAsc: ChapterItem[];
  initialPage: number;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof BookMarked }> = [
  { id: 'library', label: 'Library', icon: BookMarked },
  { id: 'updates', label: 'Updates', icon: Bell },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'browse', label: 'Browse', icon: Compass },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((item) => item.id !== 'updates');

function KomaApp() {
  const initialLocal = useMemo(() => loadLocalState(), []);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [preferences, setPreferences] = useState<UserPreferences>(initialLocal.preferences);
  const [categories, setCategories] = useState<CategoryRecord[]>(initialLocal.categories);
  const [library, setLibrary] = useState<LibraryRecord[]>(initialLocal.library);
  const [progress, setProgress] = useState<ChapterProgressRecord[]>(initialLocal.progress);
  const [history, setHistory] = useState<HistoryRecord[]>(initialLocal.history);
  const [updates, setUpdates] = useState<UpdateFeedItem[]>([]);
  const [extensionRepos, setExtensionRepos] = useState<SavedExtensionRepo[]>(() => loadSavedRepos());
  const [installedExtensions, setInstalledExtensions] = useState<ExtensionItem[]>(() =>
    loadInstalledExtensions()
  );

  const [downloads, setDownloads] = useState<DownloadedChapterMeta[]>([]);
  const [activeDownloadMap, setActiveDownloadMap] = useState<
    Map<string, { done: number; total: number; title: string }>
  >(() => new Map());

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const param = new URLSearchParams(window.location.search).get('tab');
    if (
      param === 'library' ||
      param === 'updates' ||
      param === 'downloads' ||
      param === 'history' ||
      param === 'browse' ||
      param === 'settings'
    ) {
      return param;
    }
    return initialLocal.library.length > 0 ? 'library' : 'browse';
  });
  const [browseTab, setBrowseTab] = useState<BrowseTab>('extensions');
  const [selectedManga, setSelectedManga] = useState<MangaItem | null>(null);
  const [activeReader, setActiveReader] = useState<ActiveReaderState | null>(null);
  const [toast, setToast] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const inFlightDownloadsRef = useRef<Set<string>>(new Set());

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3200);
  }, []);

  // Apply light / dark theme class on document root
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveLocalPreferences(preferences);
  }, [preferences]);

  // Persist local cache whenever data changes
  useEffect(() => saveLocalCategories(categories), [categories]);
  useEffect(() => saveLocalLibrary(library), [library]);
  useEffect(() => saveLocalProgress(progress), [progress]);
  useEffect(() => saveLocalHistory(history), [history]);
  useEffect(() => saveReposToStorage(extensionRepos), [extensionRepos]);
  useEffect(() => saveInstalledExtensions(installedExtensions), [installedExtensions]);

  // Startup Firestore connectivity check + auth listener
  useEffect(() => {
    testConnection();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const syncedPrefs = await ensureUserProfile(nextUser, preferences);
          setPreferences(syncedPrefs);
          const remote = await fetchUserData(nextUser.uid);
          if (remote.categories.length > 0) {
            setCategories(remote.categories);
          } else {
            // Seed default categories once on brand-new account
            for (const cat of DEFAULT_CATEGORIES) {
              await upsertCategory(nextUser.uid, cat);
            }
            setCategories(DEFAULT_CATEGORIES);
          }
          setLibrary(remote.library);
          setProgress(remote.progress);
          setHistory(remote.history);
        } catch (err) {
          console.error('Sync load error:', err);
          notify('Cloud sync could not load right now. Using local cache.');
        }
      }
      setAuthReady(true);
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const progressMap = useMemo(() => {
    const map = new Map<string, ChapterProgressRecord>();
    for (const p of progress) {
      map.set(`${p.mangaId}__${p.chapterId}`, p);
    }
    return map;
  }, [progress]);

  const libraryMap = useMemo(() => {
    const map = new Map<string, LibraryRecord>();
    for (const l of library) {
      map.set(l.mangaId, l);
    }
    return map;
  }, [library]);

  // Load offline downloads index from IndexedDB on mount
  const refreshDownloads = useCallback(async () => {
    try {
      const list = await listDownloadedChapters();
      setDownloads(list);
    } catch (err) {
      console.error('Failed to read offline downloads:', err);
    }
  }, []);

  useEffect(() => {
    refreshDownloads();
  }, [refreshDownloads]);

  const handlePullRefresh = useCallback(async () => {
    const tasks: Array<Promise<unknown>> = [refreshDownloads()];
    if (user) {
      tasks.push(
        fetchUserData(user.uid)
          .then((remote) => {
            if (remote.categories.length > 0) setCategories(remote.categories);
            setLibrary(remote.library);
            setProgress(remote.progress);
            setHistory(remote.history);
          })
          .catch(() => {})
      );
    }
    window.dispatchEvent(new CustomEvent('koma:refresh'));
    await Promise.allSettled(tasks);
  }, [refreshDownloads, user]);

  const downloadedKeys = useMemo(
    () => new Set(downloads.map((d) => offlineChapterKey(d.mangaId, d.chapterId))),
    [downloads]
  );

  const libraryIds = useMemo(() => new Set(library.map((l) => l.mangaId)), [library]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      notify('Signed in. Your library is now syncing.');
    } catch (err) {
      console.error('Sign in failed:', err);
      notify('Sign-in was cancelled or unavailable.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutAccount();
      notify('Signed out. Reading continues in local browser storage.');
    } catch {
      notify('Could not sign out right now.');
    }
  };

  const handleUpdatePrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        if (user) {
          saveUserPreferences(user.uid, next).catch((err) => {
            console.error(err);
          });
        }
        return next;
      });
    },
    [user]
  );

  const handleAddToLibrary = useCallback(
    (manga: MangaItem, categoryId: string, unreadCount: number) => {
      const now = Date.now();
      const entry: LibraryRecord = {
        mangaId: sanitizeFirestoreId(manga.id),
        sourceId: manga.sourceId,
        title: manga.title,
        coverUrl: manga.coverUrl,
        author: manga.author,
        status: manga.status,
        categoryId,
        description: manga.description,
        genres: manga.genres,
        lastChapterId: '',
        lastChapterNumber: '',
        lastChapterTitle: '',
        lastPage: 0,
        totalPages: 0,
        unreadCount,
        isFavorite: false,
        addedAtMs: now,
        lastReadAtMs: 0,
        updatedAtMs: now,
      };
      setLibrary((prev) => {
        const filtered = prev.filter((item) => item.mangaId !== entry.mangaId);
        return [entry, ...filtered];
      });
      if (user) {
        createLibraryEntry(user.uid, entry).catch((err) => {
          console.error(err);
          notify('Saved locally. Cloud sync will retry later.');
        });
      }
      notify(`Added "${manga.title}" to library.`);
    },
    [notify, user]
  );

  const handleRemoveFromLibrary = useCallback(
    (mangaId: string) => {
      const id = sanitizeFirestoreId(mangaId);
      setLibrary((prev) => prev.filter((item) => item.mangaId !== id));
      if (user) {
        removeLibraryEntry(user.uid, id).catch((err) => console.error(err));
      }
      notify('Removed from library.');
    },
    [notify, user]
  );

  const handleUpdateLibraryMeta = useCallback(
    (mangaId: string, categoryId: string, isFavorite: boolean) => {
      const id = sanitizeFirestoreId(mangaId);
      setLibrary((prev) =>
        prev.map((item) =>
          item.mangaId === id
            ? { ...item, categoryId, isFavorite, updatedAtMs: Date.now() }
            : item
        )
      );
      if (user) {
        updateLibraryMeta(user.uid, id, { categoryId, isFavorite }).catch((err) =>
          console.error(err)
        );
      }
    },
    [user]
  );

  const recordChapterProgress = useCallback(
    (
      manga: MangaItem,
      chapter: ChapterItem,
      page: number,
      totalPages: number,
      completed: boolean
    ) => {
      const now = Date.now();
      const mangaId = sanitizeFirestoreId(manga.id);
      const chapterId = sanitizeFirestoreId(chapter.id);
      const chapterKey = sanitizeFirestoreId(`${mangaId}-${chapterId}`.slice(0, 120));

      const progRecord: ChapterProgressRecord = {
        chapterKey,
        mangaId,
        chapterId,
        chapterNumber: chapter.chapter,
        chapterTitle: chapter.title,
        page,
        totalPages,
        completed,
        readAtMs: now,
      };

      setProgress((prev) => {
        const filtered = prev.filter(
          (p) => !(p.mangaId === mangaId && p.chapterId === chapterId)
        );
        return [progRecord, ...filtered];
      });

      const historyId = sanitizeFirestoreId(`hist-${mangaId}-${chapterId}`.slice(0, 120));
      const histRecord: HistoryRecord = {
        id: historyId,
        mangaId,
        sourceId: manga.sourceId,
        mangaTitle: manga.title,
        coverUrl: manga.coverUrl,
        chapterId,
        chapterNumber: chapter.chapter,
        chapterTitle: chapter.title,
        page,
        totalPages,
        readAtMs: now,
      };

      setHistory((prev) => {
        const filtered = prev.filter((h) => h.id !== historyId);
        return [histRecord, ...filtered].slice(0, 150);
      });

      const existingLib = libraryMap.get(mangaId);
      if (existingLib) {
        const nextUnread = completed
          ? Math.max(existingLib.unreadCount - 1, 0)
          : existingLib.unreadCount;
        setLibrary((prev) =>
          prev.map((item) =>
            item.mangaId === mangaId
              ? {
                  ...item,
                  lastChapterId: chapterId,
                  lastChapterNumber: chapter.chapter,
                  lastChapterTitle: chapter.title,
                  lastPage: page,
                  totalPages,
                  unreadCount: nextUnread,
                  lastReadAtMs: now,
                  updatedAtMs: now,
                }
              : item
          )
        );
        if (user) {
          updateLibraryProgress(user.uid, mangaId, {
            lastChapterId: chapterId,
            lastChapterNumber: chapter.chapter,
            lastChapterTitle: chapter.title,
            lastPage: page,
            totalPages,
            unreadCount: nextUnread,
          }).catch((err) => console.error(err));
        }
      }

      if (user) {
        upsertChapterProgress(user.uid, progRecord).catch((err) => console.error(err));
        upsertHistoryEntry(user.uid, histRecord).catch((err) => console.error(err));
      }
    },
    [libraryMap, user]
  );

  const handleToggleChapterRead = useCallback(
    (manga: MangaItem, chapter: ChapterItem, completed: boolean) => {
      const mangaId = sanitizeFirestoreId(manga.id);
      const chapterId = sanitizeFirestoreId(chapter.id);
      const chapterKey = sanitizeFirestoreId(`${mangaId}-${chapterId}`.slice(0, 120));
      const record: ChapterProgressRecord = {
        chapterKey,
        mangaId,
        chapterId,
        chapterNumber: chapter.chapter,
        chapterTitle: chapter.title,
        page: completed ? Math.max(chapter.pages - 1, 0) : 0,
        totalPages: chapter.pages,
        completed,
        readAtMs: Date.now(),
      };
      setProgress((prev) => {
        const filtered = prev.filter(
          (p) => !(p.mangaId === mangaId && p.chapterId === chapterId)
        );
        return [record, ...filtered];
      });
      if (user) {
        upsertChapterProgress(user.uid, record).catch((err) => console.error(err));
      }
    },
    [user]
  );

  const handleMarkPreviousRead = useCallback(
    (manga: MangaItem, chaptersAsc: ChapterItem[], targetIdx: number) => {
      const targets = chaptersAsc.slice(0, targetIdx);
      for (const ch of targets) {
        handleToggleChapterRead(manga, ch, true);
      }
      notify(`Marked ${targets.length} previous chapters as read.`);
    },
    [handleToggleChapterRead, notify]
  );

  const handleOpenChapter = useCallback(
    (manga: MangaItem, chapter: ChapterItem, allChaptersAsc: ChapterItem[]) => {
      const saved = progressMap.get(`${sanitizeFirestoreId(manga.id)}__${sanitizeFirestoreId(chapter.id)}`);
      const initialPage = saved && !saved.completed ? saved.page : 0;
      setActiveReader({
        manga,
        chapter,
        allChaptersAsc,
        initialPage,
      });
    },
    [progressMap]
  );

  const handleResumeHistory = useCallback(
    async (record: HistoryRecord) => {
      const manga: MangaItem = {
        id: record.mangaId,
        sourceId: record.sourceId,
        title: record.mangaTitle,
        coverUrl: record.coverUrl,
        author: libraryMap.get(record.mangaId)?.author || '',
        status: libraryMap.get(record.mangaId)?.status || 'ongoing',
        description: libraryMap.get(record.mangaId)?.description || '',
        genres: libraryMap.get(record.mangaId)?.genres || [],
        year: null,
        updatedAt: '',
      };

      if (record.sourceId === 'xkcd') {
        try {
          const res = await fetchLatestXkcdBatch(25);
          const chapters = res.comics.map(xkcdToChapter);
          const ch = chapters.find((c) => c.id === record.chapterId) || chapters[0];
          if (ch) {
            setActiveReader({
              manga,
              chapter: ch,
              allChaptersAsc: [...chapters].reverse(),
              initialPage: 0,
            });
            return;
          }
        } catch {
          notify('Could not load xkcd right now.');
          return;
        }
      }

      if (record.sourceId === 'archive') {
        try {
          const chapters = await fetchArchiveItemChapter(record.mangaId);
          const ch = chapters.find((c) => c.id === record.chapterId) || chapters[0];
          if (ch) {
            setActiveReader({
              manga,
              chapter: ch,
              allChaptersAsc: chapters,
              initialPage: record.page,
            });
            return;
          }
        } catch {
          notify('Could not load this Internet Archive comic right now.');
          return;
        }
      }

      if (record.sourceId === 'extension') {
        const chapter: ChapterItem = {
          id: record.chapterId,
          mangaId: record.mangaId,
          volume: '',
          chapter: record.chapterNumber,
          title: record.chapterTitle,
          language: 'en',
          pages: record.totalPages,
          publishAt: '',
          groupName: 'Extension',
        };
        setActiveReader({
          manga,
          chapter,
          allChaptersAsc: [chapter],
          initialPage: record.page,
        });
        return;
      }

      if (record.sourceId === 'local') {
        const bundle = getLocalBundle(record.mangaId);
        if (bundle) {
          const ch = bundle.chapters.find((c) => c.id === record.chapterId) || bundle.chapters[0];
          if (ch) {
            setActiveReader({
              manga: bundle.manga,
              chapter: ch,
              allChaptersAsc: bundle.chapters,
              initialPage: record.page,
            });
            return;
          }
        }
        notify('Re-import this local archive to continue reading its pages.');
        return;
      }

      try {
        const res = await fetchMangaChapters(record.mangaId, { lang: 'en', order: 'asc', limit: 100 });
        const found = res.chapters.find((c) => c.id === record.chapterId);
        const chapter: ChapterItem = found || {
          id: record.chapterId,
          mangaId: record.mangaId,
          volume: '',
          chapter: record.chapterNumber,
          title: record.chapterTitle,
          language: 'en',
          pages: record.totalPages,
          publishAt: '',
          groupName: '',
        };
        setActiveReader({
          manga,
          chapter,
          allChaptersAsc: res.chapters.length > 0 ? res.chapters : [chapter],
          initialPage: record.page,
        });
      } catch {
        setActiveReader({
          manga,
          chapter: {
            id: record.chapterId,
            mangaId: record.mangaId,
            volume: '',
            chapter: record.chapterNumber,
            title: record.chapterTitle,
            language: 'en',
            pages: record.totalPages,
            publishAt: '',
            groupName: '',
          },
          allChaptersAsc: [],
          initialPage: record.page,
        });
      }
    },
    [libraryMap, notify]
  );

  const handleAddCategory = useCallback(
    (name: string) => {
      const id = sanitizeFirestoreId(
        name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Math.random().toString(36).slice(2, 5)
      );
      const next: CategoryRecord = { id, name: name.slice(0, 48), sortOrder: categories.length };
      setCategories((prev) => [...prev, next]);
      if (user) {
        upsertCategory(user.uid, next).catch((err) => console.error(err));
      }
    },
    [categories.length, user]
  );

  const handleRenameCategory = useCallback(
    (id: string, name: string) => {
      const target = categories.find((c) => c.id === id);
      if (!target) return;
      const updated = { ...target, name: name.slice(0, 48) };
      setCategories((prev) => prev.map((c) => (c.id === id ? updated : c)));
      if (user) {
        upsertCategory(user.uid, updated).catch((err) => console.error(err));
      }
    },
    [categories, user]
  );

  const handleDeleteCategory = useCallback(
    (id: string) => {
      const fallback = categories.find((c) => c.id !== id);
      if (!fallback) return;
      setCategories((prev) => prev.filter((c) => c.id !== id));
      setLibrary((prev) =>
        prev.map((item) => (item.categoryId === id ? { ...item, categoryId: fallback.id } : item))
      );
      if (user) {
        removeCategory(user.uid, id).catch((err) => console.error(err));
      }
    },
    [categories, user]
  );

  const handleDeleteHistory = useCallback(
    (id: string) => {
      setHistory((prev) => prev.filter((h) => h.id !== id));
      if (user) {
        removeHistoryEntry(user.uid, id).catch((err) => console.error(err));
      }
    },
    [user]
  );

  const handleClearHistory = useCallback(() => {
    const ids = history.map((h) => h.id);
    setHistory([]);
    if (user) {
      for (const id of ids) {
        removeHistoryEntry(user.uid, id).catch((err) => console.error(err));
      }
    }
    notify('Reading history cleared.');
  }, [history, notify, user]);

  const handleExportBackup = useCallback(() => {
    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      preferences,
      categories,
      library,
      progress,
      history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `koma-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Backup exported.');
  }, [categories, history, library, notify, preferences, progress]);

  const handleImportBackup = useCallback(
    (payload: BackupPayload) => {
      if (payload.preferences) {
        setPreferences((prev) => ({ ...prev, ...payload.preferences }));
      }
      if (Array.isArray(payload.categories) && payload.categories.length > 0) {
        setCategories(payload.categories);
      }
      if (Array.isArray(payload.library)) {
        setLibrary(payload.library);
      }
      if (Array.isArray(payload.progress)) {
        setProgress(payload.progress);
      }
      if (Array.isArray(payload.history)) {
        setHistory(payload.history);
      }
      notify('Backup restored locally.');
    },
    [notify]
  );

  const navigateTab = (tab: NavTab) => {
    setSelectedManga(null);
    setActiveTab(tab);
  };

  const handleLocalImported = (manga: MangaItem, _pagesCount: number) => {
    const defaultCat = categories[0]?.id || 'reading';
    if (!libraryIds.has(manga.id)) {
      handleAddToLibrary(manga, defaultCat, 1);
    }
  };

  const handleAddRepo = useCallback(
    (repo: SavedExtensionRepo) => {
      setExtensionRepos((prev) => [...prev, repo]);
      notify(`Added repository "${repo.name}".`);
    },
    [notify]
  );

  const handleUpdateRepo = useCallback((updated: SavedExtensionRepo) => {
    setExtensionRepos((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  }, []);

  const handleRemoveRepo = useCallback(
    (id: string) => {
      setExtensionRepos((prev) => prev.filter((r) => r.id !== id));
      notify('Repository removed.');
    },
    [notify]
  );

  const handleDownloadChapter = useCallback(
    async (manga: MangaItem, chapter: ChapterItem) => {
      const key = offlineChapterKey(manga.id, chapter.id);
      if (inFlightDownloadsRef.current.has(key)) return;
      inFlightDownloadsRef.current.add(key);

      const label = `${manga.title} · Ch. ${chapter.chapter}`;
      setActiveDownloadMap((prev) => {
        const next = new Map(prev);
        next.set(key, { done: 0, total: Math.max(chapter.pages, 1), title: label });
        return next;
      });

      try {
        await downloadChapterForOffline(
          manga,
          chapter,
          preferences.imageQuality,
          (done, total) => {
            setActiveDownloadMap((prev) => {
              const next = new Map(prev);
              next.set(key, { done, total, title: label });
              return next;
            });
          }
        );
        await refreshDownloads();
        notify(`Saved "${manga.title}" Ch. ${chapter.chapter} for offline reading.`);
      } catch (err) {
        console.error('Offline download failed:', err);
        notify(err instanceof Error ? err.message : 'Download failed.');
      } finally {
        inFlightDownloadsRef.current.delete(key);
        setActiveDownloadMap((prev) => {
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [notify, preferences.imageQuality, refreshDownloads]
  );

  const handleDeleteDownload = useCallback(
    async (mangaId: string, chapterId: string) => {
      try {
        await deleteDownloadedChapter(mangaId, chapterId);
        await refreshDownloads();
        notify('Removed offline copy.');
      } catch {
        notify('Could not remove offline copy.');
      }
    },
    [notify, refreshDownloads]
  );

  const handleDeleteSeriesDownloads = useCallback(
    async (mangaId: string) => {
      try {
        await deleteDownloadedSeries(mangaId);
        await refreshDownloads();
        notify('Removed all offline chapters for this series.');
      } catch {
        notify('Could not remove offline chapters.');
      }
    },
    [notify, refreshDownloads]
  );

  const handleToggleInstallExtension = useCallback(
    (ext: ExtensionItem) => {
      setInstalledExtensions((prev) => {
        const exists = prev.some((e) => e.pkg === ext.pkg);
        if (exists) {
          notify(`Removed "${ext.name}" from Sources.`);
          return prev.filter((e) => e.pkg !== ext.pkg);
        }
        notify(`Saved "${ext.name}" to Sources.`);
        return [ext, ...prev];
      });
    },
    [notify]
  );

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0D0F13] text-[#111318] dark:text-[#ECEEF2] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-56 flex-col bg-white dark:bg-[#12151C] border-r border-black/8 dark:border-white/8 z-30">
        <div className="h-16 px-5 flex items-center justify-between border-b border-black/6 dark:border-white/6">
          <button
            type="button"
            onClick={() => navigateTab('library')}
            className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-[#111318] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/src/assets/images/koma_bear_icon_1797962587066.jpg"
              alt="Koma icon"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-cover shrink-0 shadow-xs"
            />
            <span>Koma</span>
          </button>
          <button
            type="button"
            onClick={() =>
              handleUpdatePrefs({ theme: preferences.theme === 'dark' ? 'light' : 'dark' })
            }
            aria-label="Toggle theme"
            className="p-2 rounded-lg text-[#5C6370] dark:text-[#9099AB] hover:text-[#111318] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            {preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !selectedManga;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full min-h-[42px] flex items-center gap-3 px-3.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#2B5CE6]/10 text-[#2B5CE6] dark:bg-[#2B5CE6]/15 dark:text-[#7DA2FF]'
                    : 'text-[#4A5160] dark:text-[#9AA2B2] hover:text-[#111318] dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-black/6 dark:border-white/6 space-y-2">
          <PWAInstallButton variant="sidebar" />
          {user ? (
            <div className="px-3 py-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
              <div className="text-xs font-medium text-[#111318] dark:text-white truncate">
                {user.displayName || 'Reader'}
              </div>
              <div className="text-[11px] text-[#5C6370] dark:text-[#8690A2] truncate mb-2">
                {user.email}
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C6370] dark:text-[#9AA2B2] hover:text-[#111318] dark:hover:text-white cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!authReady}
              onClick={handleSignIn}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              Sign in
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden fixed top-0 inset-x-0 h-14 z-30 flex items-center justify-between px-4 bg-white/90 dark:bg-[#12151C]/90 backdrop-blur-md border-b border-black/8 dark:border-white/8">
        <button
          type="button"
          onClick={() => navigateTab('library')}
          className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight text-[#111318] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src="/src/assets/images/koma_bear_icon_1797962587066.jpg"
            alt="Koma icon"
            referrerPolicy="no-referrer"
            className="w-6 h-6 rounded-md object-cover shrink-0"
          />
          <span>Koma</span>
        </button>

        <div className="flex items-center gap-1">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => navigateTab('updates')}
            aria-label="Updates"
            className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl cursor-pointer ${
              activeTab === 'updates' && !selectedManga
                ? 'text-[#2B5CE6] dark:text-[#7DA2FF]'
                : 'text-[#4A5160] dark:text-[#A4ACBC]'
            }`}
          >
            <Bell className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              handleUpdatePrefs({ theme: preferences.theme === 'dark' ? 'light' : 'dark' })
            }
            aria-label="Toggle theme"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#4A5160] dark:text-[#A4ACBC] cursor-pointer"
          >
            {preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 lg:pl-56 pt-14 lg:pt-0">
        {selectedManga ? (
          <MangaDetailView
            manga={selectedManga}
            libraryEntry={libraryMap.get(sanitizeFirestoreId(selectedManga.id))}
            categories={categories}
            progressMap={progressMap}
            downloadedKeys={downloadedKeys}
            activeDownloadMap={activeDownloadMap}
            onDownloadChapter={handleDownloadChapter}
            onDeleteDownload={handleDeleteDownload}
            onBack={() => setSelectedManga(null)}
            onAddToLibrary={handleAddToLibrary}
            onRemoveFromLibrary={handleRemoveFromLibrary}
            onUpdateLibraryMeta={handleUpdateLibraryMeta}
            onOpenChapter={handleOpenChapter}
            onToggleChapterRead={handleToggleChapterRead}
            onMarkPreviousRead={handleMarkPreviousRead}
          />
        ) : activeTab === 'library' ? (
          <LibraryView
            library={library}
            categories={categories}
            onOpenManga={(manga) => setSelectedManga(manga)}
            onGoToBrowse={(src) => {
              if (src) setBrowseTab(src);
              setActiveTab('browse');
            }}
          />
        ) : activeTab === 'updates' ? (
          <UpdatesView
            library={library}
            progressMap={progressMap}
            updates={updates}
            onSetUpdates={setUpdates}
            onOpenChapter={handleOpenChapter}
            onOpenManga={(manga) => setSelectedManga(manga)}
            onGoToBrowse={() => setActiveTab('browse')}
          />
        ) : activeTab === 'downloads' ? (
          <DownloadsView
            downloads={downloads}
            progressMap={progressMap}
            activeDownloadMap={activeDownloadMap}
            onOpenOfflineChapter={handleOpenChapter}
            onOpenManga={(manga) => setSelectedManga(manga)}
            onDeleteChapter={handleDeleteDownload}
            onDeleteSeries={handleDeleteSeriesDownloads}
            onGoToBrowse={() => {
              setBrowseTab('mangadex');
              setActiveTab('browse');
            }}
          />
        ) : activeTab === 'history' ? (
          <HistoryView
            history={history}
            onResume={handleResumeHistory}
            onOpenManga={(manga) => setSelectedManga(manga)}
            onDeleteEntry={handleDeleteHistory}
            onClearAll={handleClearHistory}
            onGoToBrowse={() => setActiveTab('browse')}
          />
        ) : activeTab === 'browse' ? (
          <BrowseView
            initialTab={browseTab}
            libraryIds={libraryIds}
            library={library}
            progressMap={progressMap}
            downloadedKeys={downloadedKeys}
            activeDownloadMap={activeDownloadMap}
            repos={extensionRepos}
            installedExtensions={installedExtensions}
            onAddRepo={handleAddRepo}
            onUpdateRepo={handleUpdateRepo}
            onRemoveRepo={handleRemoveRepo}
            onToggleInstallExtension={handleToggleInstallExtension}
            onOpenManga={(manga) => setSelectedManga(manga)}
            onOpenChapter={handleOpenChapter}
            onToggleChapterRead={handleToggleChapterRead}
            onDownloadChapter={handleDownloadChapter}
            onAddExtensionMangaToLibrary={(manga, unreadCount) => {
              const defaultCat = categories[0]?.id || 'reading';
              handleAddToLibrary(manga, defaultCat, unreadCount);
            }}
            onLocalImported={handleLocalImported}
          />
        ) : (
          <SettingsView
            user={user}
            authLoading={!authReady}
            preferences={preferences}
            categories={categories}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onUpdatePrefs={handleUpdatePrefs}
            onAddCategory={handleAddCategory}
            onRenameCategory={handleRenameCategory}
            onDeleteCategory={handleDeleteCategory}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 pb-safe bg-white/95 dark:bg-[#12151C]/95 backdrop-blur-md border-t border-black/8 dark:border-white/8 grid grid-cols-5"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id && !selectedManga;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                active ? 'text-[#2B5CE6] dark:text-[#7DA2FF]' : 'text-[#6B7280] dark:text-[#8690A2]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Full-Screen Manga Reader Overlay */}
      {activeReader && (
        <ReaderOverlay
          manga={activeReader.manga}
          chapter={activeReader.chapter}
          allChaptersAsc={activeReader.allChaptersAsc}
          initialPage={activeReader.initialPage}
          progressMap={progressMap}
          readerMode={preferences.defaultReaderMode}
          fitMode={preferences.fitMode}
          imageQuality={preferences.imageQuality}
          onChangeReaderPrefs={handleUpdatePrefs}
          onToggleChapterRead={handleToggleChapterRead}
          onProgress={(page, totalPages, completed) =>
            recordChapterProgress(
              activeReader.manga,
              activeReader.chapter,
              page,
              totalPages,
              completed
            )
          }
          onSelectChapter={(nextChapter, updatedList) => {
            const saved = progressMap.get(
              `${sanitizeFirestoreId(activeReader.manga.id)}__${sanitizeFirestoreId(nextChapter.id)}`
            );
            setActiveReader((prev) =>
              prev
                ? {
                    ...prev,
                    chapter: nextChapter,
                    allChaptersAsc: updatedList && updatedList.length > 0 ? updatedList : prev.allChaptersAsc,
                    initialPage: saved && !saved.completed ? saved.page : 0,
                  }
                : null
            );
          }}
          onClose={() => setActiveReader(null)}
        />
      )}

      {/* Pull-to-Refresh for Touch & Android Devices */}
      <PullToRefresh disabled={Boolean(activeReader)} onRefresh={handlePullRefresh} />

      {/* Subtle Offline Connectivity Indicator */}
      <OfflineIndicator />

      {/* Subtle Toast Notice */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl bg-[#111318] dark:bg-[#ECEEF2] text-white dark:text-[#111318] text-xs font-medium shadow-lg whitespace-nowrap max-w-[calc(100vw-2rem)] truncate"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KomaApp />
    </ErrorBoundary>
  );
}
