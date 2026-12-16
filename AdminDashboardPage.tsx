import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Home,
  Inbox,
  Laptop,
  LogIn,
  MailCheck,
  MessageSquare,
  Radio,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';
import type {
  AdminMessageRecord,
  AppReviewRecord,
  AppSessionRecord,
  AppView,
  PaymentRecord,
  UserProfile,
} from '../types';

interface AdminDashboardPageProps {
  onNavigate: (view: AppView) => void;
  onBack: () => void;
}

interface RoomSummary {
  id: number;
  roomCode: string;
  title: string;
  activeCameraCount: number;
  recordingActive: boolean;
  liveActive: boolean;
  lastActivityAt: string;
}

interface LiveRoomSnapshot {
  roomCode: string;
  title: string;
  producerOnline: boolean;
  cameraCount: number;
  directorCount: number;
  totalClients: number;
  recordingActive: boolean;
  liveActive: boolean;
  programSource: string;
  lastActivityAt: string;
}

interface FacebookConnSummary {
  id: number;
  userId: number;
  fbUserName: string | null;
  selectedPageName: string | null;
  updatedAt: string;
}

interface AdminToast {
  id: string;
  title: string;
  body: string;
  kind: 'message' | 'payment' | 'review';
}

const ONLINE_WINDOW_MS = 2 * 60 * 1000;

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [587.33, 880, 1174.66];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.16, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Audio playback blocked before user gesture
  }
}

async function triggerBrowserNotification(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'finecast-admin-office',
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
    });
  } catch {
    // Ignore notification delivery errors
  }
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  onNavigate,
  onBack,
}) => {
  const { firebaseUser, profile, loading: authLoading, login, getIdToken, refreshSiteSettings } = useAuth();
  const [tab, setTab] = useState<
    'overview' | 'messages' | 'reviews' | 'payments' | 'users' | 'rooms' | 'website'
  >('overview');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [liveRooms, setLiveRooms] = useState<LiveRoomSnapshot[]>([]);
  const [sessions, setSessions] = useState<AppSessionRecord[]>([]);
  const [messages, setMessages] = useState<AdminMessageRecord[]>([]);
  const [reviews, setReviews] = useState<AppReviewRecord[]>([]);
  const [fbConnections, setFbConnections] = useState<FacebookConnSummary[]>([]);
  const [activeBroadcastCount, setActiveBroadcastCount] = useState(0);
  const [siteForm, setSiteForm] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>(
    'pending',
  );
  const [messageFilter, setMessageFilter] = useState<'all' | 'unread' | 'read' | 'resolved'>('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'published'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [settingsSaved, setSettingsSaved] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default',
  );
  const [toasts, setToasts] = useState<AdminToast[]>([]);
  const [wsLiveConnected, setWsLiveConnected] = useState(false);
  const [copiedAdminLink, setCopiedAdminLink] = useState(false);
  const [installerStatus, setInstallerStatus] = useState<{
    android?: { ready: boolean; source: string; sizeBytes?: number | null; fileName?: string };
    pc?: { ready: boolean; source: string; sizeBytes?: number | null; fileName?: string };
  }>({});
  const [installerUploading, setInstallerUploading] = useState<'android' | 'pc' | null>(null);
  const [installerNote, setInstallerNote] = useState<string | null>(null);

  const knownMessageIdsRef = useRef<Set<number>>(new Set());
  const knownReviewIdsRef = useRef<Set<number>>(new Set());
  const firstLoadDoneRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const pushAdminAlert = useCallback(
    (title: string, body: string, kind: 'message' | 'payment' | 'review' = 'message') => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [{ id, title, body, kind }, ...prev].slice(0, 4));
      if (soundEnabledRef.current) {
        playNotificationChime();
      }
      void triggerBrowserNotification(title, body);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 12000);
    },
    [],
  );

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/overview');
      const data = (await res.json()) as {
        users?: UserProfile[];
        payments?: PaymentRecord[];
        rooms?: RoomSummary[];
        liveRooms?: LiveRoomSnapshot[];
        sessions?: AppSessionRecord[];
        messages?: AdminMessageRecord[];
        reviews?: AppReviewRecord[];
        facebookConnections?: FacebookConnSummary[];
        activeBroadcastCount?: number;
        siteSettings?: Record<string, string>;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Access denied.');
        return;
      }

      const nextMessages = data.messages || [];
      const nextReviews = data.reviews || [];
      if (firstLoadDoneRef.current) {
        const newlyArrived = nextMessages.filter(
          (m) => m.status === 'unread' && !knownMessageIdsRef.current.has(m.id),
        );
        if (newlyArrived.length > 0) {
          const latest = newlyArrived[0];
          pushAdminAlert(
            'You have a new message in FineCast Admin office',
            `${latest.senderName} (${latest.category}): ${latest.message.slice(0, 90)}`,
            'message',
          );
        }
        const newlyReviewed = nextReviews.filter((r) => !knownReviewIdsRef.current.has(r.id));
        if (newlyReviewed.length > 0) {
          const latestRev = newlyReviewed[0];
          pushAdminAlert(
            'You have a new message in FineCast Admin office',
            `${latestRev.rating}★ Review from ${latestRev.reviewerName}: ${latestRev.comment.slice(0, 90)}`,
            'review',
          );
        }
      }
      knownMessageIdsRef.current = new Set(nextMessages.map((m) => m.id));
      knownReviewIdsRef.current = new Set(nextReviews.map((r) => r.id));
      firstLoadDoneRef.current = true;

      setUsers(data.users || []);
      setPayments(data.payments || []);
      setRooms(data.rooms || []);
      setLiveRooms(data.liveRooms || []);
      setSessions(data.sessions || []);
      setMessages(nextMessages);
      setReviews(nextReviews);
      setFbConnections(data.facebookConnections || []);
      setActiveBroadcastCount(data.activeBroadcastCount || 0);
      setSiteForm((prev) => ({
        contactEmail: 'finecstmedia.org@gmail.com',
        contactPhone: '0783 767039',
        ...(data.siteSettings || {}),
        ...(!silent ? {} : prev),
      }));
    } catch {
      if (!silent) setError('Failed to load administrator overview.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [pushAdminAlert]);

  const loadInstallerStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/download/installer/status');
      if (res.ok) {
        const data = (await res.json()) as typeof installerStatus;
        setInstallerStatus(data);
      }
    } catch {
      // Ignore silent status error
    }
  }, []);

  useEffect(() => {
    if (profile?.role === 'admin') {
      void loadOverview(false);
      void loadInstallerStatus();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [profile?.role, authLoading, loadOverview, loadInstallerStatus]);

  // Real-time /ws/admin notification listener + 20s silent sync
  useEffect(() => {
    if (profile?.role !== 'admin') return;

    let ws: WebSocket | null = null;
    let closedByCleanup = false;
    let reconnectTimer: number | null = null;

    const connectWs = async () => {
      try {
        const token = await getIdToken();
        if (!token || closedByCleanup) return;
        const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
        ws = new WebSocket(`${proto}://${window.location.host}/ws/admin?token=${encodeURIComponent(token)}`);
        ws.onopen = () => setWsLiveConnected(true);
        ws.onclose = () => {
          setWsLiveConnected(false);
          if (!closedByCleanup) {
            reconnectTimer = window.setTimeout(() => void connectWs(), 5000);
          }
        };
        ws.onerror = () => setWsLiveConnected(false);
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              type?: string;
              alertText?: string;
              message?: AdminMessageRecord;
              review?: AppReviewRecord;
              payment?: PaymentRecord;
            };
            if (msg.type === 'admin:new_message' && msg.message) {
              const incoming = msg.message;
              knownMessageIdsRef.current.add(incoming.id);
              setMessages((prev) => [incoming, ...prev.filter((m) => m.id !== incoming.id)]);
              pushAdminAlert(
                'You have a new message in FineCast Admin office',
                `${incoming.senderName} (${incoming.category}): ${incoming.message.slice(0, 90)}`,
                'message',
              );
            } else if (msg.type === 'admin:new_review' && msg.review) {
              const incomingReview = msg.review;
              knownReviewIdsRef.current.add(incomingReview.id);
              setReviews((prev) => [
                incomingReview,
                ...prev.filter((r) => r.id !== incomingReview.id),
              ]);
              pushAdminAlert(
                'You have a new message in FineCast Admin office',
                `${incomingReview.rating}★ Review from ${incomingReview.reviewerName}: ${incomingReview.comment.slice(0, 90)}`,
                'review',
              );
            } else if (msg.type === 'admin:new_payment' && msg.payment) {
              const incomingPay = msg.payment;
              setPayments((prev) => [incomingPay, ...prev.filter((p) => p.id !== incomingPay.id)]);
              pushAdminAlert(
                'New Subscription Payment in FineCast Admin Office',
                `${incomingPay.email} submitted ${incomingPay.plan.toUpperCase()} (${incomingPay.transactionRef})`,
                'payment',
              );
            } else if (msg.type === 'admin:presence_update') {
              void loadOverview(true);
            }
          } catch {
            // Ignore malformed WS message
          }
        };
      } catch {
        setWsLiveConnected(false);
      }
    };

    void connectWs();
    const poll = window.setInterval(() => void loadOverview(true), 20000);

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
      window.clearInterval(poll);
    };
  }, [profile?.role, getIdToken, loadOverview, pushAdminAlert]);

  const handleEnableNotifications = async () => {
    setSoundEnabled(true);
    playNotificationChime();
    if ('Notification' in window) {
      try {
        const perm = await Notification.requestPermission();
        setNotifPermission(perm);
        if (perm === 'granted') {
          void triggerBrowserNotification(
            'FineCast Admin Office Alerts Active',
            'You will be notified whenever a new message or payment arrives.',
          );
        }
      } catch {
        // Ignore
      }
    }
  };

  const handleVerifyPayment = async (id: number, action: 'approve' | 'reject') => {
    const res = await authFetch(`/api/admin/payments/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      await loadOverview(true);
    }
  };

  const handleUpdateUser = async (
    userId: number,
    patch: { suspended?: boolean; plan?: 'free' | 'monthly' | 'lifetime' },
  ) => {
    const res = await authFetch(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await loadOverview(true);
    }
  };

  const handleMessageUpdate = async (
    id: number,
    patch: { status?: 'unread' | 'read' | 'resolved'; adminReply?: string | null },
  ) => {
    const res = await authFetch(`/api/admin/messages/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { messageRecord?: AdminMessageRecord };
      if (data.messageRecord) {
        setMessages((prev) => prev.map((m) => (m.id === id ? data.messageRecord! : m)));
      }
    }
  };

  const handleDeleteMessage = async (id: number) => {
    const res = await authFetch(`/api/admin/messages/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
    }
  };

  const handleReviewPublish = async (id: number, publishedToWebsite: boolean) => {
    const res = await authFetch(`/api/admin/reviews/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ publishedToWebsite }),
    });
    if (res.ok) {
      const data = (await res.json()) as { review?: AppReviewRecord };
      if (data.review) {
        setReviews((prev) => prev.map((r) => (r.id === id ? data.review! : r)));
      }
    }
  };

  const handleDeleteReview = async (id: number) => {
    const res = await authFetch(`/api/admin/reviews/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setReviews((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSaved(false);
    const res = await authFetch('/api/admin/site-settings', {
      method: 'PUT',
      body: JSON.stringify({ settings: siteForm }),
    });
    if (res.ok) {
      setSettingsSaved(true);
      await refreshSiteSettings();
      await loadInstallerStatus();
    }
  };

  const handleUploadInstallerFile = async (platform: 'android' | 'pc', file: File | null) => {
    if (!file) return;
    setInstallerUploading(platform);
    setInstallerNote(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setInstallerNote('Please sign in again before uploading.');
        return;
      }
      const res = await fetch(`/api/admin/installer-file/${platform}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
        },
        body: file,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sizeBytes?: number;
        error?: string;
      };
      if (!res.ok) {
        setInstallerNote(data.error || 'Upload failed.');
      } else {
        const mb = ((data.sizeBytes || file.size) / (1024 * 1024)).toFixed(1);
        setInstallerNote(
          `${platform === 'android' ? 'Android (.apk)' : 'Windows PC (.exe)'} uploaded (${mb} MB).`,
        );
        await loadInstallerStatus();
      }
    } catch {
      setInstallerNote('Network error during installer upload.');
    } finally {
      setInstallerUploading(null);
    }
  };

  const handleDeleteInstallerFile = async (platform: 'android' | 'pc') => {
    setInstallerUploading(platform);
    setInstallerNote(null);
    try {
      await authFetch(`/api/admin/installer-file/${platform}`, { method: 'DELETE' });
      setInstallerNote(
        `Removed uploaded ${platform === 'android' ? 'Android .apk' : 'Windows .exe'} file.`,
      );
      await loadInstallerStatus();
    } finally {
      setInstallerUploading(null);
    }
  };

  const adminOfficeUrl = typeof window !== 'undefined' ? `${window.location.origin}/?mode=admin` : '';
  const handleCopyAdminLink = async () => {
    try {
      await navigator.clipboard.writeText(adminOfficeUrl);
      setCopiedAdminLink(true);
      window.setTimeout(() => setCopiedAdminLink(false), 2000);
    } catch {
      // Ignore
    }
  };

  const onlineSessions = useMemo(
    () =>
      sessions.filter((s) => Date.now() - new Date(s.lastHeartbeatAt).getTime() <= ONLINE_WINDOW_MS),
    [sessions],
  );
  const unreadCount = useMemo(
    () => messages.filter((m) => m.status === 'unread').length,
    [messages],
  );
  const activePaidCount = useMemo(
    () => users.filter((u) => u.plan !== 'free' && u.subscriptionStatus === 'active').length,
    [users],
  );
  const pendingPaymentsCount = useMemo(
    () => payments.filter((p) => p.status === 'pending').length,
    [payments],
  );
  const totalRevenueKes = useMemo(
    () => payments.filter((p) => p.status === 'approved').reduce((acc, p) => acc + p.amountKes, 0),
    [payments],
  );

  const filteredPayments =
    paymentFilter === 'all' ? payments : payments.filter((p) => p.status === paymentFilter);

  const filteredMessages =
    messageFilter === 'all' ? messages : messages.filter((m) => m.status === messageFilter);

  const pendingReviewsCount = useMemo(
    () => reviews.filter((r) => !r.publishedToWebsite).length,
    [reviews],
  );

  const filteredReviews = useMemo(() => {
    if (reviewFilter === 'pending') return reviews.filter((r) => !r.publishedToWebsite);
    if (reviewFilter === 'published') return reviews.filter((r) => r.publishedToWebsite);
    return reviews;
  }, [reviews, reviewFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        (u.displayName || '').toLowerCase().includes(q) ||
        u.plan.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-[#0B0C0E] text-[#F1F5F9] flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-[400px] rounded-xl border border-[#242934] bg-[#12151C] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/20 border border-blue-500/40 text-blue-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-white">FineCast Admin Office</h1>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Sign in with the authorized FineCast Administrator Google account to monitor live users,
              messages, and subscriptions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void login()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            <span>Sign In to Admin Office</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-xs text-[#94A3B8] hover:text-white underline cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (!authLoading && profile && profile.role !== 'admin') {
    return (
      <div className="min-h-screen bg-[#0B0C0E] text-[#F1F5F9] flex flex-col items-center justify-center p-6">
        <ShieldAlert className="h-10 w-10 text-red-500" />
        <h1 className="mt-3 font-display text-xl font-bold">Administrator Access Required</h1>
        <p className="mt-1 text-xs text-[#94A3B8]">
          Signed in as {profile.email}. This office app is strictly restricted to FINECAST MEDIA
          administrators.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('studio-menu')}
          className="mt-5 rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          Return to Studio Menu
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0C0E] text-[#F1F5F9]">
      {/* Top Admin Office Bar */}
      <header className="sticky top-0 z-40 border-b border-[#22262E] bg-[#101319]/95 backdrop-blur-sm px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1.5 text-xs text-[#E2E8F0] hover:border-[#475569] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1.5 text-xs text-[#E2E8F0] hover:border-[#475569] cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">App Home</span>
            </button>
            <div className="hidden md:block pl-1">
              <BrandMark compact theme="dark" />
            </div>
            <div className="pl-1">
              <h1 className="font-display text-sm sm:text-base font-bold text-white leading-tight">
                FineCast Admin Office
              </h1>
              <p className="text-[11px] text-[#94A3B8] flex items-center gap-1.5">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    wsLiveConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span>{wsLiveConnected ? 'Live Office Sync Connected' : 'Connecting Live Sync...'}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Notification Assist Controls */}
            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                notifPermission === 'granted' && soundEnabled
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : 'border-amber-500/50 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50'
              }`}
              title="Enable notification popup and chime alerts for new messages"
            >
              {notifPermission === 'granted' ? (
                <BellRing className="h-3.5 w-3.5" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
              <span>
                {notifPermission === 'granted' ? 'Alerts Active' : 'Enable Notifications'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1.5 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
              title={soundEnabled ? 'Mute alert chime' : 'Unmute alert chime'}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-emerald-400" /> : <VolumeX className="h-3.5 w-3.5 text-[#64748B]" />}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyAdminLink()}
              className="hidden sm:inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1.5 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
              title="Copy direct FineCast Admin Office App link"
            >
              {copiedAdminLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedAdminLink ? 'Copied Admin URL' : 'Admin App URL'}</span>
            </button>

            <button
              type="button"
              onClick={() => void loadOverview(false)}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </header>

      {/* Real-time Notification Assist Banners */}
      {(toasts.length > 0 || unreadCount > 0) && (
        <div className="mx-auto max-w-[1360px] px-4 pt-4 sm:px-6 space-y-2">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-500/60 bg-blue-950/60 px-4 py-3 text-xs text-blue-100 shadow-lg"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <BellRing className="h-4 w-4 shrink-0 text-blue-400 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold text-white">{toast.title}</p>
                  <p className="mt-0.5 text-blue-200 break-words">{toast.body}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setTab(
                      toast.kind === 'payment'
                        ? 'payments'
                        : toast.kind === 'review'
                          ? 'reviews'
                          : 'messages',
                    );
                    setToasts((prev) => prev.filter((t) => t.id !== toast.id));
                  }}
                  className="rounded bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500 cursor-pointer"
                >
                  Open{' '}
                  {toast.kind === 'payment'
                    ? 'Payments'
                    : toast.kind === 'review'
                      ? 'Reviews'
                      : 'Inbox'}
                </button>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="rounded p-1 text-blue-300 hover:text-white cursor-pointer"
                  aria-label="Dismiss"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}

          {unreadCount > 0 && toasts.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  <strong>You have {unreadCount === 1 ? 'a new message' : `${unreadCount} unread messages`} in FineCast Admin office</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTab('messages')}
                className="rounded bg-amber-500 px-3 py-1 text-[11px] font-bold text-[#0B0C0E] hover:bg-amber-400 cursor-pointer"
              >
                Read Messages
              </button>
            </div>
          )}
        </div>
      )}

      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 space-y-6">
        {error && (
          <div className="rounded border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* KPI Strip (Tabular Numerals) */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-4">
            <span className="text-[11px] text-[#94A3B8]">Using App Now</span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-emerald-400">
              {onlineSessions.length}
            </p>
          </div>
          <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-4">
            <span className="text-[11px] text-[#94A3B8]">Logged-In Accounts</span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#F1F5F9]">
              {users.length}
            </p>
          </div>
          <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-4">
            <span className="text-[11px] text-[#94A3B8]">Unread Messages</span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-blue-400">
              {unreadCount}
            </p>
          </div>
          <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-4">
            <span className="text-[11px] text-[#94A3B8]">Pending Payments</span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-amber-400">
              {pendingPaymentsCount}
            </p>
          </div>
          <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-4">
            <span className="text-[11px] text-[#94A3B8]">Paid Subscriptions</span>
            <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-emerald-400">
              {activePaidCount}
            </p>
          </div>
          <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-4">
            <span className="text-[11px] text-[#94A3B8]">Approved Revenue</span>
            <p className="mt-1 font-mono tabular-nums text-xl font-bold text-white">
              KSh {totalRevenueKes.toLocaleString()}
            </p>
          </div>
        </div>

        {/* Office Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[#22262E] pb-3">
          {(
            [
              { id: 'overview', label: 'Live App Activity', icon: Activity, badge: onlineSessions.length },
              { id: 'messages', label: 'Inbox Messages', icon: Inbox, badge: unreadCount },
              { id: 'reviews', label: 'User Reviews', icon: Star, badge: pendingReviewsCount },
              { id: 'payments', label: 'Subscriptions & Pay', icon: CreditCard, badge: pendingPaymentsCount },
              { id: 'users', label: 'All Accounts', icon: Users, badge: users.length },
              { id: 'rooms', label: 'Live Studios & FB', icon: Radio, badge: liveRooms.length },
              { id: 'website', label: 'Website & Policies', icon: Settings },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === t.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#14171D] text-[#94A3B8] hover:text-white border border-[#22262E]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
                {'badge' in t && typeof t.badge === 'number' && t.badge > 0 && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      tab === t.id ? 'bg-white/20 text-white' : 'bg-[#22262E] text-[#CBD5E1]'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {loading ? (
          <p className="text-xs text-[#94A3B8]">Loading FineCast Admin Office records...</p>
        ) : (
          <>
            {/* 1. LIVE APP ACTIVITY & ONLINE SESSIONS */}
            {tab === 'overview' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7 rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">
                        Active &amp; Recent App Users ({onlineSessions.length} online now)
                      </h2>
                      <p className="text-xs text-[#94A3B8]">
                        Every device open in FineCast (Installed App or Browser) updating live
                      </p>
                    </div>
                  </div>

                  {sessions.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#64748B]">
                      No app sessions recorded yet. Sessions appear automatically as users open the app.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#22262E] text-[#64748B]">
                          <tr>
                            <th className="py-2 pr-3">User / Guest</th>
                            <th className="py-2 pr-3">Platform</th>
                            <th className="py-2 pr-3">Using</th>
                            <th className="py-2 pr-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E222A]">
                          {sessions.slice(0, 35).map((s) => {
                            const isOnline =
                              Date.now() - new Date(s.lastHeartbeatAt).getTime() <= ONLINE_WINDOW_MS;
                            return (
                              <tr key={s.sessionId}>
                                <td className="py-2.5 pr-3">
                                  <div className="font-medium text-white">
                                    {s.email || s.displayName || 'Guest User'}
                                  </div>
                                  <div className="text-[11px] font-mono text-[#64748B]">
                                    {s.appMode ? 'Installed App' : 'Browser Website'}
                                  </div>
                                </td>
                                <td className="py-2.5 pr-3 text-[#CBD5E1]">
                                  <span className="inline-flex items-center gap-1">
                                    {/android|ios/i.test(s.platform) ? (
                                      <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                                    ) : (
                                      <Laptop className="h-3.5 w-3.5 text-blue-400" />
                                    )}
                                    <span className="uppercase font-mono text-[11px]">{s.platform}</span>
                                  </span>
                                </td>
                                <td className="py-2.5 pr-3 font-mono uppercase text-[#E2E8F0]">
                                  {s.currentView}
                                  {s.roomCode ? ` · ${s.roomCode}` : ''}
                                </td>
                                <td className="py-2.5 pr-3 font-mono text-[11px]">
                                  {isOnline ? (
                                    <span className="text-emerald-400 font-semibold">
                                      ONLINE · {formatRelativeTime(s.lastHeartbeatAt)}
                                    </span>
                                  ) : (
                                    <span className="text-[#64748B]">
                                      {formatRelativeTime(s.lastHeartbeatAt)}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Right Column: Latest Logins & Latest Inbox Preview */}
                <div className="lg:col-span-5 space-y-6">
                  <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-base font-semibold text-white">
                        Latest Messages ({unreadCount} unread)
                      </h2>
                      <button
                        type="button"
                        onClick={() => setTab('messages')}
                        className="text-xs text-blue-400 hover:underline cursor-pointer"
                      >
                        Open All
                      </button>
                    </div>
                    {messages.length === 0 ? (
                      <p className="py-4 text-xs text-[#64748B]">No messages received from users yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {messages.slice(0, 4).map((m) => (
                          <div
                            key={m.id}
                            className={`rounded border p-3 text-xs ${
                              m.status === 'unread'
                                ? 'border-blue-500/50 bg-blue-950/20'
                                : 'border-[#22262E] bg-[#0E1014]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white">{m.senderName}</span>
                              <span className="font-mono text-[10px] uppercase text-[#94A3B8]">
                                {m.category} · {formatRelativeTime(m.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 text-[#CBD5E1] line-clamp-2">{m.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-base font-semibold text-white">
                        Facebook Live &amp; Active Rooms
                      </h2>
                      <span className="font-mono text-xs text-[#94A3B8]">
                        {activeBroadcastCount} live stream(s)
                      </span>
                    </div>
                    {liveRooms.length === 0 ? (
                      <p className="py-3 text-xs text-[#64748B]">No live studio rooms active right now.</p>
                    ) : (
                      <div className="space-y-2">
                        {liveRooms.map((rm) => (
                          <div
                            key={rm.roomCode}
                            className="flex items-center justify-between rounded border border-[#22262E] bg-[#0E1014] px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-mono font-bold text-white">{rm.roomCode}</span>
                              <span className="ml-2 text-[#94A3B8]">
                                {rm.cameraCount} cam · {rm.directorCount} dir
                              </span>
                            </div>
                            <span
                              className={`font-mono font-bold ${
                                rm.liveActive
                                  ? 'text-red-400'
                                  : rm.recordingActive
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {rm.liveActive ? 'FB LIVE' : rm.recordingActive ? 'REC' : 'ACTIVE'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 2. MESSAGES INBOX (ISSUES, REVIEWS, RECOMMENDATIONS, ASSISTANCE) */}
            {tab === 'messages' && (
              <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      FineCast Admin Office Inbox
                    </h2>
                    <p className="text-xs text-[#94A3B8]">
                      Issues, reviews, recommendations, and assistance requests sent from the app
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {(['all', 'unread', 'read', 'resolved'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setMessageFilter(f)}
                        className={`rounded px-2.5 py-1 text-[11px] uppercase font-medium cursor-pointer ${
                          messageFilter === f
                            ? 'bg-blue-600 text-white'
                            : 'bg-[#1B1F27] text-[#94A3B8]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredMessages.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B]">
                    No messages in this filter yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-lg border p-4 space-y-3 ${
                          m.status === 'unread'
                            ? 'border-blue-500/60 bg-[#121824]'
                            : 'border-[#252A34] bg-[#0E1014]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-white">{m.subject}</span>
                              <span className="font-mono text-[11px] uppercase text-blue-400">
                                {m.category}
                              </span>
                              <span
                                className={`font-mono text-[11px] uppercase ${
                                  m.status === 'unread'
                                    ? 'text-amber-400 font-bold'
                                    : m.status === 'resolved'
                                      ? 'text-emerald-400'
                                      : 'text-[#94A3B8]'
                                }`}
                              >
                                · {m.status}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                              From <strong className="text-[#E2E8F0]">{m.senderName}</strong>
                              {m.senderEmail ? ` (${m.senderEmail})` : ''} · {m.platform} ·{' '}
                              {new Date(m.createdAt).toLocaleString()}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {m.status === 'unread' && (
                              <button
                                type="button"
                                onClick={() => void handleMessageUpdate(m.id, { status: 'read' })}
                                className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1 text-[11px] text-[#E2E8F0] hover:text-white cursor-pointer"
                              >
                                <MailCheck className="h-3 w-3 text-blue-400" />
                                <span>Mark Read</span>
                              </button>
                            )}
                            {m.status !== 'resolved' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleMessageUpdate(m.id, {
                                    status: 'resolved',
                                    adminReply: replyDrafts[m.id] ?? m.adminReply,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Resolve</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(m.id)}
                              className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-950/30 px-2 py-1 text-[11px] text-red-300 hover:bg-red-950/60 cursor-pointer"
                              aria-label="Delete message"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs leading-relaxed text-[#E2E8F0] whitespace-pre-wrap">
                          {m.message}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={replyDrafts[m.id] ?? m.adminReply ?? ''}
                            onChange={(e) =>
                              setReplyDrafts((d) => ({ ...d, [m.id]: e.target.value }))
                            }
                            placeholder="Internal admin note or response record..."
                            className="flex-1 min-w-[200px] rounded border border-[#2C313C] bg-[#14171D] px-3 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleMessageUpdate(m.id, {
                                status: m.status === 'unread' ? 'read' : m.status,
                                adminReply: replyDrafts[m.id] ?? m.adminReply ?? '',
                              })
                            }
                            className="rounded border border-[#2C313C] bg-[#191C23] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1] hover:text-white cursor-pointer"
                          >
                            Save Note
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2B. USER STAR REVIEWS (APPROVE & PUBLISH TO WEBSITE) */}
            {tab === 'reviews' && (
              <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      App Star Reviews ({reviews.length})
                    </h2>
                    <p className="text-xs text-[#94A3B8]">
                      Reviews submitted from the FineCast App. Publish approved reviews to appear on the public Website.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    {(['all', 'pending', 'published'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setReviewFilter(f)}
                        className={`rounded px-2.5 py-1 text-[11px] uppercase font-medium cursor-pointer ${
                          reviewFilter === f
                            ? 'bg-amber-500 text-[#0B0C0E] font-bold'
                            : 'bg-[#1B1F27] text-[#94A3B8]'
                        }`}
                      >
                        {f === 'pending' ? `pending (${pendingReviewsCount})` : f}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredReviews.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B]">
                    No app star reviews in this filter yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredReviews.map((rev) => (
                      <div
                        key={rev.id}
                        className={`rounded-lg border p-4 space-y-3 ${
                          rev.publishedToWebsite
                            ? 'border-emerald-500/40 bg-[#101815]'
                            : 'border-amber-500/40 bg-[#151410]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <div className="flex items-center gap-0.5" aria-label={`${rev.rating} stars`}>
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <Star
                                    key={n}
                                    className={`h-4 w-4 ${
                                      n <= rev.rating
                                        ? 'text-amber-400 fill-amber-400'
                                        : 'text-[#334155]'
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                                {rev.rating}.0 / 5
                              </span>
                              <span className="text-[#475569]">·</span>
                              <span
                                className={`font-mono text-[11px] uppercase font-semibold ${
                                  rev.publishedToWebsite ? 'text-emerald-400' : 'text-amber-400'
                                }`}
                              >
                                {rev.publishedToWebsite ? 'Published on Website' : 'Awaiting Publish'}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-[#94A3B8]">
                              By <strong className="text-[#E2E8F0]">{rev.reviewerName}</strong>
                              {rev.reviewerEmail ? ` (${rev.reviewerEmail})` : ''} · {rev.platform} ·{' '}
                              {new Date(rev.createdAt).toLocaleString()}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {rev.publishedToWebsite ? (
                              <button
                                type="button"
                                onClick={() => void handleReviewPublish(rev.id, false)}
                                className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-3 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:text-white cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5 text-amber-400" />
                                <span>Remove from Website</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleReviewPublish(rev.id, true)}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Publish to Website</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteReview(rev.id)}
                              className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-300 hover:bg-red-950/60 cursor-pointer"
                              aria-label="Delete review"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs leading-relaxed text-[#E2E8F0] whitespace-pre-wrap">
                          &ldquo;{rev.comment}&rdquo;
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3. PAYMENTS VERIFICATION */}
            {tab === 'payments' && (
              <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-semibold">
                    Subscription Payments &amp; Approvals
                  </h2>
                  <div className="flex gap-1.5">
                    {(['pending', 'approved', 'rejected', 'all'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setPaymentFilter(f)}
                        className={`rounded px-2.5 py-1 text-[11px] uppercase font-medium cursor-pointer ${
                          paymentFilter === f
                            ? 'bg-blue-600 text-white'
                            : 'bg-[#1B1F27] text-[#94A3B8]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#22262E] text-[#64748B]">
                      <tr>
                        <th className="py-2 pr-3">Email</th>
                        <th className="py-2 pr-3">Plan</th>
                        <th className="py-2 pr-3">Method</th>
                        <th className="py-2 pr-3">Transaction Ref</th>
                        <th className="py-2 pr-3">Amount</th>
                        <th className="py-2 pr-3">Submitted</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E222A]">
                      {filteredPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3">{p.email}</td>
                          <td className="py-2.5 pr-3 uppercase font-semibold">{p.plan}</td>
                          <td className="py-2.5 pr-3 uppercase text-[#94A3B8]">{p.paymentMethod}</td>
                          <td className="py-2.5 pr-3 font-mono text-[#F1F5F9]">
                            {p.transactionRef}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums">
                            KSh {p.amountKes.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3 text-[#94A3B8]">
                            {formatRelativeTime(p.createdAt)}
                          </td>
                          <td className="py-2.5 pr-3 font-mono uppercase">
                            <span
                              className={
                                p.status === 'approved'
                                  ? 'text-emerald-400'
                                  : p.status === 'rejected'
                                    ? 'text-red-400'
                                    : 'text-amber-400'
                              }
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3">
                            {p.status === 'pending' ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleVerifyPayment(p.id, 'approve')}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleVerifyPayment(p.id, 'reject')}
                                  className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-500 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                  <span>Reject</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[#64748B] font-mono text-[11px]">
                                {p.verifiedAt ? new Date(p.verifiedAt).toLocaleDateString() : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredPayments.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-6 text-center text-[#64748B]">
                            No payment submissions match this filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 4. ALL USERS, LOGINS & SUBSCRIPTIONS */}
            {tab === 'users' && (
              <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-semibold">
                    All Registered &amp; Logged-In Users ({users.length})
                  </h2>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64748B]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search email, name, or plan..."
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] pl-8 pr-3 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#22262E] text-[#64748B]">
                      <tr>
                        <th className="py-2 pr-3">Account</th>
                        <th className="py-2 pr-3">Last Seen / Screen</th>
                        <th className="py-2 pr-3">Logins</th>
                        <th className="py-2 pr-3">FB Page</th>
                        <th className="py-2 pr-3">Plan</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E222A]">
                      {filteredUsers.map((u) => {
                        const fb = fbConnections.find((f) => f.userId === u.id);
                        return (
                          <tr key={u.id}>
                            <td className="py-2.5 pr-3">
                              <div className="font-medium text-white">
                                {u.displayName || u.email.split('@')[0]}
                              </div>
                              <div className="text-[11px] text-[#94A3B8]">
                                {u.email} · {u.role.toUpperCase()}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="font-mono text-[11px] text-[#E2E8F0]">
                                {formatRelativeTime(u.lastSeenAt || u.lastLoginAt)}
                              </div>
                              <div className="text-[11px] text-[#64748B]">
                                {u.lastPlatform || 'web'} · {u.currentView || 'home'}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums text-[#CBD5E1]">
                              {u.loginCount ?? 0}
                            </td>
                            <td className="py-2.5 pr-3 text-[11px] text-[#CBD5E1]">
                              {fb ? fb.selectedPageName || fb.fbUserName || 'Connected' : '—'}
                            </td>
                            <td className="py-2.5 pr-3">
                              <select
                                value={u.plan}
                                onChange={(e) =>
                                  void handleUpdateUser(u.id, {
                                    plan: e.target.value as 'free' | 'monthly' | 'lifetime',
                                  })
                                }
                                className="rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1 text-xs uppercase text-[#F1F5F9]"
                              >
                                <option value="free">FREE</option>
                                <option value="monthly">MONTHLY</option>
                                <option value="lifetime">LIFETIME</option>
                              </select>
                            </td>
                            <td className="py-2.5 pr-3 font-mono uppercase">
                              <span
                                className={
                                  u.suspended
                                    ? 'text-red-400'
                                    : u.subscriptionStatus === 'expired'
                                      ? 'text-amber-400'
                                      : 'text-emerald-400'
                                }
                              >
                                {u.suspended ? 'SUSPENDED' : u.subscriptionStatus}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleUpdateUser(u.id, { suspended: !u.suspended })
                                }
                                className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                  u.suspended
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-red-500/40 bg-red-950/40 text-red-300'
                                }`}
                              >
                                {u.suspended ? 'Unsuspend' : 'Suspend'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5. PRODUCTION ROOMS & FACEBOOK LIVE STREAMS */}
            {tab === 'rooms' && (
              <div className="rounded-lg border border-[#22262E] bg-[#14171D] p-5 overflow-x-auto space-y-4">
                <h2 className="font-display text-base font-semibold">
                  Production Rooms &amp; Facebook Broadcast Activity
                </h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#22262E] text-[#64748B]">
                    <tr>
                      <th className="py-2 pr-3">Room Code</th>
                      <th className="py-2 pr-3">Title</th>
                      <th className="py-2 pr-3">Cameras</th>
                      <th className="py-2 pr-3">Recording</th>
                      <th className="py-2 pr-3">Facebook Live</th>
                      <th className="py-2 pr-3">Last Activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E222A]">
                    {rooms.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold text-[#F1F5F9]">
                          {r.roomCode}
                        </td>
                        <td className="py-2.5 pr-3">{r.title}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums">{r.activeCameraCount}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          {r.recordingActive ? (
                            <span className="text-red-400 font-semibold">REC</span>
                          ) : (
                            <span className="text-[#64748B]">IDLE</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          {r.liveActive ? (
                            <span className="text-red-400 font-semibold">LIVE</span>
                          ) : (
                            <span className="text-[#64748B]">OFFLINE</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[#94A3B8]">
                          {new Date(r.lastActivityAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {rooms.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-[#64748B]">
                          No production rooms recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* 6. WEBSITE INFO & POLICY EDITOR */}
            {tab === 'website' && (
              <form
                onSubmit={handleSaveSiteSettings}
                className="rounded-lg border border-[#22262E] bg-[#14171D] p-6 space-y-4 text-xs"
              >
                <h2 className="font-display text-base font-semibold">
                  App, Website &amp; Editable Policy Settings
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-[#94A3B8] mb-1">Support Email</label>
                    <input
                      type="email"
                      value={siteForm['contactEmail'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({ ...s, contactEmail: e.target.value }))
                      }
                      placeholder="finecstmedia.org@gmail.com"
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#94A3B8] mb-1">
                      Support Phone (WhatsApp Only)
                    </label>
                    <input
                      type="text"
                      value={siteForm['contactPhone'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({ ...s, contactPhone: e.target.value }))
                      }
                      placeholder="0783 767039"
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#94A3B8] mb-1">
                      Public Website URL (for App &ldquo;Visit Website&rdquo;)
                    </label>
                    <input
                      type="url"
                      value={siteForm['websiteUrl'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({ ...s, websiteUrl: e.target.value }))
                      }
                      placeholder="https://finecaststudio.ai.studio"
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-[#F1F5F9]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[#94A3B8] mb-1">About FineCast Media Copy</label>
                  <textarea
                    rows={3}
                    value={siteForm['aboutText'] || ''}
                    onChange={(e) => setSiteForm((s) => ({ ...s, aboutText: e.target.value }))}
                    placeholder="Leave blank to use default About text..."
                    className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] p-3 text-[#F1F5F9]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-[#94A3B8] mb-1">
                      Terms &amp; Conditions Override (Optional)
                    </label>
                    <textarea
                      rows={4}
                      value={siteForm['policyTerms'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({ ...s, policyTerms: e.target.value }))
                      }
                      placeholder="Custom reviewed Terms & Conditions text..."
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] p-3 text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#94A3B8] mb-1">
                      Privacy Policy Override (Optional)
                    </label>
                    <textarea
                      rows={4}
                      value={siteForm['policyPrivacy'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({ ...s, policyPrivacy: e.target.value }))
                      }
                      placeholder="Custom reviewed Privacy Policy text..."
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] p-3 text-[#F1F5F9]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-[#94A3B8] mb-1">
                      Disclaimer Override (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={siteForm['policyDisclaimer'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({ ...s, policyDisclaimer: e.target.value }))
                      }
                      placeholder="Custom reviewed Disclaimer text..."
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] p-3 text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#94A3B8] mb-1">
                      Google Search Console Verification Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={siteForm['googleSiteVerification'] || ''}
                      onChange={(e) =>
                        setSiteForm((s) => ({
                          ...s,
                          googleSiteVerification: e.target.value.trim(),
                        }))
                      }
                      placeholder="Paste HTML tag verification content value from Search Console"
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2.5 text-[#F1F5F9]"
                    />
                    <p className="mt-1.5 text-[11px] text-[#94A3B8]">
                      Automatically injected as &lt;meta name=&quot;google-site-verification&quot;&gt; for indexing FineCast Studios on Google.
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-[#2C313C] bg-[#0B0C0E] p-4 space-y-3">
                  <div>
                    <h3 className="text-xs font-bold text-white uppercase tracking-wide">
                      Native App Installers (Android .APK &amp; Windows PC .EXE)
                    </h3>
                    <p className="mt-1 text-[11px] text-[#94A3B8]">
                      Upload your compiled Android (.apk) or Windows PC (.exe) package here, or paste
                      an external HTTPS download link. When active, the website Download buttons
                      stream that exact file with live MB progress into Chrome Downloads.
                    </p>
                  </div>

                  {installerNote && (
                    <p className="text-[11px] font-medium text-emerald-400">{installerNote}</p>
                  )}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded border border-[#242934] bg-[#12151C] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#F1F5F9]">Android (.APK)</span>
                        <span className="text-[11px] text-[#94A3B8]">
                          {installerStatus.android?.source === 'server' &&
                          installerStatus.android.sizeBytes
                            ? `Uploaded (${(installerStatus.android.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                            : installerStatus.android?.source === 'external'
                              ? 'External URL Active'
                              : 'Using Browser App Mode'}
                        </span>
                      </div>
                      <input
                        type="url"
                        value={siteForm['androidApkUrl'] || ''}
                        onChange={(e) =>
                          setSiteForm((s) => ({ ...s, androidApkUrl: e.target.value }))
                        }
                        placeholder="Optional external https://.../finecast-media.apk"
                        className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-[#F1F5F9]"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 rounded border border-[#2C313C] bg-[#191C23] px-3 py-1.5 text-[11px] font-semibold text-white hover:border-blue-500 cursor-pointer">
                          <Upload className="h-3.5 w-3.5 text-blue-400" />
                          <span>
                            {installerUploading === 'android' ? 'Uploading...' : 'Upload .apk File'}
                          </span>
                          <input
                            type="file"
                            accept=".apk,application/vnd.android.package-archive"
                            disabled={installerUploading !== null}
                            onChange={(e) =>
                              void handleUploadInstallerFile(
                                'android',
                                e.target.files?.[0] || null,
                              )
                            }
                            className="hidden"
                          />
                        </label>
                        {installerStatus.android?.source === 'server' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteInstallerFile('android')}
                            className="rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-300 hover:bg-red-900/40 cursor-pointer"
                          >
                            Remove File
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded border border-[#242934] bg-[#12151C] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#F1F5F9]">Windows PC (.EXE)</span>
                        <span className="text-[11px] text-[#94A3B8]">
                          {installerStatus.pc?.source === 'server' && installerStatus.pc.sizeBytes
                            ? `Uploaded (${(installerStatus.pc.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                            : installerStatus.pc?.source === 'external'
                              ? 'External URL Active'
                              : 'Using Browser App Mode'}
                        </span>
                      </div>
                      <input
                        type="url"
                        value={siteForm['windowsExeUrl'] || ''}
                        onChange={(e) =>
                          setSiteForm((s) => ({ ...s, windowsExeUrl: e.target.value }))
                        }
                        placeholder="Optional external https://.../finecast-setup.exe"
                        className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-[#F1F5F9]"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 rounded border border-[#2C313C] bg-[#191C23] px-3 py-1.5 text-[11px] font-semibold text-white hover:border-blue-500 cursor-pointer">
                          <Upload className="h-3.5 w-3.5 text-blue-400" />
                          <span>
                            {installerUploading === 'pc' ? 'Uploading...' : 'Upload .exe File'}
                          </span>
                          <input
                            type="file"
                            accept=".exe,.msix"
                            disabled={installerUploading !== null}
                            onChange={(e) =>
                              void handleUploadInstallerFile('pc', e.target.files?.[0] || null)
                            }
                            className="hidden"
                          />
                        </label>
                        {installerStatus.pc?.source === 'server' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteInstallerFile('pc')}
                            className="rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-300 hover:bg-red-900/40 cursor-pointer"
                          >
                            Remove File
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-emerald-400">
                    {settingsSaved ? 'Settings saved successfully.' : ''}
                  </span>
                  <button
                    type="submit"
                    className="rounded bg-blue-600 px-5 py-2 font-semibold text-white hover:bg-blue-500 cursor-pointer"
                  >
                    Save App &amp; Website Info
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default AdminDashboardPage;
