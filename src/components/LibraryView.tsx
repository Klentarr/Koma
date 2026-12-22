import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BookOpen,
  Compass,
  FolderOpen,
  Heart,
  LayoutGrid,
  List,
  Search,
} from 'lucide-react';
import type {
  CategoryRecord,
  LibraryDisplayMode,
  LibraryRecord,
  MangaItem,
} from '../types';
import { CoverImage } from './CoverImage';

interface LibraryViewProps {
  library: LibraryRecord[];
  categories: CategoryRecord[];
  onOpenManga: (manga: MangaItem) => void;
  onGoToBrowse: (source?: 'mangadex' | 'local') => void;
}

type SortKey = 'lastRead' | 'title' | 'unread' | 'added';

function toMangaItem(entry: LibraryRecord): MangaItem {
  return {
    id: entry.mangaId,
    sourceId: entry.sourceId,
    title: entry.title,
    description: entry.description,
    coverUrl: entry.coverUrl,
    author: entry.author,
    status: entry.status,
    year: null,
    genres: entry.genres,
    updatedAt: '',
  };
}

export function LibraryView({
  library,
  categories,
  onOpenManga,
  onGoToBrowse,
}: LibraryViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('lastRead');
  const [displayMode, setDisplayMode] = useState<LibraryDisplayMode>('grid');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = library.filter((entry) => {
      if (selectedCategory !== 'all' && entry.categoryId !== selectedCategory) return false;
      if (favoritesOnly && !entry.isFavorite) return false;
      if (q) {
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.author.toLowerCase().includes(q) ||
          entry.genres.some((g) => g.toLowerCase().includes(q))
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'title') return a.title.localeCompare(b.title);
      if (sortKey === 'unread') return b.unreadCount - a.unreadCount;
      if (sortKey === 'added') return b.addedAtMs - a.addedAtMs;
      return (b.lastReadAtMs || b.addedAtMs) - (a.lastReadAtMs || a.addedAtMs);
    });
  }, [library, selectedCategory, searchQuery, sortKey, favoritesOnly]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of library) {
      map.set(entry.categoryId, (map.get(entry.categoryId) || 0) + 1);
    }
    return map;
  }, [library]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318] dark:text-white">
            Library
          </h1>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1 font-mono tabular-nums">
            {library.length} {library.length === 1 ? 'series' : 'series'} saved
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-none">
            <Search className="w-4 h-4 text-[#7E8799] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter library..."
              className="h-10 w-full sm:w-52 pl-9 pr-3 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
            />
          </div>

          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            aria-label="Toggle favorites filter"
            title="Favorites only"
            className={`h-10 w-10 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              favoritesOnly
                ? 'bg-[#2B5CE6]/10 border-[#2B5CE6]/30 text-[#2B5CE6]'
                : 'bg-white dark:bg-[#151820] border-black/10 dark:border-white/10 text-[#5C6370] dark:text-[#9AA2B2] hover:text-[#111318] dark:hover:text-white'
            }`}
          >
            <Heart className={`w-4 h-4 ${favoritesOnly ? 'fill-current' : ''}`} />
          </button>

          <div className="relative">
            <select
              aria-label="Sort library"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="h-10 pl-3 pr-8 rounded-xl text-xs font-medium bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6] appearance-none cursor-pointer"
            >
              <option value="lastRead">Last read</option>
              <option value="title">Title</option>
              <option value="unread">Unread</option>
              <option value="added">Date added</option>
            </select>
            <ArrowUpDown className="w-3.5 h-3.5 text-[#7E8799] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>

          <div className="h-10 inline-flex items-center p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => setDisplayMode('grid')}
              aria-label="Grid view"
              title="Grid view"
              className={`h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                displayMode === 'grid'
                  ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                  : 'text-[#6B7280] dark:text-[#8690A2]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('list')}
              aria-label="List view"
              title="List view"
              className={`h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                displayMode === 'list'
                  ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                  : 'text-[#6B7280] dark:text-[#8690A2]'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto mb-6 border-b border-black/8 dark:border-white/8">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`-mb-px px-3.5 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            selectedCategory === 'all'
              ? 'border-[#2B5CE6] text-[#111318] dark:text-white'
              : 'border-transparent text-[#5C6370] dark:text-[#9099AB] hover:text-[#111318] dark:hover:text-white'
          }`}
        >
          All
          <span className="ml-1.5 font-mono text-xs tabular-nums text-[#7E8799]">
            {library.length}
          </span>
        </button>

        {categories.map((cat) => {
          const active = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`-mb-px px-3.5 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#2B5CE6] text-[#111318] dark:text-white'
                  : 'border-transparent text-[#5C6370] dark:text-[#9099AB] hover:text-[#111318] dark:hover:text-white'
              }`}
            >
              {cat.name}
              <span className="ml-1.5 font-mono text-xs tabular-nums text-[#7E8799]">
                {counts.get(cat.id) || 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Library Content */}
      {library.length === 0 ? (
        <div className="py-20 px-6 text-center max-w-md mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center mx-auto mb-4">
            <BookOpen className="w-6 h-6 text-[#5C6370] dark:text-[#9099AB]" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white mb-2">
            Your library is empty
          </h2>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] leading-relaxed mb-6">
            Browse the live MangaDex catalog to follow ongoing series, or open the Local Source to read built-in graphic novels and import your own CBZ archives.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onGoToBrowse('mangadex')}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-4 h-4" />
              Browse catalog
            </button>
            <button
              type="button"
              onClick={() => onGoToBrowse('local')}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium text-[#111318] dark:text-[#ECEEF2] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4" />
              Open local shelf
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#5C6370] dark:text-[#9099AB]">
          No saved series match your current filter.
        </div>
      ) : displayMode === 'list' ? (
        <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
          {filtered.map((entry) => {
            const catName = categories.find((c) => c.id === entry.categoryId)?.name || 'Library';
            return (
              <button
                key={entry.mangaId}
                type="button"
                onClick={() => onOpenManga(toMangaItem(entry))}
                className="w-full flex items-center gap-4 py-3 px-2 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="w-12 shrink-0">
                  <CoverImage src={entry.coverUrl} title={entry.title} className="rounded-lg" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-[#111318] dark:text-white truncate">
                    {entry.title}
                  </h3>
                  <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                    {entry.author}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    {catName}
                    {entry.lastChapterNumber ? (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Ch. {entry.lastChapterNumber}</span>
                      </>
                    ) : null}
                  </p>
                </div>
                {entry.unreadCount > 0 && (
                  <span className="font-mono text-xs font-medium text-[#2B5CE6] tabular-nums shrink-0 pr-2">
                    {entry.unreadCount} unread
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
          {filtered.map((entry) => (
            <button
              key={entry.mangaId}
              type="button"
              onClick={() => onOpenManga(toMangaItem(entry))}
              className="group text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2B5CE6] rounded-xl"
            >
              <div className="relative mb-2">
                <CoverImage
                  src={entry.coverUrl}
                  title={entry.title}
                  className="rounded-xl border border-black/8 dark:border-white/8 transition-transform duration-200 group-hover:-translate-y-0.5"
                />
                {entry.unreadCount > 0 && (
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-[#2B5CE6] text-white font-mono text-[11px] font-medium tabular-nums shadow-sm">
                    {entry.unreadCount}
                  </span>
                )}
                <div className="absolute inset-x-0 bottom-0 h-16 rounded-b-xl bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none" />
                <span className="absolute bottom-2 left-2.5 right-2.5 text-[11px] text-white/90 truncate font-mono tabular-nums">
                  {entry.lastChapterNumber ? `Ch. ${entry.lastChapterNumber}` : entry.sourceId === 'local' ? 'Local' : 'Saved'}
                </span>
              </div>
              <h3 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2] line-clamp-2 leading-snug group-hover:text-[#2B5CE6] transition-colors">
                {entry.title}
              </h3>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
