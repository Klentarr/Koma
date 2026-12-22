import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, RefreshCw } from 'lucide-react';
import type {
  ChapterItem,
  ChapterProgressRecord,
  LibraryRecord,
  MangaItem,
  UpdateFeedItem,
} from '../types';
import { fetchMangaChapters } from '../services/mangadex';
import { getLocalBundle } from '../services/localSource';
import { fetchLatestXkcdBatch, xkcdToChapter } from '../services/xkcd';
import { fetchArchiveItemChapter } from '../services/archive';
import { CoverImage } from './CoverImage';

interface UpdatesViewProps {
  library: LibraryRecord[];
  progressMap: Map<string, ChapterProgressRecord>;
  updates: UpdateFeedItem[];
  onSetUpdates: (items: UpdateFeedItem[]) => void;
  onOpenChapter: (manga: MangaItem, chapter: ChapterItem, allChaptersAsc: ChapterItem[]) => void;
  onOpenManga: (manga: MangaItem) => void;
  onGoToBrowse: () => void;
}

function dayBucket(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startItem = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startItem) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';
  return 'Earlier';
}

export function UpdatesView({
  library,
  progressMap,
  updates,
  onSetUpdates,
  onOpenChapter,
  onOpenManga,
  onGoToBrowse,
}: UpdatesViewProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastChecked, setLastChecked] = useState<string>('');

  const checkForUpdates = useCallback(async () => {
    if (library.length === 0) return;
    setRefreshing(true);
    setError('');
    try {
      const target = library.slice(0, 12);
      const collected: UpdateFeedItem[] = [];
      await Promise.all(
        target.map(async (entry) => {
          try {
            if (entry.sourceId === 'local') {
              const bundle = getLocalBundle(entry.mangaId);
              if (bundle) {
                for (const ch of bundle.chapters.slice(-3)) {
                  collected.push({
                    mangaId: entry.mangaId,
                    mangaTitle: entry.title,
                    coverUrl: entry.coverUrl,
                    sourceId: 'local',
                    chapter: ch,
                  });
                }
              }
            } else if (entry.sourceId === 'xkcd') {
              const res = await fetchLatestXkcdBatch(3);
              for (const comic of res.comics) {
                collected.push({
                  mangaId: entry.mangaId,
                  mangaTitle: entry.title,
                  coverUrl: entry.coverUrl,
                  sourceId: 'xkcd',
                  chapter: xkcdToChapter(comic),
                });
              }
            } else if (entry.sourceId === 'archive') {
              const chapters = await fetchArchiveItemChapter(entry.mangaId);
              for (const ch of chapters) {
                collected.push({
                  mangaId: entry.mangaId,
                  mangaTitle: entry.title,
                  coverUrl: entry.coverUrl,
                  sourceId: 'archive',
                  chapter: ch,
                });
              }
            } else if (entry.sourceId === 'extension') {
              // Extension web chapters are updated from their own source view
              return;
            } else {
              const res = await fetchMangaChapters(entry.mangaId, {
                lang: 'en',
                order: 'desc',
                limit: 3,
              });
              for (const ch of res.chapters) {
                collected.push({
                  mangaId: entry.mangaId,
                  mangaTitle: entry.title,
                  coverUrl: entry.coverUrl,
                  sourceId: 'mangadex',
                  chapter: ch,
                });
              }
            }
          } catch {
            // Skip individual series failure gracefully
          }
        })
      );

      collected.sort(
        (a, b) =>
          new Date(b.chapter.publishAt || 0).getTime() - new Date(a.chapter.publishAt || 0).getTime()
      );
      onSetUpdates(collected);
      setLastChecked(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch {
      setError('Unable to refresh updates right now.');
    } finally {
      setRefreshing(false);
    }
  }, [library, onSetUpdates]);

  useEffect(() => {
    const onRefresh = () => {
      checkForUpdates();
    };
    window.addEventListener('koma:refresh', onRefresh);
    return () => window.removeEventListener('koma:refresh', onRefresh);
  }, [checkForUpdates]);

  const grouped = useMemo(() => {
    const order = ['Today', 'Yesterday', 'This week', 'Earlier'];
    const map = new Map<string, UpdateFeedItem[]>();
    for (const item of updates) {
      const key = dayBucket(item.chapter.publishAt);
      const list = map.get(key) || [];
      list.push(item);
      map.set(key, list);
    }
    return order
      .filter((k) => (map.get(k)?.length || 0) > 0)
      .map((label) => ({ label, items: map.get(label) || [] }));
  }, [updates]);

  const toMangaItem = (entry: UpdateFeedItem): MangaItem => {
    const lib = library.find((l) => l.mangaId === entry.mangaId);
    return {
      id: entry.mangaId,
      sourceId: entry.sourceId,
      title: entry.mangaTitle,
      coverUrl: entry.coverUrl,
      author: lib?.author || 'Unknown',
      status: lib?.status || 'ongoing',
      description: lib?.description || '',
      genres: lib?.genres || [],
      year: null,
      updatedAt: '',
    };
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318] dark:text-white">
            Updates
          </h1>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1">
            {lastChecked
              ? `Last checked at ${lastChecked}`
              : 'Recent chapter releases for series in your library'}
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing || library.length === 0}
          onClick={checkForUpdates}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Checking...' : 'Check for updates'}
        </button>
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {library.length === 0 ? (
        <div className="py-20 text-center max-w-md mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center mx-auto mb-4">
            <Bell className="w-6 h-6 text-[#5C6370] dark:text-[#9099AB]" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white mb-2">
            Nothing to track yet
          </h2>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mb-6 leading-relaxed">
            Save manga to your library and check back here to see newly uploaded chapters in one feed.
          </p>
          <button
            type="button"
            onClick={onGoToBrowse}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
          >
            Browse catalog
          </button>
        </div>
      ) : updates.length === 0 ? (
        <div className="py-16 text-center rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 px-6">
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mb-4">
            Run a quick refresh to fetch the latest chapters across your saved series.
          </p>
          <button
            type="button"
            disabled={refreshing}
            onClick={checkForUpdates}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
          >
            Check now
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section key={group.label}>
              <h2 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB] mb-2">
                {group.label}
              </h2>
              <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
                {group.items.map((item) => {
                  const isRead = Boolean(
                    progressMap.get(`${item.mangaId}__${item.chapter.id}`)?.completed
                  );
                  return (
                    <div
                      key={`${item.mangaId}-${item.chapter.id}`}
                      className="flex items-center gap-3.5 py-3 px-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenManga(toMangaItem(item))}
                        className="w-11 shrink-0 cursor-pointer"
                      >
                        <CoverImage
                          src={item.coverUrl}
                          title={item.mangaTitle}
                          className="rounded-lg"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenChapter(toMangaItem(item), item.chapter, [item.chapter])}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div
                          className={`text-sm font-semibold truncate ${
                            isRead
                              ? 'text-[#7E8799] dark:text-[#667085]'
                              : 'text-[#111318] dark:text-white'
                          }`}
                        >
                          {item.mangaTitle}
                        </div>
                        <div className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                          <span className="font-mono tabular-nums">
                            Ch. {item.chapter.chapter}
                          </span>
                          {item.chapter.title ? (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              {item.chapter.title}
                            </>
                          ) : null}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {item.chapter.groupName}
                        </div>
                      </button>

                      {!isRead && (
                        <span className="text-xs font-medium text-[#2B5CE6] shrink-0">
                          New
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
