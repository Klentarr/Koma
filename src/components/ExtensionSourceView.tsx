import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Compass,
  Download,
  ExternalLink,
  FileArchive,
  Globe,
  RefreshCw,
  Rss,
  Search,
} from 'lucide-react';
import type {
  ChapterItem,
  ChapterProgressRecord,
  ExtensionBrowseEntry,
  ExtensionBrowseResult,
  ExtensionItem,
  MangaItem,
} from '../types';
import { browseExtensionSite, readExtensionChapter } from '../services/extensions';
import { offlineChapterKey } from '../services/offlineStore';
import { sanitizeFirestoreId } from '../services/firebase';

interface ExtensionSourceViewProps {
  extension: ExtensionItem;
  libraryIds: Set<string>;
  progressMap: Map<string, ChapterProgressRecord>;
  downloadedKeys: Set<string>;
  activeDownloadMap: Map<string, { done: number; total: number; title: string }>;
  onBack: () => void;
  onOpenChapter: (manga: MangaItem, chapter: ChapterItem, allChaptersAsc: ChapterItem[]) => void;
  onToggleChapterRead: (manga: MangaItem, chapter: ChapterItem, completed: boolean) => void;
  onDownloadChapter: (manga: MangaItem, chapter: ChapterItem) => void;
  onAddToLibrary: (manga: MangaItem, unreadCount: number) => void;
  onSearchInMangaDex: (query: string) => void;
  onSearchInArchive: (query: string) => void;
  onGoToLocalImport: () => void;
}

function stableSlug(input: string, maxLen = 96): string {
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
    .slice(0, Math.max(12, maxLen - 16));
  const hex = (hash >>> 0).toString(36);
  return `ext-${clean}-${hex}`.slice(0, maxLen);
}

const SAMPLE_FEEDS = [
  { label: 'Dynasty Scans JSON', url: 'https://dynasty-scans.com/chapters/added.json' },
  { label: 'SMBC Comics RSS', url: 'https://www.smbc-comics.com/comic/rss' },
  { label: 'Questionable Content RSS', url: 'https://www.questionablecontent.net/QCRSS.xml' },
];

export function ExtensionSourceView({
  extension,
  libraryIds,
  progressMap,
  downloadedKeys,
  activeDownloadMap,
  onBack,
  onOpenChapter,
  onToggleChapterRead,
  onDownloadChapter,
  onAddToLibrary,
  onSearchInMangaDex,
  onSearchInArchive,
  onGoToLocalImport,
}: ExtensionSourceViewProps) {
  const urls = useMemo(
    () =>
      extension.sources
        .flatMap((s) => [s.baseUrl, ...s.mirrors])
        .filter((u, idx, arr) => u && u.startsWith('https://') && !/127\.0\.0\.1|localhost/i.test(u) && arr.indexOf(u) === idx),
    [extension.sources]
  );

  const [historyStack, setHistoryStack] = useState<string[]>(() => (urls[0] ? [urls[0]] : []));
  const activeUrl = historyStack[historyStack.length - 1] || '';

  const [customUrlInput, setCustomUrlInput] = useState('');
  const [showUrlBar, setShowUrlBar] = useState(urls.length === 0);
  const [siteSearchInput, setSiteSearchInput] = useState('');
  const [filterText, setFilterText] = useState('');

  const [result, setResult] = useState<ExtensionBrowseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [readingUrl, setReadingUrl] = useState('');
  const [downloadingUrl, setDownloadingUrl] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const inspectUrl = useCallback(async (target: string) => {
    if (!target) return;
    setLoading(true);
    setError('');
    setNotice('');
    setFilterText('');
    try {
      const data = await browseExtensionSite(target);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load this source.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeUrl) {
      inspectUrl(activeUrl);
    }
  }, [activeUrl, inspectUrl]);

  useEffect(() => {
    const onRefresh = () => {
      if (activeUrl) inspectUrl(activeUrl);
    };
    window.addEventListener('koma:refresh', onRefresh);
    return () => window.removeEventListener('koma:refresh', onRefresh);
  }, [activeUrl, inspectUrl]);

  const pushUrl = useCallback((nextUrl: string) => {
    if (!nextUrl || !nextUrl.startsWith('https://')) return;
    setHistoryStack((prev) => {
      if (prev[prev.length - 1] === nextUrl) return prev;
      return [...prev.slice(-14), nextUrl];
    });
  }, []);

  const handleBack = () => {
    if (historyStack.length > 1) {
      setHistoryStack((prev) => prev.slice(0, -1));
    } else {
      onBack();
    }
  };

  const currentManga: MangaItem = useMemo(() => {
    const id = stableSlug(`${extension.pkg}-${activeUrl || extension.name}`);
    return {
      id,
      sourceId: 'extension',
      title: result?.pageTitle || extension.name,
      description: result?.description || `Opened from ${extension.name} (${activeUrl}).`,
      coverUrl: result?.coverUrl || extension.iconUrl || '',
      author: extension.name,
      status: 'ongoing',
      year: null,
      genres: [extension.name, extension.lang.toUpperCase()],
      updatedAt: '',
    };
  }, [activeUrl, extension.iconUrl, extension.lang, extension.name, extension.pkg, result?.coverUrl, result?.description, result?.pageTitle]);

  const isSavedInLibrary = libraryIds.has(currentManga.id);

  const buildChapterObject = useCallback(
    (entry: ExtensionBrowseEntry, pageUrls?: string[], idx = 0): ChapterItem => ({
      id: stableSlug(entry.url),
      mangaId: currentManga.id,
      volume: '',
      chapter: String(idx + 1),
      title: entry.title.slice(0, 160),
      language: extension.lang || 'en',
      pages: pageUrls ? pageUrls.length : entry.directPages?.length || 0,
      publishAt: '',
      groupName: extension.name,
      localPageUrls: pageUrls && pageUrls.length > 0 ? pageUrls : entry.directPages,
      sourceUrl: entry.url,
    }),
    [currentManga.id, extension.lang, extension.name]
  );

  // Build ordered full chapter list so Prev/Next arrows & chapter drawer work in ReaderOverlay
  const buildFullChapterList = useCallback(
    (sourceEntries: ExtensionBrowseEntry[], overrideEntryUrl?: string, overrideChapter?: ChapterItem): ChapterItem[] => {
      const list = sourceEntries.map((e, i) => {
        if (overrideEntryUrl && e.url === overrideEntryUrl && overrideChapter) {
          return overrideChapter;
        }
        return buildChapterObject(e, e.directPages, i);
      });
      if (overrideChapter && !list.some((c) => c.id === overrideChapter.id)) {
        list.push(overrideChapter);
      }
      return list;
    },
    [buildChapterObject]
  );

  const openReadableEntry = useCallback(
    async (
      entry: ExtensionBrowseEntry,
      idx = 0,
      forceRead = false,
      contextEntries?: ExtensionBrowseEntry[]
    ) => {
      setError('');
      setNotice('');

      const listBasis =
        contextEntries && contextEntries.length > 0
          ? contextEntries
          : result?.chapterLinks && result.chapterLinks.length > 0
            ? result.chapterLinks
            : [entry];

      // 1) RSS/Atom/OPDS entries with embedded comic images open instantaneously
      if (entry.directPages && entry.directPages.length > 0) {
        const ch = buildChapterObject(entry, entry.directPages, idx);
        const allAsc = buildFullChapterList(listBasis, entry.url, ch);
        onOpenChapter(currentManga, ch, allAsc);
        return;
      }

      // 2) If it looks like a chapter/episode (or user explicitly clicked Read), extract pages inside Koma
      if (forceRead || entry.kind === 'chapter') {
        setReadingUrl(entry.url);
        try {
          const extracted = await readExtensionChapter(entry.url);
          if (extracted.pageUrls.length > 0) {
            const ch = buildChapterObject(
              { ...entry, title: entry.title || extracted.title },
              extracted.pageUrls,
              idx
            );
            const allAsc = buildFullChapterList(listBasis, entry.url, ch);
            onOpenChapter(currentManga, ch, allAsc);
            return;
          }
          if (forceRead) {
            setNotice(
              extracted.blockedReason ||
                'No comic pages were found directly on that page — navigating into it instead.'
            );
          }
        } catch (err) {
          if (forceRead) {
            setError(err instanceof Error ? err.message : 'Unable to extract chapter pages.');
          }
        } finally {
          setReadingUrl('');
        }
      }

      // 3) Otherwise navigate deeper inside the extension in-app (e.g. Series -> Chapter List)
      pushUrl(entry.url);
    },
    [buildChapterObject, buildFullChapterList, currentManga, onOpenChapter, pushUrl, result?.chapterLinks]
  );

  const handleDownloadEntry = useCallback(
    async (entry: ExtensionBrowseEntry, idx = 0) => {
      setError('');
      setNotice('');
      setDownloadingUrl(entry.url);
      try {
        let pages = entry.directPages || [];
        if (pages.length === 0) {
          const extracted = await readExtensionChapter(entry.url);
          pages = extracted.pageUrls;
          if (pages.length === 0) {
            setNotice(extracted.blockedReason || 'No downloadable pages found on that link.');
            return;
          }
        }
        const ch = buildChapterObject(entry, pages, idx);
        onDownloadChapter(currentManga, ch);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not download chapter.');
      } finally {
        setDownloadingUrl('');
      }
    },
    [buildChapterObject, currentManga, onDownloadChapter]
  );

  const handleLoadCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customUrlInput.trim();
    if (!trimmed.startsWith('https://')) {
      setError('Enter a valid public https:// URL.');
      return;
    }
    setCustomUrlInput('');
    setShowUrlBar(false);
    pushUrl(trimmed);
  };

  const handleSiteSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = siteSearchInput.trim();
    if (!q || !result?.searchTemplate) return;
    const nextUrl = result.searchTemplate.replace('{query}', encodeURIComponent(q));
    pushUrl(nextUrl);
  };

  const visualItems = useMemo(() => {
    const list = result?.items || [];
    const q = filterText.trim().toLowerCase();
    if (!q) return list;
    return list.filter((it) => it.title.toLowerCase().includes(q));
  }, [result?.items, filterText]);

  const chapterItems = useMemo(() => {
    const list = result?.chapterLinks || [];
    const q = filterText.trim().toLowerCase();
    if (!q) return list;
    return list.filter((it) => it.title.toLowerCase().includes(q));
  }, [result?.chapterLinks, filterText]);

  const generalEntries = useMemo(() => {
    const list = result?.entries || [];
    const q = filterText.trim().toLowerCase();
    if (!q) return list;
    return list.filter((it) => it.title.toLowerCase().includes(q));
  }, [result?.entries, filterText]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#4A5160] dark:text-[#A4ACBC] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
            aria-label={historyStack.length > 1 ? 'Previous page' : 'Back to extensions'}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#111318] dark:text-white truncate">
              {extension.name}
            </h1>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate">
              {extension.lang.toUpperCase()}
              {extension.version ? ` · v${extension.version}` : ''}
              {activeUrl ? ` · ${activeUrl.replace(/^https?:\/\//, '').slice(0, 48)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeUrl && (
            <>
              <button
                type="button"
                onClick={() => openReadableEntry({ title: currentManga.title, url: activeUrl }, 0, true)}
                disabled={readingUrl === activeUrl}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-medium bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-60 text-white cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" />
                {readingUrl === activeUrl ? 'Loading...' : 'Read page'}
              </button>
              <button
                type="button"
                onClick={() => inspectUrl(activeUrl)}
                disabled={loading}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowUrlBar((v) => !v)}
            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] cursor-pointer whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            {showUrlBar ? 'Hide URL' : 'URL / Feed'}
          </button>
          {extension.apkUrl && extension.apkUrl.startsWith('https://') && (
            <a
              href={extension.apkUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Download Android APK"
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              APK
            </a>
          )}
          {activeUrl && (
            <a
              href={activeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12]"
              title="Open original webpage in browser"
              aria-label="Open original webpage"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>

      {/* Mirrors + Custom URL / Search Controls */}
      <div className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-4 space-y-3">
        {urls.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[#5C6370] dark:text-[#9099AB] mr-1">Mirrors:</span>
            {urls.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setHistoryStack([u])}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                  activeUrl === u
                    ? 'bg-[#2B5CE6] text-white'
                    : 'bg-black/[0.04] dark:bg-white/[0.06] text-[#4A5160] dark:text-[#CBD1DC] hover:bg-black/[0.08]'
                }`}
              >
                {u.replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          {result?.searchTemplate ? (
            <form onSubmit={handleSiteSearch} className="flex-1 flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#7E8799] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={siteSearchInput}
                  onChange={(e) => setSiteSearchInput(e.target.value)}
                  placeholder={`Search on ${extension.name}...`}
                  className="h-10 w-full pl-10 pr-3 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#0D0F13] border border-black/10 dark:border-white/10 focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
                />
              </div>
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Search
              </button>
            </form>
          ) : (
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7E8799] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter titles & chapters on this page..."
                className="h-10 w-full pl-10 pr-3 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#0D0F13] border border-black/10 dark:border-white/10 focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
            </div>
          )}

          {result?.detectedFeeds && result.detectedFeeds.length > 0 && (
            <button
              type="button"
              onClick={() => pushUrl(result.detectedFeeds![0].url)}
              className="h-10 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Rss className="w-3.5 h-3.5" />
              Open RSS feed
            </button>
          )}
        </div>

        {showUrlBar && (
          <div className="pt-2 border-t border-black/6 dark:border-white/6 space-y-2.5">
            <form onSubmit={handleLoadCustom} className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder="Enter a public HTTPS catalog, OPDS, RSS, or JSON URL..."
                className="h-10 flex-1 px-3.5 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#0D0F13] border border-black/10 dark:border-white/10 focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Load URL
              </button>
            </form>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6370] dark:text-[#9099AB]">
              <span>Try a public feed:</span>
              {SAMPLE_FEEDS.map((f) => (
                <button
                  key={f.url}
                  type="button"
                  onClick={() => {
                    setShowUrlBar(false);
                    pushUrl(f.url);
                  }}
                  className="text-[#2B5CE6] dark:text-[#7DA2FF] hover:underline cursor-pointer"
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 text-red-700 dark:text-red-300 px-4 py-3 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-[#2B5CE6]/10 text-[#1E3A8A] dark:text-[#93B4FF] px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      {/* Body */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="aspect-[3/4] rounded-xl bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
              <div className="h-3.5 w-3/4 rounded bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
            </div>
          ))}
        </div>
      ) : !activeUrl ? (
        <div className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-8 text-center space-y-4">
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] max-w-lg mx-auto">
            {extension.name} uses a custom server address (such as Komga, Kavita, LANraragi, or Suwayomi). Paste your public HTTPS server or OPDS feed URL above to browse and read right inside Koma.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onSearchInMangaDex('')}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl bg-[#2B5CE6] text-white text-xs font-medium cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" />
              Open MangaDex
            </button>
            <button
              type="button"
              onClick={() => onSearchInArchive('')}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-xs font-medium cursor-pointer"
            >
              Open Archive Comics
            </button>
            <button
              type="button"
              onClick={onGoToLocalImport}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-xs font-medium cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5" />
              Import CBZ / ZIP
            </button>
          </div>
        </div>
      ) : result && !result.reachable ? (
        <div className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#111318] dark:text-white">
            This page blocked direct loading
          </h2>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] leading-relaxed">
            {result.blockedReason || 'This website could not be loaded inside the reader.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={activeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-xs font-medium"
            >
              <ExternalLink className="w-4 h-4" />
              Open in browser
            </a>
            <button
              type="button"
              onClick={() => onSearchInMangaDex('')}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-xs font-medium cursor-pointer"
            >
              Search on MangaDex
            </button>
            <button
              type="button"
              onClick={() => onSearchInArchive('')}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-xs font-medium cursor-pointer"
            >
              Browse Archive Comics
            </button>
          </div>
        </div>
      ) : result ? (
        <div className="space-y-8">
          {/* Page Summary Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              {result.coverUrl && (
                <img
                  src={result.coverUrl}
                  alt={result.pageTitle}
                  className="w-14 h-20 rounded-lg object-cover bg-black/[0.05] dark:bg-white/[0.05] shrink-0"
                />
              )}
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white truncate">
                  {result.pageTitle}
                </h2>
                {result.description && (
                  <p className="text-xs sm:text-sm text-[#5C6370] dark:text-[#9099AB] mt-0.5 line-clamp-2">
                    {result.description}
                  </p>
                )}
                <p className="text-xs text-[#7E8799] mt-1">
                  {result.feedType === 'opds'
                    ? 'OPDS / Atom catalog'
                    : result.feedType === 'rss'
                      ? 'RSS comic feed'
                      : result.feedType === 'json'
                        ? 'JSON catalog'
                        : 'In-app extension view'}
                  {visualItems.length > 0 ? ` · ${visualItems.length} titles` : ''}
                  {chapterItems.length > 0 ? ` · ${chapterItems.length} chapters` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavedInLibrary}
                onClick={() => onAddToLibrary(currentManga, Math.max(chapterItems.length, visualItems.length, 1))}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                  isSavedInLibrary
                    ? 'bg-black/[0.06] dark:bg-white/[0.08] text-[#111318] dark:text-white'
                    : 'bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20 text-[#2B5CE6] dark:text-[#7DA2FF]'
                }`}
              >
                {isSavedInLibrary ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                {isSavedInLibrary ? 'In Library' : 'Save to Library'}
              </button>
            </div>
          </div>

          {/* Visual Cards Grid */}
          {visualItems.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB] mb-3">
                Catalog & latest releases
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {visualItems.map((item, idx) => {
                  const busyRead = readingUrl === item.url;
                  const chId = stableSlug(item.url);
                  const dlKey = offlineChapterKey(currentManga.id, chId);
                  const isDl = downloadedKeys.has(dlKey);
                  const isRead = Boolean(
                    progressMap.get(`${sanitizeFirestoreId(currentManga.id)}__${sanitizeFirestoreId(chId)}`)?.completed
                  );
                  return (
                    <div key={`${item.url}-${idx}`} className="group flex flex-col">
                      <button
                        type="button"
                        onClick={() => openReadableEntry(item, idx, item.kind === 'chapter', visualItems)}
                        className="relative aspect-[3/4] w-full rounded-xl overflow-hidden bg-black/[0.05] dark:bg-white/[0.05] text-left cursor-pointer"
                      >
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            loading="lazy"
                            className={`w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300 ${
                              isRead ? 'opacity-70' : ''
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center p-3 text-xs text-[#7E8799]">
                            {item.title}
                          </div>
                        )}
                        {busyRead && (
                          <div className="absolute inset-0 bg-black/55 flex items-center justify-center text-white text-xs font-medium">
                            Opening...
                          </div>
                        )}
                        {isDl && (
                          <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#2B5CE6] text-white flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openReadableEntry(item, idx, item.kind === 'chapter', visualItems)}
                        className={`mt-2 text-left text-xs font-semibold line-clamp-2 hover:text-[#2B5CE6] cursor-pointer ${
                          isRead
                            ? 'text-[#7E8799] dark:text-[#6B7487]'
                            : 'text-[#111318] dark:text-[#ECEEF2]'
                        }`}
                      >
                        {item.title}
                      </button>
                      {isRead && (
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#2B5CE6] dark:text-[#7DA2FF]">
                          <Check className="w-3 h-3" />
                          Read
                        </span>
                      )}
                      {item.directPages && item.directPages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleDownloadEntry(item, idx)}
                          disabled={isDl || downloadingUrl === item.url}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2B5CE6] dark:text-[#7DA2FF] hover:underline disabled:opacity-50 cursor-pointer self-start"
                        >
                          <Download className="w-3 h-3" />
                          {isDl ? 'Saved offline' : 'Save offline'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Chapters / Readable Items List */}
          {chapterItems.length > 0 && (
            <section>
              <h3 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB] mb-2">
                Chapters & issues ({chapterItems.length})
              </h3>
              <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
                {chapterItems.map((entry, idx) => {
                  const chId = stableSlug(entry.url);
                  const dlKey = offlineChapterKey(currentManga.id, chId);
                  const isDownloaded = downloadedKeys.has(dlKey);
                  const activeDl = activeDownloadMap.get(dlKey);
                  const isBusy = readingUrl === entry.url;
                  const isExtracting = downloadingUrl === entry.url;
                  const prog = progressMap.get(
                    `${sanitizeFirestoreId(currentManga.id)}__${sanitizeFirestoreId(chId)}`
                  );
                  const isRead = Boolean(prog?.completed);
                  const resumePage = prog && !prog.completed && prog.page > 0 ? prog.page + 1 : 0;
                  const chObj = buildChapterObject(entry, entry.directPages, idx);
                  return (
                    <div
                      key={`${entry.url}-${idx}`}
                      className="flex items-center justify-between gap-3 py-3 px-2 hover:bg-black/[0.025] dark:hover:bg-white/[0.025]"
                    >
                      <button
                        type="button"
                        onClick={() => openReadableEntry(entry, idx, true, chapterItems)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div
                          className={`text-sm font-medium truncate flex items-center gap-2 ${
                            isRead
                              ? 'text-[#7E8799] dark:text-[#667085]'
                              : 'text-[#111318] dark:text-[#ECEEF2]'
                          }`}
                        >
                          <span className="truncate">{entry.title}</span>
                          {isRead && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2B5CE6] dark:text-[#7DA2FF] shrink-0">
                              <Check className="w-3 h-3" />
                              Read
                            </span>
                          )}
                        </div>
                        {(entry.subtitle || resumePage > 0) && (
                          <div className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate mt-0.5">
                            {entry.subtitle}
                            {entry.subtitle && resumePage > 0 ? ' · ' : ''}
                            {resumePage > 0 && (
                              <span className="text-[#2B5CE6] dark:text-[#7DA2FF] font-mono tabular-nums">
                                Page {resumePage}
                              </span>
                            )}
                          </div>
                        )}
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleChapterRead(currentManga, chObj, !isRead)}
                          title={isRead ? 'Mark as unread' : 'Mark as read'}
                          aria-label={isRead ? 'Mark chapter as unread' : 'Mark chapter as read'}
                          className={`h-9 w-9 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                            isRead
                              ? 'text-[#2B5CE6] bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20'
                              : 'text-[#7E8799] hover:text-[#111318] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openReadableEntry(entry, idx, true, chapterItems)}
                          disabled={isBusy}
                          className="h-9 min-w-[66px] px-3 rounded-lg bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-60 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          {isBusy ? '...' : isRead ? 'Reread' : 'Read'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadEntry(entry, idx)}
                          disabled={isDownloaded || isExtracting || Boolean(activeDl)}
                          title={isDownloaded ? 'Saved offline' : 'Download chapter for offline reading'}
                          className="h-9 min-w-[74px] px-2.5 inline-flex items-center justify-center gap-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] disabled:opacity-60 text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          {isDownloaded ? (
                            <Check className="w-3.5 h-3.5 text-[#2B5CE6]" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          {activeDl
                            ? `${activeDl.done}/${activeDl.total}`
                            : isExtracting
                              ? '...'
                              : isDownloaded
                                ? 'Saved'
                                : 'Save'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* General In-App Navigation Links */}
          {generalEntries.length > 0 && visualItems.length === 0 && chapterItems.length === 0 && (
            <section>
              <h3 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB] mb-2">
                Pages & links (opens inside Koma)
              </h3>
              <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
                {generalEntries.map((entry, idx) => (
                  <div
                    key={`${entry.url}-${idx}`}
                    className="flex items-center justify-between gap-3 py-3 px-2 hover:bg-black/[0.025] dark:hover:bg-white/[0.025]"
                  >
                    <button
                      type="button"
                      onClick={() => openReadableEntry(entry, idx, false)}
                      className="flex-1 min-w-0 text-left text-sm font-medium text-[#111318] dark:text-[#ECEEF2] hover:text-[#2B5CE6] truncate cursor-pointer"
                    >
                      {entry.title}
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openReadableEntry(entry, idx, true)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        Read
                      </button>
                      <button
                        type="button"
                        onClick={() => onSearchInMangaDex(entry.title)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        MangaDex
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {visualItems.length === 0 && chapterItems.length === 0 && generalEntries.length === 0 && (
            <div className="py-12 text-center rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 px-6 space-y-3">
              <p className="text-sm text-[#5C6370] dark:text-[#9099AB]">
                This page renders dynamically via JavaScript and has no static links or comic feed to extract. Try opening a specific chapter/feed URL above, visiting it in your browser, or using MangaDex / Archive Comics.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onSearchInMangaDex('')}
                  className="min-h-[38px] px-4 rounded-xl bg-[#2B5CE6] text-white text-xs font-medium cursor-pointer"
                >
                  Open MangaDex
                </button>
                <button
                  type="button"
                  onClick={() => onSearchInArchive('')}
                  className="min-h-[38px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-xs font-medium cursor-pointer"
                >
                  Open Archive Comics
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
