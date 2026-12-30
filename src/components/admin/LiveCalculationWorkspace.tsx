/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Admin Live Calculation Batch & Reconciliation Workspace
 *
 * Two strict modes:
 *  1. Pre-PostgreSQL Calculation & Reconciliation Sandbox (uses authoritative elevaCalculationPipeline.ts,
 *     explicitly labelled [TEST SIMULATION], zero invented live rates, zero real money released!)
 *  2. Live PostgreSQL Batches (connects strictly to /api/admin/calculation-batches and shows an honest
 *     503 banner while DATABASE_URL is unconfigured).
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  APPROVED_LEVEL_RATES_BPS,
  APPROVED_TOTAL_LEVEL_RATE_BPS,
  CONFIGURATION_APPROVAL_STATUS,
  MAX_COMMISSION_LEVEL,
  OWNER_APPROVED,
  RANK_QUALIFICATION_RULES,
  REVIEW_ONLY_RANK_BENEFITS,
  calculateAuthoritativePackageSplit,
  formatInrFromPaise,
} from '../../utils/elevaAuthoritativeEngine';
import {
  DEFAULT_EDITED_L1_L6_CONFIG,
  DEFAULT_LOCKED_CALCULATION_CONFIG,
  approveCalculationBatchState,
  buildIndividualMemberStatement,
  createPrePgTestSimulationFixture,
  executeAuthoritativeCalculationBatch,
  recordActualPaymentState,
  rejectCalculationBatchState,
  validateMlmCalculationConfig,
  type CalculationRuleConfig,
  type IndividualMemberStatement,
  type PipelineBatchResult,
} from '../../utils/elevaCalculationPipeline';
import { IndividualIncomeStatementModal } from './IndividualIncomeStatementModal';
import { AuthoritativeCommandPanel } from './AuthoritativeCommandPanel';

interface CalculationBatchRow {
  id: string;
  batch_code: string;
  environment: string;
  month_key: string;
  engine_version: string;
  status: string;
  total_members: number;
  total_gross_paise: string | number;
  total_senior_override_paise: string | number;
  total_company_reserve_paise: string | number;
  total_tax_paise: string | number;
  total_net_payable_paise: string | number;
  blocked_reasons_jsonb?: string[];
  created_at: string;
}

export const LiveCalculationWorkspace: React.FC = () => {
  const [mode, setMode] = useState<'pre_pg_sandbox' | 'live_pg' | 'pg_controls'>('pg_controls');

  // --- Pre-PostgreSQL Authoritative Engine Sandbox State ---
  const fixture = useMemo(() => createPrePgTestSimulationFixture(), []);
  const [useLockedDefaults, setUseLockedDefaults] = useState(true);
  const activeConfig = useMemo<CalculationRuleConfig>(() => {
    if (useLockedDefaults) return DEFAULT_EDITED_L1_L6_CONFIG;
    // Explicit TEST-ONLY preview rates (L1–L6 = 5/10/8/7/6/6 = 42%) so Owner can inspect exact reconciliation math; NEVER used in production!
    return {
      configVersion: 'TEST-ONLY-L1-L6-42PCT-v1',
      effectiveFrom: '2026-12-01',
      approvedBy: 'TEST_PREVIEW_ONLY',
      ownerApproved: true, // Strictly sandbox simulation toggle ONLY — live default remains OWNER_APPROVED = false!
      levelRatesBps: APPROVED_LEVEL_RATES_BPS.map(({ level, rateBps }) => ({ level, rateBps })),
      levelRatesApproved: true,
      optionalL6Enabled: false,
      optionalL6RateBps: null,
      optionalL6Approved: false,
      tdsRateBps: 1000, // [TEST ONLY]
      tdsApproved: true,
      packageGstBps: { C: 0, B: 0, F: 0 },
      packageGstApproved: false,
      dubaiRateBps: null,
      dubaiApproved: false,
      packageFSplitApproved: false,
    };
  }, [useLockedDefaults]);

  const pkgReconciliation = useMemo(
    () => ({
      C: calculateAuthoritativePackageSplit({ packageCode: 'C' }),
      B: calculateAuthoritativePackageSplit({ packageCode: 'B' }),
      F: calculateAuthoritativePackageSplit({ packageCode: 'F' }),
    }),
    []
  );

  const [sandboxBatch, setSandboxBatch] = useState<PipelineBatchResult>(() =>
    executeAuthoritativeCalculationBatch({
      monthKey: fixture.monthKey,
      members: fixture.members,
      bvLedger: fixture.bvLedger,
      renewals: fixture.renewals,
      config: DEFAULT_LOCKED_CALCULATION_CONFIG,
      actorId: 'admin-pre-pg',
    })
  );
  const [sandboxNotice, setSandboxNotice] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [selectedStatement, setSelectedStatement] = useState<IndividualMemberStatement | null>(null);

  const runSandboxPreview = () => {
    const next = executeAuthoritativeCalculationBatch({
      monthKey: fixture.monthKey,
      members: fixture.members,
      bvLedger: fixture.bvLedger,
      renewals: fixture.renewals,
      config: activeConfig,
      actorId: 'admin-pre-pg',
    });
    setSandboxBatch(next);
    setSandboxNotice({
      type: next.status === 'BLOCKED_MISSING_CONFIG' ? 'info' : 'success',
      text:
        next.status === 'BLOCKED_MISSING_CONFIG'
          ? `Batch ${next.batchCode} is LOCKED (${CONFIGURATION_APPROVAL_STATUS}): Owner approval and approved TDS config are pending.`
          : `[TEST SIMULATION] Batch ${next.batchCode} (L1–L6 = 42%) computed with delta = ${formatInrFromPaise(next.reconciliation.unexplainedDifferencePaise)}. Pending Admin approval before wallet credit.`,
    });
  };

  useEffect(() => {
    runSandboxPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useLockedDefaults]);

  const handleSandboxApprove = () => {
    const res = approveCalculationBatchState(sandboxBatch, {
      actorId: 'admin-pre-pg',
      canApprove: true,
    });
    if (!res.ok) {
      setSandboxNotice({ type: 'error', text: res.error });
      return;
    }
    setSandboxBatch(res.batch);
    setSandboxNotice({
      type: 'success',
      text: `[TEST SIMULATION] Batch ${res.batch.batchCode} APPROVED and credited to Approved Wallet ledger. Still NOT marked Paid until payment is recorded.`,
    });
  };

  const handleSandboxReject = () => {
    const res = rejectCalculationBatchState(sandboxBatch, {
      actorId: 'admin-pre-pg',
      canApprove: true,
      reason: rejectReason || 'Manual pre-PG audit rejection',
    });
    if (!res.ok) {
      setSandboxNotice({ type: 'error', text: res.error });
      return;
    }
    setSandboxBatch(res.batch);
    setSandboxNotice({
      type: 'info',
      text: `[TEST SIMULATION] Batch ${res.batch.batchCode} REJECTED with audit reason.`,
    });
  };

  const handleSandboxPayMember = (accountId: string, amountPaise: number, userNumber: string) => {
    const res = recordActualPaymentState(sandboxBatch, {
      accountId,
      amountPaise,
      paymentMethod: 'TEST_BANK_TRANSFER',
      paymentReference: `TEST-PAY-${userNumber}-${Date.now().toString().slice(-5)}`,
      actorId: 'admin-pre-pg',
      canPay: true,
    });
    if (!res.ok) {
      setSandboxNotice({ type: 'error', text: res.error });
      return;
    }
    setSandboxBatch(res.batch);
    setSandboxNotice({
      type: 'success',
      text: `[TEST SIMULATION] Recorded payment ${res.payment.paymentReference} (${formatInrFromPaise(amountPaise)}) for ${userNumber}.`,
    });
  };

  const handleExportBatchJson = () => {
    const blob = new Blob([JSON.stringify(sandboxBatch, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sandboxBatch.batchCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportBatchCsv = () => {
    const header = [
      'UserNumber',
      'Name',
      'Package',
      'Rank',
      'GPG',
      'PersonalBV',
      'TeamBV',
      'GrossGenerated',
      'SeniorDeducted',
      'SeniorReceived',
      'CompanyPoolDeducted',
      'CompanyReserve',
      'TDS',
      'Pending',
      'Approved',
      'Wallet',
      'Paid',
    ];
    const rows = sandboxBatch.memberSnapshots.map((s) => [
      s.userNumber,
      `"${s.fullName}"`,
      s.packageCode,
      s.rankLabel,
      s.gpgQualified ? s.activeGpgType : 'INACTIVE',
      (s.personalBvPaise / 100).toFixed(2),
      (s.monthlyTeamBvPaise / 100).toFixed(2),
      (s.grossGeneratedPaise / 100).toFixed(2),
      (s.seniorOverrideDeductedPaise / 100).toFixed(2),
      (s.seniorOverrideReceivedPaise / 100).toFixed(2),
      (s.companyPoolDeductedPaise / 100).toFixed(2),
      (s.companyReservePaise / 100).toFixed(2),
      (s.tdsDeductedPaise / 100).toFixed(2),
      (s.pendingIncomePaise / 100).toFixed(2),
      (s.approvedIncomePaise / 100).toFixed(2),
      (s.walletBalancePaise / 100).toFixed(2),
      (s.paidAmountPaise / 100).toFixed(2),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sandboxBatch.batchCode}-members.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- Live PostgreSQL API State ---
  const [environment, setEnvironment] = useState<'production' | 'sandbox'>('sandbox');
  const [monthKey, setMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [batches, setBatches] = useState<CalculationBatchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'info' | 'success'; text: string } | null>(null);

  const loadBatches = async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/calculation-batches?environment=${encodeURIComponent(environment)}&monthKey=${encodeURIComponent(monthKey)}`,
        { credentials: 'include' }
      );
      const data = await res.json().catch(() => ({}));
      if (res.status === 503) {
        setBatches([]);
        setNotice({
          type: 'info',
          text: 'PostgreSQL backend is not configured yet (DATABASE_URL unset). Live payout batches remain disabled until you approve PostgreSQL setup.',
        });
        return;
      }
      if (!res.ok) {
        setNotice({ type: 'error', text: data?.error || 'Could not load calculation batches.' });
        return;
      }
      setBatches(Array.isArray(data.batches) ? data.batches : []);
    } catch {
      setNotice({ type: 'error', text: 'Network error while reaching backend calculation API.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'live_pg') loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, environment, monthKey]);

  const configValidation = validateMlmCalculationConfig(DEFAULT_LOCKED_CALCULATION_CONFIG);

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d8d1c2] bg-white p-4">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c]">
            Admin Calculation, Reconciliation &amp; Statement Workspace
          </h2>
          <p className="text-xs text-stone-600">
            Single authoritative engine (`elevaAuthoritativeEngine.ts` + `elevaCalculationPipeline.ts`). Never marks Pending income as Paid automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#efebe0] p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('pg_controls')}
            className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
              mode === 'pg_controls' ? 'bg-white text-[#143f2c] shadow-2xs' : 'text-[#26364A]'
            }`}
          >
            PG Controls &amp; Reconciliation
          </button>
          <button
            type="button"
            onClick={() => setMode('pre_pg_sandbox')}
            className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
              mode === 'pre_pg_sandbox' ? 'bg-white text-[#143f2c] shadow-2xs' : 'text-[#26364A]'
            }`}
          >
            Pre-PG Calculation Engine [TEST]
          </button>
          <button
            type="button"
            onClick={() => setMode('live_pg')}
            className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer ${
              mode === 'live_pg' ? 'bg-white text-[#143f2c] shadow-2xs' : 'text-[#26364A]'
            }`}
          >
            Live PostgreSQL Batches
          </button>
        </div>
      </div>

      {/* Missing Configuration Lock Banner (Always honest!) */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold uppercase tracking-wide">
            <Lock className="h-4 w-4" />
            Production Status: {configValidation.status} · {CONFIGURATION_APPROVAL_STATUS} ({configValidation.missingConfigs.length} Pending Items)
          </div>
          <span className="rounded border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-bold uppercase text-red-900">
            Owner Approved: {OWNER_APPROVED ? 'TRUE' : 'FALSE (NOT APPROVED)'}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {configValidation.missingConfigs.map((m) => (
            <div key={m.key} className="rounded-lg border border-amber-200 bg-white/80 p-2">
              <div className="font-semibold text-amber-900">{m.label}</div>
              <div className="mt-0.5 text-[11px] text-amber-800">{m.reason}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Owner-Approved L1–L5 (37%) Package Reconciliation Table */}
      <div className="rounded-xl border border-[#d8d1c2] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#143f2c]">
              Owner-Approved Package &amp; Level Reconciliation — Base: Full Package BV
            </h3>
            <p className="text-[11px] text-stone-600">
              Default L1–L5: {APPROVED_LEVEL_RATES_BPS.slice(0, 5).map((l) => `L${l.level} ${l.label}`).join(' · ')} = 37%. L6 (6%) disabled by default (Super Admin controlled; 43% when enabled). L7 &amp; L8 excluded.
            </p>
          </div>
          <span className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-900">
            REAL BANK PAYOUTS DISABLED — PENDING FINAL POOL / TDS APPROVAL
          </span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#d8d1c2] bg-[#efebe0] uppercase text-stone-600">
              <tr>
                <th className="px-3 py-2">Component</th>
                <th className="px-3 py-2 text-right">Package C (₹1,01,000)</th>
                <th className="px-3 py-2 text-right">Package B (₹35,000)</th>
                <th className="px-3 py-2 text-right">Package F (₹7,000)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              <tr>
                <td className="px-3 py-1.5 font-medium">Full Package Price / BV</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.basePricePaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.basePricePaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.basePricePaise)}</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5">Legacy Rapid Money Reference</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.legacyRapidMoneyReferencePaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.legacyRapidMoneyReferencePaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.legacyRapidMoneyReferencePaise)}</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5">Product Entitlement (separate from cash/token)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.productAllocationPaise)} (25%)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.productAllocationPaise)} (25%)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.productAllocationPaise)} (0%)</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5">Direct Income (Sponsor)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.directUplinePaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.directUplinePaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.directUplinePaise)}</td>
              </tr>
              {APPROVED_LEVEL_RATES_BPS.map((lvl, idx) => (
                <tr key={lvl.level} className="bg-[#faf8f3]/60">
                  <td className="px-3 py-1.5 text-stone-700">
                    L{lvl.level} ({lvl.label} of Full Package BV){lvl.level === 6 ? ' — Disabled by Default' : ''}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.levelBreakdownPaise[idx].amountPaise)}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.levelBreakdownPaise[idx].amountPaise)}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.levelBreakdownPaise[idx].amountPaise)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-3 py-1.5">Active L1–L5 Total (37%)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.levelPoolL1ToL5Paise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.levelPoolL1ToL5Paise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.levelPoolL1ToL5Paise)}</td>
              </tr>
              <tr className="font-semibold bg-emerald-50/50">
                <td className="px-3 py-1.5">Total Cash Commissions (Direct + L1–L5, Excl. Product Obligation)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.totalCashCommissionsPaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.totalCashCommissionsPaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.totalCashCommissionsPaise)}</td>
              </tr>
              <tr className="font-semibold bg-emerald-50/50">
                <td className="px-3 py-1.5">Remaining Cash Funding (Before Product Obligation)</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.remainingCashFundingPaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.remainingCashFundingPaise)}</td>
                <td className="px-3 py-1.5 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.remainingCashFundingPaise)}</td>
              </tr>
              <tr className="border-t border-stone-300 font-bold">
                <td className="px-3 py-2">Remaining Total Package Funding (After Product Obligation, Excl. Rapid)</td>
                <td className="px-3 py-2 text-right font-mono">{formatInrFromPaise(pkgReconciliation.C.remainingBeforeWholeTeamBonusPaise)}</td>
                <td className="px-3 py-2 text-right font-mono">{formatInrFromPaise(pkgReconciliation.B.remainingBeforeWholeTeamBonusPaise)}</td>
                <td className="px-3 py-2 text-right font-mono">{formatInrFromPaise(pkgReconciliation.F.remainingBeforeWholeTeamBonusPaise)}</td>
              </tr>
              <tr className="font-bold">
                <td className="px-3 py-2">Sensitivity (Incl. Legacy Rapid + Product Obligation, L1–L5)</td>
                <td className={`px-3 py-2 text-right font-mono ${pkgReconciliation.C.fundingDeltaWithLegacyRapidPaise < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {formatInrFromPaise(pkgReconciliation.C.fundingDeltaWithLegacyRapidPaise)}
                </td>
                <td className={`px-3 py-2 text-right font-mono ${pkgReconciliation.B.fundingDeltaWithLegacyRapidPaise < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {formatInrFromPaise(pkgReconciliation.B.fundingDeltaWithLegacyRapidPaise)}
                </td>
                <td className="px-3 py-2 text-right font-mono text-stone-700">
                  {formatInrFromPaise(pkgReconciliation.F.fundingDeltaWithLegacyRapidPaise)} (Upline Only)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Review-Only Retained Rank Structure Panel */}
      <div className="rounded-xl border border-slate-300 bg-slate-50 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold uppercase tracking-wide text-slate-800">
            Retained Rank Structure (Review Only — Never Auto-Added to L1–L6)
          </div>
          <span className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
            REVIEW ONLY — NOT AUTO-ADDED TO L1–L6
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {REVIEW_ONLY_RANK_BENEFITS.map((r) => (
            <div key={r.key} className="rounded-lg border border-slate-200 bg-white p-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">{r.label}</span>
                <span className="font-mono font-bold text-[#143f2c]">{r.displayRate}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-600">{r.notes}</div>
            </div>
          ))}
        </div>
        <div className="mt-2 text-[11px] text-slate-700">
          Qualification Reference: <strong>S. Senior</strong> = {RANK_QUALIFICATION_RULES.sSeniorDirectDukesRequired} direct Dukes ·{' '}
          <strong>Duke</strong> = {formatInrFromPaise(RANK_QUALIFICATION_RULES.dukeRolling3MonthBvPaise)} rolling 3-month BV ·{' '}
          <strong>Duke Team Business</strong> = {(RANK_QUALIFICATION_RULES.dukeTeamBusinessBonusBps / 100).toFixed(0)}% (review only).
        </div>
      </div>

      {mode === 'pg_controls' ? (
        <AuthoritativeCommandPanel />
      ) : mode === 'pre_pg_sandbox' ? (
        <>
          {/* Controls */}
          <div className="rounded-xl border border-[#d8d1c2] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setUseLockedDefaults(true)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    useLockedDefaults
                      ? 'border-[#143f2c] bg-[#143f2c] text-white'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  Strict Locked Config (PENDING_OWNER_APPROVAL)
                </button>
                <button
                  type="button"
                  onClick={() => setUseLockedDefaults(false)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    !useLockedDefaults
                      ? 'border-amber-700 bg-amber-700 text-white'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  [TEST ONLY] L1–L6 (42%) Walkthrough
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={runSandboxPreview}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#143f2c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0e2e20]"
                >
                  <Play className="h-3.5 w-3.5" />
                  Recompute Batch
                </button>
                <button
                  type="button"
                  onClick={handleExportBatchCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportBatchJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON
                </button>
              </div>
            </div>

            {sandboxNotice && (
              <div
                className={`mt-4 flex items-start gap-2 rounded-lg border p-3 text-xs ${
                  sandboxNotice.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-800'
                    : sandboxNotice.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {sandboxNotice.type === 'error' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                ) : sandboxNotice.type === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{sandboxNotice.text}</span>
              </div>
            )}

            {/* Reconciliation Proof Strip (Company Pool kept strictly separate from Company Reserve!) */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-7">
              <div className="rounded-lg border border-stone-200 bg-[#faf8f3] p-3">
                <div className="text-[10px] font-bold uppercase text-stone-500">Batch Status</div>
                <div className="mt-1 text-xs font-bold text-[#143f2c]">
                  {sandboxBatch.status.replace(/_/g, ' ')}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-[#faf8f3] p-3">
                <div className="text-[10px] font-bold uppercase text-stone-500">Total Generated</div>
                <div className="mt-1 text-xs font-bold">
                  {formatInrFromPaise(sandboxBatch.reconciliation.totalGeneratedIncomePaise)}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-[#faf8f3] p-3">
                <div className="text-[10px] font-bold uppercase text-stone-500">Members Net</div>
                <div className="mt-1 text-xs font-bold">
                  {formatInrFromPaise(sandboxBatch.reconciliation.memberAllocationsNetPaise)}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-[#faf8f3] p-3">
                <div className="text-[10px] font-bold uppercase text-stone-500">Senior S (2%)</div>
                <div className="mt-1 text-xs font-bold">
                  {formatInrFromPaise(sandboxBatch.reconciliation.seniorOverridesPaise)}
                </div>
              </div>
              <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3">
                <div className="text-[10px] font-bold uppercase text-indigo-700">Company Pool</div>
                <div className="mt-1 text-xs font-bold text-indigo-900">
                  {formatInrFromPaise(sandboxBatch.reconciliation.companyPoolPaise)}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-[#faf8f3] p-3">
                <div className="text-[10px] font-bold uppercase text-stone-500">Company Reserve</div>
                <div className="mt-1 text-xs font-bold">
                  {formatInrFromPaise(sandboxBatch.reconciliation.companyReservePaise)}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[10px] font-bold uppercase text-emerald-700">TDS / Delta</div>
                <div className="mt-1 text-xs font-bold text-emerald-900">
                  {formatInrFromPaise(sandboxBatch.reconciliation.tdsDeductionsPaise)} / Δ{' '}
                  {formatInrFromPaise(sandboxBatch.reconciliation.unexplainedDifferencePaise)}
                </div>
              </div>
            </div>

            {/* Admin Approval / Rejection Controls */}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={handleSandboxApprove}
                disabled={sandboxBatch.status !== 'PENDING_APPROVAL'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Approve Pending Batch → Wallet
              </button>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Rejection reason (min 5 chars)"
                className="w-60 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={handleSandboxReject}
                disabled={sandboxBatch.status === 'APPROVED' || sandboxBatch.status === 'PAID' || sandboxBatch.status === 'REJECTED'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-40"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject Batch
              </button>
              <span className="ml-auto text-[11px] font-semibold text-stone-500">
                Reconciled: {sandboxBatch.reconciliation.isReconciled ? 'YES (Δ = ₹0.00)' : 'NO'} · Duplicates:{' '}
                {sandboxBatch.reconciliation.duplicateIdempotencyKeys.length}
              </span>
            </div>
          </div>

          {/* Member-Wise Table */}
          <div className="overflow-hidden rounded-xl border border-[#d8d1c2] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#d8d1c2] bg-[#efebe0] uppercase text-stone-600">
                  <tr>
                    <th className="px-3 py-2.5">Member</th>
                    <th className="px-3 py-2.5">Pkg / Rank</th>
                    <th className="px-3 py-2.5">GPG</th>
                    <th className="px-3 py-2.5 text-right">Gross Gen</th>
                    <th className="px-3 py-2.5 text-right">Senior − / +</th>
                    <th className="px-3 py-2.5 text-right">Pool / Reserve</th>
                    <th className="px-3 py-2.5 text-right">TDS</th>
                    <th className="px-3 py-2.5 text-right">Wallet / Paid</th>
                    <th className="px-3 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {sandboxBatch.memberSnapshots.map((s) => {
                    const memberObj = fixture.members.find((m) => m.accountId === s.accountId)!;
                    return (
                      <tr key={s.accountId} className="hover:bg-[#faf8f3]">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#143f2c]">{s.userNumber}</div>
                          <div className="text-[11px] text-stone-500">{s.fullName}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          {s.packageCode} · {s.rankLabel}
                        </td>
                        <td className="px-3 py-2.5">
                          {s.gpgQualified ? (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                              {s.activeGpgType}
                            </span>
                          ) : (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                              Inactive
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium">
                          {formatInrFromPaise(s.grossGeneratedPaise)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="text-amber-800">−{formatInrFromPaise(s.seniorOverrideDeductedPaise)}</span>
                          {' / '}
                          <span className="text-emerald-700">+{formatInrFromPaise(s.seniorOverrideReceivedPaise)}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className="text-indigo-800">{formatInrFromPaise(s.companyPoolDeductedPaise)}</span>
                          {' / '}
                          <span>{formatInrFromPaise(s.companyReservePaise)}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right">{formatInrFromPaise(s.tdsDeductedPaise)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold">
                          {formatInrFromPaise(s.walletBalancePaise)} / {formatInrFromPaise(s.paidAmountPaise)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const st = buildIndividualMemberStatement({
                                  batch: sandboxBatch,
                                  member: memberObj,
                                  allMembers: fixture.members,
                                });
                                if (st) setSelectedStatement(st);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#143f2c]/30 bg-white px-2 py-1 text-[11px] font-semibold text-[#143f2c] hover:bg-[#efebe0]"
                            >
                              <Eye className="h-3 w-3" />
                              Statement
                            </button>
                            {s.walletBalancePaise > 0 && sandboxBatch.status === 'APPROVED' && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSandboxPayMember(s.accountId, s.walletBalancePaise, s.userNumber)
                                }
                                className="rounded bg-[#143f2c] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#0e2e20]"
                              >
                                Pay [TEST]
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ineligible Recipients Panel */}
          {sandboxBatch.ineligibleRecipients.length > 0 && (
            <div className="rounded-xl border border-stone-200 bg-white p-4 text-xs">
              <div className="font-bold uppercase tracking-wide text-stone-600">
                Ineligible Recipients &amp; Company Reserve Routing
              </div>
              <ul className="mt-2 space-y-1 text-stone-700">
                {sandboxBatch.ineligibleRecipients.map((r) => (
                  <li key={r.accountId}>
                    <span className="font-mono font-semibold">{r.userNumber}</span> — {r.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as 'production' | 'sandbox')}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
              >
                <option value="sandbox">Sandbox</option>
                <option value="production">Production</option>
              </select>
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={loadBatches}
              className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          {notice && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
          )}
          {batches.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 uppercase text-stone-500">
                    <th className="py-2 pr-4">Batch</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Gross</th>
                    <th className="py-2 pr-4">Net Payable</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id} className="border-b border-stone-100">
                      <td className="py-2 pr-4 font-mono font-semibold">{b.batch_code}</td>
                      <td className="py-2 pr-4 uppercase">{b.status}</td>
                      <td className="py-2 pr-4">{formatInrFromPaise(Number(b.total_gross_paise || 0))}</td>
                      <td className="py-2 pr-4 font-semibold">{formatInrFromPaise(Number(b.total_net_payable_paise || 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {selectedStatement && (
        <IndividualIncomeStatementModal
          statement={selectedStatement}
          batchCode={sandboxBatch.batchCode}
          isTestSimulation
          onClose={() => setSelectedStatement(null)}
        />
      )}
    </div>
  );
};
