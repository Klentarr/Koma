import type {
  CategoryRecord,
  ChapterProgressRecord,
  HistoryRecord,
  LibraryRecord,
  UserPreferences,
} from '../types';

export const DEFAULT_CATEGORIES: CategoryRecord[] = [
  { id: 'reading', name: 'Reading', sortOrder: 0 },
  { id: 'plan-to-read', name: 'Plan to Read', sortOrder: 1 },
  { id: 'completed', name: 'Completed', sortOrder: 2 },
  { id: 'favorites', name: 'Favorites', sortOrder: 3 },
];

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  defaultReaderMode: 'webtoon',
  fitMode: 'width',
  imageQuality: 'data',
};

const KEYS = {
  prefs: 'koma:prefs:v1',
  categories: 'koma:categories:v1',
  library: 'koma:library:v1',
  progress: 'koma:progress:v1',
  history: 'koma:history:v1',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export function loadLocalState(): {
  preferences: UserPreferences;
  categories: CategoryRecord[];
  library: LibraryRecord[];
  progress: ChapterProgressRecord[];
  history: HistoryRecord[];
} {
  const storedPrefs = readJson<Partial<UserPreferences>>(KEYS.prefs, {});
  const preferences: UserPreferences = {
    theme: storedPrefs.theme === 'light' || storedPrefs.theme === 'dark' ? storedPrefs.theme : DEFAULT_PREFERENCES.theme,
    defaultReaderMode:
      storedPrefs.defaultReaderMode === 'webtoon' ||
      storedPrefs.defaultReaderMode === 'ltr' ||
      storedPrefs.defaultReaderMode === 'rtl'
        ? storedPrefs.defaultReaderMode
        : DEFAULT_PREFERENCES.defaultReaderMode,
    fitMode:
      storedPrefs.fitMode === 'width' ||
      storedPrefs.fitMode === 'height' ||
      storedPrefs.fitMode === 'original'
        ? storedPrefs.fitMode
        : DEFAULT_PREFERENCES.fitMode,
    imageQuality:
      storedPrefs.imageQuality === 'data' || storedPrefs.imageQuality === 'data-saver'
        ? storedPrefs.imageQuality
        : DEFAULT_PREFERENCES.imageQuality,
  };

  const categories = readJson<CategoryRecord[]>(KEYS.categories, DEFAULT_CATEGORIES);
  const library = readJson<LibraryRecord[]>(KEYS.library, []);
  const progress = readJson<ChapterProgressRecord[]>(KEYS.progress, []);
  const history = readJson<HistoryRecord[]>(KEYS.history, []);

  return {
    preferences,
    categories: categories.length > 0 ? categories : DEFAULT_CATEGORIES,
    library,
    progress,
    history,
  };
}

export function saveLocalPreferences(prefs: UserPreferences): void {
  writeJson(KEYS.prefs, prefs);
}

export function saveLocalCategories(categories: CategoryRecord[]): void {
  writeJson(KEYS.categories, categories);
}

export function saveLocalLibrary(library: LibraryRecord[]): void {
  const sanitized = library.map((item) => ({
    ...item,
    coverUrl: item.coverUrl.startsWith('blob:') ? '' : item.coverUrl,
  }));
  writeJson(KEYS.library, sanitized);
}

export function saveLocalProgress(progress: ChapterProgressRecord[]): void {
  writeJson(KEYS.progress, progress);
}

export function saveLocalHistory(history: HistoryRecord[]): void {
  const sanitized = history.slice(0, 150).map((item) => ({
    ...item,
    coverUrl: item.coverUrl.startsWith('blob:') ? '' : item.coverUrl,
  }));
  writeJson(KEYS.history, sanitized);
}
