import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ExtensionItem, SavedExtensionRepo } from '../types';
import {
  fetchExtensionRepo,
  resolveNativeSourceId,
} from '../services/extensions';

interface ExtensionsPanelProps {
  repos: SavedExtensionRepo[];
  installedExtensions: ExtensionItem[];
  onAddRepo: (repo: SavedExtensionRepo) => void;
  onUpdateRepo: (repo: SavedExtensionRepo) => void;
  onRemoveRepo: (id: string) => void;
  onToggleInstall: (ext: ExtensionItem) => void;
  onOpenExtension: (ext: ExtensionItem) => void;
}

const DISPLAY_LIMIT_STEP = 60;

export function ExtensionsPanel({
  repos,
  installedExtensions,
  onAddRepo,
  onUpdateRepo,
  onRemoveRepo,
  onToggleInstall,
  onOpenExtension,
}: ExtensionsPanelProps) {
  const [repoUrlInput, setRepoUrlInput] = useState('');
  const [addingRepo, setAddingRepo] = useState(false);
  const [addError, setAddError] = useState('');
  const [showRepoDrawer, setShowRepoDrawer] = useState(false);

  const [selectedRepoId, setSelectedRepoId] = useState<string>('all');
  const [selectedLang, setSelectedLang] = useState<string>('en');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(DISPLAY_LIMIT_STEP);

  const [repoExtensions, setRepoExtensions] = useState<Map<string, ExtensionItem[]>>(new Map());
  const [repoErrors, setRepoErrors] = useState<Map<string, string>>(new Map());
  const [loadingRepos, setLoadingRepos] = useState<Set<string>>(new Set());
  const [filteredNsfwByRepo, setFilteredNsfwByRepo] = useState<Map<string, number>>(new Map());
  const filteredNsfwTotal = useMemo(
    () => Array.from(filteredNsfwByRepo.values()).reduce((sum, n) => sum + n, 0),
    [filteredNsfwByRepo]
  );

  const installedPkgSet = useMemo(
    () => new Set(installedExtensions.map((e) => e.pkg)),
    [installedExtensions]
  );

  const syncRepo = useCallback(
    async (repo: SavedExtensionRepo) => {
      setLoadingRepos((prev) => new Set(prev).add(repo.id));
      setRepoErrors((prev) => {
        const next = new Map(prev);
        next.delete(repo.id);
        return next;
      });
      try {
        const data = await fetchExtensionRepo(repo.url);
        const enriched = data.extensions.map((ext) => ({
          ...ext,
          repoUrl: data.requestedUrl,
          repoName: data.name,
        }));
        setRepoExtensions((prev) => {
          const next = new Map(prev);
          next.set(repo.id, enriched);
          return next;
        });
        setFilteredNsfwByRepo((prev) => {
          const next = new Map(prev);
          next.set(repo.id, data.filteredNsfwCount || 0);
          return next;
        });
        if (
          data.name !== repo.name ||
          data.totalCount !== repo.extensionCount ||
          data.resolvedUrl !== repo.resolvedUrl ||
          data.format !== repo.format
        ) {
          onUpdateRepo({
            ...repo,
            name: data.name,
            shortName: data.shortName,
            format: data.format,
            resolvedUrl: data.resolvedUrl,
            extensionCount: data.totalCount,
            website: data.website,
            signingKeyFingerprint: data.signingKeyFingerprint,
          });
        }
      } catch (err) {
        setRepoErrors((prev) => {
          const next = new Map(prev);
          next.set(repo.id, err instanceof Error ? err.message : 'Unable to fetch repo.');
          return next;
        });
      } finally {
        setLoadingRepos((prev) => {
          const next = new Set(prev);
          next.delete(repo.id);
          return next;
        });
      }
    },
    [onUpdateRepo]
  );

  // Auto-load configured repos once on mount
  useEffect(() => {
    for (const repo of repos) {
      if (!repoExtensions.has(repo.id) && !loadingRepos.has(repo.id) && !repoErrors.has(repo.id)) {
        syncRepo(repo);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos.length]);

  const handleAddRepoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoUrlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://')) {
      setAddError('Repository URL must begin with https://');
      return;
    }
    if (repos.some((r) => r.url === trimmed)) {
      setAddError('That repository URL is already added.');
      return;
    }
    setAddingRepo(true);
    setAddError('');
    try {
      const data = await fetchExtensionRepo(trimmed);
      const id = `repo-${Date.now().toString(36)}`;
      const newRepo: SavedExtensionRepo = {
        id,
        url: trimmed,
        name: data.name,
        shortName: data.shortName,
        format: data.format,
        resolvedUrl: data.resolvedUrl,
        extensionCount: data.totalCount,
        website: data.website,
        signingKeyFingerprint: data.signingKeyFingerprint,
        addedAtMs: Date.now(),
      };
      onAddRepo(newRepo);
      const enriched = data.extensions.map((ext) => ({
        ...ext,
        repoUrl: data.requestedUrl,
        repoName: data.name,
      }));
      setRepoExtensions((prev) => {
        const next = new Map(prev);
        next.set(id, enriched);
        return next;
      });
      setRepoUrlInput('');
      setFilteredNsfwByRepo((prev) => {
        const next = new Map(prev);
        next.set(id, data.filteredNsfwCount || 0);
        return next;
      });
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to parse repository URL.');
    } finally {
      setAddingRepo(false);
    }
  };

  const allLoadedExtensions = useMemo(() => {
    const out: ExtensionItem[] = [];
    const seen = new Set<string>();
    const targetIds = selectedRepoId === 'all' ? repos.map((r) => r.id) : [selectedRepoId];
    for (const id of targetIds) {
      const list = repoExtensions.get(id) || [];
      for (const ext of list) {
        const key = `${ext.pkg}__${ext.repoUrl || id}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(ext);
        }
      }
    }
    return out;
  }, [repos, repoExtensions, selectedRepoId]);

  const availableLanguages = useMemo(() => {
    const set = new Set<string>();
    for (const ext of allLoadedExtensions) {
      set.add(ext.lang || 'all');
    }
    return Array.from(set).sort((a, b) => {
      if (a === 'all') return -1;
      if (b === 'all') return 1;
      if (a === 'en') return -1;
      if (b === 'en') return 1;
      return a.localeCompare(b);
    });
  }, [allLoadedExtensions]);

  const filteredExtensions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allLoadedExtensions
      .filter((ext) => {
        if (selectedLang !== 'any' && ext.lang !== selectedLang && ext.lang !== 'all') {
          return false;
        }
        if (q) {
          return (
            ext.name.toLowerCase().includes(q) ||
            ext.pkg.toLowerCase().includes(q) ||
            ext.sources.some(
              (s) =>
                s.name.toLowerCase().includes(q) || s.baseUrl.toLowerCase().includes(q)
            )
          );
        }
        return true;
      })
      .sort((a, b) => {
        const aNative = resolveNativeSourceId(a) ? 0 : 1;
        const bNative = resolveNativeSourceId(b) ? 0 : 1;
        if (aNative !== bNative) return aNative - bNative;
        const aInst = installedPkgSet.has(a.pkg) ? 0 : 1;
        const bInst = installedPkgSet.has(b.pkg) ? 0 : 1;
        if (aInst !== bInst) return aInst - bInst;
        return a.name.localeCompare(b.name);
      });
  }, [allLoadedExtensions, selectedLang, searchQuery, installedPkgSet]);

  const isAnyLoading = loadingRepos.size > 0;
  const visibleExtensions = filteredExtensions.slice(0, visibleCount);

  return (
    <div className="space-y-6">
      {/* Add Repo Form / Summary Header */}
      <div className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111318] dark:text-white">
              Extension repositories
            </h2>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 leading-relaxed">
              Click <strong>Open</strong> on any extension to browse covers, search, read chapters, and save pages offline right inside Koma. Supports Tachiyomi JSON, Mihon/Keiyoushi Protobuf, OPDS, and RSS feeds.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => repos.forEach((r) => syncRepo(r))}
              disabled={isAnyLoading}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-medium bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isAnyLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowRepoDrawer((v) => !v)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-medium bg-[#2B5CE6] hover:bg-[#2149BD] text-white cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showRepoDrawer ? 'Hide repos' : 'Manage repos'}
            </button>
          </div>
        </div>

        {/* Configured Repos Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#4A5160] dark:text-[#A4ACBC]">
          {repos.map((repo) => {
            const count = repoExtensions.get(repo.id)?.length ?? repo.extensionCount;
            const err = repoErrors.get(repo.id);
            const busy = loadingRepos.has(repo.id);
            return (
              <div key={repo.id} className="inline-flex items-center gap-1.5">
                <span className="font-semibold text-[#111318] dark:text-white">{repo.name}</span>
                <span className="font-mono tabular-nums text-[#6B7280] dark:text-[#8690A2]">
                  {busy
                    ? 'loading...'
                    : err
                      ? 'failed'
                      : `${count} (${repo.format === 'protobuf' ? 'index.pb' : 'json'})`}
                </span>
              </div>
            );
          })}
          {filteredNsfwTotal > 0 && (
            <span className="text-[#7E8799]">
              · Safe catalog filter active
            </span>
          )}
        </div>

        {showRepoDrawer && (
          <div className="mt-4 pt-4 border-t border-black/8 dark:border-white/8 space-y-4">
            <form onSubmit={handleAddRepoSubmit} className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={repoUrlInput}
                onChange={(e) => setRepoUrlInput(e.target.value)}
                placeholder="https://raw.githubusercontent.com/.../index.pb or repo.json"
                className="h-10 flex-1 px-3.5 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#0D0F13] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
              />
              <button
                type="submit"
                disabled={addingRepo || !repoUrlInput.trim()}
                className="h-10 px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-50 text-white text-sm font-medium whitespace-nowrap cursor-pointer"
              >
                {addingRepo ? 'Adding...' : 'Add repository'}
              </button>
            </form>
            {addError && (
              <p className="text-xs text-red-600 dark:text-red-400">{addError}</p>
            )}

            <div className="divide-y divide-black/6 dark:divide-white/6">
              {repos.map((repo) => (
                <div
                  key={repo.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#111318] dark:text-white truncate">
                      {repo.name}
                      {repo.shortName ? (
                        <span className="ml-2 font-mono text-xs text-[#7E8799]">
                          {repo.shortName}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs font-mono text-[#6B7280] dark:text-[#8690A2] truncate">
                      {repo.url}
                    </div>
                    {repo.resolvedUrl && repo.resolvedUrl !== repo.url && (
                      <div className="text-[11px] text-[#7E8799] truncate">
                        Resolved to {repo.resolvedUrl}
                      </div>
                    )}
                    {repoErrors.get(repo.id) && (
                      <div className="text-xs text-red-600 dark:text-red-400 mt-0.5">
                        {repoErrors.get(repo.id)}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveRepo(repo.id)}
                    aria-label={`Remove ${repo.name}`}
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7E8799] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setVisibleCount(DISPLAY_LIMIT_STEP);
            }}
            placeholder="Search extensions or source URLs..."
            className="h-10 w-full pl-10 pr-9 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="p-1.5 text-[#7E8799] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <select
          aria-label="Filter repository"
          value={selectedRepoId}
          onChange={(e) => {
            setSelectedRepoId(e.target.value);
            setVisibleCount(DISPLAY_LIMIT_STEP);
          }}
          className="h-10 px-3 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
        >
          <option value="all">All repos</option>
          {repos.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter language"
          value={selectedLang}
          onChange={(e) => {
            setSelectedLang(e.target.value);
            setVisibleCount(DISPLAY_LIMIT_STEP);
          }}
          className="h-10 px-3 rounded-xl text-sm bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
        >
          <option value="any">All languages</option>
          {availableLanguages.map((lang) => (
            <option key={lang} value={lang}>
              {lang === 'all' ? 'Multi (all)' : lang.toUpperCase()}
            </option>
          ))}
        </select>
      </div>

      {/* Results Count */}
      <div className="text-xs text-[#5C6370] dark:text-[#9099AB] font-mono tabular-nums">
        {isAnyLoading && filteredExtensions.length === 0
          ? 'Fetching extension indexes...'
          : `${filteredExtensions.length} extensions available`}
      </div>

      {/* Extension List */}
      {isAnyLoading && filteredExtensions.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-16 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : filteredExtensions.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#5C6370] dark:text-[#9099AB]">
          No extensions matched your current filter.
        </div>
      ) : (
        <>
          <div className="divide-y divide-black/6 dark:divide-white/6 border-y border-black/6 dark:border-white/6">
            {visibleExtensions.map((ext) => {
              const installed = installedPkgSet.has(ext.pkg);
              const nativeSource = resolveNativeSourceId(ext);
              const primaryUrl = ext.sources[0]?.baseUrl || '';
              return (
                <div
                  key={`${ext.pkg}-${ext.repoUrl || ''}`}
                  className="flex items-center gap-3.5 py-3 px-2 hover:bg-black/[0.025] dark:hover:bg-white/[0.025] transition-colors"
                >
                  <ExtensionIcon iconUrl={ext.iconUrl} name={ext.name} />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[#111318] dark:text-white truncate">
                        {ext.name}
                      </span>
                    </div>
                    <div className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 truncate">
                      <span>{ext.lang.toUpperCase()}</span>
                      {ext.version ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">v{ext.version}</span>
                        </>
                      ) : null}
                      {ext.repoName ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{ext.repoName}</span>
                        </>
                      ) : null}
                      {nativeSource ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="text-[#2B5CE6] dark:text-[#7DA2FF] font-medium">
                            Built-in web reader
                          </span>
                        </>
                      ) : primaryUrl ? (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono">{primaryUrl.replace(/^https?:\/\//, '')}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {primaryUrl && primaryUrl.startsWith('https://') && (
                      <a
                        href={primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Visit ${ext.name}`}
                        aria-label={`Visit ${ext.name} website`}
                        className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#5C6370] dark:text-[#9AA2B2] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenExtension(ext)}
                      className={`h-9 min-w-[66px] px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                        nativeSource
                          ? 'bg-[#2B5CE6] hover:bg-[#2149BD] text-white'
                          : 'bg-[#2B5CE6]/12 hover:bg-[#2B5CE6]/22 text-[#2B5CE6] dark:text-[#7DA2FF]'
                      }`}
                    >
                      Open
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleInstall(ext)}
                      className={`h-9 min-w-[74px] inline-flex items-center justify-center gap-1 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        installed
                          ? 'bg-black/[0.06] dark:bg-white/[0.08] text-[#111318] dark:text-white'
                          : 'bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-[#393F4C] dark:text-[#CBD1DC]'
                      }`}
                    >
                      {installed && <Check className="w-3.5 h-3.5" />}
                      {installed ? 'Saved' : 'Add'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {visibleCount < filteredExtensions.length && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + DISPLAY_LIMIT_STEP)}
                className="min-h-[42px] px-5 rounded-xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                Show more ({filteredExtensions.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ExtensionIcon({ iconUrl, name }: { iconUrl: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!iconUrl || failed) {
    return (
      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#DCE2EE] to-[#C8D1E2] dark:from-[#202635] dark:to-[#171B26] flex items-center justify-center text-sm font-display font-bold text-[#2A303B] dark:text-[#CBD1DC] shrink-0">
        {name.slice(0, 1).toUpperCase() || '?'}
      </div>
    );
  }
  return (
    <img
      src={iconUrl}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-10 h-10 rounded-xl object-cover bg-black/[0.04] dark:bg-white/[0.06] shrink-0"
    />
  );
}
