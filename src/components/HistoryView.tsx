import { useMemo, useState } from 'react';
import { Clock, Play, Search, Trash2 } from 'lucide-react';
import type { HistoryRecord, MangaItem } from '../types';
import { CoverImage } from './CoverImage';

interface HistoryViewProps {
  history: HistoryRecord[];
  onResume: (record: HistoryRecord) => void;
  onOpenManga: (manga: MangaItem) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
  onGoToBrowse: () => void;
}

function dayLabel(ms: number): string {
  if (!ms) return 'Earlier';
  const now = new Date();
  const d = new Date(ms);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startItem = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startToday - startItem) / (1000 * 60 * 60 * 24));
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function HistoryView({
  history,
  onResume,
  onOpenManga,
  onDeleteEntry,
  onClearAll,
  onGoToBrowse,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? history.filter(
          (h) =>
            h.mangaTitle.toLowerCase().includes(q) ||
            h.chapterTitle.toLowerCase().includes(q) ||
            h.chapterNumber.toLowerCase().includes(q)
        )
      : history;

    const groups: Array<{ label: string; items: HistoryRecord[] }> = [];
    for (const rec of filtered) {
      const label = dayLabel(rec.readAtMs);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.items.push(rec);
      } else {
        groups.push({ label, items: [rec] });
      }
    }
    return groups;
  }, [history, query]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318] dark:text-white">
            History
          </h1>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1 font-mono tabular-nums">
            {history.length} recent {history.length === 1 ? 'session' : 'sessions'}
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#7E8799] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search history..."
                className="h-10 w-44 sm:w-56 pl-9 pr-3 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
            </div>

            {confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="h-10 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="h-10 px-3 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="h-10 inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-medium bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#5C6370] dark:text-[#9AA2B2] hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {history.length === 0 ? (
        <div className="py-20 text-center max-w-md mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center mx-auto mb-4">
            <Clock className="w-6 h-6 text-[#5C6370] dark:text-[#9099AB]" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white mb-2">
            No reading history yet
          </h2>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mb-6 leading-relaxed">
            Every chapter you open appears here so you can jump back to the exact page you left off.
          </p>
          <button
            type="button"
            onClick={onGoToBrowse}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
          >
            Start reading
          </button>
        </div>
      ) : grouped.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#5C6370] dark:text-[#9099AB]">
          No history entries match "{query}".
        </div>
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section key={group.label}>
              <h2 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB] mb-2">
                {group.label}
              </h2>
              <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
                {group.items.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center gap-3.5 py-3 px-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenManga({
                          id: rec.mangaId,
                          sourceId: rec.sourceId,
                          title: rec.mangaTitle,
                          coverUrl: rec.coverUrl,
                          author: '',
                          status: 'ongoing',
                          description: '',
                          genres: [],
                          year: null,
                          updatedAt: '',
                        })
                      }
                      className="w-12 shrink-0 cursor-pointer"
                    >
                      <CoverImage
                        src={rec.coverUrl}
                        title={rec.mangaTitle}
                        className="rounded-lg"
                      />
                    </button>

                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-semibold text-[#111318] dark:text-white truncate">
                        {rec.mangaTitle}
                      </h3>
                      <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                        <span className="font-mono tabular-nums">Ch. {rec.chapterNumber}</span>
                        {rec.chapterTitle ? ` · ${rec.chapterTitle}` : ''}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Page {rec.page + 1}/{Math.max(rec.totalPages, 1)}
                        </span>
                        {rec.readAtMs ? (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            {formatTime(rec.readAtMs)}
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onResume(rec)}
                        aria-label={`Resume ${rec.mangaTitle}`}
                        className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span className="hidden sm:inline">Resume</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteEntry(rec.id)}
                        aria-label={`Delete history entry for ${rec.mangaTitle}`}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
