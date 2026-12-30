/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Approved 4x4 Plan Operations Suite
 *
 * Single-source-of-truth UI powered ONLY by src/utils/elevaAuthoritativeEngine.ts:
 *   1. 12-Duke Head Tree Builder (individual selection, search, visual order, preview, audit)
 *   2. Rank Challenge Tracker (Pre-Marg, Marg ₹15.5L, Pre-Duke ₹62L, Duke ₹1.65Cr)
 *   3. Mutually Exclusive GPG Manager (Personal ₹2,500 OR Team ₹4,500 @ 41% − 10% TDS)
 *   4. B/C/F Financial Reconciliation, Upgrade Deltas & Whole Team BV Bonus Validator
 */

import React, { useMemo, useState } from 'react';
import {
  APPROVED_LEVEL_RATES_BPS,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_INCOME_LEVELS,
  DEFAULT_MATRIX_STRUCTURAL_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  calculateAuthoritativePackageSplit,
  calculateDukeExtra,
  calculatePackageUpgradeDelta,
  calculateWholeTeamBvBonus,
  evaluateAuthoritativeGpg,
  evaluateAuthoritativeRank,
  formatInrFromPaise,
  inrToPaise,
  type ActiveGpgType,
  type AuthPackageCode,
} from '../../../utils/elevaAuthoritativeEngine';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { safeStorage } from '../../../utils/safeStorage';
import {
  Crown,
  Award,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Search,
  ArrowUp,
  ArrowDown,
  Save,
  Trash2,
  Scale,
  ArrowRightLeft,
  Lock,
} from 'lucide-react';

type SuiteTab = 'reconciliation' | 'head_tree' | 'rank_challenges' | 'gpg_manager';

const STORAGE_HEAD_TREE = 'eleva_duke_head_tree_v1';
const STORAGE_GPG_RECORDS = 'eleva_exclusive_gpg_records_v1';

interface SavedHeadMember {
  customerId: string;
  userNumber: string;
  name: string;
  sequence: number;
  confirmedAt: string;
}

interface SavedGpgRecord {
  customerId: string;
  userNumber: string;
  name: string;
  monthKey: string;
  activeGpgType: ActiveGpgType;
  amountReceivedInr: number;
  transactionId: string;
  renewalDate: string;
  expiryDate: string;
  updatedAt: string;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = safeStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const ApprovedPlanOperationsSuite: React.FC = () => {
  const { customers, packageAllocations } = useClothingWholesale();
  const [tab, setTab] = useState<SuiteTab>('reconciliation');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // --- 1. 12-Duke Head Tree State ---
  const [headSearch, setHeadSearch] = useState('');
  const [headMembers, setHeadMembers] = useState<SavedHeadMember[]>(() =>
    readJson<SavedHeadMember[]>(STORAGE_HEAD_TREE, [])
  );
  const [headPreviewOpen, setHeadPreviewOpen] = useState(false);

  const activeCustomers = useMemo(
    () => customers.filter((c) => !c.isArchived),
    [customers]
  );

  const filteredHeadCandidates = useMemo(() => {
    const q = headSearch.trim().toLowerCase();
    return activeCustomers.filter(
      (c) =>
        !q ||
        c.serialNumber.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.businessName || '').toLowerCase().includes(q)
    );
  }, [activeCustomers, headSearch]);

  const toggleHeadMember = (c: (typeof activeCustomers)[number]) => {
    setFeedback(null);
    setHeadMembers((prev) => {
      const exists = prev.some((h) => h.customerId === c.id);
      if (exists) {
        return prev
          .filter((h) => h.customerId !== c.id)
          .map((h, i) => ({ ...h, sequence: i + 1 }));
      }
      if (prev.length >= 12) {
        setFeedback({ type: 'error', text: 'Maximum 12 Duke Head Members can be selected in the Head Tree.' });
        return prev;
      }
      return [
        ...prev,
        {
          customerId: c.id,
          userNumber: c.serialNumber,
          name: c.name,
          sequence: prev.length + 1,
          confirmedAt: new Date().toISOString(),
        },
      ];
    });
  };

  const moveHeadMember = (index: number, delta: -1 | 1) => {
    setHeadMembers((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((h, i) => ({ ...h, sequence: i + 1 }));
    });
  };

  const saveHeadTree = () => {
    const ids = new Set(headMembers.map((h) => h.customerId));
    if (ids.size !== headMembers.length) {
      setFeedback({ type: 'error', text: 'Duplicate Head Member detected. Remove duplicates before saving.' });
      return;
    }
    const stamped = headMembers.map((h, i) => ({
      ...h,
      sequence: i + 1,
      confirmedAt: new Date().toISOString(),
    }));
    safeStorage.setItem(STORAGE_HEAD_TREE, JSON.stringify(stamped));
    setHeadMembers(stamped);
    setHeadPreviewOpen(false);
    setFeedback({
      type: 'success',
      text: `Saved ${stamped.length} individually confirmed Head Member(s). You can now assign team members beneath each Head Member.`,
    });
  };

  // --- 2. Rank Challenge Tracker ---
  const [rankMonthKey, setRankMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [rankMemberId, setRankMemberId] = useState('');

  const selectedRankCustomer =
    activeCustomers.find((c) => c.id === rankMemberId) || activeCustomers[0] || null;

  const rankEvaluation = useMemo(() => {
    if (!selectedRankCustomer) return null;
    const directPartners = activeCustomers
      .filter((c) => c.sponsorCustomerId === selectedRankCustomer.id)
      .map((c) => ({
        accountId: c.id,
        packageCode: c.category as AuthPackageCode,
        isActive: c.status === 'active',
        isArchived: Boolean(c.isArchived),
        paymentVerified: Boolean(c.paymentVerified !== false),
        isRefunded: false,
        rankCode:
          c.category === 'C' ? ('COUNT' as const) : c.category === 'B' ? ('BARON' as const) : ('FRANCHISE' as const),
      }));

    // Collect downline team BV by month
    const teamIds = new Set<string>(directPartners.map((d) => d.accountId));
    const q = [...teamIds];
    while (q.length > 0) {
      const id = q.shift()!;
      for (const c of activeCustomers) {
        if (c.sponsorCustomerId === id && c.id !== selectedRankCustomer.id && !teamIds.has(c.id)) {
          teamIds.add(c.id);
          q.push(c.id);
        }
      }
    }
    const bvByMonth = new Map<string, number>();
    for (const a of packageAllocations) {
      if (!teamIds.has(a.customerId)) continue;
      const mk = (a.createdAt || '').slice(0, 7);
      bvByMonth.set(mk, (bvByMonth.get(mk) || 0) + inrToPaise(a.basePriceBeforeGst || 0));
    }

    return evaluateAuthoritativeRank({
      accountId: selectedRankCustomer.id,
      currentCategory: selectedRankCustomer.category as AuthPackageCode,
      previousRank:
        selectedRankCustomer.category === 'C'
          ? 'COUNT'
          : selectedRankCustomer.category === 'B'
          ? 'BARON'
          : 'FRANCHISE',
      directPartners,
      teamBvByMonthPaise: Array.from(bvByMonth.entries()).map(([monthKey, eligibleMixedBvPaise]) => ({
        monthKey,
        eligibleMixedBvPaise,
      })),
      targetMonthKey: rankMonthKey,
    });
  }, [selectedRankCustomer, activeCustomers, packageAllocations, rankMonthKey]);

  // --- 3. Mutually Exclusive GPG Manager ---
  const [gpgRecords, setGpgRecords] = useState<SavedGpgRecord[]>(() =>
    readJson<SavedGpgRecord[]>(STORAGE_GPG_RECORDS, [])
  );
  const [gpgCustomerId, setGpgCustomerId] = useState('');
  const [gpgMonthKey, setGpgMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [gpgType, setGpgType] = useState<ActiveGpgType>('personal');
  const [gpgAmount, setGpgAmount] = useState<number>(2001);
  const [gpgTxId, setGpgTxId] = useState('');
  const [gpgRenewalDate, setGpgRenewalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [gpgExpiryDate, setGpgExpiryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });

  const gpgPreview = useMemo(() => {
    return evaluateAuthoritativeGpg({
      accountId: gpgCustomerId || 'preview',
      monthKey: gpgMonthKey,
      activeGpgType: gpgType,
      personalPaidPaise: gpgType === 'personal' ? inrToPaise(gpgAmount) : 0,
      teamPaidPaise: gpgType === 'team' ? inrToPaise(gpgAmount) : 0,
    });
  }, [gpgCustomerId, gpgMonthKey, gpgType, gpgAmount]);

  const handleSaveGpgRecord = () => {
    const cust = activeCustomers.find((c) => c.id === gpgCustomerId) || activeCustomers[0];
    if (!cust) {
      setFeedback({ type: 'error', text: 'Select a valid member before recording GPG renewal.' });
      return;
    }
    if (gpgType !== 'none' && !gpgTxId.trim()) {
      setFeedback({ type: 'error', text: 'Transaction ID is required for Admin/counter GPG confirmation.' });
      return;
    }
    const minReq = gpgType === 'team' ? 4001 : gpgType === 'personal' ? 2001 : 0;
    if (gpgAmount < minReq) {
      setFeedback({
        type: 'error',
        text: `${gpgType === 'team' ? 'Team' : 'Personal'} GPG requires at least ₹${minReq.toLocaleString('en-IN')}.`,
      });
      return;
    }
    const rec: SavedGpgRecord = {
      customerId: cust.id,
      userNumber: cust.serialNumber,
      name: cust.name,
      monthKey: gpgMonthKey,
      activeGpgType: gpgType,
      amountReceivedInr: gpgType === 'none' ? 0 : gpgAmount,
      transactionId: gpgTxId.trim() || 'NONE',
      renewalDate: gpgRenewalDate,
      expiryDate: gpgExpiryDate,
      updatedAt: new Date().toISOString(),
    };
    const next = [
      rec,
      ...gpgRecords.filter((r) => !(r.customerId === cust.id && r.monthKey === gpgMonthKey)),
    ];
    safeStorage.setItem(STORAGE_GPG_RECORDS, JSON.stringify(next));
    setGpgRecords(next);
    setGpgTxId('');
    setFeedback({
      type: 'success',
      text: `Recorded ${gpgType.toUpperCase()} GPG for ${cust.serialNumber} (${gpgMonthKey}). Net GPG ${formatInrFromPaise(gpgPreview.gpgNetPaise)} will be included in Final Total Net Income.`,
    });
  };

  // --- 4. Reconciliation & Upgrade Calculator ---
  const [upgradeFrom, setUpgradeFrom] = useState<AuthPackageCode>('F');
  const [upgradeTo, setUpgradeTo] = useState<AuthPackageCode>('C');
  const [sampleWtbvInr, setSampleWtbvInr] = useState<number>(1000000);

  const pkgF = useMemo(() => calculateAuthoritativePackageSplit({ packageCode: 'F' }), []);
  const pkgB = useMemo(() => calculateAuthoritativePackageSplit({ packageCode: 'B' }), []);
  const pkgC = useMemo(() => calculateAuthoritativePackageSplit({ packageCode: 'C' }), []);
  const upgradeDelta = useMemo(
    () => calculatePackageUpgradeDelta({ accountId: 'preview', fromPackage: upgradeFrom, toPackage: upgradeTo }),
    [upgradeFrom, upgradeTo]
  );
  const wtbvPreview = useMemo(
    () =>
      calculateWholeTeamBvBonus({
        accountId: 'preview',
        monthKey: rankMonthKey,
        wholeTeamBvPaise: inrToPaise(sampleWtbvInr),
        fundingApproved: false,
      }),
    [sampleWtbvInr, rankMonthKey]
  );
  const dukeExtraPreview = useMemo(
    () => calculateDukeExtra({ eligibleTotalTeamBvPaise: 1650000000, enabledForLivePayout: false }),
    []
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-[#143f2c] text-[#efebe0] rounded-2xl p-5 border border-[#c6a87b]/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#c6a87b]">
              Single Authoritative Engine · INR Integer-Paise
            </p>
            <h2 className="text-lg font-bold mt-0.5">
              Approved 4×4 Matrix Plan (Width {DEFAULT_MATRIX_WIDTH} · Depth {DEFAULT_MATRIX_STRUCTURAL_DEPTH} · Paid Levels L1–L{DEFAULT_INCOME_LEVELS})
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ['reconciliation', 'Reconciliation & Upgrades', Scale],
                ['head_tree', '12-Duke Head Tree', Crown],
                ['rank_challenges', 'Rank Challenges', Award],
                ['gpg_manager', 'Personal / Team GPG', ShieldCheck],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setFeedback(null);
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  tab === id
                    ? 'bg-[#c6a87b] text-[#143f2c]'
                    : 'bg-white/10 text-[#efebe0] hover:bg-white/20'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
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
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: RECONCILIATION, UPGRADES, WTBV & DUKE EXTRA */}
      {tab === 'reconciliation' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Owner-Approved Partial Rules — Real Bank Payouts Strictly Disabled</p>
              <p>
                Package C (<strong>{formatInrFromPaise(pkgC.basePricePaise)}</strong>): Product Entitlement 25% ({formatInrFromPaise(pkgC.productAllocationPaise)}, separate from cash/token), Direct ({formatInrFromPaise(pkgC.directUplinePaise)}), and L1–L5 37% ({formatInrFromPaise(pkgC.levelPoolL1ToL5Paise)}) leave <strong>{formatInrFromPaise(pkgC.fundingDeltaPaise)}</strong> before legacy Rapid Money ({formatInrFromPaise(pkgC.legacyRapidMoneyReferencePaise)}) or optional L6 ({formatInrFromPaise(pkgC.l6PotentialPaise)}). Including legacy Rapid Money creates a shortfall of <strong>{formatInrFromPaise(pkgC.fundingDeltaWithLegacyRapidPaise)}</strong>. No funding source is invented.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 overflow-hidden">
            <div className="px-4 py-3 border-b border-[#c6a87b]/25 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#143f2c]">Package Financial Reconciliation (Base: Full Package BV)</h3>
              <span className="text-[11px] font-mono text-[#143f2c]/70">
                L1–L5: {APPROVED_LEVEL_RATES_BPS.slice(0, 5).map((l) => `L${l.level} ${l.rateBps / 100}%`).join(' · ')} = 37% (L6 6% disabled by default)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Allocation Component</th>
                    <th className="py-2.5 px-3 text-right">Package F (₹7,000)</th>
                    <th className="py-2.5 px-3 text-right">Package B (₹35,000)</th>
                    <th className="py-2.5 px-3 text-right">Package C (₹1,01,000)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efebe0] font-mono tabular-nums">
                  <tr><td className="py-2 px-3 font-sans font-semibold text-[#143f2c]">Full Package Price / BV</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.basePricePaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgB.basePricePaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgC.basePricePaise)}</td></tr>
                  <tr><td className="py-2 px-3 font-sans text-[#143f2c]/80">GST Amount</td><td className="py-2 px-3 text-right">Pending</td><td className="py-2 px-3 text-right">Pending</td><td className="py-2 px-3 text-right">Pending</td></tr>
                  <tr><td className="py-2 px-3 font-sans text-[#143f2c]/80">Direct Income (Sponsor)</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.directUplinePaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgB.directUplinePaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgC.directUplinePaise)}</td></tr>
                  <tr><td className="py-2 px-3 font-sans text-[#143f2c]/80">L1–L5 Default Active (37%, L7/L8 excluded)</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.levelPoolL1ToL5Paise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgB.levelPoolL1ToL5Paise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgC.levelPoolL1ToL5Paise)}</td></tr>
                  <tr><td className="py-2 px-3 font-sans text-[#143f2c]/80">Optional L6 (6%, Super Admin Disabled)</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.l6PotentialPaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgB.l6PotentialPaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgC.l6PotentialPaise)}</td></tr>
                  <tr><td className="py-2 px-3 font-sans text-[#143f2c]/80">Legacy Rapid Money Reference (Unconfirmed)</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.legacyRapidMoneyReferencePaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgB.legacyRapidMoneyReferencePaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgC.legacyRapidMoneyReferencePaise)}</td></tr>
                  <tr><td className="py-2 px-3 font-sans text-[#143f2c]/80">Product Entitlement (C 25% / B 25% / F 0% — separate)</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.productAllocationPaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgB.productAllocationPaise)}</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgC.productAllocationPaise)}</td></tr>
                  <tr className="bg-[#efebe0]/50 font-bold"><td className="py-2 px-3 font-sans">Remaining (Excl. Legacy Rapid &amp; L6)</td><td className="py-2 px-3 text-right">{formatInrFromPaise(pkgF.fundingDeltaPaise)}</td><td className="py-2 px-3 text-right text-emerald-800">{formatInrFromPaise(pkgB.fundingDeltaPaise)}</td><td className="py-2 px-3 text-right text-emerald-800">{formatInrFromPaise(pkgC.fundingDeltaPaise)}</td></tr>
                  <tr className="bg-slate-50 font-bold"><td className="py-2 px-3 font-sans">Reconciliation (Incl. Legacy Rapid, L1–L5)</td><td className="py-2 px-3 text-right text-stone-700">Ineligible (BV Carry-Fwd)</td><td className="py-2 px-3 text-right text-emerald-800">{formatInrFromPaise(pkgB.fundingDeltaWithLegacyRapidPaise)}</td><td className="py-2 px-3 text-right text-rose-700">{formatInrFromPaise(pkgC.fundingDeltaWithLegacyRapidPaise)}</td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Upgrade Delta Calculator */}
            <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-[#143f2c]">
                <ArrowRightLeft className="w-4 h-4 text-[#c6a87b]" />
                <span>Incremental Package Upgrade Calculator</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={upgradeFrom} onChange={(e) => setUpgradeFrom(e.target.value as AuthPackageCode)} className="border border-slate-300 rounded-lg px-2.5 py-2 font-semibold">
                  <option value="F">From F (₹7,000)</option>
                  <option value="B">From B (₹35,000)</option>
                </select>
                <select value={upgradeTo} onChange={(e) => setUpgradeTo(e.target.value as AuthPackageCode)} className="border border-slate-300 rounded-lg px-2.5 py-2 font-semibold">
                  <option value="B">To B (₹35,000)</option>
                  <option value="C">To C (₹1,01,000)</option>
                </select>
              </div>
              {!upgradeDelta.valid ? (
                <p className="text-rose-700">{upgradeDelta.error}</p>
              ) : (
                <div className="space-y-1.5 font-mono bg-[#efebe0]/50 rounded-xl p-3">
                  <div className="flex justify-between"><span className="font-sans">Incremental BV:</span><strong>{formatInrFromPaise(upgradeDelta.incrementalBvPaise)}</strong></div>
                  <div className="flex justify-between"><span className="font-sans">Additional Product Entitlement (25%):</span><strong>{formatInrFromPaise(upgradeDelta.incrementalProductAllocationPaise)}</strong></div>
                  <div className="flex justify-between"><span className="font-sans">Incremental Direct:</span><strong>{formatInrFromPaise(upgradeDelta.incrementalDirectPaise)}</strong></div>
                  <div className="flex justify-between"><span className="font-sans">Incremental Rebate:</span><strong>{formatInrFromPaise(upgradeDelta.incrementalRebatePaise)}</strong></div>
                  <div className="flex justify-between"><span className="font-sans">Incremental L1–L6 Max Pool (43%):</span><strong>{formatInrFromPaise(upgradeDelta.incrementalLevelPoolL1ToL5Paise)}</strong></div>
                </div>
              )}
            </div>

            {/* Option A WTBV & Gated Duke Extra */}
            <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between font-bold text-[#143f2c]">
                <span>Whole Team BV Bonus (Option A — 1%)</span>
                <span className="text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded font-semibold flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Pending Funding
                </span>
              </div>
              <label className="block">
                <span className="text-[#143f2c]/70">Eligible Whole Team BV (INR)</span>
                <input
                  type="number"
                  min={0}
                  value={sampleWtbvInr}
                  onChange={(e) => setSampleWtbvInr(Number(e.target.value) || 0)}
                  className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-1.5 font-mono font-bold"
                />
              </label>
              <div className="font-mono bg-[#efebe0]/50 rounded-xl p-3 space-y-1">
                <div className="flex justify-between"><span className="font-sans">1% Gross Bonus:</span><strong>{formatInrFromPaise(wtbvPreview.grossPaise)}</strong></div>
                <div className="flex justify-between"><span className="font-sans">10% TDS (demo):</span><strong>{formatInrFromPaise(wtbvPreview.tdsPaise)}</strong></div>
                <div className="flex justify-between"><span className="font-sans">Net (when funded):</span><strong>{formatInrFromPaise(wtbvPreview.netPaise)}</strong></div>
              </div>
              <div className="pt-2 border-t border-[#c6a87b]/25 flex justify-between text-[11px] text-[#143f2c]/80">
                <span>Duke Extra (₹1.65 Cr × 1% — <strong>Disabled</strong>):</span>
                <strong className="font-mono">{formatInrFromPaise(dukeExtraPreview.grossPaise)} gross / {formatInrFromPaise(dukeExtraPreview.netPaise)} net</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 12-DUKE HEAD TREE BUILDER */}
      {tab === 'head_tree' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#143f2c]">Select Individual Duke Head Members ({headMembers.length}/12)</h3>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={headSearch}
                onChange={(e) => setHeadSearch(e.target.value)}
                placeholder="Search by Member ID or name..."
                className="w-full border border-slate-300 rounded-lg pl-8 pr-3 py-2 text-xs"
              />
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#efebe0] border border-[#d8d1c2] rounded-xl">
              {filteredHeadCandidates.length === 0 ? (
                <p className="p-4 text-center text-slate-500">No members found. Add or import members first.</p>
              ) : (
                filteredHeadCandidates.slice(0, 60).map((c) => {
                  const selected = headMembers.some((h) => h.customerId === c.id);
                  return (
                    <label key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[#efebe0]/40 cursor-pointer">
                      <span className="flex items-center gap-2 min-w-0">
                        <input type="checkbox" checked={selected} onChange={() => toggleHeadMember(c)} />
                        <span className="font-mono font-bold text-[#143f2c]">{c.serialNumber}</span>
                        <span className="truncate text-[#143f2c]/80">{c.name}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#c6a87b] font-bold shrink-0">Pkg {c.category}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#143f2c]">Visual Head Tree Order</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setHeadPreviewOpen((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#c6a87b] text-[#143f2c] font-semibold cursor-pointer"
                >
                  {headPreviewOpen ? 'Edit' : 'Preview'}
                </button>
                <button
                  type="button"
                  onClick={saveHeadTree}
                  className="px-3 py-1.5 rounded-lg bg-[#143f2c] text-[#efebe0] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[#c6a87b]" /> Save Tree
                </button>
              </div>
            </div>
            {headMembers.length === 0 ? (
              <p className="p-6 text-center text-slate-500 border border-dashed border-[#c6a87b]/50 rounded-xl">
                Select up to 12 Duke Members individually from the left list. No member is ever placed automatically.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {headMembers.map((h, idx) => (
                  <div key={h.customerId} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#efebe0]/60 border border-[#c6a87b]/30">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#143f2c] text-[#c6a87b] font-mono font-bold text-[11px] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#143f2c]">{h.userNumber}</div>
                        <div className="text-[11px] text-[#143f2c]/70 truncate">{h.name}</div>
                      </div>
                    </div>
                    {!headPreviewOpen && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => moveHeadMember(idx, -1)} className="p-1 rounded hover:bg-white cursor-pointer" title="Move Up"><ArrowUp className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => moveHeadMember(idx, 1)} className="p-1 rounded hover:bg-white cursor-pointer" title="Move Down"><ArrowDown className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => setHeadMembers((p) => p.filter((x) => x.customerId !== h.customerId).map((x, i) => ({ ...x, sequence: i + 1 })))} className="p-1 rounded hover:bg-rose-50 text-rose-600 cursor-pointer" title="Remove"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: RANK CHALLENGE TRACKER */}
      {tab === 'rank_challenges' && (
        <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold text-sm text-[#143f2c]">Rolling 3-Month Rank Challenges</h3>
            <div className="flex gap-2">
              <select
                value={selectedRankCustomer?.id || ''}
                onChange={(e) => setRankMemberId(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5 font-semibold"
              >
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.serialNumber} — {c.name} ({c.category})
                  </option>
                ))}
              </select>
              <input
                type="month"
                value={rankMonthKey}
                onChange={(e) => setRankMonthKey(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono"
              />
            </div>
          </div>

          {!rankEvaluation ? (
            <p className="text-slate-500 py-6 text-center">No active members available yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Rank Target</th>
                    <th className="py-2.5 px-3">Required</th>
                    <th className="py-2.5 px-3 text-right">Achieved</th>
                    <th className="py-2.5 px-3 text-right">Remaining</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efebe0]">
                  {rankEvaluation.challengeRows.map((row) => (
                    <tr key={row.rankTarget}>
                      <td className="py-2.5 px-3 font-bold text-[#143f2c]">{row.rankTarget}</td>
                      <td className="py-2.5 px-3">{row.requiredDisplay}</td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {row.metricType === 'direct_members'
                          ? `${row.achievedValue} members`
                          : formatInrFromPaise(row.achievedValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {row.metricType === 'direct_members'
                          ? `${row.remainingValue} members`
                          : formatInrFromPaise(row.remainingValue)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            row.status === 'achieved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {row.status === 'achieved' ? 'Achieved' : 'Pending'}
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

      {/* TAB 4: MUTUALLY EXCLUSIVE PERSONAL / TEAM GPG MANAGER */}
      {tab === 'gpg_manager' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-3">
            <h3 className="font-bold text-sm text-[#143f2c]">Record Admin/Counter GPG Renewal (Mutually Exclusive)</h3>
            <p className="text-[11px] text-[#143f2c]/70">
              Only ONE active GPG type per member: <strong>Personal ₹2,500</strong> (41% = ₹1,025 gross, ₹922.50 net) OR <strong>Team ₹4,500</strong> (41% = ₹1,845 gross, ₹1,660.50 net) OR <strong>None</strong>. Unused product entitlement stays safe if renewal stops.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={gpgCustomerId || activeCustomers[0]?.id || ''}
                onChange={(e) => setGpgCustomerId(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-2"
              >
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>{c.serialNumber} — {c.name}</option>
                ))}
              </select>
              <input type="month" value={gpgMonthKey} onChange={(e) => setGpgMonthKey(e.target.value)} className="border border-slate-300 rounded-lg px-2.5 py-2 font-mono" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['personal', 'team', 'none'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setGpgType(t);
                    setGpgAmount(t === 'team' ? 4001 : t === 'personal' ? 2001 : 0);
                  }}
                  className={`py-2 rounded-lg font-bold border cursor-pointer ${
                    gpgType === t
                      ? 'bg-[#143f2c] text-[#efebe0] border-[#143f2c]'
                      : 'bg-white text-[#143f2c] border-slate-300'
                  }`}
                >
                  {t === 'personal' ? 'Personal ₹2,500' : t === 'team' ? 'Team ₹4,500' : 'None ₹0'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" value={gpgAmount} onChange={(e) => setGpgAmount(Number(e.target.value) || 0)} placeholder="Amount received (INR)" className="border border-slate-300 rounded-lg px-2.5 py-2 font-mono" />
              <input type="text" value={gpgTxId} onChange={(e) => setGpgTxId(e.target.value)} placeholder="Counter Tx / Receipt ID" className="border border-slate-300 rounded-lg px-2.5 py-2" />
              <input type="date" value={gpgRenewalDate} onChange={(e) => setGpgRenewalDate(e.target.value)} className="border border-slate-300 rounded-lg px-2.5 py-2 font-mono" />
              <input type="date" value={gpgExpiryDate} onChange={(e) => setGpgExpiryDate(e.target.value)} className="border border-slate-300 rounded-lg px-2.5 py-2 font-mono" />
            </div>
            <div className="p-3 rounded-xl bg-[#efebe0]/60 font-mono space-y-1">
              <div className="flex justify-between"><span className="font-sans">Active Rate:</span><strong>{AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps / 100}%</strong></div>
              <div className="flex justify-between"><span className="font-sans">Gross GPG Income:</span><strong>{formatInrFromPaise(gpgPreview.gpgGrossPaise)}</strong></div>
              <div className="flex justify-between"><span className="font-sans">10% TDS (demo):</span><strong>{formatInrFromPaise(gpgPreview.gpgTdsPaise)}</strong></div>
              <div className="flex justify-between text-emerald-900"><span className="font-sans font-bold">Net GPG (added to Total Net):</span><strong>{formatInrFromPaise(gpgPreview.gpgNetPaise)}</strong></div>
            </div>
            <button
              type="button"
              onClick={handleSaveGpgRecord}
              className="w-full py-2.5 bg-[#143f2c] text-[#efebe0] rounded-xl font-bold cursor-pointer"
            >
              Confirm &amp; Save GPG Renewal
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-[#c6a87b]/35 p-4 space-y-3">
            <h3 className="font-bold text-sm text-[#143f2c]">Recorded GPG Renewals ({gpgRecords.length})</h3>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#efebe0]">
              {gpgRecords.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No counter GPG renewals recorded yet.</p>
              ) : (
                gpgRecords.map((r) => (
                  <div key={`${r.customerId}-${r.monthKey}`} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-[#143f2c]">{r.userNumber} · {r.name}</div>
                      <div className="text-[11px] text-[#143f2c]/65 font-mono">{r.monthKey} · Tx: {r.transactionId} · Exp: {r.expiryDate}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#efebe0] font-bold text-[#143f2c] uppercase text-[10px]">
                      {r.activeGpgType} ₹{r.amountReceivedInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
