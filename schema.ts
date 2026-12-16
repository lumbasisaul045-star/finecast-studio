import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('user'), // 'user' | 'admin'
  plan: text('plan').notNull().default('free'), // 'free' | 'monthly' | 'lifetime'
  subscriptionStatus: text('subscription_status').notNull().default('active'), // 'active' | 'expired' | 'suspended'
  subscriptionStartedAt: timestamp('subscription_started_at'),
  subscriptionExpiresAt: timestamp('subscription_expires_at'),
  suspended: boolean('suspended').notNull().default(false),
  lastLoginAt: timestamp('last_login_at'),
  lastSeenAt: timestamp('last_seen_at'),
  lastPlatform: text('last_platform'),
  currentView: text('current_view'),
  loginCount: integer('login_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appSessions = pgTable('app_sessions', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id').notNull().unique(),
  userId: integer('user_id').references(() => users.id),
  email: text('email'),
  displayName: text('display_name'),
  platform: text('platform').notNull().default('web'),
  appMode: boolean('app_mode').notNull().default(false),
  currentView: text('current_view').notNull().default('home'),
  roomCode: text('room_code'),
  userAgentSummary: text('user_agent_summary'),
  lastHeartbeatAt: timestamp('last_heartbeat_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminMessages = pgTable('admin_messages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  senderName: text('sender_name').notNull(),
  senderEmail: text('sender_email'),
  category: text('category').notNull().default('assistance'), // 'issue' | 'review' | 'recommendation' | 'assistance'
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  platform: text('platform').notNull().default('app'),
  status: text('status').notNull().default('unread'), // 'unread' | 'read' | 'resolved'
  adminReply: text('admin_reply'),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appReviews = pgTable('app_reviews', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  reviewerName: text('reviewer_name').notNull(),
  reviewerEmail: text('reviewer_email'),
  rating: integer('rating').notNull(), // 1 - 5 stars
  comment: text('comment').notNull(),
  platform: text('platform').notNull().default('app'),
  publishedToWebsite: boolean('published_to_website').notNull().default(false),
  publishedAt: timestamp('published_at'),
  publishedByUid: text('published_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  email: text('email').notNull(),
  plan: text('plan').notNull(), // 'monthly' | 'lifetime'
  amountKes: integer('amount_kes').notNull(),
  paymentMethod: text('payment_method').notNull(), // 'bank' | 'paybill'
  transactionRef: text('transaction_ref').notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  adminNote: text('admin_note'),
  verifiedByUid: text('verified_by_uid'),
  verifiedAt: timestamp('verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rooms = pgTable('rooms', {
  id: serial('id').primaryKey(),
  roomCode: text('room_code').notNull().unique(),
  ownerId: integer('owner_id').references(() => users.id),
  ownerUid: text('owner_uid'),
  title: text('title').notNull().default('Live Production'),
  localNetworkHint: text('local_network_hint'),
  isActive: boolean('is_active').notNull().default(true),
  activeCameraCount: integer('active_camera_count').notNull().default(0),
  recordingActive: boolean('recording_active').notNull().default(false),
  liveActive: boolean('live_active').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
});

export const roomMessages = pgTable('room_messages', {
  id: serial('id').primaryKey(),
  roomCode: text('room_code').notNull(),
  senderRole: text('sender_role').notNull(), // 'producer' | 'director'
  senderName: text('sender_name').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const productionPresets = pgTable('production_presets', {
  id: serial('id').primaryKey(),
  roomCode: text('room_code').notNull().unique(),
  scenesJson: text('scenes_json').notNull().default('[]'),
  cameraConfigJson: text('camera_config_json').notNull().default('{}'),
  notesText: text('notes_text').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const siteSettings = pgTable('site_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const facebookConnections = pgTable('facebook_connections', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull()
    .unique(),
  fbUserId: text('fb_user_id'),
  fbUserName: text('fb_user_name'),
  accessToken: text('access_token').notNull(),
  selectedPageId: text('selected_page_id'),
  selectedPageName: text('selected_page_name'),
  selectedPageAccessToken: text('selected_page_access_token'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  payments: many(payments),
  rooms: many(rooms),
  appSessions: many(appSessions),
  adminMessages: many(adminMessages),
  appReviews: many(appReviews),
  facebookConnection: one(facebookConnections, {
    fields: [users.id],
    references: [facebookConnections.userId],
  }),
}));

export const appSessionsRelations = relations(appSessions, ({ one }) => ({
  user: one(users, {
    fields: [appSessions.userId],
    references: [users.id],
  }),
}));

export const adminMessagesRelations = relations(adminMessages, ({ one }) => ({
  user: one(users, {
    fields: [adminMessages.userId],
    references: [users.id],
  }),
}));

export const appReviewsRelations = relations(appReviews, ({ one }) => ({
  user: one(users, {
    fields: [appReviews.userId],
    references: [users.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  user: one(users, {
    fields: [payments.userId],
    references: [users.id],
  }),
}));

export const roomsRelations = relations(rooms, ({ one }) => ({
  owner: one(users, {
    fields: [rooms.ownerId],
    references: [users.id],
  }),
}));
