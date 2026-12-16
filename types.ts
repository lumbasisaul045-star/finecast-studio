export type AppView =
  | 'home'
  | 'studio-menu'
  | 'producer'
  | 'camera'
  | 'director'
  | 'subscriptions'
  | 'admin'
  | 'terms'
  | 'privacy'
  | 'disclaimer'
  | 'broadcast-policy'
  | 'refund-policy'
  | 'contact';

export type SubscriptionPlan = 'free' | 'monthly' | 'lifetime';

export interface PlanCapabilities {
  plan: SubscriptionPlan;
  maxCameras: number;
  maxRecordingSeconds: number | null;
  facebookStreaming: boolean;
  maxFacebookLiveSeconds: number | null;
  trialActive?: boolean;
  trialDaysRemaining?: number;
  trialEndsAt?: string | null;
  advancedSettings: boolean;
  priceKes: number;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  role: 'user' | 'admin';
  plan: SubscriptionPlan;
  subscriptionStatus: 'active' | 'expired' | 'suspended';
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  suspended: boolean;
  lastLoginAt?: string | null;
  lastSeenAt?: string | null;
  lastPlatform?: string | null;
  currentView?: string | null;
  loginCount?: number;
  createdAt?: string | null;
}

export interface AppSessionRecord {
  id: number;
  sessionId: string;
  userId: number | null;
  email: string | null;
  displayName: string | null;
  platform: string;
  appMode: boolean;
  currentView: string;
  roomCode: string | null;
  userAgentSummary: string | null;
  lastHeartbeatAt: string;
  createdAt: string;
}

export type AdminMessageCategory = 'issue' | 'review' | 'recommendation' | 'assistance';

export interface AdminMessageRecord {
  id: number;
  userId: number | null;
  senderName: string;
  senderEmail: string | null;
  category: AdminMessageCategory;
  subject: string;
  message: string;
  platform: string;
  status: 'unread' | 'read' | 'resolved';
  adminReply: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface AppReviewRecord {
  id: number;
  userId: number | null;
  reviewerName: string;
  reviewerEmail: string | null;
  rating: number;
  comment: string;
  platform: string;
  publishedToWebsite: boolean;
  publishedAt: string | null;
  publishedByUid: string | null;
  createdAt: string;
}

export interface ConnectedCameraInfo {
  clientId: string;
  slot: number;
  deviceName: string;
  facingMode: string;
  resolution: string;
  battery: number | null;
  temperature: number | null;
}

export type AudioSourceMode = 'afv' | 'mix' | 'producer_mic' | 'cam1' | 'cam2' | 'cam3' | 'cam4';

export interface ProductionState {
  previewSource: string; // 'cam1' | 'cam2' | 'cam3' | 'cam4' | 'media1' | 'media2'
  programSource: string;
  isRecording: boolean;
  recordingSeconds: number;
  isLive: boolean;
  afv: boolean;
  audioSourceMode?: AudioSourceMode;
  masterVolume: number;
  cameraVolumes: Record<string, number>;
  cameraMutes: Record<string, boolean>;
  activeSceneName: string;
}

export interface ChatMessage {
  id: number;
  roomCode: string;
  senderRole: 'producer' | 'director';
  senderName: string;
  message: string;
  createdAt: string;
}

export interface ProductionScene {
  id: string;
  name: string;
  layout: 'single' | 'pip' | 'split';
  primarySource: string;
  secondarySource?: string;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'image';
  mimeType?: string;
  durationSeconds?: number;
  url: string;
}

export interface PaymentRecord {
  id: number;
  userId: number;
  email: string;
  plan: 'monthly' | 'lifetime';
  amountKes: number;
  paymentMethod: 'bank' | 'paybill';
  transactionRef: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string | null;
  verifiedByUid: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface BroadcastOverlayConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  runningText: string;
  showClock: boolean;
  accentColor: string;
  tickerBgColor: string;
  clockBgColor: string;
  cardBgColor: string;
  topRightTag: string;
  topRightTagBgColor: string;
  logoDataUrl: string | null;
  customLowerThirdUrl: string | null;
  useCustomLowerThird: boolean;
}

export const DEFAULT_BROADCAST_OVERLAY: BroadcastOverlayConfig = {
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

