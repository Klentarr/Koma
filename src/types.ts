export type SourceId = 'mangadex' | 'local' | 'xkcd' | 'archive' | 'extension';
export type ReaderMode = 'webtoon' | 'ltr' | 'rtl';
export type FitMode = 'width' | 'height' | 'original';
export type ImageQuality = 'data' | 'data-saver';
export type ThemeMode = 'light' | 'dark';
export type NavTab = 'library' | 'updates' | 'downloads' | 'history' | 'browse' | 'settings';
export type LibraryDisplayMode = 'grid' | 'comfortable' | 'list';

export interface ExtensionBrowseEntry {
  title: string;
  url: string;
  subtitle?: string;
  imageUrl?: string;
  kind?: 'series' | 'chapter' | 'link';
  /** Direct readable image URLs parsed from RSS/Atom/OPDS feeds */
  directPages?: string[];
}

export interface ExtensionFeedLink {
  title: string;
  url: string;
  type: 'opds' | 'rss' | 'json';
}

export interface ExtensionBrowseResult {
  siteUrl: string;
  pageTitle: string;
  description: string;
  coverUrl?: string;
  reachable: boolean;
  blockedReason?: string;
  feedType: 'opds' | 'rss' | 'json' | 'html' | 'none';
  searchTemplate?: string;
  detectedFeeds?: ExtensionFeedLink[];
  /** Visual cards with cover images extracted from catalog pages or feeds */
  items?: ExtensionBrowseEntry[];
  /** Links that look like chapters, episodes, or issues */
  chapterLinks?: ExtensionBrowseEntry[];
  /** General readable links on the page */
  entries: ExtensionBrowseEntry[];
}

export interface ExtensionChapterPagesResult {
  siteUrl: string;
  title: string;
  pageUrls: string[];
  prevUrl?: string;
  nextUrl?: string;
  blockedReason?: string;
}

export interface DownloadedChapterMeta {
  key: string; // `${mangaId}__${chapterId}`
  mangaId: string;
  sourceId: SourceId;
  mangaTitle: string;
  mangaAuthor: string;
  mangaStatus: string;
  mangaDescription: string;
  mangaGenres: string[];
  coverUrl: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  volume: string;
  groupName: string;
  publishAt: string;
  pageCount: number;
  bytes: number;
  downloadedAtMs: number;
}

export interface ExtensionSourceEntry {
  id: string;
  name: string;
  lang: string;
  baseUrl: string;
  mirrors: string[];
}

export interface ExtensionItem {
  name: string;
  pkg: string;
  version: string;
  code: number;
  libVersion: string;
  lang: string;
  nsfw: boolean;
  contentWarning: number;
  apkUrl: string;
  iconUrl: string;
  sources: ExtensionSourceEntry[];
  repoUrl?: string;
  repoName?: string;
}

export interface ExtensionRepoResponse {
  name: string;
  shortName: string;
  website: string;
  signingKeyFingerprint: string;
  iconUrl: string;
  format: 'protobuf' | 'json';
  requestedUrl: string;
  resolvedUrl: string;
  totalCount: number;
  filteredNsfwCount: number;
  languages: string[];
  extensions: ExtensionItem[];
}

export interface SavedExtensionRepo {
  id: string;
  url: string;
  name: string;
  shortName: string;
  format: 'protobuf' | 'json' | 'unknown';
  resolvedUrl: string;
  extensionCount: number;
  website: string;
  signingKeyFingerprint: string;
  addedAtMs: number;
}

export interface MangaItem {
  id: string;
  sourceId: SourceId;
  title: string;
  description: string;
  coverUrl: string;
  author: string;
  status: string;
  year: number | null;
  genres: string[];
  updatedAt: string;
}

export interface MangaTag {
  id: string;
  name: string;
  group: string;
}

export interface ChapterItem {
  id: string;
  mangaId: string;
  volume: string;
  chapter: string;
  title: string;
  language: string;
  pages: number;
  publishAt: string;
  groupName: string;
  /** Present for local CBZ / sample chapters whose pages live client-side */
  localPageUrls?: string[];
  /** Optional public webpage/feed URL for lazily extracting extension chapter pages */
  sourceUrl?: string;
}

export interface CategoryRecord {
  id: string;
  name: string;
  sortOrder: number;
}

export interface LibraryRecord {
  mangaId: string;
  sourceId: SourceId;
  title: string;
  coverUrl: string;
  author: string;
  status: string;
  categoryId: string;
  description: string;
  genres: string[];
  lastChapterId: string;
  lastChapterNumber: string;
  lastChapterTitle: string;
  lastPage: number;
  totalPages: number;
  unreadCount: number;
  isFavorite: boolean;
  addedAtMs: number;
  lastReadAtMs: number;
  updatedAtMs: number;
}

export interface ChapterProgressRecord {
  chapterKey: string;
  mangaId: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  page: number;
  totalPages: number;
  completed: boolean;
  readAtMs: number;
}

export interface HistoryRecord {
  id: string;
  mangaId: string;
  sourceId: SourceId;
  mangaTitle: string;
  coverUrl: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  page: number;
  totalPages: number;
  readAtMs: number;
}

export interface UpdateFeedItem {
  mangaId: string;
  mangaTitle: string;
  coverUrl: string;
  sourceId: SourceId;
  chapter: ChapterItem;
}

export interface UserPreferences {
  theme: ThemeMode;
  defaultReaderMode: ReaderMode;
  fitMode: FitMode;
  imageQuality: ImageQuality;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  preferences: UserPreferences;
  categories: CategoryRecord[];
  library: LibraryRecord[];
  progress: ChapterProgressRecord[];
  history: HistoryRecord[];
}
