import { useState } from 'react';
import { CheckCircle2, Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'settings' | 'compact';
}

export function PWAInstallButton({ variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (variant === 'settings') {
    return (
      <section className="rounded-2xl bg-white dark:bg-[#151820] border border-black/8 dark:border-white/8 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Koma app icon"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-xl object-cover shrink-0 border border-black/8 dark:border-white/8"
            />
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#111318] dark:text-white">
                Android &amp; mobile app
              </h2>
              <p className="text-xs text-[#5C6370] dark:text-[#9099AB] mt-0.5 leading-relaxed max-w-md">
                {isInstalled
                  ? 'Koma is installed as a standalone app on this device with offline chapter support.'
                  : 'Install Koma on your Android home screen for full-screen reading, app shortcuts, and offline access.'}
              </p>
            </div>
          </div>

          <div className="shrink-0 self-start sm:self-center">
            {isInstalled ? (
              <span className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#2B5CE6]/10 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium whitespace-nowrap">
                <CheckCircle2 className="w-4 h-4" />
                Installed
              </span>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Install App
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Smartphone className="w-4 h-4" />
                How to install
              </button>
            )}
          </div>
        </div>

        {showGuide && (
          <InstallGuideModal
            isIOS={isIOS}
            isAndroid={isAndroid}
            onClose={() => setShowGuide(false)}
          />
        )}
      </section>
    );
  }

  if (isInstalled) {
    return null;
  }

  if (variant === 'compact') {
    if (!isInstallable) return null;
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install app"
        title="Install Koma app"
        className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 rounded-xl bg-[#2B5CE6]/10 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium cursor-pointer whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        Install
      </button>
    );
  }

  if (!isInstallable && !isIOS && !isAndroid) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={isInstallable ? install : () => setShowGuide(true)}
        className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 rounded-xl bg-[#2B5CE6]/10 hover:bg-[#2B5CE6]/18 text-[#2B5CE6] dark:text-[#7DA2FF] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
      >
        <Smartphone className="w-3.5 h-3.5" />
        Install App
      </button>
      {showGuide && (
        <InstallGuideModal
          isIOS={isIOS}
          isAndroid={isAndroid}
          onClose={() => setShowGuide(false)}
        />
      )}
    </>
  );
}

function InstallGuideModal({
  isIOS,
  isAndroid,
  onClose,
}: {
  isIOS: boolean;
  isAndroid: boolean;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#151820] border border-black/10 dark:border-white/10 shadow-2xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="Koma app icon"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl shrink-0"
            />
            <h3 className="font-display text-lg font-semibold text-[#111318] dark:text-white">
              Install Koma
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="p-1.5 rounded-lg text-[#5C6370] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="text-sm text-[#4A5160] dark:text-[#CBD1DC] space-y-2 list-decimal pl-5 leading-relaxed">
            <li>Open Koma in Safari.</li>
            <li>Tap the <strong>Share</strong> button in the browser bar.</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
          </ol>
        ) : (
          <div className="space-y-3 text-sm text-[#4A5160] dark:text-[#CBD1DC] leading-relaxed">
            <ol className="space-y-2 list-decimal pl-5">
              <li>
                Open this app&apos;s published URL in {isAndroid ? 'Chrome, Edge, or Brave' : 'Chrome on Android'}.
              </li>
              <li>
                Tap the browser menu (<strong>⋮</strong>) in the top right.
              </li>
              <li>
                Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </li>
            </ol>
            <p className="text-xs text-[#6B7280] dark:text-[#8690A2] pt-2 border-t border-black/8 dark:border-white/8">
              Once installed, Koma opens full-screen without browser bars, adds Library/Browse/Downloads shortcuts, and keeps downloaded chapters readable offline.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full h-10 rounded-xl bg-[#2B5CE6] hover:bg-[#2149BD] text-white text-sm font-medium cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-6 left-4 z-40 inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-medium shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode — downloaded chapters are still readable.</span>
    </div>
  );
}
