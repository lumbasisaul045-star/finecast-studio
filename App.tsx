import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AuthProvider, useAuth } from './context/AuthContext';
import { TopLoadingBar } from './components/TopLoadingBar';
import { auth, optionalAuthFetch } from './lib/firebase';
import type { AppView } from './types';

// Homepage loads immediately without initializing WebRTC, AudioContext, or camera streams
import HomePage from './pages/HomePage';

// Lazy-load app launcher, studio, subscription, admin, and legal modules
const AppLauncherPage = lazy(() => import('./pages/AppLauncherPage'));
const StudioMenuPage = lazy(() => import('./pages/StudioMenuPage'));
const ProducerStudioPage = lazy(() => import('./pages/ProducerStudioPage'));
const CameraStudioPage = lazy(() => import('./pages/CameraStudioPage'));
const DirectorStudioPage = lazy(() => import('./pages/DirectorStudioPage'));
const SubscriptionPage = lazy(() => import('./pages/SubscriptionPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const LegalPages = lazy(() => import('./pages/LegalPages'));

const STUDIO_ONLY_VIEWS: ReadonlySet<AppView> = new Set([
  'studio-menu',
  'producer',
  'camera',
  'director',
]);

const ROUTE_META: Record<
  AppView,
  { path: string; title: string; description: string }
> = {
  home: {
    path: '/',
    title: 'FineCast Studios — Multi-Camera Live Broadcasting & Mobile Studio',
    description:
      'FineCast Studios (FINECAST MEDIA) turns Android smartphones and Windows PCs into a wireless multi-camera live production studio with MP4 recording and Facebook Live streaming.',
  },
  subscriptions: {
    path: '/subscriptions',
    title: 'Subscription Plans & Billing — FineCast Studios',
    description:
      'Compare Free, Monthly (KSh 1,500), and Lifetime (KSh 5,000) production plans for FineCast Studios and verify your Paybill or Bank payment.',
  },
  admin: {
    path: '/admin',
    title: 'Admin Office — FineCast Studios',
    description: 'FineCast Studios administrator verification, installer management, and settings console.',
  },
  terms: {
    path: '/terms',
    title: 'Terms and Conditions — FineCast Studios',
    description:
      'Official Terms and Conditions governing FineCast Studios accounts, subscriptions, payments, and live broadcasting tools.',
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy Policy — FineCast Studios',
    description:
      'Official Privacy Policy explaining how FineCast Studios handles account data, permissions, live video streams, and payments.',
  },
  disclaimer: {
    path: '/disclaimer',
    title: 'Disclaimer — FineCast Studios',
    description:
      'Official software, network, and third-party broadcast platform Disclaimer for FineCast Studios.',
  },
  'broadcast-policy': {
    path: '/broadcast-policy',
    title: 'Broadcasting & Recording Policy — FineCast Studios',
    description:
      'Broadcasting compliance, speaker consent, and copyright policy for FineCast Studios live shows and recordings.',
  },
  'refund-policy': {
    path: '/refund-policy',
    title: 'Subscription & Refund Policy — FineCast Studios',
    description:
      'Subscription comparison, manual payment verification, and refund review rules for FineCast Studios.',
  },
  contact: {
    path: '/contact',
    title: 'Contact Us — FineCast Studios',
    description:
      'Contact FineCast Studios support via email or WhatsApp for studio setup help, billing verification, and inquiries.',
  },
  'studio-menu': {
    path: '/?mode=app&view=studio-menu',
    title: 'Studio Launcher — FineCast Studios App',
    description: 'Open Producer, Camera, or Director inside the FineCast Studios App.',
  },
  producer: {
    path: '/?mode=app&view=producer',
    title: 'Producer Console — FineCast Studios App',
    description: 'Live multi-camera switcher, audio mixer, MP4 recorder, and Facebook Live broadcast console.',
  },
  camera: {
    path: '/?mode=app&view=camera',
    title: 'Wireless Camera — FineCast Studios App',
    description: 'Stream wireless smartphone camera video to your FineCast Studios Producer room.',
  },
  director: {
    path: '/?mode=app&view=director',
    title: 'Director Monitor — FineCast Studios App',
    description: 'Remote live multiview monitor and crew cue console for FineCast Studios.',
  },
};

function detectAppModeFromWindow(): boolean {
  if (typeof window === 'undefined') return false;
  const modeParam = new URLSearchParams(window.location.search).get('mode');
  if (modeParam === 'web') return false;
  if (modeParam === 'app') return true;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function resolveViewFromLocation(appMode: boolean): { view: AppView; blockedStudioNotice: boolean } {
  if (typeof window === 'undefined') {
    return { view: 'home', blockedStudioNotice: false };
  }
  const params = new URLSearchParams(window.location.search);
  const v = (params.get('view') || '').toLowerCase();
  const modeParam = (params.get('mode') || '').toLowerCase();
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const target = (modeParam === 'admin' ? 'admin' : v || path || 'home') as AppView;

  if (
    target === 'privacy' ||
    target === 'terms' ||
    target === 'disclaimer' ||
    target === 'broadcast-policy' ||
    target === 'refund-policy' ||
    target === 'contact' ||
    target === 'subscriptions' ||
    target === 'admin'
  ) {
    return { view: target, blockedStudioNotice: false };
  }

  if (STUDIO_ONLY_VIEWS.has(target)) {
    if (appMode) {
      return { view: target, blockedStudioNotice: false };
    }
    return { view: 'home', blockedStudioNotice: true };
  }

  return { view: 'home', blockedStudioNotice: false };
}

function buildUrlForView(view: AppView, appMode: boolean, roomCode?: string): string {
  if (STUDIO_ONLY_VIEWS.has(view)) {
    const params = new URLSearchParams({ mode: 'app', view });
    if (roomCode) params.set('room', roomCode);
    return `/?${params.toString()}`;
  }
  const basePath = ROUTE_META[view]?.path || '/';
  if (appMode) {
    const params = new URLSearchParams({ mode: 'app' });
    if (view !== 'home') params.set('view', view);
    if (roomCode) params.set('room', roomCode);
    return `${basePath}?${params.toString()}`;
  }
  return basePath;
}

function SuspenseRouteFallback({
  isAppMode,
  onPendingChange,
}: {
  isAppMode: boolean;
  onPendingChange: (pending: boolean) => void;
}) {
  useEffect(() => {
    onPendingChange(true);
    return () => onPendingChange(false);
  }, [onPendingChange]);

  if (isAppMode) {
    return (
      <div className="min-h-screen bg-[#0B0C0E] text-[#94A3B8] flex items-center justify-center text-xs font-mono">
        Opening FineCast Studio...
      </div>
    );
  }

  return <div className="min-h-screen bg-white" aria-busy="true" />;
}

function SeoDocumentSync({ currentView }: { currentView: AppView }) {
  const { siteSettings } = useAuth();

  useEffect(() => {
    const meta = ROUTE_META[currentView] || ROUTE_META.home;
    document.title = meta.title;

    const origin = window.location.origin;
    const canonicalPath = meta.path.startsWith('/?') ? '/' : meta.path;
    const canonicalUrl = `${origin}${canonicalPath === '/' ? '' : canonicalPath}`;

    const setMeta = (selector: string, attrName: string, attrValue: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrValue);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    setMeta('meta[name="description"]', 'name', 'description', meta.description);
    setMeta('meta[property="og:title"]', 'property', 'og:title', meta.title);
    setMeta('meta[property="og:description"]', 'property', 'og:description', meta.description);
    setMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);

    let canonicalLink = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    const verificationToken = (siteSettings['googleSiteVerification'] || '').trim();
    if (verificationToken) {
      setMeta(
        'meta[name="google-site-verification"]',
        'name',
        'google-site-verification',
        verificationToken,
      );
    }
  }, [currentView, siteSettings]);

  return null;
}

export function App() {
  const [initialRoomCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').replace(/\s+/g, '').toUpperCase();
  });
  const [isAppMode, setIsAppMode] = useState(detectAppModeFromWindow);
  const [websiteRedirectNotice, setWebsiteRedirectNotice] = useState<string | null>(() => {
    const appModeInitial = detectAppModeFromWindow();
    const { blockedStudioNotice } = resolveViewFromLocation(appModeInitial);
    return blockedStudioNotice
      ? 'Live studio and streaming work only inside the installed FineCast Studios App. Download & open the App below.'
      : null;
  });
  const [currentView, setCurrentView] = useState<AppView>(() => {
    const appModeInitial = detectAppModeFromWindow();
    return resolveViewFromLocation(appModeInitial).view;
  });
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'lifetime'>('monthly');
  const [producerInitialSettings, setProducerInitialSettings] = useState(false);
  const [routeTransitioning, setRouteTransitioning] = useState(false);
  const [suspenseLoading, setSuspenseLoading] = useState(false);
  const routeTimerRef = useRef<number | null>(null);

  const triggerLoadingBar = useCallback(() => {
    if (routeTimerRef.current !== null) window.clearTimeout(routeTimerRef.current);
    setRouteTransitioning(true);
    routeTimerRef.current = window.setTimeout(() => {
      setRouteTransitioning(false);
      routeTimerRef.current = null;
    }, 260);
  }, []);

  useEffect(() => {
    return () => {
      if (routeTimerRef.current !== null) window.clearTimeout(routeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const syncMode = () => {
      const modeParam = new URLSearchParams(window.location.search).get('mode');
      if (modeParam === 'web') {
        setIsAppMode(false);
        return;
      }
      if (modeParam === 'app') {
        setIsAppMode(true);
        return;
      }
      setIsAppMode(
        mq.matches || (window.navigator as unknown as { standalone?: boolean }).standalone === true,
      );
    };
    mq.addEventListener?.('change', syncMode);
    return () => mq.removeEventListener?.('change', syncMode);
  }, []);

  // Native Chrome Back / Forward navigation sync
  useEffect(() => {
    const onPopState = () => {
      const appModeNow = detectAppModeFromWindow();
      setIsAppMode(appModeNow);
      const { view, blockedStudioNotice } = resolveViewFromLocation(appModeNow);
      if (blockedStudioNotice) {
        setWebsiteRedirectNotice(
          'Live studio and streaming work only inside the installed FineCast Studios App. Download & open the App below.',
        );
      }
      triggerLoadingBar();
      setCurrentView(view);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [triggerLoadingBar]);

  useEffect(() => {
    let sessionId = '';
    try {
      sessionId = window.sessionStorage.getItem('finecast_session_id') || '';
      if (!sessionId) {
        sessionId = `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        window.sessionStorage.setItem('finecast_session_id', sessionId);
      }
    } catch {
      sessionId = `fc_${Date.now().toString(36)}`;
    }

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isAndroid = /android/i.test(ua);
    const isIOS = /iphone|ipad|ipod/i.test(ua);
    const isWindows = /windows/i.test(ua);
    const platform = isAppMode
      ? isAndroid
        ? 'android-app'
        : isIOS
          ? 'ios-app'
          : isWindows
            ? 'windows-app'
            : 'desktop-app'
      : isAndroid
        ? 'android-web'
        : isIOS
          ? 'ios-web'
          : isWindows
            ? 'windows-web'
            : 'web';

    const sendBeat = () => {
      if (document.hidden) return;
      void optionalAuthFetch('/api/app/heartbeat', {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          platform,
          appMode: isAppMode,
          currentView,
          roomCode: initialRoomCode || null,
          userAgentSummary: ua.slice(0, 100),
        }),
      }).catch(() => {});
    };

    sendBeat();
    const unsubAuth = onAuthStateChanged(auth, () => {
      sendBeat();
    });
    const timer = window.setInterval(sendBeat, 25000);
    const onVisible = () => {
      if (!document.hidden) sendBeat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubAuth();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [currentView, isAppMode, initialRoomCode]);

  const requestProducerLandscape = useCallback(() => {
    try {
      const isMobileLike = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 1024;
      if (isMobileLike && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        void document.documentElement
          .requestFullscreen()
          .then(() => {
            const orientation = screen.orientation as ScreenOrientation & {
              lock?: (mode: string) => Promise<void>;
            };
            return orientation?.lock?.('landscape');
          })
          .catch(() => {});
      } else {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        void orientation?.lock?.('landscape')?.catch?.(() => {});
      }
    } catch {
      // CSS rotation fallback in ProducerStudioPage handles portrait viewports automatically
    }
  }, []);

  const navigate = useCallback(
    (nextView: AppView) => {
      if (!isAppMode && STUDIO_ONLY_VIEWS.has(nextView)) {
        setWebsiteRedirectNotice(
          'Live studio and streaming work only inside the installed FineCast Studios App. Download & open the App below.',
        );
        if (currentView !== 'home') {
          window.history.pushState({ view: 'home' }, '', '/');
          setCurrentView('home');
        }
        window.scrollTo(0, 0);
        return;
      }

      setProducerInitialSettings(false);
      if (nextView === 'producer') {
        requestProducerLandscape();
      }

      if (nextView !== currentView) {
        triggerLoadingBar();
        const nextUrl = buildUrlForView(nextView, isAppMode, initialRoomCode || undefined);
        window.history.pushState({ view: nextView }, '', nextUrl);
        setCurrentView(nextView);
      }
      window.scrollTo(0, 0);
    },
    [currentView, initialRoomCode, isAppMode, requestProducerLandscape, triggerLoadingBar],
  );

  const goBack = useCallback(() => {
    if (window.history.length > 1 && window.history.state?.view) {
      window.history.back();
      return;
    }
    navigate('home');
  }, [navigate]);

  const openProducerSettings = useCallback(() => {
    if (!isAppMode) {
      setWebsiteRedirectNotice(
        'Studio settings are available inside the installed FineCast Studios App.',
      );
      if (currentView !== 'home') {
        window.history.pushState({ view: 'home' }, '', '/');
        setCurrentView('home');
      }
      return;
    }
    setProducerInitialSettings(true);
    requestProducerLandscape();
    if (currentView !== 'producer') {
      const nextUrl = buildUrlForView('producer', true, initialRoomCode || undefined);
      window.history.pushState({ view: 'producer' }, '', nextUrl);
      setCurrentView('producer');
    }
  }, [currentView, initialRoomCode, isAppMode, requestProducerLandscape]);

  return (
    <AuthProvider>
      <SeoDocumentSync currentView={currentView} />
      <TopLoadingBar active={routeTransitioning || suspenseLoading} />

      <Suspense
        fallback={
          <SuspenseRouteFallback isAppMode={isAppMode} onPendingChange={setSuspenseLoading} />
        }
      >
        {currentView === 'home' &&
          (isAppMode ? (
            <AppLauncherPage onNavigate={navigate} />
          ) : (
            <HomePage
              onNavigate={navigate}
              onSelectPlan={(plan) => setSelectedPlan(plan)}
              appOnlyNotice={websiteRedirectNotice}
              onDismissAppOnlyNotice={() => setWebsiteRedirectNotice(null)}
            />
          ))}

        {isAppMode && currentView === 'studio-menu' && (
          <StudioMenuPage
            onNavigate={navigate}
            onBack={goBack}
            onOpenSettings={openProducerSettings}
          />
        )}

        {isAppMode && currentView === 'producer' && (
          <ProducerStudioPage
            onNavigate={navigate}
            onBack={goBack}
            initialSettingsOpen={producerInitialSettings}
          />
        )}

        {isAppMode && currentView === 'camera' && (
          <CameraStudioPage
            onNavigate={navigate}
            onBack={goBack}
            onOpenSettings={openProducerSettings}
            initialRoomCode={initialRoomCode}
          />
        )}

        {isAppMode && currentView === 'director' && (
          <DirectorStudioPage
            onNavigate={navigate}
            onBack={goBack}
            onOpenSettings={openProducerSettings}
            initialRoomCode={initialRoomCode}
          />
        )}

        {currentView === 'subscriptions' && (
          <SubscriptionPage
            onNavigate={navigate}
            onBack={goBack}
            initialPlan={selectedPlan}
            isAppMode={isAppMode}
          />
        )}

        {currentView === 'admin' && (
          <AdminDashboardPage onNavigate={navigate} onBack={goBack} />
        )}

        {(currentView === 'terms' ||
          currentView === 'privacy' ||
          currentView === 'disclaimer' ||
          currentView === 'broadcast-policy' ||
          currentView === 'refund-policy' ||
          currentView === 'contact') && (
          <LegalPages
            view={currentView}
            onNavigate={navigate}
            onBack={goBack}
            isAppMode={isAppMode}
          />
        )}
      </Suspense>
    </AuthProvider>
  );
}

export default App;
