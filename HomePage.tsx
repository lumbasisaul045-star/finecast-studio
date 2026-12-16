import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Loader2,
  LogOut,
  Menu,
  Radio,
  ShieldCheck,
  Star,
  UserPlus,
  X,
} from 'lucide-react';
import heroPrismImg from '../assets/images/hero_prism_stage_1797322697108.jpg';
import workflowRigImg from '../assets/images/workflow_mobile_camera_1797011584994.jpg';
import { BrandMark } from '../components/BrandMark';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../context/AuthContext';
import { optionalAuthFetch } from '../lib/firebase';
import type { AppReviewRecord, AppView } from '../types';

interface HomePageProps {
  onNavigate: (view: AppView) => void;
  onSelectPlan?: (plan: 'monthly' | 'lifetime') => void;
  appOnlyNotice?: string | null;
  onDismissAppOnlyNotice?: () => void;
}

const FEATURES = [
  {
    num: '01',
    title: 'Multi-camera live production',
    desc: 'Combine multiple smartphone camera feeds inside one unified broadcast switcher console with live preview and program output.',
  },
  {
    num: '02',
    title: 'Smartphones as wireless cameras',
    desc: 'Turn Android phones, iPhones, or laptops into wireless studio cameras using 1080p, 720p, or 480p front and rear lenses.',
  },
  {
    num: '03',
    title: 'Control from phone or computer',
    desc: 'Operate the Producer console from a desktop computer or landscape smartphone while a Director monitors feeds remotely.',
  },
  {
    num: '04',
    title: 'Room code camera pairing',
    desc: 'Generate an instant production room code on the Producer screen and pair cameras securely in seconds without complex IP setup.',
  },
  {
    num: '05',
    title: 'Same Wi-Fi network discovery',
    desc: 'Devices on the same Wi-Fi network detect active local production rooms automatically for fast, low-latency WebRTC pairing.',
  },
  {
    num: '06',
    title: 'Live video preview & switching',
    desc: 'Stage incoming feeds in Preview before executing instant CUT switches or smooth cross-dissolve TRANSITION effects to Program.',
  },
  {
    num: '07',
    title: 'Broadcast audio management',
    desc: 'Control master gain, individual camera or mixer/soundcard audio inputs, stereo L/R meters, and Audio Follow Video (AFV) routing.',
  },
  {
    num: '08',
    title: 'Universal MP4 recording',
    desc: 'Record the mixed program video and original audio cleanly into universal MP4 files ready for your phone gallery and editing.',
  },
  {
    num: '09',
    title: 'Facebook Live broadcasting',
    desc: 'Authenticate via Meta Graph API or Stream Key, choose your eligible Facebook Page, and broadcast live via RTMPS.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Download & Install FineCast App',
    detail:
      'Download FINECAST MEDIA onto your Android phone or Windows PC, open the installed app, and tap PRODUCER to get your room PIN.',
  },
  {
    step: '02',
    title: 'Connect Wireless Cameras',
    detail:
      'Open the FINECAST MEDIA app on smartphones, tap CAMERA, enter the room code or tap a Wi-Fi room, and connect.',
  },
  {
    step: '03',
    title: 'Switch, Monitor & Mix',
    detail:
      'Preview angles inside the app, balance original sound or mixer audio with L/R meters, coordinate with Director, and CUT or TRANSITION.',
  },
  {
    step: '04',
    title: 'Save MP4 or Go Live on Facebook',
    detail:
      'Save your finished MP4 program directly to your device gallery or broadcast straight to your Facebook Page.',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  onNavigate,
  onSelectPlan,
  appOnlyNotice,
  onDismissAppOnlyNotice,
}) => {
  const { firebaseUser, profile, login, logout, authError, siteSettings } = useAuth();
  const [heroImgOk, setHeroImgOk] = useState(true);
  const [rigImgOk, setRigImgOk] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [websiteReviews, setWebsiteReviews] = useState<
    Array<
      Pick<
        AppReviewRecord,
        'id' | 'reviewerName' | 'rating' | 'comment' | 'platform' | 'publishedAt' | 'createdAt'
      >
    >
  >([]);
  const [reviewSummary, setReviewSummary] = useState<{
    averageRating: number;
    totalPublished: number;
  }>({
    averageRating: 0,
    totalPublished: 0,
  });
  const [followOpen, setFollowOpen] = useState(false);
  const [followName, setFollowName] = useState('');
  const [followEmail, setFollowEmail] = useState('');
  const [followSending, setFollowSending] = useState(false);
  const [followStatus, setFollowStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isFollowing, setIsFollowing] = useState(() => {
    try {
      return window.localStorage.getItem('finecast_website_following') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (firebaseUser?.email && !followEmail) {
      setFollowEmail(firebaseUser.email);
    }
    if ((profile?.displayName || firebaseUser?.displayName) && !followName) {
      setFollowName(profile?.displayName || firebaseUser?.displayName || '');
    }
  }, [firebaseUser?.email, firebaseUser?.displayName, profile?.displayName, followEmail, followName]);

  const handleFollowWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailVal = (followEmail || firebaseUser?.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setFollowStatus({ ok: false, text: 'Please enter a valid email address.' });
      return;
    }
    setFollowSending(true);
    setFollowStatus(null);
    try {
      const res = await optionalAuthFetch('/api/website/follow', {
        method: 'POST',
        body: JSON.stringify({
          followerName: (followName || profile?.displayName || firebaseUser?.displayName || '').trim(),
          followerEmail: emailVal,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setFollowStatus({ ok: false, text: data.error || 'Could not save follow request.' });
      } else {
        setIsFollowing(true);
        try {
          window.localStorage.setItem('finecast_website_following', '1');
        } catch {
          // Ignore storage failures
        }
        setFollowStatus({
          ok: true,
          text: data.message || 'You are now following FINECAST MEDIA for new updates!',
        });
      }
    } catch {
      setFollowStatus({ ok: false, text: 'Network error. Please try again.' });
    } finally {
      setFollowSending(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadWebsiteReviews = async () => {
      try {
        const res = await fetch('/api/reviews/website');
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          reviews?: Array<
            Pick<
              AppReviewRecord,
              'id' | 'reviewerName' | 'rating' | 'comment' | 'platform' | 'publishedAt' | 'createdAt'
            >
          >;
          averageRating?: number;
          totalPublished?: number;
        };
        if (active) {
          setWebsiteReviews(data.reviews || []);
          setReviewSummary({
            averageRating: Number(data.averageRating || 0),
            totalPublished: Number(data.totalPublished || 0),
          });
        }
      } catch {
        // Ignore silent fetch error
      }
    };
    void loadWebsiteReviews();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const scrollToSection = (id: string) => {
    setMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const supportEmail = siteSettings['contactEmail'] || 'finecstmedia.org@gmail.com';
  const supportPhone = siteSettings['contactPhone'] || '0783 767039';
  const whatsappDigits = supportPhone.replace(/\D/g, '');
  const whatsappHref =
    whatsappDigits.startsWith('0') && whatsappDigits.length === 10
      ? `https://wa.me/254${whatsappDigits.slice(1)}`
      : `https://wa.me/${whatsappDigits}`;

  return (
    <div className="min-h-screen bg-white text-[#0F172A]">
      {/* Clean Single-Row White Navigation Header Matching Reference */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="whitespace-nowrap shrink-0"
          >
            <BrandMark />
          </a>

          {/* Desktop Section Links */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#about"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              About
            </a>
            <a
              href="#features"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#reviews"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Reviews
            </a>
            <a
              href="#plans"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </a>
            <a
              href="/contact"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate('contact');
                }
              }}
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Contact Us
            </a>
          </nav>

          {/* Right Action Controls: [Log In] [Start Free / Studio] [≡] */}
          <div className="flex items-center gap-2 shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors max-w-[130px] sm:max-w-[180px] cursor-pointer"
                title={firebaseUser.email || 'Account'}
              >
                <span className="truncate">
                  {profile?.displayName || firebaseUser.email?.split('@')[0] || 'Account'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void login()}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Log In
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setFollowStatus(null);
                setFollowOpen(true);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 sm:px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
                isFollowing
                  ? 'border border-emerald-600/30 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-[#1D63DC] text-white hover:bg-blue-700'
              }`}
            >
              {isFollowing ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
              <span>{isFollowing ? 'Following' : 'Follow'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-2 text-slate-800 hover:bg-slate-50 transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </div>

        {appOnlyNotice && (
          <div className="flex items-center justify-center gap-3 border-t border-blue-200 bg-blue-50 px-4 py-2 text-center text-xs font-semibold text-blue-900">
            <span>{appOnlyNotice}</span>
            {onDismissAppOnlyNotice && (
              <button
                type="button"
                onClick={onDismissAppOnlyNotice}
                className="rounded px-1.5 py-0.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
              >
                OK
              </button>
            )}
          </div>
        )}

        {authError && (
          <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">
            {authError}
          </div>
        )}
      </header>

      {/* Clean White Navigation MENU Drawer (Android & Computer) */}
      {menuOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
        >
          <div className="flex h-full w-full max-w-[330px] flex-col border-l border-slate-200 bg-white p-5 text-slate-900 shadow-2xl overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <BrandMark compact />
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 border-b border-slate-200 pb-4">
              {firebaseUser ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {profile?.displayName || firebaseUser.email}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                    {firebaseUser.email}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void logout();
                    }}
                    className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void login();
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>Sign Up / Log In with Google</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setFollowStatus(null);
                  setFollowOpen(true);
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-[#1D63DC] hover:bg-blue-100 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                <span>{isFollowing ? 'Following New Updates' : 'Follow for New Updates'}</span>
              </button>
            </div>

            <nav className="mt-4 flex flex-col gap-1 text-sm">
              <button
                type="button"
                onClick={() => scrollToSection('about')}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                About
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                Features
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('how-it-works')}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                How It Works
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('reviews')}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                User Reviews
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('plans')}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                Subscription Plans
              </button>
              <a
                href="/subscriptions"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    setMenuOpen(false);
                    onNavigate('subscriptions');
                  }
                }}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                Billing &amp; Upgrades
              </a>
              <a
                href="/contact"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    setMenuOpen(false);
                    onNavigate('contact');
                  }
                }}
                className="rounded-lg px-3 py-2.5 text-left font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
              >
                Contact Us
              </a>
              {profile?.role === 'admin' && (
                <a
                  href="/admin"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                      e.preventDefault();
                      setMenuOpen(false);
                      onNavigate('admin');
                    }
                  }}
                  className="rounded-lg px-3 py-2.5 text-left font-bold text-[#1D63DC] hover:bg-blue-50 cursor-pointer"
                >
                  FineCast Admin Office
                </a>
              )}
            </nav>

            <div className="mt-auto border-t border-slate-200 pt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="hover:text-slate-900"
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="hover:text-slate-900"
              >
                Terms
              </a>
              <a
                href="/disclaimer"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="hover:text-slate-900"
              >
                Disclaimer
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Full-Bleed Atmospheric Prism Hero Matching Screenshot Composition */}
      <section id="top" className="relative overflow-hidden bg-[#060B16] text-white">
        {heroImgOk && (
          <img
            src={heroPrismImg}
            alt="FineCast Media optical broadcast prism light stage"
            onError={() => setHeroImgOk(false)}
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#060B16]/85 via-[#070E1D]/60 to-[#060B16]/45" />

        <div className="relative mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-20 lg:py-24">
          <div className="max-w-3xl">
            <h1
              className="font-display font-extrabold tracking-tight text-white leading-[1.06]"
              style={{ fontSize: 'clamp(2.25rem, 4.8vw, 3.75rem)', textWrap: 'balance' }}
            >
              Send Live Multi-Camera Video From Your Studio App
            </h1>

            <div className="mt-5 rounded-xl border border-red-500/75 bg-slate-950/60 backdrop-blur-xs px-4 py-3 sm:px-5 sm:py-3.5 max-w-2xl">
              <p className="text-sm sm:text-base font-semibold leading-snug text-white">
                Download the FINECAST MEDIA App for Android &amp; Windows — built for creators,
                churches, event teams, and mobile broadcasters.
              </p>
            </div>

            <div className="mt-7 flex flex-wrap items-start gap-3">
              <PWAInstallButton variant="hero" label="Download FineCast App" />

              <a
                href="/subscriptions"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    onNavigate('subscriptions');
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-white/30 bg-white/10 backdrop-blur-xs px-5 py-3 text-sm font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>View Plans &amp; Billing</span>
              </a>

              {profile?.role === 'admin' && (
                <a
                  href="/admin"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                      e.preventDefault();
                      onNavigate('admin');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-400/50 bg-blue-950/60 px-4 py-3 text-xs font-bold text-blue-200 hover:bg-blue-900/70 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Admin Office</span>
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Crisp White Intro Overview & Green Checkmark Proof List (Exact Reference Pattern) */}
      <section className="border-b border-slate-200 bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="max-w-4xl">
            <p className="text-base sm:text-lg leading-relaxed text-slate-700 font-normal">
              FINECAST MEDIA runs live production exclusively inside the downloadable App for Android
              and Windows. Install the App on your devices to connect wireless phone cameras via room
              PIN or Wi-Fi, mix original audio, record MP4 broadcasts, and stream to Facebook Live.
            </p>

            <ul className="mt-7 space-y-4">
              <li className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#62AE18] text-white">
                  <Check className="h-4 w-4 stroke-[3]" />
                </span>
                <span className="text-base sm:text-lg font-bold italic leading-snug text-slate-900">
                  Download the FineCast App and start with Google sign-in on Android or Windows.
                </span>
              </li>
              <li className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#62AE18] text-white">
                  <Check className="h-4 w-4 stroke-[3]" />
                </span>
                <span className="text-base sm:text-lg font-bold italic leading-snug text-slate-900">
                  Switch live smartphone feeds, lower thirds, and original mixer audio inside the studio app.
                </span>
              </li>
              <li className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#62AE18] text-white">
                  <Check className="h-4 w-4 stroke-[3]" />
                </span>
                <span className="text-base sm:text-lg font-bold italic leading-snug text-slate-900">
                  Record clean MP4 videos straight to your phone gallery or stream live to Facebook Pages.
                </span>
              </li>
            </ul>
          </div>

          {/* Crisp Framed App Overview Card */}
          <div className="mt-10 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#161E35] px-5 py-3 text-white">
              <span className="font-display text-xs sm:text-sm font-bold tracking-wide uppercase">
                INSIDE THE FINECAST APP · ROUTING OVERVIEW
              </span>
              <span className="inline-flex items-center gap-2 rounded-md border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>ANDROID &amp; WINDOWS APP</span>
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-white">
              <div className="p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-[#1D63DC]">
                  01 · Producer Console
                </p>
                <p className="mt-1.5 text-sm font-semibold text-slate-900">
                  Multi-Camera Switcher &amp; Mixer
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Switch up to 4 feeds live with CUT or TRANSITION, overlay graphics, and mix camera
                  or external mixer sound.
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  02 · Wireless Cameras
                </p>
                <p className="mt-1.5 text-sm font-semibold text-slate-900">
                  1080p / 720p Smartphone Lenses
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Pair Android phones and computers in one tap using your Room PIN over Wi-Fi or mobile
                  data.
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-red-600">
                  03 · Director &amp; Live Output
                </p>
                <p className="mt-1.5 text-sm font-semibold text-slate-900">
                  MP4 Gallery Save &amp; Facebook Live
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Monitor angles remotely, send crew cues, save universal MP4 recordings, and broadcast
                  to Facebook Pages.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* About FineCast Media */}
      <section id="about" className="border-b border-slate-200 bg-[#F8FAFC] py-16">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 aspect-[4/3] shadow-sm">
              {rigImgOk ? (
                <img
                  src={workflowRigImg}
                  alt="Smartphone mounted in compact studio camera rig"
                  onError={() => setRigImgOk(false)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center p-6 text-sm text-slate-300">
                  <Radio className="mr-2 h-5 w-5 text-blue-400" />
                  <span>Wireless Smartphone Studio Rig</span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <p className="text-xs font-bold uppercase tracking-wider text-[#1D63DC]">
              About FineCast Media
            </p>
            <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              Built for creators, churches, event teams, and mobile broadcasters.
            </h2>
            <p className="mt-4 text-sm sm:text-base leading-relaxed text-slate-600">
              {siteSettings['aboutText'] ||
                'FINECAST MEDIA replaces expensive hardware video switchers and HDMI capture boxes with a unified studio console. Pair multiple smartphones wirelessly over Wi-Fi or the internet, coordinate cues between a Producer and Director in real time, balance original audio feeds, record clean MP4 broadcasts, and stream straight to Facebook Live.'}
            </p>
            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-200 pt-6 sm:grid-cols-3">
              <div>
                <p className="font-mono text-lg font-bold text-slate-950">3 Roles</p>
                <p className="mt-1 text-xs text-slate-600">Producer, Camera, Director</p>
              </div>
              <div>
                <p className="font-mono text-lg font-bold text-emerald-700">1080p / 720p</p>
                <p className="mt-1 text-xs text-slate-600">Selectable mobile capture feeds</p>
              </div>
              <div>
                <p className="font-mono text-lg font-bold text-[#1D63DC]">RTMPS Live</p>
                <p className="mt-1 text-xs text-slate-600">Direct Facebook Page integration</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Production Capabilities */}
      <section id="features" className="border-b border-slate-200 bg-white py-16">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-[#1D63DC]">
              Production Capabilities
            </p>
            <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              Every essential broadcast control in one console.
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat) => (
              <div
                key={feat.num}
                className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5 transition-colors hover:border-blue-300 hover:bg-white"
              >
                <p className="font-mono text-xs font-bold text-[#1D63DC]">{feat.num}</p>
                <h3 className="mt-2 font-display text-base font-bold text-slate-900">
                  {feat.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{feat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="border-b border-slate-200 bg-[#F8FAFC] py-16">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                How It Works
              </p>
              <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                On air in four practical steps.
              </h2>
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <span className="font-mono text-xs font-bold text-[#1D63DC]">
                  Step {item.step}
                </span>
                <h3 className="mt-2 font-display text-base font-bold text-slate-900">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* User Reviews & Star Ratings (Approved by FineCast Admin Office) */}
      <section id="reviews" className="border-b border-slate-200 bg-white py-16">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-600">
                User Reviews
              </p>
              <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                What FineCast Studio users say.
              </h2>
            </div>

            {reviewSummary.totalPublished > 0 && (
              <div className="flex items-center gap-3 text-xs text-slate-700">
                <div
                  className="flex items-center gap-0.5"
                  aria-label={`Average rating ${reviewSummary.averageRating} out of 5`}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      className={`h-4 w-4 ${
                        n <= Math.round(reviewSummary.averageRating)
                          ? 'text-amber-500 fill-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono font-bold text-slate-950 tabular-nums">
                  {reviewSummary.averageRating.toFixed(1)} / 5
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="tabular-nums text-slate-600">
                  {reviewSummary.totalPublished} verified review
                  {reviewSummary.totalPublished === 1 ? '' : 's'}
                </span>
              </div>
            )}
          </div>

          {websiteReviews.length === 0 ? (
            <div className="mt-8 rounded-xl border border-slate-200 bg-[#F8FAFC] p-6 text-xs text-slate-600">
              Verified star reviews submitted by FineCast App users appear here once published from
              the FineCast Admin Office.
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {websiteReviews.map((rev) => (
                <article
                  key={rev.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-[#F8FAFC] p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className="flex items-center gap-0.5"
                        aria-label={`${rev.rating} out of 5 stars`}
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`h-4 w-4 ${
                              n <= rev.rating
                                ? 'text-amber-500 fill-amber-400'
                                : 'text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="font-mono text-xs font-bold text-amber-700 tabular-nums">
                        {rev.rating}.0 / 5
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-slate-700">
                      &ldquo;{rev.comment}&rdquo;
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500">
                    <span className="font-bold text-slate-900">{rev.reviewerName}</span>
                    <span aria-hidden="true">·</span>
                    <span>FineCast User</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(rev.publishedAt || rev.createdAt).toLocaleDateString()}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Subscription Plans */}
      <section id="plans" className="border-b border-slate-200 bg-[#F8FAFC] py-16">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#1D63DC]">
                Subscription Plans
              </p>
              <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                Transparent Kenyan Shilling pricing with manual payment verification.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('subscriptions')}
              className="text-xs font-bold text-[#1D63DC] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Payment Instructions →
            </button>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Free Plan */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Free Plan
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-extrabold text-slate-950">KSh 0</span>
                  <span className="text-xs text-slate-500">7-day trial</span>
                </div>
                <ul className="mt-6 space-y-2.5 text-xs text-slate-700">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Up to 4 connected cameras</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>7-day Facebook Live trial (30 min/stream)</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Maximum 10 minutes local recording</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Basic production switcher tools</span>
                  </li>
                </ul>
              </div>
              <div className="mt-8 rounded-lg border border-slate-200 bg-slate-50 py-2.5 px-3 text-center text-xs font-semibold text-slate-700">
                Included Free Inside the FineCast App
              </div>
            </div>

            {/* Monthly Plan */}
            <div className="flex flex-col justify-between rounded-2xl border-2 border-[#1D63DC] bg-white p-6 shadow-md">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#1D63DC]">
                  Monthly Plan
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-extrabold text-slate-950">
                    KSh 1,500
                  </span>
                  <span className="text-xs text-slate-500">per month</span>
                </div>
                <ul className="mt-6 space-y-2.5 text-xs text-slate-700">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Maximum 3 connected cameras</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Maximum 30 minutes recording</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Full production tools included</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Facebook Live streaming</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Advanced production settings</span>
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectPlan?.('monthly');
                  onNavigate('subscriptions');
                }}
                className="mt-8 w-full rounded-lg bg-[#1D63DC] py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer"
              >
                Select Monthly Plan
              </button>
            </div>

            {/* Lifetime Plan */}
            <div className="flex flex-col justify-between rounded-2xl border border-emerald-300 bg-white p-6 shadow-xs">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  Lifetime Plan
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-extrabold text-slate-950">
                    KSh 5,000
                  </span>
                  <span className="text-xs text-slate-500">one-time payment</span>
                </div>
                <ul className="mt-6 space-y-2.5 text-xs text-slate-700">
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Full software access (no recurring fees)</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Full production tools</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Maximum available camera support</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Full recording functionality</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Advanced settings &amp; Facebook Live</span>
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectPlan?.('lifetime');
                  onNavigate('subscriptions');
                }}
                className="mt-8 w-full rounded-lg bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
              >
                Select Lifetime Plan
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs shadow-xs">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <span className="text-slate-500">Bank Account: </span>
                <span className="font-mono font-bold text-slate-950">01102855773001</span>
              </div>
              <div>
                <span className="text-slate-500">Paybill Business Number: </span>
                <span className="font-mono font-bold text-slate-950">400200</span>
              </div>
            </div>
            <span className="text-slate-600">
              Subscriptions activate after administrator verification of your transaction reference.
            </span>
          </div>
        </div>
      </section>

      {/* Second (Bottom) Download App Section */}
      <section className="border-b border-slate-200 bg-white py-12">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-5 px-5 sm:px-8 md:flex-row md:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#1D63DC]">
              Download FineCast App
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-slate-950">
              Start broadcasting from your phone or computer.
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Install the standalone FINECAST MEDIA App on Android or Windows to open Studio.
            </p>
          </div>
          <PWAInstallButton variant="hero" label="Download FineCast App" />
        </div>
      </section>

      {/* Clean White Footer with Facebook, X & Instagram @finecast media */}
      <footer className="bg-[#F8FAFC] py-12 text-xs text-slate-600">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-5 sm:px-8 md:grid-cols-4">
          <div>
            <BrandMark compact />
            <p className="mt-3 leading-relaxed">
              Professional multi-camera live broadcasting studio powered by your smartphone.
            </p>
            <p className="mt-3 text-slate-600">
              Email:{' '}
              <a
                href={`mailto:${supportEmail}`}
                className="font-medium text-slate-900 hover:text-[#1D63DC] underline-offset-2 hover:underline"
              >
                {supportEmail}
              </a>
            </p>
            <p className="mt-1 text-slate-600">
              WhatsApp Only:{' '}
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono font-semibold text-emerald-700 hover:underline"
              >
                {supportPhone}
              </a>
            </p>
          </div>

          <div>
            <p className="font-bold text-slate-900">FineCast App</p>
            <ul className="mt-3 space-y-2">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setFollowStatus(null);
                    setFollowOpen(true);
                  }}
                  className="hover:text-[#1D63DC] cursor-pointer"
                >
                  Follow for Updates
                </button>
              </li>
              <li>
                <a
                  href="/subscriptions"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                      e.preventDefault();
                      onNavigate('subscriptions');
                    }
                  }}
                  className="hover:text-[#1D63DC] cursor-pointer"
                >
                  Subscription Plans
                </a>
              </li>
              <li>
                <a
                  href="/contact"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                      e.preventDefault();
                      onNavigate('contact');
                    }
                  }}
                  className="hover:text-[#1D63DC] cursor-pointer"
                >
                  Contact Us
                </a>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-bold text-slate-900">Policies &amp; Legal</p>
            <ul className="mt-3 space-y-2">
              <li>
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#1D63DC]"
                >
                  Terms and Conditions
                </a>
              </li>
              <li>
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#1D63DC]"
                >
                  Privacy Policy
                </a>
              </li>
              <li>
                <a
                  href="/disclaimer"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#1D63DC]"
                >
                  Disclaimer
                </a>
              </li>
              <li>
                <a
                  href="/broadcast-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#1D63DC]"
                >
                  Broadcasting &amp; Recording Policy
                </a>
              </li>
              <li>
                <a
                  href="/refund-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#1D63DC]"
                >
                  Subscription &amp; Refund Policy
                </a>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-bold text-slate-900">Account &amp; Socials</p>
            <ul className="mt-3 space-y-2">
              <li>
                {profile ? (
                  <span className="text-slate-700 font-medium">Signed in: {profile.email}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void login()}
                    className="hover:text-[#1D63DC] cursor-pointer"
                  >
                    Log In with Google
                  </button>
                )}
              </li>
              {profile?.role === 'admin' && (
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="font-semibold text-[#1D63DC] hover:underline cursor-pointer"
                  >
                    Administrator Dashboard
                  </button>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Bottom Follow Social Buttons: Facebook, X, Instagram @finecast media */}
        <div className="mx-auto mt-10 max-w-[1280px] border-t border-slate-200 px-5 sm:px-8 pt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-bold text-slate-900 mr-1">
              Follow @finecast media:
            </span>
            <a
              href="https://www.facebook.com/finecastmedia"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-[#1877F2] hover:text-[#1877F2] transition-colors"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M22.675 0H1.325C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0z" />
              </svg>
              <span>Facebook</span>
            </a>
            <a
              href="https://x.com/finecastmedia"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-slate-950 hover:text-slate-950 transition-colors"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              <span>X</span>
            </a>
            <a
              href="https://www.instagram.com/finecastmedia/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-pink-600 hover:text-pink-600 transition-colors"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
              </svg>
              <span>Instagram</span>
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-slate-500">
            <span>© {new Date().getFullYear()} FINECAST MEDIA.</span>
            <span>@finecast media</span>
          </div>
        </div>
      </footer>

      {/* Follow Website Modal for New Updates */}
      {followOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setFollowOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="follow-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="follow-modal-title" className="text-base font-bold text-slate-950">
                  Follow FINECAST MEDIA
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Receive notifications when new FineCast App updates &amp; studio features launch.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFollowOpen(false)}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleFollowWebsite} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Your Name</label>
                <input
                  type="text"
                  value={followName}
                  onChange={(e) => setFollowName(e.target.value)}
                  placeholder="Optional name"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email for Updates</label>
                <input
                  type="email"
                  required
                  value={followEmail}
                  onChange={(e) => setFollowEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                />
              </div>

              {followStatus && (
                <p
                  className={`flex items-center gap-1.5 text-xs font-medium ${
                    followStatus.ok ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {followStatus.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                  <span>{followStatus.text}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={followSending}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {followSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Bell className="h-4 w-4" />
                )}
                <span>
                  {followSending ? 'Saving...' : isFollowing ? 'Followed · Update Email' : 'Follow for New Updates'}
                </span>
              </button>
            </form>

            <div className="mt-4 border-t border-slate-200 pt-3.5">
              <p className="text-[11px] font-semibold text-slate-500 mb-2">
                Follow @finecast media on Social Media:
              </p>
              <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
                <a
                  href="https://www.facebook.com/finecastmedia"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 py-2 text-slate-800 hover:border-[#1877F2] hover:text-[#1877F2]"
                >
                  Facebook
                </a>
                <a
                  href="https://x.com/finecastmedia"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 py-2 text-slate-800 hover:border-slate-950 hover:text-slate-950"
                >
                  X
                </a>
                <a
                  href="https://www.instagram.com/finecastmedia/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 py-2 text-slate-800 hover:border-pink-600 hover:text-pink-600"
                >
                  Instagram
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HomePage;
