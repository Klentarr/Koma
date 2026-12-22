import type {
  ExtensionItem,
  ExtensionRepoResponse,
  SavedExtensionRepo,
} from '../types';

export const DEFAULT_EXTENSION_REPOS: SavedExtensionRepo[] = [
  {
    id: 'keiyoushi',
    url: 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb',
    name: 'Keiyoushi',
    shortName: 'KEI',
    format: 'protobuf',
    resolvedUrl: 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb',
    extensionCount: 0,
    website: 'https://keiyoushi.github.io',
    signingKeyFingerprint: '',
    addedAtMs: 1,
  },
  {
    id: 'tachiyomi-legacy',
    url: 'https://raw.githubusercontent.com/tachiyomiorg/extensions/repo/repo.json',
    name: 'Tachiyomi Official',
    shortName: 'TCH',
    format: 'json',
    resolvedUrl: 'https://raw.githubusercontent.com/tachiyomiorg/extensions/repo/index.min.json',
    extensionCount: 0,
    website: '',
    signingKeyFingerprint: '',
    addedAtMs: 2,
  },
];

const REPOS_KEY = 'koma:extensionRepos:v1';
const INSTALLED_KEY = 'koma:installedExtensions:v1';

export function loadSavedRepos(): SavedExtensionRepo[] {
  try {
    const raw = window.localStorage.getItem(REPOS_KEY);
    if (!raw) return DEFAULT_EXTENSION_REPOS;
    const parsed = JSON.parse(raw) as SavedExtensionRepo[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_EXTENSION_REPOS;
    return parsed;
  } catch {
    return DEFAULT_EXTENSION_REPOS;
  }
}

export function saveReposToStorage(repos: SavedExtensionRepo[]): void {
  try {
    window.localStorage.setItem(REPOS_KEY, JSON.stringify(repos));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadInstalledExtensions(): ExtensionItem[] {
  try {
    const raw = window.localStorage.getItem(INSTALLED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ExtensionItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveInstalledExtensions(exts: ExtensionItem[]): void {
  try {
    window.localStorage.setItem(INSTALLED_KEY, JSON.stringify(exts));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchExtensionRepo(url: string): Promise<ExtensionRepoResponse> {
  const res = await fetch('/api/extensions/fetch-repo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const json = (await res.json().catch(() => null)) as
    | (ExtensionRepoResponse & { error?: string })
    | null;
  if (!res.ok || !json || !Array.isArray(json.extensions)) {
    throw new Error(json?.error || 'Could not load extension repository.');
  }
  return json;
}

/**
 * Matches known repository extensions that have built-in web-native readers inside Koma.
 */
export function resolveNativeSourceId(ext: ExtensionItem): 'mangadex' | 'xkcd' | 'archive' | null {
  const pkg = ext.pkg.toLowerCase();
  const name = ext.name.toLowerCase();
  const baseUrl = (ext.sources[0]?.baseUrl || '').toLowerCase();
  if (pkg.includes('.mangadex') || name === 'mangadex') return 'mangadex';
  if (pkg.includes('.xkcd') || name === 'xkcd') return 'xkcd';
  if (pkg.includes('archive') || baseUrl.includes('archive.org')) return 'archive';
  return null;
}

export async function browseExtensionSite(
  url: string
): Promise<import('../types').ExtensionBrowseResult> {
  const res = await fetch('/api/extensions/browse-site', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const json = (await res.json().catch(() => null)) as
    | (import('../types').ExtensionBrowseResult & { error?: string })
    | null;
  if (!res.ok || !json) {
    throw new Error(json?.error || 'Could not reach this source website.');
  }
  return json;
}

export async function readExtensionChapter(
  url: string
): Promise<import('../types').ExtensionChapterPagesResult> {
  const res = await fetch('/api/extensions/read-chapter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const json = (await res.json().catch(() => null)) as
    | (import('../types').ExtensionChapterPagesResult & { error?: string })
    | null;
  if (!res.ok || !json) {
    throw new Error(json?.error || 'Could not load chapter pages.');
  }
  return json;
}
