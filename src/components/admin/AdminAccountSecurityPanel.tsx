/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT. LTD. — Authoritative Admin Account & Security Settings
 * Preserves the existing Super Admin primary key in PostgreSQL (no duplicate admins).
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Terminal,
  UserCog,
} from 'lucide-react';
import { securityApi, ServerSafeAccountDto } from '../../services/securityApi';
import { HoldToConfirmButton, SkeletonBlock } from '../common/ElevaInteractions';
import { AdminOwnerRecoveryResetPanel } from './AdminOwnerRecoveryResetPanel';

interface AuditItem {
  id: string;
  action: string;
  actorId: string;
  actorRole: string;
  createdAt: string;
  summary: string;
  previousUserNumber?: string | null;
  newUserNumber?: string | null;
}

interface RecoveryInfo {
  mode: 'cli_only' | 'trusted_terminal_challenge';
  emailOtpConfigured: boolean;
  publicUserIdResetAllowed: boolean;
  cliCommand: string;
  note: string;
}

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  barClass: string;
  checks: Array<{ label: string; ok: boolean }>;
} {
  const checks = [
    { label: '10+ characters', ok: pw.length >= 10 },
    { label: 'Uppercase letter', ok: /[A-Z]/.test(pw) },
    { label: 'Lowercase letter', ok: /[a-z]/.test(pw) },
    { label: 'Number', ok: /[0-9]/.test(pw) },
    { label: 'Symbol', ok: /[^A-Za-z0-9]/.test(pw) },
  ];
  const score = checks.filter((c) => c.ok).length;
  if (!pw) {
    return { score: 0, label: 'Enter new password', barClass: 'bg-slate-200', checks };
  }
  if (score <= 2) return { score, label: 'Weak', barClass: 'bg-rose-500', checks };
  if (score === 3) return { score, label: 'Moderate', barClass: 'bg-amber-500', checks };
  if (score === 4) return { score, label: 'Strong', barClass: 'bg-emerald-500', checks };
  return { score, label: 'Very Strong', barClass: 'bg-[#143f2c]', checks };
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Not recorded';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export const AdminAccountSecurityPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [account, setAccount] = useState<(ServerSafeAccountDto & { adminRoleCode?: string | null }) | null>(null);
  const [passwordUpdatedAt, setPasswordUpdatedAt] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<RecoveryInfo | null>(null);
  const [history, setHistory] = useState<AuditItem[]>([]);

  // Change Admin User ID state
  const [newUserId, setNewUserId] = useState('');
  const [userIdCheck, setUserIdCheck] = useState<{
    checking: boolean;
    available?: boolean;
    validFormat?: boolean;
    isCurrent?: boolean;
    message?: string;
  }>({ checking: false });
  const [userIdCurrentPassword, setUserIdCurrentPassword] = useState('');
  const [showUserIdPwd, setShowUserIdPwd] = useState(false);
  const [userIdSubmitting, setUserIdSubmitting] = useState(false);
  const [userIdFeedback, setUserIdFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const res = await securityApi.getAdminAccountSecurity();
    if (!res.ok || !res.data) {
      setLoadError(res.error || 'Could not load Admin account security details from PostgreSQL.');
      setLoading(false);
      return;
    }
    setAccount(res.data.account);
    setPasswordUpdatedAt(res.data.passwordUpdatedAt);
    setRecovery(res.data.recovery);
    setHistory(res.data.history || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Debounced duplicate check for proposed Admin User ID
  useEffect(() => {
    const trimmed = newUserId.trim();
    if (!trimmed) {
      setUserIdCheck({ checking: false });
      return;
    }
    let cancelled = false;
    setUserIdCheck({ checking: true });
    const timer = window.setTimeout(async () => {
      const res = await securityApi.checkAdminUserIdAvailability(trimmed);
      if (cancelled) return;
      if (!res.ok || !res.data) {
        setUserIdCheck({ checking: false, available: false, message: res.error || 'Unable to verify availability.' });
        return;
      }
      setUserIdCheck({
        checking: false,
        available: res.data.available,
        validFormat: res.data.validFormat,
        isCurrent: res.data.isCurrent,
        message: res.data.message,
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [newUserId]);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const isSuperAdmin = (account?.adminRoleCode || 'super_admin') === 'super_admin';

  const canSubmitUserId =
    isSuperAdmin &&
    !userIdSubmitting &&
    !userIdCheck.checking &&
    userIdCheck.validFormat === true &&
    userIdCheck.available === true &&
    userIdCheck.isCurrent === false &&
    userIdCurrentPassword.length > 0;

  const handleChangeUserId = async () => {
    if (!canSubmitUserId) return;
    setUserIdSubmitting(true);
    setUserIdFeedback(null);
    const res = await securityApi.changeAdminUserId({
      newUserNumber: newUserId.trim().toUpperCase(),
      currentPassword: userIdCurrentPassword,
    });
    setUserIdSubmitting(false);
    if (!res.ok || !res.data) {
      setUserIdFeedback({ type: 'error', text: res.error || 'Failed to update Admin User ID.' });
      return;
    }
    setUserIdFeedback({ type: 'success', text: res.data.message });
    setNewUserId('');
    setUserIdCurrentPassword('');
    setUserIdCheck({ checking: false });
    await loadOverview();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);
    if (!currentPassword) {
      setPwdFeedback({ type: 'error', text: 'Enter your current password to continue.' });
      return;
    }
    if (newPassword.length < 10 || strength.score < 4) {
      setPwdFeedback({
        type: 'error',
        text: 'Choose a stronger password: at least 10 characters with 3+ of uppercase, lowercase, number, and symbol.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdFeedback({ type: 'error', text: 'New password and confirm password do not match.' });
      return;
    }
    if (currentPassword === newPassword) {
      setPwdFeedback({ type: 'error', text: 'New password must be different from your current password.' });
      return;
    }

    setPwdSubmitting(true);
    const res = await securityApi.changePassword({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    setPwdSubmitting(false);
    if (!res.ok || !res.data) {
      setPwdFeedback({ type: 'error', text: res.error || 'Could not update password.' });
      return;
    }
    setPwdFeedback({
      type: 'success',
      text: 'Password updated in PostgreSQL. Prior active sessions were revoked and your current session was refreshed.',
    });
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    await loadOverview();
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-bold text-[#143f2c] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#143f2c] shrink-0" />
            <span>Admin Account &amp; Security Settings</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage your authoritative PostgreSQL Super Admin User ID, password, and security audit trail without creating duplicate admin accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#d8d1c2] text-xs font-semibold text-[#143f2c] hover:bg-[#efebe0] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <SkeletonBlock className="h-20 w-full rounded-xl" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SkeletonBlock className="h-56 w-full rounded-xl" />
            <SkeletonBlock className="h-56 w-full rounded-xl" />
          </div>
        </div>
      ) : loadError ? (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Authoritative Admin Security Unavailable</p>
            <p>{loadError}</p>
            <p className="text-amber-800/80">
              Sign in with your PostgreSQL Admin account while the server database is reachable to manage credentials.
            </p>
          </div>
        </div>
      ) : account ? (
        <div className="space-y-6">
          {/* Current Account Identity Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
              <div className="text-[11px] font-semibold text-[#143f2c]/70">Current Admin User ID</div>
              <div className="text-sm font-bold font-mono text-[#143f2c] mt-0.5 break-all">{account.userNumber}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-semibold text-slate-500">Role &amp; Preservation</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                {account.adminRoleCode === 'super_admin' ? 'Super Admin' : account.adminRoleCode || 'Admin'}
              </div>
              <div className="text-[10px] text-slate-500 font-mono truncate mt-0.5" title={account.id}>
                Key: {account.id}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-semibold text-slate-500">Last Login</div>
              <div className="text-xs font-semibold text-slate-800 mt-1">{formatDateTime(account.lastLoginAt)}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-semibold text-slate-500">Password Updated</div>
              <div className="text-xs font-semibold text-slate-800 mt-1">{formatDateTime(passwordUpdatedAt)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Change Admin User ID */}
            <div className="border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <UserCog className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Change Admin User ID</h3>
                  <p className="text-[11px] text-slate-500">
                    Updates your login ID in place while preserving your existing Super Admin account record and audit links.
                  </p>
                </div>
              </div>

              {userIdFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 ${
                    userIdFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {userIdFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{userIdFeedback.text}</span>
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div>
                  <label htmlFor="admin-new-user-id" className="block font-semibold text-slate-700 mb-1">
                    New Admin User ID
                  </label>
                  <input
                    id="admin-new-user-id"
                    type="text"
                    value={newUserId}
                    disabled={!isSuperAdmin || userIdSubmitting}
                    onChange={(e) => setNewUserId(e.target.value.toUpperCase())}
                    placeholder="e.g., ELEVA-ADMIN-MAIN"
                    autoComplete="off"
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
                  />
                  {newUserId.trim() && (
                    <p
                      className={`mt-1 text-[11px] font-medium ${
                        userIdCheck.checking
                          ? 'text-slate-500'
                          : userIdCheck.available && !userIdCheck.isCurrent
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {userIdCheck.checking ? 'Checking uniqueness in PostgreSQL...' : userIdCheck.message}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="admin-userid-current-pw" className="block font-semibold text-slate-700 mb-1">
                    Current Password (Required)
                  </label>
                  <div className="relative">
                    <input
                      id="admin-userid-current-pw"
                      type={showUserIdPwd ? 'text' : 'password'}
                      value={userIdCurrentPassword}
                      disabled={!isSuperAdmin || userIdSubmitting}
                      onChange={(e) => setUserIdCurrentPassword(e.target.value)}
                      placeholder="Verify current password"
                      autoComplete="current-password"
                      className="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUserIdPwd((v) => !v)}
                      aria-label={showUserIdPwd ? 'Hide current password' : 'Show current password'}
                      className="absolute right-0 top-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      {showUserIdPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <HoldToConfirmButton
                  label={userIdSubmitting ? 'Updating User ID' : 'Save New User ID'}
                  holdHint="Confirming"
                  tone="forest"
                  disabled={!canSubmitUserId}
                  onConfirm={() => void handleChangeUserId()}
                />
                {!isSuperAdmin && (
                  <p className="text-[11px] text-amber-800">
                    Only the Super Admin role may change the primary Admin User ID.
                  </p>
                )}
              </div>
            </div>

            {/* Change Password */}
            <form onSubmit={handleChangePassword} className="border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Change Admin Password</h3>
                  <p className="text-[11px] text-slate-500">
                    Verifies your current password, enforces strong credentials, hashes with salted scrypt, and revokes old sessions.
                  </p>
                </div>
              </div>

              {pwdFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 ${
                    pwdFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {pwdFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{pwdFeedback.text}</span>
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div>
                  <label htmlFor="admin-current-pw" className="block font-semibold text-slate-700 mb-1">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-current-pw"
                      type={showCurrentPwd ? 'text' : 'password'}
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      autoComplete="current-password"
                      placeholder="Enter current password"
                      className="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPwd((v) => !v)}
                      aria-label={showCurrentPwd ? 'Hide current password' : 'Show current password'}
                      className="absolute right-0 top-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      {showCurrentPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="admin-new-pw" className="block font-semibold text-slate-700 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-new-pw"
                      type={showNewPwd ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Minimum 10 characters"
                      className="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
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

                  {/* Strength Meter */}
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Password Strength</span>
                      <span className="font-semibold text-slate-800">{strength.label}</span>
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
                        <span key={c.label} className={c.ok ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {c.ok ? '✓ ' : '○ '}
                          {c.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="admin-confirm-pw" className="block font-semibold text-slate-700 mb-1">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-confirm-pw"
                      type={showConfirmPwd ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Re-enter new password"
                      className="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#143f2c]/30"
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
                  {confirmPassword && confirmPassword !== newPassword && (
                    <p className="mt-1 text-[11px] font-medium text-rose-700">Passwords do not match.</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={pwdSubmitting}
                  className="min-h-[44px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] font-semibold text-xs rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {pwdSubmitting ? 'Updating Password...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>

          {/* Owner-Controlled Manual Admin Credential Reset (One-Time Trusted-Terminal Challenge) */}
          <AdminOwnerRecoveryResetPanel
            onResetComplete={() => {
              setLoadError('Credentials were reset and all prior sessions were revoked. Please sign in again with your new Admin User ID and password.');
            }}
          />

          {/* Forgotten-Password Recovery Policy (Honest Status) */}
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
            <div className="flex items-center gap-2 font-bold">
              <Terminal className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Forgotten-Password Recovery Status</span>
            </div>
            <p className="leading-relaxed">
              {recovery?.note ||
                'Manual reset without the old password requires a short-lived, single-use recovery code generated on the trusted server terminal. Email OTP is not configured, and unauthenticated User-ID-only reset is disabled.'}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold pt-1">
              <span>Email OTP: Not Configured</span>
              <span>Public User-ID Reset: Disabled</span>
              <span>
                Issue One-Time Code:{' '}
                <code className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono">
                  {recovery?.cliCommand || 'npm run db:issue-admin-recovery'}
                </code>
              </span>
            </div>
          </div>

          {/* Security Change History */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
              <History className="w-4 h-4 text-[#143f2c]" />
              <h3 className="text-xs font-bold text-slate-900">Security Change History (Audit Log)</h3>
            </div>
            {history.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">No security change events recorded yet for this account.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[520px]">
                  <thead className="bg-slate-50/70 text-[11px] text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                      <th className="py-2.5 px-4 font-semibold">Event</th>
                      <th className="py-2.5 px-4 font-semibold">Summary</th>
                      <th className="py-2.5 px-4 font-semibold">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">{formatDateTime(item.createdAt)}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-[#143f2c] whitespace-nowrap">{item.action}</td>
                        <td className="py-2.5 px-4 text-slate-800">{item.summary}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">{item.actorRole}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
