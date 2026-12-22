import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCheck,
  Download,
  Heart,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type {
  CategoryRecord,
  ChapterItem,
  ChapterProgressRecord,
  LibraryRecord,
  MangaItem,
} from '../types';
import { CoverImage } from './CoverImage';
import { fetchMangaChapters } from '../services/mangadex';
import { getLocalBundle } from '../services/localSource';
import { fetchLatestXkcdBatch, xkcdToChapter } from '../services/xkcd';
import { fetchArchiveItemChapter } from '../services/archive';
import { offlineChapterKey } from '../services/offlineStore';
import { sanitizeFirestoreId } from '../services/firebase';

interface MangaDetailViewProps {
  manga: MangaItem;
  libraryEntry?: LibraryRecord;
  categories: CategoryRecord[];
  progressMap: Map<string, ChapterProgressRecord>;
  downloadedKeys: Set<string>;
  activeDownloadMap: Map<string, { done: number; total: number; title: string }>;
  onDownloadChapter: (manga: MangaItem, chapter: ChapterItem) => void;
  onDeleteDownload: (mangaId: string, chapterId: string) => void;
  onBack: () => void;
  onAddToLibrary: (manga: MangaItem, categoryId: string, chaptersCount: number) => void;
  onRemoveFromLibrary: (mangaId: string) => void;
  onUpdateLibraryMeta: (mangaId: string, categoryId: string, isFavorite: boolean) => void;
  onOpenChapter: (manga: MangaItem, chapter: ChapterItem, allChaptersAsc: ChapterItem[]) => void;
  onToggleChapterRead: (manga: MangaItem, chapter: ChapterItem, completed: boolean) => void;
  onMarkPreviousRead: (manga: MangaItem, chapters: ChapterItem[], targetIdx: number) => void;
}

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function compareChaptersAsc(a: ChapterItem, b: ChapterItem): number {
  const numA = Number.parseFloat(a.chapter);
  const numB = Number.parseFloat(b.chapter);
  if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.chapter.localeCompare(b.chapter, undefined, { numeric: true });
}

export function MangaDetailView({
  manga,
  libraryEntry,
  categories,
  progressMap,
  downloadedKeys,
  activeDownloadMap,
  onDownloadChapter,
  onDeleteDownload,
  onBack,
  onAddToLibrary,
  onRemoveFromLibrary,
  onUpdateLibraryMeta,
  onOpenChapter,
  onToggleChapterRead,
  onMarkPreviousRead,
}: MangaDetailViewProps) {
  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [totalChapters, setTotalChapters] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [readFilter, setReadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [descExpanded, setDescExpanded] = useState(false);
  const [chapterFilter, setChapterFilter] = useState('');
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [language, setLanguage] = useState('en');

  const safeMangaId = useMemo(() => sanitizeFirestoreId(manga.id), [manga.id]);
  const getProgress = (chId: string) =>
    progressMap.get(`${safeMangaId}__${sanitizeFirestoreId(chId)}`) ||
    progressMap.get(`${manga.id}__${chId}`);

  const loadChapters = async (lang: string, append = false, startOffset = 0) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      if (manga.sourceId === 'local') {
        const bundle = getLocalBundle(manga.id);
        const list = bundle ? [...bundle.chapters] : [];
        setChapters(list);
        setTotalChapters(list.length);
        setNextOffset(list.length);
      } else if (manga.sourceId === 'xkcd') {
        const res = await fetchLatestXkcdBatch(25);
        const list = res.comics.map(xkcdToChapter);
        setChapters(list);
        setTotalChapters(list.length);
        setNextOffset(list.length);
      } else if (manga.sourceId === 'archive') {
        const chs = await fetchArchiveItemChapter(manga.id);
        setChapters(chs);
        setTotalChapters(chs.length);
        setNextOffset(chs.length);
      } else if (manga.sourceId === 'extension') {
        setChapters([]);
        setTotalChapters(0);
        setNextOffset(0);
        setError('Open this series from Browse → Extensions to load chapters, or read saved copies from Downloads.');
      } else {
        // Fetch pages cleanly; if a batch is filtered down by external/empty chapters, continue automatically
        const collected: ChapterItem[] = append ? [...chapters] : [];
        const seenIds = new Set(collected.map((c) => c.id));
        let offset = startOffset;
        let total = totalChapters;
        const maxBatches = append ? 2 : 3;
        for (let batch = 0; batch < maxBatches; batch++) {
          const result = await fetchMangaChapters(manga.id, {
            lang,
            order: 'asc',
            limit: 100,
            offset,
          });
          total = result.total;
          for (const ch of result.chapters) {
            if (!seenIds.has(ch.id)) {
              seenIds.add(ch.id);
              collected.push(ch);
            }
          }
          offset += 100;
          if (offset >= total || (batch >= 0 && collected.length >= (append ? chapters.length + 60 : 120))) {
            break;
          }
        }
        setChapters(collected);
        setTotalChapters(total);
        setNextOffset(offset);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chapters.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    loadChapters(language, false, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manga.id, manga.sourceId, language]);

  useEffect(() => {
    const onRefresh = () => {
      loadChapters(language, false, 0);
    };
    window.addEventListener('koma:refresh', onRefresh);
    return () => window.removeEventListener('koma:refresh', onRefresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manga.id, manga.sourceId, language]);

  const chaptersAsc = useMemo(() => {
    return [...chapters].sort(compareChaptersAsc);
  }, [chapters]);

  const displayedChapters = useMemo(() => {
    const q = chapterFilter.trim().toLowerCase();
    const filtered = chaptersAsc.filter((ch) => {
      if (q) {
        const matchText =
          ch.chapter.toLowerCase().includes(q) ||
          ch.title.toLowerCase().includes(q) ||
          ch.groupName.toLowerCase().includes(q);
        if (!matchText) return false;
      }
      if (readFilter === 'all') return true;
      const isRead = Boolean(getProgress(ch.id)?.completed);
      return readFilter === 'read' ? isRead : !isRead;
    });
    return sortOrder === 'desc' ? [...filtered].reverse() : filtered;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaptersAsc, sortOrder, chapterFilter, readFilter, progressMap, safeMangaId]);

  const readCount = useMemo(() => {
    return chaptersAsc.filter((ch) => getProgress(ch.id)?.completed).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaptersAsc, progressMap, safeMangaId]);

  const resumeChapter = useMemo(() => {
    if (chaptersAsc.length === 0) return null;
    if (libraryEntry?.lastChapterId) {
      const match = chaptersAsc.find(
        (ch) => sanitizeFirestoreId(ch.id) === sanitizeFirestoreId(libraryEntry.lastChapterId) || ch.id === libraryEntry.lastChapterId
      );
      if (match) return match;
    }
    const firstUnread = chaptersAsc.find((ch) => !getProgress(ch.id)?.completed);
    return firstUnread || chaptersAsc[0];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaptersAsc, libraryEntry?.lastChapterId, progressMap, safeMangaId]);

  const currentCategoryName = useMemo(() => {
    if (!libraryEntry) return '';
    return categories.find((c) => c.id === libraryEntry.categoryId)?.name || 'Library';
  }, [libraryEntry, categories]);

  const statusLabel = manga.status
    ? manga.status.charAt(0).toUpperCase() + manga.status.slice(1)
    : 'Ongoing';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:pb-12">
      {/* Top back navigation */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[40px] px-3 -ml-3 rounded-xl text-sm font-medium text-[#4A5160] dark:text-[#A4ACBC] hover:text-[#111318] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="flex items-center gap-2">
          {manga.sourceId === 'mangadex' && (
            <select
              aria-label="Chapter language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-10 px-3 rounded-xl text-xs font-medium bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
            >
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="pt-br">Portuguese (BR)</option>
              <option value="ja">Japanese</option>
            </select>
          )}
          <button
            type="button"
            onClick={() => loadChapters(language, false, 0)}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#4A5160] dark:text-[#A4ACBC] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
            title="Refresh chapters"
            aria-label="Refresh chapters"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Hero Series Header */}
      <div className="flex flex-col sm:flex-row gap-6 sm:gap-8 mb-8">
        <div className="w-40 sm:w-52 shrink-0 mx-auto sm:mx-0">
          <CoverImage
            src={manga.coverUrl}
            title={manga.title}
            priority
            className="rounded-xl shadow-sm border border-black/8 dark:border-white/8"
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mb-2">
              {manga.sourceId === 'local'
                ? 'Local Source'
                : manga.sourceId === 'xkcd'
                  ? 'xkcd'
                  : manga.sourceId === 'archive'
                    ? 'Internet Archive'
                    : 'MangaDex'}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {statusLabel}
              {manga.year ? (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{manga.year}</span>
                </>
              ) : null}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#111318] dark:text-white leading-tight [text-wrap:balance] mb-2">
              {manga.title}
            </h1>
            <p className="text-sm text-[#4A5160] dark:text-[#A4ACBC] mb-4">
              {manga.author}
              {chaptersAsc.length > 0 && (
                <>
                  <span className="mx-2 text-[#9AA2B2]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-xs">
                    {readCount}/{chaptersAsc.length} read
                  </span>
                </>
              )}
            </p>

            {/* Zero-pill unboxed genre list */}
            {manga.genres.length > 0 && (
              <p className="text-xs text-[#5C6370] dark:text-[#9099AB] leading-relaxed mb-5">
                {manga.genres.slice(0, 8).join('  ·  ')}
              </p>
            )}

            {/* Description */}
            {manga.description && (
              <div className="mb-6">
                <p
                  className={`text-sm text-[#393F4C] dark:text-[#B8BFCE] leading-relaxed max-w-2xl ${
                    descExpanded ? '' : 'line-clamp-3'
                  }`}
                >
                  {manga.description}
                </p>
                {manga.description.length > 180 && (
                  <button
                    type="button"
                    onClick={() => setDescExpanded((v) => !v)}
                    className="mt-1.5 text-xs font-medium text-[#2B5CE6] hover:underline cursor-pointer"
                  >
                    {descExpanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-3 relative">
            <button
              type="button"
              disabled={!resumeChapter}
              onClick={() => resumeChapter && onOpenChapter(manga, resumeChapter, chaptersAsc)}
              className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              {libraryEntry?.lastChapterNumber
                ? `Continue Ch. ${libraryEntry.lastChapterNumber}`
                : resumeChapter
                  ? `Start Ch. ${resumeChapter.chapter}`
                  : 'No chapters'}
            </button>

            {libraryEntry ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowCategoryPicker((v) => !v)}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium text-[#111318] dark:text-[#ECEEF2] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <BookmarkCheck className="w-4 h-4 text-[#2B5CE6]" />
                  {currentCategoryName}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLibraryMeta(
                      manga.id,
                      libraryEntry.categoryId,
                      !libraryEntry.isFavorite
                    )
                  }
                  aria-label={libraryEntry.isFavorite ? 'Remove favorite' : 'Mark favorite'}
                  title={libraryEntry.isFavorite ? 'Remove favorite' : 'Mark favorite'}
                  className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                    libraryEntry.isFavorite
                      ? 'bg-[#2B5CE6]/10 border-[#2B5CE6]/30 text-[#2B5CE6]'
                      : 'bg-white dark:bg-[#151820] border-black/10 dark:border-white/10 text-[#5C6370] dark:text-[#9AA2B2] hover:text-[#111318] dark:hover:text-white'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${libraryEntry.isFavorite ? 'fill-current' : ''}`} />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setShowCategoryPicker((v) => !v)}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium text-[#111318] dark:text-[#ECEEF2] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bookmark className="w-4 h-4" />
                Add to Library
              </button>
            )}

            {showCategoryPicker && (
              <div className="absolute left-0 top-14 z-30 w-56 rounded-xl bg-white dark:bg-[#1B1F2A] border border-black/10 dark:border-white/10 shadow-xl py-1.5">
                <div className="px-3 py-1.5 text-xs font-medium text-[#5C6370] dark:text-[#9099AB]">
                  Choose category
                </div>
                {categories.map((cat) => {
                  const selected = libraryEntry?.categoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        if (libraryEntry) {
                          onUpdateLibraryMeta(manga.id, cat.id, libraryEntry.isFavorite);
                        } else {
                          onAddToLibrary(manga, cat.id, Math.max(chaptersAsc.length - readCount, 0));
                        }
                        setShowCategoryPicker(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 text-sm text-left hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                    >
                      <span className="truncate">{cat.name}</span>
                      {selected && <Check className="w-4 h-4 text-[#2B5CE6] shrink-0" />}
                    </button>
                  );
                })}
                {libraryEntry && (
                  <>
                    <div className="my-1 border-t border-black/8 dark:border-white/8" />
                    <button
                      type="button"
                      onClick={() => {
                        onRemoveFromLibrary(manga.id);
                        setShowCategoryPicker(false);
                      }}
                      className="w-full px-3 py-2 text-sm text-left text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                    >
                      Remove from Library
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chapter List Section */}
      <section className="border-t border-black/8 dark:border-white/8 pt-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="font-display text-lg font-semibold tracking-tight text-[#111318] dark:text-white">
            Chapters
            {chaptersAsc.length > 0 && (
              <span className="ml-2 font-mono text-sm font-normal text-[#5C6370] dark:text-[#9099AB] tabular-nums">
                {chaptersAsc.length}
              </span>
            )}
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.07]">
              {(['all', 'unread', 'read'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setReadFilter(mode)}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    readFilter === mode
                      ? 'bg-white dark:bg-[#232836] text-[#111318] dark:text-white shadow-xs'
                      : 'text-[#5C6370] dark:text-[#9AA2B2] hover:text-[#111318] dark:hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            {chaptersAsc.some(
              (ch) =>
                !downloadedKeys.has(offlineChapterKey(manga.id, ch.id)) &&
                !getProgress(ch.id)?.completed
            ) && (
              <button
                type="button"
                onClick={() => {
                  const targets = chaptersAsc
                    .filter(
                      (ch) =>
                        !downloadedKeys.has(offlineChapterKey(manga.id, ch.id)) &&
                        !getProgress(ch.id)?.completed
                    )
                    .slice(0, 5);
                  targets.forEach((ch) => onDownloadChapter(manga, ch));
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20 text-[#2B5CE6] dark:text-[#7DA2FF] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download next
              </button>
            )}
            <input
              type="text"
              value={chapterFilter}
              onChange={(e) => setChapterFilter(e.target.value)}
              placeholder="Filter chapters..."
              className="h-9 w-36 sm:w-44 px-3 rounded-lg text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
            />
            <button
              type="button"
              onClick={() => setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#393F4C] dark:text-[#CBD1DC] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              {sortOrder === 'desc' ? 'Newest' : 'Oldest'}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 rounded-xl bg-black/5 dark:bg-white/5 animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          <div className="py-10 text-center">
            <p className="text-sm text-red-600 dark:text-red-400 mb-3">{error}</p>
            <button
              type="button"
              onClick={() => loadChapters(language, false, 0)}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-[#2B5CE6] text-white hover:bg-[#2149BD] cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : displayedChapters.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#5C6370] dark:text-[#9099AB]">
            {chaptersAsc.length > 0
              ? 'No chapters match this filter.'
              : 'No readable chapters found in this language yet.'}
          </div>
        ) : (
          <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
            {displayedChapters.map((ch) => {
              const prog = getProgress(ch.id);
              const isRead = Boolean(prog?.completed);
              const ascIdx = chaptersAsc.findIndex((c) => c.id === ch.id);
              const resumePage = prog && !prog.completed && prog.page > 0 ? prog.page + 1 : 0;

              return (
                <div
                  key={ch.id}
                  className="group flex items-center justify-between gap-3 py-3 px-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenChapter(manga, ch, chaptersAsc)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div
                      className={`text-sm font-medium truncate flex items-center gap-2 ${
                        isRead
                          ? 'text-[#7E8799] dark:text-[#667085]'
                          : 'text-[#111318] dark:text-[#ECEEF2]'
                      }`}
                    >
                      <span className="font-mono tabular-nums shrink-0">Ch. {ch.chapter}</span>
                      {ch.title ? <span className="font-sans truncate">{ch.title}</span> : null}
                      {isRead && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2B5CE6] dark:text-[#7DA2FF] shrink-0">
                          <Check className="w-3 h-3" />
                          Read
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#6B7280] dark:text-[#8690A2] mt-0.5 truncate">
                      {formatDate(ch.publishAt)}
                      {ch.groupName ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {ch.groupName}
                        </>
                      ) : null}
                      {resumePage > 0 && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="text-[#2B5CE6] font-mono tabular-nums">
                            Page {resumePage}/{ch.pages}
                          </span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {(() => {
                      const dlKey = offlineChapterKey(manga.id, ch.id);
                      const isDownloaded = downloadedKeys.has(dlKey);
                      const activeDl = activeDownloadMap.get(dlKey);
                      if (activeDl) {
                        return (
                          <span className="min-h-[38px] px-2 inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#2B5CE6]">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            {activeDl.done}/{activeDl.total}
                          </span>
                        );
                      }
                      if (isDownloaded) {
                        return (
                          <button
                            type="button"
                            onClick={() => onDeleteDownload(manga.id, ch.id)}
                            title="Saved offline — click to remove download"
                            aria-label="Remove offline download"
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#2B5CE6] hover:text-red-600 hover:bg-red-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={() => onDownloadChapter(manga, ch)}
                          title="Download for offline reading"
                          aria-label={`Download chapter ${ch.chapter}`}
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-[#2B5CE6] hover:bg-[#2B5CE6]/10 transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => onToggleChapterRead(manga, ch, !isRead)}
                      title={isRead ? 'Mark as unread' : 'Mark as read'}
                      aria-label={isRead ? 'Mark chapter as unread' : 'Mark chapter as read'}
                      className={`min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        isRead
                          ? 'text-[#2B5CE6] hover:bg-[#2B5CE6]/10'
                          : 'text-[#7E8799] hover:text-[#111318] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    {ascIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => onMarkPreviousRead(manga, chaptersAsc, ascIdx)}
                        title="Mark previous chapters read"
                        aria-label="Mark previous chapters read"
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-[#111318] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        <CheckCheck className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {manga.sourceId === 'mangadex' && !loading && nextOffset < totalChapters && (
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => loadChapters(language, true, nextOffset)}
              className="h-10 inline-flex items-center gap-2 px-5 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium text-[#111318] dark:text-[#ECEEF2] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
            >
              {loadingMore && <RefreshCw className="w-4 h-4 animate-spin" />}
              {loadingMore ? 'Loading chapters...' : `Load more chapters (${chaptersAsc.length} shown)`}
            </button>
          </div>
        )}
        {manga.sourceId === 'archive' && !loading && chaptersAsc.length === 1 && (
          <p className="mt-4 text-xs text-[#5C6370] dark:text-[#9099AB]">
            This Internet Archive item is published as a single full issue ({chaptersAsc[0].pages} pages). Use the arrows or slider inside the reader to move between pages.
          </p>
        )}
      </section>
    </div>
  );
}
