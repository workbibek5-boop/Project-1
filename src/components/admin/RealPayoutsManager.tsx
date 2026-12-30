/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Admin Real Bank Payouts Workspace (Cashfree Payouts V2)
 * Wired directly to authoritative PostgreSQL APIs (zero mock data).
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Landmark,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Send,
  Scale,
} from 'lucide-react';
import { getInMemoryCsrfToken } from '../../services/securityApi';

interface ReadinessCheck {
  key: string;
  passed: boolean;
  blocker: string;
}

interface ReadinessReport {
  environment: 'production' | 'sandbox';
  readyForRealPayouts: boolean;
  ownerApproved: boolean;
  realPayoutsEnabled: boolean;
  provider?: {
    selectedProvider: string;
    mode: string;
    apiVersion: string;
    configured: boolean;
    credentialsPresent: Record<string, boolean | string>;
  };
  migrationStatus: {
    migration0015TriggersCount: number;
    migration0016TablesPresent: number;
    migration0016TablesRequired: number;
  };
  emergencyStopActive: boolean;
  reconciliationExceptions: number;
  checks: ReadinessCheck[];
  blockerCount: number;
  blockingReasons: string[];
}

interface DailyReport {
  environment: string;
  reportDateUtc: string;
  totalInstructions: number;
  totalGrossPaise: number;
  totalTdsPaise: number;
  totalNetDisbursedPaise: number;
  complianceHoldCount: number;
  unreleasedFailureCount: number;
  byStatus: Record<string, { count: number; grossPaise: number; tdsPaise: number; netPaise: number }>;
}

interface MaskedBankRow {
  id: string;
  accountId: string;
  bankVersion: number;
  accountHolderName: string;
  bankName: string;
  ifscCode: string;
  accountNumberMasked: string;
  panMasked: string | null;
  kycStatus: 'pending' | 'verified' | 'rejected';
  verificationStatus: 'unverified' | 'verified' | 'rejected';
  verificationReference: string | null;
  verifiedBy: string | null;
  updatedAt: string;
}

interface WithdrawalRow {
  id: string;
  txRef: string;
  accountId: string;
  amountPaise: number;
  paymentMethod: string;
  status: string;
  instructionId: string | null;
  instructionRef: string | null;
  instructionStatus: string | null;
  createdAt: string | null;
}

interface PayoutInstructionRow {
  id: string;
  instructionRef: string;
  accountId: string;
  bankVersion: number;
  grossAmountPaise: number;
  tdsAmountPaise: number;
  netPayoutPaise: number;
  paymentMethod: string;
  providerName: string;
  providerTxnId: string | null;
  makerId: string;
  checkerId: string | null;
  complianceStatus: string;
  complianceReason: string | null;
  status: string;
  failureReason: string | null;
  bankMasked: string | null;
  ifscCode: string | null;
  createdAt: string | null;
}

const fmtInr = (paise: number) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const RealPayoutsManager: React.FC = () => {
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [readiness, setReadiness] = useState<ReadinessReport | null>(null);
  const [dailyReport, setDailyReport] = useState<DailyReport | null>(null);
  const [bankAccounts, setBankAccounts] = useState<MaskedBankRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [instructions, setInstructions] = useState<PayoutInstructionRow[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [stopReason, setStopReason] = useState('');
  const [verifyRefs, setVerifyRefs] = useState<Record<string, string>>({});

  const mutHeaders = () => ({
    'Content-Type': 'application/json',
    'x-csrf-token': getInMemoryCsrfToken() || '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setMigrationPending(false);
    try {
      const rRes = await fetch(`/api/admin/payouts/readiness?environment=${environment}`, {
        credentials: 'include',
      });
      if (rRes.ok) {
        setReadiness(await rRes.json());
      }

      const [bRes, wRes, iRes, dRes] = await Promise.all([
        fetch('/api/admin/bank-accounts', { credentials: 'include' }),
        fetch(`/api/admin/payouts/withdrawals?environment=${environment}`, { credentials: 'include' }),
        fetch(`/api/admin/payouts/instructions?environment=${environment}`, { credentials: 'include' }),
        fetch(`/api/admin/payouts/daily-report?environment=${environment}&date=${reportDate}`, {
          credentials: 'include',
        }),
      ]);

      if ([bRes, wRes, iRes, dRes].some((r) => r.status === 503)) {
        setMigrationPending(true);
        setBankAccounts([]);
        setWithdrawals([]);
        setInstructions([]);
        setDailyReport(null);
        return;
      }

      if (bRes.ok) setBankAccounts((await bRes.json()).bankAccounts || []);
      if (wRes.ok) setWithdrawals((await wRes.json()).withdrawals || []);
      if (iRes.ok) setInstructions((await iRes.json()).instructions || []);
      if (dRes.ok) setDailyReport(await dRes.json());
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Unable to load payout data from server.' });
    } finally {
      setLoading(false);
    }
  }, [environment, reportDate]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleToggleEmergencyStop = async (enabled: boolean) => {
    const reason = stopReason.trim() || (enabled ? 'Admin emergency payout suspension' : 'Admin resumed payout controls');
    if (reason.length < 4) {
      setNotice({ type: 'error', text: 'Provide a reason (minimum 4 characters) for emergency stop.' });
      return;
    }
    setBusyKey('emergency');
    setNotice(null);
    try {
      const res = await fetch('/api/admin/payouts/emergency-stop', {
        method: 'POST',
        credentials: 'include',
        headers: mutHeaders(),
        body: JSON.stringify({ enabled, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update emergency stop.');
      setStopReason('');
      setNotice({ type: 'success', text: enabled ? 'Emergency payout stop ACTIVATED.' : 'Emergency payout stop cleared.' });
      await loadAll();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Emergency stop update failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleVerifyBank = async (accountId: string, status: 'verified' | 'rejected') => {
    const ref = (verifyRefs[accountId] || '').trim();
    if (ref.length < 4) {
      setNotice({ type: 'error', text: 'Enter a genuine verification reference (min 4 chars) first.' });
      return;
    }
    setBusyKey(`bank-${accountId}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/bank-accounts/${encodeURIComponent(accountId)}/verify`, {
        method: 'POST',
        credentials: 'include',
        headers: mutHeaders(),
        body: JSON.stringify({
          verificationStatus: status,
          verificationReference: ref,
          kycStatus: status,
          kycReference: ref,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bank verification update failed.');
      setNotice({ type: 'success', text: `Bank account for ${accountId} marked ${status}.` });
      await loadAll();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Bank verification error.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateInstruction = async (withdrawalId: string) => {
    setBusyKey(`mk-${withdrawalId}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/payouts/instructions/${encodeURIComponent(withdrawalId)}`, {
        method: 'POST',
        credentials: 'include',
        headers: mutHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create payout instruction.');
      setNotice({ type: 'success', text: `Created maker instruction ${data.instruction?.instruction_ref || ''}.` });
      await loadAll();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Instruction creation failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCheckerApprove = async (instructionId: string) => {
    setBusyKey(`ck-${instructionId}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/payouts/instructions/${encodeURIComponent(instructionId)}/approve`, {
        method: 'POST',
        credentials: 'include',
        headers: mutHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checker approval rejected.');
      setNotice({ type: 'success', text: 'Independent checker approval recorded.' });
      await loadAll();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Checker approval failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDispatch = async (instructionId: string) => {
    setBusyKey(`dp-${instructionId}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/payouts/instructions/${encodeURIComponent(instructionId)}/dispatch`, {
        method: 'POST',
        credentials: 'include',
        headers: mutHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Dispatch blocked.');
      setNotice({ type: 'success', text: `Transfer submitted (status: ${data.providerStatus || data.instruction?.status}).` });
      await loadAll();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Dispatch failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReconcile = async () => {
    setBusyKey('reconcile');
    setNotice(null);
    try {
      const res = await fetch('/api/admin/payouts/reconcile', {
        method: 'POST',
        credentials: 'include',
        headers: mutHeaders(),
        body: JSON.stringify({ environment }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reconciliation failed.');
      setNotice({
        type: data.exceptionCount > 0 ? 'error' : 'success',
        text: `Reconciliation complete: ${data.matchedCount} matched, ${data.pendingCount} pending, ${data.exceptionCount} exceptions.`,
      });
      await loadAll();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Reconciliation failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadDailyCsv = () => {
    window.location.assign(`/api/admin/payouts/daily-report.csv?environment=${environment}&date=${reportDate}`);
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#143f2c] text-[#c6a87b] flex items-center justify-center">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#143f2c]">Real Bank Payouts — Cashfree Payouts V2</h2>
            <p className="text-xs text-slate-600">
              Authoritative PostgreSQL payout workflow: verified bank → compliance → maker-checker → Cashfree V2 → reconciliation.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={environment}
            onChange={(e) => setEnvironment(e.target.value as 'sandbox' | 'production')}
            className="min-h-[38px] px-3 rounded-xl border border-[#d8d1c2] bg-[#efebe0] text-xs font-semibold text-[#143f2c]"
          >
            <option value="sandbox">Sandbox</option>
            <option value="production">Production (Locked)</option>
          </select>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            className="min-h-[38px] px-3 rounded-xl border border-[#d8d1c2] text-xs text-[#143f2c]"
          />
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="min-h-[38px] px-3 rounded-xl border border-[#d8d1c2] bg-white hover:bg-[#efebe0] text-xs font-semibold text-[#143f2c] flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleDownloadDailyCsv}
            disabled={migrationPending}
            className="min-h-[38px] px-3 rounded-xl bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Daily Payout CSV
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {notice.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Safety Gate & Live Readiness Summary */}
      {readiness && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {readiness.readyForRealPayouts ? (
                <ShieldCheck className="w-5 h-5 text-emerald-700" />
              ) : (
                <Lock className="w-5 h-5 text-amber-700" />
              )}
              <h3 className="text-sm font-bold text-[#143f2c]">
                Production Launch Readiness: {readiness.readyForRealPayouts ? 'READY' : `LOCKED (${readiness.blockerCount} blockers)`}
              </h3>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
              <span className={`px-2.5 py-1 rounded-lg border ${readiness.ownerApproved ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                ownerApproved: {String(readiness.ownerApproved)}
              </span>
              <span className={`px-2.5 py-1 rounded-lg border ${readiness.realPayoutsEnabled ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                realPayoutsEnabled: {String(readiness.realPayoutsEnabled)}
              </span>
              <span className="px-2.5 py-1 rounded-lg border bg-[#efebe0] text-[#143f2c] border-[#d8d1c2]">
                0015 Triggers: {readiness.migrationStatus.migration0015TriggersCount}
              </span>
              <span className="px-2.5 py-1 rounded-lg border bg-[#efebe0] text-[#143f2c] border-[#d8d1c2]">
                0016 Tables: {readiness.migrationStatus.migration0016TablesPresent}/{readiness.migrationStatus.migration0016TablesRequired}
              </span>
            </div>
          </div>

          {readiness.blockingReasons.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
              {readiness.checks.map((chk) => (
                <div
                  key={chk.key}
                  className={`text-[11px] px-3 py-2 rounded-xl border flex items-start gap-2 ${
                    chk.passed
                      ? 'bg-emerald-50/60 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50/70 border-amber-200 text-amber-900'
                  }`}
                >
                  {chk.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-700" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                  )}
                  <div>
                    <strong className="font-mono">{chk.key}</strong>: {chk.passed ? 'Passed' : chk.blocker}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {migrationPending && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs text-amber-950 space-y-1">
          <div className="font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700" />
            Migration 0016 (`member_bank_accounts`, `payout_instructions`, etc.) is not yet applied on this database.
          </div>
          <p>
            Verify `drizzle/0015_verified_append_only_triggers.sql` and `drizzle/0016_real_payout_foundation.sql` on an isolated Staging PostgreSQL DB using{' '}
            <code className="font-mono bg-amber-100 px-1 rounded">scripts/verifyStagingPostgresProductionReadiness.ts</code> before applying to live Cloud SQL.
          </p>
        </div>
      )}

      {!migrationPending && (
        <>
          {/* Daily Payout Metrics & Emergency Stop */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#143f2c]">Daily Payout Summary ({reportDate} UTC)</h3>
                <button
                  type="button"
                  onClick={handleReconcile}
                  disabled={busyKey === 'reconcile'}
                  className="min-h-[34px] px-3 rounded-xl bg-[#efebe0] hover:bg-[#e5dfd0] border border-[#d8d1c2] text-xs font-semibold text-[#143f2c] flex items-center gap-1.5 cursor-pointer"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Run 6-Way Reconciliation
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-slate-600">Instructions</div>
                  <div className="text-lg font-bold text-[#143f2c]">{dailyReport?.totalInstructions ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-slate-600">Gross</div>
                  <div className="text-lg font-bold text-[#143f2c]">{fmtInr(dailyReport?.totalGrossPaise ?? 0)}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#efebe0]/60 border border-[#d8d1c2]">
                  <div className="text-slate-600">TDS Deducted</div>
                  <div className="text-lg font-bold text-[#143f2c]">{fmtInr(dailyReport?.totalTdsPaise ?? 0)}</div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-800">Net Disbursed</div>
                  <div className="text-lg font-bold text-emerald-900">{fmtInr(dailyReport?.totalNetDisbursedPaise ?? 0)}</div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#143f2c]">Emergency Payout Stop</h3>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${readiness?.emergencyStopActive ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                  {readiness?.emergencyStopActive ? 'ACTIVE' : 'CLEAR'}
                </span>
              </div>
              <input
                type="text"
                value={stopReason}
                onChange={(e) => setStopReason(e.target.value)}
                placeholder="Reason for stop / resume..."
                className="w-full px-3 py-2 rounded-xl border border-[#d8d1c2] text-xs"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleEmergencyStop(true)}
                  disabled={busyKey === 'emergency'}
                  className="flex-1 min-h-[36px] rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer"
                >
                  Suspend Payouts
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleEmergencyStop(false)}
                  disabled={busyKey === 'emergency'}
                  className="flex-1 min-h-[36px] rounded-xl border border-[#d8d1c2] bg-[#efebe0] text-[#143f2c] text-xs font-bold cursor-pointer"
                >
                  Clear Stop
                </button>
              </div>
            </div>
          </div>

          {/* Bank Verification Queue */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-[#143f2c]">Member Bank Accounts & KYC Queue (Strictly Masked)</h3>
            {bankAccounts.length === 0 ? (
              <p className="text-xs text-slate-500">No member bank accounts submitted yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[#d8d1c2] text-slate-600">
                    <tr>
                      <th className="py-2 pr-3">Account ID</th>
                      <th className="py-2 pr-3">Holder / Bank</th>
                      <th className="py-2 pr-3">Masked A/C & IFSC</th>
                      <th className="py-2 pr-3">Ver.</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Verification Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bankAccounts.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2 pr-3 font-mono font-semibold text-[#143f2c]">{b.accountId}</td>
                        <td className="py-2 pr-3">{b.accountHolderName} — {b.bankName}</td>
                        <td className="py-2 pr-3 font-mono">{b.accountNumberMasked} · {b.ifscCode}</td>
                        <td className="py-2 pr-3 font-mono">v{b.bankVersion}</td>
                        <td className="py-2 pr-3">{b.verificationStatus} / KYC: {b.kycStatus}</td>
                        <td className="py-2 flex items-center gap-1.5">
                          <input
                            type="text"
                            placeholder="Ref #..."
                            value={verifyRefs[b.accountId] || ''}
                            onChange={(e) => setVerifyRefs((prev) => ({ ...prev, [b.accountId]: e.target.value }))}
                            className="w-28 px-2 py-1 rounded-lg border border-[#d8d1c2] text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleVerifyBank(b.accountId, 'verified')}
                            disabled={busyKey === `bank-${b.accountId}`}
                            className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVerifyBank(b.accountId, 'rejected')}
                            disabled={busyKey === `bank-${b.accountId}`}
                            className="px-2.5 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Maker-Checker Payout Instructions */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-[#143f2c]">Maker-Checker Payout Instructions ({environment})</h3>
            {instructions.length === 0 ? (
              <p className="text-xs text-slate-500">No payout instructions created in {environment} yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[#d8d1c2] text-slate-600">
                    <tr>
                      <th className="py-2 pr-3">Ref</th>
                      <th className="py-2 pr-3">Account</th>
                      <th className="py-2 pr-3">Net / TDS</th>
                      <th className="py-2 pr-3">Compliance</th>
                      <th className="py-2 pr-3">Maker / Checker</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {instructions.map((pi) => (
                      <tr key={pi.id}>
                        <td className="py-2 pr-3 font-mono font-semibold text-[#143f2c]">{pi.instructionRef}</td>
                        <td className="py-2 pr-3 font-mono">{pi.accountId} ({pi.bankMasked || '—'})</td>
                        <td className="py-2 pr-3 font-mono">{fmtInr(pi.netPayoutPaise)} / TDS {fmtInr(pi.tdsAmountPaise)}</td>
                        <td className="py-2 pr-3">{pi.complianceStatus}</td>
                        <td className="py-2 pr-3 font-mono text-[11px]">{pi.makerId} / {pi.checkerId || 'pending'}</td>
                        <td className="py-2 pr-3 font-semibold">{pi.status}</td>
                        <td className="py-2 flex items-center gap-1.5">
                          {pi.status === 'pending_checker' && (
                            <button
                              type="button"
                              onClick={() => handleCheckerApprove(pi.id)}
                              disabled={busyKey === `ck-${pi.id}`}
                              className="px-2.5 py-1 rounded-lg bg-[#143f2c] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Checker Approve
                            </button>
                          )}
                          {pi.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleDispatch(pi.id)}
                              disabled={busyKey === `dp-${pi.id}`}
                              className="px-2.5 py-1 rounded-lg bg-[#c6a87b] text-[#143f2c] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              Dispatch
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pending Withdrawal Requests */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-[#143f2c]">Withdrawal Requests ({environment})</h3>
            {withdrawals.length === 0 ? (
              <p className="text-xs text-slate-500">No withdrawal requests recorded in {environment}.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[#d8d1c2] text-slate-600">
                    <tr>
                      <th className="py-2 pr-3">Tx Ref</th>
                      <th className="py-2 pr-3">Account ID</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Instruction</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {withdrawals.map((w) => (
                      <tr key={w.id}>
                        <td className="py-2 pr-3 font-mono">{w.txRef}</td>
                        <td className="py-2 pr-3 font-mono">{w.accountId}</td>
                        <td className="py-2 pr-3 font-mono">{fmtInr(w.amountPaise)}</td>
                        <td className="py-2 pr-3">{w.status}</td>
                        <td className="py-2">
                          {w.instructionRef ? (
                            <span className="font-mono text-[#143f2c]">{w.instructionRef} ({w.instructionStatus})</span>
                          ) : w.status === 'requested' ? (
                            <button
                              type="button"
                              onClick={() => handleCreateInstruction(w.id)}
                              disabled={busyKey === `mk-${w.id}`}
                              className="px-2.5 py-1 rounded-lg bg-[#efebe0] border border-[#d8d1c2] text-[#143f2c] text-[11px] font-semibold cursor-pointer"
                            >
                              Create Maker Instruction
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
