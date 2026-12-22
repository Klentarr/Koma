import { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Download,
  FileArchive,
  Play,
  Trash2,
} from 'lucide-react';
import type {
  ChapterItem,
  ChapterProgressRecord,
  DownloadedChapterMeta,
  MangaItem,
} from '../types';
import {
  exportDownloadedChapterAsCbz,
  formatBytes,
} from '../services/offlineStore';
import { sanitizeFirestoreId } from '../services/firebase';
import { CoverImage } from './CoverImage';

interface DownloadsViewProps {
  downloads: DownloadedChapterMeta[];
  progressMap: Map<string, ChapterProgressRecord>;
  activeDownloadMap: Map<string, { done: number; total: number; title: string }>;
  onOpenOfflineChapter: (manga: MangaItem, chapter: ChapterItem, allChaptersAsc: ChapterItem[]) => void;
  onOpenManga: (manga: MangaItem) => void;
  onDeleteChapter: (mangaId: string, chapterId: string) => void;
  onDeleteSeries: (mangaId: string) => void;
  onGoToBrowse: () => void;
}

function metaToManga(meta: DownloadedChapterMeta): MangaItem {
  return {
    id: meta.mangaId,
    sourceId: meta.sourceId,
    title: meta.mangaTitle,
    description: meta.mangaDescription,
    coverUrl: meta.coverUrl,
    author: meta.mangaAuthor,
    status: meta.mangaStatus,
    year: null,
    genres: meta.mangaGenres,
    updatedAt: '',
  };
}

function metaToChapter(meta: DownloadedChapterMeta): ChapterItem {
  return {
    id: meta.chapterId,
    mangaId: meta.mangaId,
    volume: meta.volume,
    chapter: meta.chapterNumber,
    title: meta.chapterTitle,
    language: 'en',
    pages: meta.pageCount,
    publishAt: meta.publishAt,
    groupName: meta.groupName || 'Offline Copy',
  };
}

export function DownloadsView({
  downloads,
  progressMap,
  activeDownloadMap,
  onOpenOfflineChapter,
  onOpenManga,
  onDeleteChapter,
  onDeleteSeries,
  onGoToBrowse,
}: DownloadsViewProps) {
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState('');

  const totalBytes = useMemo(
    () => downloads.reduce((sum, d) => sum + (d.bytes || 0), 0),
    [downloads]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, DownloadedChapterMeta[]>();
    for (const d of downloads) {
      const list = map.get(d.mangaId) || [];
      list.push(d);
      map.set(d.mangaId, list);
    }
    return Array.from(map.values()).map((items) => {
      const sorted = [...items].sort((a, b) => {
        const na = Number.parseFloat(a.chapterNumber);
        const nb = Number.parseFloat(b.chapterNumber);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        return a.chapterNumber.localeCompare(b.chapterNumber, undefined, { numeric: true });
      });
      const seriesBytes = sorted.reduce((sum, c) => sum + (c.bytes || 0), 0);
      return { head: sorted[0], chapters: sorted, bytes: seriesBytes };
    });
  }, [downloads]);

  const handleExport = async (meta: DownloadedChapterMeta) => {
    setExportingKey(meta.key);
    setExportNotice('');
    try {
      await exportDownloadedChapterAsCbz(meta.mangaId, meta.chapterId);
      setExportNotice(`Exported "${meta.mangaTitle} - Ch. ${meta.chapterNumber}.cbz".`);
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Could not export CBZ.');
    } finally {
      setExportingKey(null);
    }
  };

  const activeList = Array.from(activeDownloadMap.entries());

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318] dark:text-white">
            Downloads
          </h1>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1 font-mono tabular-nums">
            {downloads.length} {downloads.length === 1 ? 'chapter' : 'chapters'} saved offline
            <span className="mx-1.5" aria-hidden="true">·</span>
            {formatBytes(totalBytes)}
          </p>
        </div>
      </div>

      {exportNotice && (
        <div className="px-4 py-3 rounded-xl bg-[#2B5CE6]/10 text-[#1E40AF] dark:text-[#93B4FF] text-sm">
          {exportNotice}
        </div>
      )}

      {/* Active Downloads Queue */}
      {activeList.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-4 sm:p-5 space-y-3">
          <h2 className="text-xs font-semibold text-[#5C6370] dark:text-[#9099AB]">
            Downloading ({activeList.length})
          </h2>
          {activeList.map(([key, item]) => {
            const pct = item.total > 0 ? Math.round((item.done / item.total) * 100) : 0;
            return (
              <div key={key} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium truncate">{item.title}</span>
                  <span className="font-mono text-xs tabular-nums text-[#5C6370] dark:text-[#9099AB] shrink-0">
                    {item.done}/{item.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-[#2B5CE6] transition-all duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Downloaded Series List */}
      {downloads.length === 0 && activeList.length === 0 ? (
        <div className="py-20 text-center max-w-md mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] flex items-center justify-center mx-auto mb-4">
            <Download className="w-6 h-6 text-[#5C6370] dark:text-[#9099AB]" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white mb-2">
            No offline chapters yet
          </h2>
          <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mb-6 leading-relaxed">
            Open any manga from MangaDex, Internet Archive, xkcd, or an extension and click download next to a chapter to read offline anytime or export as a CBZ file.
          </p>
          <button
            type="button"
            onClick={onGoToBrowse}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
          >
            <Compass className="w-4 h-4" />
            Browse catalog
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(({ head, chapters, bytes }) => {
            const manga = metaToManga(head);
            const allChaptersAsc = chapters.map(metaToChapter);
            return (
              <section
                key={head.mangaId}
                className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 overflow-hidden"
              >
                <div className="flex items-center gap-4 p-4 border-b border-black/6 dark:border-white/6">
                  <button
                    type="button"
                    onClick={() => onOpenManga(manga)}
                    className="w-14 shrink-0 cursor-pointer"
                  >
                    <CoverImage src={head.coverUrl} title={head.mangaTitle} className="rounded-lg" />
                  </button>
                  <div className="flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenManga(manga)}
                      className="font-display text-base font-semibold text-[#111318] dark:text-white hover:text-[#2B5CE6] truncate block text-left w-full cursor-pointer"
                    >
                      {head.mangaTitle}
                    </button>
                    <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 font-mono tabular-nums">
                      {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} · {formatBytes(bytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteSeries(head.mangaId)}
                    title="Delete all downloaded chapters"
                    aria-label={`Delete all offline chapters for ${head.mangaTitle}`}
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-[#7E8799] hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="divide-y divide-black/6 dark:divide-white/6">
                  {chapters.map((chMeta, idx) => {
                    const chObj = allChaptersAsc[idx];
                    const isRead = Boolean(
                      progressMap.get(
                        `${sanitizeFirestoreId(chMeta.mangaId)}__${sanitizeFirestoreId(chMeta.chapterId)}`
                      )?.completed
                    );
                    return (
                      <div
                        key={chMeta.key}
                        className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenOfflineChapter(manga, chObj, allChaptersAsc)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div
                            className={`text-sm font-medium truncate flex items-center gap-2 ${
                              isRead
                                ? 'text-[#7E8799] dark:text-[#667085]'
                                : 'text-[#111318] dark:text-[#ECEEF2]'
                            }`}
                          >
                            <span className="font-mono tabular-nums shrink-0">Ch. {chMeta.chapterNumber}</span>
                            {chMeta.chapterTitle ? (
                              <span className="truncate">{chMeta.chapterTitle}</span>
                            ) : null}
                            {isRead && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2B5CE6] dark:text-[#7DA2FF] shrink-0">
                                <Check className="w-3 h-3" />
                                Read
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#6B7280] dark:text-[#8690A2] font-mono tabular-nums mt-0.5">
                            {chMeta.pageCount} pages · {formatBytes(chMeta.bytes)}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenOfflineChapter(manga, chObj, allChaptersAsc)}
                            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/20 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Read
                          </button>
                          <button
                            type="button"
                            disabled={exportingKey === chMeta.key}
                            onClick={() => handleExport(chMeta)}
                            title="Export as CBZ file"
                            aria-label={`Export chapter ${chMeta.chapterNumber} as CBZ`}
                            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[#5C6370] dark:text-[#9AA2B2] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
                          >
                            <FileArchive className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteChapter(chMeta.mangaId, chMeta.chapterId)}
                            aria-label={`Delete chapter ${chMeta.chapterNumber}`}
                            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
