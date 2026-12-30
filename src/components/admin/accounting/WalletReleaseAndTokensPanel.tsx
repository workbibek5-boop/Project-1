/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { clothingDb } from '../../../db/indexedDb';
import { CustomerCategory, TradeInquiryRecord } from '../../../types';
import {
  Wallet,
  Package,
  Ticket,
  CheckCircle2,
  AlertCircle,
  ArrowUpDown,
  MessageSquare,
  CalendarClock,
} from 'lucide-react';

const formatInr = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

export const WalletReleaseAndTokensPanel: React.FC = () => {
  const {
    accountingCommissions,
    commissionAdjustments,
    customers,
    gpgMonthlyStates,
    tokenWallets,
    tokenVouchers,
    tradeInquiries,
    businessRuleConfig,
    approveCommissionRecords,
    releaseMonthlyCommissions,
    recordCommissionAdjustment,
    getOrInitGpgState,
    requestGpgNextMonthSwitch,
    creditGpgQualificationVolume,
    issueTokensToCustomer,
    redeemTokenVoucherAtCashCounter,
    recordPackageAllocationForPackage,
    refreshAllData,
  } = useClothingWholesale();

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Adjustment Form State
  const [adjCustomerId, setAdjCustomerId] = useState('');
  const [adjType, setAdjType] = useState<'credit' | 'debit'>('credit');
  const [adjAmount, setAdjAmount] = useState<number>(0);
  const [adjStage, setAdjStage] = useState<'pending' | 'approved' | 'released'>('approved');
  const [adjReason, setAdjReason] = useState('');

  // F/B/C Package & Upgrade Allocation Form State
  const [pkgCustomerId, setPkgCustomerId] = useState('');
  const [pkgType, setPkgType] = useState<CustomerCategory>('C');
  const [pkgUpgradeDelta, setPkgUpgradeDelta] = useState<boolean>(false);
  const [pkgNotes, setPkgNotes] = useState('');

  // GPG Volume / Mode Form
  const [gpgCustomerId, setGpgCustomerId] = useState('');
  const [gpgMonthKey, setGpgMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [gpgAddVol, setGpgAddVol] = useState<number>(10000);

  // Token Issue & Counter Voucher Redeem
  const [tknCustomerId, setTknCustomerId] = useState('');
  const [tknAmount, setTknAmount] = useState<number>(100);
  const [tknReason, setTknReason] = useState('');
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [counterStaff, setCounterStaff] = useState('Cash Counter 01');
  const [counterRef, setCounterRef] = useState('');

  const walletSummary = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let released = 0;
    let settled = 0;
    for (const c of accountingCommissions) {
      const st = c.walletStage || (c.settlementStatus === 'settled' ? 'settled' : 'pending');
      if (st === 'pending') pending += c.netPayableAmount;
      else if (st === 'approved') approved += c.netPayableAmount;
      else if (st === 'released') released += c.netPayableAmount;
      else settled += c.netPayableAmount;
    }
    return { pending, approved, released, settled };
  }, [accountingCommissions]);

  const pendingCommissionIds = useMemo(
    () =>
      accountingCommissions
        .filter((c) => (c.walletStage || 'pending') === 'pending' && c.settlementStatus !== 'settled')
        .map((c) => c.id),
    [accountingCommissions]
  );

  const handleApproveAllPending = async () => {
    if (pendingCommissionIds.length === 0) return;
    setFeedback(null);
    setBusyAction('approve');
    try {
      const res = await approveCommissionRecords(pendingCommissionIds, 'Admin');
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Approved ${res.count} pending wallet commission record(s). Ready for monthly release.`
          : res.error || 'Failed to approve pending commissions.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleMonthlyRelease = async () => {
    setFeedback(null);
    setBusyAction('release');
    try {
      const res = await releaseMonthlyCommissions({ actor: 'Admin', issueTokens: true });
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Monthly release complete: ${res.releasedCount} commission(s) totaling ${formatInr(res.releasedNetTotal)} released (+${res.tokensIssued} non-expiring Tokens auto-issued).`
          : res.error || 'Monthly release failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!adjCustomerId || adjAmount <= 0 || !adjReason.trim()) {
      setFeedback({
        type: 'error',
        text: 'Select customer, positive amount, and mandatory adjustment reason.',
      });
      return;
    }
    setBusyAction('adj');
    try {
      const res = await recordCommissionAdjustment({
        customerId: adjCustomerId,
        adjustmentType: adjType,
        amount: adjAmount,
        walletStageTarget: adjStage,
        reason: adjReason.trim(),
        actor: 'Admin',
      });
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Recorded ${adjType.toUpperCase()} adjustment of ${formatInr(adjAmount)}.`
          : res.error || 'Failed to record adjustment.',
      });
      if (res.success) {
        setAdjAmount(0);
        setAdjReason('');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleAllocatePkg = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!pkgCustomerId) {
      setFeedback({ type: 'error', text: 'Select a customer for Package F/B/C allocation.' });
      return;
    }
    setBusyAction('pkg');
    try {
      const cust = customers.find((c) => c.id === pkgCustomerId);
      const res = await recordPackageAllocationForPackage({
        customerId: pkgCustomerId,
        packageType: pkgType,
        sourceType: pkgUpgradeDelta ? 'package_upgrade' : 'direct_c_package',
        upgradeFromCategory: pkgUpgradeDelta && cust ? cust.category : undefined,
        upgradeDeltaOnly: pkgUpgradeDelta,
        notes: pkgNotes.trim() || undefined,
        actor: 'Admin',
        autoMatchBinary: false,
      });
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Recorded Allocation ${res.allocation?.allocationNumber} (Pkg ${res.allocation?.packageType} · Base ${formatInr(res.allocation?.basePriceBeforeGst || 0)} · BV ${formatInr(res.allocation?.binaryBvCredit || 0)}).`
          : res.error || 'Package allocation failed.',
      });
      if (res.success) setPkgNotes('');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGpgNextMonth = async (mode: 'personal' | 'team') => {
    if (!gpgCustomerId) return;
    setFeedback(null);
    await getOrInitGpgState(gpgCustomerId, gpgMonthKey);
    const res = await requestGpgNextMonthSwitch(gpgCustomerId, mode, gpgMonthKey);
    setFeedback({
      type: res.success ? 'success' : 'error',
      text: res.success
        ? `Scheduled GPG switch to "${mode.toUpperCase()}" starting next month (current month & prior earnings protected from retroactive clawback).`
        : res.error || 'Failed to schedule GPG switch.',
    });
  };

  const handleGpgCreditVol = async () => {
    if (!gpgCustomerId || gpgAddVol <= 0) return;
    const res = await creditGpgQualificationVolume({
      customerId: gpgCustomerId,
      volumeInr: gpgAddVol,
      monthKey: gpgMonthKey,
      actor: 'Admin',
    });
    setFeedback({
      type: res.success ? 'success' : 'error',
      text: res.success
        ? `Credited ${formatInr(gpgAddVol)} GPG volume for ${gpgMonthKey}. Qualified: ${res.state?.isQualified ? 'YES' : 'NO'}.`
        : res.error || 'Failed to credit GPG volume.',
    });
  };

  const handleIssueTokens = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tknCustomerId || tknAmount <= 0) return;
    const res = await issueTokensToCustomer({
      customerId: tknCustomerId,
      tokens: tknAmount,
      reason: tknReason.trim() || 'Admin manual token grant',
      actor: 'Admin',
    });
    setFeedback({
      type: res.success ? 'success' : 'error',
      text: res.success
        ? `Issued ${tknAmount} non-expiring Tokens to ${res.wallet?.customerSerial}. Available: ${res.wallet?.availableTokens} TKN.`
        : res.error || 'Failed to issue tokens.',
    });
    if (res.success) setTknReason('');
  };

  const handleRedeemVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherCodeInput.trim()) return;
    const res = await redeemTokenVoucherAtCashCounter({
      voucherCodeOrId: voucherCodeInput.trim(),
      staffName: counterStaff.trim() || 'Cash Counter',
      counterReference: counterRef.trim() || undefined,
    });
    setFeedback({
      type: res.success ? 'success' : 'error',
      text: res.success
        ? `Voucher ${res.voucher?.voucherCode} redeemed at cash counter (${res.voucher?.tokensRequested} TKN = ${formatInr(res.voucher?.inrEquivalent || 0)}).`
        : res.error || 'Voucher redemption failed.',
    });
    if (res.success) {
      setVoucherCodeInput('');
      setCounterRef('');
    }
  };

  const handleInquiryStatus = async (inq: TradeInquiryRecord, status: TradeInquiryRecord['status']) => {
    const db = await clothingDb.getDb();
    const updated: TradeInquiryRecord = { ...inq, status };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('tradeInquiries', 'readwrite');
      tx.objectStore('tradeInquiries').put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await refreshAllData();
  };

  return (
    <div className="space-y-5 text-xs">
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. COMMISSION WALLET LIFECYCLE & MONTHLY RELEASE */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#d8d1c2] pb-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#143f2c]" />
            <div>
              <h4 className="text-sm font-bold text-[#143f2c]">
                Commission Wallets Lifecycle (Pending → Approved → Released → Settled)
              </h4>
              <p className="text-[11px] text-slate-500">
                Schedule: {businessRuleConfig.release.releaseFrequency} (Day {businessRuleConfig.release.monthlyReleaseDay}) · Auto-Token Grant:{' '}
                {businessRuleConfig.token.autoIssuePercentOfReleasedNet}% on release
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pendingCommissionIds.length === 0 || busyAction !== null}
              onClick={handleApproveAllPending}
              className="min-h-[38px] px-3.5 py-1.5 bg-[#c6a87b] hover:bg-[#143f2c] disabled:opacity-40 text-[#143f2c] hover:text-[#efebe0] font-bold rounded-xl cursor-pointer"
            >
              Approve Pending ({pendingCommissionIds.length})
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleMonthlyRelease}
              className="min-h-[38px] px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold rounded-xl cursor-pointer"
            >
              Run Monthly Commission Release
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
            <span className="text-[11px] text-amber-800 font-semibold">Pending Review</span>
            <div className="text-base font-bold font-mono text-amber-900 tabular-nums mt-0.5">
              {formatInr(walletSummary.pending)}
            </div>
          </div>
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
            <span className="text-[11px] text-blue-800 font-semibold">Approved (Queued)</span>
            <div className="text-base font-bold font-mono text-blue-900 tabular-nums mt-0.5">
              {formatInr(walletSummary.approved)}
            </div>
          </div>
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
            <span className="text-[11px] text-emerald-800 font-semibold">Released (Withdrawable)</span>
            <div className="text-base font-bold font-mono text-emerald-900 tabular-nums mt-0.5">
              {formatInr(walletSummary.released)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
            <span className="text-[11px] text-slate-600 font-semibold">Settled / Paid Out</span>
            <div className="text-base font-bold font-mono text-slate-900 tabular-nums mt-0.5">
              {formatInr(walletSummary.settled)}
            </div>
          </div>
        </div>

        {/* Adjustment Credit/Debit Form */}
        <form onSubmit={handleRecordAdjustment} className="p-3 bg-[#efebe0]/70 border border-[#d8d1c2] rounded-xl space-y-2.5">
          <div className="font-bold text-[#143f2c] flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#143f2c]" />
            <span>Audit Adjustment Entry (Credit / Debit + Mandatory Reason)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Member</label>
              <select
                value={adjCustomerId}
                onChange={(e) => setAdjCustomerId(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
              >
                <option value="">-- Select --</option>
                {customers
                  .filter((c) => !c.isArchived)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.serialNumber} · {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Type & Stage</label>
              <div className="flex gap-1">
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as 'credit' | 'debit')}
                  className="w-1/2 px-2 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
                >
                  <option value="credit">+ Credit</option>
                  <option value="debit">- Debit</option>
                </select>
                <select
                  value={adjStage}
                  onChange={(e) => setAdjStage(e.target.value as 'pending' | 'approved' | 'released')}
                  className="w-1/2 px-2 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
                >
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="released">Released</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Amount (₹)</label>
              <input
                type="number"
                min={1}
                step="0.01"
                value={adjAmount}
                onChange={(e) => setAdjAmount(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">Mandatory Reason *</label>
              <input
                type="text"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Order correction / bonus"
                className="w-full px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction !== null}
              className="min-h-[34px] px-3 py-1.5 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-lg cursor-pointer"
            >
              Post Adjustment
            </button>
          </div>
          {commissionAdjustments.length > 0 && (
            <div className="text-[11px] text-slate-600 pt-1">
              Latest Adjustment:{' '}
              <strong className="font-mono">
                {commissionAdjustments[0].customerSerial} ({commissionAdjustments[0].adjustmentType.toUpperCase()}{' '}
                {formatInr(commissionAdjustments[0].amount)})
              </strong>{' '}
              — {commissionAdjustments[0].reason}
            </div>
          )}
        </form>
      </div>

      {/* 2. PACKAGE F/B/C ALLOCATION & UPGRADE DELTA */}
      <form
        onSubmit={handleAllocatePkg}
        className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3"
      >
        <div className="flex items-center gap-2 font-bold text-[#143f2c]">
          <Package className="w-4 h-4 text-[#143f2c]" />
          <span>Package F / B / C Allocation & F/B → C Upgrade (Delta Billing)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Member *</label>
            <select
              value={pkgCustomerId}
              onChange={(e) => setPkgCustomerId(e.target.value)}
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white"
            >
              <option value="">-- Select Member --</option>
              {customers
                .filter((c) => !c.isArchived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name} (Current: Pkg {c.category})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Package</label>
            <select
              value={pkgType}
              onChange={(e) => setPkgType(e.target.value as CustomerCategory)}
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white"
            >
              <option value="C">Package C ({formatInr(businessRuleConfig.packages.C.priceBeforeGst)})</option>
              <option value="B">Package B ({formatInr(businessRuleConfig.packages.B.priceBeforeGst)})</option>
              <option value="F">Package F ({formatInr(businessRuleConfig.packages.F.priceBeforeGst)})</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={pkgNotes}
              onChange={(e) => setPkgNotes(e.target.value)}
              placeholder="e.g. Paid balance to upgrade to C"
              className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={pkgUpgradeDelta}
                onChange={(e) => setPkgUpgradeDelta(e.target.checked)}
              />
              <span>Upgrade Delta Only (Pay Difference)</span>
            </label>
            <button
              type="submit"
              disabled={busyAction !== null || !pkgCustomerId}
              className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-white font-bold rounded-xl cursor-pointer"
            >
              Record Allocation
            </button>
          </div>
        </div>
      </form>

      {/* 3. GPG MONTHLY & NON-EXPIRING TOKENS GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* GPG Monthly Control */}
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-[#143f2c]">
            <CalendarClock className="w-4 h-4 text-[#143f2c]" />
            <span>GPG Monthly Qualification & Next-Month Mode Switch</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={gpgCustomerId}
              onChange={(e) => setGpgCustomerId(e.target.value)}
              className="px-2.5 py-2 border border-[#d8d1c2] rounded-xl bg-white"
            >
              <option value="">-- Select Member --</option>
              {customers
                .filter((c) => !c.isArchived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name}
                  </option>
                ))}
            </select>
            <input
              type="month"
              value={gpgMonthKey}
              onChange={(e) => setGpgMonthKey(e.target.value)}
              className="px-2.5 py-2 border border-[#d8d1c2] rounded-xl font-mono"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min={100}
              value={gpgAddVol}
              onChange={(e) => setGpgAddVol(Number(e.target.value))}
              className="w-28 px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg font-mono"
            />
            <button
              type="button"
              disabled={!gpgCustomerId}
              onClick={handleGpgCreditVol}
              className="px-3 py-1.5 bg-[#c6a87b] text-[#143f2c] font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
            >
              Credit GPG Vol
            </button>
            <button
              type="button"
              disabled={!gpgCustomerId}
              onClick={() => handleGpgNextMonth('personal')}
              className="px-2.5 py-1.5 border border-[#d8d1c2] hover:bg-[#efebe0] text-[#143f2c] font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
            >
              Next Mo: Personal
            </button>
            <button
              type="button"
              disabled={!gpgCustomerId}
              onClick={() => handleGpgNextMonth('team')}
              className="px-2.5 py-1.5 border border-[#d8d1c2] hover:bg-[#efebe0] text-[#143f2c] font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
            >
              Next Mo: Team
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1.5">
            {gpgMonthlyStates.map((g) => (
              <div key={g.id} className="p-2 bg-[#efebe0]/60 rounded-lg border border-[#d8d1c2] flex justify-between">
                <span>
                  <strong className="font-mono text-[#143f2c]">{g.customerSerial}</strong> ({g.monthKey}) · Mode:{' '}
                  <strong>{g.activeMode}</strong>
                  {g.pendingNextMonthMode && ` → Next: ${g.pendingNextMonthMode}`}
                </span>
                <span className="font-mono">
                  Vol {formatInr(g.qualifiedVolumeInr)} · {g.isQualified ? 'Qualified' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Non-Expiring Tokens & Cash Counter Redemption */}
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-[#143f2c]">
            <Ticket className="w-4 h-4 text-amber-600" />
            <span>Non-Expiring Token Wallets & Cash Counter Voucher Redemption</span>
          </div>

          <form onSubmit={handleRedeemVoucher} className="flex flex-wrap gap-2 items-center p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl">
            <input
              type="text"
              value={voucherCodeInput}
              onChange={(e) => setVoucherCodeInput(e.target.value)}
              placeholder="Voucher Code (e.g. TKN-2026-0001)"
              className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-amber-300 rounded-lg bg-white font-mono"
            />
            <input
              type="text"
              value={counterStaff}
              onChange={(e) => setCounterStaff(e.target.value)}
              placeholder="Counter Staff"
              className="w-32 px-2.5 py-1.5 border border-amber-300 rounded-lg bg-white"
            />
            <button
              type="submit"
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg cursor-pointer"
            >
              Redeem at Counter
            </button>
          </form>

          <form onSubmit={handleIssueTokens} className="flex flex-wrap gap-2 items-center">
            <select
              value={tknCustomerId}
              onChange={(e) => setTknCustomerId(e.target.value)}
              className="flex-1 min-w-[140px] px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white"
            >
              <option value="">-- Issue Tokens to Member --</option>
              {customers
                .filter((c) => !c.isArchived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} · {c.name}
                  </option>
                ))}
            </select>
            <input
              type="number"
              min={1}
              value={tknAmount}
              onChange={(e) => setTknAmount(Number(e.target.value))}
              className="w-24 px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg font-mono"
            />
            <button
              type="submit"
              disabled={!tknCustomerId}
              className="px-3 py-1.5 bg-[#143f2c] text-white font-semibold rounded-lg disabled:opacity-40 cursor-pointer"
            >
              + Issue Tokens
            </button>
          </form>

          <div className="max-h-36 overflow-y-auto space-y-1">
            {tokenWallets.map((w) => (
              <div key={w.id} className="p-2 bg-slate-50 rounded-lg flex justify-between font-mono text-[11px]">
                <span>
                  {w.customerSerial} · {w.customerName} (Non-Expiring)
                </span>
                <span className="font-bold text-emerald-700">
                  Avail: {w.availableTokens} TKN (Redeemed: {w.totalRedeemedTokens})
                </span>
              </div>
            ))}
            {tokenVouchers.slice(0, 6).map((v) => (
              <div key={v.id} className="p-2 bg-white border border-[#d8d1c2] rounded-lg flex justify-between text-[11px]">
                <span className="font-mono font-bold text-[#143f2c]">{v.voucherCode}</span>
                <span>
                  {v.customerSerial} · {v.tokensRequested} TKN ({formatInr(v.inrEquivalent)}) ·{' '}
                  <strong className={v.status === 'redeemed' ? 'text-emerald-700' : 'text-amber-700'}>
                    {v.status}
                  </strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. STOREFRONT TRADE INQUIRIES INBOX */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#143f2c]">
          <MessageSquare className="w-4 h-4 text-[#143f2c]" />
          <span>Storefront Wholesale Trade Inquiries ({tradeInquiries.length})</span>
        </div>
        {tradeInquiries.length === 0 ? (
          <p className="text-slate-400">No trade inquiries submitted yet from the public Storefront News & Contact page.</p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {tradeInquiries.map((inq) => (
              <div key={inq.id} className="p-3 bg-[#efebe0]/50 border border-[#d8d1c2] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-[#143f2c]">
                    <span className="font-mono">{inq.inquiryNumber}</span> · {inq.businessName} ({inq.city})
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {inq.contactName} · {inq.phone} {inq.email && `· ${inq.email}`}
                  </div>
                  <div className="text-slate-700 mt-1">{inq.message}</div>
                </div>
                <select
                  value={inq.status}
                  onChange={(e) => handleInquiryStatus(inq, e.target.value as TradeInquiryRecord['status'])}
                  className="px-2.5 py-1.5 border border-[#d8d1c2] rounded-lg bg-white text-xs font-semibold"
                >
                  <option value="new">New</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
