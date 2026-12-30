/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { clothingDb } from '../../../db/indexedDb';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import type { BinaryMatchLogRecord, BinaryTreeNode, CustomerCategory } from '../../../types';
import {
  CONFIRMED_PACKAGE_SPECS,
  CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
  CONFIRMED_TEAM_GPG_TARGET_PAISE,
  DEFAULT_GPG_POLICY,
  PREMIUM_DIRECT_C_REQUIRED,
  PREMIUM_STARTING_BV_RATE_BPS,
  buildCustomerIncomeProfile,
  calculatePackagePurchaseSplit,
  calculatePremiumBvCommission,
  checkMatrixTreeIntegrity,
  evaluateMonthlyGpg,
  evaluatePremiumQualification,
  formatPaiseInr,
  resolveMatrixLevelAllocations,
  toPaise,
} from '../../../utils/elevaAuthoritativeEngine';
import {
  Calculator,
  UserCheck,
  Award,
  ShieldAlert,
  ShieldCheck,
  Search,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Archive,
  Lock,
  UserPlus,
  Users,
  Database,
  FlaskConical,
} from 'lucide-react';
import {
  MemberGrowthAndBatchPanel,
  type WorkspaceEnvironment,
} from './MemberGrowthAndBatchPanel';
import { AuthoritativeOperationsPanel } from './AuthoritativeOperationsPanel';
import { ApprovedPlanOperationsSuite } from './ApprovedPlanOperationsSuite';

interface ElevaIncomeAndGpgWorkspaceProps {
  initialCustomerId?: string | null;
}

type PanelTab = 'approved_plan' | 'authoritative_ops' | 'income_profile' | 'add_member' | 'batch_growth' | 'calculator' | 'gpg_premium' | 'integrity';

export const ElevaIncomeAndGpgWorkspace: React.FC<ElevaIncomeAndGpgWorkspaceProps> = ({
  initialCustomerId = null,
}) => {
  const {
    customers,
    matrixPlacements,
    matrixTrees,
    packageAllocations,
    accountingCommissions,
    accountingSettlements,
  } = useClothingWholesale();

  const [activeTab, setActiveTab] = useState<PanelTab>('approved_plan');
  const [environment, setEnvironment] = useState<WorkspaceEnvironment>('production');
  const [backendMode, setBackendMode] = useState<'postgres_live' | 'local_indexeddb'>('local_indexeddb');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(initialCustomerId || '');
  const [customerSearch, setCustomerSearch] = useState<string>('');
  const [monthKey, setMonthKey] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedTreeId, setSelectedTreeId] = useState<string>('main');

  // Calculator state
  const [calcPackage, setCalcPackage] = useState<CustomerCategory>('C');
  const [calcBuyerId, setCalcBuyerId] = useState<string>('');
  const [calcEligibleBvInr, setCalcEligibleBvInr] = useState<number>(10000);
  const [calcLevelSharesInr, setCalcLevelSharesInr] = useState<number[]>([2500, 1500, 1000, 500]);

  // Read-only legacy Binary archive counts
  const [legacyBinaryNodes, setLegacyBinaryNodes] = useState<BinaryTreeNode[]>([]);
  const [legacyBinaryLogs, setLegacyBinaryLogs] = useState<BinaryMatchLogRecord[]>([]);
  const [loadingArchive, setLoadingArchive] = useState(false);

  // Detect live PostgreSQL backend honestly
  useEffect(() => {
    let active = true;
    fetch('/api/health', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const connected = Boolean(data.database?.configured && data.database?.status === 'ok');
        setBackendMode(connected ? 'postgres_live' : 'local_indexeddb');
      })
      .catch(() => {
        if (active) setBackendMode('local_indexeddb');
      });
    return () => {
      active = false;
    };
  }, []);

  const openCustomerProfile = useCallback((customerId: string) => {
    if (!customerId) return;
    setSelectedCustomerId(customerId);
    setActiveTab('income_profile');
  }, []);

  useEffect(() => {
    if (initialCustomerId) {
      setSelectedCustomerId(initialCustomerId);
      setActiveTab('income_profile');
    }
  }, [initialCustomerId]);

  useEffect(() => {
    if (!selectedCustomerId && customers.length > 0) {
      setSelectedCustomerId(customers[0].id);
    }
    if (!calcBuyerId && customers.length > 0) {
      setCalcBuyerId(customers[0].id);
    }
  }, [customers, selectedCustomerId, calcBuyerId]);

  const loadLegacyBinaryArchive = useCallback(async () => {
    setLoadingArchive(true);
    try {
      const [bNodes, bLogs] = await Promise.all([
        clothingDb.getAllBinaryNodes(),
        clothingDb.getAllBinaryMatchLogs(),
      ]);
      setLegacyBinaryNodes(bNodes);
      setLegacyBinaryLogs(bLogs);
    } finally {
      setLoadingArchive(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'integrity') {
      void loadLegacyBinaryArchive();
    }
  }, [activeTab, loadLegacyBinaryArchive]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        (c.serialNumber || '').toLowerCase().includes(q) ||
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.businessName || '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const incomeProfile = useMemo(() => {
    if (!selectedCustomerId) return null;
    return buildCustomerIncomeProfile({
      customerId: selectedCustomerId,
      monthKey,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      customers,
      placements: matrixPlacements,
      allocations: packageAllocations,
      commissions: accountingCommissions,
      settlements: accountingSettlements,
      treeId: selectedTreeId,
    });
  }, [
    selectedCustomerId,
    monthKey,
    dateFrom,
    dateTo,
    customers,
    matrixPlacements,
    packageAllocations,
    accountingCommissions,
    accountingSettlements,
    selectedTreeId,
  ]);

  // Monthly GPG & Premium monitor across all non-archived customers
  const gpgPremiumRows = useMemo(() => {
    const txList = packageAllocations.map((a) => ({
      id: a.id,
      customerId: a.customerId,
      customerSerial: a.customerSerial,
      customerName: a.customerName,
      monthKey: (a.createdAt || '').slice(0, 7),
      qualifyingGpgPaise: toPaise(a.basePriceBeforeGst),
      isValidPaid: true,
      isRefundedOrCancelled: false,
    }));

    return customers
      .filter((c) => !c.isArchived)
      .map((c) => {
        const directPartnerIds = new Set(
          customers.filter((d) => d.sponsorCustomerId === c.id && d.id !== c.id).map((d) => d.id)
        );
        const teamMemberIds = new Set<string>(directPartnerIds);
        const queue = [...directPartnerIds];
        while (queue.length > 0) {
          const id = queue.shift()!;
          for (const d of customers) {
            if (d.sponsorCustomerId === id && d.id !== c.id && !teamMemberIds.has(d.id)) {
              teamMemberIds.add(d.id);
              queue.push(d.id);
            }
          }
        }
        const gpg = evaluateMonthlyGpg({
          customerId: c.id,
          monthKey,
          directPartnerIds,
          teamMemberIds,
          transactions: txList,
        });
        const premium = evaluatePremiumQualification({
          customer: c,
          allCustomers: customers,
          allocations: packageAllocations,
        });
        return { customer: c, gpg, premium };
      });
  }, [customers, packageAllocations, monthKey]);

  // Live Calculator computations (real package rules + real Matrix tree + real GPG status)
  const calcSplit = useMemo(() => calculatePackagePurchaseSplit({ packageCode: calcPackage }), [calcPackage]);

  const calcGpgQualifiedMap = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const row of gpgPremiumRows) {
      m.set(row.customer.id, row.gpg.isQualified);
    }
    return m;
  }, [gpgPremiumRows]);

  const calcBuyerRow = useMemo(
    () => gpgPremiumRows.find((r) => r.customer.id === calcBuyerId) || null,
    [gpgPremiumRows, calcBuyerId]
  );

  const calcPremiumBv = useMemo(() => {
    return calculatePremiumBvCommission({
      eligibleBvPaise: toPaise(calcEligibleBvInr),
      rateBps: PREMIUM_STARTING_BV_RATE_BPS,
      isPremium: Boolean(calcBuyerRow?.premium.isPremium),
      isMonthlyGpgQualified: Boolean(calcBuyerRow?.gpg.isQualified),
      tdsRateBps: 0, // Pending TDS confirmation (10% vs 11.11%)
    });
  }, [calcEligibleBvInr, calcBuyerRow]);

  const calcMatrixAllocations = useMemo(() => {
    if (!calcBuyerId) return [];
    return resolveMatrixLevelAllocations({
      sourceCustomerId: calcBuyerId,
      treeId: selectedTreeId,
      levelSharesPaise: calcLevelSharesInr.map((inr, idx) => ({
        level: idx + 1,
        sharePaise: toPaise(inr),
      })),
      placements: matrixPlacements,
      customers,
      gpgQualifiedByCustomerId: calcGpgQualifiedMap,
    });
  }, [calcBuyerId, selectedTreeId, calcLevelSharesInr, matrixPlacements, customers, calcGpgQualifiedMap]);

  // Matrix Integrity Checker across all trees
  const integrityReports = useMemo(() => {
    return matrixTrees.map((tree) =>
      checkMatrixTreeIntegrity({
        tree,
        placements: matrixPlacements,
        customers,
      })
    );
  }, [matrixTrees, matrixPlacements, customers]);

  const legacyBinaryCommissions = useMemo(
    () => accountingCommissions.filter((c) => c.commissionSourceTag === 'binary_matching'),
    [accountingCommissions]
  );

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#143f2c]">
            Income Profile, Calculator, Monthly GPG & Matrix Integrity
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Matrix Plan is the sole active network plan. All calculations use exact integer paise (₹0.01). Unapproved rules remain locked pending management confirmation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#efebe0] p-1 rounded-xl border border-[#d8d1c2]">
            <button
              type="button"
              onClick={() => setEnvironment('production')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[10px] cursor-pointer ${
                environment === 'production' ? 'bg-[#143f2c] text-[#efebe0]' : 'text-[#143f2c]'
              }`}
            >
              PRODUCTION
            </button>
            <button
              type="button"
              onClick={() => setEnvironment('sandbox')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[10px] flex items-center gap-1 cursor-pointer ${
                environment === 'sandbox' ? 'bg-amber-400 text-amber-950' : 'text-amber-900'
              }`}
            >
              <FlaskConical className="w-3 h-3" />
              SANDBOX
            </button>
          </div>
          <span
            className={`px-2.5 py-1.5 rounded-xl border text-[10px] font-bold flex items-center gap-1 ${
              backendMode === 'postgres_live'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            <Database className="w-3 h-3" />
            {backendMode === 'postgres_live' ? 'PostgreSQL Live' : 'Local DB (PG Unset)'}
          </span>
          <div className="flex items-center gap-1.5 bg-[#efebe0] px-2.5 py-1.5 rounded-xl border border-[#d8d1c2]">
            <span className="text-[11px] font-semibold text-[#143f2c]">Month:</span>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="bg-transparent font-mono font-bold text-[#143f2c] focus:outline-none"
            />
          </div>
          <select
            value={selectedTreeId}
            onChange={(e) => setSelectedTreeId(e.target.value)}
            className="px-3 py-1.5 bg-[#efebe0] border border-[#d8d1c2] rounded-xl font-semibold text-[#143f2c]"
          >
            {matrixTrees.map((t) => (
              <option key={t.id} value={t.id}>
                Tree: {t.treeName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {environment === 'sandbox' && (
        <div className="bg-amber-100 border-2 border-amber-400 rounded-2xl p-3 text-[11px] text-amber-950 flex items-center gap-2 font-semibold">
          <FlaskConical className="w-4 h-4 shrink-0" />
          SANDBOX MODE ACTIVE — Strictly isolated from real Production members, package limits, stock, and financial ledgers.
        </div>
      )}

      {/* Pending Management & Funding Approvals Banner */}
      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 text-[11px] text-amber-950 flex items-start gap-2.5">
        <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-bold">Pending Funding, Tax &amp; Policy Approvals (Live Payout Gated)</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-amber-900">
            <span>• <strong>Package C 1% WTBV</strong> shortfall (<strong>₹340.00</strong>/unit): BLOCKED</span>
            <span>• <strong>Whole Team BV Bonus</strong> Option A funding source: PENDING</span>
            <span>• <strong>Duke Extra (1%)</strong> eligibility &amp; funding: DISABLED</span>
            <span>• <strong>Package F GST</strong> rate: CONFIGURABLE / PENDING</span>
            <span>• <strong>Demo TDS (10% / 0% Rebate)</strong>: Confirm with tax advisor</span>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-[#d8d1c2] rounded-2xl">
        {[
          { id: 'approved_plan' as PanelTab, label: 'Approved 4×4 Plan & Reconciliation', icon: ShieldCheck },
          { id: 'authoritative_ops' as PanelTab, label: 'Monthly Ops & Senior 2%', icon: Award },
          { id: 'income_profile' as PanelTab, label: 'Customer Income Profile (28 Fields)', icon: UserCheck },
          { id: 'add_member' as PanelTab, label: 'Add Member & Purchase', icon: UserPlus },
          { id: 'batch_growth' as PanelTab, label: 'Batch Growth (100→500)', icon: Users },
          { id: 'calculator' as PanelTab, label: 'Automatic Calculator', icon: Calculator },
          { id: 'gpg_premium' as PanelTab, label: 'Legacy GPG & Premium', icon: Award },
          { id: 'integrity' as PanelTab, label: 'Matrix Integrity & Binary Archive', icon: ShieldAlert },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                active ? 'bg-[#143f2c] text-[#efebe0]' : 'text-[#143f2c] hover:bg-[#efebe0]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'approved_plan' && <ApprovedPlanOperationsSuite />}

      {activeTab === 'authoritative_ops' && (
        <AuthoritativeOperationsPanel
          environment={environment}
          backendMode={backendMode}
          monthKey={monthKey}
        />
      )}

      {activeTab === 'add_member' && (
        <MemberGrowthAndBatchPanel
          mode="single"
          environment={environment}
          backendMode={backendMode}
          selectedTreeId={selectedTreeId}
          monthKey={monthKey}
          onSelectCustomerProfile={openCustomerProfile}
        />
      )}

      {activeTab === 'batch_growth' && (
        <MemberGrowthAndBatchPanel
          mode="batch"
          environment={environment}
          backendMode={backendMode}
          selectedTreeId={selectedTreeId}
          monthKey={monthKey}
          onSelectCustomerProfile={openCustomerProfile}
        />
      )}

      {/* =================================================================== */}
      {/* TAB 1: CUSTOMER INCOME PROFILE (ALL 28 FIELDS)                       */}
      {/* =================================================================== */}
      {activeTab === 'income_profile' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block font-semibold text-[#143f2c] mb-1">Search & Select Customer ID</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Filter by serial, name, phone..."
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                  />
                </div>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-semibold"
                >
                  <option value="">-- Select Member --</option>
                  {filteredCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.serialNumber} · {c.name} (Pkg {c.category})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Date From</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#143f2c] mb-1">Date To</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
              />
            </div>
          </div>

          {!incomeProfile ? (
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-8 text-center text-slate-500">
              Select a customer record above to inspect their complete 28-field income & qualification profile.
            </div>
          ) : (
            <>
              {/* Identity, Sponsor vs Matrix Parent & Qualification */}
              <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#d8d1c2]">
                  <div>
                    <h3 className="text-base font-bold text-[#143f2c]">
                      {incomeProfile.customerSerial} · {incomeProfile.customerName}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Original Package: <strong>{incomeProfile.originalPackage}</strong> · Current Status:{' '}
                      <strong>{incomeProfile.currentStatus}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-lg font-bold uppercase text-[10px] ${
                        incomeProfile.isPremium ? 'bg-[#c6a87b] text-[#143f2c]' : 'bg-[#efebe0] text-slate-700'
                      }`}
                    >
                      {incomeProfile.isPremium ? 'PREMIUM' : `PKG ${incomeProfile.originalPackage}`}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-bold uppercase text-[10px] ${
                        incomeProfile.gpgEvaluation.isQualified
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-rose-100 text-rose-900'
                      }`}
                    >
                      GPG: {incomeProfile.gpgEvaluation.statusLabel}
                    </span>
                  </div>
                </div>

                {/* Structural & Qualification Fields */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    ['Sponsor (Direct Referral)', incomeProfile.sponsorSerial ? `${incomeProfile.sponsorSerial} (${incomeProfile.sponsorName})` : 'None / Root'],
                    ['Matrix Placement Parent', incomeProfile.matrixParentSerial ? `${incomeProfile.matrixParentSerial} (${incomeProfile.matrixParentName})` : 'TREE HEAD'],
                    ['Matrix Level / Branch / Slot', incomeProfile.matrixLevel !== null ? `L${incomeProfile.matrixLevel} · ${incomeProfile.matrixBranchPath} · #${incomeProfile.matrixPositionIndex || 1}` : 'Not Placed'],
                    ['Direct Referrals', String(incomeProfile.directReferralCount)],
                    ['Total Team Members', String(incomeProfile.totalTeamMemberCount)],
                    ['Qualifying Direct C', `${incomeProfile.qualifyingCCount} / ${PREMIUM_DIRECT_C_REQUIRED}`],
                    [`Team GPG (${monthKey})`, `${formatPaiseInr(incomeProfile.gpgEvaluation.teamGpgPaise)} / ${formatPaiseInr(CONFIRMED_TEAM_GPG_TARGET_PAISE)}`],
                    [`Personal GPG (${monthKey})`, `${formatPaiseInr(incomeProfile.gpgEvaluation.personalGpgPaise)} / ${formatPaiseInr(CONFIRMED_PERSONAL_GPG_TARGET_PAISE)}`],
                  ].map(([label, val]) => (
                    <div key={label} className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                      <div className="text-[10px] text-slate-500 font-semibold">{label}</div>
                      <div className="font-mono font-bold text-[#143f2c] mt-0.5 truncate" title={val}>{val}</div>
                    </div>
                  ))}
                </div>

                {/* Income Breakdown Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                  {[
                    ['Matrix Income', incomeProfile.matrixIncomePaise],
                    ['Direct Upline (Sponsor)', incomeProfile.directUplineIncomePaise],
                    ['Direct Partner', incomeProfile.directPartnerIncomePaise],
                    ['Rapid Money (Buyer)', incomeProfile.rapidMoneyIncomePaise],
                    ['Team Income / GPG', incomeProfile.teamIncomePaise],
                    ['Personal Income', incomeProfile.personalIncomePaise],
                    ['Dubai-Side (PENDING)', incomeProfile.dubaiSideIncomePaise],
                    ['Absent-Level Received', incomeProfile.absentLevelReceivedPaise],
                    ['Absent-Level Missed', incomeProfile.absentLevelMissedPaise],
                    ['Legacy Binary (Read-Only)', incomeProfile.legacyBinaryIncomePaise],
                    ['Gross Total', incomeProfile.grossIncomePaise],
                    ['Deductions / TDS', incomeProfile.deductionsPaise],
                  ].map(([label, amt]) => (
                    <div key={String(label)} className="p-2.5 bg-white border border-[#d8d1c2] rounded-xl">
                      <div className="text-[10px] text-slate-500">{label}</div>
                      <div className="font-mono font-bold text-[#143f2c] mt-0.5">{formatPaiseInr(Number(amt))}</div>
                    </div>
                  ))}
                </div>

                {/* Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#d8d1c2]">
                  <div className="p-3 bg-[#143f2c] text-[#efebe0] rounded-xl">
                    <div className="text-[10px] text-[#c6a87b] font-semibold">NET INCOME</div>
                    <div className="text-base font-bold font-mono">{formatPaiseInr(incomeProfile.netIncomePaise)}</div>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                    <div className="text-[10px] text-emerald-800 font-semibold">PAID / SETTLED</div>
                    <div className="text-base font-bold font-mono text-emerald-900">{formatPaiseInr(incomeProfile.paidIncomePaise)}</div>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <div className="text-[10px] text-amber-800 font-semibold">PENDING</div>
                    <div className="text-base font-bold font-mono text-amber-900">{formatPaiseInr(incomeProfile.pendingIncomePaise)}</div>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                    <div className="text-[10px] text-rose-800 font-semibold">BLOCKED (EXCL. PAYOUT)</div>
                    <div className="text-base font-bold font-mono text-rose-900">{formatPaiseInr(incomeProfile.blockedIncomePaise)}</div>
                  </div>
                </div>

                {incomeProfile.blockedReasons.length > 0 && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[11px] text-rose-900">
                    <strong>Blocked Reason(s):</strong> {incomeProfile.blockedReasons.join(' | ')}
                  </div>
                )}

                <div className="text-[11px] text-slate-600 bg-[#efebe0]/60 p-3 rounded-xl border border-[#d8d1c2]">
                  <strong>Monthly GPG Reason:</strong> {incomeProfile.gpgEvaluation.reason}
                  <br />
                  <strong>Premium Reason:</strong> {incomeProfile.premiumEvaluation.explanation}
                </div>
              </div>

              {/* Drill-down Transaction Table */}
              <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
                <h4 className="font-bold text-[#143f2c]">
                  Transaction-Level Income Ledger ({incomeProfile.transactions.length})
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                        <th className="p-2">Date</th>
                        <th className="p-2">Type</th>
                        <th className="p-2">Source Member</th>
                        <th className="p-2">Reallocation / Reason</th>
                        <th className="p-2 text-right">Gross</th>
                        <th className="p-2 text-right">TDS</th>
                        <th className="p-2 text-right">Net</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {incomeProfile.transactions.map((c) => (
                        <tr key={c.id} className="border-b border-slate-100">
                          <td className="p-2 font-mono">{(c.createdAt || '').slice(0, 10)}</td>
                          <td className="p-2 font-semibold uppercase">{c.commissionSourceTag || c.commissionType}</td>
                          <td className="p-2 font-mono">
                            <button
                              type="button"
                              onClick={() => openCustomerProfile(c.sourceCustomerId)}
                              className="text-[#143f2c] underline font-bold cursor-pointer"
                            >
                              {c.sourceCustomerSerial}
                            </button>
                          </td>
                          <td className="p-2 text-slate-600">{c.passedUpReason || (c.matrixLevel ? `Matrix L${c.matrixLevel}` : '—')}</td>
                          <td className="p-2 text-right font-mono">{formatPaiseInr(toPaise(c.grossAmount))}</td>
                          <td className="p-2 text-right font-mono text-rose-700">{formatPaiseInr(toPaise(c.govDeductionAmount))}</td>
                          <td className="p-2 text-right font-mono font-bold">{formatPaiseInr(toPaise(c.netPayableAmount))}</td>
                          <td className="p-2 uppercase font-bold text-[10px]">{c.settlementStatus}</td>
                        </tr>
                      ))}
                      {incomeProfile.transactions.length === 0 && (
                        <tr>
                          <td colSpan={8} className="p-4 text-center text-slate-400">
                            No income transactions found in this date range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: AUTOMATIC INTEGRATED CALCULATOR                              */}
      {/* =================================================================== */}
      {activeTab === 'calculator' && (
        <div className="space-y-4">
          {/* Package Split Preview */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#143f2c]">Package Allocation Split (Integer Paise)</h3>
              <div className="flex gap-1.5">
                {(['B', 'C', 'F'] as CustomerCategory[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setCalcPackage(code)}
                    className={`px-3.5 py-1.5 rounded-xl font-bold cursor-pointer ${
                      calcPackage === code ? 'bg-[#143f2c] text-[#efebe0]' : 'bg-[#efebe0] text-[#143f2c]'
                    }`}
                  >
                    Package {code}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ['Base Price (Excl. GST)', formatPaiseInr(calcSplit.basePricePaise)],
                [`GST (${(calcSplit.gstPercentBps / 100).toFixed(2)}% · PENDING)`, formatPaiseInr(calcSplit.gstAmountPaise)],
                ['Gross Invoice Total', formatPaiseInr(calcSplit.grossInvoiceTotalPaise)],
                ['Product / Stock (25% / F=0%)', formatPaiseInr(calcSplit.productAllocationPaise)],
                ['Rebate (Buyer)', `${formatPaiseInr(calcSplit.rapidMoneyPaise)} (${calcSplit.rapidMoneyRecipient})`],
                ['Direct Income (Sponsor)', `${formatPaiseInr(calcSplit.directUplinePaise)} (${calcSplit.directUplineRecipient})`],
                ['Remaining / Hold (before WTBV)', formatPaiseInr(calcSplit.unallocatedHoldPaise)],
                ['Funding Check (incl. 1% WTBV)', `${calcSplit.fundingStatus} (${formatPaiseInr(calcSplit.fundingDeltaPaise)})`],
              ].map(([k, v]) => (
                <div key={k} className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                  <div className="text-[10px] text-slate-500 font-semibold">{k}</div>
                  <div className="font-mono font-bold text-[#143f2c] mt-0.5">{v}</div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-600">{CONFIRMED_PACKAGE_SPECS[calcPackage].notes}</p>
            {calcSplit.warnings.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-0.5">
                {calcSplit.warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}
          </div>

          {/* Real Matrix Absent / GPG-Ineligible Reallocation & Premium 5% BV Simulator */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-[#143f2c]">
              Live Matrix Level Reallocation & Premium 5% BV Preview (Reads Real Data)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Purchasing Member</label>
                <select
                  value={calcBuyerId}
                  onChange={(e) => setCalcBuyerId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.serialNumber} · {c.name} (Pkg {c.category})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Eligible BV (INR) for 5% Premium</label>
                <input
                  type="number"
                  min={0}
                  value={calcEligibleBvInr}
                  onChange={(e) => setCalcEligibleBvInr(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#143f2c] mb-1">Matrix Shares L1–L4 (INR)</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {calcLevelSharesInr.map((val, idx) => (
                    <input
                      key={idx}
                      type="number"
                      min={0}
                      value={val}
                      onChange={(e) =>
                        setCalcLevelSharesInr((prev) => prev.map((v, i) => (i === idx ? Number(e.target.value) : v)))
                      }
                      className="w-full px-2 py-2 bg-slate-50 border border-[#d8d1c2] rounded-xl font-mono text-[11px]"
                      title={`Level ${idx + 1}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {calcBuyerRow && (
              <div className="p-3 bg-[#efebe0]/70 border border-[#d8d1c2] rounded-xl text-[11px] flex flex-wrap justify-between gap-2">
                <span>
                  Buyer Status: <strong>{calcBuyerRow.premium.isPremium ? 'PREMIUM' : `PKG ${calcBuyerRow.customer.category}`}</strong> · Monthly GPG:{' '}
                  <strong>{calcBuyerRow.gpg.statusLabel}</strong>
                </span>
                <span>
                  5% BV Preview (GPG adds 0%):{' '}
                  <strong className="font-mono text-[#143f2c]">{formatPaiseInr(calcPremiumBv.grossCommissionPaise)}</strong> ({calcPremiumBv.status})
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                    <th className="p-2">Level</th>
                    <th className="p-2">Presence</th>
                    <th className="p-2">Original Occupant</th>
                    <th className="p-2 text-right">Share</th>
                    <th className="p-2">Actual Recipient</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {calcMatrixAllocations.map((row) => (
                    <tr key={row.level} className="border-b border-slate-100">
                      <td className="p-2 font-mono font-bold">L{row.level}</td>
                      <td className="p-2 font-bold">{row.presence}</td>
                      <td className="p-2 font-mono">
                        {row.originalMemberId ? (
                          <button type="button" onClick={() => openCustomerProfile(row.originalMemberId!)} className="underline text-[#143f2c] cursor-pointer">
                            {row.originalMemberSerial}
                          </button>
                        ) : (
                          'ABSENT'
                        )}
                      </td>
                      <td className="p-2 text-right font-mono">{formatPaiseInr(row.originalSharePaise)}</td>
                      <td className="p-2 font-mono font-bold text-[#143f2c]">
                        {row.actualRecipientId ? (
                          <button type="button" onClick={() => openCustomerProfile(row.actualRecipientId!)} className="underline text-[#143f2c] cursor-pointer">
                            {row.actualRecipientSerial}
                          </button>
                        ) : (
                          'HOLD'
                        )}
                      </td>
                      <td className="p-2 text-[10px] font-bold">{row.status}</td>
                      <td className="p-2 text-slate-600">{row.explanationText}</td>
                    </tr>
                  ))}
                  {calcMatrixAllocations.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-4 text-center text-slate-400">
                        Select a member placed in the selected Matrix tree to preview level reallocation.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="text-[11px] text-slate-500">
              <strong>Policy Note:</strong> {DEFAULT_GPG_POLICY.levelAdjustment5221.note}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: MONTHLY GPG & PREMIUM MONITOR                                 */}
      {/* =================================================================== */}
      {activeTab === 'gpg_premium' && (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#143f2c]">
              Monthly GPG (Team ₹4,500 OR Personal ₹2,500) &amp; Pre-Marg (4 Direct) — {monthKey}
            </h3>
            <span className="text-[11px] text-slate-500">{gpgPremiumRows.length} active customer(s)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                  <th className="p-2">Member</th>
                  <th className="p-2">Orig Pkg</th>
                  <th className="p-2">Premium</th>
                  <th className="p-2 text-right">Direct C</th>
                  <th className="p-2 text-right">Team GPG</th>
                  <th className="p-2 text-right">Personal GPG</th>
                  <th className="p-2">GPG Status</th>
                  <th className="p-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {gpgPremiumRows.map(({ customer, gpg, premium }) => (
                  <tr key={customer.id} className="border-b border-slate-100">
                    <td className="p-2 font-mono">
                      <button
                        type="button"
                        onClick={() => openCustomerProfile(customer.id)}
                        className="text-left underline font-bold text-[#143f2c] cursor-pointer"
                      >
                        {customer.serialNumber}
                      </button>{' '}
                      · {customer.name}
                    </td>
                    <td className="p-2 font-mono">{premium.originalPackage}</td>
                    <td className="p-2">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          premium.isPremium ? 'bg-[#c6a87b] text-[#143f2c]' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {premium.isPremium ? 'PREMIUM' : 'STANDARD'}
                      </span>
                    </td>
                    <td className="p-2 text-right font-mono">{premium.verifiedDirectCCount} / 4</td>
                    <td className="p-2 text-right font-mono">{formatPaiseInr(gpg.teamGpgPaise)}</td>
                    <td className="p-2 text-right font-mono">{formatPaiseInr(gpg.personalGpgPaise)}</td>
                    <td className="p-2">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          gpg.isQualified ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                        }`}
                      >
                        {gpg.statusLabel}
                      </span>
                    </td>
                    <td className="p-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(customer.id);
                          setActiveTab('income_profile');
                        }}
                        className="px-2.5 py-1 bg-[#143f2c] text-white rounded-lg font-semibold cursor-pointer"
                      >
                        Profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: MATRIX INTEGRITY CHECKER & LEGACY BINARY ARCHIVE              */}
      {/* =================================================================== */}
      {activeTab === 'integrity' && (
        <div className="space-y-4">
          {integrityReports.map((report) => (
            <div key={report.treeId} className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-[#143f2c]">
                  {report.healthy ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                  )}
                  <span>
                    {report.treeName} ({report.totalNodes} nodes · {report.rootCount} root(s) · Max depth L{report.maxOccupiedDepth})
                  </span>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-bold text-[10px] ${
                    report.healthy ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                  }`}
                >
                  {report.healthy ? 'HEALTHY' : `${report.errorCount} ERROR(S)`} · {report.warningCount} WARNING(S)
                </span>
              </div>
              {report.issues.length > 0 ? (
                <div className="space-y-1.5">
                  {report.issues.map((iss, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl border text-[11px] ${
                        iss.severity === 'error'
                          ? 'bg-rose-50 border-rose-200 text-rose-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <strong className="font-mono">[{iss.code}]</strong> {iss.message}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-emerald-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> Zero structural errors detected (no duplicates, orphans, cycles, or depth violations).
                </p>
              )}
            </div>
          ))}

          {/* Read-Only Legacy Binary Archive */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[#143f2c]">
                <Archive className="w-4 h-4 text-[#c6a87b]" />
                <span>Legacy Binary Plan Archive (Read-Only · New Writes Disabled)</span>
              </div>
              <button
                type="button"
                onClick={() => void loadLegacyBinaryArchive()}
                className="px-3 py-1.5 bg-[#efebe0] rounded-xl font-semibold text-[#143f2c] flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingArchive ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-[10px] text-slate-500">Preserved Binary Nodes</div>
                <div className="text-lg font-bold font-mono text-[#143f2c]">{legacyBinaryNodes.length}</div>
              </div>
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-[10px] text-slate-500">Preserved Binary Match Logs</div>
                <div className="text-lg font-bold font-mono text-[#143f2c]">{legacyBinaryLogs.length}</div>
              </div>
              <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                <div className="text-[10px] text-slate-500">Historical Binary Payout Rows</div>
                <div className="text-lg font-bold font-mono text-[#143f2c]">{legacyBinaryCommissions.length}</div>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              All historical Binary placements, match logs, and commission payouts remain untouched and read-only. Matrix Plan is the only active network plan. Binary placements are never auto-converted into Matrix positions.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
