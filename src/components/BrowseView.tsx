import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  FileArchive,
  FolderOpen,
  FolderUp,
  Globe,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChapterItem,
  ChapterProgressRecord,
  ExtensionItem,
  LibraryRecord,
  MangaItem,
  MangaTag,
  SavedExtensionRepo,
} from '../types';
import { fetchCatalogTags, searchCatalog } from '../services/mangadex';
import { searchArchiveComics } from '../services/archive';
import {
  getAllLocalSeries,
  importCbzArchive,
  importLocalImages,
} from '../services/localSource';
import { XKCD_MANGA_ITEM } from '../services/xkcd';
import { resolveNativeSourceId } from '../services/extensions';
import { CoverImage } from './CoverImage';
import { ExtensionsPanel } from './ExtensionsPanel';
import { ExtensionSourceView } from './ExtensionSourceView';

export type BrowseTab = 'sources' | 'extensions' | 'mangadex' | 'archive' | 'local';

interface BrowseViewProps {
  initialTab: BrowseTab;
  libraryIds: Set<string>;
  library: LibraryRecord[];
  progressMap: Map<string, ChapterProgressRecord>;
  downloadedKeys: Set<string>;
  activeDownloadMap: Map<string, { done: number; total: number; title: string }>;
  repos: SavedExtensionRepo[];
  installedExtensions: ExtensionItem[];
  onAddRepo: (repo: SavedExtensionRepo) => void;
  onUpdateRepo: (repo: SavedExtensionRepo) => void;
  onRemoveRepo: (id: string) => void;
  onToggleInstallExtension: (ext: ExtensionItem) => void;
  onOpenManga: (manga: MangaItem) => void;
  onOpenChapter: (manga: MangaItem, chapter: ChapterItem, allChaptersAsc: ChapterItem[]) => void;
  onToggleChapterRead: (manga: MangaItem, chapter: ChapterItem, completed: boolean) => void;
  onDownloadChapter: (manga: MangaItem, chapter: ChapterItem) => void;
  onAddExtensionMangaToLibrary: (manga: MangaItem, unreadCount: number) => void;
  onLocalImported: (manga: MangaItem, pagesCount: number) => void;
}

export function BrowseView({
  initialTab,
  libraryIds,
  progressMap,
  downloadedKeys,
  activeDownloadMap,
  repos,
  installedExtensions,
  onAddRepo,
  onUpdateRepo,
  onRemoveRepo,
  onToggleInstallExtension,
  onOpenManga,
  onOpenChapter,
  onToggleChapterRead,
  onDownloadChapter,
  onAddExtensionMangaToLibrary,
  onLocalImported,
}: BrowseViewProps) {
  const [tab, setTab] = useState<BrowseTab>(initialTab);
  const [openedExtension, setOpenedExtension] = useState<ExtensionItem | null>(null);

  // MangaDex state
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [sort, setSort] = useState<'popular' | 'latest' | 'updated' | 'rating'>('popular');
  const [status, setStatus] = useState('');
  const [selectedTagId, setSelectedTagId] = useState('');
  const [tags, setTags] = useState<MangaTag[]>([]);
  const [items, setItems] = useState<MangaItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  // Internet Archive state
  const [archiveQueryInput, setArchiveQueryInput] = useState('');
  const [archiveActiveQuery, setArchiveActiveQuery] = useState('');
  const [archiveItems, setArchiveItems] = useState<MangaItem[]>([]);
  const [archivePage, setArchivePage] = useState(1);
  const [archiveTotal, setArchiveTotal] = useState(0);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState('');

  // Local Source state
  const [localSeries, setLocalSeries] = useState(() => getAllLocalSeries());
  const [importBusy, setImportBusy] = useState(false);
  const [importMessage, setImportMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const cbzInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
    setOpenedExtension(null);
  }, [initialTab]);

  useEffect(() => {
    if (tab !== 'mangadex' || tags.length > 0) return;
    fetchCatalogTags()
      .then((res) => setTags(res))
      .catch(() => {});
  }, [tab, tags.length]);

  const runSearch = useCallback(
    async (offset = 0, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const res = await searchCatalog({
          title: activeQuery,
          sort,
          status,
          tagId: selectedTagId,
          limit: 24,
          offset,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotal(res.total);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach catalog.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [activeQuery, sort, status, selectedTagId]
  );

  useEffect(() => {
    if (tab === 'mangadex' && !openedExtension) {
      runSearch(0, false);
    }
  }, [tab, openedExtension, runSearch]);

  const runArchiveSearch = useCallback(async (q: string, page = 1, append = false) => {
    setArchiveLoading(true);
    setArchiveError('');
    try {
      const res = await searchArchiveComics(q, page);
      setArchiveItems((prev) => (append ? [...prev, ...res.items] : res.items));
      setArchiveTotal(res.total);
      setArchivePage(page);
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : 'Unable to load archive comics.');
    } finally {
      setArchiveLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'archive' && !openedExtension && archiveItems.length === 0 && !archiveLoading) {
      runArchiveSearch(archiveActiveQuery, 1, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, openedExtension, archiveActiveQuery]);

  useEffect(() => {
    const onRefresh = () => {
      if (openedExtension) return;
      if (tab === 'mangadex') {
        runSearch(0, false);
      } else if (tab === 'archive') {
        runArchiveSearch(archiveActiveQuery, 1, false);
      } else if (tab === 'local') {
        setLocalSeries(getAllLocalSeries());
      }
    };
    window.addEventListener('koma:refresh', onRefresh);
    return () => window.removeEventListener('koma:refresh', onRefresh);
  }, [tab, openedExtension, runSearch, runArchiveSearch, archiveActiveQuery]);

  const handleOpenExtension = (ext: ExtensionItem) => {
    const native = resolveNativeSourceId(ext);
    if (native === 'mangadex') {
      setOpenedExtension(null);
      setTab('mangadex');
      return;
    }
    if (native === 'xkcd') {
      onOpenManga(XKCD_MANGA_ITEM);
      return;
    }
    if (native === 'archive') {
      setOpenedExtension(null);
      setTab('archive');
      return;
    }
    setOpenedExtension(ext);
  };

  const handleCbzImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportBusy(true);
    setImportMessage(null);
    try {
      const bundle = await importCbzArchive(file);
      setLocalSeries(getAllLocalSeries());
      onLocalImported(bundle.manga, bundle.chapters[0]?.pages || 0);
      setImportMessage({
        type: 'ok',
        text: `Imported "${bundle.manga.title}" (${bundle.chapters[0]?.pages || 0} pages).`,
      });
    } catch (err) {
      setImportMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not import archive.',
      });
    } finally {
      setImportBusy(false);
    }
  };

  const handleImagesImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImportBusy(true);
    setImportMessage(null);
    try {
      const bundle = importLocalImages(files);
      setLocalSeries(getAllLocalSeries());
      onLocalImported(bundle.manga, bundle.chapters[0]?.pages || 0);
      setImportMessage({
        type: 'ok',
        text: `Imported "${bundle.manga.title}" (${bundle.chapters[0]?.pages || 0} pages).`,
      });
    } catch (err) {
      setImportMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not import images.',
      });
    } finally {
      e.target.value = '';
      setImportBusy(false);
    }
  };

  if (openedExtension) {
    return (
      <ExtensionSourceView
        extension={openedExtension}
        libraryIds={libraryIds}
        progressMap={progressMap}
        downloadedKeys={downloadedKeys}
        activeDownloadMap={activeDownloadMap}
        onBack={() => setOpenedExtension(null)}
        onOpenChapter={onOpenChapter}
        onToggleChapterRead={onToggleChapterRead}
        onDownloadChapter={onDownloadChapter}
        onAddToLibrary={onAddExtensionMangaToLibrary}
        onSearchInMangaDex={(q) => {
          setOpenedExtension(null);
          if (q) {
            setQueryInput(q);
            setActiveQuery(q);
          }
          setTab('mangadex');
        }}
        onSearchInArchive={(q) => {
          setOpenedExtension(null);
          if (q) {
            setArchiveQueryInput(q);
            setArchiveActiveQuery(q);
            runArchiveSearch(q, 1, false);
          }
          setTab('archive');
        }}
        onGoToLocalImport={() => {
          setOpenedExtension(null);
          setTab('local');
        }}
      />
    );
  }

  const hasMore = items.length < total && items.length < 1000;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318] dark:text-white">
            Browse
          </h1>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1">
            {tab === 'extensions'
              ? 'Open, search, and add Mihon, Tachiyomi, and Keiyoushi repositories'
              : tab === 'sources'
                ? 'Built-in offline-capable readers and saved extensions'
                : tab === 'archive'
                  ? 'Free open-access comics & artbooks from Internet Archive'
                  : tab === 'local'
                    ? 'Built-in shelf and local CBZ archives'
                    : 'Live catalog powered by MangaDex'}
          </p>
        </div>
      </div>

      {/* Tabs: Sources · Extensions · MangaDex · Archive · Local */}
      <div className="flex items-center gap-1 overflow-x-auto mb-6 border-b border-black/8 dark:border-white/8">
        {(
          [
            { id: 'sources', label: 'Sources' },
            { id: 'extensions', label: `Extensions (${repos.length})` },
            { id: 'mangadex', label: 'MangaDex' },
            { id: 'archive', label: 'Archive' },
            { id: 'local', label: 'Local' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`-mb-px px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'border-[#2B5CE6] text-[#111318] dark:text-white'
                : 'border-transparent text-[#5C6370] dark:text-[#9099AB] hover:text-[#111318] dark:hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'extensions' ? (
        <ExtensionsPanel
          repos={repos}
          installedExtensions={installedExtensions}
          onAddRepo={onAddRepo}
          onUpdateRepo={onUpdateRepo}
          onRemoveRepo={onRemoveRepo}
          onToggleInstall={onToggleInstallExtension}
          onOpenExtension={handleOpenExtension}
        />
      ) : tab === 'sources' ? (
        <div className="space-y-8">
          <section>
            <h2 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB] mb-2.5">
              Built-in readers (offline download supported)
            </h2>
            <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
              <div className="flex items-center gap-3.5 py-3.5 px-2">
                <div className="w-10 h-10 rounded-xl bg-[#2B5CE6]/10 text-[#2B5CE6] flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[#111318] dark:text-white">MangaDex</div>
                  <div className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate">
                    Live search · Genres · Offline chapter downloads
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('mangadex')}
                  className="h-9 min-w-[72px] px-4 rounded-lg bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open
                </button>
              </div>

              <div className="flex items-center gap-3.5 py-3.5 px-2">
                <div className="w-10 h-10 rounded-xl bg-[#2B5CE6]/10 text-[#2B5CE6] flex items-center justify-center shrink-0">
                  <Archive className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[#111318] dark:text-white">
                    Internet Archive Comics
                  </div>
                  <div className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate">
                    Free open-access comics, graphic novels & offline CBZ export
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('archive')}
                  className="h-9 min-w-[72px] px-4 rounded-lg bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open
                </button>
              </div>

              <div className="flex items-center gap-3.5 py-3.5 px-2">
                <div className="w-10 h-10 rounded-xl bg-[#2B5CE6]/10 text-[#2B5CE6] flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[#111318] dark:text-white">xkcd</div>
                  <div className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate">
                    Live public webcomic feed by Randall Munroe
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenManga(XKCD_MANGA_ITEM)}
                  className="h-9 min-w-[72px] px-4 rounded-lg bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open
                </button>
              </div>

              <div className="flex items-center gap-3.5 py-3.5 px-2">
                <div className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-[#393F4C] dark:text-[#CBD1DC] flex items-center justify-center shrink-0">
                  <FolderOpen className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[#111318] dark:text-white">Local Source</div>
                  <div className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate">
                    {localSeries.length} series · Import CBZ / ZIP / image folders
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('local')}
                  className="h-9 min-w-[72px] px-4 rounded-lg bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open
                </button>
              </div>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB]">
                Saved from extension repos ({installedExtensions.length})
              </h2>
              <button
                type="button"
                onClick={() => setTab('extensions')}
                className="text-xs font-medium text-[#2B5CE6] hover:underline cursor-pointer"
              >
                Explore repos
              </button>
            </div>

            {installedExtensions.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-8 text-center">
                <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mb-4">
                  Save any extension from Keiyoushi or Tachiyomi to open and preview it right inside Koma.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('extensions')}
                  className="min-h-[40px] px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
                >
                  Open Extensions
                </button>
              </div>
            ) : (
              <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
                {installedExtensions.map((ext) => {
                  const native = resolveNativeSourceId(ext);
                  return (
                    <div key={ext.pkg} className="flex items-center gap-3.5 py-3 px-2">
                      <div className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] flex items-center justify-center text-sm font-display font-bold shrink-0">
                        {ext.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-[#111318] dark:text-white truncate">
                          {ext.name}
                        </div>
                        <div className="text-xs text-[#5C6370] dark:text-[#9099AB] truncate">
                          {ext.lang.toUpperCase()}
                          {ext.version ? ` · v${ext.version}` : ''}
                          {ext.repoName ? ` · ${ext.repoName}` : ''}
                          {native ? ' · Built-in reader' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenExtension(ext)}
                          className={`h-9 min-w-[68px] px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                            native
                              ? 'bg-[#2B5CE6] hover:bg-[#2149BD] text-white'
                              : 'bg-[#2B5CE6]/12 hover:bg-[#2B5CE6]/22 text-[#2B5CE6] dark:text-[#7DA2FF]'
                          }`}
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleInstallExtension(ext)}
                          aria-label={`Remove ${ext.name}`}
                          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : tab === 'archive' ? (
        <div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setArchiveActiveQuery(archiveQueryInput.trim());
              runArchiveSearch(archiveQueryInput.trim(), 1, false);
            }}
            className="flex flex-col sm:flex-row gap-2.5 mb-6"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7E8799] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={archiveQueryInput}
                onChange={(e) => setArchiveQueryInput(e.target.value)}
                placeholder="Search free comics, artbooks, golden age issues..."
                className="h-10 w-full pl-10 pr-9 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
              {archiveQueryInput && (
                <button
                  type="button"
                  onClick={() => {
                    setArchiveQueryInput('');
                    setArchiveActiveQuery('');
                    runArchiveSearch('', 1, false);
                  }}
                  aria-label="Clear search"
                  className="p-1.5 text-[#7E8799] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="h-10 px-5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              Search
            </button>
          </form>

          {archiveLoading && archiveItems.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div key={idx}>
                  <div className="aspect-[3/4] rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse mb-2" />
                  <div className="h-4 w-4/5 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                </div>
              ))}
            </div>
          ) : archiveError ? (
            <div className="py-12 text-center rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8">
              <p className="text-sm text-red-600 dark:text-red-400 mb-3">{archiveError}</p>
              <button
                type="button"
                onClick={() => runArchiveSearch(archiveActiveQuery, 1, false)}
                className="h-10 px-5 rounded-xl bg-[#2B5CE6] text-white text-sm font-medium cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : archiveItems.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#5C6370] dark:text-[#9099AB]">
              No open-access comics matched that query.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                {archiveItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenManga(item)}
                    className="group text-left cursor-pointer rounded-xl"
                  >
                    <CoverImage
                      src={item.coverUrl}
                      title={item.title}
                      className="rounded-xl border border-black/8 dark:border-white/8 mb-2 transition-transform duration-200 group-hover:-translate-y-0.5"
                    />
                    <h3 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2] line-clamp-2 leading-snug group-hover:text-[#2B5CE6]">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                      {item.author}
                      {item.year ? ` · ${item.year}` : ''}
                    </p>
                  </button>
                ))}
              </div>
              {archiveItems.length < archiveTotal && (
                <div className="mt-10 flex justify-center">
                  <button
                    type="button"
                    disabled={archiveLoading}
                    onClick={() => runArchiveSearch(archiveActiveQuery, archivePage + 1, true)}
                    className="h-11 inline-flex items-center gap-2 px-6 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium cursor-pointer disabled:opacity-50"
                  >
                    {archiveLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
                    {archiveLoading ? 'Loading...' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : tab === 'local' ? (
        <div>
          <div className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-5 sm:p-6 mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#111318] dark:text-white">
                Import local comics
              </h2>
              <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1 max-w-xl">
                Open a CBZ or ZIP archive, or select multiple image files. Pages load directly in your browser and are never uploaded.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <input
                ref={cbzInputRef}
                type="file"
                accept=".cbz,.zip,application/zip,application/x-cbz"
                onChange={handleCbzImport}
                className="hidden"
              />
              <input
                ref={imagesInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleImagesImport}
                className="hidden"
              />
              <button
                type="button"
                disabled={importBusy}
                onClick={() => cbzInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileArchive className="w-4 h-4" />
                {importBusy ? 'Reading...' : 'Import CBZ'}
              </button>
              <button
                type="button"
                disabled={importBusy}
                onClick={() => imagesInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111318] dark:text-[#ECEEF2] transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderUp className="w-4 h-4" />
                Select images
              </button>
            </div>
          </div>

          {importMessage && (
            <div
              className={`mb-6 px-4 py-3 rounded-xl text-sm flex items-center justify-between gap-3 ${
                importMessage.type === 'ok'
                  ? 'bg-[#2B5CE6]/10 text-[#1E40AF] dark:text-[#93B4FF]'
                  : 'bg-red-500/10 text-red-700 dark:text-red-300'
              }`}
            >
              <span>{importMessage.text}</span>
              <button
                type="button"
                onClick={() => setImportMessage(null)}
                aria-label="Dismiss message"
                className="p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
            {localSeries.map((bundle) => {
              const saved = libraryIds.has(bundle.manga.id);
              return (
                <button
                  key={bundle.manga.id}
                  type="button"
                  onClick={() => onOpenManga(bundle.manga)}
                  className="group text-left cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
                >
                  <div className="relative mb-2.5">
                    <CoverImage
                      src={bundle.manga.coverUrl}
                      title={bundle.manga.title}
                      priority
                      className="rounded-xl border border-black/8 dark:border-white/8 transition-transform duration-200 group-hover:-translate-y-0.5"
                    />
                    {saved && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#2B5CE6] text-white text-[11px] font-medium shadow-sm">
                        In Library
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2] line-clamp-2 leading-snug group-hover:text-[#2B5CE6] transition-colors">
                    {bundle.manga.title}
                  </h3>
                  <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                    {bundle.manga.author}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{bundle.chapters.length} ch</span>
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setActiveQuery(queryInput.trim());
            }}
            className="flex flex-col lg:flex-row gap-2.5 mb-6"
          >
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#7E8799] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search manga titles..."
                className="h-10 w-full pl-10 pr-10 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
              {queryInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput('');
                    setActiveQuery('');
                  }}
                  aria-label="Clear search"
                  className="p-1.5 text-[#7E8799] hover:text-[#111318] dark:hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
              <select
                aria-label="Sort catalog"
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                className="h-10 px-3 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              >
                <option value="popular">Popular</option>
                <option value="latest">Latest chapters</option>
                <option value="rating">Top rated</option>
                <option value="updated">Recently updated</option>
              </select>

              <select
                aria-label="Filter status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-10 px-3 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              >
                <option value="">All status</option>
                <option value="ongoing">Ongoing</option>
                <option value="completed">Completed</option>
                <option value="hiatus">Hiatus</option>
              </select>

              <select
                aria-label="Filter genre"
                value={selectedTagId}
                onChange={(e) => setSelectedTagId(e.target.value)}
                className="h-10 px-3 sm:max-w-[155px] rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              >
                <option value="">All genres</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                className="h-10 px-5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Search
              </button>
            </div>
          </form>

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div key={idx}>
                  <div className="aspect-[3/4] rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse mb-2.5" />
                  <div className="h-4 w-4/5 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse mb-1.5" />
                  <div className="h-3 w-1/2 rounded bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="py-16 px-6 text-center rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8">
              <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => runSearch(0, false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2B5CE6] text-white text-sm font-medium hover:bg-[#2149BD] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Try again
                </button>
                <button
                  type="button"
                  onClick={() => setTab('local')}
                  className="px-4 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm font-medium cursor-pointer"
                >
                  Browse local shelf
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#5C6370] dark:text-[#9099AB]">
              No manga matched your search. Try another title or clear your filters.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
                {items.map((item) => {
                  const saved = libraryIds.has(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onOpenManga(item)}
                      className="group text-left cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
                    >
                      <div className="relative mb-2">
                        <CoverImage
                          src={item.coverUrl}
                          title={item.title}
                          className="rounded-xl border border-black/8 dark:border-white/8 transition-transform duration-200 group-hover:-translate-y-0.5"
                        />
                        {saved && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#2B5CE6] text-white text-[11px] font-medium shadow-sm">
                            Saved
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2] line-clamp-2 leading-snug group-hover:text-[#2B5CE6] transition-colors">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                        {item.status ? item.status.charAt(0).toUpperCase() + item.status.slice(1) : 'Ongoing'}
                        {item.year ? (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{item.year}</span>
                          </>
                        ) : null}
                      </p>
                    </button>
                  );
                })}
              </div>

              {hasMore && (
                <div className="mt-10 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => runSearch(items.length, true)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium text-[#111318] dark:text-[#ECEEF2] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore && <RefreshCw className="w-4 h-4 animate-spin" />}
                    {loadingMore ? 'Loading...' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
