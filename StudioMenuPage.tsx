import React from 'react';
import {
  ArrowLeft,
  Camera,
  CreditCard,
  Home,
  LogIn,
  LogOut,
  MonitorPlay,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { VideoConverterTool } from '../components/VideoConverterTool';
import { useAuth } from '../context/AuthContext';
import type { AppView } from '../types';

interface StudioMenuPageProps {
  onNavigate: (view: AppView) => void;
  onBack: () => void;
  onOpenSettings: () => void;
}

export const StudioMenuPage: React.FC<StudioMenuPageProps> = ({
  onNavigate,
  onBack,
  onOpenSettings,
}) => {
  const { firebaseUser, profile, capabilities, login, logout, authError } = useAuth();

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Studio Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>BACK</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" />
              <span>HOME</span>
            </button>
            <div className="hidden sm:block pl-2">
              <BrandMark compact />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('subscriptions')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-400 cursor-pointer"
            >
              <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
              <span className="uppercase">{capabilities.plan} Plan</span>
            </button>

            <PWAInstallButton variant="menu" label="Install App" />

            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D63DC] px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>SETTINGS</span>
            </button>

            {profile?.role === 'admin' && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-[#1D63DC] hover:bg-blue-100 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>ADMIN</span>
              </button>
            )}

            {firebaseUser ? (
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                title={firebaseUser.email || 'Signed in'}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void login()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1160px] flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#1D63DC]">
              Studio Entry Menu
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              Select Your Broadcast Role
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600">
              Choose how this device participates in the live production room.
            </p>
          </div>

          <div className="text-xs text-slate-600">
            {profile ? (
              <span>
                Signed in as <strong className="text-slate-950">{profile.email}</strong> · Max{' '}
                <strong className="font-mono text-emerald-700">{capabilities.maxCameras}</strong>{' '}
                cameras
              </span>
            ) : (
              <span>
                Guest mode (Launch Access: max {capabilities.maxCameras} cameras, 10 min recording).{' '}
                <button
                  type="button"
                  onClick={() => void login()}
                  className="font-semibold text-[#1D63DC] underline hover:text-blue-700 cursor-pointer"
                >
                  Sign in to sync plan
                </button>
              </span>
            )}
          </div>
        </div>

        {authError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
            {authError}
          </div>
        )}

        {/* Three Large Studio Options: PRODUCER | CAMERA | DIRECTOR */}
        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* 1. PRODUCER */}
          <button
            type="button"
            onClick={() => onNavigate('producer')}
            className="group flex flex-col justify-between rounded-2xl border-2 border-[#1D63DC] bg-white p-7 text-left shadow-sm transition-colors hover:bg-blue-50/30 cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1D63DC] text-white">
                  <MonitorPlay className="h-6 w-6" />
                </div>
                <span className="font-mono text-xs font-bold text-slate-400">01</span>
              </div>
              <h2 className="mt-6 font-display text-2xl font-extrabold tracking-tight text-slate-950">
                PRODUCER
              </h2>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                Main broadcast switcher console. Create a room code, receive live camera feeds,
                preview and switch angles with CUT or TRANSITION, mix original audio, save MP4, and
                stream to Facebook Live.
              </p>
            </div>
            <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-4 text-xs font-bold text-[#1D63DC]">
              <span>OPEN PRODUCER CONSOLE</span>
              <span>→</span>
            </div>
          </button>

          {/* 2. CAMERA */}
          <button
            type="button"
            onClick={() => onNavigate('camera')}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-7 text-left shadow-xs transition-colors hover:border-emerald-500 cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <Camera className="h-6 w-6" />
                </div>
                <span className="font-mono text-xs font-bold text-slate-400">02</span>
              </div>
              <h2 className="mt-6 font-display text-2xl font-extrabold tracking-tight text-slate-950">
                CAMERA
              </h2>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                Smartphone wireless camera transmitter. Enter the room code or tap a discovered
                Wi-Fi room, choose 1080p / 720p / 480p and Front or Back lens, and stream live via
                WebRTC.
              </p>
            </div>
            <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-4 text-xs font-bold text-emerald-700">
              <span>CONNECT AS CAMERA</span>
              <span>→</span>
            </div>
          </button>

          {/* 3. DIRECTOR */}
          <button
            type="button"
            onClick={() => onNavigate('director')}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-7 text-left shadow-xs transition-colors hover:border-amber-500 cursor-pointer"
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                  <Users className="h-6 w-6" />
                </div>
                <span className="font-mono text-xs font-bold text-slate-400">03</span>
              </div>
              <h2 className="mt-6 font-display text-2xl font-extrabold tracking-tight text-slate-950">
                DIRECTOR
              </h2>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                Production monitoring &amp; cue desk. Monitor every connected camera, watch Program
                output, inspect LIVE &amp; REC status, cue camera angles, and chat in real time with
                the Producer.
              </p>
            </div>
            <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-4 text-xs font-bold text-amber-700">
              <span>OPEN DIRECTOR MONITOR</span>
              <span>→</span>
            </div>
          </button>
        </div>

        <div className="mt-6">
          <VideoConverterTool />
        </div>
      </main>
    </div>
  );
};

export default StudioMenuPage;
