import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';
import type { AppView, PlanCapabilities } from '../types';

export interface StartFacebookLivePayload {
  mode: 'oauth' | 'rtmp';
  serverUrl?: string;
  streamKey?: string;
}

interface FacebookLiveModalProps {
  open: boolean;
  onClose: () => void;
  capabilities: PlanCapabilities;
  fbStreamTitle: string;
  fbStreamDesc: string;
  fbResolution: '720p' | '1080p';
  onChangeFbTitle: (v: string) => void;
  onChangeFbDesc: (v: string) => void;
  onChangeFbRes: (v: '720p' | '1080p') => void;
  fbBroadcastStatus: 'idle' | 'starting' | 'live' | 'error';
  fbBroadcastError: string | null;
  fbLiveSeconds?: number;
  onStartFacebookLive: (payload: StartFacebookLivePayload) => void;
  onStopFacebookLive: () => void;
  onNavigate: (view: AppView) => void;
}

const FB_RTMP_STORAGE_KEY = 'finecast_fb_rtmp_creds_v1';

function loadSavedRtmpCreds(): { serverUrl: string; streamKey: string; remember: boolean } {
  try {
    const raw = window.localStorage.getItem(FB_RTMP_STORAGE_KEY);
    if (!raw) {
      return {
        serverUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
        streamKey: '',
        remember: true,
      };
    }
    const parsed = JSON.parse(raw) as { serverUrl?: string; streamKey?: string; remember?: boolean };
    return {
      serverUrl: parsed.serverUrl || 'rtmps://live-api-s.facebook.com:443/rtmp/',
      streamKey: parsed.streamKey || '',
      remember: parsed.remember !== false,
    };
  } catch {
    return {
      serverUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
      streamKey: '',
      remember: true,
    };
  }
}

export const FacebookLiveModal: React.FC<FacebookLiveModalProps> = ({
  open,
  onClose,
  capabilities,
  fbStreamTitle,
  fbStreamDesc,
  fbResolution,
  onChangeFbTitle,
  onChangeFbDesc,
  onChangeFbRes,
  fbBroadcastStatus,
  fbBroadcastError,
  fbLiveSeconds = 0,
  onStartFacebookLive,
  onStopFacebookLive,
  onNavigate,
}) => {
  const { firebaseUser, profile, login } = useAuth();
  const [connectMode, setConnectMode] = useState<'rtmp' | 'oauth'>('rtmp');
  const [savedInit] = useState(() => loadSavedRtmpCreds());
  const [serverUrl, setServerUrl] = useState(savedInit.serverUrl);
  const [streamKey, setStreamKey] = useState(savedInit.streamKey);
  const [rememberCreds, setRememberCreds] = useState(savedInit.remember);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    try {
      if (rememberCreds) {
        window.localStorage.setItem(
          FB_RTMP_STORAGE_KEY,
          JSON.stringify({ serverUrl, streamKey, remember: true }),
        );
      } else {
        window.localStorage.removeItem(FB_RTMP_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [serverUrl, streamKey, rememberCreds]);

  const [fbStatus, setFbStatus] = useState<{
    loading: boolean;
    appConfigured: boolean;
    connected: boolean;
    fbUserName: string | null;
    selectedPageId: string | null;
    selectedPageName: string | null;
    pages: Array<{ id: string; name: string; category?: string }>;
    oauthUrl: string | null;
    error: string | null;
  }>({
    loading: false,
    appConfigured: false,
    connected: false,
    fbUserName: null,
    selectedPageId: null,
    selectedPageName: null,
    pages: [],
    oauthUrl: null,
    error: null,
  });

  const loadFacebookStatus = async () => {
    if (!firebaseUser) return;
    setFbStatus((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await authFetch('/api/facebook/status');
      const data = (await res.json()) as {
        appConfigured?: boolean;
        connected?: boolean;
        fbUserName?: string | null;
        selectedPageId?: string | null;
        selectedPageName?: string | null;
        pages?: Array<{ id: string; name: string; category?: string }>;
        error?: string;
      };
      if (!res.ok) {
        setFbStatus((s) => ({
          ...s,
          loading: false,
          error: data.error || 'Failed to check Facebook connection status.',
        }));
        return;
      }

      let oauthUrl: string | null = null;
      if (data.appConfigured && capabilities.facebookStreaming && !data.connected) {
        try {
          const urlRes = await authFetch('/api/facebook/oauth/url');
          if (urlRes.ok) {
            const urlData = (await urlRes.json()) as { url?: string };
            oauthUrl = urlData.url || null;
          }
        } catch {
          // Non-blocking
        }
      }

      setFbStatus({
        loading: false,
        appConfigured: Boolean(data.appConfigured),
        connected: Boolean(data.connected),
        fbUserName: data.fbUserName || null,
        selectedPageId: data.selectedPageId || null,
        selectedPageName: data.selectedPageName || null,
        pages: data.pages || [],
        oauthUrl,
        error: null,
      });

      if (data.connected) {
        setConnectMode('oauth');
      }
    } catch {
      setFbStatus((s) => ({
        ...s,
        loading: false,
        error: 'Network error while loading Facebook status.',
      }));
    }
  };

  useEffect(() => {
    if (open && firebaseUser) {
      void loadFacebookStatus();
    }
  }, [open, firebaseUser]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === 'fb_oauth_success') {
        void loadFacebookStatus();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const handleSelectPage = async (pageId: string) => {
    const res = await authFetch('/api/facebook/page', {
      method: 'POST',
      body: JSON.stringify({ pageId }),
    });
    if (res.ok) {
      await loadFacebookStatus();
    }
  };

  const handleDisconnectFacebook = async () => {
    await authFetch('/api/facebook/disconnect', { method: 'DELETE' });
    await loadFacebookStatus();
  };

  if (!open) return null;

  const canGoLive =
    Boolean(firebaseUser) &&
    capabilities.facebookStreaming &&
    (connectMode === 'rtmp'
      ? Boolean(serverUrl.trim() && streamKey.trim())
      : Boolean(fbStatus.connected && fbStatus.selectedPageId));

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-2 sm:p-4"
    >
      <div className="flex h-full max-h-full sm:h-auto sm:max-h-[92%] w-full max-w-[600px] flex-col rounded-md border border-[#2C313C] bg-[#111318] text-[#F1F5F9] shadow-2xl overflow-hidden">
        {/* Pinned Header with Back & Close */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#22262E] bg-[#161920] px-3 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#1B1F27] px-2.5 py-1.5 text-[11px] font-semibold text-[#E2E8F0] hover:text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>BACK</span>
            </button>
            <span
              className={`hidden sm:flex h-7 w-7 items-center justify-center rounded shrink-0 ${
                fbBroadcastStatus === 'live'
                  ? 'bg-[#C90A24] text-white'
                  : 'bg-[#1877F2]/20 text-[#3B82F6]'
              }`}
            >
              <Radio className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-xs sm:text-sm font-bold tracking-wide text-white truncate">
                CONNECT FACEBOOK LIVE
              </h2>
              <p className="text-[10px] sm:text-[11px] text-[#94A3B8] truncate">
                Enter your Facebook credentials or link your Facebook Page
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Facebook Live dialog"
            className="rounded border border-[#2C313C] bg-[#1B1F27] p-1.5 text-[#CBD5E1] hover:text-white cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body (bounded to parent height even when landscape-rotated on phone) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3 text-xs">
          {/* Account / 7-Day Trial / Plan Notice */}
          {!firebaseUser ? (
            <div className="flex items-center justify-between gap-3 rounded border border-blue-500/40 bg-blue-950/30 px-3 py-2.5">
              <div className="text-[#CBD5E1]">
                <p className="font-semibold text-white">
                  Sign in with your email for 7-Day Free Facebook Live
                </p>
                <p className="text-[11px] text-[#94A3B8]">
                  Stream up to 30 minutes per broadcast free for 7 days. Your email tracks your remaining trial days automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void login()}
                className="shrink-0 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                Sign In with Email
              </button>
            </div>
          ) : !capabilities.facebookStreaming ? (
            <div className="flex items-center justify-between gap-3 rounded border border-amber-500/40 bg-amber-950/30 px-3 py-2.5">
              <div className="flex items-start gap-2">
                <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-300">
                    7-Day Free Trial Ended ({profile?.email || firebaseUser.email})
                  </p>
                  <p className="text-[11px] text-[#CBD5E1]">
                    Your 7 days of free 30-min Facebook streaming are over. Subscribe to Monthly (KSh 1,500/mo) or Lifetime (KSh 5,000) for full access.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate('subscriptions');
                }}
                className="shrink-0 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                Upgrade KSh 1,500
              </button>
            </div>
          ) : capabilities.trialActive ? (
            <div className="flex items-center justify-between gap-3 rounded border border-emerald-500/40 bg-emerald-950/25 px-3 py-2">
              <div className="text-[#CBD5E1]">
                <p className="font-semibold text-emerald-300">
                  7-Day Free Trial Active · {capabilities.trialDaysRemaining ?? 7} day(s) left
                </p>
                <p className="text-[11px] text-[#94A3B8]">
                  Signed in as <span className="font-mono text-white">{profile?.email || firebaseUser.email}</span> · Max 30:00 per stream. Upgrade anytime for unlimited streaming.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate('subscriptions');
                }}
                className="shrink-0 rounded border border-blue-500/50 bg-blue-600/20 px-2.5 py-1 text-[11px] font-semibold text-blue-300 hover:bg-blue-600/30 cursor-pointer"
              >
                Full Access (1,500)
              </button>
            </div>
          ) : null}

          {/* Connection Method Switcher */}
          <div className="grid grid-cols-2 gap-1.5 rounded border border-[#242933] bg-[#0B0C0E] p-1">
            <button
              type="button"
              onClick={() => setConnectMode('rtmp')}
              className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                connectMode === 'rtmp'
                  ? 'bg-[#1877F2] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Stream Key (Credentials)</span>
            </button>

            <button
              type="button"
              onClick={() => setConnectMode('oauth')}
              className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                connectMode === 'oauth'
                  ? 'bg-[#1877F2] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>Facebook Page Login</span>
            </button>
          </div>

          {/* MODE 1: Facebook Live Stream Key & Server URL */}
          {connectMode === 'rtmp' && (
            <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-white">Facebook Live Producer Credentials</p>
                <span className="font-mono text-[10px] text-emerald-400">RTMPS ENCRYPTED</span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
                  Facebook Server URL
                </label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="rtmps://live-api-s.facebook.com:443/rtmp/"
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 font-mono text-xs text-[#F1F5F9] focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
                  Facebook Stream Key
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={streamKey}
                    onChange={(e) => setStreamKey(e.target.value)}
                    placeholder="Paste your Facebook Live Stream Key (e.g. FB-xxxx-xxxx)"
                    className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] pl-3 pr-10 py-1.5 font-mono text-xs text-[#F1F5F9] focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? 'Hide stream key' : 'Show stream key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-[#CBD5E1] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberCreds}
                    onChange={(e) => setRememberCreds(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1877F2]"
                  />
                  <span>Remember Stream Key on this device (for Persistent Stream Keys)</span>
                </label>

                <div className="mt-2 rounded border border-blue-500/30 bg-blue-950/20 p-2.5 text-[11px] text-[#CBD5E1] space-y-1">
                  <p className="font-semibold text-blue-300">Easiest Android Setup (No PC Needed):</p>
                  <p>1. On Android Chrome, tap <strong className="text-white">⋮ → Desktop site</strong>, then open <span className="font-mono text-white">facebook.com/live/producer</span>.</p>
                  <p>2. Tap <strong className="text-white">Go live</strong> → choose <strong className="text-white">Streaming software</strong> (turn ON <strong className="text-white">Persistent stream key</strong> so you reuse one key).</p>
                  <p>3. Copy the <strong className="text-white">Stream Key</strong>, paste it above, and tap <strong className="text-white">CONNECT &amp; GO LIVE</strong>.</p>
                  <p>4. Switch back to the Facebook tab and tap <strong className="text-white">Go Live</strong> once you see your video &amp; audio preview.</p>
                </div>
              </div>
            </div>
          )}

          {/* MODE 2: Facebook Account OAuth + Page Selector */}
          {connectMode === 'oauth' && (
            <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-white">Facebook Account &amp; Page</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    {fbStatus.connected ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Connected as {fbStatus.fbUserName || 'Facebook User'}
                      </span>
                    ) : (
                      'Link your Facebook account to stream directly to a Page'
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void loadFacebookStatus()}
                    disabled={!firebaseUser || fbStatus.loading}
                    title="Refresh Facebook connection"
                    className="rounded border border-[#2C313C] bg-[#0B0C0E] p-1.5 text-[#CBD5E1] hover:text-white cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${fbStatus.loading ? 'animate-spin' : ''}`} />
                  </button>

                  {fbStatus.connected ? (
                    <button
                      type="button"
                      onClick={() => void handleDisconnectFacebook()}
                      className="rounded border border-red-500/40 bg-red-950/30 px-3 py-1.5 text-xs text-red-300 cursor-pointer"
                    >
                      Disconnect
                    </button>
                  ) : fbStatus.oauthUrl ? (
                    <a
                      href={fbStatus.oauthUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded bg-[#1877F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#166FE5]"
                    >
                      Connect Facebook
                    </a>
                  ) : (
                    <span className="rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1 text-[11px] text-[#94A3B8]">
                      Use Stream Key tab
                    </span>
                  )}
                </div>
              </div>

              {fbStatus.connected && (
                <div className="pt-2 border-t border-[#22262E]">
                  <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
                    Select Facebook Page
                  </label>
                  <select
                    value={fbStatus.selectedPageId || ''}
                    onChange={(e) => void handleSelectPage(e.target.value)}
                    className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 text-xs text-[#F1F5F9]"
                  >
                    <option value="">Choose a Facebook Page...</option>
                    {fbStatus.pages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.category || 'Page'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!fbStatus.appConfigured && (
                <p className="text-[11px] leading-relaxed text-[#94A3B8]">
                  Use the{' '}
                  <button
                    type="button"
                    onClick={() => setConnectMode('rtmp')}
                    className="text-blue-400 underline cursor-pointer"
                  >
                    Stream Key (Credentials)
                  </button>{' '}
                  tab to go live immediately with your Facebook Stream Key.
                </p>
              )}
            </div>
          )}

          {/* Broadcast Details */}
          <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
                  Broadcast Title
                </label>
                <input
                  type="text"
                  value={fbStreamTitle}
                  onChange={(e) => onChangeFbTitle(e.target.value)}
                  placeholder="Sunday Service / Live Show"
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 text-xs text-[#F1F5F9]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
                  Quality
                </label>
                <select
                  value={fbResolution}
                  onChange={(e) => onChangeFbRes(e.target.value as '720p' | '1080p')}
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                >
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={fbStreamDesc}
                onChange={(e) => onChangeFbDesc(e.target.value)}
                placeholder="Live multi-camera broadcast powered by FineCast Media"
                className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 text-xs text-[#F1F5F9]"
              />
            </div>
          </div>

          {(fbStatus.error || fbBroadcastError) && (
            <div className="rounded border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {fbBroadcastError || fbStatus.error}
            </div>
          )}
        </div>

        {/* Pinned Footer with Back & Connect / Go Live Button */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-t border-[#22262E] bg-[#161920] px-3 py-2.5">
          <span className="font-mono text-[11px]">
            Status:{' '}
            <strong
              className={
                fbBroadcastStatus === 'live'
                  ? 'text-[#EF4444]'
                  : fbBroadcastStatus === 'error'
                    ? 'text-amber-400'
                    : 'text-[#94A3B8]'
              }
            >
              {fbBroadcastStatus === 'live'
                ? `LIVE ${String(Math.floor(fbLiveSeconds / 60)).padStart(2, '0')}:${String(fbLiveSeconds % 60).padStart(2, '0')}${
                    capabilities.maxFacebookLiveSeconds
                      ? ` / ${String(Math.floor(capabilities.maxFacebookLiveSeconds / 60)).padStart(2, '0')}:00`
                      : ''
                  }`
                : fbBroadcastStatus.toUpperCase()}
            </strong>
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#2C313C] bg-[#1B1F27] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              Back / Close
            </button>

            {fbBroadcastStatus === 'live' ? (
              <button
                type="button"
                onClick={onStopFacebookLive}
                className="rounded bg-[#C90A24] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#E0102C] cursor-pointer"
              >
                STOP FACEBOOK LIVE
              </button>
            ) : (
              <button
                type="button"
                disabled={fbBroadcastStatus === 'starting' || !canGoLive}
                onClick={() =>
                  onStartFacebookLive({
                    mode: connectMode,
                    serverUrl: connectMode === 'rtmp' ? serverUrl : undefined,
                    streamKey: connectMode === 'rtmp' ? streamKey : undefined,
                  })
                }
                className="rounded bg-[#1877F2] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#166FE5] disabled:opacity-40 cursor-pointer"
              >
                {fbBroadcastStatus === 'starting' ? 'CONNECTING...' : 'CONNECT & GO LIVE'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
