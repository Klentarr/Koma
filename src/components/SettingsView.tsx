import { useRef, useState } from 'react';
import {
  Download,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  BackupPayload,
  CategoryRecord,
  UserPreferences,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  user: User | null;
  authLoading: boolean;
  preferences: UserPreferences;
  categories: CategoryRecord[];
  onSignIn: () => void;
  onSignOut: () => void;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onAddCategory: (name: string) => void;
  onRenameCategory: (id: string, name: string) => void;
  onDeleteCategory: (id: string) => void;
  onExportBackup: () => void;
  onImportBackup: (payload: BackupPayload) => void;
}

export function SettingsView({
  user,
  authLoading,
  preferences,
  categories,
  onSignIn,
  onSignOut,
  onUpdatePrefs,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onExportBackup,
  onImportBackup,
}: SettingsViewProps) {
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [backupNotice, setBackupNotice] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    onAddCategory(trimmed);
    setNewCategoryName('');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.library)) {
        throw new Error('Invalid Koma backup file.');
      }
      onImportBackup(parsed);
      setBackupNotice(`Restored ${parsed.library.length} library entries from backup.`);
    } catch (err) {
      setBackupNotice(err instanceof Error ? err.message : 'Could not parse backup file.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-12 space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318] dark:text-white">
          Settings
        </h1>
        <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mt-1">
          Sync, reading defaults, library shelves, and backups
        </p>
      </div>

      {/* Android & Mobile App Install */}
      <PWAInstallButton variant="settings" />

      {/* Account & Cloud Sync */}
      <section className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-5 sm:p-6">
        <h2 className="font-display text-base font-semibold text-[#111318] dark:text-white mb-1">
          Account and sync
        </h2>
        <p className="text-sm text-[#5C6370] dark:text-[#9099AB] mb-5">
          {user
            ? `Signed in as ${user.email || user.displayName}. Your library, categories, progress, and reading history sync to the cloud.`
            : 'Sign in with Google to sync your library, categories, bookmarks, and reading history across devices. While signed out, everything stays in this browser.'}
        </p>

        {user ? (
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111318] dark:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        ) : (
          <button
            type="button"
            disabled={authLoading}
            onClick={onSignIn}
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google
          </button>
        )}
      </section>

      {/* Appearance & Reader Defaults */}
      <section className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 divide-y divide-black/6 dark:divide-white/6">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111318] dark:text-white">Theme</h2>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5">
              Choose light paper or dark slate interface
            </p>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => onUpdatePrefs({ theme: 'light' })}
              className={`h-8 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                preferences.theme === 'light'
                  ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                  : 'text-[#5C6370] dark:text-[#9099AB]'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ theme: 'dark' })}
              className={`h-8 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                preferences.theme === 'dark'
                  ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                  : 'text-[#5C6370] dark:text-[#9099AB]'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111318] dark:text-white">
              Default reading mode
            </h2>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5">
              Vertical strip for webtoons, RTL for manga, LTR for comics
            </p>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] self-start sm:self-center shrink-0">
            {(
              [
                { id: 'webtoon', label: 'Webtoon' },
                { id: 'rtl', label: 'RTL' },
                { id: 'ltr', label: 'LTR' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdatePrefs({ defaultReaderMode: opt.id })}
                className={`h-8 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  preferences.defaultReaderMode === opt.id
                    ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                    : 'text-[#5C6370] dark:text-[#9099AB]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111318] dark:text-white">
              Image scaling
            </h2>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5">
              How pages fit inside the reader screen
            </p>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] self-start sm:self-center shrink-0">
            {(
              [
                { id: 'width', label: 'Fit width' },
                { id: 'height', label: 'Fit height' },
                { id: 'original', label: 'Original' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdatePrefs({ fitMode: opt.id })}
                className={`h-8 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  preferences.fitMode === opt.id
                    ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                    : 'text-[#5C6370] dark:text-[#9099AB]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111318] dark:text-white">
              Online image quality
            </h2>
            <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5">
              Data saver loads compressed pages faster on slower connections
            </p>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => onUpdatePrefs({ imageQuality: 'data' })}
              className={`h-8 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                preferences.imageQuality === 'data'
                  ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                  : 'text-[#5C6370] dark:text-[#9099AB]'
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ imageQuality: 'data-saver' })}
              className={`h-8 px-3.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                preferences.imageQuality === 'data-saver'
                  ? 'bg-white dark:bg-[#1F2430] text-[#111318] dark:text-white shadow-xs'
                  : 'text-[#5C6370] dark:text-[#9099AB]'
              }`}
            >
              Data saver
            </button>
          </div>
        </div>
      </section>

      {/* Categories */}
      <section className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-5 sm:p-6">
        <h2 className="font-display text-base font-semibold text-[#111318] dark:text-white mb-1">
          Library categories
        </h2>
        <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mb-4">
          Organize saved series into custom shelves
        </p>

        <div className="divide-y divide-black/6 dark:divide-white/6 mb-4">
          {categories.map((cat) => (
            <div key={cat.id} className="flex items-center justify-between gap-3 py-2.5">
              {editingId === cat.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (editingName.trim()) {
                      onRenameCategory(cat.id, editingName.trim());
                    }
                    setEditingId(null);
                  }}
                  className="flex-1 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    maxLength={48}
                    autoFocus
                    className="h-9 flex-1 px-3 rounded-lg text-sm bg-black/[0.04] dark:bg-white/[0.06] border border-black/10 dark:border-white/10"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-lg bg-[#2B5CE6] text-white text-xs font-medium cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="h-9 px-3 rounded-lg text-xs text-[#5C6370] cursor-pointer"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <span className="text-sm text-[#111318] dark:text-[#ECEEF2]">{cat.name}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditingName(cat.name);
                      }}
                      className="h-9 px-3 rounded-lg text-xs font-medium text-[#5C6370] hover:text-[#111318] dark:text-[#9099AB] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                    >
                      Rename
                    </button>
                    {categories.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteCategory(cat.id)}
                        aria-label={`Delete ${cat.name}`}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[#7E8799] hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleCreateCategory} className="flex items-center gap-2">
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            maxLength={48}
            placeholder="New category name..."
            className="h-10 flex-1 px-3 rounded-xl text-sm bg-[#F6F7F9] dark:bg-[#0D0F13] border border-black/10 dark:border-white/10 text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#868E9E] focus-visible:outline-2 focus-visible:outline-[#2B5CE6]"
          />
          <button
            type="submit"
            disabled={!newCategoryName.trim()}
            className="h-10 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] disabled:opacity-50 text-white text-sm font-medium cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add
          </button>
        </form>
      </section>

      {/* Backup & Restore */}
      <section className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-5 sm:p-6">
        <h2 className="font-display text-base font-semibold text-[#111318] dark:text-white mb-1">
          Backup and restore
        </h2>
        <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mb-4">
          Export your library, categories, progress, and history as a JSON file, or restore a previous backup.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={onExportBackup}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111318] dark:text-white transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export backup
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111318] dark:text-white transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Restore backup
          </button>
        </div>

        {backupNotice && (
          <p className="text-xs text-[#2B5CE6] dark:text-[#93B4FF] mt-3">{backupNotice}</p>
        )}
      </section>
    </div>
  );
}
