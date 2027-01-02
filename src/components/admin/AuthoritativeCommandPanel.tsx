/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Authoritative PostgreSQL Financial Command Panel
 *
 * Wired 100% to live backend APIs (zero mock data, zero placeholder success):
 *   - Super Admin L6 (6%) effective-time toggle with mandatory audit reason
 *   - Consolidated Company Reconciliation & Package C ₹390 GPG Surplus Verifier
 *   - Individual Member Final Payout Statement lookup
 *   - GPG Renewal (₹2,500 / ₹4,500) & 41% Income Posting (₹1,025 / ₹1,845)
 *   - Internal Token Ledger Credit & Append-Only Reversal
 *   - Verified Tax Configuration Gate (blocks unverified GST/TDS activation)
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Lock,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { securityApi } from '../../services/securityApi';
import { HoldToConfirmButton, SkeletonBlock } from '../common/ElevaInteractions';

const fmtInr = (paise: number | null | undefined) => {
  if (paise === null || paise === undefined) return 'Unverified';
  return `₹${(Number(paise) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const AuthoritativeCommandPanel: React.FC = () => {
  const [environment, setEnvironment] = useState<'production' | 'sandbox'>('sandbox');
  const [monthKey, setMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // L6 Control & Company Reconciliation
  const [l6State, setL6State] = useState<any>(null);
  const [l6Reason, setL6Reason] = useState('');
  const [recon, setRecon] = useState<any>(null);

  // Member Final Statement
  const [memberIdInput, setMemberIdInput] = useState('');
  const [memberStmt, setMemberStmt] = useState<any>(null);

  // GPG Renewal + 41% Income Posting
  const [gpgAccountId, setGpgAccountId] = useState('');
  const [gpgType, setGpgType] = useState<'personal' | 'team'>('personal');
  const [gpgPayRef, setGpgPayRef] = useState('');
  const [gpgAsOf, setGpgAsOf] = useState(() => new Date().toISOString().slice(0, 10));

  // Token Credit / Append-Only Reversal
  const [tokAccountId, setTokAccountId] = useState('');
  const [tokAmountInr, setTokAmountInr] = useState('');
  const [tokCategory, setTokCategory] = useState<'direct' | 'level' | 'l5_team_business' | 'rank' | 'gpg' | 'adjustment'>('direct');
  const [tokSourceRef, setTokSourceRef] = useState('');
  const [tokReason, setTokReason] = useState('');

  const [revLedger, setRevLedger] = useState<'bv_ledger' | 'token_balance_ledger' | 'commission_ledger_entries'>('commission_ledger_entries');
  const [revOrigId, setRevOrigId] = useState('');
  const [revReason, setRevReason] = useState('');

  // Tax validation check
  const [taxCheckResult, setTaxCheckResult] = useState<any>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [l6Res, reconRes] = await Promise.all([
        securityApi.adminGetL6Setting(environment),
        securityApi.adminGetCompanyReconciliation(environment, monthKey || undefined),
      ]);
      if (!l6Res.ok) throw new Error(l6Res.error || 'Failed to load L6 control setting.');
      if (!reconRes.ok) throw new Error(reconRes.error || 'Failed to load company reconciliation.');
      setL6State(l6Res.data?.l6Control ?? null);
      setRecon(reconRes.data?.reconciliation ?? null);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load authoritative PostgreSQL state.' });
    } finally {
      setLoading(false);
    }
  }, [environment, monthKey]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleToggleL6 = async (nextEnabled: boolean) => {
    setFeedback(null);
    if (l6Reason.trim().length < 5) {
      setFeedback({ type: 'error', text: 'Enter a clear audit reason (minimum 5 characters) before changing L6.' });
      return;
    }
    setBusyKey('l6');
    try {
      const res = await securityApi.adminSetL6Setting({
        environment,
        enabled: nextEnabled,
        reason: l6Reason.trim(),
      });
      if (!res.ok) throw new Error(res.error || 'Permission denied or failed to update L6 setting.');
      setL6State(res.data?.l6Control ?? null);
      setL6Reason('');
      setFeedback({
        type: 'success',
        text: `L6 (6%) ${nextEnabled ? 'ENABLED' : 'DISABLED'} in ${environment} (effective forward-only; audited in PostgreSQL).`,
      });
      await loadDashboard();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Permission denied or failed to update L6 setting.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleLoadMemberStatement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberIdInput.trim()) return;
    setFeedback(null);
    setBusyKey('stmt');
    try {
      const res = await securityApi.adminGetMemberFullStatement(memberIdInput.trim(), environment);
      if (!res.ok) throw new Error(res.error || 'Could not load member payout statement.');
      setMemberStmt(res.data?.statement ?? null);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not load member payout statement.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleGpgAction = async (action: 'renewal' | 'post_income') => {
    setFeedback(null);
    if (!gpgAccountId.trim() || gpgPayRef.trim().length < 4) {
      setFeedback({ type: 'error', text: 'Member Account ID and verified Payment Reference (min 4 chars) are required.' });
      return;
    }
    setBusyKey(`gpg_${action}`);
    try {
      if (action === 'renewal') {
        const res = await securityApi.adminRecordGpgRenewal({
          environment,
          accountId: gpgAccountId.trim(),
          monthKey,
          renewalType: gpgType,
          paymentReference: gpgPayRef.trim(),
          asOfDateIso: gpgAsOf,
        });
        if (!res.ok) throw new Error(res.error || 'GPG renewal failed.');
        const data = res.data || {};
        setFeedback({
          type: 'success',
          text: `GPG ${gpgType} renewal recorded (${fmtInr(data.amountPaise)}, state: ${data.lifecycleState}${data.idempotentReplay ? ', idempotent replay' : ''}).`,
        });
      } else {
        const res = await securityApi.adminPostGpgIncome({
          environment,
          accountId: gpgAccountId.trim(),
          monthKey,
          renewalType: gpgType,
          paymentReference: gpgPayRef.trim(),
          asOfDateIso: gpgAsOf,
        });
        if (!res.ok) throw new Error(res.error || 'GPG 41% income posting failed.');
        const data = res.data || {};
        setFeedback({
          type: 'success',
          text: `GPG 41% member income posted: ${fmtInr(data.gpgGrossPaise)} gross (${data.idempotentReplay ? 'idempotent replay' : 'new ledger entry'}). Product benefit kept separate.`,
        });
      }
      await loadDashboard();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'GPG operation failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreditToken = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFeedback(null);
    const amountPaise = Math.round(Number(tokAmountInr) * 100);
    if (!tokAccountId.trim() || !Number.isFinite(amountPaise) || amountPaise === 0 || !tokSourceRef.trim() || tokReason.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Complete all token credit fields with valid non-zero INR amount.' });
      return;
    }
    setBusyKey('tok');
    try {
      const res = await securityApi.adminCreditApprovedTokens({
        environment,
        accountId: tokAccountId.trim(),
        monthKey,
        amountPaise,
        category: tokCategory,
        sourceRef: tokSourceRef.trim(),
        reason: tokReason.trim(),
      });
      if (!res.ok) throw new Error(res.error || 'Token credit failed.');
      const data = res.data || {};
      setFeedback({
        type: 'success',
        text: `Token ledger updated (${fmtInr(data.creditedPaise)} credited; balance ${fmtInr(data.balancePaise)}${data.idempotentReplay ? ', idempotent replay' : ''}).`,
      });
      setTokAmountInr('');
      setTokSourceRef('');
      setTokReason('');
      await loadDashboard();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Token credit failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReverse = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFeedback(null);
    if (!revOrigId.trim() || revReason.trim().length < 5) {
      setFeedback({ type: 'error', text: 'Provide original ledger row ID and reason (min 5 chars).' });
      return;
    }
    setBusyKey('rev');
    try {
      const res = await securityApi.adminReverseLedgerEntry({
        environment,
        ledger: revLedger,
        originalId: revOrigId.trim(),
        reason: revReason.trim(),
      });
      if (!res.ok) throw new Error(res.error || 'Reversal failed.');
      const data = res.data || {};
      setFeedback({
        type: 'success',
        text: `Append-only reversal ${data.reversed ? 'posted' : 'already existed (idempotent replay)'}.`,
      });
      setRevOrigId('');
      setRevReason('');
      await loadDashboard();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Reversal failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCheckTaxGate = async () => {
    setBusyKey('tax');
    try {
      const res = await securityApi.adminValidateTaxConfig({
        gstPackageBps: { F: 0, B: 0, C: 0 },
        tdsRateBps: 0,
        tdsSection: null,
        gpgTdsApplicable: null,
        effectiveDateIso: null,
        verifiedByOwner: false,
        caSignOffReference: null,
      });
      if (!res.ok) throw new Error(res.error || 'Tax validation check failed.');
      setTaxCheckResult(res.data ?? null);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Tax validation check failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Controls & Safety Gate Banner */}
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-amber-950">
          <Lock className="w-4 h-4 mt-0.5 text-amber-700 shrink-0" />
          <div>
            <div className="font-bold">Authoritative PostgreSQL Controls — Real Bank Payouts STRICTLY DISABLED</div>
            <div className="text-amber-900">
              ownerApproved=false • realPayoutsEnabled=false • Package F (₹7k) generates upline L1–L5 (₹2,590) while F members wait to upgrade to receive • GPG Personal ₹2,500 (41%=₹1,025) / Team ₹4,500 (41%=₹1,845).
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <select
            value={environment}
            onChange={(e) => setEnvironment(e.target.value as 'production' | 'sandbox')}
            className="border border-amber-300 bg-white rounded-lg px-2.5 py-1.5 font-semibold"
          >
            <option value="sandbox">Sandbox</option>
            <option value="production">Production (Read/Audit)</option>
          </select>
          <input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className="border border-amber-300 bg-white rounded-lg px-2.5 py-1.5"
          />
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 bg-[#143f2c] text-white px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl p-3 text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Super Admin L6 Control */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#143f2c]" />
            <h3 className="text-sm font-bold text-slate-900">Level 6 (6%) Super Admin Control — Effective-Time Audited</h3>
          </div>
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-full ${
              l6State?.enabled ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {l6State ? (l6State.enabled ? 'L6 ENABLED (43%)' : 'L6 DISABLED DEFAULT (37%)') : 'Loading...'}
          </span>
        </div>
        <div className="text-[11px] text-slate-600">
          Source: <strong>{l6State?.source || '—'}</strong> • Updated By: <strong>{l6State?.updatedBy || 'Default policy'}</strong> • Forward-only (historical orders use L6 state active at transaction timestamp).
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={l6Reason}
            onChange={(e) => setL6Reason(e.target.value)}
            placeholder="Mandatory Super Admin audit reason (min 5 chars)"
            className="flex-1 min-w-[220px] border border-slate-300 rounded-lg px-3 py-1.5 text-xs"
          />
          <HoldToConfirmButton
            label="Enable L6 (6%)"
            holdHint="Enabling L6"
            tone="amber"
            disabled={busyKey === 'l6'}
            onConfirm={() => handleToggleL6(true)}
          />
          <button
            type="button"
            disabled={busyKey === 'l6'}
            onClick={() => handleToggleL6(false)}
            className="min-h-[44px] bg-[#143f2c] text-white text-xs font-semibold px-4 py-2 rounded-xl cursor-pointer disabled:opacity-50"
          >
            Disable L6 (Default)
          </button>
        </div>
      </div>

      {/* 2. Consolidated Company Reconciliation + Package C ₹390 GPG Surplus Check */}
      {loading && !recon && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3" aria-busy="true" aria-label="Loading reconciliation">
          <SkeletonBlock className="h-5 w-64" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        </div>
      )}
      {recon && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#143f2c]" />
            <h3 className="text-sm font-bold text-slate-900">Consolidated Company Funding Reconciliation ({recon.environment})</h3>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <StatCard label="Total Package BV" value={fmtInr(recon.totalPackageBvPaise)} />
            <StatCard label="Total Member Income" value={fmtInr(recon.incomeBreakdownPaise?.totalMemberIncomePaise)} />
            <StatCard label="GPG 41% Income" value={fmtInr(recon.totalGpgIncomePaise)} />
            <StatCard label="Separate Rank Obligations" value={fmtInr(recon.totalRankObligationsPaise)} />
            <StatCard label="Product Obligations (Separate)" value={fmtInr(recon.productObligationsSeparate?.totalApprovedPaise)} />
            <StatCard label="Company Reserve" value={fmtInr(recon.companyReservePaise)} />
            <StatCard label="Taxes (Verified Ledger)" value={fmtInr(recon.totalTaxesPaise)} />
            <StatCard label="Token Ledger Net" value={fmtInr(recon.tokenLedgerNetPaise)} />
            <StatCard label="Paid Amount" value={fmtInr(recon.paidAmountPaise)} />
            <StatCard label="Unpaid Amount" value={fmtInr(recon.unpaidAmountPaise)} />
            <StatCard label="Remaining Cash Funding" value={fmtInr(recon.availableCompanyFundingCashOnlyPaise)} />
            <StatCard label="Surplus / Shortfall (After Product)" value={fmtInr(recon.remainingSurplusOrShortfallAfterProductObligationsPaise)} />
          </div>

          {recon.gpgSurplusPackageC390Check && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
              <div className="font-bold text-slate-900">
                Package C ₹390 Difference — Company-Owned GPG Surplus Check:{' '}
                <span className="text-amber-800">{recon.gpgSurplusPackageC390Check.status}</span>
              </div>
              <div className="text-slate-700">{recon.gpgSurplusPackageC390Check.explanation}</div>
              <div className="text-[11px] text-slate-600">
                Verified GPG Receipts: {fmtInr(recon.gpgSurplusPackageC390Check.verifiedGpgReceiptsPaise)} • Protected Member 41%: {fmtInr(recon.gpgSurplusPackageC390Check.protectedMember41PctIncomePaise)} • Product Benefit Cost: {fmtInr(recon.gpgSurplusPackageC390Check.protectedMemberProductBenefitCostPaise)} • Member benefits counted as surplus: <strong>NO</strong>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Individual Member Final Payout Statement */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-[#143f2c]" />
          <h3 className="text-sm font-bold text-slate-900">Individual Member Final Payout Statement</h3>
        </div>
        <form onSubmit={handleLoadMemberStatement} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={memberIdInput}
            onChange={(e) => setMemberIdInput(e.target.value)}
            placeholder="Member Account ID (e.g. acc-...)"
            className="flex-1 min-w-[240px] border border-slate-300 rounded-lg px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={busyKey === 'stmt'}
            className="bg-[#143f2c] text-white text-xs font-semibold px-4 py-1.5 rounded-lg cursor-pointer disabled:opacity-50"
          >
            Load Statement
          </button>
        </form>
        {memberStmt && (
          <div className="border border-slate-200 rounded-xl p-3 space-y-3 text-xs">
            <div className="flex flex-wrap justify-between gap-2 font-semibold">
              <span>
                {memberStmt.member?.fullName || memberStmt.member?.accountId} ({memberStmt.member?.packageCategory || '—'})
              </span>
              <span className="text-amber-800">{memberStmt.payoutStatus}</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <StatCard label="Direct Income" value={fmtInr(memberStmt.directIncomePaise)} />
              <StatCard label="L1–L6 Total" value={fmtInr(memberStmt.levelIncomePaise?.total)} />
              <StatCard label="Legacy Rapid Money" value={fmtInr(memberStmt.legacyRapidMoneyPaise)} />
              <StatCard label="L5 Team BV 1%" value={fmtInr(memberStmt.l5TeamBusinessIncomePaise)} />
              <StatCard label="Separate Rank Income" value={fmtInr(memberStmt.separateRankIncomePaise)} />
              <StatCard label="GPG 41% Income" value={fmtInr(memberStmt.gpg41PctIncomePaise)} />
              <StatCard label="Gross Income" value={fmtInr(memberStmt.grossIncomePaise)} />
              <StatCard label="Verified TDS" value={fmtInr(memberStmt.verifiedTdsPaise)} />
              <StatCard label="Adjustments" value={fmtInr(memberStmt.adjustmentsPaise)} />
              <StatCard label="Company Reserve Alloc" value={fmtInr(memberStmt.companyReserveAllocatedFromMemberPaise)} />
              <StatCard label="Previously Paid" value={fmtInr(memberStmt.previouslyPaidPaise)} />
              <StatCard label="Final Net Payable" value={fmtInr(memberStmt.finalNetPayablePaise)} />
              <StatCard label="Remaining Payable" value={fmtInr(memberStmt.remainingPayablePaise)} />
              <StatCard label="Token Balance (1:1)" value={fmtInr(memberStmt.tokenBalancePaise)} />
              <StatCard label="Wallet Ledger Balance" value={fmtInr(memberStmt.walletLedgerBalancePaise)} />
              <StatCard label="Product Benefit (Separate)" value={fmtInr(memberStmt.productBenefitBalance?.availablePaise)} />
            </div>
          </div>
        )}
      </div>

      {/* 4. GPG Renewal & 41% Posting + Token Credit + Reversal */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Coins className="w-4 h-4 text-[#143f2c]" />
            GPG Renewal (₹2,500 / ₹4,500) & 41% Income Posting
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={gpgAccountId}
              onChange={(e) => setGpgAccountId(e.target.value)}
              placeholder="Account ID"
              className="border border-slate-300 rounded-lg px-2.5 py-1.5"
            />
            <select
              value={gpgType}
              onChange={(e) => setGpgType(e.target.value as 'personal' | 'team')}
              className="border border-slate-300 rounded-lg px-2.5 py-1.5"
            >
              <option value="personal">Personal ₹2,500 (41% = ₹1,025)</option>
              <option value="team">Team ₹4,500 (41% = ₹1,845)</option>
            </select>
            <input
              type="text"
              value={gpgPayRef}
              onChange={(e) => setGpgPayRef(e.target.value)}
              placeholder="Verified Payment Ref"
              className="border border-slate-300 rounded-lg px-2.5 py-1.5"
            />
            <input
              type="date"
              value={gpgAsOf}
              onChange={(e) => setGpgAsOf(e.target.value)}
              className="border border-slate-300 rounded-lg px-2.5 py-1.5"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyKey === 'gpg_renewal'}
              onClick={() => handleGpgAction('renewal')}
              className="bg-slate-800 text-white px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
            >
              1. Record Verified Renewal
            </button>
            <button
              type="button"
              disabled={busyKey === 'gpg_post_income'}
              onClick={() => handleGpgAction('post_income')}
              className="bg-[#143f2c] text-white px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
            >
              2. Post 41% Member Income
            </button>
          </div>
        </div>

        <form onSubmit={handleCreditToken} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
          <div className="font-bold text-slate-900">Credit Internal Income Token (1:1 INR Accounting Unit)</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" value={tokAccountId} onChange={(e) => setTokAccountId(e.target.value)} placeholder="Account ID" className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2" />
            <input type="number" step="0.01" value={tokAmountInr} onChange={(e) => setTokAmountInr(e.target.value)} placeholder="Amount (INR)" className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2" />
            <select value={tokCategory} onChange={(e) => setTokCategory(e.target.value as any)} className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2">
              <option value="direct">Direct</option>
              <option value="level">Level (L1–L6)</option>
              <option value="l5_team_business">L5 Team BV 1%</option>
              <option value="gpg">GPG 41%</option>
              <option value="rank">Rank (Separate)</option>
              <option value="adjustment">Adjustment</option>
            </select>
            <input type="text" value={tokSourceRef} onChange={(e) => setTokSourceRef(e.target.value)} placeholder="Source Ref / Ledger ID" className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2" />
          </div>
          <input type="text" value={tokReason} onChange={(e) => setTokReason(e.target.value)} placeholder="Approval reason" className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2" />
          <p className="text-[11px] text-slate-500">
            Requires hold-to-confirm plus server-side RBAC approval and audit logging.
          </p>
          <HoldToConfirmButton
            label="Post Token Credit"
            holdHint="Posting credit"
            tone="forest"
            disabled={busyKey === 'tok'}
            onConfirm={() => handleCreditToken()}
          />
        </form>
      </div>

      {/* 5. Append-Only Reversal & Tax Verification Gate */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleReverse} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <RotateCcw className="w-4 h-4 text-red-700" />
            Append-Only Ledger Reversal
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={revLedger} onChange={(e) => setRevLedger(e.target.value as any)} className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2">
              <option value="commission_ledger_entries">commission_ledger_entries</option>
              <option value="token_balance_ledger">token_balance_ledger</option>
              <option value="bv_ledger">bv_ledger</option>
            </select>
            <input type="text" value={revOrigId} onChange={(e) => setRevOrigId(e.target.value)} placeholder="Original Row ID" className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2" />
          </div>
          <input type="text" value={revReason} onChange={(e) => setRevReason(e.target.value)} placeholder="Mandatory reversal reason (min 5 chars)" className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2" />
          <p className="text-[11px] text-slate-500">
            Creates an immutable compensating entry; original row is never deleted. Hold to confirm.
          </p>
          <HoldToConfirmButton
            label="Post Compensating Reversal"
            holdHint="Posting reversal"
            tone="danger"
            disabled={busyKey === 'rev'}
            onConfirm={() => handleReverse()}
          />
        </form>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
          <div className="font-bold text-slate-900">Verified Tax Configuration Gate (GST / TDS)</div>
          <p className="text-slate-600">
            Unverified GST/TDS rates remain strictly blocked until Owner + CA sign-off reference and ISO effective date are verified.
          </p>
          <button type="button" disabled={busyKey === 'tax'} onClick={handleCheckTaxGate} className="bg-slate-800 text-white px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50">
            Run Tax Activation Check
          </button>
          {taxCheckResult && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 space-y-1">
              <div className="font-bold text-amber-900">
                Status: {taxCheckResult.validation?.status} • Activation Blocked: {String(taxCheckResult.activationBlocked)}
              </div>
              <ul className="list-disc pl-4 text-amber-900 space-y-0.5">
                {(taxCheckResult.validation?.blockers || []).map((b: string, i: number) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const StatCard: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
    <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
    <div className="text-sm font-bold text-slate-900 mt-0.5">{value}</div>
  </div>
);
