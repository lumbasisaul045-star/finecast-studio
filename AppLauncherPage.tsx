import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  HelpCircle,
  Loader2,
  LogIn,
  LogOut,
  MessageSquarePlus,
  MonitorPlay,
  Send,
  ShieldCheck,
  Star,
  Users,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { StudioHelpModal } from '../components/StudioHelpModal';
import { useAuth } from '../context/AuthContext';
import { optionalAuthFetch } from '../lib/firebase';
import type { AdminMessageCategory, AppReviewRecord, AppView } from '../types';

interface AppLauncherPageProps {
  onNavigate: (view: AppView) => void;
}

const MESSAGE_CATEGORIES: Array<{ id: AdminMessageCategory; label: string }> = [
  { id: 'issue', label: 'Issue' },
  { id: 'review', label: 'Review' },
  { id: 'recommendation', label: 'Recommendation' },
  { id: 'assistance', label: 'Assistance' },
];

export const AppLauncherPage: React.FC<AppLauncherPageProps> = ({ onNavigate }) => {
  const { firebaseUser, profile, capabilities, login, logout, authError, siteSettings } = useAuth();
  const [helpOpen, setHelpOpen] = useState(false);

  const [msgExpanded, setMsgExpanded] = useState(false);
  const [msgCategory, setMsgCategory] = useState<AdminMessageCategory>('assistance');
  const [msgName, setMsgName] = useState('');
  const [msgContact, setMsgContact] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [msgStatus, setMsgStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewHover, setReviewHover] = useState<number>(0);
  const [reviewName, setReviewName] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSending, setReviewSending] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [latestReview, setLatestReview] = useState<Pick<
    AppReviewRecord,
    'id' | 'reviewerName' | 'rating' | 'comment' | 'platform' | 'createdAt'
  > | null>(null);

  useEffect(() => {
    let active = true;
    const loadLatestReview = async () => {
      try {
        const res = await fetch('/api/reviews/app-latest');
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          latestReview?: Pick<
            AppReviewRecord,
            'id' | 'reviewerName' | 'rating' | 'comment' | 'platform' | 'createdAt'
          > | null;
        };
        if (active && data.latestReview) {
          setLatestReview(data.latestReview);
        }
      } catch {
        // Ignore silent fetch errors
      }
    };
    void loadLatestReview();
    return () => {
      active = false;
    };
  }, []);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const configuredWebsite = (siteSettings['websiteUrl'] || '').trim();
  const websiteHref = /^https?:\/\//i.test(configuredWebsite)
    ? configuredWebsite
    : `${origin}/?mode=web`;

  const policyLinks = [
    { label: 'Privacy Policy', href: `${origin}/privacy?mode=web` },
    { label: 'Terms of Service', href: `${origin}/terms?mode=web` },
    { label: 'Disclaimer', href: `${origin}/disclaimer?mode=web` },
    { label: 'Broadcast Policy', href: `${origin}/broadcast-policy?mode=web` },
    { label: 'Refund Policy', href: `${origin}/refund-policy?mode=web` },
    { label: 'Contact Support', href: `${origin}/contact?mode=web` },
  ];

  const handleSendAdminMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (msgBody.trim().length < 3) {
      setMsgStatus({ ok: false, text: 'Please write your message first.' });
      return;
    }
    setMsgSending(true);
    setMsgStatus(null);
    try {
      const res = await optionalAuthFetch('/api/support-messages', {
        method: 'POST',
        body: JSON.stringify({
          senderName: msgName.trim() || profile?.displayName || firebaseUser?.displayName || 'App User',
          senderEmail: msgContact.trim() || profile?.email || firebaseUser?.email || '',
          category: msgCategory,
          subject: `${msgCategory.charAt(0).toUpperCase() + msgCategory.slice(1)} from FineCast App`,
          message: msgBody.trim(),
          platform: /android/i.test(navigator.userAgent) ? 'android-app' : 'app',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMsgStatus({ ok: false, text: data.error || 'Failed to send message.' });
      } else {
        setMsgStatus({
          ok: true,
          text: 'Message delivered! FineCast Admin Office has been notified.',
        });
        setMsgBody('');
      }
    } catch {
      setMsgStatus({ ok: false, text: 'Network error. Please check your internet and retry.' });
    } finally {
      setMsgSending(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reviewRating < 1 || reviewRating > 5) {
      setReviewStatus({ ok: false, text: 'Please select 1 to 5 stars.' });
      return;
    }
    if (reviewComment.trim().length < 2) {
      setReviewStatus({ ok: false, text: 'Please write a short review.' });
      return;
    }
    setReviewSending(true);
    setReviewStatus(null);
    try {
      const res = await optionalAuthFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          reviewerName:
            reviewName.trim() || profile?.displayName || firebaseUser?.displayName || 'FineCast User',
          reviewerEmail: profile?.email || firebaseUser?.email || '',
          rating: reviewRating,
          comment: reviewComment.trim(),
          platform: /android/i.test(navigator.userAgent) ? 'android-app' : 'app',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        review?: AppReviewRecord;
        error?: string;
      };
      if (!res.ok) {
        setReviewStatus({ ok: false, text: data.error || 'Failed to submit review.' });
      } else {
        if (data.review) {
          setLatestReview(data.review);
        }
        setReviewStatus({
          ok: true,
          text: 'Review submitted to FineCast Admin Office!',
        });
        setReviewComment('');
        setReviewExpanded(false);
      }
    } catch {
      setReviewStatus({ ok: false, text: 'Network error. Please check your internet and retry.' });
    } finally {
      setReviewSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col justify-between">
      {/* Crisp White Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <BrandMark compact />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <HelpCircle className="h-4 w-4 text-emerald-600" />
              <span>Help</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('studio-menu')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D63DC] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
            >
              <span>Studio Menu</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {/* Welcome Heading */}
        <div className="text-center space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
            Welcome to Fine Cast Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Select your studio room or manage your FineCast broadcast account below.
          </p>
        </div>

        {/* Sign Up / Login Section */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          {firebaseUser ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {profile?.displayName || firebaseUser.email}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-emerald-700">
                  {capabilities.plan.toUpperCase()} Plan
                  {profile?.role === 'admin' ? ' · Administrator' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('subscriptions')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-400 cursor-pointer"
                >
                  <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Plans</span>
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-xs sm:text-sm text-slate-600">
                Sign up or log in to sync your studio rooms, subscriptions, and Facebook Live broadcasts.
              </p>
              <button
                type="button"
                onClick={() => void login()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                <span>Sign Up or Log In with Google</span>
              </button>
            </div>
          )}

          {authError && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {authError}
            </p>
          )}
        </div>

        {/* Admin Office Quick Entry (Only shown to Authorized Admin) */}
        {profile?.role === 'admin' && (
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className="flex w-full min-h-[56px] items-center justify-between gap-3 rounded-2xl border-2 border-[#1D63DC] bg-blue-50/70 px-5 py-3.5 text-left hover:bg-blue-50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-5 w-5 text-[#1D63DC] shrink-0" />
              <div>
                <p className="text-sm font-bold text-slate-950">Open FineCast Admin Office</p>
                <p className="text-xs text-slate-600">
                  Live users, inbox messages, star reviews, subscriptions &amp; alerts
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[#1D63DC] shrink-0" />
          </button>
        )}

        {/* Production Room Picker (Responsive Grid on Desktop/Tablet, Stack on Phone) */}
        <div className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Enter Studio Room
          </p>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate('camera')}
              className="flex w-full min-h-[68px] items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4 text-left hover:border-emerald-500 shadow-xs transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
                  <Camera className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-950">Camera</p>
                  <p className="text-xs text-slate-500 line-clamp-1">
                    Wireless studio phone camera
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('producer')}
              className="flex w-full min-h-[68px] items-center justify-between gap-3 rounded-2xl border-2 border-[#1D63DC] bg-white px-4 py-4 text-left hover:bg-blue-50/40 shadow-sm transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1D63DC] text-white">
                  <MonitorPlay className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-950">Producer</p>
                  <p className="text-xs text-slate-600 line-clamp-1">
                    Switcher, audio, MP4 &amp; FB Live
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#1D63DC]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('director')}
              className="flex w-full min-h-[68px] items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-4 text-left hover:border-amber-500 shadow-xs transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-950">Director</p>
                  <p className="text-xs text-slate-500 line-clamp-1">
                    Monitor angles &amp; crew cues
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
          </div>
        </div>

        {/* Message Admin Office + Star Reviews */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Direct Message Box -> Sends Straight to FineCast Admin Office */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <button
              type="button"
              onClick={() => setMsgExpanded((v) => !v)}
              className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#1D63DC] border border-blue-100">
                  <MessageSquarePlus className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-950">
                    Message FineCast Admin Office
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Report an issue, recommendation, or request assistance
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800">
                {msgExpanded ? 'Hide' : 'Write'}
              </span>
            </button>

            {msgExpanded && (
              <form
                onSubmit={handleSendAdminMessage}
                className="mt-3.5 space-y-3 border-t border-slate-200 pt-3.5"
              >
                <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200">
                  {MESSAGE_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setMsgCategory(c.id)}
                      className={`rounded-lg py-2 text-[10px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                        msgCategory === c.id
                          ? 'bg-[#1D63DC] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                {!firebaseUser && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={msgName}
                      onChange={(e) => setMsgName(e.target.value)}
                      placeholder="Your name"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                    />
                    <input
                      type="text"
                      value={msgContact}
                      onChange={(e) => setMsgContact(e.target.value)}
                      placeholder="Email or phone (optional)"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                    />
                  </div>
                )}

                <textarea
                  rows={3}
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  placeholder="Write your issue, app review, recommendation, or assistance request..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                />

                {msgStatus && (
                  <p
                    className={`flex items-center gap-1.5 text-xs font-medium ${
                      msgStatus.ok ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {msgStatus.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                    <span>{msgStatus.text}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={msgSending}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {msgSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>{msgSending ? 'Sending...' : 'Send to Admin Office'}</span>
                </button>
              </form>
            )}
          </div>

          {/* App Star Reviews -> Rotates to Show Only the Latest Submitted Review */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex min-h-[44px] items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 border border-amber-200">
                  <Star className="h-4 w-4 fill-amber-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-950">
                    App Reviews &amp; Stars
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Rate FineCast Studio &amp; send to Admin Office
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewExpanded((v) => !v)}
                className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                {reviewExpanded ? 'Hide' : 'Rate App'}
              </button>
            </div>

            {latestReview && (
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="flex items-center gap-0.5"
                    aria-label={`${latestReview.rating} out of 5 stars`}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-3.5 w-3.5 ${
                          n <= latestReview.rating
                            ? 'text-amber-500 fill-amber-400'
                            : 'text-slate-300'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    Submitted to Admin Office
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  &ldquo;{latestReview.comment}&rdquo;
                </p>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-bold text-slate-900">{latestReview.reviewerName}</span>
                  <span>{new Date(latestReview.createdAt).toLocaleDateString()}</span>
                </div>
              </div>
            )}

            {reviewStatus && (
              <p
                className={`flex items-center gap-1.5 text-xs font-medium ${
                  reviewStatus.ok ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {reviewStatus.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                <span>{reviewStatus.text}</span>
              </p>
            )}

            {reviewExpanded && (
              <form
                onSubmit={handleSubmitReview}
                className="space-y-3 border-t border-slate-200 pt-3.5"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-1.5">
                    Tap Stars ({reviewRating} / 5)
                  </p>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((starVal) => {
                      const active = starVal <= (reviewHover || reviewRating);
                      return (
                        <button
                          key={starVal}
                          type="button"
                          onClick={() => setReviewRating(starVal)}
                          onMouseEnter={() => setReviewHover(starVal)}
                          onMouseLeave={() => setReviewHover(0)}
                          aria-label={`Rate ${starVal} star${starVal > 1 ? 's' : ''}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 hover:border-amber-400 transition-colors cursor-pointer"
                        >
                          <Star
                            className={`h-5 w-5 transition-colors ${
                              active ? 'text-amber-500 fill-amber-400' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!firebaseUser && (
                  <input
                    type="text"
                    value={reviewName}
                    onChange={(e) => setReviewName(e.target.value)}
                    placeholder="Your name (e.g. Pastor John / Studio Crew)"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                )}

                <textarea
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share your experience using FineCast Studio..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={reviewSending}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-60 cursor-pointer"
                >
                  {reviewSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>{reviewSending ? 'Submitting...' : 'Submit Star Review to Admin Office'}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Policies & Support */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Policies &amp; Support
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs">
            {policyLinks.map((p) => (
              <a
                key={p.label}
                href={p.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-[#1D63DC] transition-colors"
              >
                <span>{p.label}</span>
                <ExternalLink className="h-3 w-3 text-slate-400" />
              </a>
            ))}
          </div>
        </div>
      </main>

      {/* Bottom: Visit Website Link */}
      <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center">
        <a
          href={websiteHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-5 py-2 text-xs font-bold text-slate-900 hover:border-[#1D63DC] hover:text-[#1D63DC] transition-colors"
        >
          <span>Visit FineCast Website</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </footer>

      <StudioHelpModal open={helpOpen} initialRole="producer" onClose={() => setHelpOpen(false)} />
    </div>
  );
};

export default AppLauncherPage;
