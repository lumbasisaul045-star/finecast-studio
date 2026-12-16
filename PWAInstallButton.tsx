import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  Smartphone,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'primary' | 'hero' | 'menu' | 'card' | 'drawer' | 'footer';
  label?: string;
}

type DownloadPhase =
  | 'idle'
  | 'downloading'
  | 'installing'
  | 'installed'
  | 'downloaded_file'
  | 'manual'
  | 'cancelled'
  | 'error';

interface NativeInstallerInfo {
  ready: boolean;
  source: 'server' | 'external' | 'pwa';
  downloadUrl: string | null;
  sizeBytes: number | null;
  fileName: string;
}

function formatMb(bytes: number): string {
  return (Math.max(0, bytes) / (1024 * 1024)).toFixed(1);
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  label = 'Download App',
}) => {
  const { siteSettings } = useAuth();
  const { isInstallable, isStandalone, installStatus, isIOS, install } = usePWAInstall();
  const [showModal, setShowModal] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<'pc' | 'android'>(() => {
    if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) {
      return 'android';
    }
    return 'pc';
  });
  const [phase, setPhase] = useState<DownloadPhase>('idle');
  const [progressPct, setProgressPct] = useState(0);
  const [byteStats, setByteStats] = useState<{ loaded: number; total: number } | null>(null);
  const [downloadedFileName, setDownloadedFileName] = useState<string>('');
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [nativeStatus, setNativeStatus] = useState<{
    android?: NativeInstallerInfo;
    pc?: NativeInstallerInfo;
  }>({});
  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (installStatus === 'installed') {
      setProgressPct(100);
      setPhase('installed');
    }
  }, [installStatus]);

  useEffect(() => {
    if (!showModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase !== 'downloading' && phase !== 'installing') {
        setShowModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showModal, phase]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Never show Download/Install controls inside the already-installed standalone app
  if (isStandalone) {
    return null;
  }

  const refreshInstallerStatus = async (): Promise<{
    android?: NativeInstallerInfo;
    pc?: NativeInstallerInfo;
  }> => {
    try {
      const res = await fetch('/api/download/installer/status');
      if (res.ok) {
        const data = (await res.json()) as {
          android?: NativeInstallerInfo;
          pc?: NativeInstallerInfo;
        };
        setNativeStatus(data);
        return data;
      }
    } catch {
      // Ignore silent status error
    }
    return nativeStatus;
  };

  const openDownloadModal = () => {
    setByteStats(null);
    setDownloadError(null);
    setPhase(installStatus === 'installed' ? 'installed' : 'idle');
    setProgressPct(installStatus === 'installed' ? 100 : 0);
    setShowModal(true);
    void refreshInstallerStatus();
  };

  const getActiveNativeBinary = (
    statusMap: { android?: NativeInstallerInfo; pc?: NativeInstallerInfo },
    plat: 'pc' | 'android',
  ): NativeInstallerInfo | null => {
    const info = plat === 'android' ? statusMap.android : statusMap.pc;
    if (info?.ready && info.downloadUrl) return info;

    const fallbackExternal = (
      plat === 'android' ? siteSettings['androidApkUrl'] || '' : siteSettings['windowsExeUrl'] || ''
    ).trim();
    if (/^https?:\/\//i.test(fallbackExternal)) {
      return {
        ready: true,
        source: 'external',
        downloadUrl: fallbackExternal,
        sizeBytes: null,
        fileName:
          plat === 'android'
            ? 'finecast-studios-android.apk'
            : 'FineCast-Studios-Windows-Setup.exe',
      };
    }
    return null;
  };

  const handleStartDownload = async () => {
    if (phase === 'downloading' || phase === 'installing') return;

    const myRun = ++runIdRef.current;
    setByteStats(null);
    setDownloadError(null);

    // Inspect cached status synchronously first so PWA Chrome install keeps its user-gesture token if needed
    const currentNative = getActiveNativeBinary(nativeStatus, selectedPlatform);
    const latestStatus = currentNative ? nativeStatus : await refreshInstallerStatus();
    if (runIdRef.current !== myRun) return;

    const nativeBinary = getActiveNativeBinary(latestStatus, selectedPlatform);

    // 1. Real Binary Installer (.APK for Android or .EXE for Windows PC)
    if (nativeBinary && nativeBinary.downloadUrl) {
      setDownloadedFileName(nativeBinary.fileName);

      if (nativeBinary.source === 'server') {
        const controller = new AbortController();
        abortRef.current = controller;
        setPhase('downloading');
        setProgressPct(0);

        try {
          const response = await fetch(nativeBinary.downloadUrl, {
            signal: controller.signal,
            cache: 'no-store',
          });
          if (!response.ok || !response.body) {
            throw new Error(`Download returned status ${response.status}`);
          }
          const totalBytes = Number(
            response.headers.get('content-length') || nativeBinary.sizeBytes || 0,
          );
          const reader = response.body.getReader();
          const chunks: BlobPart[] = [];
          let loadedBytes = 0;

          if (totalBytes > 0) {
            setByteStats({ loaded: 0, total: totalBytes });
          }

          while (true) {
            const { done, value } = await reader.read();
            if (runIdRef.current !== myRun) {
              void reader.cancel();
              return;
            }
            if (done) break;
            if (value) {
              const part = new Uint8Array(value.byteLength);
              part.set(value);
              chunks.push(part);
              loadedBytes += value.byteLength;
              setByteStats({ loaded: loadedBytes, total: totalBytes || loadedBytes });
              if (totalBytes > 0) {
                setProgressPct(Math.min(100, Math.round((loadedBytes / totalBytes) * 100)));
              }
            }
          }

          const mime =
            selectedPlatform === 'android'
              ? 'application/vnd.android.package-archive'
              : 'application/vnd.microsoft.portable-executable';
          const fileBlob = new Blob(chunks, { type: mime });
          const blobUrl = URL.createObjectURL(fileBlob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = nativeBinary.fileName;
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

          setProgressPct(100);
          setPhase('downloaded_file');
          return;
        } catch (err) {
          if (controller.signal.aborted) {
            setPhase('cancelled');
            setProgressPct(0);
            return;
          }
          setDownloadError(
            err instanceof Error
              ? err.message
              : 'Could not stream the installer file. Try direct Chrome download below.',
          );
          setPhase('error');
          return;
        } finally {
          abortRef.current = null;
        }
      }

      // External HTTPS release binary: trigger browser's real download manager directly (so Chrome tracks bytes natively)
      const a = document.createElement('a');
      a.href = nativeBinary.downloadUrl;
      a.download = nativeBinary.fileName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setProgressPct(100);
      setPhase('downloaded_file');
      return;
    }

    // 2. Real Chrome Standalone App Install (Immediate user-gesture prompt, zero artificial progress simulation)
    setPhase('installing');
    if (isInstallable || window.__finecastDeferredPrompt) {
      const result = await install();
      if (runIdRef.current !== myRun) return;

      if (result === 'accepted') {
        setProgressPct(100);
        setPhase('installed');
        return;
      }
      if (result === 'dismissed') {
        setPhase('cancelled');
        setProgressPct(0);
        return;
      }
    }

    setPhase('manual');
  };

  const handleCancelDownload = () => {
    runIdRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('cancelled');
    setProgressPct(0);
    setByteStats(null);
  };

  const btnClass =
    variant === 'hero'
      ? 'inline-flex items-center gap-2 rounded-lg bg-[#1D63DC] px-6 py-3 text-sm font-bold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg shadow-blue-950/40'
      : variant === 'primary'
        ? 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D63DC] px-3.5 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs'
        : variant === 'card'
          ? 'mt-8 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 py-2.5 text-xs font-bold text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer'
          : variant === 'drawer'
            ? 'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-[#1D63DC] hover:bg-blue-100 cursor-pointer'
            : variant === 'footer'
              ? 'inline-flex items-center gap-1.5 text-left hover:text-[#1D63DC] cursor-pointer'
              : variant === 'menu'
                ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap shrink-0 cursor-pointer'
                : 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  const isBusy =
    phase === 'downloading' ||
    phase === 'installing' ||
    installStatus === 'prompting' ||
    installStatus === 'installing';

  const isCompletedInstalled = phase === 'installed' || installStatus === 'installed';
  const isCompletedFile = phase === 'downloaded_file';
  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const selectedNativeInfo = getActiveNativeBinary(nativeStatus, selectedPlatform);
  const selectedSizeMb = selectedNativeInfo?.sizeBytes
    ? `${formatMb(selectedNativeInfo.sizeBytes)} MB`
    : null;
  const remainingBytes =
    byteStats && byteStats.total > byteStats.loaded ? byteStats.total - byteStats.loaded : 0;

  return (
    <>
      <div className={variant === 'hero' ? 'inline-flex flex-col items-start' : 'inline-flex'}>
        <button type="button" onClick={openDownloadModal} className={btnClass}>
          {isBusy ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : isCompletedInstalled ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <Download className="h-4 w-4 shrink-0" />
          )}
          <span>{isCompletedInstalled ? 'App Installed' : label}</span>
        </button>

        {variant === 'hero' && isCompletedInstalled && (
          <div className="mt-2.5 inline-flex items-center gap-2 rounded-lg border border-emerald-300/60 bg-emerald-950/70 px-3.5 py-2 text-xs font-semibold text-emerald-200 backdrop-blur-xs">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>App installed successfully!</span>
            <a
              href="/?mode=app"
              className="ml-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
            >
              Open App
            </a>
          </div>
        )}
      </div>

      {showModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isBusy) setShowModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="pwa-install-title" className="text-base font-extrabold text-slate-950">
                  Download FineCast Studios App
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Choose your device platform below, then press Download.
                </p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Two Platform Choices: (Left) PC | (Right) Android */}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setSelectedPlatform('pc');
                  setByteStats(null);
                  setDownloadError(null);
                  if (phase !== 'installed') setPhase('idle');
                }}
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 px-3 py-4 text-center transition-all cursor-pointer disabled:opacity-60 ${
                  selectedPlatform === 'pc'
                    ? 'border-[#1D63DC] bg-blue-50 text-[#1D63DC] shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                    selectedPlatform === 'pc'
                      ? 'bg-[#1D63DC] text-white'
                      : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  <Laptop className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-extrabold">Windows PC</p>
                  <p className="text-[11px] font-medium opacity-80">
                    {nativeStatus.pc?.ready && nativeStatus.pc.sizeBytes
                      ? `.EXE Setup (${formatMb(nativeStatus.pc.sizeBytes)} MB)`
                      : nativeStatus.pc?.ready
                        ? 'Windows Setup (.EXE)'
                        : 'Chrome / Edge Desktop App'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setSelectedPlatform('android');
                  setByteStats(null);
                  setDownloadError(null);
                  if (phase !== 'installed') setPhase('idle');
                }}
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 px-3 py-4 text-center transition-all cursor-pointer disabled:opacity-60 ${
                  selectedPlatform === 'android'
                    ? 'border-[#1D63DC] bg-blue-50 text-[#1D63DC] shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div
                  className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                    selectedPlatform === 'android'
                      ? 'bg-[#1D63DC] text-white'
                      : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-extrabold">Android</p>
                  <p className="text-[11px] font-medium opacity-80">
                    {nativeStatus.android?.ready && nativeStatus.android.sizeBytes
                      ? `.APK Package (${formatMb(nativeStatus.android.sizeBytes)} MB)`
                      : nativeStatus.android?.ready
                        ? 'Android Package (.APK)'
                        : 'Chrome Android App'}
                  </p>
                </div>
              </button>
            </div>

            {/* Real Byte-Measured Download Progress Bar (shown only during actual network transfer or completion) */}
            {(phase === 'downloading' || isCompletedFile) && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold">
                  <span className={isCompletedFile ? 'text-emerald-700' : 'text-[#1D63DC]'}>
                    {isCompletedFile
                      ? 'Download complete'
                      : byteStats && byteStats.total > 0
                        ? `${formatMb(byteStats.loaded)} MB of ${formatMb(byteStats.total)} MB`
                        : byteStats
                          ? `${formatMb(byteStats.loaded)} MB downloaded`
                          : `Starting ${selectedPlatform === 'pc' ? 'Windows .EXE' : 'Android .APK'} download${selectedSizeMb ? ` (${selectedSizeMb})` : ''}...`}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">{progressPct}%</span>
                </div>

                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full transition-all duration-150 ${
                      isCompletedFile ? 'bg-emerald-600' : 'bg-[#1D63DC]'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                {phase === 'downloading' && byteStats && byteStats.total > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-slate-600 font-medium tabular-nums">
                    <span>Downloaded: {formatMb(byteStats.loaded)} MB</span>
                    <span>Remaining: {formatMb(remainingBytes)} MB</span>
                  </div>
                )}
              </div>
            )}

            {/* Direct Link Fallback when a server/external installer package is published */}
            {selectedNativeInfo?.downloadUrl && phase !== 'downloading' && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px]">
                <span className="font-medium text-slate-600 truncate pr-2">
                  Package: <strong className="text-slate-900">{selectedNativeInfo.fileName}</strong>
                  {selectedSizeMb ? ` · ${selectedSizeMb}` : ''}
                </span>
                <a
                  href={selectedNativeInfo.downloadUrl}
                  download={selectedNativeInfo.fileName}
                  rel="noopener noreferrer"
                  className="shrink-0 font-bold text-[#1D63DC] hover:underline"
                >
                  Direct Link
                </a>
              </div>
            )}

            {/* Completed Installer File Download */}
            {isCompletedFile && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                <div className="flex items-start gap-2.5 text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
                  <div>
                    <p className="text-sm font-extrabold">
                      {downloadedFileName || 'Installer'} saved to Downloads
                    </p>
                    <p className="mt-0.5 text-xs text-emerald-800 leading-relaxed">
                      {selectedPlatform === 'android'
                        ? 'Open the downloaded .apk file from Chrome Downloads or your Files app to install FineCast Studios on Android.'
                        : 'Double-click the downloaded .exe setup file in your Windows Downloads folder to install FineCast Studios.'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Completed PWA Install State */}
            {isCompletedInstalled && !isCompletedFile && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
                  <div>
                    <p className="text-sm font-extrabold">App installed successfully</p>
                    <p className="mt-0.5 text-xs text-emerald-800 leading-relaxed">
                      {selectedPlatform === 'pc'
                        ? 'FineCast Studios is installed as a standalone application on your Windows computer.'
                        : 'FineCast Studios is installed on your Android device home screen.'}
                    </p>
                  </div>
                </div>
                <a
                  href="/?mode=app"
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors"
                >
                  <span>Open FineCast App</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {/* Browser Finish Notice if Native Binary Isn't Uploaded Yet & Native Prompt Not Offered */}
            {phase === 'manual' && !isCompletedInstalled && !isCompletedFile && (
              <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-slate-800 space-y-2">
                <p className="font-bold text-slate-950">
                  Install {selectedPlatform === 'pc' ? 'Windows Desktop App' : 'Android App'} via
                  Browser:
                </p>
                {selectedPlatform === 'pc' ? (
                  <p className="leading-relaxed text-slate-700">
                    {isInIframe
                      ? 'Open FineCast Studios directly in Google Chrome or Microsoft Edge (outside the preview frame), then click the Install App icon in the right side of the address bar.'
                      : 'Click the Install App icon on the right side of your Chrome/Edge address bar (or ⋮ → Cast, save, and share → Install FineCast Studios) to install the desktop application.'}
                  </p>
                ) : isIOS ? (
                  <p className="leading-relaxed text-slate-700">
                    Tap the Safari <strong>Share</strong> icon, then tap{' '}
                    <strong>Add to Home Screen</strong> to install the standalone app.
                  </p>
                ) : (
                  <p className="leading-relaxed text-slate-700">
                    Tap Chrome menu <strong>⋮</strong> at the top-right, choose{' '}
                    <strong>Add to Home screen</strong>, and tap <strong>Install</strong> to add
                    FineCast Studios as a standalone Android app.
                  </p>
                )}
                <p className="text-[11px] text-slate-600">
                  To serve a standalone compiled {selectedPlatform === 'pc' ? '.exe installer' : '.apk package'} here, upload the built binary inside FineCast Admin Office.
                </p>
              </div>
            )}

            {phase === 'error' && downloadError && (
              <p className="mt-3 text-center text-xs font-medium text-red-600">{downloadError}</p>
            )}

            {phase === 'cancelled' && (
              <p className="mt-3 text-center text-xs font-medium text-amber-700">
                Download cancelled. Press Start Download whenever you are ready.
              </p>
            )}

            {/* Primary Start Download / Cancel / Close Actions */}
            <div className="mt-5 flex items-center gap-2.5">
              {phase === 'downloading' ? (
                <button
                  type="button"
                  onClick={handleCancelDownload}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <span>Cancel Download</span>
                </button>
              ) : (
                !isCompletedInstalled &&
                !isCompletedFile && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleStartDownload()}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-3 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-70 transition-colors cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    <span>
                      {phase === 'installing'
                        ? 'Starting Install...'
                        : selectedNativeInfo
                          ? `Download ${selectedPlatform === 'pc' ? 'Windows .EXE' : 'Android .APK'}${selectedSizeMb ? ` (${selectedSizeMb})` : ''}`
                          : `Install ${selectedPlatform === 'pc' ? 'PC App' : 'Android App'}`}
                    </span>
                  </button>
                )
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
