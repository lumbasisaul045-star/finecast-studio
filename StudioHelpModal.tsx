import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Loader2,
  MonitorPlay,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { optionalAuthFetch } from '../lib/firebase';

export type StudioHelpRole = 'producer' | 'camera' | 'director';

interface StudioHelpModalProps {
  open: boolean;
  initialRole: StudioHelpRole;
  onClose: () => void;
}

interface HelpItem {
  id: string;
  question: string;
  steps: string[];
}

const HELP_TOPICS: Record<StudioHelpRole, HelpItem[]> = {
  producer: [
    {
      id: 'prod-cameras',
      question: 'How do I connect phones as wireless cameras?',
      steps: [
        'Look at the 4-digit Room PIN shown in the middle panel of your Producer screen.',
        'On your other smartphones, open FineCast Studio and tap Camera.',
        'Type the 4-digit Room PIN (or tap Scan to pick your active room) and grant Camera & Mic permission.',
        'Connected phones automatically appear in Cam 2, Cam 3, or Cam 4 slots on the Producer screen.',
      ],
    },
    {
      id: 'prod-switch',
      question: 'How do I switch cameras between Preview and Live Program?',
      steps: [
        'Tap any Camera (Cam 1–4) or Media button on the left to stage it in the green PREVIEW monitor.',
        'Tap CUT to switch immediately to the red PROGRAM output, or tap TRANSITION for a smooth cross-fade.',
        'To use your own phone camera on Cam 1, make sure the camera preview toggle is enabled in Menu.',
      ],
    },
    {
      id: 'prod-audio',
      question: 'What is AFV, and how do I use original mixer/soundcard audio without speakers?',
      steps: [
        'AFV means Audio Follow Video: when AFV is selected, FineCast automatically plays sound only from whichever camera is currently Live on Program.',
        'For original sound from a phone, audio mixer, or USB soundcard, keep Original / Mixer Mode ON (in Settings -> Audio Options) so browser speakerphone processing does not alter your music or sound.',
        'If your mixer or soundcard is connected to a Camera phone, select that Camera in the AFV box (e.g. CAM 2 ORIGINAL) so mixer audio stays active even when cutting to other cameras.',
        'If plugged into the Producer device, choose MIXER / LINE-IN. Keep MUTE (speaker OFF) unless you are monitoring with headphones.',
      ],
    },
    {
      id: 'prod-gfx',
      question: 'How do I show Lower Third titles, Logos, and Running Text?',
      steps: [
        'Tap MENU (top-left of middle panel) -> Lower Third / GFX.',
        'Enter your Title, Subtitle, Top-Right Tag, or Running News Ticker text and toggle it ON.',
        'Your Director can also update these graphics remotely in real time from the Director screen.',
      ],
    },
    {
      id: 'prod-record',
      question: 'How do I record video offline without data and save as MP4?',
      steps: [
        'Once the studio screen is open, you do not need internet data just to record local video on one device.',
        'Tap REC to start recording your mixed Program output (including Lower Thirds and audio).',
        'Tap REC again to stop; the video downloads to your device. Use Studio Tools -> MP4 Converter if you need universal MP4 conversion.',
      ],
    },
    {
      id: 'prod-facebook',
      question: 'How do I go Live on Facebook without freezing?',
      steps: [
        'Sign in with Google and make sure your 7-day trial or Monthly/Lifetime plan is active.',
        'Tap GO LIVE in the middle panel, connect your Facebook account, pick your Facebook Page, enter a Title, and tap Connect & Go Live.',
        'A Facebook Live Producer tab opens. Wait a few seconds until your video preview appears on Facebook, then tap Go Live inside Facebook.',
        'Avoid locking your phone screen during the livestream so your broadcast keeps flowing smoothly.',
      ],
    },
  ],
  camera: [
    {
      id: 'cam-join',
      question: 'How do I connect this phone as a studio camera?',
      steps: [
        'Make sure the Producer screen is already open on the main controlling phone or computer.',
        'Enter the exact 4-digit Room Code shown on Producer, or tap Scan under Active Rooms and select the room.',
        'Choose your video quality (720p is best for fast smooth mobile data / Wi-Fi) and tap JOIN ROOM.',
        'Tap Allow when Chrome asks for Camera and Microphone permissions.',
      ],
    },
    {
      id: 'cam-lens',
      question: 'How do I flip Front/Back camera or mute my microphone?',
      steps: [
        'Once connected, use the right-side vertical rail buttons.',
        'Tap Back / Front to switch between your rear and selfie cameras live without disconnecting.',
        'Tap Mic Live / Muted to mute or unmute this phone microphone.',
      ],
    },
    {
      id: 'cam-colors',
      question: 'What do the Red and Green borders around my screen mean?',
      steps: [
        'RED border (ON AIR): Your camera is currently Live on the main Program output.',
        'GREEN border (PREVIEW): The Producer has staged your angle next in Preview—get ready!',
        'GREY border (CONNECTED): Your camera is online and waiting in standby.',
      ],
    },
    {
      id: 'cam-troubleshoot',
      question: 'Camera says Room Not Found or Waiting — how do I fix it?',
      steps: [
        'Confirm both phones are using the exact same FineCast website/app link and the Producer room is still open.',
        'Double-check the 4-digit PIN code with the Producer.',
        'If using Mobile Data, wait 3–5 seconds after tapping Join Room for WebRTC pairing to complete, or drop quality to 480p on slow networks.',
      ],
    },
  ],
  director: [
    {
      id: 'dir-join',
      question: 'How do I join a room as the Director?',
      steps: [
        'Ask the Producer for the 4-digit Room Code shown on their screen.',
        'Enter the code (or pick the active room from the list), type your name, and tap ENTER DIRECTOR DASHBOARD.',
      ],
    },
    {
      id: 'dir-gfx',
      question: 'How do I control Lower Thirds, Ticker & Logo remotely?',
      steps: [
        'Open the Lower Third & GFX tab on the right panel of the Director screen.',
        'Type your headline, subtitle, or scrolling ticker text and enable the toggle.',
        'Every edit syncs immediately onto the Producer Program broadcast.',
      ],
    },
    {
      id: 'dir-cue',
      question: 'How do I cue a camera or chat with the Producer?',
      steps: [
        'Tap any Camera 1–4 multiview card to alert the Producer which camera you want staged next.',
        'Switch to the Producer Chat tab to send instant written cues without interrupting live microphones.',
      ],
    },
  ],
};

export const StudioHelpModal: React.FC<StudioHelpModalProps> = ({
  open,
  initialRole,
  onClose,
}) => {
  const { firebaseUser, profile } = useAuth();
  const [activeRole, setActiveRole] = useState<StudioHelpRole>(initialRole);
  const [openQuestionId, setOpenQuestionId] = useState<string | null>(
    HELP_TOPICS[initialRole][0]?.id || null,
  );
  const [showAskAdmin, setShowAskAdmin] = useState(false);
  const [senderName, setSenderName] = useState(
    () => profile?.displayName || firebaseUser?.displayName || '',
  );
  const [questionText, setQuestionText] = useState('');
  const [sending, setSending] = useState(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  if (!open) return null;

  const items = HELP_TOPICS[activeRole];

  const handleRoleSwitch = (next: StudioHelpRole) => {
    setActiveRole(next);
    setOpenQuestionId(HELP_TOPICS[next][0]?.id || null);
  };

  const handleSendHelpQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (questionText.trim().length < 3) {
      setSendError('Please describe what you need help with.');
      return;
    }
    setSending(true);
    setSendError(null);
    setSentNotice(null);
    try {
      const res = await optionalAuthFetch('/api/support-messages', {
        method: 'POST',
        body: JSON.stringify({
          senderName: senderName.trim() || profile?.displayName || 'Studio User',
          senderEmail: profile?.email || firebaseUser?.email || '',
          category: 'assistance',
          subject: `${activeRole.toUpperCase()} Studio Help Request`,
          message: questionText.trim(),
          platform: `${activeRole}-help`,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSendError(data.error || 'Could not send help request.');
      } else {
        setSentNotice('Sent! FineCast Admin Office has received your help request.');
        setQuestionText('');
      }
    } catch {
      setSendError('Network error while sending help message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-help-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-xl border border-[#2C313C] bg-[#121419] text-[#F1F5F9] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#22262E] bg-[#0E1014] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-400">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div>
              <h2 id="studio-help-title" className="font-display text-sm sm:text-base font-bold text-white">
                FineCast Studio Help Guide
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Tap any question below to open step-by-step instructions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-[#94A3B8] hover:bg-[#1E222B] hover:text-white cursor-pointer"
            aria-label="Close help"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Role Selector Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-[#22262E] bg-[#14171D] p-2 shrink-0">
          {(
            [
              { id: 'producer', label: 'Producer', icon: MonitorPlay },
              { id: 'camera', label: 'Camera', icon: Camera },
              { id: 'director', label: 'Director', icon: Users },
            ] as const
          ).map((r) => {
            const Icon = r.icon;
            const active = activeRole === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => handleRoleSwitch(r.id)}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#0E1014] text-[#94A3B8] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{r.label}</span>
              </button>
            );
          })}
        </div>

        {/* Questions & Step Descriptions */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {items.map((item) => {
            const isOpen = openQuestionId === item.id;
            return (
              <div
                key={item.id}
                className={`rounded-lg border transition-colors ${
                  isOpen
                    ? 'border-blue-500/50 bg-[#151A24]'
                    : 'border-[#252A34] bg-[#0E1014] hover:border-[#384152]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenQuestionId(isOpen ? null : item.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs sm:text-sm font-semibold text-white cursor-pointer min-h-[44px]"
                >
                  <span>{item.question}</span>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-blue-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" />
                  )}
                </button>
                {isOpen && (
                  <ol className="border-t border-[#222836] px-4 py-3 space-y-2 text-xs leading-relaxed text-[#CBD5E1]">
                    {item.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono font-bold text-blue-400 shrink-0">
                          {idx + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}

          {/* Direct Help Request Form to FineCast Admin Office */}
          <div className="mt-4 rounded-lg border border-[#252A34] bg-[#0E1014] p-3.5">
            <button
              type="button"
              onClick={() => setShowAskAdmin((v) => !v)}
              className="flex w-full items-center justify-between text-left text-xs font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              <span>Still need assistance? Ask FineCast Admin Office directly</span>
              {showAskAdmin ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showAskAdmin && (
              <form onSubmit={handleSendHelpQuestion} className="mt-3 space-y-2.5">
                {!firebaseUser && (
                  <input
                    type="text"
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Your name or phone (optional)"
                    className="w-full rounded border border-[#2C313C] bg-[#14171D] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                )}
                <textarea
                  rows={3}
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder={`Describe your ${activeRole} question or issue...`}
                  className="w-full rounded border border-[#2C313C] bg-[#14171D] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
                {sendError && <p className="text-[11px] text-red-400">{sendError}</p>}
                {sentNotice && (
                  <p className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{sentNotice}</span>
                  </p>
                )}
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
                >
                  {sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{sending ? 'Sending to Admin Office...' : 'Send Help Request'}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#22262E] bg-[#0E1014] px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#2C313C] bg-[#191C23] px-4 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
