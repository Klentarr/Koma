import type { ChapterItem, MangaItem, MangaTag } from '../types';

export interface SearchOptions {
  title?: string;
  sort?: 'popular' | 'latest' | 'updated' | 'rating';
  status?: string;
  tagId?: string;
  limit?: number;
  offset?: number;
}

export async function fetchCatalogTags(): Promise<MangaTag[]> {
  const res = await fetch('/api/mangadex/tags');
  if (!res.ok) {
    throw new Error('Could not load genre tags.');
  }
  const data = (await res.json()) as { tags?: MangaTag[] };
  return Array.isArray(data.tags) ? data.tags : [];
}

export async function searchCatalog(
  options: SearchOptions = {}
): Promise<{ items: MangaItem[]; total: number }> {
  const params = new URLSearchParams();
  if (options.title?.trim()) params.set('title', options.title.trim());
  if (options.sort) params.set('sort', options.sort);
  if (options.status) params.set('status', options.status);
  if (options.tagId) params.set('tagId', options.tagId);
  params.set('limit', String(options.limit ?? 24));
  params.set('offset', String(options.offset ?? 0));

  const res = await fetch(`/api/mangadex/search?${params.toString()}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || 'Could not reach the manga catalog.');
  }
  const data = (await res.json()) as { items?: MangaItem[]; total?: number };
  return {
    items: Array.isArray(data.items) ? data.items : [],
    total: typeof data.total === 'number' ? data.total : 0,
  };
}

export async function fetchMangaDetails(id: string): Promise<MangaItem> {
  const res = await fetch(`/api/mangadex/manga/${encodeURIComponent(id)}`);
  if (!res.ok) {
    throw new Error('Could not load series details.');
  }
  const data = (await res.json()) as { item: MangaItem };
  return data.item;
}

export async function fetchMangaChapters(
  id: string,
  options: { lang?: string; order?: 'asc' | 'desc'; limit?: number; offset?: number } = {}
): Promise<{ chapters: ChapterItem[]; total: number }> {
  const params = new URLSearchParams();
  params.set('lang', options.lang || 'en');
  params.set('order', options.order || 'desc');
  params.set('limit', String(options.limit ?? 80));
  params.set('offset', String(options.offset ?? 0));

  const res = await fetch(`/api/mangadex/manga/${encodeURIComponent(id)}/feed?${params.toString()}`);
  if (!res.ok) {
    throw new Error('Could not load chapters for this series.');
  }
  const data = (await res.json()) as { chapters?: ChapterItem[]; total?: number };
  return {
    chapters: Array.isArray(data.chapters) ? data.chapters : [],
    total: typeof data.total === 'number' ? data.total : 0,
  };
}

export async function fetchChapterPages(
  chapterId: string
): Promise<{ data: string[]; dataSaver: string[] }> {
  const res = await fetch(`/api/mangadex/at-home/${encodeURIComponent(chapterId)}`);
  if (!res.ok) {
    throw new Error('Could not load pages for this chapter.');
  }
  const json = (await res.json()) as { data?: string[]; dataSaver?: string[] };
  return {
    data: Array.isArray(json.data) ? json.data : [],
    dataSaver: Array.isArray(json.dataSaver) ? json.dataSaver : [],
  };
}
