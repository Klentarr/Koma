import type { ChapterItem, MangaItem } from '../types';

export interface ArchiveSearchResult {
  items: MangaItem[];
  total: number;
}

export async function searchArchiveComics(
  query = '',
  page = 1
): Promise<ArchiveSearchResult> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('page', String(page));
  const res = await fetch(`/api/archive/search?${params.toString()}`);
  if (!res.ok) {
    throw new Error('Unable to reach Internet Archive Comics.');
  }
  const data = (await res.json()) as { items?: MangaItem[]; total?: number };
  return {
    items: Array.isArray(data.items) ? data.items : [],
    total: typeof data.total === 'number' ? data.total : 0,
  };
}

export async function fetchArchiveItemChapter(mangaId: string): Promise<ChapterItem[]> {
  const res = await fetch(`/api/archive/item/${encodeURIComponent(mangaId)}`);
  if (!res.ok) {
    throw new Error('Could not load pages for this volume.');
  }
  const data = (await res.json()) as { chapter?: ChapterItem };
  return data.chapter ? [data.chapter] : [];
}
