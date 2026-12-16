import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Home,
  LogIn,
  Smartphone,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';
import type { AppView, PaymentRecord } from '../types';

interface SubscriptionPageProps {
  onNavigate: (view: AppView) => void;
  onBack: () => void;
  initialPlan?: 'monthly' | 'lifetime';
  isAppMode?: boolean;
}

export const SubscriptionPage: React.FC<SubscriptionPageProps> = ({
  onNavigate,
  onBack,
  initialPlan = 'monthly',
  isAppMode = false,
}) => {
  const { firebaseUser, profile, capabilities, siteSettings, login, refreshProfile } = useAuth();
  const supportEmail = siteSettings['contactEmail'] || 'finecstmedia.org@gmail.com';
  const supportPhone = siteSettings['contactPhone'] || '0783 767039';
  const whatsappDigits = supportPhone.replace(/\D/g, '');
  const whatsappHref =
    whatsappDigits.startsWith('0') && whatsappDigits.length === 10
      ? `https://wa.me/254${whatsappDigits.slice(1)}`
      : `https://wa.me/${whatsappDigits}`;
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'lifetime'>(initialPlan);
  const [paymentMethod, setPaymentMethod] = useState<'paybill' | 'bank'>('paybill');
  const [transactionRef, setTransactionRef] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  useEffect(() => {
    if (profile?.email && !email) {
      setEmail(profile.email);
    }
  }, [profile?.email, email]);

  const loadPayments = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingPayments(true);
    try {
      const res = await authFetch('/api/payments/my');
      if (res.ok) {
        const data = (await res.json()) as { payments?: PaymentRecord[] };
        setPayments(data.payments || []);
      }
    } catch {
      // Ignore
    } finally {
      setLoadingPayments(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    void loadPayments();
    if (firebaseUser) {
      void refreshProfile();
    }
  }, [firebaseUser, loadPayments, refreshProfile]);

  const amountDue = selectedPlan === 'monthly' ? 1500 : 5000;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitErr(null);
    setSubmitMsg(null);
    if (!firebaseUser) {
      setSubmitErr('Please sign in first to submit payment confirmation.');
      return;
    }
    if (transactionRef.trim().length < 4) {
      setSubmitErr('Enter the valid transaction code or bank reference.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          plan: selectedPlan,
          paymentMethod,
          transactionRef: transactionRef.trim(),
          email: email.trim(),
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setSubmitErr(data.error || 'Failed to submit payment confirmation.');
      } else {
        setSubmitMsg(
          data.message ||
            'Payment reference submitted. Subscription activates after administrator verification.',
        );
        setTransactionRef('');
        await loadPayments();
      }
    } catch {
      setSubmitErr('Network error while submitting payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3">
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
              onClick={() => onNavigate(isAppMode ? 'studio-menu' : 'home')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" />
              <span>{isAppMode ? 'STUDIO MENU' : 'WEBSITE HOME'}</span>
            </button>
            <div className="hidden sm:block pl-2">
              <BrandMark compact />
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {profile ? (
              <span className="font-mono font-bold text-emerald-700">
                Active Plan: {capabilities.plan.toUpperCase()}
                {profile.subscriptionExpiresAt && capabilities.plan === 'monthly'
                  ? ` (Exp ${new Date(profile.subscriptionExpiresAt).toLocaleDateString()})`
                  : ''}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void login()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63DC] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-4 py-10 sm:px-6 space-y-10">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#1D63DC]">
            Subscriptions &amp; Billing
          </p>
          <h1 className="mt-1 font-display text-2xl font-extrabold text-slate-950 sm:text-3xl">
            FINECAST MEDIA Subscription Plans
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-600">
            Choose your production plan, pay via Bank Account or Paybill, and submit your
            transaction reference for administrator verification.
          </p>
        </div>

        {/* Exact Plan Cards */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Free Plan (7-Day Trial)
            </p>
            <p className="mt-2 font-mono text-3xl font-extrabold text-slate-950">KSh 0</p>
            <ul className="mt-5 space-y-2.5 text-xs text-slate-700">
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
                <span>Upgrade Monthly (KSh 1,500) after 7 days</span>
              </li>
            </ul>
          </div>

          <div
            onClick={() => setSelectedPlan('monthly')}
            className={`rounded-2xl border-2 p-6 cursor-pointer transition-colors bg-white shadow-xs ${
              selectedPlan === 'monthly'
                ? 'border-[#1D63DC] shadow-md'
                : 'border-slate-200 hover:border-blue-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wide text-[#1D63DC]">
                Monthly Plan
              </p>
              {selectedPlan === 'monthly' && (
                <span className="font-mono text-[11px] font-bold text-[#1D63DC]">SELECTED</span>
              )}
            </div>
            <p className="mt-2 font-mono text-3xl font-extrabold text-slate-950">
              KSh 1,500 <span className="text-xs font-normal text-slate-500">/ month</span>
            </p>
            <ul className="mt-5 space-y-2.5 text-xs text-slate-700">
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
                <span>Full production tools &amp; Facebook streaming</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Advanced production settings</span>
              </li>
            </ul>
          </div>

          <div
            onClick={() => setSelectedPlan('lifetime')}
            className={`rounded-2xl border-2 p-6 cursor-pointer transition-colors bg-white shadow-xs ${
              selectedPlan === 'lifetime'
                ? 'border-emerald-600 shadow-md'
                : 'border-slate-200 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                Lifetime Plan
              </p>
              {selectedPlan === 'lifetime' && (
                <span className="font-mono text-[11px] font-bold text-emerald-700">SELECTED</span>
              )}
            </div>
            <p className="mt-2 font-mono text-3xl font-extrabold text-slate-950">
              KSh 5,000 <span className="text-xs font-normal text-slate-500">one-time</span>
            </p>
            <ul className="mt-5 space-y-2.5 text-xs text-slate-700">
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Permanent access (no recurring payments)</span>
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
                <span>Advanced settings &amp; Facebook streaming</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Payment Instructions + Confirmation Form */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
              <h2 className="font-display text-base font-bold text-slate-950">
                Payment Instructions
              </h2>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Smartphone className="h-4 w-4 text-emerald-600" />
                  <span>Option 1: PAYBILL</span>
                </div>
                <p className="text-slate-600">
                  Business Number:{' '}
                  <strong className="font-mono text-sm text-slate-950">400200</strong>
                </p>
                <p className="text-slate-600">
                  Account Number:{' '}
                  <span className="text-slate-900 font-medium">Your registered email or name</span>
                </p>
                <p className="text-slate-600">
                  Amount Due:{' '}
                  <strong className="font-mono text-emerald-700">
                    KSh {amountDue.toLocaleString()}
                  </strong>
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Building2 className="h-4 w-4 text-[#1D63DC]" />
                  <span>Option 2: BANK ACCOUNT</span>
                </div>
                <p className="text-slate-600">
                  Account Number:{' '}
                  <strong className="font-mono text-sm text-slate-950">01102855773001</strong>
                </p>
                <p className="text-slate-600">
                  Amount Due:{' '}
                  <strong className="font-mono text-emerald-700">
                    KSh {amountDue.toLocaleString()}
                  </strong>
                </p>
              </div>

              <p className="text-[11px] leading-relaxed text-slate-500">
                Note: Paid subscriptions do not activate automatically upon submission. An
                administrator verifies your transaction code against bank/Paybill records before
                activating your plan.
              </p>

              <div className="border-t border-slate-200 pt-3 text-[11px] text-slate-600 space-y-1">
                <p>
                  Support Email:{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-mono font-semibold text-[#1D63DC] hover:underline"
                  >
                    {supportEmail}
                  </a>
                </p>
                <p>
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
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <h2 className="font-display text-base font-bold text-slate-950">
                Submit Payment Confirmation
              </h2>

              {!firebaseUser ? (
                <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 text-xs">
                  <p className="text-slate-700">
                    Sign in with your Google account so your payment reference is linked to your
                    studio profile.
                  </p>
                  <button
                    type="button"
                    onClick={() => void login()}
                    className="rounded-lg bg-[#1D63DC] px-4 py-2.5 font-bold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    Sign In to Submit Payment
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Selected Plan
                      </label>
                      <select
                        value={selectedPlan}
                        onChange={(e) =>
                          setSelectedPlan(e.target.value as 'monthly' | 'lifetime')
                        }
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                      >
                        <option value="monthly">Monthly Plan — KSh 1,500</option>
                        <option value="lifetime">Lifetime Plan — KSh 5,000</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">
                        Payment Method
                      </label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as 'paybill' | 'bank')}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                      >
                        <option value="paybill">Paybill (400200)</option>
                        <option value="bank">Bank Account (01102855773001)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Payment Reference / Transaction Code
                    </label>
                    <input
                      type="text"
                      required
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="e.g. SL94K82QXP or Bank Slip Reference"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Account Email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="your@email.com"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-[#1D63DC] focus:bg-white focus:outline-none"
                    />
                  </div>

                  {submitErr && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
                      {submitErr}
                    </div>
                  )}

                  {submitMsg && (
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                      <span>{submitMsg}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <span className="font-mono text-slate-600">
                      Amount Due:{' '}
                      <strong className="text-slate-950">KSh {amountDue.toLocaleString()}</strong>
                    </span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="rounded-lg bg-[#1D63DC] px-5 py-2.5 font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                    >
                      {submitting ? 'Submitting...' : 'Submit Payment Confirmation'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* User Payment History */}
            {firebaseUser && (
              <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="font-display text-sm font-bold text-slate-950">
                  Your Payment Submissions
                </h3>
                {loadingPayments ? (
                  <p className="mt-3 text-xs text-slate-500">Loading payment history...</p>
                ) : payments.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">No payment confirmations submitted yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Plan</th>
                          <th className="py-2 pr-3">Method</th>
                          <th className="py-2 pr-3">Reference</th>
                          <th className="py-2 pr-3">Amount</th>
                          <th className="py-2 pr-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td className="py-2.5 pr-3 uppercase font-bold text-slate-900">
                              {p.plan}
                            </td>
                            <td className="py-2.5 pr-3 uppercase text-slate-600">
                              {p.paymentMethod}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-slate-900">
                              {p.transactionRef}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-slate-900">
                              KSh {p.amountKes.toLocaleString()}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold uppercase ${
                                  p.status === 'approved'
                                    ? 'text-emerald-700'
                                    : p.status === 'rejected'
                                      ? 'text-red-600'
                                      : 'text-amber-700'
                                }`}
                              >
                                {p.status === 'pending' && <Clock className="h-3 w-3" />}
                                {p.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export default SubscriptionPage;
