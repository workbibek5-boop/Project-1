/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { clothingDb, WholesaleCustomer } from '../../db/indexedDb';
import { CompanyBrandMark } from '../common/CompanyBrandMark';
import { CustomerBankPayoutPanel } from './CustomerBankPayoutPanel';
import {
  SerialUserAccount,
  GpgMonthlyStateRecord,
  TokenWalletRecord,
  TokenVoucherRecord,
  EntitlementLedgerRecord,
  AccountingCommissionRecord,
  MatrixPlacementNode,
} from '../../types';
import {
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_DEMONSTRATION_TDS_BPS,
  PREMIUM_DIRECT_C_REQUIRED,
  calculateApprovedMemberIncomeSummary,
  evaluateAuthoritativeGpg,
  evaluateAuthoritativeRank,
  formatInrFromPaise,
  formatPaiseInr,
  inrToPaise,
  normalizeRankCode,
  toPaise,
  type ApprovedMemberIncomeSummary,
  type RankEvaluationResult,
} from '../../utils/elevaAuthoritativeEngine';
import {
  Wallet,
  Award,
  CalendarClock,
  Ticket,
  ShieldCheck,
  Lock,
  CheckCircle2,
  AlertCircle,
  Send,
  RefreshCw,
  User,
  Phone,
  Mail,
  MapPin,
  Layers,
  Tag,
  Network,
  ShoppingBag,
} from 'lucide-react';

interface CustomerMemberDashboardProps {
  currentUser: SerialUserAccount;
  onRefreshAccount?: () => void;
  logoUrl?: string;
  companyName?: string;
  slogan?: string;
}

const formatInr = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

export const CustomerMemberDashboard: React.FC<CustomerMemberDashboardProps> = ({
  currentUser,
  onRefreshAccount,
  logoUrl,
  companyName,
  slogan,
}) => {
  const customerId = currentUser.customerId || currentUser.id;
  const [customer, setCustomer] = useState<WholesaleCustomer | null>(null);
  const [cRankSummary, setCRankSummary] = useState<{
    achieved: boolean;
    optionMatched: string;
    explanation: string;
  } | null>(null);
  const [ownPlacement, setOwnPlacement] = useState<MatrixPlacementNode | null>(null);
  const [ownCommissions, setOwnCommissions] = useState<AccountingCommissionRecord[]>([]);
  const [ownDirectCCount, setOwnDirectCCount] = useState(0);
  const [ownTeamVolumePaise, setOwnTeamVolumePaise] = useState(0);
  const [ownPersonalVolumePaise, setOwnPersonalVolumePaise] = useState(0);
  const [walletSummary, setWalletSummary] = useState({
    pending: 0,
    approved: 0,
    released: 0,
    settled: 0,
  });
  const [gpgState, setGpgState] = useState<GpgMonthlyStateRecord | null>(null);
  const [tokenWallet, setTokenWallet] = useState<TokenWalletRecord | null>(null);
  const [tokenVouchers, setTokenVouchers] = useState<TokenVoucherRecord[]>([]);
  const [entitlement, setEntitlement] = useState<EntitlementLedgerRecord | null>(null);
  const [incomeSummary, setIncomeSummary] = useState<ApprovedMemberIncomeSummary | null>(null);
  const [rankEvaluation, setRankEvaluation] = useState<RankEvaluationResult | null>(null);
  const [loading, setLoading] = useState(true);

  const [reactivationReason, setReactivationReason] = useState('');
  const [voucherTokens, setVoucherTokens] = useState<number>(50);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSelfData = useCallback(async () => {
    try {
      const [cust, ownComms, placements, allCustomers, allAllocs, gpg, ownWallet, ownVouchers, ent, cRank] = await Promise.all([
        clothingDb.getCustomer(customerId),
        clothingDb.getAccountingCommissionsByRecipient(customerId),
        clothingDb.getAllMatrixPlacements(),
        clothingDb.getAllCustomers(),
        clothingDb.getAllPackageAllocations(),
        clothingDb.getOrInitGpgState(customerId),
        clothingDb.getTokenWalletByCustomer(customerId),
        clothingDb.getTokenVouchersByCustomer(customerId),
        clothingDb.ensureCustomerEntitlement(customerId, currentUser.category),
        clothingDb.recalculateCustomerCRank(customerId),
      ]);

      setCustomer(cust || null);
      setOwnCommissions(ownComms);

      const placement = placements.find((p) => p.customerId === customerId && (p.treeId || 'main') === 'main') || null;
      setOwnPlacement(placement);

      // Compute own monthly GPG & direct paid Package C progress strictly from own direct/team records
      const currentMonth = new Date().toISOString().slice(0, 7);
      const directPartners = allCustomers.filter((c) => c.sponsorCustomerId === customerId && c.id !== customerId);
      const directIds = new Set(directPartners.map((c) => c.id));
      const paidCIds = new Set(
        allAllocs.filter((a) => a.packageType === 'C' && (Number(a.basePriceBeforeGst) || 0) > 0).map((a) => a.customerId)
      );
      setOwnDirectCCount(
        directPartners.filter((c) => c.status === 'active' && !c.isArchived && c.category === 'C' && paidCIds.has(c.id)).length
      );

      const teamIds = new Set<string>(directIds);
      const queue = [...directIds];
      while (queue.length > 0) {
        const id = queue.shift()!;
        for (const c of allCustomers) {
          if (c.sponsorCustomerId === id && c.id !== customerId && !teamIds.has(c.id)) {
            teamIds.add(c.id);
            queue.push(c.id);
          }
        }
      }

      const seenTx = new Set<string>();
      let teamP = 0;
      let personalP = 0;
      for (const a of allAllocs) {
        if ((a.createdAt || '').slice(0, 7) !== currentMonth) continue;
        if (seenTx.has(a.id) || a.customerId === customerId) continue;
        if (!teamIds.has(a.customerId)) continue;
        seenTx.add(a.id);
        const p = toPaise(a.basePriceBeforeGst);
        teamP += p;
        if (directIds.has(a.customerId)) personalP += p;
      }
      setOwnTeamVolumePaise(teamP);
      setOwnPersonalVolumePaise(personalP);

      let pending = 0;
      let approved = 0;
      let released = 0;
      let settled = 0;
      for (const c of ownComms) {
        const st = c.walletStage || (c.settlementStatus === 'settled' ? 'settled' : 'pending');
        if (st === 'pending') pending += c.netPayableAmount;
        else if (st === 'approved') approved += c.netPayableAmount;
        else if (st === 'released') released += c.netPayableAmount;
        else settled += c.netPayableAmount;
      }
      setWalletSummary({ pending, approved, released, settled });

      setGpgState(gpg);
      setTokenWallet(ownWallet);
      setTokenVouchers(ownVouchers);
      setEntitlement(ent);
      setCRankSummary(cRank);

      // Compute approved Gross / TDS / Net breakdown strictly from own records
      const currentMonthKey = new Date().toISOString().slice(0, 7);
      let directGrossP = 0;
      let rebateGrossP = 0;
      let otherGrossP = 0;
      const lvlGrossP = { l1: 0, l2: 0, l3: 0, l4: 0, l5: 0, l6: 0 };

      for (const c of ownComms) {
        const tag = String(c.commissionSourceTag || c.commissionType || '').toLowerCase();
        const grossP = inrToPaise(c.grossAmount || 0);
        if (tag.includes('rapid') || tag.includes('rebate')) {
          rebateGrossP += grossP;
        } else if (tag.includes('direct')) {
          directGrossP += grossP;
        } else if (c.matrixLevel === 1 || tag.includes('lvl_1') || tag.includes('level_1')) {
          lvlGrossP.l1 += grossP;
        } else if (c.matrixLevel === 2 || tag.includes('lvl_2') || tag.includes('level_2')) {
          lvlGrossP.l2 += grossP;
        } else if (c.matrixLevel === 3 || tag.includes('lvl_3') || tag.includes('level_3')) {
          lvlGrossP.l3 += grossP;
        } else if (c.matrixLevel === 4 || tag.includes('lvl_4') || tag.includes('level_4')) {
          lvlGrossP.l4 += grossP;
        } else if (c.matrixLevel === 5 || tag.includes('lvl_5') || tag.includes('level_5')) {
          lvlGrossP.l5 += grossP;
        } else if (c.matrixLevel === 6 || tag.includes('lvl_6') || tag.includes('level_6')) {
          lvlGrossP.l6 += grossP;
        } else if (!tag.includes('binary') && !tag.includes('gpg')) {
          otherGrossP += grossP;
        }
      }

      const gpgConfirmedType: 'none' | 'personal' | 'team' = gpg?.isQualified
        ? teamP >= AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
          ? 'team'
          : personalP >= AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise
          ? 'personal'
          : gpg.activeMode === 'team'
          ? 'team'
          : 'personal'
        : 'none';

      const activeGpgMode =
        teamP >= AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
          ? 'team'
          : personalP >= AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise
          ? 'personal'
          : gpgConfirmedType;

      const gpgEval = evaluateAuthoritativeGpg({
        accountId: customerId,
        monthKey: currentMonthKey,
        activeGpgType: activeGpgMode,
        personalPaidPaise:
          activeGpgMode === 'personal' && personalP < AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise
            ? AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise
            : personalP,
        teamPaidPaise:
          activeGpgMode === 'team' && teamP < AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
            ? AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
            : teamP,
      });

      const approvedSummary = calculateApprovedMemberIncomeSummary({
        accountId: customerId,
        monthKey: currentMonthKey,
        directGrossPaise: directGrossP,
        levelGrossPaise: lvlGrossP,
        enableL6: lvlGrossP.l6 > 0,
        wholeTeamBvPaise: teamP,
        wholeTeamFundingApproved: false,
        rebateGrossPaise: rebateGrossP,
        gpg: gpgEval,
        otherApprovedGrossPaise: otherGrossP,
        tdsConfig: DEFAULT_DEMONSTRATION_TDS_BPS,
      });
      setIncomeSummary(approvedSummary);

      // Compute rolling 3-month team BV for Rank Challenges (Pre-Marg / Marg / Pre-Duke / Duke)
      const bvByMonthMap = new Map<string, number>();
      for (const a of allAllocs) {
        if (a.customerId === customerId || !teamIds.has(a.customerId)) continue;
        const mk = (a.createdAt || '').slice(0, 7);
        if (!mk) continue;
        bvByMonthMap.set(mk, (bvByMonthMap.get(mk) || 0) + toPaise(a.basePriceBeforeGst));
      }
      const rankEval = evaluateAuthoritativeRank({
        accountId: customerId,
        currentCategory: (cust?.category || currentUser.category || 'F') as 'F' | 'B' | 'C',
        previousRank: normalizeRankCode(cust?.packageRank || cust?.category || currentUser.category),
        targetMonthKey: currentMonthKey,
        teamBvByMonthPaise: Array.from(bvByMonthMap.entries()).map(([monthKey, eligibleMixedBvPaise]) => ({
          monthKey,
          eligibleMixedBvPaise,
        })),
        directPartners: directPartners.map((d) => ({
          accountId: d.id,
          packageCode: (d.category || 'F') as 'F' | 'B' | 'C',
          isActive: d.status === 'active',
          isArchived: Boolean(d.isArchived),
          paymentVerified: Boolean(d.paymentVerified || paidCIds.has(d.id)),
          isRefunded: false,
          rankCode: normalizeRankCode(d.packageRank || d.category),
        })),
      });
      setRankEvaluation(rankEval);
    } finally {
      setLoading(false);
    }
  }, [customerId, currentUser.category]);

  useEffect(() => {
    void loadSelfData();
    const RELEVANT_ENTITIES = new Set([
      'customers',
      'accountingCommissions',
      'accounting',
      'packageAllocations',
      'matrixPlacements',
      'gpgMonthlyStates',
      'tokenWallets',
      'tokenVouchers',
      'entitlementLedgers',
      'businessRules',
      'all',
    ]);
    let debounceTimer: number | undefined;
    const onDbUpdate = (ev: Event) => {
      const entity = (ev as CustomEvent<{ entity?: string }>)?.detail?.entity;
      if (entity && !RELEVANT_ENTITIES.has(entity)) {
        return;
      }
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void loadSelfData();
      }, 120);
    };
    window.addEventListener('clothing_db_updated', onDbUpdate as EventListener);
    return () => {
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
      window.removeEventListener('clothing_db_updated', onDbUpdate as EventListener);
    };
  }, [loadSelfData]);

  const handleSubmitReactivation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!reactivationReason.trim()) {
      setFeedback({ type: 'error', text: 'Please enter a short reason for your reactivation request.' });
      return;
    }
    setBusy('reactivate');
    try {
      const res = await clothingDb.requestCustomerReactivation(customerId, reactivationReason.trim());
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? 'Reactivation request submitted for Wholesale Admin review.'
          : res.error || 'Could not submit reactivation request.',
      });
      if (res.success) {
        setReactivationReason('');
        await loadSelfData();
        onRefreshAccount?.();
      }
    } finally {
      setBusy(null);
    }
  };

  const handleGpgSwitch = async (nextMode: 'personal' | 'team') => {
    setFeedback(null);
    setBusy('gpg');
    try {
      const res = await clothingDb.requestGpgNextMonthSwitch(customerId, nextMode);
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Scheduled switch to "${nextMode.toUpperCase()}" mode effective next month. Current month's qualified progress stays unchanged.`
          : res.error || 'Unable to schedule GPG mode switch.',
      });
      if (res.success) await loadSelfData();
    } finally {
      setBusy(null);
    }
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (voucherTokens <= 0) return;
    setBusy('voucher');
    try {
      const res = await clothingDb.createTokenCashCounterVoucher({
        customerId,
        tokensRequested: voucherTokens,
      });
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Created Cash Counter Voucher ${res.voucher?.voucherCode} for ${res.voucher?.tokensRequested} Tokens (${formatInr(res.voucher?.inrEquivalent || 0)}).`
          : res.error || 'Unable to generate voucher.',
      });
      if (res.success) await loadSelfData();
    } finally {
      setBusy(null);
    }
  };

  const memberStatus = customer?.status || 'active';
  const needsReactivation =
    memberStatus === 'inactive' ||
    memberStatus === 'deactivated' ||
    memberStatus === 'suspended' ||
    memberStatus === 'reactivation_pending';

  const displayName =
    customer?.businessName || customer?.name || currentUser.businessName || currentUser.customerName;
  const userCode = customer?.serialNumber || currentUser.userNumber;
  const profilePhoto = customer?.profilePhotoUrl || currentUser.profilePhotoUrl || '';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'EV';

  // Separated identity & classification fields (read-only for customers)
  const packageRankLabel =
    customer?.packageRank ||
    currentUser.packageRank ||
    (customer?.category || currentUser.category
      ? `Package ${customer?.category || currentUser.category}`
      : 'Not Assigned');
  const customerCategoryLabel =
    customer?.customerCategory ||
    currentUser.customerCategory ||
    customer?.category ||
    currentUser.category ||
    'Standard';
  const treeLineHeadLabel =
    customer?.treeLineHeadName ||
    currentUser.treeLineHeadName ||
    customer?.treeLineHeadCode ||
    currentUser.treeLineHeadCode ||
    'Not Assigned';

  // Live Purchase Limit Summary (Total - Used - Pending = Remaining)
  const totalLimitAmount = Number(entitlement?.totalValueLimitNpr || 0);
  const usedLimitAmount = Number(entitlement?.usedValueNpr || 0);
  const pendingLimitAmount = Number(entitlement?.reservedValueNpr || 0);
  const remainingLimitAmount = Math.max(0, totalLimitAmount - usedLimitAmount - pendingLimitAmount);
  const usedPct = totalLimitAmount > 0 ? Math.min(100, Math.round((usedLimitAmount / totalLimitAmount) * 100)) : 0;
  const pendingPct =
    totalLimitAmount > 0 ? Math.min(100 - usedPct, Math.round((pendingLimitAmount / totalLimitAmount) * 100)) : 0;

  const hasQtyLimit = Boolean(entitlement?.maxTotalQuantity && entitlement.maxTotalQuantity > 0);
  const totalQtyLimit = Number(entitlement?.maxTotalQuantity || 0);
  const usedQtyLimit = Number(entitlement?.usedQuantity || 0);
  const pendingQtyLimit = Number(entitlement?.reservedQuantity || 0);
  const remainingQtyLimit = Math.max(0, totalQtyLimit - usedQtyLimit - pendingQtyLimit);

  if (loading) {
    return (
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-8 text-center text-xs text-slate-500">
        Loading your private buyer account...
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5 text-xs">
      {/* 1. CLEAN CUSTOMER PROFILE HEADER */}
      <div className="bg-gradient-to-br from-[#143f2c] via-[#184c35] to-[#0f3122] border border-[#c6a87b]/35 rounded-2xl p-5 sm:p-6 shadow-sm text-[#efebe0]">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-[#c6a87b]/70 bg-[#efebe0] text-[#143f2c] overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
              {profilePhoto ? (
                <img
                  src={profilePhoto}
                  alt={displayName}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="text-xl sm:text-2xl font-bold tracking-wide">{initials}</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="mb-1.5 opacity-95">
                <CompanyBrandMark
                  logoUrl={logoUrl}
                  companyName={companyName}
                  slogan={slogan}
                  variant="dark"
                  size="sm"
                />
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#c6a87b] uppercase tracking-wider">
                <Lock className="w-3.5 h-3.5" />
                <span>Private Customer Profile</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-white mt-0.5 truncate">
                {displayName}
              </h2>
              <div className="flex flex-wrap items-center gap-2 mt-2 font-mono text-[11px]">
                <span className="px-2.5 py-0.5 rounded-lg bg-[#efebe0] text-[#143f2c] font-bold">
                  User ID: {userCode}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg font-sans font-bold uppercase text-[10px] ${
                    memberStatus === 'active' || memberStatus === 'reactivation_approved'
                      ? 'bg-[#c6a87b] text-[#143f2c]'
                      : memberStatus === 'reactivation_pending'
                      ? 'bg-amber-200 text-amber-950'
                      : 'bg-rose-200 text-rose-950'
                  }`}
                >
                  {memberStatus.replace('_', ' ')}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadSelfData()}
            className="min-h-[38px] px-3.5 py-2 bg-[#efebe0]/15 hover:bg-[#c6a87b] text-[#efebe0] hover:text-[#143f2c] border border-[#c6a87b]/40 font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer self-start transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Profile</span>
          </button>
        </div>

        {/* Separated Classification Grid (Read-Only) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-[#efebe0]/15">
          <div className="bg-white/10 border border-[#efebe0]/15 rounded-xl p-3 flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-[#c6a87b] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#efebe0]/70 font-semibold">
                Package Rank
              </div>
              <div className="text-sm font-bold text-white truncate">{packageRankLabel}</div>
            </div>
          </div>
          <div className="bg-white/10 border border-[#efebe0]/15 rounded-xl p-3 flex items-center gap-2.5">
            <Tag className="w-4 h-4 text-[#c6a87b] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#efebe0]/70 font-semibold">
                Customer Category
              </div>
              <div className="text-sm font-bold text-white truncate">{customerCategoryLabel}</div>
            </div>
          </div>
          <div className="bg-white/10 border border-[#efebe0]/15 rounded-xl p-3 flex items-center gap-2.5">
            <Network className="w-4 h-4 text-[#c6a87b] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#efebe0]/70 font-semibold">
                Tree-Line Head
              </div>
              <div className="text-sm font-bold text-white truncate">{treeLineHeadLabel}</div>
              {(customer?.treeLineAlphabet || currentUser.treeLineAlphabet) && (
                <div className="text-[10px] font-mono text-[#c6a87b] font-semibold mt-0.5">
                  Alphabet: {customer?.treeLineAlphabet || currentUser.treeLineAlphabet}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Contact & Profile Details Row */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3.5 text-[11px] text-[#efebe0]/85">
          {(customer?.name || currentUser.customerName) && (
            <span className="inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#c6a87b]" />
              {customer?.name || currentUser.customerName}
            </span>
          )}
          {(customer?.phone || currentUser.phone) && (
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Phone className="w-3.5 h-3.5 text-[#c6a87b]" />
              {customer?.phone || currentUser.phone}
              {currentUser.alternatePhone ? ` / ${currentUser.alternatePhone}` : ''}
            </span>
          )}
          {(customer?.email || currentUser.email) && (
            <span className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#c6a87b]" />
              {customer?.email || currentUser.email}
            </span>
          )}
          {(customer?.address || currentUser.address || currentUser.city) && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#c6a87b]" />
              {[
                customer?.address || currentUser.address,
                currentUser.city,
                currentUser.state,
                currentUser.postalCode,
              ]
                .filter(Boolean)
                .join(', ')}
            </span>
          )}
          {currentUser.nomineeName && (
            <span className="inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#c6a87b]" />
              Nominee: {currentUser.nomineeName}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-[#c6a87b]">
            Status: {String(currentUser.status || customer?.status || 'active').replace(/_/g, ' ')}
          </span>
        </div>
      </div>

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

      {/* 2. MY PURCHASE LIMIT (Clear Amount + Optional Quantity Breakdown) */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#143f2c] text-[#c6a87b] flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#143f2c]">My Purchase Limit</h3>
              <p className="text-[11px] text-slate-500">
                Remaining = Total Limit − Used (Dispatched) − Pending Orders
              </p>
            </div>
          </div>
          {entitlement?.validUntil && (
            <span className="px-2.5 py-1 rounded-lg bg-[#efebe0] border border-[#d8d1c2] text-[11px] font-medium text-[#143f2c]">
              Valid until {entitlement.validUntil}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 bg-[#efebe0]/65 border border-[#d8d1c2] rounded-xl">
            <div className="text-[11px] text-[#143f2c]/80 font-semibold">Total Purchase Limit</div>
            <div className="text-lg font-bold font-mono text-[#143f2c] tabular-nums mt-0.5">
              {formatInr(totalLimitAmount)}
            </div>
          </div>
          <div className="p-3.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
            <div className="text-[11px] text-slate-600 font-semibold">Used Limit</div>
            <div className="text-lg font-bold font-mono text-[#143f2c] tabular-nums mt-0.5">
              {formatInr(usedLimitAmount)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Dispatched orders</div>
          </div>
          <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl">
            <div className="text-[11px] text-amber-900 font-semibold">Pending Order Amount</div>
            <div className="text-lg font-bold font-mono text-amber-900 tabular-nums mt-0.5">
              {formatInr(pendingLimitAmount)}
            </div>
            <div className="text-[10px] text-amber-800/80 mt-0.5">Reserved while pending</div>
          </div>
          <div className="p-3.5 bg-[#143f2c] border border-[#143f2c] rounded-xl text-[#efebe0]">
            <div className="text-[11px] text-[#c6a87b] font-semibold">Remaining Available Limit</div>
            <div className="text-lg font-bold font-mono text-white tabular-nums mt-0.5">
              {formatInr(remainingLimitAmount)}
            </div>
            <div className="text-[10px] text-[#efebe0]/75 mt-0.5">Available for new orders</div>
          </div>
        </div>

        {/* Visual Usage Bar */}
        <div className="space-y-1.5">
          <div className="w-full h-2.5 bg-[#efebe0] rounded-full overflow-hidden flex border border-[#d8d1c2]">
            <div
              className="h-full bg-[#143f2c] transition-all"
              style={{ width: `${usedPct}%` }}
              title={`Used: ${usedPct}%`}
            />
            <div
              className="h-full bg-[#c6a87b] transition-all"
              style={{ width: `${pendingPct}%` }}
              title={`Pending Reserved: ${pendingPct}%`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-500">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#143f2c]" /> Used ({usedPct}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#c6a87b]" /> Pending ({pendingPct}%)
              </span>
            </div>
            {entitlement?.renewalPeriod && (
              <span className="capitalize">Renewal Cycle: {entitlement.renewalPeriod}</span>
            )}
          </div>
        </div>

        {/* Optional Quantity Limit Row */}
        {hasQtyLimit && (
          <div className="pt-3 border-t border-[#d8d1c2] grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="px-3 py-2 bg-[#efebe0]/40 rounded-lg border border-[#d8d1c2]">
              <span className="text-[10px] text-slate-500 block">Total Qty Limit</span>
              <strong className="font-mono text-[#143f2c]">{totalQtyLimit} pcs</strong>
            </div>
            <div className="px-3 py-2 bg-[#efebe0]/40 rounded-lg border border-[#d8d1c2]">
              <span className="text-[10px] text-slate-500 block">Used Qty</span>
              <strong className="font-mono text-[#143f2c]">{usedQtyLimit} pcs</strong>
            </div>
            <div className="px-3 py-2 bg-amber-50/70 rounded-lg border border-amber-200">
              <span className="text-[10px] text-amber-800 block">Pending Qty</span>
              <strong className="font-mono text-amber-900">{pendingQtyLimit} pcs</strong>
            </div>
            <div className="px-3 py-2 bg-[#143f2c]/10 rounded-lg border border-[#143f2c]/25">
              <span className="text-[10px] text-[#143f2c] block">Remaining Qty</span>
              <strong className="font-mono text-[#143f2c]">{remainingQtyLimit} pcs</strong>
            </div>
          </div>
        )}
      </div>

      {/* Reactivation Request Card (when member account is locked / inactive / deactivated / suspended) */}
      {needsReactivation && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-amber-950">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-sm">
                {memberStatus === 'reactivation_pending'
                  ? 'Reactivation Request Pending Admin Review'
                  : `Account Currently "${memberStatus.toUpperCase()}" — Ordering Locked`}
              </h3>
              <p className="text-[11px] text-amber-900 mt-0.5">
                {memberStatus === 'reactivation_pending'
                  ? 'Your reactivation request is queued for wholesale admin review. You can still view your profile and order history.'
                  : 'New wholesale orders are paused while your status is inactive/deactivated/suspended. Submit a reactivation request below.'}
              </p>
            </div>
          </div>

          {memberStatus !== 'reactivation_pending' && (
            <form onSubmit={handleSubmitReactivation} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={reactivationReason}
                onChange={(e) => setReactivationReason(e.target.value)}
                placeholder="Reason for requesting reactivation (e.g. Ready to resume seasonal orders)..."
                className="flex-1 px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs"
              />
              <button
                type="submit"
                disabled={busy !== null}
                className="min-h-[40px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit Reactivation Request</span>
              </button>
            </form>
          )}
        </div>
      )}

      {/* 3. ACCOUNT SUMMARY & BENEFITS */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#143f2c]">
          <Wallet className="w-4 h-4 text-[#143f2c]" />
          <span>My Account Wallet Summary</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
            <span className="text-[11px] text-amber-800 font-semibold">Pending Review</span>
            <div className="text-base font-bold font-mono text-amber-900 tabular-nums mt-0.5">
              {formatInr(walletSummary.pending)}
            </div>
          </div>
          <div className="p-3 bg-[#efebe0] border border-[#c6a87b]/50 rounded-xl">
            <span className="text-[11px] text-[#143f2c] font-semibold">Approved</span>
            <div className="text-base font-bold font-mono text-[#143f2c] tabular-nums mt-0.5">
              {formatInr(walletSummary.approved)}
            </div>
          </div>
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
            <span className="text-[11px] text-emerald-800 font-semibold">Released</span>
            <div className="text-base font-bold font-mono text-emerald-900 tabular-nums mt-0.5">
              {formatInr(walletSummary.released)}
            </div>
          </div>
          <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
            <span className="text-[11px] text-slate-600 font-semibold">Settled / Paid</span>
            <div className="text-base font-bold font-mono text-[#143f2c] tabular-nums mt-0.5">
              {formatInr(walletSummary.settled)}
            </div>
          </div>
        </div>
      </div>

      {/* 4. PREMIUM STATUS + MONTHLY GPG (OR-RULE: TEAM ₹4,500 OR PERSONAL ₹2,500) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#143f2c]">
              <Award className="w-4 h-4 text-[#c6a87b]" />
              <span>Premium Status & Direct C Progress</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                customer?.premiumStatus === 'premium' || customer?.cRankAchieved || cRankSummary?.achieved
                  ? 'bg-[#c6a87b] text-[#143f2c]'
                  : 'bg-[#efebe0] text-slate-600'
              }`}
            >
              {customer?.premiumStatus === 'premium' || customer?.cRankAchieved || cRankSummary?.achieved ? 'PREMIUM' : 'IN PROGRESS'}
            </span>
          </div>
          <div className="p-3 bg-[#efebe0]/70 rounded-xl border border-[#d8d1c2] space-y-2">
            <div className="flex justify-between">
              <span className="text-slate-600">Original Package Preserved:</span>
              <strong className="font-mono text-[#143f2c]">
                Package {customer?.initialPackageCategory || customer?.category || currentUser.category}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Verified Direct Package C Partners:</span>
              <strong className="font-mono text-[#143f2c]">
                {ownDirectCCount} / {PREMIUM_DIRECT_C_REQUIRED}
              </strong>
            </div>
            <div className="w-full h-2 bg-white rounded-full overflow-hidden border border-[#d8d1c2]">
              <div
                className="h-full bg-[#143f2c] transition-all"
                style={{ width: `${Math.min(100, Math.round((ownDirectCCount / PREMIUM_DIRECT_C_REQUIRED) * 100))}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 pt-0.5">
              {cRankSummary?.explanation || 'Requires 4 unique, active, paid, non-refunded direct Package C referrals via Sponsor.'}
            </p>
          </div>
        </div>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#143f2c]">
              <CalendarClock className="w-4 h-4 text-[#143f2c]" />
              <span>Monthly GPG Progress ({new Date().toISOString().slice(0, 7)})</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                ownTeamVolumePaise >= AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise ||
                ownPersonalVolumePaise >= AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-rose-100 text-rose-900'
              }`}
            >
              {ownTeamVolumePaise >= AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise
                ? 'TEAM GPG ACTIVE'
                : ownPersonalVolumePaise >= AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise
                ? 'PERSONAL GPG ACTIVE'
                : 'NOT ACTIVE'}
            </span>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">
                  Team GPG (Target {formatPaiseInr(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise)} · 41% = ₹1,845 gross)
                </span>
                <strong className="font-mono text-[#143f2c]">{formatPaiseInr(ownTeamVolumePaise)}</strong>
              </div>
              <div className="w-full h-2 bg-[#efebe0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#143f2c]"
                  style={{
                    width: `${Math.min(100, Math.round((ownTeamVolumePaise / AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise) * 100))}%`,
                  }}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">
                  Personal GPG (Target {formatPaiseInr(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise)} · 41% = ₹1,025 gross)
                </span>
                <strong className="font-mono text-[#143f2c]">{formatPaiseInr(ownPersonalVolumePaise)}</strong>
              </div>
              <div className="w-full h-2 bg-[#efebe0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#c6a87b]"
                  style={{
                    width: `${Math.min(100, Math.round((ownPersonalVolumePaise / AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise) * 100))}%`,
                  }}
                />
              </div>
            </div>
            {gpgState?.pendingNextMonthMode && (
              <div className="text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                Scheduled Next Month Mode: <strong className="uppercase">{gpgState.pendingNextMonthMode}</strong>
              </div>
            )}
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleGpgSwitch('personal')}
              className="flex-1 min-h-[36px] px-2.5 py-1.5 border border-[#d8d1c2] hover:bg-[#efebe0] text-[#143f2c] font-semibold rounded-xl cursor-pointer transition-colors"
            >
              Next Month: Personal
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleGpgSwitch('team')}
              className="flex-1 min-h-[36px] px-2.5 py-1.5 border border-[#d8d1c2] hover:bg-[#efebe0] text-[#143f2c] font-semibold rounded-xl cursor-pointer transition-colors"
            >
              Next Month: Team
            </button>
          </div>
          <p className="text-[10px] text-slate-500">
            Personal and Team GPG are mutually exclusive (only one active per month). Stopping GPG never removes your unused product purchase entitlement.
          </p>
        </div>
      </div>

      {/* 4A. FINAL INCOME SUMMARY (GROSS / TDS / NET — INCLUDES ACTIVE GPG NET) & RANK CHALLENGES */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#143f2c]">
                Income Summary (Gross / TDS / Net)
              </h3>
              <p className="text-[11px] text-slate-500">
                Cash payout totals include your active GPG Net Income. Product entitlement is tracked separately above.
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-900">
              Demo TDS (10% / 0% Rebate)
            </span>
          </div>
          {incomeSummary && (
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                    <th className="p-2 rounded-tl-lg">Income Component</th>
                    <th className="p-2 text-right">Gross</th>
                    <th className="p-2 text-right">TDS</th>
                    <th className="p-2 text-right">Net</th>
                    <th className="p-2 rounded-tr-lg">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {incomeSummary.rows.map((row) => (
                    <tr key={row.key} className="border-b border-slate-100">
                      <td className="p-2 font-medium text-[#143f2c]">{row.label}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{formatInrFromPaise(row.grossPaise)}</td>
                      <td className="p-2 text-right font-mono tabular-nums text-rose-700">{formatInrFromPaise(row.tdsPaise)}</td>
                      <td className="p-2 text-right font-mono tabular-nums font-bold text-[#143f2c]">{formatInrFromPaise(row.netPaise)}</td>
                      <td className="p-2 text-[10px] font-bold uppercase">
                        {row.status === 'ACTIVE' ? (
                          <span className="text-emerald-700">Active</span>
                        ) : row.status === 'BLOCKED' ? (
                          <span className="text-amber-700">Pending</span>
                        ) : (
                          <span className="text-slate-400">Inactive</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[#143f2c] text-[#efebe0] font-bold">
                    <td className="p-2.5 rounded-bl-lg">TOTAL (Incl. Active GPG Net)</td>
                    <td className="p-2.5 text-right font-mono tabular-nums">{formatInrFromPaise(incomeSummary.totalGrossPaise)}</td>
                    <td className="p-2.5 text-right font-mono tabular-nums text-amber-200">{formatInrFromPaise(incomeSummary.totalTdsPaise)}</td>
                    <td className="p-2.5 text-right font-mono tabular-nums text-[#c6a87b]">{formatInrFromPaise(incomeSummary.totalNetPaise)}</td>
                    <td className="p-2.5 rounded-br-lg text-[10px] uppercase">{incomeSummary.reconciled ? 'Balanced' : 'Check'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {/* Explicit Blocking Reasons (Never hide why an income row is ₹0 or pending) */}
          <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl text-[10px] text-amber-950 space-y-1">
            <div className="font-bold uppercase tracking-wide text-amber-900">Status &amp; Blocking Reasons</div>
            <ul className="list-disc pl-4 space-y-0.5">
              {customer?.paymentVerified === false && (
                <li>Package payment is not verified by Admin yet — commission payouts are blocked.</li>
              )}
              {!ownPlacement && (
                <li>Not placed in the 4×6 Matrix tree yet — L1–L6 income requires verified Matrix placement.</li>
              )}
              {(customer?.category || currentUser.category) === 'F' && !cRankSummary?.achieved && (
                <li>Package F requires upgrade to B/C or 4 verified direct Package C partners (Premium) for Matrix income.</li>
              )}
              {ownCommissions.length === 0 && (
                <li>No commission ledger entries recorded yet for this account.</li>
              )}
              <li>Whole Team BV Bonus (1%) is held pending Owner funding confirmation.</li>
              <li>Duke Extra (1%) is disabled pending formal recipient and funding approval.</li>
            </ul>
          </div>
        </div>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-[#143f2c]">
            <Award className="w-4 h-4 text-[#c6a87b]" />
            <span>Rank Challenge Progress</span>
          </div>
          {rankEvaluation ? (
            <div className="space-y-2.5">
              {rankEvaluation.challengeRows.map((ch) => {
                const pct = ch.requiredValue > 0 ? Math.min(100, Math.round((ch.achievedValue / ch.requiredValue) * 100)) : 0;
                return (
                  <div key={ch.rankTarget} className="p-2.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <strong className="text-[#143f2c]">{ch.rankTarget}</strong>
                      <span className={`font-bold uppercase text-[10px] ${ch.status === 'achieved' ? 'text-emerald-700' : 'text-amber-800'}`}>
                        {ch.status === 'achieved' ? 'Achieved' : `${pct}%`}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-600 font-mono">
                      <span>Req: {ch.requiredDisplay}</span>
                      <span>
                        {ch.metricType === 'direct_members'
                          ? `${ch.achievedValue}/${ch.requiredValue}`
                          : formatInrFromPaise(ch.achievedValue)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-white rounded-full overflow-hidden border border-[#d8d1c2]/60">
                      <div className="h-full bg-[#143f2c]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
              <p className="text-[10px] text-slate-500">
                Rank challenges are tracked separately from commission payouts (rolling 3-month team BV).
              </p>
            </div>
          ) : (
            <p className="text-slate-400 text-[11px]">No rank data yet.</p>
          )}
        </div>
      </div>

      {/* 4B. MY MATRIX POSITION & INCOME STATEMENT */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-[#143f2c]">
            <Network className="w-4 h-4 text-[#143f2c]" />
            <span>My Matrix Position & Commission History</span>
          </div>
          {ownPlacement && (
            <span className="px-2.5 py-0.5 rounded-lg bg-[#efebe0] border border-[#d8d1c2] font-mono text-[11px] font-bold text-[#143f2c]">
              Level {ownPlacement.depth} · {ownPlacement.branchPath} · Slot #{ownPlacement.positionIndex || 1}
            </span>
          )}
        </div>
        {ownPlacement && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
            <div className="p-2.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl flex justify-between">
              <span className="text-slate-500">Sponsor (Direct Referral):</span>
              <strong className="font-mono text-[#143f2c]">{ownPlacement.sponsorSerial || 'Root / None'}</strong>
            </div>
            <div className="p-2.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl flex justify-between">
              <span className="text-slate-500">Matrix Placement Parent:</span>
              <strong className="font-mono text-[#143f2c]">{ownPlacement.parentSerial || 'TREE HEAD'}</strong>
            </div>
          </div>
        )}
        {ownCommissions.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-[#efebe0]/70 text-[#143f2c] text-left">
                  <th className="p-2 rounded-tl-lg">Date</th>
                  <th className="p-2">Type</th>
                  <th className="p-2">Source</th>
                  <th className="p-2 text-right">Gross</th>
                  <th className="p-2 text-right">Deduction</th>
                  <th className="p-2 text-right">Net</th>
                  <th className="p-2 rounded-tr-lg">Status</th>
                </tr>
              </thead>
              <tbody>
                {ownCommissions.slice(0, 20).map((c) => (
                  <tr key={c.id} className="border-b border-slate-100">
                    <td className="p-2 font-mono text-slate-500">{(c.createdAt || '').slice(0, 10)}</td>
                    <td className="p-2 uppercase font-semibold text-[#143f2c]">
                      {c.commissionSourceTag || c.commissionType}
                      {c.passedUpFromLevel ? ` (Reallocated from L${c.passedUpFromLevel})` : ''}
                    </td>
                    <td className="p-2 font-mono">{c.sourceCustomerSerial}</td>
                    <td className="p-2 text-right font-mono">{formatInr(c.grossAmount)}</td>
                    <td className="p-2 text-right font-mono text-rose-700">{formatInr(c.govDeductionAmount)}</td>
                    <td className="p-2 text-right font-mono font-bold text-[#143f2c]">{formatInr(c.netPayableAmount)}</td>
                    <td className="p-2 uppercase text-[10px] font-bold">
                      {c.settlementStatus === 'settled' ? (
                        <span className="text-emerald-700">PAID</span>
                      ) : (
                        <span className="text-amber-700">PENDING</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[11px] text-slate-400">No commission entries recorded for your account yet.</p>
        )}
      </div>

      {/* 5. TOKENS & PRODUCT QUOTAS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#143f2c]">
              <Ticket className="w-4 h-4 text-[#c6a87b]" />
              <span>Token Wallet & Vouchers</span>
            </div>
            <span className="font-mono font-bold text-[#143f2c] bg-[#efebe0] px-2 py-0.5 rounded-lg border border-[#d8d1c2]">
              {tokenWallet?.availableTokens || 0} TKN
            </span>
          </div>

          <form onSubmit={handleCreateVoucher} className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={Math.max(1, tokenWallet?.availableTokens || 0)}
              value={voucherTokens}
              onChange={(e) => setVoucherTokens(Number(e.target.value))}
              className="w-28 px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
            />
            <button
              type="submit"
              disabled={busy !== null || (tokenWallet?.availableTokens || 0) <= 0}
              className="min-h-[38px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-40 text-white font-bold rounded-xl cursor-pointer"
            >
              Generate Counter Voucher
            </button>
          </form>

          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {tokenVouchers.map((v) => (
              <div
                key={v.id}
                className="p-2.5 bg-[#efebe0]/70 border border-[#d8d1c2] rounded-xl flex items-center justify-between text-[11px]"
              >
                <span className="font-mono font-bold text-[#143f2c]">{v.voucherCode}</span>
                <span>
                  {v.tokensRequested} TKN ({formatInr(v.inrEquivalent)}) ·{' '}
                  <strong className={v.status === 'redeemed' ? 'text-emerald-700' : 'text-amber-700'}>
                    {v.status === 'pending_counter' ? 'Present at Cash Counter' : 'Redeemed'}
                  </strong>
                </span>
              </div>
            ))}
            {tokenVouchers.length === 0 && (
              <p className="text-slate-400">No vouchers created yet. Your tokens never expire.</p>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 font-bold text-[#143f2c]">
            <ShieldCheck className="w-4 h-4 text-[#143f2c]" />
            <span>Locked Product Quotas & Price Lock</span>
          </div>
          {entitlement ? (
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Locked Rule Version / Date:</span>
                <span className="font-mono font-bold text-[#143f2c]">
                  v{entitlement.ruleVersionLocked} ({entitlement.effectiveDateLocked})
                </span>
              </div>
              {entitlement.skuQuotas.length > 0 ? (
                <div className="space-y-1 pt-1 max-h-40 overflow-y-auto">
                  {entitlement.skuQuotas.map((q) => (
                    <div key={q.productId} className="flex justify-between text-[11px] bg-[#efebe0]/55 px-2.5 py-1.5 rounded-lg border border-[#d8d1c2]/60">
                      <span className="truncate pr-2">
                        {q.sku} · {q.productName} (@ {formatInr(q.lockedUnitPrice)})
                      </span>
                      <span className="font-mono shrink-0 text-[#143f2c]">
                        Used {q.usedQty} / Pending {q.reservedQty} / Max {q.allowedQty}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  No product-specific quantity caps are currently applied. Standard total purchase limit applies.
                </p>
              )}
              <p className="text-[10px] text-slate-400 pt-1">
                Restricted fields (User ID, Package Rank, Category, Tree-Line Head, and limits) are managed by Wholesale Admin.
              </p>
            </div>
          ) : (
            <p className="text-slate-400">No purchase limit record is active yet.</p>
          )}
        </div>
      </div>

      {/* Real Bank Payout Account & Authoritative Payout Statement (PostgreSQL-backed) */}
      <CustomerBankPayoutPanel />
    </div>
  );
};
