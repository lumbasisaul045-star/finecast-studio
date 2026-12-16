import { desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminMessages,
  appReviews,
  appSessions,
  facebookConnections,
  payments,
  productionPresets,
  roomMessages,
  rooms,
  siteSettings,
  users,
} from './schema.ts';

export type SubscriptionPlan = 'free' | 'monthly' | 'lifetime';

export interface PlanCapabilities {
  plan: SubscriptionPlan;
  maxCameras: number;
  maxRecordingSeconds: number | null; // null = unlimited
  facebookStreaming: boolean;
  maxFacebookLiveSeconds: number | null; // null = unlimited
  trialActive?: boolean;
  trialDaysRemaining?: number;
  trialEndsAt?: string | null;
  advancedSettings: boolean;
  priceKes: number;
}

export const FREE_FB_TRIAL_DAYS = 7;
export const FREE_FB_TRIAL_MS = FREE_FB_TRIAL_DAYS * 24 * 60 * 60 * 1000;
export const FREE_FB_TRIAL_STREAM_SECONDS = 30 * 60; // 30 minutes max per livestream

export const PLAN_DETAILS: Record<SubscriptionPlan, PlanCapabilities> = {
  free: {
    plan: 'free',
    maxCameras: 4,
    maxRecordingSeconds: 600, // 10 minutes
    facebookStreaming: false,
    maxFacebookLiveSeconds: FREE_FB_TRIAL_STREAM_SECONDS,
    trialActive: false,
    trialDaysRemaining: 0,
    trialEndsAt: null,
    advancedSettings: false,
    priceKes: 0,
  },
  monthly: {
    plan: 'monthly',
    maxCameras: 4,
    maxRecordingSeconds: 1800, // 30 minutes
    facebookStreaming: true,
    maxFacebookLiveSeconds: null,
    trialActive: false,
    trialDaysRemaining: 0,
    trialEndsAt: null,
    advancedSettings: true,
    priceKes: 1500,
  },
  lifetime: {
    plan: 'lifetime',
    maxCameras: 4,
    maxRecordingSeconds: null,
    facebookStreaming: true,
    maxFacebookLiveSeconds: null,
    trialActive: false,
    trialDaysRemaining: 0,
    trialEndsAt: null,
    advancedSettings: true,
    priceKes: 5000,
  },
};

const DEFAULT_ADMIN_EMAILS = [
  'lumbasisaul045@gmail.com',
  'finecastmedia.org@gmail.com',
  'finecastmedia@gmail.com',
] as const;

export function getConfiguredAdminEmails(): string[] {
  const fromEnv = (process.env['ADMIN_EMAIL'] || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...fromEnv]));
}

export function getInitialAdminEmail(): string {
  return getConfiguredAdminEmails()[0] || 'lumbasisaul045@gmail.com';
}

export function isConfiguredAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return getConfiguredAdminEmails().includes(normalized);
}

export async function syncPrimaryAdminRole(): Promise<void> {
  const adminEmails = getConfiguredAdminEmails();
  try {
    for (const adminEmail of adminEmails) {
      const existing = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.email, adminEmail))
        .limit(1);

      if (existing.length > 0) {
        if (existing[0].role !== 'admin') {
          await db.update(users).set({ role: 'admin' }).where(eq(users.id, existing[0].id));
        }
      } else if (
        adminEmail === 'lumbasisaul045@gmail.com' ||
        adminEmail === 'finecastmedia.org@gmail.com'
      ) {
        // Pre-seed main admin & admin two so both appear inside Admin Office immediately
        const pendingUid = `pending_admin_${adminEmail.replace(/[^a-z0-9]/g, '_')}`;
        await db
          .insert(users)
          .values({
            uid: pendingUid,
            email: adminEmail,
            displayName:
              adminEmail === 'lumbasisaul045@gmail.com' ? 'Main Admin' : 'FineCast Media Admin',
            role: 'admin',
            plan: 'lifetime',
            subscriptionStatus: 'active',
          })
          .onConflictDoNothing();
      }
    }
  } catch (error) {
    console.warn('Non-blocking primary admin role sync warning:', error);
  }
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const isInitialAdmin = isConfiguredAdminEmail(normalizedEmail);
    const now = new Date();

    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);

    if (existing.length === 0) {
      // Also look up by email so re-authenticating with the same email preserves its original 7-day trial start date
      const existingByEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (existingByEmail.length > 0) {
        const matched = existingByEmail[0];
        const nextRole = isInitialAdmin ? 'admin' : matched.role;
        const updated = await db
          .update(users)
          .set({
            uid,
            ...(displayName ? { displayName } : {}),
            ...(nextRole !== matched.role ? { role: nextRole } : {}),
            lastLoginAt: now,
            lastSeenAt: now,
            loginCount: sql`${users.loginCount} + 1`,
          })
          .where(eq(users.id, matched.id))
          .returning();
        return await enforceSubscriptionExpiry(updated[0]);
      }

      const inserted = await db
        .insert(users)
        .values({
          uid,
          email: normalizedEmail,
          displayName: displayName || normalizedEmail.split('@')[0],
          role: isInitialAdmin ? 'admin' : 'user',
          plan: 'free',
          subscriptionStatus: 'active',
          lastLoginAt: now,
          lastSeenAt: now,
          loginCount: 1,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: normalizedEmail,
            ...(displayName ? { displayName } : {}),
            ...(isInitialAdmin ? { role: 'admin' } : {}),
            lastSeenAt: now,
          },
        })
        .returning();
      return await enforceSubscriptionExpiry(inserted[0]);
    }

    const current = existing[0];
    const desiredRole = isInitialAdmin ? 'admin' : current.role;
    const shouldRefreshLogin =
      !current.lastLoginAt || Date.now() - new Date(current.lastLoginAt).getTime() > 30 * 60 * 1000;
    if (desiredRole !== current.role || shouldRefreshLogin) {
      const updated = await db
        .update(users)
        .set({
          ...(desiredRole !== current.role ? { role: desiredRole, email: normalizedEmail } : {}),
          lastSeenAt: now,
          ...(shouldRefreshLogin
            ? { lastLoginAt: now, loginCount: sql`${users.loginCount} + 1` }
            : {}),
        })
        .where(eq(users.id, current.id))
        .returning();
      return await enforceSubscriptionExpiry(updated[0]);
    }

    return await enforceSubscriptionExpiry(current);
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function enforceSubscriptionExpiry(user: typeof users.$inferSelect) {
  try {
    if (
      user.plan === 'monthly' &&
      user.subscriptionExpiresAt &&
      new Date(user.subscriptionExpiresAt).getTime() < Date.now()
    ) {
      const downgraded = await db
        .update(users)
        .set({
          plan: 'free',
          subscriptionStatus: 'expired',
        })
        .where(eq(users.id, user.id))
        .returning();
      return downgraded[0];
    }
    return user;
  } catch (error) {
    console.error('Failed to check subscription expiry:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export function getEffectiveCapabilities(user?: typeof users.$inferSelect | null): PlanCapabilities {
  if (!user || user.suspended) {
    return PLAN_DETAILS.free;
  }
  if (user.role === 'admin') {
    return PLAN_DETAILS.lifetime;
  }
  if (user.plan === 'lifetime' && user.subscriptionStatus === 'active') {
    return PLAN_DETAILS.lifetime;
  }
  if (
    user.plan === 'monthly' &&
    user.subscriptionStatus === 'active' &&
    (!user.subscriptionExpiresAt || new Date(user.subscriptionExpiresAt).getTime() >= Date.now())
  ) {
    return PLAN_DETAILS.monthly;
  }

  // Free plan: 7-day trial of Facebook Live (30 minutes max per stream) tracked by email registration date
  const startedMs = user.createdAt ? new Date(user.createdAt).getTime() : Date.now();
  const endsMs = startedMs + FREE_FB_TRIAL_MS;
  const remainingMs = Math.max(0, endsMs - Date.now());
  const trialActive = remainingMs > 0;
  const trialDaysRemaining = trialActive
    ? Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)))
    : 0;

  return {
    ...PLAN_DETAILS.free,
    facebookStreaming: trialActive,
    maxFacebookLiveSeconds: trialActive ? FREE_FB_TRIAL_STREAM_SECONDS : null,
    trialActive,
    trialDaysRemaining,
    trialEndsAt: new Date(endsMs).toISOString(),
  };
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (!rows[0]) return null;
    return await enforceSubscriptionExpiry(rows[0]);
  } catch (error) {
    console.error('Failed to fetch user by uid:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createPaymentSubmission(params: {
  userId: number;
  email: string;
  plan: 'monthly' | 'lifetime';
  paymentMethod: 'bank' | 'paybill';
  transactionRef: string;
}) {
  try {
    const amountKes = params.plan === 'monthly' ? 1500 : 5000;
    const rows = await db
      .insert(payments)
      .values({
        userId: params.userId,
        email: params.email.trim(),
        plan: params.plan,
        amountKes,
        paymentMethod: params.paymentMethod,
        transactionRef: params.transactionRef.trim(),
        status: 'pending',
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to create payment submission:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getPaymentsForUser(userId: number) {
  try {
    return await db
      .select()
      .from(payments)
      .where(eq(payments.userId, userId))
      .orderBy(desc(payments.createdAt));
  } catch (error) {
    console.error('Failed to fetch user payments:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function verifyPaymentByAdmin(params: {
  paymentId: number;
  adminUid: string;
  action: 'approve' | 'reject';
  adminNote?: string;
}) {
  try {
    const existing = await db.select().from(payments).where(eq(payments.id, params.paymentId)).limit(1);
    if (!existing[0]) {
      return null;
    }
    const payment = existing[0];
    const now = new Date();
    const newStatus = params.action === 'approve' ? 'approved' : 'rejected';

    const updatedPayments = await db
      .update(payments)
      .set({
        status: newStatus,
        adminNote: params.adminNote || null,
        verifiedByUid: params.adminUid,
        verifiedAt: now,
      })
      .where(eq(payments.id, payment.id))
      .returning();

    if (params.action === 'approve') {
      const expiresAt =
        payment.plan === 'monthly' ? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) : null;

      await db
        .update(users)
        .set({
          plan: payment.plan,
          subscriptionStatus: 'active',
          subscriptionStartedAt: now,
          subscriptionExpiresAt: expiresAt,
        })
        .where(eq(users.id, payment.userId));
    }

    return updatedPayments[0];
  } catch (error) {
    console.error('Failed to verify payment:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getAdminOverview() {
  try {
    const allUsers = await db.select().from(users).orderBy(desc(users.createdAt));
    for (const u of allUsers) {
      await enforceSubscriptionExpiry(u);
    }
    const refreshedUsers = await db.select().from(users).orderBy(desc(users.lastSeenAt));
    const allPayments = await db.select().from(payments).orderBy(desc(payments.createdAt));
    const recentRooms = await db.select().from(rooms).orderBy(desc(rooms.lastActivityAt)).limit(40);
    const recentSessions = await db
      .select()
      .from(appSessions)
      .orderBy(desc(appSessions.lastHeartbeatAt))
      .limit(80);
    const messages = await db
      .select()
      .from(adminMessages)
      .orderBy(desc(adminMessages.createdAt))
      .limit(120);
    const reviews = await db
      .select()
      .from(appReviews)
      .orderBy(desc(appReviews.createdAt), desc(appReviews.id))
      .limit(150);
    const fbConns = await db
      .select({
        id: facebookConnections.id,
        userId: facebookConnections.userId,
        fbUserName: facebookConnections.fbUserName,
        selectedPageName: facebookConnections.selectedPageName,
        updatedAt: facebookConnections.updatedAt,
      })
      .from(facebookConnections);
    const settingsRows = await db.select().from(siteSettings);

    return {
      users: refreshedUsers,
      payments: allPayments,
      rooms: recentRooms,
      sessions: recentSessions,
      messages,
      reviews,
      facebookConnections: fbConns,
      siteSettings: Object.fromEntries(settingsRows.map((r) => [r.key, r.value])),
    };
  } catch (error) {
    console.error('Failed to fetch admin overview:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertAppHeartbeat(params: {
  sessionId: string;
  userId?: number | null;
  email?: string | null;
  displayName?: string | null;
  platform: string;
  appMode: boolean;
  currentView: string;
  roomCode?: string | null;
  userAgentSummary?: string | null;
}) {
  try {
    const now = new Date();
    const sessionId = params.sessionId.trim().slice(0, 80);
    const rows = await db
      .insert(appSessions)
      .values({
        sessionId,
        userId: params.userId ?? null,
        email: params.email ?? null,
        displayName: params.displayName ?? null,
        platform: params.platform.slice(0, 40),
        appMode: params.appMode,
        currentView: params.currentView.slice(0, 40),
        roomCode: params.roomCode ? params.roomCode.trim().toUpperCase().slice(0, 20) : null,
        userAgentSummary: params.userAgentSummary ? params.userAgentSummary.slice(0, 120) : null,
        lastHeartbeatAt: now,
      })
      .onConflictDoUpdate({
        target: appSessions.sessionId,
        set: {
          ...(params.userId !== undefined ? { userId: params.userId } : {}),
          ...(params.email !== undefined ? { email: params.email } : {}),
          ...(params.displayName !== undefined ? { displayName: params.displayName } : {}),
          platform: params.platform.slice(0, 40),
          appMode: params.appMode,
          currentView: params.currentView.slice(0, 40),
          ...(params.roomCode !== undefined
            ? { roomCode: params.roomCode ? params.roomCode.trim().toUpperCase().slice(0, 20) : null }
            : {}),
          ...(params.userAgentSummary !== undefined
            ? { userAgentSummary: params.userAgentSummary ? params.userAgentSummary.slice(0, 120) : null }
            : {}),
          lastHeartbeatAt: now,
        },
      })
      .returning();

    if (params.userId) {
      await db
        .update(users)
        .set({
          lastSeenAt: now,
          lastPlatform: params.platform.slice(0, 40),
          currentView: params.currentView.slice(0, 40),
        })
        .where(eq(users.id, params.userId));
    }

    return rows[0];
  } catch (error) {
    console.error('Failed to upsert app heartbeat:', error);
    return null;
  }
}

export async function createAdminMessage(params: {
  userId?: number | null;
  senderName: string;
  senderEmail?: string | null;
  category: 'issue' | 'review' | 'recommendation' | 'assistance';
  subject: string;
  message: string;
  platform: string;
}) {
  try {
    const rows = await db
      .insert(adminMessages)
      .values({
        userId: params.userId ?? null,
        senderName: params.senderName.trim().slice(0, 80),
        senderEmail: params.senderEmail ? params.senderEmail.trim().slice(0, 120) : null,
        category: params.category,
        subject: params.subject.trim().slice(0, 140),
        message: params.message.trim().slice(0, 2500),
        platform: params.platform.slice(0, 40),
        status: 'unread',
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to create admin message:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateAdminMessage(
  id: number,
  updates: { status?: 'unread' | 'read' | 'resolved'; adminReply?: string | null },
) {
  try {
    const setPayload: Partial<typeof adminMessages.$inferInsert> = {};
    if (updates.status) {
      setPayload.status = updates.status;
      if (updates.status === 'resolved') {
        setPayload.resolvedAt = new Date();
      }
    }
    if (updates.adminReply !== undefined) {
      setPayload.adminReply = updates.adminReply ? updates.adminReply.trim().slice(0, 2000) : null;
    }
    const rows = await db
      .update(adminMessages)
      .set(setPayload)
      .where(eq(adminMessages.id, id))
      .returning();
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to update admin message:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteAdminMessage(id: number) {
  try {
    await db.delete(adminMessages).where(eq(adminMessages.id, id));
  } catch (error) {
    console.error('Failed to delete admin message:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createAppReview(params: {
  userId?: number | null;
  reviewerName: string;
  reviewerEmail?: string | null;
  rating: number;
  comment: string;
  platform: string;
}) {
  try {
    const cleanRating = Math.min(5, Math.max(1, Math.round(params.rating)));
    const rows = await db
      .insert(appReviews)
      .values({
        userId: params.userId ?? null,
        reviewerName: params.reviewerName.trim().slice(0, 80),
        reviewerEmail: params.reviewerEmail ? params.reviewerEmail.trim().slice(0, 120) : null,
        rating: cleanRating,
        comment: params.comment.trim().slice(0, 1500),
        platform: params.platform.slice(0, 40),
        publishedToWebsite: false,
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to create app review:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getLatestAppReviewSummary() {
  try {
    const latestRows = await db
      .select({
        id: appReviews.id,
        reviewerName: appReviews.reviewerName,
        rating: appReviews.rating,
        comment: appReviews.comment,
        platform: appReviews.platform,
        createdAt: appReviews.createdAt,
      })
      .from(appReviews)
      .orderBy(desc(appReviews.createdAt), desc(appReviews.id))
      .limit(1);

    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(appReviews);

    return {
      latestReview: latestRows[0] || null,
      totalReviews: Number(countRows[0]?.count ?? 0),
    };
  } catch (error) {
    console.error('Failed to load latest app review:', error);
    return { latestReview: null, totalReviews: 0 };
  }
}

export async function getPublishedWebsiteReviews() {
  try {
    const publishedRows = await db
      .select({
        id: appReviews.id,
        reviewerName: appReviews.reviewerName,
        rating: appReviews.rating,
        comment: appReviews.comment,
        platform: appReviews.platform,
        publishedAt: appReviews.publishedAt,
        createdAt: appReviews.createdAt,
      })
      .from(appReviews)
      .where(eq(appReviews.publishedToWebsite, true))
      .orderBy(desc(appReviews.publishedAt), desc(appReviews.id))
      .limit(50);

    const totalPublished = publishedRows.length;
    const averageRating =
      totalPublished > 0
        ? Number(
            (publishedRows.reduce((sum, r) => sum + Number(r.rating || 0), 0) / totalPublished).toFixed(1),
          )
        : 0;

    return {
      reviews: publishedRows,
      averageRating,
      totalPublished,
    };
  } catch (error) {
    console.error('Failed to load website reviews:', error);
    return { reviews: [], averageRating: 0, totalPublished: 0 };
  }
}

export async function publishAppReviewByAdmin(params: {
  id: number;
  publishedToWebsite: boolean;
  adminUid: string;
}) {
  try {
    const now = new Date();
    const rows = await db
      .update(appReviews)
      .set({
        publishedToWebsite: params.publishedToWebsite,
        publishedAt: params.publishedToWebsite ? now : null,
        publishedByUid: params.publishedToWebsite ? params.adminUid : null,
      })
      .where(eq(appReviews.id, params.id))
      .returning();
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to publish/unpublish review:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteAppReviewByAdmin(id: number) {
  try {
    await db.delete(appReviews).where(eq(appReviews.id, id));
  } catch (error) {
    console.error('Failed to delete app review:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserByAdmin(
  userId: number,
  updates: {
    suspended?: boolean;
    plan?: SubscriptionPlan;
    subscriptionStatus?: 'active' | 'expired' | 'suspended';
    role?: 'user' | 'admin';
  },
) {
  try {
    const now = new Date();
    const setPayload: Partial<typeof users.$inferInsert> = {};
    if (typeof updates.suspended === 'boolean') {
      setPayload.suspended = updates.suspended;
      if (updates.suspended) {
        setPayload.subscriptionStatus = 'suspended';
      } else if (!updates.subscriptionStatus) {
        setPayload.subscriptionStatus = 'active';
      }
    }
    if (updates.plan) {
      setPayload.plan = updates.plan;
      setPayload.subscriptionStartedAt = now;
      setPayload.subscriptionExpiresAt =
        updates.plan === 'monthly' ? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) : null;
    }
    if (updates.subscriptionStatus) {
      setPayload.subscriptionStatus = updates.subscriptionStatus;
    }
    if (updates.role) {
      setPayload.role = updates.role;
    }

    const updated = await db
      .update(users)
      .set(setPayload)
      .where(eq(users.id, userId))
      .returning();
    return updated[0] || null;
  } catch (error) {
    console.error('Failed to update user by admin:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertRoom(params: {
  roomCode: string;
  ownerId?: number | null;
  ownerUid?: string | null;
  title?: string;
  localNetworkHint?: string | null;
}) {
  try {
    const code = params.roomCode.trim().toUpperCase();
    const now = new Date();
    const rows = await db
      .insert(rooms)
      .values({
        roomCode: code,
        ownerId: params.ownerId ?? null,
        ownerUid: params.ownerUid ?? null,
        title: params.title || 'Live Production',
        localNetworkHint: params.localNetworkHint ?? null,
        isActive: true,
        lastActivityAt: now,
      })
      .onConflictDoUpdate({
        target: rooms.roomCode,
        set: {
          ...(params.ownerId ? { ownerId: params.ownerId } : {}),
          ...(params.ownerUid ? { ownerUid: params.ownerUid } : {}),
          ...(params.localNetworkHint ? { localNetworkHint: params.localNetworkHint } : {}),
          isActive: true,
          lastActivityAt: now,
        },
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to upsert room:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getRoomByCode(roomCode: string) {
  try {
    const rows = await db
      .select()
      .from(rooms)
      .where(eq(rooms.roomCode, roomCode.trim().toUpperCase()))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to get room:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateRoomActivity(
  roomCode: string,
  updates: {
    activeCameraCount?: number;
    recordingActive?: boolean;
    liveActive?: boolean;
    isActive?: boolean;
  },
) {
  try {
    await db
      .update(rooms)
      .set({
        ...updates,
        lastActivityAt: new Date(),
      })
      .where(eq(rooms.roomCode, roomCode.trim().toUpperCase()));
  } catch (error) {
    console.error('Failed to update room activity:', error);
  }
}

export async function discoverLocalRooms(networkHint: string) {
  try {
    const recent = await db
      .select()
      .from(rooms)
      .where(eq(rooms.isActive, true))
      .orderBy(desc(rooms.lastActivityAt))
      .limit(15);
    const cutoff = Date.now() - 4 * 60 * 60 * 1000;
    return recent.filter((r) => {
      const isFresh = new Date(r.lastActivityAt).getTime() >= cutoff;
      if (!isFresh) return false;
      if (!networkHint || !r.localNetworkHint) return true;
      return r.localNetworkHint === networkHint;
    });
  } catch (error) {
    console.error('Failed to discover local rooms:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function addRoomMessage(params: {
  roomCode: string;
  senderRole: 'producer' | 'director';
  senderName: string;
  message: string;
}) {
  try {
    const rows = await db
      .insert(roomMessages)
      .values({
        roomCode: params.roomCode.trim().toUpperCase(),
        senderRole: params.senderRole,
        senderName: params.senderName,
        message: params.message.trim(),
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to save room message:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getRoomMessages(roomCode: string) {
  try {
    const rows = await db
      .select()
      .from(roomMessages)
      .where(eq(roomMessages.roomCode, roomCode.trim().toUpperCase()))
      .orderBy(desc(roomMessages.createdAt))
      .limit(100);
    return rows.reverse();
  } catch (error) {
    console.error('Failed to fetch room messages:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getProductionPreset(roomCode: string) {
  try {
    const rows = await db
      .select()
      .from(productionPresets)
      .where(eq(productionPresets.roomCode, roomCode.trim().toUpperCase()))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to fetch production preset:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveProductionPreset(params: {
  roomCode: string;
  scenesJson?: string;
  cameraConfigJson?: string;
  notesText?: string;
}) {
  try {
    const code = params.roomCode.trim().toUpperCase();
    const existing = await getProductionPreset(code);
    const rows = await db
      .insert(productionPresets)
      .values({
        roomCode: code,
        scenesJson: params.scenesJson ?? existing?.scenesJson ?? '[]',
        cameraConfigJson: params.cameraConfigJson ?? existing?.cameraConfigJson ?? '{}',
        notesText: params.notesText ?? existing?.notesText ?? '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: productionPresets.roomCode,
        set: {
          ...(params.scenesJson !== undefined ? { scenesJson: params.scenesJson } : {}),
          ...(params.cameraConfigJson !== undefined ? { cameraConfigJson: params.cameraConfigJson } : {}),
          ...(params.notesText !== undefined ? { notesText: params.notesText } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to save production preset:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

const DEFAULT_SITE_SETTINGS: Record<string, string> = {
  contactEmail: 'finecstmedia.org@gmail.com',
  contactPhone: '0783 767039',
};

export async function getSiteSettings(): Promise<Record<string, string>> {
  try {
    const rows = await db.select().from(siteSettings);
    const saved = Object.fromEntries(rows.filter((r) => r.value?.trim()).map((r) => [r.key, r.value]));
    return { ...DEFAULT_SITE_SETTINGS, ...saved };
  } catch (error) {
    console.error('Failed to fetch site settings:', error);
    return { ...DEFAULT_SITE_SETTINGS };
  }
}

export async function updateSiteSettings(entries: Record<string, string>) {
  try {
    const now = new Date();
    for (const [key, value] of Object.entries(entries)) {
      await db
        .insert(siteSettings)
        .values({ key, value, updatedAt: now })
        .onConflictDoUpdate({
          target: siteSettings.key,
          set: { value, updatedAt: now },
        });
    }
    return await getSiteSettings();
  } catch (error) {
    console.error('Failed to update site settings:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveFacebookConnection(params: {
  userId: number;
  fbUserId?: string;
  fbUserName?: string;
  accessToken: string;
  selectedPageId?: string;
  selectedPageName?: string;
  selectedPageAccessToken?: string;
}) {
  try {
    const rows = await db
      .insert(facebookConnections)
      .values({
        userId: params.userId,
        fbUserId: params.fbUserId || null,
        fbUserName: params.fbUserName || null,
        accessToken: params.accessToken,
        selectedPageId: params.selectedPageId || null,
        selectedPageName: params.selectedPageName || null,
        selectedPageAccessToken: params.selectedPageAccessToken || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: facebookConnections.userId,
        set: {
          ...(params.fbUserId !== undefined ? { fbUserId: params.fbUserId } : {}),
          ...(params.fbUserName !== undefined ? { fbUserName: params.fbUserName } : {}),
          accessToken: params.accessToken,
          ...(params.selectedPageId !== undefined ? { selectedPageId: params.selectedPageId } : {}),
          ...(params.selectedPageName !== undefined ? { selectedPageName: params.selectedPageName } : {}),
          ...(params.selectedPageAccessToken !== undefined
            ? { selectedPageAccessToken: params.selectedPageAccessToken }
            : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Failed to save Facebook connection:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getFacebookConnection(userId: number) {
  try {
    const rows = await db
      .select()
      .from(facebookConnections)
      .where(eq(facebookConnections.userId, userId))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to fetch Facebook connection:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteFacebookConnection(userId: number) {
  try {
    await db.delete(facebookConnections).where(eq(facebookConnections.userId, userId));
  } catch (error) {
    console.error('Failed to delete Facebook connection:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
