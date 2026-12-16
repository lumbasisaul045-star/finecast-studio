import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __finecastDeferredPrompt?: BeforeInstallPromptEvent | null;
    __finecastAppInstalled?: boolean;
  }
}

export type PWAInstallStatus = 'idle' | 'prompting' | 'installing' | 'installed' | 'dismissed';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__finecastDeferredPrompt || null : null,
  );
  const [isStandalone, setIsStandalone] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });
  const [installStatus, setInstallStatus] = useState<PWAInstallStatus>(() =>
    typeof window !== 'undefined' && window.__finecastAppInstalled ? 'installed' : 'idle',
  );
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const syncStandalone = () => {
      setIsStandalone(
        mq.matches || (window.navigator as unknown as { standalone?: boolean }).standalone === true,
      );
    };
    syncStandalone();
    mq.addEventListener?.('change', syncStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const syncFromEarlyCapture = () => {
      if (window.__finecastDeferredPrompt) {
        setDeferredPrompt(window.__finecastDeferredPrompt);
      }
      if (window.__finecastAppInstalled) {
        setInstallStatus('installed');
      }
    };

    syncFromEarlyCapture();

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEv = e as BeforeInstallPromptEvent;
      window.__finecastDeferredPrompt = promptEv;
      setDeferredPrompt(promptEv);
    };

    const handleAppInstalled = () => {
      window.__finecastDeferredPrompt = null;
      window.__finecastAppInstalled = true;
      setDeferredPrompt(null);
      setInstallStatus('installed');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('finecast:installable', syncFromEarlyCapture);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('finecast:installed', handleAppInstalled);

    return () => {
      mq.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('finecast:installable', syncFromEarlyCapture);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('finecast:installed', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const target = deferredPrompt || window.__finecastDeferredPrompt;
    if (!target) return 'unavailable';
    setInstallStatus('prompting');
    try {
      await target.prompt();
      const { outcome } = await target.userChoice;
      if (outcome === 'accepted') {
        window.__finecastDeferredPrompt = null;
        window.__finecastAppInstalled = true;
        setDeferredPrompt(null);
        setInstallStatus('installing');
        window.setTimeout(() => {
          setInstallStatus((prev) => (prev === 'installing' ? 'installed' : prev));
        }, 1800);
        return 'accepted';
      }
      setInstallStatus('dismissed');
      return 'dismissed';
    } catch {
      setInstallStatus('idle');
      return 'unavailable';
    }
  };

  return {
    isInstallable: !!deferredPrompt,
    isStandalone,
    isInstalled: isStandalone || installStatus === 'installed',
    installStatus,
    isIOS,
    install,
  };
}
