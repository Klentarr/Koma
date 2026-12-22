import type { ChapterItem, MangaItem } from '../types';

export interface XkcdComic {
  num: number;
  title: string;
  alt: string;
  img: string;
  year: string;
  month: string;
  day: string;
}

export const XKCD_MANGA_ITEM: MangaItem = {
  id: 'xkcd-series',
  sourceId: 'xkcd',
  title: 'xkcd',
  description:
    'A webcomic of romance, sarcasm, math, and language by Randall Munroe. Powered live by the public xkcd JSON API.',
  coverUrl: '',
  author: 'Randall Munroe',
  status: 'ongoing',
  year: 2005,
  genres: ['Comedy', 'Sci-Fi', 'Slice of Life'],
  updatedAt: new Date().toISOString(),
};

export async function fetchLatestXkcdBatch(count = 20): Promise<{
  latestNum: number;
  comics: XkcdComic[];
}> {
  const latestRes = await fetch('/api/xkcd/latest');
  if (!latestRes.ok) throw new Error('Unable to reach xkcd.');
  const latest = (await latestRes.json()) as XkcdComic;
  const nums: number[] = [];
  for (let i = 1; i < count && latest.num - i > 0; i++) {
    nums.push(latest.num - i);
  }
  const rest = await Promise.all(
    nums.map(async (n) => {
      try {
        const r = await fetch(`/api/xkcd/${n}`);
        if (!r.ok) return null;
        return (await r.json()) as XkcdComic;
      } catch {
        return null;
      }
    })
  );
  const comics = [latest, ...rest.filter((c): c is XkcdComic => c !== null)];
  return { latestNum: latest.num, comics };
}

export function xkcdToChapter(comic: XkcdComic): ChapterItem {
  const publishAt = `${comic.year}-${comic.month.padStart(2, '0')}-${comic.day.padStart(2, '0')}T00:00:00Z`;
  return {
    id: `xkcd-${comic.num}`,
    mangaId: XKCD_MANGA_ITEM.id,
    volume: '',
    chapter: String(comic.num),
    title: comic.title,
    language: 'en',
    pages: 1,
    publishAt,
    groupName: 'xkcd.com',
    localPageUrls: comic.img ? [comic.img] : [],
  };
}
