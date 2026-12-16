import React, { useState } from 'react';
import { ArrowLeft, Home, Mail, CheckCircle2 } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import type { AppView } from '../types';

interface LegalPagesProps {
  view: 'terms' | 'privacy' | 'disclaimer' | 'broadcast-policy' | 'refund-policy' | 'contact';
  onNavigate: (view: AppView) => void;
  onBack: () => void;
  isAppMode?: boolean;
}

const DEFAULT_TERMS = [
  {
    heading: '1. Account Registration',
    body: 'Users must register with an accurate email address via Google/Firebase authentication to access paid features, submit payment confirmations, and save production configurations. You are responsible for safeguarding access to your account.',
  },
  {
    heading: '2. Acceptable Use',
    body: 'FineCast Studios (FINECAST MEDIA) may only be used for lawful video production, event streaming, educational broadcasts, worship services, conferences, and authorized media workflows. Automated abuse, unauthorized access attempts, or interference with room codes is prohibited.',
  },
  {
    heading: '3. Subscription Rules',
    body: 'Free accounts allow up to 4 connected cameras, up to 10 minutes of continuous recording, and a 7-day Facebook Live trial (30 minutes per stream). Monthly accounts allow up to 30 minutes of recording and Facebook Live streaming for 30 days. Lifetime accounts grant permanent access to the included software features without recurring fees.',
  },
  {
    heading: '4. Payment Verification',
    body: 'Payments submitted via Bank Account (01102855773001) or Paybill (400200) are manually reviewed by an administrator. Submitting a transaction code does not automatically activate a subscription until verification is completed.',
  },
  {
    heading: '5. Refund and Cancellation Policy',
    body: 'Monthly subscriptions remain active until the end of their 30-day billing period and expire automatically if not renewed. Duplicate or unverified payments may be reviewed by contacting support (finecstmedia.org@gmail.com or WhatsApp only: 0783 767039) with the transaction reference.',
  },
  {
    heading: '6. Account Suspension',
    body: 'Accounts may be suspended by an administrator for fraudulent payment references, copyright abuse, unlawful broadcasts, or violation of these terms.',
  },
  {
    heading: '7. Service Availability',
    body: 'Video transmission relies on local Wi-Fi, internet bandwidth, WebRTC peer connectivity, and external platforms such as Meta Facebook Live. Uninterrupted availability cannot be guaranteed across all network conditions.',
  },
  {
    heading: '8. User Responsibilities',
    body: 'Broadcasters are solely responsible for device battery, thermal management, network stability, content rights, and guest consent during live shows and recordings.',
  },
];

const DEFAULT_PRIVACY = [
  {
    heading: '1. Account Information',
    body: 'We store your Firebase user identifier, email address, display name, subscription tier, and role in our PostgreSQL database solely to manage access and verify subscriptions.',
  },
  {
    heading: '2. Camera and Microphone Permissions',
    body: 'Browser and app camera and microphone permissions are requested only when you enter the Camera or Producer studio interfaces. Homepage visitors are never prompted for camera or microphone access.',
  },
  {
    heading: '3. Video Transmission',
    body: 'Live camera feeds are transmitted in real time via WebRTC peer-to-peer connections (with STUN/TURN signaling via our WebSocket server). Video streams are not permanently stored on our servers unless you actively stream to Facebook Live.',
  },
  {
    heading: '4. Recording and Storage',
    body: 'Local program recordings are captured directly on your device and saved as universal MP4 video files when you stop recording.',
  },
  {
    heading: '5. Chat Information',
    body: 'Producer and Director text messages sent inside a production room are stored in PostgreSQL and associated with that room code so collaborators can coordinate during the session.',
  },
  {
    heading: '6. Facebook Authentication',
    body: 'When you connect Facebook Live, OAuth tokens and selected Page access tokens are stored strictly on the server and are never exposed to frontend browser code.',
  },
  {
    heading: '7. Payment Information',
    body: 'We store your submitted plan selection, payment method (Bank or Paybill), transaction reference code, account email, and verification timestamps for billing reconciliation.',
  },
  {
    heading: '8. Data Retention & Account Deletion',
    body: 'Account, payment, and room records are retained while your account remains active. You may request account deletion or Facebook disconnection at any time through support (finecstmedia.org@gmail.com or WhatsApp only: 0783 767039).',
  },
];

const DEFAULT_DISCLAIMER = [
  {
    heading: '1. General Software & Broadcast Disclaimer',
    body: 'FineCast Studios (FINECAST MEDIA) provides multi-camera switching, audio mixing, MP4 recording, and live streaming tools on an "as-is" and "as-available" basis. While we test extensively across Android and Windows environments, performance depends on device hardware, operating system updates, thermal conditions, and local network quality.',
  },
  {
    heading: '2. Network, Wi-Fi & Cellular Dependency',
    body: 'Wireless camera pairing and live RTMPS broadcasting require stable Wi-Fi or mobile data connectivity. FineCast Studios is not liable for dropped frames, disconnections, or interrupted livestreams caused by router congestion, ISP throttling, battery depletion, or strict NAT firewalls.',
  },
  {
    heading: '3. Third-Party Services & Facebook Live',
    body: 'Facebook Live broadcasting relies on Meta Graph API and external RTMPS ingest servers operated by Meta Platforms, Inc. Changes to Meta policies, Page eligibility requirements, or third-party outages are outside the control of FineCast Studios.',
  },
  {
    heading: '4. Content & Legal Compliance Responsibility',
    body: 'All video, audio, music, graphics, and commentary produced or transmitted with FineCast Studios are the sole responsibility of the user or organization operating the broadcast. You must ensure copyright clearance and participant consent before going live or saving recordings.',
  },
  {
    heading: '5. No Unverified Automatic Activations',
    body: 'Manual bank and Paybill subscription payments are only valid once verified by an authorized FineCast Studios administrator. Always verify official payment numbers directly on our official Subscriptions page before transacting.',
  },
];

const DEFAULT_BROADCAST_POLICY = [
  {
    heading: '1. Consent Before Recording or Broadcasting',
    body: 'Users must obtain clear consent from all speakers, performers, guests, and participants before capturing, recording, or broadcasting their audio or video.',
  },
  {
    heading: '2. Copyright Compliance',
    body: 'Users must respect intellectual property and copyright laws. Do not broadcast or record music, video clips, broadcasts, or third-party media without proper license or permission.',
  },
  {
    heading: '3. Prohibited Content',
    body: 'Users must not broadcast unlawful, defamatory, harassing, violent, or harmful content on FineCast Studios or through connected destinations such as Facebook Live.',
  },
  {
    heading: '4. Broadcaster Responsibility & Platform Misuse',
    body: 'Users are fully responsible for every broadcast and recording initiated from their room codes and must not attempt to bypass camera or recording plan limits.',
  },
];

const DEFAULT_REFUND_POLICY = [
  {
    heading: 'Plan Comparison & Renewal Rules',
    body: 'FREE PLAN (KSh 0): Maximum 4 connected cameras, maximum 10 minutes recording, 7-day Facebook Live trial (30 min/stream), basic production tools. MONTHLY PLAN (KSh 1,500/month): Maximum 30 minutes recording, full production tools, Facebook Live streaming, and advanced settings for 30 days from verification. LIFETIME PLAN (KSh 5,000 one-time): Permanent access to included software features, maximum camera support, full recording functionality, advanced settings, and Facebook Live streaming without recurring fees.',
  },
  {
    heading: 'Verification & Refund Review',
    body: 'Paid plans activate only after an administrator verifies the Bank Account (01102855773001) or Paybill (400200) transaction reference. If you submitted an incorrect amount or duplicate transaction, contact FineCast Studios support (finecstmedia.org@gmail.com or WhatsApp only: 0783 767039) within 7 days with your transaction code for review.',
  },
];

export const LegalPages: React.FC<LegalPagesProps> = ({
  view,
  onNavigate,
  onBack,
  isAppMode = false,
}) => {
  const { siteSettings } = useAuth();
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMsg, setContactMsg] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const supportEmail = siteSettings['contactEmail'] || 'finecstmedia.org@gmail.com';
  const supportPhone = siteSettings['contactPhone'] || '0783 767039';
  const whatsappDigits = supportPhone.replace(/\D/g, '');
  const whatsappHref =
    whatsappDigits.startsWith('0') && whatsappDigits.length === 10
      ? `https://wa.me/254${whatsappDigits.slice(1)}`
      : `https://wa.me/${whatsappDigits}`;

  const tabs: Array<{ id: LegalPagesProps['view']; href: string; label: string }> = [
    { id: 'terms', href: '/terms', label: 'Terms & Conditions' },
    { id: 'privacy', href: '/privacy', label: 'Privacy Policy' },
    { id: 'disclaimer', href: '/disclaimer', label: 'Disclaimer' },
    { id: 'broadcast-policy', href: '/broadcast-policy', label: 'Broadcasting Policy' },
    { id: 'refund-policy', href: '/refund-policy', label: 'Subscription & Refund' },
    { id: 'contact', href: '/contact', label: 'Contact Us' },
  ];

  const customTextKey =
    view === 'terms'
      ? 'policyTerms'
      : view === 'privacy'
        ? 'policyPrivacy'
        : view === 'disclaimer'
          ? 'policyDisclaimer'
          : view === 'broadcast-policy'
            ? 'policyBroadcast'
            : view === 'refund-policy'
              ? 'policyRefund'
              : '';

  const customOverride = customTextKey ? siteSettings[customTextKey] : '';

  const sections =
    view === 'terms'
      ? DEFAULT_TERMS
      : view === 'privacy'
        ? DEFAULT_PRIVACY
        : view === 'disclaimer'
          ? DEFAULT_DISCLAIMER
          : view === 'broadcast-policy'
            ? DEFAULT_BROADCAST_POLICY
            : DEFAULT_REFUND_POLICY;

  const title =
    view === 'terms'
      ? 'Terms and Conditions'
      : view === 'privacy'
        ? 'Privacy Policy'
        : view === 'disclaimer'
          ? 'Disclaimer'
          : view === 'broadcast-policy'
            ? 'Broadcasting and Recording Policy'
            : view === 'refund-policy'
              ? 'Subscription and Refund Policy'
              : 'Contact Us';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate('home');
                }
              }}
              className="cursor-pointer"
            >
              <BrandMark compact />
            </a>
          </div>
          <a
            href={isAppMode ? '/?mode=app&view=studio-menu' : '/'}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                e.preventDefault();
                onNavigate(isAppMode ? 'studio-menu' : 'home');
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D63DC] px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
          >
            <Home className="h-3.5 w-3.5" />
            <span>{isAppMode ? 'Studio Menu' : 'FineCast Studios Home'}</span>
          </a>
        </div>
      </header>

      <div className="mx-auto max-w-[1120px] px-4 py-10 sm:px-6">
        <nav aria-label="Policy and legal documents" className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
          {tabs.map((tab) => (
            <a
              key={tab.id}
              href={tab.href}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate(tab.id);
                }
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                view === tab.id
                  ? 'bg-[#1D63DC] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:text-slate-950'
              }`}
            >
              {tab.label}
            </a>
          ))}
        </nav>

        {view === 'contact' ? (
          <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-4">
              <h1 className="font-display text-2xl font-extrabold text-slate-950">
                Contact FINECAST MEDIA
              </h1>
              <p className="text-sm leading-relaxed text-slate-600">
                Reach our production support and billing verification desk for subscription approvals,
                technical setup, or enterprise inquiries.
              </p>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs shadow-xs">
                <div>
                  <span className="text-slate-500 block font-medium">Support Email</span>
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-mono font-semibold text-[#1D63DC] hover:underline"
                  >
                    {supportEmail}
                  </a>
                </div>
                <div>
                  <span className="text-slate-500 block font-medium">
                    Support Number (WhatsApp Only)
                  </span>
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono font-semibold text-emerald-700 hover:underline"
                  >
                    {supportPhone} (WhatsApp Only — No Calls)
                  </a>
                </div>
                <div className="border-t border-slate-200 pt-3">
                  <span className="text-slate-500 block font-medium">Billing Channels</span>
                  <p className="mt-1 font-mono font-semibold text-slate-900">
                    Bank Account: 01102855773001
                  </p>
                  <p className="font-mono font-semibold text-slate-900">
                    Paybill Business Number: 400200
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                {contactSent ? (
                  <div className="flex flex-col items-start gap-3 py-6">
                    <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                    <h2 className="font-display text-lg font-bold text-slate-950">
                      Message Prepared for Support
                    </h2>
                    <p className="text-xs text-slate-600">
                      Thank you, {contactName}. Send your inquiry or transaction reference directly to{' '}
                      <a
                        href={`mailto:${supportEmail}?subject=${encodeURIComponent(`FINECAST Support: ${contactName}`)}&body=${encodeURIComponent(`${contactMsg}\n\nFrom: ${contactName} (${contactEmail})`)}`}
                        className="font-mono font-semibold text-[#1D63DC] hover:underline"
                      >
                        {supportEmail}
                      </a>{' '}
                      or message us on WhatsApp only at{' '}
                      <a
                        href={`${whatsappHref}?text=${encodeURIComponent(`Hello FINECAST MEDIA Support, I am ${contactName} (${contactEmail}): ${contactMsg}`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono font-semibold text-emerald-700 hover:underline"
                      >
                        {supportPhone}
                      </a>
                      .
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setContactSent(false);
                        setContactName('');
                        setContactEmail('');
                        setContactMsg('');
                      }}
                      className="mt-2 rounded-lg bg-[#1D63DC] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      Send Another Note
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!contactName.trim() || !contactEmail.trim() || !contactMsg.trim()) return;
                      setContactSent(true);
                    }}
                    className="space-y-4"
                  >
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-950">
                      <Mail className="h-4 w-4 text-[#1D63DC]" />
                      <span>Support Inquiry</span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Your Name
                      </label>
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Full name"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-950 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-950 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Message
                      </label>
                      <textarea
                        rows={4}
                        required
                        value={contactMsg}
                        onChange={(e) => setContactMsg(e.target.value)}
                        placeholder="Describe your production question or payment verification inquiry..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-950 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#1D63DC] px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      Submit Inquiry
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-8 max-w-3xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="font-display text-2xl font-extrabold text-slate-950">{title}</h1>
              <span className="text-xs text-slate-500">
                Official FINECAST MEDIA Policy
              </span>
            </div>

            {customOverride ? (
              <div className="mt-6 whitespace-pre-wrap rounded-2xl border border-slate-200 bg-white p-6 text-sm leading-relaxed text-slate-700 shadow-xs">
                {customOverride}
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                {sections.map((sec) => (
                  <div
                    key={sec.heading}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  >
                    <h2 className="font-display text-sm font-bold text-slate-950">
                      {sec.heading}
                    </h2>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">{sec.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default LegalPages;
