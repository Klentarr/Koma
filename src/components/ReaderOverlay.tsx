import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Maximize2,
  Minimize2,
  RefreshCw,
  Settings2,
  X,
} from 'lucide-react';
import type {
  ChapterItem,
  ChapterProgressRecord,
  FitMode,
  ImageQuality,
  MangaItem,
  ReaderMode,
} from '../types';
import { fetchChapterPages } from '../services/mangadex';
import { readExtensionChapter } from '../services/extensions';
import { getOfflineChapterPages } from '../services/offlineStore';
import { sanitizeFirestoreId } from '../services/firebase';

interface ReaderOverlayProps {
  manga: MangaItem;
  chapter: ChapterItem;
  allChaptersAsc: ChapterItem[];
  initialPage: number;
  progressMap: Map<string, ChapterProgressRecord>;
  readerMode: ReaderMode;
  fitMode: FitMode;
  imageQuality: ImageQuality;
  onChangeReaderPrefs: (patch: {
    defaultReaderMode?: ReaderMode;
    fitMode?: FitMode;
    imageQuality?: ImageQuality;
  }) => void;
  onToggleChapterRead: (manga: MangaItem, chapter: ChapterItem, completed: boolean) => void;
  onProgress: (page: number, totalPages: number, completed: boolean) => void;
  onSelectChapter: (chapter: ChapterItem, updatedList?: ChapterItem[]) => void;
  onClose: () => void;
}

function stableExtSlug(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const clean = input
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `ext-${clean}-${(hash >>> 0).toString(36)}`.slice(0, 96);
}

export function ReaderOverlay({
  manga,
  chapter,
  allChaptersAsc,
  initialPage,
  progressMap,
  readerMode,
  fitMode,
  imageQuality,
  onChangeReaderPrefs,
  onToggleChapterRead,
  onProgress,
  onSelectChapter,
  onClose,
}: ReaderOverlayProps) {
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [hudVisible, setHudVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapterQuery, setChapterQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [failedPages, setFailedPages] = useState<Set<number>>(new Set());
  const [isOfflineCopy, setIsOfflineCopy] = useState(false);
  const [extPrevUrl, setExtPrevUrl] = useState<string | undefined>(undefined);
  const [extNextUrl, setExtNextUrl] = useState<string | undefined>(undefined);
  const revokeOfflineRef = useRef<(() => void) | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const webtoonRef = useRef<HTMLDivElement | null>(null);
  const activeChapterItemRef = useRef<HTMLButtonElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedRef = useRef<string>('');

  const safeMangaId = useMemo(() => sanitizeFirestoreId(manga.id), [manga.id]);
  const isChapterRead = useCallback(
    (chId: string) =>
      Boolean(
        progressMap.get(`${safeMangaId}__${sanitizeFirestoreId(chId)}`)?.completed ||
          progressMap.get(`${manga.id}__${chId}`)?.completed
      ),
    [manga.id, progressMap, safeMangaId]
  );
  const currentIsRead = isChapterRead(chapter.id);

  const chapterIndex = useMemo(
    () => allChaptersAsc.findIndex((c) => c.id === chapter.id),
    [allChaptersAsc, chapter.id]
  );

  const prevChapter = useMemo<ChapterItem | null>(() => {
    if (chapterIndex > 0) return allChaptersAsc[chapterIndex - 1];
    if (extPrevUrl) {
      return {
        id: stableExtSlug(extPrevUrl),
        mangaId: manga.id,
        volume: '',
        chapter: String(Math.max(1, Number.parseFloat(chapter.chapter) - 1 || 1)),
        title: 'Previous chapter',
        language: chapter.language || 'en',
        pages: 0,
        publishAt: '',
        groupName: chapter.groupName || 'Extension',
        sourceUrl: extPrevUrl,
      };
    }
    return null;
  }, [allChaptersAsc, chapter.chapter, chapter.groupName, chapter.language, chapterIndex, extPrevUrl, manga.id]);

  const nextChapter = useMemo<ChapterItem | null>(() => {
    if (chapterIndex >= 0 && chapterIndex < allChaptersAsc.length - 1) {
      return allChaptersAsc[chapterIndex + 1];
    }
    if (extNextUrl) {
      return {
        id: stableExtSlug(extNextUrl),
        mangaId: manga.id,
        volume: '',
        chapter: String((Number.parseFloat(chapter.chapter) || 1) + 1),
        title: 'Next chapter',
        language: chapter.language || 'en',
        pages: 0,
        publishAt: '',
        groupName: chapter.groupName || 'Extension',
        sourceUrl: extNextUrl,
      };
    }
    return null;
  }, [allChaptersAsc, chapter.chapter, chapter.groupName, chapter.language, chapterIndex, extNextUrl, manga.id]);

  const filteredDrawerChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return allChaptersAsc;
    return allChaptersAsc.filter(
      (ch) =>
        ch.chapter.toLowerCase().includes(q) ||
        ch.title.toLowerCase().includes(q)
    );
  }, [allChaptersAsc, chapterQuery]);

  const loadPages = useCallback(async () => {
    setLoading(true);
    setError('');
    setFailedPages(new Set());
    setIsOfflineCopy(false);
    setExtPrevUrl(undefined);
    setExtNextUrl(undefined);
    if (revokeOfflineRef.current) {
      revokeOfflineRef.current();
      revokeOfflineRef.current = null;
    }
    try {
      // 1. Always prefer offline downloaded copy in IndexedDB
      const offline = await getOfflineChapterPages(manga.id, chapter.id);
      if (offline && offline.pageUrls.length > 0) {
        revokeOfflineRef.current = offline.revoke;
        setPages(offline.pageUrls);
        setIsOfflineCopy(true);
        setCurrentPage(Math.min(Math.max(initialPage, 0), offline.pageUrls.length - 1));
        return;
      }

      // 2. Pre-loaded local / RSS / extracted page URLs
      if (chapter.localPageUrls && chapter.localPageUrls.length > 0) {
        setPages(chapter.localPageUrls);
        setCurrentPage(Math.min(Math.max(initialPage, 0), chapter.localPageUrls.length - 1));
        return;
      }

      // 3. Lazy extension chapter page extraction when stepping via arrows or chapter drawer
      if (chapter.sourceUrl) {
        const extracted = await readExtensionChapter(chapter.sourceUrl);
        setExtPrevUrl(extracted.prevUrl);
        setExtNextUrl(extracted.nextUrl);
        if (extracted.pageUrls.length === 0) {
          throw new Error(
            extracted.blockedReason || 'No readable comic pages were found on this chapter.'
          );
        }
        setPages(extracted.pageUrls);
        setCurrentPage(Math.min(Math.max(initialPage, 0), extracted.pageUrls.length - 1));
        return;
      }

      // 4. MangaDex chapters
      const result = await fetchChapterPages(chapter.id);
      const list =
        imageQuality === 'data-saver' && result.dataSaver.length > 0
          ? result.dataSaver
          : result.data.length > 0
            ? result.data
            : result.dataSaver;
      if (list.length === 0) {
        throw new Error('This chapter has no readable pages available right now.');
      }
      setPages(list);
      setCurrentPage(Math.min(Math.max(initialPage, 0), list.length - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chapter pages.');
    } finally {
      setLoading(false);
    }
  }, [chapter.id, chapter.localPageUrls, chapter.sourceUrl, imageQuality, initialPage, manga.id]);

  useEffect(() => {
    return () => {
      if (revokeOfflineRef.current) {
        revokeOfflineRef.current();
        revokeOfflineRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    loadPages();
    lastSavedRef.current = '';
  }, [loadPages]);

  // Debounced progress sync (>= 1s to respect Firestore write quota)
  useEffect(() => {
    if (pages.length === 0 || loading) return;
    const completed = currentPage >= pages.length - 1;
    const signature = `${chapter.id}:${currentPage}:${pages.length}:${completed}`;
    if (signature === lastSavedRef.current) return;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      lastSavedRef.current = signature;
      onProgress(currentPage, pages.length, completed);
    }, 1000);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [chapter.id, currentPage, loading, onProgress, pages.length]);

  // Flush progress immediately whenever switching chapters so Read state is never lost
  const switchToChapter = useCallback(
    (target: ChapterItem, markCurrentDone = false) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pages.length > 0) {
        const completed = markCurrentDone || currentPage >= pages.length - 1;
        onProgress(currentPage, pages.length, completed);
      }
      setChaptersOpen(false);
      // Append newly discovered prev/next extension chapter if not already in the list
      let updatedList: ChapterItem[] | undefined;
      if (!allChaptersAsc.some((c) => c.id === target.id)) {
        updatedList =
          target.sourceUrl && target.sourceUrl === extPrevUrl
            ? [target, ...allChaptersAsc]
            : [...allChaptersAsc, target];
      }
      if (webtoonRef.current) {
        webtoonRef.current.scrollTop = 0;
      }
      onSelectChapter(target, updatedList);
    },
    [allChaptersAsc, currentPage, extPrevUrl, onProgress, onSelectChapter, pages.length]
  );

  // Auto-scroll active chapter into view when chapter drawer opens
  useEffect(() => {
    if (chaptersOpen && activeChapterItemRef.current) {
      activeChapterItemRef.current.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [chaptersOpen]);

  const flushAndClose = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pages.length > 0) {
      const completed = currentPage >= pages.length - 1;
      onProgress(currentPage, pages.length, completed);
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [currentPage, onClose, onProgress, pages.length]);

  const goNext = useCallback(() => {
    if (pages.length === 0) return;
    if (currentPage < pages.length - 1) {
      setCurrentPage((p) => p + 1);
    } else if (nextChapter) {
      switchToChapter(nextChapter, true);
    }
  }, [currentPage, nextChapter, pages.length, switchToChapter]);

  const goPrev = useCallback(() => {
    if (pages.length === 0) return;
    if (currentPage > 0) {
      setCurrentPage((p) => p - 1);
    } else if (prevChapter) {
      switchToChapter(prevChapter, false);
    }
  }, [currentPage, pages.length, prevChapter, switchToChapter]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') {
          setChaptersOpen(false);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (chaptersOpen) {
          setChaptersOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else {
          flushAndClose();
        }
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        if (readerMode === 'rtl') goPrev();
        else goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        if (readerMode === 'rtl') goNext();
        else goPrev();
      } else if (e.key === ' ') {
        if (readerMode !== 'webtoon') {
          e.preventDefault();
          if (e.shiftKey) goPrev();
          else goNext();
        }
      } else if (e.key === 'c' || e.key === 'C') {
        setSettingsOpen(false);
        setChaptersOpen((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'm' || e.key === 'M') {
        setChaptersOpen(false);
        setSettingsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chaptersOpen, flushAndClose, goNext, goPrev, readerMode, settingsOpen, toggleFullscreen]);

  // Track visible page in webtoon mode
  const handleWebtoonScroll = () => {
    const scroller = webtoonRef.current;
    if (!scroller || pages.length === 0) return;
    const ratio = scroller.scrollTop / Math.max(scroller.scrollHeight - scroller.clientHeight, 1);
    const estPage = Math.min(pages.length - 1, Math.max(0, Math.round(ratio * (pages.length - 1))));
    if (estPage !== currentPage) setCurrentPage(estPage);
  };

  const handleViewportTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (settingsOpen || chaptersOpen) {
      setSettingsOpen(false);
      setChaptersOpen(false);
      return;
    }
    if (readerMode === 'webtoon') {
      setHudVisible((v) => !v);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / rect.width;
    if (xRatio < 0.3) {
      if (readerMode === 'rtl') goNext();
      else goPrev();
    } else if (xRatio > 0.7) {
      if (readerMode === 'rtl') goPrev();
      else goNext();
    } else {
      setHudVisible((v) => !v);
    }
  };

  const handleScrub = (val: number) => {
    setCurrentPage(val);
    if (readerMode === 'webtoon' && webtoonRef.current) {
      const target = webtoonRef.current.querySelector(`[data-page-index="${val}"]`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const imageClassName = useMemo(() => {
    if (fitMode === 'height') return 'max-h-[100dvh] w-auto max-w-full object-contain select-none';
    if (fitMode === 'original') return 'w-auto max-w-none select-none';
    return 'w-full max-w-3xl h-auto object-contain select-none';
  }, [fitMode]);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-[#0B0C10] text-[#ECEEF2] flex flex-col overflow-hidden"
    >
      {/* Top Floating HUD */}
      <div
        className={`fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-4 px-4 h-14 bg-[#0B0C10]/90 backdrop-blur-md border-b border-white/10 transition-transform duration-200 ${
          hudVisible ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={flushAndClose}
            aria-label="Close reader"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{manga.title}</div>
            <div className="text-xs text-[#9AA2B2] truncate font-mono tabular-nums">
              Ch. {chapter.chapter}
              {chapter.title ? ` · ${chapter.title}` : ''}
              {isOfflineCopy ? ' · Offline' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onToggleChapterRead(manga, chapter, !currentIsRead)}
            title={currentIsRead ? 'Marked as read (click to unread)' : 'Mark chapter as read'}
            aria-label={currentIsRead ? 'Mark chapter as unread' : 'Mark chapter as read'}
            className={`h-9 inline-flex items-center gap-1.5 px-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              currentIsRead
                ? 'bg-[#2B5CE6]/20 text-[#93B4FF] hover:bg-[#2B5CE6]/30'
                : 'text-[#CBD1DC] hover:bg-white/10'
            }`}
          >
            <Check className="w-4 h-4" />
            <span className="hidden sm:inline">{currentIsRead ? 'Read' : 'Mark read'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setChaptersOpen((v) => !v);
            }}
            aria-label="Browse chapters"
            title="Chapters"
            className={`h-9 inline-flex items-center gap-1.5 px-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              chaptersOpen ? 'bg-[#2B5CE6] text-white' : 'hover:bg-white/10 text-[#ECEEF2]'
            }`}
          >
            <List className="w-4 h-4" />
            <span className="hidden sm:inline">
              Chapters{allChaptersAsc.length > 0 ? ` (${allChaptersAsc.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="hidden sm:inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setChaptersOpen(false);
              setSettingsOpen((v) => !v);
            }}
            aria-label="Reader settings"
            className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
              settingsOpen ? 'bg-[#2B5CE6] text-white' : 'hover:bg-white/10'
            }`}
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Reader Content Canvas */}
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3">
          <RefreshCw className="w-6 h-6 animate-spin text-[#2B5CE6]" />
          <p className="text-sm text-[#9AA2B2]">Loading chapter pages...</p>
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <p className="text-sm text-red-400 mb-4 max-w-sm">{error}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={loadPages}
              className="px-4 py-2 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-sm font-medium text-white cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={flushAndClose}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium cursor-pointer"
            >
              Go back
            </button>
          </div>
        </div>
      ) : readerMode === 'webtoon' ? (
        <div
          ref={webtoonRef}
          onScroll={handleWebtoonScroll}
          onClick={handleViewportTap}
          className="flex-1 overflow-y-auto flex flex-col items-center pt-14 pb-24 cursor-pointer"
        >
          {pages.map((url, idx) => (
            <div
              key={`${chapter.id}-${idx}`}
              data-page-index={idx}
              className="w-full flex justify-center bg-[#0B0C10]"
            >
              {failedPages.has(idx) ? (
                <div className="w-full max-w-2xl py-20 flex flex-col items-center justify-center border border-white/10 text-[#9AA2B2] text-sm">
                  <span>Page {idx + 1} could not be loaded</span>
                </div>
              ) : (
                <img
                  src={url}
                  alt={`Page ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  loading={idx < 3 ? 'eager' : 'lazy'}
                  onError={() =>
                    setFailedPages((prev) => {
                      const next = new Set(prev);
                      next.add(idx);
                      return next;
                    })
                  }
                  className={imageClassName}
                />
              )}
            </div>
          ))}

          {/* End-of-chapter transition card */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md my-12 px-6 py-8 text-center rounded-2xl bg-[#151820] border border-white/10"
          >
            <p className="text-xs text-[#9AA2B2] mb-1 font-mono tabular-nums">
              End of Chapter {chapter.chapter}
            </p>
            <h3 className="font-display text-lg font-semibold mb-5 truncate">
              {chapter.title || manga.title}
            </h3>
            <div className="flex items-center justify-center gap-3">
              {prevChapter && (
                <button
                  type="button"
                  onClick={() => switchToChapter(prevChapter, false)}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium cursor-pointer"
                >
                  Prev: Ch. {prevChapter.chapter}
                </button>
              )}
              {nextChapter ? (
                <button
                  type="button"
                  onClick={() => switchToChapter(nextChapter, true)}
                  className="px-5 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
                >
                  Next: Ch. {nextChapter.chapter}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={flushAndClose}
                  className="px-5 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
                >
                  Back to series
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          onClick={handleViewportTap}
          className="flex-1 overflow-auto flex items-center justify-center cursor-pointer px-2 py-14"
        >
          {failedPages.has(currentPage) ? (
            <div className="py-20 px-8 text-center text-sm text-[#9AA2B2] border border-white/10 rounded-xl">
              Page {currentPage + 1} failed to load.
            </div>
          ) : (
            <img
              src={pages[currentPage]}
              alt={`Page ${currentPage + 1}`}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedPages((prev) => {
                  const next = new Set(prev);
                  next.add(currentPage);
                  return next;
                })
              }
              className={
                fitMode === 'height'
                  ? 'max-h-[calc(100dvh-7rem)] w-auto max-w-full object-contain select-none'
                  : fitMode === 'original'
                    ? 'w-auto max-w-none select-none'
                    : 'w-full max-w-3xl h-auto object-contain select-none'
              }
            />
          )}
        </div>
      )}

      {/* Subtle corner page indicator when HUD hidden */}
      {!hudVisible && !loading && pages.length > 0 && (
        <div className="fixed bottom-4 right-4 z-10 px-2.5 py-1 rounded-md bg-black/65 text-white/85 font-mono text-xs tabular-nums pointer-events-none">
          {currentPage + 1} / {pages.length}
        </div>
      )}

      {/* Bottom Floating HUD */}
      <div
        className={`fixed bottom-0 left-0 right-0 z-20 px-4 py-3 pb-safe bg-[#0B0C10]/90 backdrop-blur-md border-t border-white/10 transition-transform duration-200 ${
          hudVisible ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button
            type="button"
            disabled={!prevChapter}
            onClick={() => prevChapter && switchToChapter(prevChapter, false)}
            aria-label="Previous chapter"
            title={prevChapter ? `Previous: Ch. ${prevChapter.chapter}` : 'First chapter'}
            className="min-h-[40px] px-2.5 inline-flex items-center justify-center gap-1 rounded-xl hover:bg-white/10 disabled:opacity-30 transition-colors cursor-pointer shrink-0 text-xs font-medium"
          >
            <ChevronLeft className="w-5 h-5" />
            <span className="hidden sm:inline font-mono tabular-nums">
              {prevChapter ? `Ch. ${prevChapter.chapter}` : 'Prev'}
            </span>
          </button>

          <div className="flex-1 flex items-center gap-3 min-w-0">
            <span className="font-mono text-xs tabular-nums text-[#CBD1DC] w-10 text-right shrink-0">
              {pages.length > 0 ? currentPage + 1 : 0}
            </span>
            <input
              type="range"
              aria-label="Page scrubber"
              min={0}
              max={Math.max(pages.length - 1, 0)}
              value={currentPage}
              onChange={(e) => handleScrub(Number(e.target.value))}
              dir={readerMode === 'rtl' ? 'rtl' : 'ltr'}
              className="flex-1 accent-[#2B5CE6] h-1.5 cursor-pointer"
            />
            <span className="font-mono text-xs tabular-nums text-[#9AA2B2] w-10 shrink-0">
              {pages.length}
            </span>
          </div>

          <button
            type="button"
            disabled={!nextChapter}
            onClick={() => nextChapter && switchToChapter(nextChapter, true)}
            aria-label="Next chapter"
            title={nextChapter ? `Next: Ch. ${nextChapter.chapter}` : 'Last chapter'}
            className="min-h-[40px] px-2.5 inline-flex items-center justify-center gap-1 rounded-xl hover:bg-white/10 disabled:opacity-30 transition-colors cursor-pointer shrink-0 text-xs font-medium"
          >
            <span className="hidden sm:inline font-mono tabular-nums">
              {nextChapter ? `Ch. ${nextChapter.chapter}` : 'Next'}
            </span>
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* In-Reader Chapter List Drawer */}
      {chaptersOpen && (
        <div
          className="fixed inset-y-14 right-0 z-30 w-80 max-w-[calc(100vw-2rem)] bg-[#151820] border-l border-white/10 shadow-2xl flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="p-4 border-b border-white/10 space-y-3 shrink-0">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">
                Chapters
                <span className="ml-2 font-mono text-xs font-normal text-[#9AA2B2] tabular-nums">
                  {allChaptersAsc.length}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setChaptersOpen(false)}
                aria-label="Close chapters"
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {allChaptersAsc.length > 8 && (
              <input
                type="text"
                value={chapterQuery}
                onChange={(e) => setChapterQuery(e.target.value)}
                placeholder="Jump to chapter..."
                className="h-9 w-full px-3 rounded-lg text-xs bg-black/30 border border-white/10 text-[#ECEEF2] placeholder:text-[#7E8799] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
            )}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-white/6">
            {filteredDrawerChapters.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#9AA2B2]">No chapters found.</p>
            ) : (
              filteredDrawerChapters.map((ch) => {
                const isCurrent = ch.id === chapter.id;
                const read = isChapterRead(ch.id);
                return (
                  <button
                    key={ch.id}
                    ref={isCurrent ? activeChapterItemRef : undefined}
                    type="button"
                    onClick={() => switchToChapter(ch, false)}
                    className={`w-full flex items-center justify-between gap-2.5 px-4 py-3 text-left transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#2B5CE6]/20 text-white'
                        : read
                          ? 'text-[#7E8799] hover:bg-white/5'
                          : 'text-[#ECEEF2] hover:bg-white/5'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">
                        <span className="font-mono tabular-nums">Ch. {ch.chapter}</span>
                        {ch.title ? <span className="ml-2 font-sans">{ch.title}</span> : null}
                      </div>
                      {ch.pages > 0 && (
                        <div className="text-[11px] font-mono tabular-nums text-[#7E8799] mt-0.5">
                          {ch.pages} {ch.pages === 1 ? 'page' : 'pages'}
                        </div>
                      )}
                    </div>
                    {isCurrent ? (
                      <span className="text-[11px] font-medium text-[#93B4FF] shrink-0">
                        Reading
                      </span>
                    ) : read ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7DA2FF] shrink-0">
                        <Check className="w-3 h-3" />
                        Read
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Reader Settings Sheet */}
      {settingsOpen && (
        <div
          className="fixed top-16 right-4 z-30 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#151820] border border-white/10 shadow-2xl p-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold">Reader Settings</h3>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close settings"
              className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-[#9AA2B2] mb-2">Reading mode</p>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/30">
                {(
                  [
                    { id: 'webtoon', label: 'Webtoon' },
                    { id: 'rtl', label: 'RTL' },
                    { id: 'ltr', label: 'LTR' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onChangeReaderPrefs({ defaultReaderMode: mode.id })}
                    className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      readerMode === mode.id
                        ? 'bg-[#2B5CE6] text-white'
                        : 'text-[#CBD1DC] hover:bg-white/5'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#9AA2B2] mb-2">Image scaling</p>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/30">
                {(
                  [
                    { id: 'width', label: 'Fit width' },
                    { id: 'height', label: 'Fit height' },
                    { id: 'original', label: 'Original' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeReaderPrefs({ fitMode: opt.id })}
                    className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      fitMode === opt.id
                        ? 'bg-[#2B5CE6] text-white'
                        : 'text-[#CBD1DC] hover:bg-white/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {manga.sourceId === 'mangadex' && (
              <div>
                <p className="text-xs font-medium text-[#9AA2B2] mb-2">Image quality</p>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/30">
                  {(
                    [
                      { id: 'data', label: 'Original' },
                      { id: 'data-saver', label: 'Data saver' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onChangeReaderPrefs({ imageQuality: q.id })}
                      className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        imageQuality === q.id
                          ? 'bg-[#2B5CE6] text-white'
                          : 'text-[#CBD1DC] hover:bg-white/5'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[11px] text-[#7E8799] leading-relaxed pt-1 border-t border-white/10">
              Tap left or right edges to turn pages, center to toggle controls. Use Arrow keys or Esc anytime.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
