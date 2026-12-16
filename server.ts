import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import ffmpegStatic from 'ffmpeg-static';
import { WebSocketServer, WebSocket } from 'ws';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  PLAN_DETAILS,
  addRoomMessage,
  createAdminMessage,
  createAppReview,
  createPaymentSubmission,
  deleteAdminMessage,
  deleteAppReviewByAdmin,
  deleteFacebookConnection,
  getAdminOverview,
  getEffectiveCapabilities,
  getFacebookConnection,
  getLatestAppReviewSummary,
  getOrCreateUser,
  getPaymentsForUser,
  getProductionPreset,
  getPublishedWebsiteReviews,
  getRoomByCode,
  getRoomMessages,
  getSiteSettings,
  getUserByUid,
  publishAppReviewByAdmin,
  saveFacebookConnection,
  saveProductionPreset,
  syncPrimaryAdminRole,
  updateAdminMessage,
  updateRoomActivity,
  updateSiteSettings,
  updateUserByAdmin,
  upsertAppHeartbeat,
  upsertRoom,
  verifyPaymentByAdmin,
  type SubscriptionPlan,
} from './src/db/service.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env['PORT'] || 3000);
const OAUTH_STATE_SECRET = process.env['SESSION_SECRET'] || crypto.randomBytes(32).toString('hex');

const FFMPEG_BIN = (() => {
  if (typeof ffmpegStatic === 'string' && ffmpegStatic.length > 0 && fs.existsSync(ffmpegStatic)) {
    try {
      fs.chmodSync(ffmpegStatic, 0o755);
    } catch {
      // Ignore chmod failure on read-only mounts
    }
    return ffmpegStatic;
  }
  return 'ffmpeg';
})();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

import type { BroadcastOverlayConfig } from './src/types.ts';

const DEFAULT_OVERLAY: BroadcastOverlayConfig = {
  enabled: false,
  title: '',
  subtitle: '',
  runningText: '',
  showClock: true,
  accentColor: '#C90A24',
  tickerBgColor: '#0A0C10',
  clockBgColor: '#C90A24',
  cardBgColor: '#0F1218',
  topRightTag: '',
  topRightTagBgColor: '#C90A24',
  logoDataUrl: null,
  customLowerThirdUrl: null,
  useCustomLowerThird: false,
};

// Helper to get network subnet hint for same Wi-Fi room discovery
function getNetworkHintFromHeaders(
  headers: http.IncomingHttpHeaders,
  remoteAddress?: string,
): string {
  const fwd = headers['x-forwarded-for'];
  const rawIp = Array.isArray(fwd)
    ? fwd[0]
    : typeof fwd === 'string'
      ? fwd.split(',')[0].trim()
      : remoteAddress || '';
  const cleaned = rawIp.replace(/^::ffff:/, '');
  if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    return parts.slice(0, 3).join('.');
  }
  return cleaned.slice(0, 19);
}

function getNetworkHint(req: express.Request): string {
  return getNetworkHintFromHeaders(req.headers, req.socket.remoteAddress);
}

// Helper: Resolve current user & capabilities from Firebase token
async function resolveDbUser(req: AuthRequest) {
  if (!req.user) return null;
  const email = req.user.email || `${req.user.uid}@finecast.local`;
  const displayName = (req.user.name as string | undefined) || null;
  return await getOrCreateUser(req.user.uid, email, displayName);
}

// Admin middleware
const requireAdmin = async (req: AuthRequest, res: express.Response, next: express.NextFunction) => {
  const dbUser = await resolveDbUser(req);
  if (!dbUser || dbUser.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Administrator access required.' });
    return;
  }
  next();
};

// ============================================================================
// PUBLIC & AUTHENTICATED REST API ROUTES
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'FINECAST MEDIA' });
});

app.get('/api/site-settings', async (_req, res) => {
  try {
    const settings = await getSiteSettings();
    res.json({ settings });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load site settings' });
  }
});

app.get('/api/webrtc/config', (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  const turnUrl = process.env['TURN_SERVER_URL'];
  const turnUser = process.env['TURN_USERNAME'];
  const turnCred = process.env['TURN_CREDENTIAL'];
  if (turnUrl) {
    iceServers.push({
      urls: turnUrl,
      ...(turnUser ? { username: turnUser } : {}),
      ...(turnCred ? { credential: turnCred } : {}),
    });
  }

  res.json({
    iceServers,
    turnConfigured: Boolean(turnUrl),
  });
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'User not found' });
      return;
    }
    const capabilities = getEffectiveCapabilities(dbUser);
    res.json({
      user: {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
        role: dbUser.role,
        plan: dbUser.plan,
        subscriptionStatus: dbUser.subscriptionStatus,
        subscriptionStartedAt: dbUser.subscriptionStartedAt,
        subscriptionExpiresAt: dbUser.subscriptionExpiresAt,
        suspended: dbUser.suspended,
        lastLoginAt: dbUser.lastLoginAt,
        lastSeenAt: dbUser.lastSeenAt,
        lastPlatform: dbUser.lastPlatform,
        currentView: dbUser.currentView,
        loginCount: dbUser.loginCount,
        createdAt: dbUser.createdAt,
      },
      capabilities,
    });
  } catch (error: unknown) {
    console.error('Error in /api/auth/me:', error);
    res.status(500).json({ error: 'Failed to load user profile' });
  }
});

// Live App Session Heartbeat & User Feedback Messages to FineCast Admin Office
app.post('/api/app/heartbeat', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const body = req.body as {
      sessionId?: string;
      platform?: string;
      appMode?: boolean;
      currentView?: string;
      roomCode?: string | null;
      userAgentSummary?: string | null;
    };
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    if (sessionId.length < 4) {
      res.status(400).json({ error: 'Invalid sessionId' });
      return;
    }
    const session = await upsertAppHeartbeat({
      sessionId,
      userId: dbUser?.id ?? null,
      email: dbUser?.email ?? null,
      displayName: dbUser?.displayName ?? null,
      platform: typeof body.platform === 'string' ? body.platform : 'web',
      appMode: Boolean(body.appMode),
      currentView: typeof body.currentView === 'string' ? body.currentView : 'home',
      roomCode: typeof body.roomCode === 'string' ? body.roomCode : null,
      userAgentSummary: typeof body.userAgentSummary === 'string' ? body.userAgentSummary : null,
    });
    broadcastToAdmin({ type: 'admin:presence_update', session });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to record session heartbeat' });
  }
});

app.post('/api/support-messages', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const body = req.body as {
      senderName?: string;
      senderEmail?: string;
      category?: string;
      subject?: string;
      message?: string;
      platform?: string;
    };

    const allowedCategories = new Set(['issue', 'review', 'recommendation', 'assistance']);
    const category =
      typeof body.category === 'string' && allowedCategories.has(body.category)
        ? (body.category as 'issue' | 'review' | 'recommendation' | 'assistance')
        : 'assistance';

    const messageText = typeof body.message === 'string' ? body.message.trim() : '';
    if (messageText.length < 3) {
      res.status(400).json({ error: 'Please write a message (at least 3 characters).' });
      return;
    }

    const senderName =
      (typeof body.senderName === 'string' && body.senderName.trim()) ||
      dbUser?.displayName ||
      dbUser?.email?.split('@')[0] ||
      'FineCast App User';
    const senderEmail =
      (typeof body.senderEmail === 'string' && body.senderEmail.trim()) || dbUser?.email || null;
    const categoryLabels: Record<string, string> = {
      issue: 'App Issue Report',
      review: 'App Review',
      recommendation: 'Recommendation',
      assistance: 'Help & Assistance',
    };
    const subject =
      (typeof body.subject === 'string' && body.subject.trim()) ||
      categoryLabels[category] ||
      'Message from FineCast App';
    const platform = typeof body.platform === 'string' && body.platform.trim() ? body.platform.trim() : 'app';

    const saved = await createAdminMessage({
      userId: dbUser?.id ?? null,
      senderName,
      senderEmail,
      category,
      subject,
      message: messageText,
      platform,
    });

    broadcastToAdmin({
      type: 'admin:new_message',
      alertText: 'You have a new message in FineCast Admin office',
      message: saved,
    });

    res.status(201).json({
      messageRecord: saved,
      confirmation: 'Message delivered to FineCast Admin Office.',
    });
  } catch (error) {
    console.error('Support message submit error:', error);
    res.status(500).json({ error: 'Failed to send message. Please try again.' });
  }
});

app.post('/api/website/follow', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const body = req.body as {
      followerName?: string;
      followerEmail?: string;
    };

    const email =
      (typeof body.followerEmail === 'string' && body.followerEmail.trim()) ||
      dbUser?.email ||
      '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address to follow updates.' });
      return;
    }

    const name =
      (typeof body.followerName === 'string' && body.followerName.trim()) ||
      dbUser?.displayName ||
      email.split('@')[0] ||
      'Website Visitor';

    const saved = await createAdminMessage({
      userId: dbUser?.id ?? null,
      senderName: name,
      senderEmail: email,
      category: 'recommendation',
      subject: 'New Website Follower (Updates)',
      message: `${name} followed the FineCast website for new updates (${email}).`,
      platform: 'website',
    });

    broadcastToAdmin({
      type: 'admin:new_message',
      alertText: 'You have a new message in FineCast Admin office',
      message: saved,
    });

    res.status(201).json({
      ok: true,
      message: 'You are now following FINECAST MEDIA for new updates!',
    });
  } catch (error) {
    console.error('Website follow error:', error);
    res.status(500).json({ error: 'Failed to subscribe for updates. Please try again.' });
  }
});

// App Star Reviews (App -> Admin Office -> Website)
app.get('/api/reviews/app-latest', async (_req, res) => {
  try {
    const summary = await getLatestAppReviewSummary();
    res.json(summary);
  } catch {
    res.status(500).json({ error: 'Failed to load latest app review' });
  }
});

app.get('/api/reviews/website', async (_req, res) => {
  try {
    const data = await getPublishedWebsiteReviews();
    res.json(data);
  } catch {
    res.status(500).json({ error: 'Failed to load website reviews' });
  }
});

app.post('/api/reviews', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const body = req.body as {
      reviewerName?: string;
      reviewerEmail?: string;
      rating?: number;
      comment?: string;
      platform?: string;
    };

    const rating = Number(body.rating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Please select a star rating from 1 to 5.' });
      return;
    }

    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    if (comment.length < 2) {
      res.status(400).json({ error: 'Please write a short review comment.' });
      return;
    }

    const reviewerName =
      (typeof body.reviewerName === 'string' && body.reviewerName.trim()) ||
      dbUser?.displayName ||
      dbUser?.email?.split('@')[0] ||
      'FineCast App User';
    const reviewerEmail =
      (typeof body.reviewerEmail === 'string' && body.reviewerEmail.trim()) || dbUser?.email || null;
    const platform =
      typeof body.platform === 'string' && body.platform.trim() ? body.platform.trim() : 'app';

    const saved = await createAppReview({
      userId: dbUser?.id ?? null,
      reviewerName,
      reviewerEmail,
      rating,
      comment,
      platform,
    });

    broadcastToAdmin({
      type: 'admin:new_review',
      alertText: 'You have a new message in FineCast Admin office',
      review: saved,
    });

    res.status(201).json({
      review: saved,
      confirmation: 'Thank you! Your star review has been submitted to FineCast Admin Office.',
    });
  } catch (error) {
    console.error('Review submit error:', error);
    res.status(500).json({ error: 'Failed to submit review. Please try again.' });
  }
});

// Subscriptions & Payments
app.get('/api/subscriptions/plans', (_req, res) => {
  res.json({
    plans: [
      {
        id: 'free',
        name: 'Free Plan',
        priceKes: 0,
        billingCycle: '7-day FB Live trial included',
        maxCameras: 4,
        maxRecordingMinutes: 10,
        facebookStreaming: true,
        features: [
          'Up to 4 connected cameras',
          '7-day Facebook Live trial (30 min max per stream)',
          'Maximum 10 minutes local recording',
          'Basic production tools',
        ],
      },
      {
        id: 'monthly',
        name: 'Monthly Plan',
        priceKes: 1500,
        billingCycle: 'Per month (30 days)',
        maxCameras: 4,
        maxRecordingMinutes: 30,
        facebookStreaming: true,
        features: [
          'Maximum 4 connected cameras',
          'Maximum 30 minutes recording',
          'Full production tools included',
          'Facebook Live streaming',
          'Advanced production settings',
        ],
      },
      {
        id: 'lifetime',
        name: 'Lifetime Plan',
        priceKes: 5000,
        billingCycle: 'One-time payment',
        maxCameras: 4,
        maxRecordingMinutes: null,
        facebookStreaming: true,
        features: [
          'Full software access',
          'Full production tools',
          'Maximum available camera support',
          'Full recording functionality',
          'Advanced settings',
          'Facebook Live streaming',
        ],
      },
    ],
    paymentMethods: {
      bank: {
        label: 'Bank Account',
        accountNumber: '01102855773001',
      },
      paybill: {
        label: 'M-Pesa Paybill',
        businessNumber: '400200',
        accountReference: 'Your Registered Email',
      },
    },
  });
});

app.get('/api/payments/my', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const history = await getPaymentsForUser(dbUser.id);
    res.json({ payments: history });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load payment history' });
  }
});

app.post('/api/payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (dbUser.suspended) {
      res.status(403).json({ error: 'Account is suspended. Contact support.' });
      return;
    }

    const { plan, paymentMethod, transactionRef, email } = req.body as {
      plan?: string;
      paymentMethod?: string;
      transactionRef?: string;
      email?: string;
    };

    if (plan !== 'monthly' && plan !== 'lifetime') {
      res.status(400).json({ error: 'Invalid subscription plan selected.' });
      return;
    }
    if (paymentMethod !== 'bank' && paymentMethod !== 'paybill') {
      res.status(400).json({ error: 'Invalid payment method selected.' });
      return;
    }
    if (!transactionRef || transactionRef.trim().length < 4) {
      res.status(400).json({ error: 'Please enter a valid payment reference or transaction code.' });
      return;
    }
    const submitEmail = (email || dbUser.email).trim();
    if (!submitEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid account email address.' });
      return;
    }

    const payment = await createPaymentSubmission({
      userId: dbUser.id,
      email: submitEmail,
      plan,
      paymentMethod,
      transactionRef,
    });

    broadcastToAdmin({
      type: 'admin:new_payment',
      alertText: `New ${plan.toUpperCase()} subscription payment from ${submitEmail}`,
      payment,
    });

    res.status(201).json({
      payment,
      message:
        'Payment confirmation submitted. Your subscription will be activated once an administrator verifies your transaction.',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to submit payment confirmation' });
  }
});

// ============================================================================
// ROOMS, DISCOVERY, PRESETS & CHAT REST API
// ============================================================================

app.post('/api/rooms', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const { roomCode, title } = req.body as { roomCode?: string; title?: string };
    const code =
      (roomCode && roomCode.trim().toUpperCase()) ||
      `FC-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    const networkHint = getNetworkHint(req);
    const room = await upsertRoom({
      roomCode: code,
      ownerId: dbUser?.id ?? null,
      ownerUid: dbUser?.uid ?? null,
      title: title || 'Live Production',
      localNetworkHint: networkHint,
    });

    // Warm runtime room immediately on this server instance so /verify sees it right away
    const runtime = getOrCreateRuntimeRoom(code);
    runtime.networkHint = networkHint;
    runtime.lastActivityAt = new Date().toISOString();
    runtime.lastProducerHeartbeatAt = Date.now();
    if (title) runtime.title = title.slice(0, 80);

    const capabilities = getEffectiveCapabilities(dbUser);
    res.json({ room, capabilities });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create or load production room' });
  }
});

app.get('/api/rooms/discover', async (req, res) => {
  try {
    const networkHint = getNetworkHint(req);
    const liveRooms = Array.from(activeRooms.values())
      .filter((r) => isProducerPresent(r))
      .map((r) => ({
        roomCode: r.roomCode,
        title: r.title,
        activeCameraCount: Array.from(r.clients.values()).filter((c) => c.role === 'camera').length,
        liveActive: r.productionState.isLive,
        sameWifiMatch: Boolean(networkHint && r.networkHint === networkHint),
        lastActivityAt: r.lastActivityAt,
      }));
    res.json({
      networkHint,
      rooms: liveRooms,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to discover active rooms' });
  }
});

app.get('/api/rooms/:roomCode/verify', async (req, res) => {
  const code = String(req.params['roomCode'] || '').replace(/\s+/g, '').toUpperCase();
  if (!code) {
    res.status(400).json({ active: false, error: 'Room code is required.' });
    return;
  }
  const runtime = activeRooms.get(code);
  const producerOnline = Boolean(runtime && isProducerPresent(runtime));
  if (runtime && producerOnline) {
    res.json({
      active: true,
      producerOnline: true,
      roomCode: runtime.roomCode,
      title: runtime.title,
      activeCameraCount: Array.from(runtime.clients.values()).filter((c) => c.role === 'camera')
        .length,
    });
    return;
  }

  try {
    const dbRoom = await getRoomByCode(code);
    if (
      dbRoom &&
      dbRoom.isActive &&
      Date.now() - new Date(dbRoom.lastActivityAt).getTime() < 10 * 60 * 1000
    ) {
      res.status(404).json({
        active: false,
        producerOnline: false,
        crossUrlMismatch: true,
        error: `Room ${code} is active on a different app link (Dev vs Shared URL). Open the exact same FINECAST URL on both phones.`,
      });
      return;
    }
  } catch {
    // Fallback to standard offline message
  }

  res.status(404).json({
    active: false,
    producerOnline: false,
    error: `Room ${code} not found or Producer is offline. Enter the exact 4-digit PIN shown on the Producer screen.`,
  });
});

app.get('/api/rooms/:roomCode', async (req, res) => {
  try {
    const code = String(req.params['roomCode'] || '').trim().toUpperCase();
    const room = await getRoomByCode(code);
    if (!room) {
      res.status(404).json({ error: 'Production room not found.' });
      return;
    }
    const messages = await getRoomMessages(code);
    const preset = await getProductionPreset(code);
    res.json({ room, messages, preset });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load room details' });
  }
});

app.put('/api/rooms/:roomCode/preset', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const code = String(req.params['roomCode'] || '').trim().toUpperCase();
    const { scenesJson, cameraConfigJson, notesText } = req.body as {
      scenesJson?: string;
      cameraConfigJson?: string;
      notesText?: string;
    };
    const saved = await saveProductionPreset({
      roomCode: code,
      scenesJson,
      cameraConfigJson,
      notesText,
    });
    res.json({ preset: saved });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save production preset' });
  }
});

// ============================================================================
// FACEBOOK LIVE INTEGRATION (META GRAPH API + RTMPS RELAY)
// ============================================================================

interface ActiveBroadcast {
  broadcastId: string;
  liveVideoId: string;
  rtmpsUrl: string;
  resolution?: '720p' | '1080p';
  maxDurationSeconds?: number | null;
  limitTimer?: NodeJS.Timeout | null;
  userUid: string;
  title: string;
  startedAt: number;
  ffmpegProcess?: ChildProcessWithoutNullStreams;
  status: 'ready' | 'streaming' | 'stopped' | 'error';
  errorMessage?: string;
}

const activeBroadcasts = new Map<string, ActiveBroadcast>();

function getAppBaseUrl(req: express.Request): string {
  const configured = process.env['APP_URL'];
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

function signOAuthState(uid: string): string {
  const payload = Buffer.from(JSON.stringify({ uid, ts: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', OAUTH_STATE_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOAuthState(state: string): { uid: string; ts: number } | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', OAUTH_STATE_SECRET).update(payload).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid: string;
      ts: number;
    };
    if (Date.now() - parsed.ts > 15 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

app.get('/api/facebook/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const capabilities = getEffectiveCapabilities(dbUser);
    const appConfigured = Boolean(process.env['FACEBOOK_APP_ID'] && process.env['FACEBOOK_APP_SECRET']);
    const conn = await getFacebookConnection(dbUser.id);

    let pages: Array<{ id: string; name: string; category?: string }> = [];
    if (conn?.accessToken) {
      try {
        const fbRes = await fetch(
          `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,category&access_token=${encodeURIComponent(
            conn.accessToken,
          )}`,
        );
        if (fbRes.ok) {
          const data = (await fbRes.json()) as {
            data?: Array<{ id: string; name: string; category?: string }>;
          };
          pages = data.data || [];
        }
      } catch (err) {
        console.error('Failed to fetch FB pages:', err);
      }
    }

    res.json({
      appConfigured,
      planAllowed: capabilities.facebookStreaming,
      connected: Boolean(conn),
      fbUserName: conn?.fbUserName || null,
      selectedPageId: conn?.selectedPageId || null,
      selectedPageName: conn?.selectedPageName || null,
      pages,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load Facebook status' });
  }
});

app.get('/api/facebook/oauth/url', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const capabilities = getEffectiveCapabilities(dbUser);
    if (!capabilities.facebookStreaming) {
      res.status(403).json({
        error: 'Facebook Live broadcasting requires an active Monthly or Lifetime subscription.',
      });
      return;
    }
    const appId = process.env['FACEBOOK_APP_ID'];
    const appSecret = process.env['FACEBOOK_APP_SECRET'];
    if (!appId || !appSecret) {
      res.status(503).json({
        error:
          'Meta Facebook App credentials (FACEBOOK_APP_ID and FACEBOOK_APP_SECRET) are not configured on the server.',
        setupRequired: true,
      });
      return;
    }

    const redirectUri = `${getAppBaseUrl(req)}/api/facebook/oauth/callback`;
    const state = signOAuthState(dbUser.uid);
    const scopes = 'pages_show_list,pages_read_engagement,publish_video';
    const url = `https://www.facebook.com/v20.0/dialog/oauth?client_id=${encodeURIComponent(
      appId,
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(
      state,
    )}&scope=${encodeURIComponent(scopes)}`;

    res.json({ url, redirectUri });
  } catch (error) {
    res.status(500).json({ error: 'Failed to generate Facebook OAuth URL' });
  }
});

app.get('/api/facebook/oauth/callback', async (req, res) => {
  const { code, state, error: fbError } = req.query as {
    code?: string;
    state?: string;
    error?: string;
  };

  if (fbError || !code || !state) {
    res.status(400).send(
      `<html><body style="background:#0B0C0E;color:#F1F5F9;font-family:sans-serif;padding:24px;">
        <h3>Facebook Authentication Cancelled</h3>
        <p>You may close this window and return to FINECAST MEDIA.</p>
        <script>window.opener?.postMessage({ type: 'fb_oauth_error', error: 'Cancelled' }, window.location.origin); window.close();</script>
      </body></html>`,
    );
    return;
  }

  const parsedState = verifyOAuthState(state);
  if (!parsedState) {
    res.status(400).send('Invalid or expired OAuth state.');
    return;
  }

  const appId = process.env['FACEBOOK_APP_ID'];
  const appSecret = process.env['FACEBOOK_APP_SECRET'];
  if (!appId || !appSecret) {
    res.status(503).send('Facebook App credentials missing on server.');
    return;
  }

  try {
    const redirectUri = `${getAppBaseUrl(req)}/api/facebook/oauth/callback`;
    const tokenRes = await fetch(
      `https://graph.facebook.com/v20.0/oauth/access_token?client_id=${encodeURIComponent(
        appId,
      )}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${encodeURIComponent(
        appSecret,
      )}&code=${encodeURIComponent(code)}`,
    );
    const tokenData = (await tokenRes.json()) as { access_token?: string; error?: { message: string } };
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error?.message || 'Token exchange failed');
    }

    const meRes = await fetch(
      `https://graph.facebook.com/v20.0/me?fields=id,name&access_token=${encodeURIComponent(
        tokenData.access_token,
      )}`,
    );
    const meData = (await meRes.json()) as { id?: string; name?: string };

    const dbUser = await getUserByUid(parsedState.uid);
    if (!dbUser) {
      throw new Error('User record not found');
    }

    await saveFacebookConnection({
      userId: dbUser.id,
      fbUserId: meData.id,
      fbUserName: meData.name,
      accessToken: tokenData.access_token,
    });

    res.send(
      `<html><body style="background:#0B0C0E;color:#F1F5F9;font-family:sans-serif;padding:24px;">
        <h3>Facebook Connected Successfully</h3>
        <p>Returning to FINECAST MEDIA...</p>
        <script>
          window.opener?.postMessage({ type: 'fb_oauth_success' }, window.location.origin);
          window.close();
        </script>
      </body></html>`,
    );
  } catch (err) {
    console.error('Facebook OAuth callback failed:', err);
    res.status(500).send('Facebook connection failed. Please check your Meta App settings.');
  }
});

app.post('/api/facebook/page', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const { pageId } = req.body as { pageId?: string };
    if (!pageId) {
      res.status(400).json({ error: 'Page ID is required.' });
      return;
    }
    const conn = await getFacebookConnection(dbUser.id);
    if (!conn) {
      res.status(400).json({ error: 'Connect your Facebook account first.' });
      return;
    }

    const fbRes = await fetch(
      `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(
        conn.accessToken,
      )}`,
    );
    const data = (await fbRes.json()) as {
      data?: Array<{ id: string; name: string; access_token: string }>;
      error?: { message: string };
    };
    const matched = data.data?.find((p) => p.id === pageId);
    if (!matched) {
      res.status(404).json({ error: 'Selected Facebook Page not found or access denied.' });
      return;
    }

    await saveFacebookConnection({
      userId: dbUser.id,
      fbUserId: conn.fbUserId || undefined,
      fbUserName: conn.fbUserName || undefined,
      accessToken: conn.accessToken,
      selectedPageId: matched.id,
      selectedPageName: matched.name,
      selectedPageAccessToken: matched.access_token,
    });

    res.json({ selectedPageId: matched.id, selectedPageName: matched.name });
  } catch (error) {
    res.status(500).json({ error: 'Failed to select Facebook Page' });
  }
});

app.delete('/api/facebook/disconnect', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    await deleteFacebookConnection(dbUser.id);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to disconnect Facebook account' });
  }
});

app.post('/api/facebook/broadcast/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const capabilities = getEffectiveCapabilities(dbUser);
    if (!capabilities.facebookStreaming) {
      res.status(403).json({
        error: `Your 7-day free Facebook Live trial for ${dbUser.email} has ended. Subscribe to the Monthly Plan (KSh 1,500/mo) or Lifetime Plan (KSh 5,000) to continue streaming live to Facebook.`,
        trialExpired: true,
      });
      return;
    }

    const {
      mode = 'oauth',
      serverUrl,
      streamKey,
      title,
      description,
      resolution = '720p',
    } = req.body as {
      mode?: 'oauth' | 'rtmp';
      serverUrl?: string;
      streamKey?: string;
      title?: string;
      description?: string;
      resolution?: '720p' | '1080p';
    };
    const cleanTitle = (title || 'FineCast Media Live Broadcast').trim();
    const cleanDesc = (description || 'Broadcast live with FineCast Media').trim();
    const cleanResolution: '720p' | '1080p' = resolution === '1080p' ? '1080p' : '720p';

    let rtmpsUrl = '';
    let liveVideoId = 'rtmp-direct';

    if (mode === 'rtmp') {
      const cleanServer = (serverUrl || 'rtmps://live-api-s.facebook.com:443/rtmp/').trim();
      const cleanKey = (streamKey || '').trim();
      if (!cleanKey || /[\s\u0000-\u001F]/.test(cleanKey)) {
        res.status(400).json({ error: 'Please enter a valid Facebook Live Stream Key (no spaces).' });
        return;
      }
      if (/^rtmps?:\/\/[^\s\u0000-\u001F]+$/i.test(cleanKey)) {
        rtmpsUrl = cleanKey;
      } else {
        if (!/^rtmps?:\/\/[^\s\u0000-\u001F]+$/i.test(cleanServer)) {
          res.status(400).json({ error: 'Please enter a valid Facebook RTMPS Server URL (starting with rtmps://).' });
          return;
        }
        rtmpsUrl = `${cleanServer.replace(/\/+$/, '')}/${cleanKey.replace(/^\/+/, '')}`;
      }
    } else {
      const conn = await getFacebookConnection(dbUser.id);
      if (!conn || !conn.selectedPageId || !conn.selectedPageAccessToken) {
        res.status(400).json({
          error:
            'Please connect your Facebook Page OR switch to Stream Key mode and enter your Facebook Stream Key.',
        });
        return;
      }

      const graphRes = await fetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(conn.selectedPageId)}/live_videos`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'LIVE_NOW',
            title: cleanTitle,
            description: cleanDesc,
            access_token: conn.selectedPageAccessToken,
          }),
        },
      );
      const graphData = (await graphRes.json()) as {
        id?: string;
        secure_stream_url?: string;
        stream_url?: string;
        error?: { message: string };
      };

      const graphRtmp = graphData.secure_stream_url || graphData.stream_url;
      if (!graphRes.ok || !graphData.id || !graphRtmp) {
        res.status(502).json({
          error:
            graphData.error?.message ||
            'Meta Live Video API rejected the broadcast request. Verify publish_video permissions and Page eligibility.',
        });
        return;
      }
      rtmpsUrl = graphRtmp;
      liveVideoId = graphData.id;
    }

    const broadcastId = crypto.randomUUID();
    activeBroadcasts.set(broadcastId, {
      broadcastId,
      liveVideoId,
      rtmpsUrl,
      resolution: cleanResolution,
      maxDurationSeconds: capabilities.maxFacebookLiveSeconds ?? null,
      limitTimer: null,
      userUid: dbUser.uid,
      title: cleanTitle,
      startedAt: Date.now(),
      status: 'ready',
    });

    res.json({
      broadcastId,
      liveVideoId,
      status: 'ready',
      maxDurationSeconds: capabilities.maxFacebookLiveSeconds ?? null,
      trialActive: Boolean(capabilities.trialActive),
      trialDaysRemaining: capabilities.trialDaysRemaining ?? 0,
    });
  } catch (error) {
    console.error('Failed to start Facebook broadcast:', error);
    res.status(500).json({ error: 'Failed to initialize Facebook Live broadcast' });
  }
});

app.post('/api/facebook/broadcast/stop', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const { broadcastId } = req.body as { broadcastId?: string };
    if (!broadcastId) {
      res.status(400).json({ error: 'Missing broadcastId' });
      return;
    }

    const session = activeBroadcasts.get(broadcastId);
    if (!session || session.userUid !== dbUser.uid) {
      res.status(404).json({ error: 'Broadcast session not found' });
      return;
    }

    if (session.ffmpegProcess) {
      try {
        session.ffmpegProcess.stdin.end();
        session.ffmpegProcess.kill('SIGTERM');
      } catch {
        // Ignore cleanup errors
      }
    }
    session.status = 'stopped';

    const conn = await getFacebookConnection(dbUser.id);
    if (session.liveVideoId !== 'rtmp-direct' && conn?.selectedPageAccessToken) {
      try {
        await fetch(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(
            session.liveVideoId,
          )}?end_live_video=true&access_token=${encodeURIComponent(conn.selectedPageAccessToken)}`,
          { method: 'POST' },
        );
      } catch (err) {
        console.error('Failed to end Meta live_video:', err);
      }
    }

    activeBroadcasts.delete(broadcastId);
    res.json({ ok: true, status: 'stopped' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to stop broadcast' });
  }
});

// ============================================================================
// ADMIN DASHBOARD ROUTES (ROLE-BASED AUTHORIZATION)
// ============================================================================

app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const overview = await getAdminOverview();
    const liveRoomsSnapshot = Array.from(activeRooms.values()).map((rm) => ({
      roomCode: rm.roomCode,
      title: rm.title,
      producerOnline: isProducerPresent(rm),
      cameraCount: Array.from(rm.clients.values()).filter((c) => c.role === 'camera').length,
      directorCount: Array.from(rm.clients.values()).filter((c) => c.role === 'director').length,
      totalClients: rm.clients.size,
      recordingActive: rm.productionState.isRecording,
      liveActive: rm.productionState.isLive,
      programSource: rm.productionState.programSource,
      lastActivityAt: rm.lastActivityAt,
    }));

    const enrichedRooms = overview.rooms.map((r) => {
      const rt = activeRooms.get(r.roomCode);
      if (!rt) return r;
      return {
        ...r,
        activeCameraCount: Array.from(rt.clients.values()).filter((c) => c.role === 'camera').length,
        recordingActive: rt.productionState.isRecording,
        liveActive: rt.productionState.isLive,
      };
    });

    res.json({
      ...overview,
      rooms: enrichedRooms,
      liveRooms: liveRoomsSnapshot,
      activeBroadcastCount: Array.from(activeBroadcasts.values()).filter(
        (b) => b.status === 'streaming',
      ).length,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load admin overview' });
  }
});

app.patch('/api/admin/messages/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const msgId = Number(req.params['id']);
    if (!Number.isInteger(msgId)) {
      res.status(400).json({ error: 'Invalid message ID' });
      return;
    }
    const { status, adminReply } = req.body as {
      status?: 'unread' | 'read' | 'resolved';
      adminReply?: string | null;
    };
    const updated = await updateAdminMessage(msgId, { status, adminReply });
    if (!updated) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }
    res.json({ messageRecord: updated });
  } catch {
    res.status(500).json({ error: 'Failed to update message' });
  }
});

app.delete('/api/admin/messages/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const msgId = Number(req.params['id']);
    if (!Number.isInteger(msgId)) {
      res.status(400).json({ error: 'Invalid message ID' });
      return;
    }
    await deleteAdminMessage(msgId);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete message' });
  }
});

app.patch('/api/admin/reviews/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const reviewId = Number(req.params['id']);
    if (!Number.isInteger(reviewId)) {
      res.status(400).json({ error: 'Invalid review ID' });
      return;
    }
    const { publishedToWebsite } = req.body as { publishedToWebsite?: boolean };
    if (typeof publishedToWebsite !== 'boolean') {
      res.status(400).json({ error: 'publishedToWebsite boolean required' });
      return;
    }
    const updated = await publishAppReviewByAdmin({
      id: reviewId,
      publishedToWebsite,
      adminUid: req.user!.uid,
    });
    if (!updated) {
      res.status(404).json({ error: 'Review not found' });
      return;
    }
    res.json({ review: updated });
  } catch {
    res.status(500).json({ error: 'Failed to update review visibility' });
  }
});

app.delete('/api/admin/reviews/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const reviewId = Number(req.params['id']);
    if (!Number.isInteger(reviewId)) {
      res.status(400).json({ error: 'Invalid review ID' });
      return;
    }
    await deleteAppReviewByAdmin(reviewId);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete review' });
  }
});

app.post('/api/admin/payments/:id/verify', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const paymentId = Number(req.params['id']);
    const { action, adminNote } = req.body as { action?: string; adminNote?: string };
    if (!Number.isInteger(paymentId) || (action !== 'approve' && action !== 'reject')) {
      res.status(400).json({ error: 'Invalid verification request.' });
      return;
    }

    const updated = await verifyPaymentByAdmin({
      paymentId,
      adminUid: req.user!.uid,
      action,
      adminNote,
    });
    if (!updated) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    res.json({ payment: updated });
  } catch (error) {
    res.status(500).json({ error: 'Failed to verify payment' });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const userId = Number(req.params['id']);
    if (!Number.isInteger(userId)) {
      res.status(400).json({ error: 'Invalid user ID' });
      return;
    }
    const { suspended, plan, subscriptionStatus, role } = req.body as {
      suspended?: boolean;
      plan?: SubscriptionPlan;
      subscriptionStatus?: 'active' | 'expired' | 'suspended';
      role?: 'user' | 'admin';
    };

    const updated = await updateUserByAdmin(userId, {
      suspended,
      plan,
      subscriptionStatus,
      role,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: updated });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user' });
  }
});

app.put('/api/admin/site-settings', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { settings } = req.body as { settings?: Record<string, string> };
    if (!settings || typeof settings !== 'object') {
      res.status(400).json({ error: 'Invalid settings payload' });
      return;
    }
    const cleanEntries: Record<string, string> = {};
    for (const [k, v] of Object.entries(settings)) {
      if (typeof k === 'string' && typeof v === 'string') {
        cleanEntries[k.slice(0, 80)] = v.slice(0, 15000);
      }
    }
    const updated = await updateSiteSettings(cleanEntries);
    res.json({ settings: updated });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update site settings' });
  }
});

// ============================================================================
// NATIVE APP INSTALLERS (.APK FOR ANDROID & .EXE/.MSIX FOR WINDOWS PC)
// ============================================================================

const INSTALLERS_DIR = path.resolve(process.cwd(), 'public', 'downloads');
const INSTALLER_FILES: Record<'android' | 'pc', { filename: string; contentType: string }> = {
  android: {
    filename: 'finecast-media-android.apk',
    contentType: 'application/vnd.android.package-archive',
  },
  pc: {
    filename: 'finecast-media-pc-setup.exe',
    contentType: 'application/vnd.microsoft.portable-executable',
  },
};

function getUploadedInstallerMeta(platform: 'android' | 'pc') {
  const spec = INSTALLER_FILES[platform];
  const filePath = path.join(INSTALLERS_DIR, spec.filename);
  if (!fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size < 1024) return null;
  return {
    filePath,
    filename: spec.filename,
    contentType: spec.contentType,
    sizeBytes: stat.size,
  };
}

app.get('/api/download/installer/status', async (_req, res) => {
  try {
    const settings = await getSiteSettings();
    const androidFile = getUploadedInstallerMeta('android');
    const pcFile = getUploadedInstallerMeta('pc');
    const androidUrl = (settings['androidApkUrl'] || '').trim();
    const pcUrl = (settings['windowsExeUrl'] || '').trim();

    res.json({
      android: {
        ready: Boolean(androidFile || /^https?:\/\//i.test(androidUrl)),
        source: androidFile ? 'server' : /^https?:\/\//i.test(androidUrl) ? 'external' : 'pwa',
        downloadUrl: androidFile ? '/api/download/installer/android' : androidUrl || null,
        sizeBytes: androidFile?.sizeBytes || null,
        fileName: androidFile?.filename || 'finecast-media-android.apk',
      },
      pc: {
        ready: Boolean(pcFile || /^https?:\/\//i.test(pcUrl)),
        source: pcFile ? 'server' : /^https?:\/\//i.test(pcUrl) ? 'external' : 'pwa',
        downloadUrl: pcFile ? '/api/download/installer/pc' : pcUrl || null,
        sizeBytes: pcFile?.sizeBytes || null,
        fileName: pcFile?.filename || 'finecast-media-pc-setup.exe',
      },
    });
  } catch {
    res.status(500).json({ error: 'Failed to inspect installer availability' });
  }
});

async function serveInstallerDownload(rawPlatform: string, res: express.Response) {
  if (rawPlatform !== 'android' && rawPlatform !== 'pc') {
    res.status(400).json({ error: 'Unsupported installer platform' });
    return;
  }

  const localMeta = getUploadedInstallerMeta(rawPlatform);
  if (localMeta) {
    res.setHeader('Content-Type', localMeta.contentType);
    res.setHeader('Content-Length', String(localMeta.sizeBytes));
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Disposition');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.download(localMeta.filePath, localMeta.filename);
    return;
  }

  const settings = await getSiteSettings();
  const externalUrl = (
    rawPlatform === 'android' ? settings['androidApkUrl'] || '' : settings['windowsExeUrl'] || ''
  ).trim();
  if (/^https?:\/\//i.test(externalUrl)) {
    res.redirect(302, externalUrl);
    return;
  }

  res.status(404).json({
    error: 'No standalone native binary uploaded yet. Please install via browser App mode.',
  });
}

app.get('/api/download/installer/:platform', async (req, res) => {
  const rawPlatform = String(req.params['platform'] || '').toLowerCase();
  await serveInstallerDownload(rawPlatform, res);
});

app.get('/downloads/finecast-studios-android.apk', async (_req, res) => {
  await serveInstallerDownload('android', res);
});

app.get('/downloads/finecast-studios-windows-setup.exe', async (_req, res) => {
  await serveInstallerDownload('pc', res);
});

app.put(
  '/api/admin/installer-file/:platform',
  requireAuth,
  requireAdmin,
  express.raw({ type: '*/*', limit: '150mb' }),
  (req, res) => {
    try {
      const rawPlatform = String(req.params['platform'] || '').toLowerCase();
      if (rawPlatform !== 'android' && rawPlatform !== 'pc') {
        res.status(400).json({ error: 'Platform must be android or pc.' });
        return;
      }

      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length < 1024) {
        res.status(400).json({ error: 'Uploaded installer file is empty or too small.' });
        return;
      }

      // Validate file magic bytes so broken text/html files cannot be uploaded as .apk or .exe
      const isZipOrApk = buf[0] === 0x50 && buf[1] === 0x4b; // PK
      const isPeExe = buf[0] === 0x4d && buf[1] === 0x5a; // MZ
      if (rawPlatform === 'android' && !isZipOrApk) {
        res.status(400).json({ error: 'Invalid Android .apk package file.' });
        return;
      }
      if (rawPlatform === 'pc' && !isPeExe && !isZipOrApk) {
        res.status(400).json({ error: 'Invalid Windows .exe or .msix installer file.' });
        return;
      }

      fs.mkdirSync(INSTALLERS_DIR, { recursive: true });
      const spec = INSTALLER_FILES[rawPlatform];
      const outPath = path.join(INSTALLERS_DIR, spec.filename);
      fs.writeFileSync(outPath, buf);

      res.json({
        ok: true,
        platform: rawPlatform,
        filename: spec.filename,
        sizeBytes: buf.length,
      });
    } catch (error) {
      console.error('Installer upload failed:', error);
      res.status(500).json({ error: 'Failed to store installer package.' });
    }
  },
);

app.delete('/api/admin/installer-file/:platform', requireAuth, requireAdmin, (req, res) => {
  const rawPlatform = String(req.params['platform'] || '').toLowerCase();
  if (rawPlatform !== 'android' && rawPlatform !== 'pc') {
    res.status(400).json({ error: 'Platform must be android or pc.' });
    return;
  }
  const spec = INSTALLER_FILES[rawPlatform];
  const filePath = path.join(INSTALLERS_DIR, spec.filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  res.json({ ok: true });
});

// ============================================================================
// RECORDING MP4 TRANSCODE / REMUX PIPELINE (Chunked Upload -> Universal MP4)
// ============================================================================

interface Mp4Job {
  id: string;
  inputPath: string;
  outputPath: string | null;
  fileName: string;
  totalBytes: number;
  createdAt: number;
}

const MAX_MP4_UPLOAD_BYTES = 600 * 1024 * 1024;
const MP4_JOB_TTL_MS = 30 * 60 * 1000;
const mp4Jobs = new Map<string, Mp4Job>();

function cleanupMp4Job(jobId: string) {
  const job = mp4Jobs.get(jobId);
  if (!job) return;
  mp4Jobs.delete(jobId);
  if (job.inputPath) {
    fs.promises.unlink(job.inputPath).catch(() => {});
  }
  if (job.outputPath) {
    fs.promises.unlink(job.outputPath).catch(() => {});
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [id, job] of mp4Jobs.entries()) {
    if (now - job.createdAt > MP4_JOB_TTL_MS) {
      cleanupMp4Job(id);
    }
  }
}, 60_000).unref();

async function probeMediaStreams(inputPath: string): Promise<{
  videoCodec: string | null;
  pixFmt: string | null;
  hasAudio: boolean;
  audioCodec: string | null;
}> {
  return new Promise((resolve) => {
    const proc = spawn('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name,pix_fmt',
      '-of',
      'json',
      inputPath,
    ]);
    let out = '';
    proc.stdout.on('data', (d) => {
      out += d.toString();
    });
    proc.on('close', () => {
      try {
        const parsed = JSON.parse(out) as {
          streams?: Array<{ codec_type?: string; codec_name?: string; pix_fmt?: string }>;
        };
        const streams = parsed.streams || [];
        const v = streams.find((s) => s.codec_type === 'video');
        const a = streams.find((s) => s.codec_type === 'audio');
        resolve({
          videoCodec: v?.codec_name || null,
          pixFmt: v?.pix_fmt || null,
          hasAudio: Boolean(a),
          audioCodec: a?.codec_name || null,
        });
      } catch {
        resolve({ videoCodec: null, pixFmt: null, hasAudio: true, audioCodec: null });
      }
    });
    proc.on('error', () => {
      resolve({ videoCodec: null, pixFmt: null, hasAudio: true, audioCodec: null });
    });
  });
}

async function runFfmpegCommand(args: string[]): Promise<{ ok: boolean; errText: string }> {
  return new Promise((resolve) => {
    const proc = spawn(FFMPEG_BIN, args);
    let errText = '';
    proc.stderr.on('data', (d) => {
      errText += d.toString();
      if (errText.length > 4000) errText = errText.slice(-4000);
    });
    proc.on('close', (code) => {
      resolve({ ok: code === 0, errText });
    });
    proc.on('error', (err) => {
      resolve({ ok: false, errText: err.message });
    });
  });
}

async function convertWebmToUniversalMp4(
  inputPath: string,
  outputPath: string,
): Promise<{ ok: boolean; errText: string }> {
  const probe = await probeMediaStreams(inputPath);

  // Fast sub-second remux when browser already supplied compliant H.264 (yuv420p) + AAC MP4
  if (
    inputPath.toLowerCase().endsWith('.mp4') &&
    probe.videoCodec === 'h264' &&
    (!probe.pixFmt || probe.pixFmt === 'yuv420p') &&
    (!probe.hasAudio || probe.audioCodec === 'aac')
  ) {
    const fastCopy = await runFfmpegCommand([
      '-y',
      '-i',
      inputPath,
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      outputPath,
    ]);
    if (fastCopy.ok) {
      return fastCopy;
    }
  }

  const audioArgs = probe.hasAudio
    ? ['-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '128k', '-af', 'aresample=async=1']
    : ['-an'];

  // Transcode to universal mobile-compatible H.264 Baseline Level 4.0 + CFR 30fps + AAC 48kHz
  // with negative-timestamp clamping and synchronized A/V streams.
  return await runFfmpegCommand([
    '-y',
    '-fflags',
    '+genpts+discardcorrupt',
    '-avoid_negative_ts',
    'make_zero',
    '-i',
    inputPath,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '22',
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'baseline',
    '-level',
    '4.0',
    '-vf',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-fps_mode',
    'cfr',
    '-r',
    '30',
    '-g',
    '60',
    '-keyint_min',
    '30',
    '-sc_threshold',
    '0',
    '-max_muxing_queue_size',
    '2048',
    ...audioArgs,
    '-shortest',
    '-movflags',
    '+faststart',
    outputPath,
  ]);
}

app.post('/api/recordings/mp4/start', async (req, res) => {
  try {
    const { fileName } = (req.body || {}) as { fileName?: string };
    const safeName =
      typeof fileName === 'string' && fileName.trim()
        ? fileName.trim().replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.(webm|mkv|mov|mp4)$/i, '') + '.mp4'
        : `finecast-${Date.now()}.mp4`;

    const jobId = crypto.randomUUID();
    const inputPath = path.join(os.tmpdir(), `finecast-in-${jobId}.webm`);
    await fs.promises.writeFile(inputPath, Buffer.alloc(0));

    mp4Jobs.set(jobId, {
      id: jobId,
      inputPath,
      outputPath: null,
      fileName: safeName,
      totalBytes: 0,
      createdAt: Date.now(),
    });

    res.json({ jobId, fileName: safeName });
  } catch (error) {
    console.error('MP4 start error:', error);
    res.status(500).json({ error: 'Failed to initialize MP4 converter.' });
  }
});

app.post(
  '/api/recordings/mp4/chunk/:jobId',
  express.raw({ type: 'application/octet-stream', limit: '6mb' }),
  async (req, res) => {
    const jobId = String(req.params.jobId || '');
    if (!/^[a-zA-Z0-9-]+$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID' });
      return;
    }
    const job = mp4Jobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Conversion session expired or not found.' });
      return;
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (job.totalBytes + buf.length > MAX_MP4_UPLOAD_BYTES) {
      cleanupMp4Job(jobId);
      res.status(413).json({ error: 'Video exceeds maximum 600 MB conversion size.' });
      return;
    }
    try {
      await fs.promises.appendFile(job.inputPath, buf);
      job.totalBytes += buf.length;
      res.json({ ok: true, receivedBytes: job.totalBytes });
    } catch (error) {
      cleanupMp4Job(jobId);
      res.status(500).json({ error: 'Failed writing video chunk.' });
    }
  },
);

app.post('/api/recordings/mp4/finish/:jobId', async (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!/^[a-zA-Z0-9-]+$/.test(jobId)) {
    res.status(400).json({ error: 'Invalid job ID' });
    return;
  }
  const job = mp4Jobs.get(jobId);
  if (!job) {
    res.status(404).json({ error: 'Conversion session expired or not found.' });
    return;
  }

  const outputPath = path.join(os.tmpdir(), `finecast-out-${jobId}.mp4`);
  try {
    const transcodeRes = await convertWebmToUniversalMp4(job.inputPath, outputPath);
    if (!transcodeRes.ok) {
      console.error('MP4 FFmpeg conversion failed:', transcodeRes.errText);
      cleanupMp4Job(jobId);
      res.status(500).json({ error: 'Video could not be converted to MP4.' });
      return;
    }

    job.outputPath = outputPath;
    job.createdAt = Date.now();
    // Delete input WebM immediately to save temp disk/RAM
    fs.promises.unlink(job.inputPath).catch(() => {});

    res.json({
      ok: true,
      downloadUrl: `/api/recordings/mp4/download/${encodeURIComponent(jobId)}`,
      fileName: job.fileName,
    });
  } catch (error) {
    console.error('MP4 finish error:', error);
    cleanupMp4Job(jobId);
    res.status(500).json({ error: 'MP4 conversion failed.' });
  }
});

app.get('/api/recordings/mp4/download/:jobId', (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!/^[a-zA-Z0-9-]+$/.test(jobId)) {
    res.status(400).send('Invalid download link');
    return;
  }
  const job = mp4Jobs.get(jobId);
  if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
    res.status(404).send('Converted MP4 file has expired. Please convert or record again.');
    return;
  }
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(job.outputPath, job.fileName);
});

app.delete('/api/recordings/mp4/:jobId', (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (/^[a-zA-Z0-9-]+$/.test(jobId)) {
    cleanupMp4Job(jobId);
  }
  res.json({ ok: true });
});

// ============================================================================
// HTTP SERVER + REAL-TIME WEBSOCKET SIGNALING & RTMP STREAMING
// ============================================================================

const server = http.createServer(app);
const studioWss = new WebSocketServer({ noServer: true });
const rtmpWss = new WebSocketServer({ noServer: true });
const mp4Wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
const adminWss = new WebSocketServer({ noServer: true });
const adminWsClients = new Set<WebSocket>();

function broadcastToAdmin(payload: unknown) {
  if (adminWsClients.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const client of adminWsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

adminWss.on('connection', async (ws, request) => {
  try {
    const reqUrl = new URL(request.url || '/ws/admin', `http://${request.headers.host || 'localhost'}`);
    const token = reqUrl.searchParams.get('token') || '';
    if (!token) {
      ws.close(4001, 'Missing auth token');
      return;
    }
    const decoded = await adminAuth.verifyIdToken(token);
    const dbUser = await getOrCreateUser(
      decoded.uid,
      decoded.email || `${decoded.uid}@finecast.local`,
      (decoded.name as string | undefined) || null,
    );
    if (!dbUser || dbUser.role !== 'admin') {
      ws.close(4003, 'Administrator access required');
      return;
    }
    adminWsClients.add(ws);
    ws.send(JSON.stringify({ type: 'admin:connected', email: dbUser.email }));
    ws.on('close', () => {
      adminWsClients.delete(ws);
    });
    ws.on('error', () => {
      adminWsClients.delete(ws);
    });
  } catch {
    ws.close(4001, 'Unauthorized');
  }
});

interface StudioClient {
  ws: WebSocket;
  clientId: string;
  role: 'producer' | 'camera' | 'director';
  roomCode: string;
  slot?: number; // 1, 2, 3, 4 for cameras
  deviceName?: string;
  facingMode?: string;
  resolution?: string;
  battery?: number | null;
  temperature?: number | null;
  ownerUid?: string | null;
  displayName?: string;
}

interface RoomRuntime {
  roomCode: string;
  title: string;
  networkHint: string;
  lastActivityAt: string;
  lastProducerHeartbeatAt: number;
  cleanupTimer?: NodeJS.Timeout | null;
  ownerUid: string | null;
  reserveLocalCam1: boolean;
  clients: Map<string, StudioClient>;
  overlayState: BroadcastOverlayConfig;
  productionState: {
    previewSource: string;
    programSource: string;
    isRecording: boolean;
    recordingSeconds: number;
    isLive: boolean;
    afv: boolean;
    audioSourceMode?: 'afv' | 'mix' | 'producer_mic' | 'cam1' | 'cam2' | 'cam3' | 'cam4';
    masterVolume: number;
    cameraVolumes: Record<string, number>;
    cameraMutes: Record<string, boolean>;
    activeSceneName: string;
  };
}

const PRODUCER_GRACE_MS = 45_000;
const activeRooms = new Map<string, RoomRuntime>();

function isProducerPresent(room: RoomRuntime): boolean {
  if (Array.from(room.clients.values()).some((c) => c.role === 'producer')) {
    return true;
  }
  return Date.now() - room.lastProducerHeartbeatAt < PRODUCER_GRACE_MS;
}

function sanitizeOverlayUpdate(
  raw: unknown,
  current: BroadcastOverlayConfig,
): BroadcastOverlayConfig {
  if (!raw || typeof raw !== 'object') return current;
  const src = raw as Record<string, unknown>;
  const cleanImageUrl = (val: unknown, fallback: string | null): string | null => {
    if (val === null) return null;
    if (typeof val === 'string' && val.startsWith('data:image/') && val.length <= 1_500_000) {
      return val;
    }
    return fallback;
  };
  const cleanHex = (val: unknown, fallback: string): string =>
    typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val) ? val : fallback;

  return {
    enabled: typeof src['enabled'] === 'boolean' ? src['enabled'] : current.enabled,
    title: typeof src['title'] === 'string' ? src['title'].slice(0, 120) : current.title,
    subtitle: typeof src['subtitle'] === 'string' ? src['subtitle'].slice(0, 140) : current.subtitle,
    runningText:
      typeof src['runningText'] === 'string'
        ? src['runningText'].slice(0, 500)
        : current.runningText,
    showClock: typeof src['showClock'] === 'boolean' ? src['showClock'] : current.showClock,
    accentColor: cleanHex(src['accentColor'], current.accentColor),
    tickerBgColor: cleanHex(src['tickerBgColor'], current.tickerBgColor || '#0A0C10'),
    clockBgColor: cleanHex(src['clockBgColor'], current.clockBgColor || '#C90A24'),
    cardBgColor: cleanHex(src['cardBgColor'], current.cardBgColor || '#0F1218'),
    topRightTag:
      typeof src['topRightTag'] === 'string'
        ? src['topRightTag'].slice(0, 60)
        : current.topRightTag || '',
    topRightTagBgColor: cleanHex(
      src['topRightTagBgColor'],
      current.topRightTagBgColor || '#C90A24',
    ),
    logoDataUrl:
      'logoDataUrl' in src ? cleanImageUrl(src['logoDataUrl'], current.logoDataUrl) : current.logoDataUrl,
    customLowerThirdUrl:
      'customLowerThirdUrl' in src
        ? cleanImageUrl(src['customLowerThirdUrl'], current.customLowerThirdUrl)
        : current.customLowerThirdUrl,
    useCustomLowerThird:
      typeof src['useCustomLowerThird'] === 'boolean'
        ? src['useCustomLowerThird']
        : current.useCustomLowerThird,
  };
}

function getOrCreateRuntimeRoom(roomCode: string): RoomRuntime {
  const code = roomCode.replace(/\s+/g, '').toUpperCase();
  let room = activeRooms.get(code);
  if (!room) {
    room = {
      roomCode: code,
      title: 'Live Production',
      networkHint: '',
      lastActivityAt: new Date().toISOString(),
      lastProducerHeartbeatAt: Date.now(),
      cleanupTimer: null,
      ownerUid: null,
      reserveLocalCam1: true,
      clients: new Map(),
      overlayState: { ...DEFAULT_OVERLAY },
      productionState: {
        previewSource: 'cam1',
        programSource: 'cam1',
        isRecording: false,
        recordingSeconds: 0,
        isLive: false,
        afv: true,
        audioSourceMode: 'afv',
        masterVolume: 85,
        cameraVolumes: { cam1: 85, cam2: 85, cam3: 85, cam4: 85 },
        cameraMutes: { cam1: false, cam2: false, cam3: false, cam4: false },
        activeSceneName: 'Default Switch',
      },
    };
    activeRooms.set(code, room);
  }
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  return room;
}

function broadcastRoomRoster(room: RoomRuntime) {
  room.lastActivityAt = new Date().toISOString();
  const cameras = Array.from(room.clients.values())
    .filter((c) => c.role === 'camera')
    .sort((a, b) => (a.slot || 99) - (b.slot || 99))
    .map((c) => ({
      clientId: c.clientId,
      slot: c.slot,
      deviceName: c.deviceName || `Camera ${c.slot}`,
      facingMode: c.facingMode || 'environment',
      resolution: c.resolution || '720p',
      battery: c.battery ?? null,
      temperature: c.temperature ?? null,
    }));

  const producers = Array.from(room.clients.values()).filter((c) => c.role === 'producer').length;
  const directorClients = Array.from(room.clients.values()).filter((c) => c.role === 'director');
  const directors = directorClients.length;
  const directorIds = directorClients.map((c) => c.clientId);

  const payload = JSON.stringify({
    type: 'room:roster',
    roomCode: room.roomCode,
    cameras,
    producers,
    directors,
    directorIds,
    productionState: room.productionState,
    overlayState: room.overlayState,
  });

  for (const client of room.clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }

  void updateRoomActivity(room.roomCode, {
    activeCameraCount: cameras.length,
    recordingActive: room.productionState.isRecording,
    liveActive: room.productionState.isLive,
  });
}

async function resolveRoomLimits(ownerUid: string | null) {
  if (!ownerUid) {
    return PLAN_DETAILS.free;
  }
  try {
    const dbUser = await getUserByUid(ownerUid);
    return getEffectiveCapabilities(dbUser);
  } catch {
    return PLAN_DETAILS.free;
  }
}

studioWss.on('connection', (ws, req) => {
  const clientId = crypto.randomUUID();
  const clientNetworkHint = getNetworkHintFromHeaders(req.headers, req.socket.remoteAddress);
  let joinedClient: StudioClient | null = null;

  ws.on('message', async (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(msg['type'] || '');

    if (type === 'ping') {
      if (joinedClient?.role === 'producer') {
        const runtime = activeRooms.get(joinedClient.roomCode);
        if (runtime) runtime.lastProducerHeartbeatAt = Date.now();
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'pong' }));
      }
      return;
    }

    if (type === 'room:join') {
      const roomCode = String(msg['roomCode'] || '').replace(/\s+/g, '').toUpperCase();
      const role = msg['role'] as 'producer' | 'camera' | 'director';
      if (!roomCode || !['producer', 'camera', 'director'].includes(role)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid room code or studio role.' }));
        return;
      }

      let runtime: RoomRuntime;
      if (role === 'producer') {
        runtime = getOrCreateRuntimeRoom(roomCode);
        runtime.networkHint = clientNetworkHint;
        runtime.lastActivityAt = new Date().toISOString();
        runtime.lastProducerHeartbeatAt = Date.now();
        if (typeof msg['title'] === 'string' && msg['title'].trim()) {
          runtime.title = msg['title'].trim().slice(0, 80);
        }
        if (typeof msg['reserveLocalCam1'] === 'boolean') {
          runtime.reserveLocalCam1 = msg['reserveLocalCam1'];
        }
      } else {
        const existing = activeRooms.get(roomCode);
        const producerOnline = Boolean(existing && isProducerPresent(existing));
        if (!existing || !producerOnline) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'ROOM_NOT_FOUND',
              message: `Room ${roomCode} not found or Producer is offline. Check the 4-digit PIN on the Producer screen.`,
            }),
          );
          return;
        }
        runtime = existing;
      }

      // Verify optional Firebase token if provided by producer
      let verifiedUid: string | null = null;
      if (typeof msg['idToken'] === 'string' && msg['idToken']) {
        try {
          const decoded = await adminAuth.verifyIdToken(msg['idToken']);
          verifiedUid = decoded.uid;
        } catch {
          verifiedUid = null;
        }
      }

      if (role === 'producer') {
        if (verifiedUid) {
          runtime.ownerUid = verifiedUid;
        } else if (!runtime.ownerUid) {
          const dbRoom = await getRoomByCode(roomCode);
          runtime.ownerUid = dbRoom?.ownerUid || null;
        }
      } else if (!runtime.ownerUid) {
        const dbRoom = await getRoomByCode(roomCode);
        if (dbRoom?.ownerUid) {
          runtime.ownerUid = dbRoom.ownerUid;
        }
      }

      const limits = await resolveRoomLimits(runtime.ownerUid);

      let assignedSlot: number | undefined;
      if (role === 'camera') {
        const existingCameras = Array.from(runtime.clients.values()).filter((c) => c.role === 'camera');
        const activeTotalCameras = existingCameras.length + (runtime.reserveLocalCam1 ? 1 : 0);
        if (activeTotalCameras >= limits.maxCameras) {
          const rejectPayload = {
            type: 'error',
            code: 'CAMERA_LIMIT_REACHED',
            plan: limits.plan,
            maxCameras: limits.maxCameras,
            message:
              limits.plan === 'free'
                ? 'Camera limit reached (maximum 4 cameras supported).'
                : `Camera limit reached for your ${limits.plan} plan (max ${limits.maxCameras} cameras).`,
          };
          ws.send(JSON.stringify(rejectPayload));

          // Also notify Producer in the room
          for (const c of runtime.clients.values()) {
            if (c.role === 'producer' && c.ws.readyState === WebSocket.OPEN) {
              c.ws.send(
                JSON.stringify({
                  type: 'camera:rejected',
                  reason: rejectPayload.message,
                  plan: limits.plan,
                }),
              );
            }
          }
          return;
        }

        const usedSlots = new Set(existingCameras.map((c) => c.slot));
        const startSlot = runtime.reserveLocalCam1 ? 2 : 1;
        for (let s = startSlot; s <= limits.maxCameras; s++) {
          if (!usedSlots.has(s)) {
            assignedSlot = s;
            break;
          }
        }
        if (!assignedSlot && !runtime.reserveLocalCam1 && !usedSlots.has(1)) {
          assignedSlot = 1;
        }
        if (!assignedSlot) assignedSlot = existingCameras.length + (runtime.reserveLocalCam1 ? 2 : 1);
      }

      joinedClient = {
        ws,
        clientId,
        role,
        roomCode,
        slot: assignedSlot,
        deviceName: typeof msg['deviceName'] === 'string' ? msg['deviceName'] : undefined,
        facingMode: typeof msg['facingMode'] === 'string' ? msg['facingMode'] : 'environment',
        resolution: typeof msg['resolution'] === 'string' ? msg['resolution'] : '720p',
        battery: typeof msg['battery'] === 'number' ? msg['battery'] : null,
        temperature: typeof msg['temperature'] === 'number' ? msg['temperature'] : null,
        ownerUid: verifiedUid,
        displayName: typeof msg['displayName'] === 'string' ? msg['displayName'] : role.toUpperCase(),
      };

      runtime.clients.set(clientId, joinedClient);

      // Load historical chat messages from PostgreSQL
      const history = await getRoomMessages(roomCode).catch(() => []);

      ws.send(
        JSON.stringify({
          type: 'room:joined',
          clientId,
          roomCode,
          role,
          slot: assignedSlot,
          limits,
          productionState: runtime.productionState,
          overlayState: runtime.overlayState,
          chatHistory: history,
        }),
      );

      broadcastRoomRoster(runtime);
      return;
    }

    if (!joinedClient) return;
    const runtime = activeRooms.get(joinedClient.roomCode);
    if (!runtime) return;

    // Producer updates built-in Cam 1 reservation status
    if (type === 'producer:local_cam' && joinedClient.role === 'producer') {
      runtime.reserveLocalCam1 = Boolean(msg['active']);
      return;
    }

    // Device telemetry update (battery, thermal state)
    if (type === 'camera:telemetry') {
      if (typeof msg['battery'] === 'number' || msg['battery'] === null) {
        joinedClient.battery = msg['battery'] as number | null;
      }
      if (typeof msg['temperature'] === 'number' || msg['temperature'] === null) {
        joinedClient.temperature = msg['temperature'] as number | null;
      }
      broadcastRoomRoster(runtime);
      return;
    }

    // WebRTC signaling relay (offer, answer, ice)
    if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice') {
      const targetId = String(msg['targetId'] || '');
      const target = runtime.clients.get(targetId);
      if (target && target.ws.readyState === WebSocket.OPEN) {
        target.ws.send(
          JSON.stringify({
            type,
            fromId: joinedClient.clientId,
            fromRole: joinedClient.role,
            fromSlot: joinedClient.slot,
            streamKind: msg['streamKind'] || 'camera',
            sdp: msg['sdp'],
            candidate: msg['candidate'],
          }),
        );
      }
      return;
    }

    // Producer updates live production state -> broadcast to Director & Cameras
    if (type === 'production:state' && joinedClient.role === 'producer') {
      const stateUpdate = msg['state'] as Partial<RoomRuntime['productionState']> | undefined;
      if (stateUpdate) {
        runtime.productionState = { ...runtime.productionState, ...stateUpdate };
        const out = JSON.stringify({
          type: 'production:state',
          productionState: runtime.productionState,
        });
        for (const c of runtime.clients.values()) {
          if (c.clientId !== joinedClient.clientId && c.ws.readyState === WebSocket.OPEN) {
            c.ws.send(out);
          }
        }
        void updateRoomActivity(runtime.roomCode, {
          recordingActive: runtime.productionState.isRecording,
          liveActive: runtime.productionState.isLive,
        });
      }
      return;
    }

    // Director selects a camera / requests preview cue
    if (type === 'director:cue' && joinedClient.role === 'director') {
      const cuePayload = JSON.stringify({
        type: 'director:cue',
        cameraKey: msg['cameraKey'],
        action: msg['action'] || 'preview_request',
        fromName: joinedClient.displayName || 'Director',
      });
      for (const c of runtime.clients.values()) {
        if (c.role === 'producer' && c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(cuePayload);
        }
      }
      return;
    }

    // Director or Producer updates broadcast lower-third / running text / logo / clock
    if (
      type === 'overlay:update' &&
      (joinedClient.role === 'director' || joinedClient.role === 'producer')
    ) {
      runtime.overlayState = sanitizeOverlayUpdate(msg['overlay'], runtime.overlayState);
      const out = JSON.stringify({
        type: 'overlay:state',
        overlayState: runtime.overlayState,
      });
      for (const c of runtime.clients.values()) {
        if (c.clientId !== joinedClient.clientId && c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(out);
        }
      }
      return;
    }

    // Real-time Producer <-> Director Chat (persisted in PostgreSQL)
    if (type === 'chat:send') {
      const text = String(msg['message'] || '').trim();
      if (!text) return;
      const senderRole = joinedClient.role === 'director' ? 'director' : 'producer';
      const senderName =
        joinedClient.displayName || (senderRole === 'director' ? 'Director' : 'Producer');

      const savedMsg = await addRoomMessage({
        roomCode: runtime.roomCode,
        senderRole,
        senderName,
        message: text,
      });

      const out = JSON.stringify({
        type: 'chat:message',
        message: savedMsg,
      });
      for (const c of runtime.clients.values()) {
        if (c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(out);
        }
      }
      return;
    }
  });

  ws.on('close', () => {
    if (!joinedClient) return;
    const closedCode = joinedClient.roomCode;
    const runtime = activeRooms.get(closedCode);
    if (!runtime) return;
    const wasProducer = joinedClient.role === 'producer';
    runtime.clients.delete(joinedClient.clientId);

    if (wasProducer) {
      const stillHasProducer = Array.from(runtime.clients.values()).some(
        (c) => c.role === 'producer',
      );
      if (!stillHasProducer) {
        runtime.lastProducerHeartbeatAt = Date.now();
        const offlinePayload = JSON.stringify({
          type: 'room:producer_offline',
          message: 'Producer disconnected briefly — waiting for reconnection.',
        });
        for (const c of runtime.clients.values()) {
          if (c.ws.readyState === WebSocket.OPEN) {
            c.ws.send(offlinePayload);
          }
        }
      }
    }

    broadcastRoomRoster(runtime);
    if (runtime.clients.size === 0) {
      if (runtime.cleanupTimer) clearTimeout(runtime.cleanupTimer);
      runtime.cleanupTimer = setTimeout(() => {
        const latest = activeRooms.get(closedCode);
        if (latest && latest.clients.size === 0 && !isProducerPresent(latest)) {
          activeRooms.delete(closedCode);
        }
      }, PRODUCER_GRACE_MS + 5_000);
    }
  });
});

interface RtmpsBridgeHandle {
  localUrl: string;
  state: {
    tlsConnected: boolean;
    tlsError: string | null;
    upstreamClosed: boolean;
  } | null;
  close: () => void;
}

async function createRtmpsTlsBridge(rtmpsUrl: string): Promise<RtmpsBridgeHandle> {
  if (!/^rtmps:\/\//i.test(rtmpsUrl)) {
    return { localUrl: rtmpsUrl, state: null, close: () => {} };
  }
  const parsed = new URL(rtmpsUrl.replace(/^rtmps:/i, 'https:'));
  const targetHost = parsed.hostname;
  const targetPort = Number(parsed.port || 443);
  const pathAndQuery = `${parsed.pathname || '/rtmp/'}${parsed.search || ''}`;

  const state = {
    tlsConnected: false,
    tlsError: null as string | null,
    upstreamClosed: false,
  };

  const activeSockets = new Set<net.Socket>();
  const srv = net.createServer((sock) => {
    activeSockets.add(sock);
    const upstream = tls.connect({
      host: targetHost,
      port: targetPort,
      servername: targetHost,
    });
    activeSockets.add(upstream);

    upstream.on('secureConnect', () => {
      state.tlsConnected = true;
    });
    upstream.on('error', (err) => {
      state.tlsError = err.message;
      sock.destroy();
    });
    upstream.on('close', () => {
      state.upstreamClosed = true;
      activeSockets.delete(upstream);
      sock.destroy();
    });

    sock.on('error', () => {
      upstream.destroy();
    });
    sock.on('close', () => {
      activeSockets.delete(sock);
      upstream.destroy();
    });

    sock.pipe(upstream);
    upstream.pipe(sock);
  });

  await new Promise<void>((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      srv.removeListener('error', reject);
      resolve();
    });
  });

  const addr = srv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    localUrl: `rtmp://127.0.0.1:${port}${pathAndQuery}`,
    state,
    close: () => {
      for (const s of activeSockets) {
        try {
          s.destroy();
        } catch {
          // Ignore
        }
      }
      activeSockets.clear();
      try {
        srv.close();
      } catch {
        // Ignore
      }
    },
  };
}

async function attachRtmpFfmpegRelay(
  ws: WebSocket,
  session: ActiveBroadcast,
): Promise<{ ffmpeg: ChildProcessWithoutNullStreams; closeBridge: () => void }> {
  const videoBitrate = session.resolution === '1080p' ? '4000k' : '2500k';
  const bufSize = session.resolution === '1080p' ? '8000k' : '5000k';
  const bridge = await createRtmpsTlsBridge(session.rtmpsUrl);
  const cfrFlag = FFMPEG_BIN === 'ffmpeg' ? '-vsync' : '-fps_mode';

  const ffmpeg = spawn(FFMPEG_BIN, [
    '-fflags',
    '+genpts+discardcorrupt',
    '-probesize',
    '512000',
    '-analyzeduration',
    '2000000',
    '-f',
    'webm',
    '-i',
    'pipe:0',
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-profile:v',
    'main',
    '-level',
    '4.0',
    '-pix_fmt',
    'yuv420p',
    cfrFlag,
    'cfr',
    '-r',
    '30',
    '-g',
    '60',
    '-keyint_min',
    '60',
    '-sc_threshold',
    '0',
    '-b:v',
    videoBitrate,
    '-maxrate',
    videoBitrate,
    '-bufsize',
    bufSize,
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '44100',
    '-ac',
    '2',
    '-af',
    'aresample=async=1',
    '-f',
    'flv',
    '-flvflags',
    'no_duration_filesize',
    bridge.localUrl,
  ]);

  ffmpeg.stdin.on('error', () => {
    // Ignore EPIPE when FFmpeg exits before client stops sending chunks
  });

  session.ffmpegProcess = ffmpeg;
  session.status = 'streaming';

  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'rtmp:connected', liveVideoId: session.liveVideoId }));
  }

  if (session.maxDurationSeconds && session.maxDurationSeconds > 0) {
    session.limitTimer = setTimeout(() => {
      if (session.status !== 'streaming') return;
      session.status = 'stopped';
      const limitMins = Math.round(session.maxDurationSeconds! / 60);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'rtmp:limit_reached',
            error: `Free 7-day trial stream reached the ${limitMins}-minute limit. Start a new broadcast or upgrade to Monthly (KSh 1,500/mo) for unlimited streaming.`,
          }),
        );
      }
      try {
        ffmpeg.stdin.end();
        ffmpeg.kill('SIGTERM');
      } catch {
        // Ignore
      }
      bridge.close();
    }, session.maxDurationSeconds * 1000);
  }

  const recentErrLines: string[] = [];
  let notifiedLiveFrames = false;

  ffmpeg.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (!notifiedLiveFrames && line.includes('frame=') && line.includes('fps=')) {
        notifiedLiveFrames = true;
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'rtmp:live', liveVideoId: session.liveVideoId }));
        }
      }
      if (!line.startsWith('frame=')) {
        recentErrLines.push(line);
        if (recentErrLines.length > 20) recentErrLines.shift();
      }
      if (line.toLowerCase().includes('error') || line.toLowerCase().includes('failed')) {
        console.error('[FFmpeg RTMPS]', line);
      }
    }
  });

  ffmpeg.on('error', (err) => {
    bridge.close();
    if (session.limitTimer) {
      clearTimeout(session.limitTimer);
      session.limitTimer = null;
    }
    session.status = 'error';
    session.errorMessage = err.message;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'rtmp:error',
          error: `Streaming encoder error: ${err.message}`,
        }),
      );
    }
  });

  ffmpeg.on('close', (code, signal) => {
    bridge.close();
    if (session.limitTimer) {
      clearTimeout(session.limitTimer);
      session.limitTimer = null;
    }
    if (session.status === 'streaming') {
      session.status = code === 0 ? 'stopped' : 'error';
      if (code !== 0) {
        const errKeywords = recentErrLines.filter((l) =>
          /(error|failed|invalid|refused|rejected|broken|denied|unable|could not|not found)/i.test(l),
        );
        const meaningfulDetail = errKeywords.slice(-2).join(' | ');
        if (bridge.state?.tlsError) {
          session.errorMessage = `Could not reach Facebook Live server (${bridge.state.tlsError}). Check Server URL & internet connection.`;
        } else if (bridge.state?.tlsConnected && bridge.state.upstreamClosed && !notifiedLiveFrames) {
          session.errorMessage =
            'Facebook rejected the Stream Key or closed the stream immediately. Copy a fresh or Persistent Stream Key from Facebook Live Producer (Streaming Software) and try again.';
        } else {
          session.errorMessage =
            meaningfulDetail ||
            recentErrLines.slice(-2).join(' | ') ||
            `Facebook RTMPS stream ended unexpectedly (code=${code ?? signal ?? 'unknown'}).`;
        }
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: code === 0 ? 'rtmp:closed' : 'rtmp:error',
            code,
            error: code !== 0 ? session.errorMessage : undefined,
          }),
        );
      }
    }
  });

  return { ffmpeg, closeBridge: bridge.close };
}

// RTMPS relay WebSocket for Facebook Live (supports pinned single-WS rtmp:start + legacy broadcastId)
rtmpWss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const broadcastIdParam = url.searchParams.get('broadcastId') || '';

  let activeSession: ActiveBroadcast | null = broadcastIdParam
    ? activeBroadcasts.get(broadcastIdParam) || null
    : null;
  let ffmpeg: ReturnType<typeof spawn> | null = null;
  let closeBridge: (() => void) | null = null;
  let initialized = false;

  if (broadcastIdParam && !activeSession) {
    ws.send(
      JSON.stringify({
        type: 'rtmp:error',
        error: 'Broadcast session not found on this server node. Please try Connect & Go Live again.',
      }),
    );
    ws.close();
    return;
  }

  const cleanupSession = async () => {
    if (!activeSession) return;
    const sess = activeSession;
    activeSession = null;
    if (sess.limitTimer) {
      clearTimeout(sess.limitTimer);
      sess.limitTimer = null;
    }
    sess.status = 'stopped';
    try {
      ffmpeg?.stdin?.end();
      ffmpeg?.kill('SIGTERM');
    } catch {
      // Ignore cleanup errors
    }
    try {
      closeBridge?.();
    } catch {
      // Ignore bridge cleanup errors
    }
    activeBroadcasts.delete(sess.broadcastId);
    if (sess.liveVideoId !== 'rtmp-direct') {
      try {
        const user = await getOrCreateUser(sess.userUid, `${sess.userUid}@finecast.local`, null);
        const conn = await getFacebookConnection(user.id);
        if (conn?.selectedPageAccessToken) {
          await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(
              sess.liveVideoId,
            )}?end_live_video=true&access_token=${encodeURIComponent(conn.selectedPageAccessToken)}`,
            { method: 'POST' },
          );
        }
      } catch {
        // Non-blocking
      }
    }
  };

  ws.on('message', async (data, isBinary) => {
    if (isBinary) {
      if (ffmpeg?.stdin?.writable) {
        ffmpeg.stdin.write(data);
      }
      return;
    }

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(data.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg['type'] === 'rtmp:stop') {
      await cleanupSession();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'rtmp:stopped' }));
      }
      ws.close();
      return;
    }

    if (msg['type'] === 'rtmp:start' && !initialized) {
      initialized = true;
      try {
        const idToken = typeof msg['idToken'] === 'string' ? msg['idToken'].trim() : '';
        if (!idToken) {
          ws.send(JSON.stringify({ type: 'rtmp:error', error: 'Authentication required. Please sign in first.' }));
          ws.close();
          return;
        }
        const decoded = await adminAuth.verifyIdToken(idToken);
        const dbUser = await getOrCreateUser(
          decoded.uid,
          decoded.email || `${decoded.uid}@finecast.local`,
          (decoded.name as string | undefined) || null,
        );
        const capabilities = getEffectiveCapabilities(dbUser);
        if (!capabilities.facebookStreaming) {
          ws.send(
            JSON.stringify({
              type: 'rtmp:error',
              error: `Your 7-day free Facebook Live trial for ${dbUser.email} has ended. Subscribe to Monthly (KSh 1,500/mo) or Lifetime (KSh 5,000) to stream.`,
            }),
          );
          ws.close();
          return;
        }

        const mode = msg['mode'] === 'oauth' ? 'oauth' : 'rtmp';
        const cleanTitle = String(msg['title'] || 'FineCast Media Live Broadcast').trim();
        const cleanDesc = String(msg['description'] || 'Broadcast live with FineCast Media').trim();
        const cleanResolution: '720p' | '1080p' = msg['resolution'] === '1080p' ? '1080p' : '720p';

        let rtmpsUrl = '';
        let liveVideoId = 'rtmp-direct';

        if (mode === 'rtmp') {
          const cleanServer = String(msg['serverUrl'] || 'rtmps://live-api-s.facebook.com:443/rtmp/').trim();
          const cleanKey = String(msg['streamKey'] || '').trim();
          if (!cleanKey || /[\s\u0000-\u001F]/.test(cleanKey)) {
            ws.send(JSON.stringify({ type: 'rtmp:error', error: 'Please enter a valid Facebook Live Stream Key (no spaces).' }));
            ws.close();
            return;
          }
          if (/^rtmps?:\/\/[^\s\u0000-\u001F]+$/i.test(cleanKey)) {
            rtmpsUrl = cleanKey;
          } else {
            if (!/^rtmps?:\/\/[^\s\u0000-\u001F]+$/i.test(cleanServer)) {
              ws.send(JSON.stringify({ type: 'rtmp:error', error: 'Please enter a valid Facebook RTMPS Server URL (starting with rtmps://).' }));
              ws.close();
              return;
            }
            rtmpsUrl = `${cleanServer.replace(/\/+$/, '')}/${cleanKey.replace(/^\/+/, '')}`;
          }
        } else {
          const conn = await getFacebookConnection(dbUser.id);
          if (!conn || !conn.selectedPageId || !conn.selectedPageAccessToken) {
            ws.send(
              JSON.stringify({
                type: 'rtmp:error',
                error: 'Please connect your Facebook Page OR switch to Stream Key mode and enter your Facebook Stream Key.',
              }),
            );
            ws.close();
            return;
          }

          const graphRes = await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(conn.selectedPageId)}/live_videos`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                status: 'LIVE_NOW',
                title: cleanTitle,
                description: cleanDesc,
                access_token: conn.selectedPageAccessToken,
              }),
            },
          );
          const graphData = (await graphRes.json()) as {
            id?: string;
            secure_stream_url?: string;
            stream_url?: string;
            error?: { message: string };
          };
          const graphRtmp = graphData.secure_stream_url || graphData.stream_url;
          if (!graphRes.ok || !graphData.id || !graphRtmp) {
            ws.send(
              JSON.stringify({
                type: 'rtmp:error',
                error:
                  graphData.error?.message ||
                  'Meta Live Video API rejected the broadcast request.',
              }),
            );
            ws.close();
            return;
          }
          rtmpsUrl = graphRtmp;
          liveVideoId = graphData.id;
        }

        const broadcastId = crypto.randomUUID();
        const session: ActiveBroadcast = {
          broadcastId,
          liveVideoId,
          rtmpsUrl,
          resolution: cleanResolution,
          maxDurationSeconds: capabilities.maxFacebookLiveSeconds ?? null,
          limitTimer: null,
          userUid: dbUser.uid,
          title: cleanTitle,
          startedAt: Date.now(),
          status: 'ready',
        };
        activeBroadcasts.set(broadcastId, session);
        activeSession = session;
        const relay = await attachRtmpFfmpegRelay(ws, session);
        ffmpeg = relay.ffmpeg;
        closeBridge = relay.closeBridge;

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'rtmp:ready',
              broadcastId,
              liveVideoId,
              maxDurationSeconds: capabilities.maxFacebookLiveSeconds ?? null,
            }),
          );
        }
      } catch (err) {
        console.error('Pinned /ws/rtmp start error:', err);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'rtmp:error',
              error: 'Failed to verify session for Facebook Live. Please refresh and sign in again.',
            }),
          );
        }
        ws.close();
      }
    }
  });

  if (activeSession) {
    initialized = true;
    void attachRtmpFfmpegRelay(ws, activeSession).then((relay) => {
      ffmpeg = relay.ffmpeg;
      closeBridge = relay.closeBridge;
    });
  }

  ws.on('close', () => {
    void cleanupSession();
  });
});

mp4Wss.on('connection', (ws) => {
  const jobId = crypto.randomUUID();
  let inputPath = path.join(os.tmpdir(), `finecast-ws-in-${jobId}.webm`);
  const outputPath = path.join(os.tmpdir(), `finecast-ws-out-${jobId}.mp4`);
  let fileName = `finecast-${Date.now()}.mp4`;
  let writeStream: fs.WriteStream | null = null;
  let receivedBytes = 0;
  let processing = false;
  let closed = false;
  let outputHandedToHttpCache = false;

  const cleanupFiles = () => {
    try {
      writeStream?.destroy();
    } catch {
      // Ignore
    }
    writeStream = null;
    fs.promises.unlink(inputPath).catch(() => {});
    if (!outputHandedToHttpCache) {
      fs.promises.unlink(outputPath).catch(() => {});
    }
  };

  ws.on('close', () => {
    closed = true;
    cleanupFiles();
  });

  ws.on('message', async (data, isBinary) => {
    if (closed) return;

    if (isBinary) {
      if (!writeStream || processing) return;
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (receivedBytes + buf.length > MAX_MP4_UPLOAD_BYTES) {
        ws.send(JSON.stringify({ type: 'error', error: 'Video exceeds maximum 600 MB size.' }));
        cleanupFiles();
        ws.close();
        return;
      }
      receivedBytes += buf.length;
      if (!writeStream.write(buf)) {
        await new Promise<void>((resolve) => writeStream?.once('drain', () => resolve()));
      }
      return;
    }

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(data.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg['type'] === 'start') {
      const rawName = typeof msg['fileName'] === 'string' ? msg['fileName'].trim() : '';
      const rawMime = typeof msg['mimeType'] === 'string' ? msg['mimeType'].toLowerCase() : '';
      const inputExt = rawMime.includes('mp4') ? 'mp4' : 'webm';
      inputPath = path.join(os.tmpdir(), `finecast-ws-in-${jobId}.${inputExt}`);
      fileName = rawName
        ? rawName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.(webm|mkv|mov|mp4)$/i, '') + '.mp4'
        : `finecast-${Date.now()}.mp4`;
      writeStream = fs.createWriteStream(inputPath);
      ws.send(JSON.stringify({ type: 'ready', fileName }));
      return;
    }

    if (msg['type'] === 'finish' && writeStream && !processing) {
      processing = true;
      await new Promise<void>((resolve) => {
        writeStream?.end(() => resolve());
      });
      writeStream = null;
      if (closed) {
        cleanupFiles();
        return;
      }

      const heartbeat = setInterval(() => {
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'progress', stage: 'converting' }));
        }
      }, 800);

      try {
        const transcodeRes = await convertWebmToUniversalMp4(inputPath, outputPath);
        if (!transcodeRes.ok) {
          throw new Error(transcodeRes.errText || 'FFmpeg could not convert this video.');
        }

        clearInterval(heartbeat);
        fs.promises.unlink(inputPath).catch(() => {});
        if (closed || ws.readyState !== WebSocket.OPEN) {
          cleanupFiles();
          return;
        }

        const stat = await fs.promises.stat(outputPath);
        mp4Jobs.set(jobId, {
          id: jobId,
          inputPath: '',
          outputPath,
          fileName,
          totalBytes: stat.size,
          createdAt: Date.now(),
        });
        outputHandedToHttpCache = true;
        const serverDownloadUrl = `/api/recordings/mp4/download/${encodeURIComponent(jobId)}`;

        ws.send(
          JSON.stringify({
            type: 'mp4:start',
            fileName,
            totalBytes: stat.size,
            serverDownloadUrl,
          }),
        );

        const CHUNK = 256 * 1024;
        const fh = await fs.promises.open(outputPath, 'r');
        try {
          const readBuf = Buffer.allocUnsafe(CHUNK);
          let pos = 0;
          while (pos < stat.size && !closed && ws.readyState === WebSocket.OPEN) {
            const { bytesRead } = await fh.read(readBuf, 0, CHUNK, pos);
            if (bytesRead <= 0) break;
            pos += bytesRead;
            ws.send(readBuf.subarray(0, bytesRead));
            while (ws.bufferedAmount > 2 * 1024 * 1024 && !closed && ws.readyState === WebSocket.OPEN) {
              await new Promise((r) => setTimeout(r, 25));
            }
          }
        } finally {
          await fh.close();
        }

        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'mp4:done', fileName, serverDownloadUrl }));
        }
        cleanupFiles();
      } catch (err) {
        clearInterval(heartbeat);
        console.error('WS MP4 conversion error:', err);
        if (!closed && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'error',
              error: 'Could not convert this video file to MP4. Make sure it is a valid video.',
            }),
          );
        }
        cleanupFiles();
      }
    }
  });
});

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
  const wsProtocol = String(request.headers['sec-websocket-protocol'] || '');
  if (pathname === '/ws/studio') {
    studioWss.handleUpgrade(request, socket, head, (ws) => {
      studioWss.emit('connection', ws, request);
    });
  } else if (pathname === '/ws/rtmp') {
    rtmpWss.handleUpgrade(request, socket, head, (ws) => {
      rtmpWss.emit('connection', ws, request);
    });
  } else if (pathname === '/ws/mp4') {
    mp4Wss.handleUpgrade(request, socket, head, (ws) => {
      mp4Wss.emit('connection', ws, request);
    });
  } else if (pathname === '/ws/admin') {
    adminWss.handleUpgrade(request, socket, head, (ws) => {
      adminWss.emit('connection', ws, request);
    });
  } else if (wsProtocol.includes('vite-hmr') || wsProtocol.includes('vite-ping')) {
    return;
  } else {
    socket.destroy();
  }
});

// ============================================================================
// SEO (ROBOTS.TXT, SITEMAP.XML) & VITE DEV / STATIC PRODUCTION SERVING
// ============================================================================

async function resolvePublicOrigin(req: express.Request): Promise<string> {
  try {
    const settings = await getSiteSettings();
    const configured = (settings['websiteUrl'] || '').trim();
    if (/^https?:\/\//i.test(configured) && !/ais-dev-/i.test(configured)) {
      return configured.replace(/\/+$/, '');
    }
  } catch {
    // Fallback to request/env resolution
  }
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = req.get('host') || `localhost:${PORT}`;
  const isLocal = /^localhost(?::|$)|^127\.0\.0\.1(?::|$)/.test(host);
  if (!isLocal && !/^ais-dev-/i.test(host)) {
    return `${fwdProto || 'https'}://${host}`;
  }
  const envUrl = (process.env['APP_URL'] || '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl) && !/ais-dev-/i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = fwdProto || (isLocal ? req.protocol || 'http' : 'https');
  return `${proto}://${host}`;
}

app.get('/robots.txt', async (req, res) => {
  const origin = await resolvePublicOrigin(req);
  res.type('text/plain');
  res.send(
    `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /ws/\nDisallow: /admin\n\nSitemap: ${origin}/sitemap.xml\n`,
  );
});

app.get('/sitemap.xml', async (req, res) => {
  const origin = await resolvePublicOrigin(req);
  const lastmod = new Date().toISOString().split('T')[0];
  const pages = [
    { path: '/', priority: '1.0', changefreq: 'weekly' },
    { path: '/subscriptions', priority: '0.8', changefreq: 'monthly' },
    { path: '/contact', priority: '0.7', changefreq: 'monthly' },
    { path: '/terms', priority: '0.5', changefreq: 'yearly' },
    { path: '/privacy', priority: '0.5', changefreq: 'yearly' },
    { path: '/disclaimer', priority: '0.5', changefreq: 'yearly' },
    { path: '/broadcast-policy', priority: '0.5', changefreq: 'yearly' },
    { path: '/refund-policy', priority: '0.5', changefreq: 'yearly' },
  ];
  const entries = pages
    .map(
      (p) =>
        `  <url>\n    <loc>${origin}${p.path}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`,
    )
    .join('\n');
  res.type('application/xml');
  res.send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`,
  );
});

async function startServer() {
  await syncPrimaryAdminRole();
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    const rawHtml = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';

    app.use(express.static(distDir, { index: false }));
    app.get('*', async (req, res) => {
      if (!rawHtml) {
        res.status(404).send('Production bundle not found.');
        return;
      }
      const origin = await resolvePublicOrigin(req);
      const canonicalUrl = `${origin}${req.path === '/' ? '' : req.path}`;
      let html = rawHtml.replace(
        '<!-- SEO_DYNAMIC_TAGS -->',
        `<link rel="canonical" href="${canonicalUrl}" />\n    <meta property="og:url" content="${canonicalUrl}" />`,
      );
      try {
        const settings = await getSiteSettings();
        const verification = (
          process.env['GOOGLE_SITE_VERIFICATION'] ||
          settings['googleSiteVerification'] ||
          ''
        ).trim();
        if (verification && /^[a-zA-Z0-9._-]+$/.test(verification)) {
          html = html.replace(
            '</head>',
            `    <meta name="google-site-verification" content="${verification}" />\n  </head>`,
          );
        }
      } catch {
        // Non-blocking SEO tag lookup
      }
      res.type('text/html').send(html);
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FINECAST MEDIA server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
