/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Owner-Controlled Manual Admin Credential Reset
 * Requires a short-lived, single-use challenge code issued from the trusted
 * server terminal (npm run db:issue-admin-recovery). Never allows public reset
 * using only an Admin User ID. Preserves immutable accounts.id and Super Admin role.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { securityApi } from '../../services/securityApi';
import { HoldToConfirmButton } from '../common/ElevaInteractions';

interface AdminOwnerRecoveryResetPanelProps {
  onResetComplete?: (newUserNumber: string) => void;
  compact?: boolean;
}

function evaluateStrongAdminPassword(pw: string) {
  const checks = [
    { label: '12+ characters', ok: pw.length >= 12 },
    { label: 'Uppercase (A–Z)', ok: /[A-Z]/.test(pw) },
    { label: 'Lowercase (a–z)', ok: /[a-z]/.test(pw) },
    { label: 'Number (0–9)', ok: /[0-9]/.test(pw) },
    { label: 'Symbol (!@#$...)', ok: /[^A-Za-z0-9]/.test(pw) },
  ];
  const score = checks.filter((c) => c.ok).length;
  const allMet = score === 5;
  let label = 'Enter new password';
  let barClass = 'bg-slate-200';
  if (pw) {
    if (score <= 2) {
      label = 'Weak';
      barClass = 'bg-rose-500';
    } else if (score <= 4) {
      label = 'Incomplete — meet all 5 rules';
      barClass = 'bg-amber-500';
    } else {
      label = 'Strong (Meets Policy)';
      barClass = 'bg-[#143f2c]';
    }
  }
  return { checks, score, allMet, label, barClass };
}

export const AdminOwnerRecoveryResetPanel: React.FC<AdminOwnerRecoveryResetPanelProps> = ({
  onResetComplete,
  compact = false,
}) => {
  const [step, setStep] = useState<'verify' | 'set_credentials' | 'done'>('verify');

  // Step 1: Always start completely empty — never preload old IDs, passwords, or codes
  const [currentUserNumber, setCurrentUserNumber] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showRecoveryCode, setShowRecoveryCode] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifiedMeta, setVerifiedMeta] = useState<{
    currentUserNumber: string;
    immutableAccountIdMasked: string;
    expiresAt: string;
  } | null>(null);

  // Step 2: Always start completely empty — owner manually enters new Admin ID & Password
  const [newUserNumber, setNewUserNumber] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Feedback & Step 3 completion
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [doneMessage, setDoneMessage] = useState<string>('');
  const [finalUserNumber, setFinalUserNumber] = useState<string>('');

  const clearSensitiveFields = useCallback(() => {
    setRecoveryCode('');
    setShowRecoveryCode(false);
    setNewUserNumber('');
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPwd(false);
    setShowConfirmPwd(false);
    setConfirmed(false);
  }, []);

  // Wipe sensitive state on unmount (e.g., closing modal/tab)
  useEffect(() => {
    return () => {
      setRecoveryCode('');
      setNewPassword('');
      setConfirmPassword('');
      setConfirmed(false);
    };
  }, []);

  // Automatically clear sensitive fields if the verified challenge expires
  useEffect(() => {
    if (step !== 'set_credentials' || !verifiedMeta?.expiresAt) return;
    const msLeft = Date.parse(verifiedMeta.expiresAt) - Date.now();
    if (msLeft <= 0) {
      clearSensitiveFields();
      setVerifiedMeta(null);
      setStep('verify');
      setFeedback({
        type: 'error',
        text: 'Your one-time recovery challenge expired. Run npm run db:issue-admin-recovery to generate a new code.',
      });
      return;
    }
    const timer = window.setTimeout(() => {
      clearSensitiveFields();
      setVerifiedMeta(null);
      setStep('verify');
      setFeedback({
        type: 'error',
        text: 'Your one-time recovery challenge expired. Run npm run db:issue-admin-recovery to generate a new code.',
      });
    }, msLeft);
    return () => window.clearTimeout(timer);
  }, [step, verifiedMeta, clearSensitiveFields]);

  const strength = useMemo(() => evaluateStrongAdminPassword(newPassword), [newPassword]);
  const userIdValid = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/.test(newUserNumber.trim());
  const passwordsMatch = Boolean(confirmPassword) && newPassword === confirmPassword;

  const missingItems = useMemo(() => {
    const items: string[] = [];
    if (!userIdValid) items.push('valid New Admin User ID (3–64 chars)');
    if (!strength.allMet) items.push('12+ char strong password (all 5 rules)');
    if (!passwordsMatch) items.push('matching Confirm New Password');
    if (!confirmed) items.push('confirmation checkbox');
    return items;
  }, [userIdValid, strength.allMet, passwordsMatch, confirmed]);

  const canSubmitReset = !submitting && missingItems.length === 0;

  const handleVerifyChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmedUser = currentUserNumber.trim().toUpperCase();
    const trimmedCode = recoveryCode.trim();
    if (!trimmedUser || trimmedCode.length < 16) {
      setFeedback({ type: 'error', text: 'Enter your current Admin User ID and full one-time recovery code.' });
      return;
    }

    setVerifying(true);
    const res = await securityApi.verifyAdminRecoveryChallenge({
      currentUserNumber: trimmedUser,
      recoveryCode: trimmedCode,
    });
    setVerifying(false);

    if (!res.ok || !res.data?.verified) {
      setRecoveryCode('');
      setFeedback({
        type: 'error',
        text: res.error || 'Invalid or expired one-time recovery challenge.',
      });
      return;
    }

    setVerifiedMeta({
      currentUserNumber: res.data.currentUserNumber,
      immutableAccountIdMasked: res.data.immutableAccountIdMasked,
      expiresAt: res.data.expiresAt,
    });
    // Keep New Admin User ID, New Password, and Confirm Password completely blank for manual entry
    setNewUserNumber('');
    setNewPassword('');
    setConfirmPassword('');
    setConfirmed(false);
    setStep('set_credentials');
    setFeedback(null);
  };

  const handleCompleteReset = async () => {
    if (submitting || !verifiedMeta) return;
    if (Date.now() > Date.parse(verifiedMeta.expiresAt)) {
      clearSensitiveFields();
      setVerifiedMeta(null);
      setStep('verify');
      setFeedback({
        type: 'error',
        text: 'Your one-time recovery challenge expired. Generate a fresh code before trying again.',
      });
      return;
    }
    if (missingItems.length > 0) {
      setFeedback({
        type: 'error',
        text: `Please complete: ${missingItems.join(', ')}.`,
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    const res = await securityApi.completeOwnerAuthorizedAdminReset({
      currentUserNumber: verifiedMeta.currentUserNumber,
      recoveryCode: recoveryCode.trim(),
      newUserNumber: newUserNumber.trim().toUpperCase(),
      newPassword,
      confirmPassword,
      confirmed: true,
    });
    setSubmitting(false);

    if (!res.ok || !res.data) {
      if (res.status === 401) {
        clearSensitiveFields();
        setVerifiedMeta(null);
        setStep('verify');
      }
      setFeedback({
        type: 'error',
        text: res.error || 'Could not complete manual credential reset.',
      });
      return;
    }

    const updatedUserId = res.data.newUserNumber;
    setDoneMessage(res.data.message);
    setFinalUserNumber(updatedUserId);
    setCurrentUserNumber('');
    clearSensitiveFields();
    setVerifiedMeta(null);
    setStep('done');
    onResetComplete?.(updatedUserId);
  };

  return (
    <div className={`${compact ? 'space-y-3' : 'border border-[#c6a87b]/60 bg-[#efebe0]/35 rounded-2xl p-4 sm:p-5 space-y-4'}`}>
      <div className="flex items-start gap-2.5">
        <KeyRound className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[#143f2c]">
            Owner-Authorized Manual Admin Credential Reset
          </h3>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
            Set a new Admin User ID and password manually using a single-use recovery challenge issued from the trusted server terminal. Preserves your existing Super Admin account ID and permissions.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {step === 'verify' && (
        <form onSubmit={handleVerifyChallenge} autoComplete="off" className="space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <Terminal className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>Step 1 — Generate One-Time Challenge on Trusted Terminal</span>
            </div>
            <p>
              Run <code className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono">npm run db:issue-admin-recovery</code> on the server terminal. Enter your current Admin User ID and paste the single-use code below before it expires (15 min default).
            </p>
          </div>

          <div>
            <label htmlFor="owner-rec-current-id" className="block font-semibold text-slate-700 mb-1">
              Current Super Admin User ID
            </label>
            <input
              id="owner-rec-current-id"
              name="eleva_recovery_target_id"
              type="text"
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
              value={currentUserNumber}
              onChange={(e) => setCurrentUserNumber(e.target.value.toUpperCase())}
              placeholder="Enter current Admin User ID"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
            />
          </div>

          <div>
            <label htmlFor="owner-rec-code" className="block font-semibold text-slate-700 mb-1">
              One-Time Recovery Challenge Code
            </label>
            <div className="relative">
              <input
                id="owner-rec-code"
                name="eleva_recovery_challenge_once"
                type="text"
                required
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                className={`w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl bg-white border border-slate-300 font-mono text-xs uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30 ${
                  showRecoveryCode ? '' : 'eleva-mask-text'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowRecoveryCode((v) => !v)}
                aria-label={showRecoveryCode ? 'Hide recovery code' : 'Show recovery code'}
                className="absolute right-0 top-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {showRecoveryCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={verifying}
            className="min-h-[44px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] font-semibold text-xs rounded-xl cursor-pointer disabled:opacity-50"
          >
            {verifying ? 'Verifying Challenge...' : 'Verify Owner Recovery Code'}
          </button>
        </form>
      )}

      {step === 'set_credentials' && verifiedMeta && (
        <form onSubmit={(e) => e.preventDefault()} autoComplete="off" className="space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="text-[11px]">
              <strong className="block font-bold">Owner Recovery Challenge Verified</strong>
              <span>
                Target: <span className="font-mono font-bold">{verifiedMeta.currentUserNumber}</span> · Key:{' '}
                <span className="font-mono">{verifiedMeta.immutableAccountIdMasked}</span> · Expires{' '}
                {new Date(verifiedMeta.expiresAt).toLocaleTimeString()}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="owner-rec-new-id" className="block font-semibold text-slate-700 mb-1">
              New Admin User ID
            </label>
            <input
              id="owner-rec-new-id"
              name="new_admin_user_identifier"
              type="text"
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-bwignore="true"
              data-form-type="other"
              value={newUserNumber}
              onChange={(e) => setNewUserNumber(e.target.value.toUpperCase())}
              placeholder="Enter new Admin User ID"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-300 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
            />
            {newUserNumber.trim() && !userIdValid && (
              <p className="mt-1 text-[11px] font-medium text-rose-700">
                Use 3–64 characters: letters, numbers, hyphens, or underscores.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="owner-rec-new-pw" className="block font-semibold text-slate-700 mb-1">
              New Admin Password
            </label>
            <div className="relative">
              <input
                id="owner-rec-new-pw"
                name="new_admin_password"
                type={showNewPwd ? 'text' : 'password'}
                required
                autoComplete="new-password"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 12 characters"
                className="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl bg-white border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
              />
              <button
                type="button"
                onClick={() => setShowNewPwd((v) => !v)}
                aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                className="absolute right-0 top-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Password Strength</span>
                <span className={`font-semibold ${strength.allMet ? 'text-[#143f2c]' : 'text-slate-700'}`}>
                  {strength.label}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1 h-1.5">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <div
                    key={lvl}
                    className={`rounded-full transition-colors ${
                      strength.score >= lvl ? strength.barClass : 'bg-slate-200'
                    }`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-[10px]">
                {strength.checks.map((c) => (
                  <span key={c.label} className={c.ok ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                    {c.ok ? '✓ ' : '○ '}
                    {c.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="owner-rec-confirm-pw" className="block font-semibold text-slate-700 mb-1">
              Confirm New Password
            </label>
            <div className="relative">
              <input
                id="owner-rec-confirm-pw"
                name="confirm_new_admin_password"
                type={showConfirmPwd ? 'text' : 'password'}
                required
                autoComplete="new-password"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl bg-white border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPwd((v) => !v)}
                aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-0 top-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {confirmPassword && !passwordsMatch && (
              <p className="mt-1 text-[11px] font-medium text-rose-700">Passwords do not match.</p>
            )}
          </div>

          <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#143f2c] shrink-0"
            />
            <span className="text-[11px] text-slate-700 leading-snug">
              I confirm replacing my Super Admin login credentials in place, revoking all active sessions and consuming this one-time recovery code.
            </span>
          </label>

          {!canSubmitReset && !submitting && (
            <p className="text-[11px] text-amber-800 font-medium">
              Required before saving: {missingItems.join(', ')}.
            </p>
          )}

          <div className="flex flex-wrap items-start gap-2 pt-1">
            <HoldToConfirmButton
              label={submitting ? 'Saving Credentials' : 'Save & Reset Credentials'}
              holdHint="Confirming"
              tone="forest"
              disabled={!canSubmitReset}
              onConfirm={() => void handleCompleteReset()}
            />
            <button
              type="button"
              onClick={() => {
                clearSensitiveFields();
                setVerifiedMeta(null);
                setStep('verify');
                setFeedback(null);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Back
            </button>
          </div>
        </form>
      )}

      {step === 'done' && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>Super Admin Credentials Updated</span>
          </div>
          <p className="leading-relaxed">{doneMessage}</p>
          <p className="text-[11px] font-mono font-bold text-[#143f2c]">
            New Admin User ID: {finalUserNumber}
          </p>
          <p className="text-[11px] text-emerald-900/80">
            All prior sessions and recovery codes have been revoked. Sign in fresh using your new Admin User ID and password.
          </p>
        </div>
      )}
    </div>
  );
};
