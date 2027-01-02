/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Unified Authoritative Operations Panel
 *
 * Consumes ONLY src/utils/elevaAuthoritativeEngine.ts (single source of truth
 * shared with the Express/PostgreSQL backend). Zero duplicate calculation formulas.
 */

import React, { useMemo, useState } from 'react';
import {
  APPROVED_LEVEL_RATES_BPS,
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_MATRIX_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  ELEVA_RANK_SPECS,
  buildMonthlyRunIdempotencyKey,
  calculateAuthoritativeIncomeSheet,
  calculateAuthoritativePackageSplit,
  canGenerateMonthlyToken,
  evaluateAuthoritativeGpg,
  formatInrFromPaise,
  inrToPaise,
  type AuthPackageCode,
  type ElevaRankCode,
  type SeniorOverrideCandidate,
} from '../../../utils/elevaAuthoritativeEngine';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import { INITIAL_CLOTHING_PRODUCTS } from '../../../data/clothingSeed';
import { safeStorage } from '../../../utils/safeStorage';
import {
  Calculator,
  CalendarClock,
  CheckCircle2,
  Eye,
  PackageCheck,
  Plus,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';

type OpsTab = 'engine_calc' | 'gpg_benefit' | 'monthly_tokens' | 'package_products';

export interface AuthoritativeOperationsPanelProps {
  environment: 'production' | 'sandbox';
  backendMode: 'postgres_live' | 'local_indexeddb';
  monthKey: string;
}

interface LocalGpgRenewalEntry {
  id: string;
  accountId: string;
  memberLabel: string;
  monthKey: string;
  personalPaidInr: number;
  teamPaidInr: number;
  gpgRatePercent: number;
  shirtIssued: boolean;
  pantIssued: boolean;
  updatedAt: string;
}

interface LocalMonthlyRunEntry {
  id: string;
  idempotencyKey: string;
  monthKey: string;
  runType: 'token_generation' | 'month_end_close';
  runDate: string;
  status: 'generated' | 'closed';
  companyReserveInr: number;
  createdAt: string;
}

interface PackageProductBundleRow {
  id: string;
  bundleName?: string;
  packageCode: AuthPackageCode;
  assignedCustomerId?: string;
  productId: string;
  productName: string;
  sku: string;
  size: string;
  colour: string;
  quantityPcs: number;
  unitRate?: number;
  gstPercent?: number;
  isActive?: boolean;
  status: 'pending' | 'issued';
}

const PACKAGE_BASE_LIMIT_INR: Record<AuthPackageCode, number> = {
  C: 101000,
  B: 35000,
  F: 7000,
};

const PACKAGE_DEFAULT_GST_PCT: Record<AuthPackageCode, number> = {
  C: 12,
  B: 12,
  F: 0,
};

const DEFAULT_SENIORS: SeniorOverrideCandidate[] = [
  { accountId: 'SR-001', label: 'Senior A (Active & Present)', isSeniorS: true, isActive: true, isPresent: true },
  { accountId: 'SR-002', label: 'Senior B (Active & Present)', isSeniorS: true, isActive: true, isPresent: true },
  { accountId: 'SR-003', label: 'Senior C (Inactive)', isSeniorS: true, isActive: false, isPresent: true },
];

// Derived strictly from Owner-approved engine rates (L1–L5 = 5/10/8/7/7 = 37% default; L6 disabled by default)
const DEFAULT_LEVEL_RATES: Array<{ level: number; bvInr: number; ratePct: number }> =
  APPROVED_LEVEL_RATES_BPS.slice(0, 5).map((r, idx) => ({
    level: r.level,
    bvInr: [35000, 35000, 35000, 35000, 35000][idx] ?? 0,
    ratePct: r.rateBps / 100,
  }));

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = safeStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const AuthoritativeOperationsPanel: React.FC<AuthoritativeOperationsPanelProps> = ({
  environment,
  backendMode,
  monthKey,
}) => {
  const { customers, products } = useClothingWholesale();
  const catalogSource = useMemo(
    () => (products.length > 0 ? products : INITIAL_CLOTHING_PRODUCTS).filter((p) => p.isActive !== false),
    [products]
  );

  const [tab, setTab] = useState<OpsTab>('engine_calc');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Scoped storage keys (strictly isolate Production vs Sandbox)
  const gpgStorageKey = `eleva_auth_gpg_renewals_${environment}`;
  const runsStorageKey = `eleva_auth_monthly_runs_${environment}`;
  const bundlesStorageKey = `eleva_auth_pkg_bundles_${environment}`;
  const gpgRateStorageKey = `eleva_auth_gpg_rate_pct_${environment}`;

  // ---------------------------------------------------------------------------
  // TAB 1: Authoritative Income & Senior 2% Calculator
  // ---------------------------------------------------------------------------
  const [calcAccountId, setCalcAccountId] = useState<string>(customers[0]?.serialNumber || 'ELV-C-001');
  const [calcPkg, setCalcPkg] = useState<AuthPackageCode>('C');
  const [calcRank, setCalcRank] = useState<ElevaRankCode>('PRE_MARQUESS');
  const [calcEligibleBvInr, setCalcEligibleBvInr] = useState<number>(68000);
  const [calcCarryBvInr, setCalcCarryBvInr] = useState<number>(0);
  const [calcGpgPersonalInr, setCalcGpgPersonalInr] = useState<number>(2001);
  const [calcGpgTeamInr, setCalcGpgTeamInr] = useState<number>(0);
  const [calcTdsPct, setCalcTdsPct] = useState<number>(0);
  const [calcLevels, setCalcLevels] = useState(DEFAULT_LEVEL_RATES);
  const [calcSeniors, setCalcSeniors] = useState<SeniorOverrideCandidate[]>(DEFAULT_SENIORS);
  const [serverVerifyStatus, setServerVerifyStatus] = useState<string | null>(null);
  const [verifyingServer, setVerifyingServer] = useState(false);

  const [configuredGpgRatePct, setConfiguredGpgRatePct] = useState<number>(() =>
    readJson<number>(gpgRateStorageKey, AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps / 100)
  );

  const packageSplit = useMemo(
    () =>
      calculateAuthoritativePackageSplit({
        packageCode: calcPkg,
        eligibleBvPaise: inrToPaise(calcEligibleBvInr),
      }),
    [calcPkg, calcEligibleBvInr]
  );

  const incomeSheet = useMemo(
    () =>
      calculateAuthoritativeIncomeSheet({
        accountId: calcAccountId || 'ELV-MEMBER',
        monthKey,
        packageCode: calcPkg,
        rankCode: calcRank,
        directPartnerBvPaise: inrToPaise(calcEligibleBvInr),
        levelBvPaise: calcLevels.map((l) => ({
          level: l.level,
          bvPaise: inrToPaise(l.bvInr),
          rateBps: Math.round(l.ratePct * 100),
        })),
        gpgPersonalPaidPaise: inrToPaise(calcGpgPersonalInr),
        gpgTeamPaidPaise: inrToPaise(calcGpgTeamInr),
        gpgRateBps: Math.round(configuredGpgRatePct * 100),
        tdsRateBps: Math.round(calcTdsPct * 100),
        uplineSeniors: calcSeniors,
        carriedForwardBvPaise: inrToPaise(calcCarryBvInr),
      }),
    [
      calcAccountId,
      monthKey,
      calcPkg,
      calcRank,
      calcEligibleBvInr,
      calcLevels,
      calcGpgPersonalInr,
      calcGpgTeamInr,
      configuredGpgRatePct,
      calcTdsPct,
      calcSeniors,
      calcCarryBvInr,
    ]
  );

  const handleVerifyOnBackend = async () => {
    setVerifyingServer(true);
    setServerVerifyStatus(null);
    try {
      const resp = await fetch('/api/admin/calculator/authoritative', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageCode: calcPkg,
          eligibleBvPaise: inrToPaise(calcEligibleBvInr),
          sheet: {
            accountId: calcAccountId,
            monthKey,
            packageCode: calcPkg,
            rankCode: calcRank,
            directPartnerBvPaise: inrToPaise(calcEligibleBvInr),
            levelBvPaise: calcLevels.map((l) => ({
              level: l.level,
              bvPaise: inrToPaise(l.bvInr),
              rateBps: Math.round(l.ratePct * 100),
            })),
            gpgPersonalPaidPaise: inrToPaise(calcGpgPersonalInr),
            gpgTeamPaidPaise: inrToPaise(calcGpgTeamInr),
            gpgRateBps: Math.round(configuredGpgRatePct * 100),
            tdsRateBps: Math.round(calcTdsPct * 100),
            uplineSeniors: calcSeniors,
            carriedForwardBvPaise: inrToPaise(calcCarryBvInr),
          },
        }),
      });
      if (resp.status === 401 || resp.status === 403) {
        setServerVerifyStatus('Backend requires active Admin session to execute server-side verification.');
      } else if (resp.status === 503) {
        setServerVerifyStatus('PostgreSQL not configured on this runtime; showing exact shared-engine calculation.');
      } else if (resp.ok) {
        const data = await resp.json();
        const serverNet = data?.incomeSheet?.netPayableToMemberPaise;
        const match = serverNet === incomeSheet.netPayableToMemberPaise;
        setServerVerifyStatus(
          match
            ? `Backend verified exact match: ${formatInrFromPaise(serverNet)} net payable.`
            : `Server responded: ${formatInrFromPaise(serverNet ?? 0)}.`
        );
      } else {
        setServerVerifyStatus(`Backend verification returned HTTP ${resp.status}.`);
      }
    } catch {
      setServerVerifyStatus('Could not reach backend verification route.');
    } finally {
      setVerifyingServer(false);
    }
  };

  // ---------------------------------------------------------------------------
  // TAB 2: GPG Personal/Team Renewal & Max 1 Shirt + 1 Pant Entitlement
  // ---------------------------------------------------------------------------
  const [gpgEntries, setGpgEntries] = useState<LocalGpgRenewalEntry[]>(() =>
    readJson<LocalGpgRenewalEntry[]>(gpgStorageKey, [])
  );
  const [gpgMemberId, setGpgMemberId] = useState<string>(customers[0]?.id || 'MEM-001');
  const [gpgPersonalInput, setGpgPersonalInput] = useState<number>(2001);
  const [gpgTeamInput, setGpgTeamInput] = useState<number>(0);

  const saveGpgEntries = (next: LocalGpgRenewalEntry[]) => {
    setGpgEntries(next);
    safeStorage.setItem(gpgStorageKey, JSON.stringify(next));
  };

  const handleSaveGpgRate = (nextPct: number) => {
    const clean = Math.max(0, Math.min(100, Number(nextPct) || 0));
    setConfiguredGpgRatePct(clean);
    safeStorage.setItem(gpgRateStorageKey, JSON.stringify(clean));
    setNotice({ type: 'ok', text: `GPG calculation rate updated to ${clean.toFixed(2)}% for ${environment.toUpperCase()}.` });
  };

  const handleRecordGpgRenewal = () => {
    const member = customers.find((c) => c.id === gpgMemberId);
    const accountId = member?.serialNumber || gpgMemberId.trim();
    if (!accountId) {
      setNotice({ type: 'err', text: 'Select or enter a valid member ID.' });
      return;
    }
    const existing = gpgEntries.find((e) => e.accountId === accountId && e.monthKey === monthKey);
    const personalTotal = (existing?.personalPaidInr || 0) + Math.max(0, Number(gpgPersonalInput) || 0);
    const teamTotal = (existing?.teamPaidInr || 0) + Math.max(0, Number(gpgTeamInput) || 0);
    const entry: LocalGpgRenewalEntry = {
      id: existing?.id || `gpg-${accountId}-${monthKey}`,
      accountId,
      memberLabel: member ? `${member.serialNumber} · ${member.name}` : accountId,
      monthKey,
      personalPaidInr: personalTotal,
      teamPaidInr: teamTotal,
      gpgRatePercent: configuredGpgRatePct,
      shirtIssued: existing?.shirtIssued || false,
      pantIssued: existing?.pantIssued || false,
      updatedAt: new Date().toISOString(),
    };
    const next = [entry, ...gpgEntries.filter((e) => e.id !== entry.id)];
    saveGpgEntries(next);
    const ev = evaluateAuthoritativeGpg({
      accountId,
      monthKey,
      personalPaidPaise: inrToPaise(personalTotal),
      teamPaidPaise: inrToPaise(teamTotal),
      gpgRateBps: Math.round(configuredGpgRatePct * 100),
    });
    setNotice({
      type: 'ok',
      text: `Saved GPG renewal for ${accountId} (${monthKey}). Entitlement capped strictly at ${ev.shirtEntitlementQty} Shirt + ${ev.pantEntitlementQty} Pant.`,
    });
  };

  const handleToggleGarmentIssued = (entryId: string, garment: 'shirt' | 'pant') => {
    const next = gpgEntries.map((e) =>
      e.id === entryId
        ? {
            ...e,
            shirtIssued: garment === 'shirt' ? !e.shirtIssued : e.shirtIssued,
            pantIssued: garment === 'pant' ? !e.pantIssued : e.pantIssued,
            updatedAt: new Date().toISOString(),
          }
        : e
    );
    saveGpgEntries(next);
  };

  // ---------------------------------------------------------------------------
  // TAB 3: Monthly Token Generation (15th Rule) & Month-End Closing
  // ---------------------------------------------------------------------------
  const [runDate, setRunDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [monthlyRuns, setMonthlyRuns] = useState<LocalMonthlyRunEntry[]>(() =>
    readJson<LocalMonthlyRunEntry[]>(runsStorageKey, [])
  );

  const tokenGate = useMemo(() => canGenerateMonthlyToken(runDate, monthKey), [runDate, monthKey]);
  const tokenIdemKey = buildMonthlyRunIdempotencyKey({
    environment,
    monthKey,
    runType: 'token_generation',
  });
  const closeIdemKey = buildMonthlyRunIdempotencyKey({
    environment,
    monthKey,
    runType: 'month_end_close',
  });

  const handleExecuteMonthlyRun = (runType: 'token_generation' | 'month_end_close') => {
    const idemKey = buildMonthlyRunIdempotencyKey({ environment, monthKey, runType });
    if (monthlyRuns.some((r) => r.idempotencyKey === idemKey)) {
      setNotice({ type: 'err', text: `Duplicate blocked: ${idemKey} already exists for ${monthKey}.` });
      return;
    }
    if (runType === 'token_generation' && !tokenGate.allowed) {
      setNotice({ type: 'err', text: tokenGate.reason });
      return;
    }
    const nextRun: LocalMonthlyRunEntry = {
      id: `run-${Date.now()}`,
      idempotencyKey: idemKey,
      monthKey,
      runType,
      runDate,
      status: runType === 'token_generation' ? 'generated' : 'closed',
      companyReserveInr: incomeSheet.companyReserveRedirectedPaise / 100,
      createdAt: new Date().toISOString(),
    };
    const next = [nextRun, ...monthlyRuns];
    setMonthlyRuns(next);
    safeStorage.setItem(runsStorageKey, JSON.stringify(next));
    setNotice({
      type: 'ok',
      text: `${runType === 'token_generation' ? 'Monthly token generated' : 'Month-end closed'} with key ${idemKey}.`,
    });
  };

  // ---------------------------------------------------------------------------
  // TAB 4: Package Product Quantities (Pcs, Size, Colour, SKU)
  // ---------------------------------------------------------------------------
  const [bundles, setBundles] = useState<PackageProductBundleRow[]>(() =>
    readJson<PackageProductBundleRow[]>(bundlesStorageKey, [])
  );
  const [bundlePkg, setBundlePkg] = useState<AuthPackageCode>('C');
  const [bundleName, setBundleName] = useState<string>('');
  const [bundleCustomerId, setBundleCustomerId] = useState<string>('');
  const [bundleProductId, setBundleProductId] = useState<string>(catalogSource[0]?.id || '');
  const [bundleSize, setBundleSize] = useState<string>('40');
  const [bundleColour, setBundleColour] = useState<string>('');
  const [bundleQty, setBundleQty] = useState<number>(1);
  const [bundleRate, setBundleRate] = useState<string>('');
  const [bundleGstPct, setBundleGstPct] = useState<number>(12);
  const [bundleActive, setBundleActive] = useState<boolean>(true);
  const [editingBundleId, setEditingBundleId] = useState<string | null>(null);
  const [previewBundleKey, setPreviewBundleKey] = useState<string | null>(null);

  const selectedCatalogProduct = catalogSource.find((p) => p.id === bundleProductId);

  const handleSelectBundleProduct = (nextProdId: string) => {
    setBundleProductId(nextProdId);
    const prod = catalogSource.find((p) => p.id === nextProdId);
    if (prod) {
      const realRate =
        prod.sellingPrice && prod.sellingPrice > 0
          ? prod.sellingPrice
          : prod.categoryPrices?.cat1 || prod.categoryPrices?.cat2 || prod.categoryPrices?.cat3 || 0;
      setBundleRate(realRate > 0 ? String(realRate) : '');
    } else {
      setBundleRate('');
    }
  };

  const saveBundles = (next: PackageProductBundleRow[]) => {
    setBundles(next);
    safeStorage.setItem(bundlesStorageKey, JSON.stringify(next));
  };

  const resetBundleForm = () => {
    setEditingBundleId(null);
    setBundleName('');
    setBundleCustomerId('');
    setBundleSize('40');
    setBundleColour('');
    setBundleQty(1);
    setBundleRate('');
    setBundleGstPct(PACKAGE_DEFAULT_GST_PCT[bundlePkg]);
    setBundleActive(true);
  };

  const handleAddBundleRow = () => {
    const prod = catalogSource.find((p) => p.id === bundleProductId);
    if (!prod) {
      setNotice({ type: 'err', text: 'Select an existing catalogue product first. No dummy products are allowed.' });
      return;
    }
    const parsedRate = Number(bundleRate);
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setNotice({ type: 'err', text: 'Enter a valid individual unit rate (₹ > 0, excluding GST).' });
      return;
    }
    const qty = Math.max(1, Math.round(Number(bundleQty) || 1));
    const gstPct = Math.max(0, Number(bundleGstPct) || 0);
    const row: PackageProductBundleRow = {
      id: editingBundleId || `bnd-${Date.now()}`,
      bundleName: bundleName.trim() || `Package ${bundlePkg} Bundle`,
      packageCode: bundlePkg,
      assignedCustomerId: bundleCustomerId.trim() || undefined,
      productId: prod.id,
      productName: prod.name,
      sku: prod.sku,
      size: bundleSize.trim() || 'Free',
      colour: bundleColour.trim() || 'Standard',
      quantityPcs: qty,
      unitRate: parsedRate,
      gstPercent: gstPct,
      isActive: bundleActive,
      status: editingBundleId
        ? bundles.find((b) => b.id === editingBundleId)?.status || 'pending'
        : 'pending',
    };
    const next = editingBundleId
      ? bundles.map((b) => (b.id === editingBundleId ? row : b))
      : [row, ...bundles];
    saveBundles(next);
    const baseTotal = qty * parsedRate;
    const gstAmt = Math.round(baseTotal * gstPct) / 100;
    const invoiceTotal = baseTotal + gstAmt;
    setNotice({
      type: 'ok',
      text: `${editingBundleId ? 'Updated' : 'Added'} ${qty} pc(s) of ${row.sku} @ ₹${parsedRate.toLocaleString('en-IN')} (Base ₹${baseTotal.toLocaleString('en-IN')} + ${gstPct}% GST ₹${gstAmt.toLocaleString('en-IN')} = ₹${invoiceTotal.toLocaleString('en-IN')}) for Package ${bundlePkg}.`,
    });
    resetBundleForm();
  };

  const handleEditBundleRow = (row: PackageProductBundleRow) => {
    setEditingBundleId(row.id);
    setBundleName(row.bundleName || '');
    setBundlePkg(row.packageCode);
    setBundleCustomerId(row.assignedCustomerId || '');
    setBundleProductId(row.productId);
    setBundleSize(row.size);
    setBundleColour(row.colour);
    setBundleQty(row.quantityPcs);
    setBundleRate(row.unitRate !== undefined ? String(row.unitRate) : '');
    setBundleGstPct(row.gstPercent ?? PACKAGE_DEFAULT_GST_PCT[row.packageCode]);
    setBundleActive(row.isActive !== false);
  };

  const packageBundleTotals = useMemo(() => {
    const map: Record<AuthPackageCode, { pcs: number; totalInr: number; gstInr: number; activeCount: number }> = {
      C: { pcs: 0, totalInr: 0, gstInr: 0, activeCount: 0 },
      B: { pcs: 0, totalInr: 0, gstInr: 0, activeCount: 0 },
      F: { pcs: 0, totalInr: 0, gstInr: 0, activeCount: 0 },
    };
    for (const row of bundles) {
      if (row.isActive === false) continue;
      const base = row.quantityPcs * (row.unitRate || 0);
      const gstPct = row.gstPercent ?? PACKAGE_DEFAULT_GST_PCT[row.packageCode];
      map[row.packageCode].pcs += row.quantityPcs;
      map[row.packageCode].totalInr += base;
      map[row.packageCode].gstInr += Math.round(base * gstPct) / 100;
      map[row.packageCode].activeCount += 1;
    }
    return map;
  }, [bundles]);

  const previewRows = useMemo(() => {
    if (!previewBundleKey) return [];
    return bundles.filter((b) => `${b.packageCode}::${b.bundleName || `Package ${b.packageCode}`}` === previewBundleKey);
  }, [bundles, previewBundleKey]);

  const monthGpgRows = gpgEntries.filter((e) => e.monthKey === monthKey);

  return (
    <div className="space-y-4 text-xs">
      {/* Header Strip */}
      <div className="bg-[#143f2c] text-[#efebe0] rounded-2xl p-4 sm:p-5 border border-[#c6a87b]/40 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold tracking-tight text-[#efebe0]">
            Authoritative Matrix {DEFAULT_MATRIX_WIDTH}×{DEFAULT_MATRIX_DEPTH}, GPG, Senior 2% & Package Operations
          </h3>
          <p className="text-[11px] text-[#efebe0]/80 mt-0.5">
            Single shared integer-paise engine · Pre-Margin = Pre-Marquess (R44%) · Marquess rolling 3-mo BV ≥ ₹15,50,000 · Senior S 2% per eligible upline on same original income
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
          <span className="text-[#c6a87b]">ENV: {environment.toUpperCase()}</span>
          <span className="text-[#efebe0]/70">·</span>
          <span className={backendMode === 'postgres_live' ? 'text-emerald-300' : 'text-amber-300'}>
            {backendMode === 'postgres_live' ? 'PG Sync Ready' : 'Local Storage Mode (PG Unset)'}
          </span>
        </div>
      </div>

      {/* Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#d8d1c2] pb-2">
        {[
          { id: 'engine_calc' as OpsTab, label: 'Authoritative Income & Senior 2%', icon: Calculator },
          { id: 'gpg_benefit' as OpsTab, label: 'GPG Renewal & 1 Shirt / 1 Pant', icon: Shirt },
          { id: 'monthly_tokens' as OpsTab, label: 'Monthly Tokens (15th) & Closing', icon: CalendarClock },
          { id: 'package_products' as OpsTab, label: 'Package Product Quantities', icon: PackageCheck },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setNotice(null);
              }}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'bg-[#143f2c] text-[#efebe0]'
                  : 'text-[#143f2c] hover:bg-[#efebe0]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-[11px] font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-rose-50 border-rose-300 text-rose-950'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: AUTHORITATIVE INCOME & SENIOR 2% CALCULATOR                    */}
      {/* ===================================================================== */}
      {tab === 'engine_calc' && (
        <div className="space-y-4">
          {/* Category Split Reference */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-sm text-[#143f2c]">
                  Category {calcPkg} Package Split — {AUTHORITATIVE_CATEGORY_RULES[calcPkg].name}
                </h4>
                <p className="text-[11px] text-slate-600">{AUTHORITATIVE_CATEGORY_RULES[calcPkg].notes}</p>
              </div>
              <div className="flex items-center gap-1.5">
                {(['C', 'B', 'F'] as AuthPackageCode[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setCalcPkg(code);
                      if (code === 'C') setCalcRank('COUNT');
                      if (code === 'B') setCalcRank('BARON');
                      if (code === 'F') setCalcRank('FRANCHISE');
                    }}
                    className={`px-3.5 py-1.5 rounded-lg font-bold cursor-pointer ${
                      calcPkg === code ? 'bg-[#143f2c] text-[#efebe0]' : 'bg-[#efebe0] text-[#143f2c]'
                    }`}
                  >
                    Cat {code}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {[
                ['Base Price (Excl. GST)', formatInrFromPaise(packageSplit.basePricePaise)],
                ['Rapid Money (Buyer)', formatInrFromPaise(packageSplit.rapidMoneyPaise)],
                [
                  `Product (${(packageSplit.productAllocationBps / 100).toFixed(0)}%)`,
                  formatInrFromPaise(packageSplit.productAllocationPaise),
                ],
                ['Direct Upline (Sponsor)', formatInrFromPaise(packageSplit.directUplinePaise)],
                ['Reserve / Hold', formatInrFromPaise(packageSplit.unallocatedReservePaise)],
                ['Commission Eligible', packageSplit.commissionEligible ? 'YES' : 'NO (Upgrade F→B/C)'],
              ].map(([label, value]) => (
                <div key={label} className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                  <div className="text-[10px] text-slate-500 font-semibold">{label}</div>
                  <div className="font-mono tabular-nums font-bold text-[#143f2c] mt-0.5">{value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Inputs + Live Senior 2% Overrides */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 space-y-3">
              <h4 className="font-bold text-sm text-[#143f2c]">Income Sheet Parameters</h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Member Account ID</label>
                  <input
                    value={calcAccountId}
                    onChange={(e) => setCalcAccountId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Rank (Pre-Margin = Pre-Marquess)</label>
                  <select
                    value={calcRank}
                    onChange={(e) => setCalcRank(e.target.value as ElevaRankCode)}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-semibold"
                  >
                    {ELEVA_RANK_SPECS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label} ({(r.rateBps / 100).toFixed(0)}%)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Eligible Base BV (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={calcEligibleBvInr}
                    onChange={(e) => setCalcEligibleBvInr(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Carry-Forward BV (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={calcCarryBvInr}
                    onChange={(e) => setCalcCarryBvInr(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">GPG Personal Paid (₹ / ₹2,500)</label>
                  <input
                    type="number"
                    min={0}
                    value={calcGpgPersonalInr}
                    onChange={(e) => setCalcGpgPersonalInr(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">GPG Team Paid (₹ / ₹4,500)</label>
                  <input
                    type="number"
                    min={0}
                    value={calcGpgTeamInr}
                    onChange={(e) => setCalcGpgTeamInr(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">TDS Rate % (Pending Approval)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.01}
                    value={calcTdsPct}
                    onChange={(e) => setCalcTdsPct(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">GPG Rate % (Default 41%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={configuredGpgRatePct}
                    onChange={(e) => handleSaveGpgRate(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              {/* Matrix L1-L5 Editable Table */}
              <div className="pt-2">
                <div className="text-[11px] font-bold text-[#143f2c] mb-1.5">
                  Matrix Levels L1–L{DEFAULT_MATRIX_DEPTH} (BV & Rate %)
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {calcLevels.map((lvl, idx) => (
                    <div key={lvl.level} className="p-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg space-y-1">
                      <div className="text-[10px] font-bold text-[#143f2c]">L{lvl.level}</div>
                      <input
                        type="number"
                        min={0}
                        value={lvl.bvInr}
                        onChange={(e) =>
                          setCalcLevels((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, bvInr: Number(e.target.value) } : row))
                          )
                        }
                        className="w-full px-1.5 py-1 bg-white border border-[#d8d1c2] rounded font-mono text-[10px] tabular-nums"
                        title={`L${lvl.level} BV`}
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        value={lvl.ratePct}
                        onChange={(e) =>
                          setCalcLevels((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, ratePct: Number(e.target.value) } : row))
                          )
                        }
                        className="w-full px-1.5 py-1 bg-white border border-[#d8d1c2] rounded font-mono text-[10px] tabular-nums"
                        title={`L${lvl.level} Rate %`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Senior Override S (2% Multi-Senior) */}
            <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm text-[#143f2c]">Senior (S) 2% Override Chain</h4>
                  <p className="text-[11px] text-slate-600">
                    Each eligible Senior (S + Active + Present) earns 2% of the SAME original lower-rank generated income.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setCalcSeniors((prev) => [
                      ...prev,
                      {
                        accountId: `SR-00${prev.length + 1}`,
                        label: `Senior ${prev.length + 1}`,
                        isSeniorS: true,
                        isActive: true,
                        isPresent: true,
                      },
                    ])
                  }
                  className="px-2.5 py-1.5 bg-[#efebe0] hover:bg-[#c6a87b]/40 text-[#143f2c] font-bold rounded-lg flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Senior
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                      <th className="p-2">Senior</th>
                      <th className="p-2 text-center">S</th>
                      <th className="p-2 text-center">Active</th>
                      <th className="p-2 text-center">Present</th>
                      <th className="p-2 text-right">2% Override</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calcSeniors.map((sr, idx) => {
                      const line = incomeSheet.seniorOverrides.lines.find((l) => l.seniorAccountId === sr.accountId);
                      return (
                        <tr key={sr.accountId} className="border-b border-slate-100">
                          <td className="p-2 font-mono font-bold text-[#143f2c]">{sr.accountId}</td>
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={sr.isSeniorS}
                              onChange={(e) =>
                                setCalcSeniors((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, isSeniorS: e.target.checked } : row))
                                )
                              }
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={sr.isActive}
                              onChange={(e) =>
                                setCalcSeniors((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, isActive: e.target.checked } : row))
                                )
                              }
                            />
                          </td>
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={sr.isPresent}
                              onChange={(e) =>
                                setCalcSeniors((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, isPresent: e.target.checked } : row))
                                )
                              }
                            />
                          </td>
                          <td className="p-2 text-right font-mono tabular-nums font-bold">
                            {formatInrFromPaise(line?.overrideAmountPaise || 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Reconciliation Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                <div className="p-2.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-xl">
                  <div className="text-[10px] text-slate-500">Generated Income</div>
                  <div className="font-mono tabular-nums font-bold text-[#143f2c]">
                    {formatInrFromPaise(incomeSheet.grossGeneratedIncomePaise)}
                  </div>
                </div>
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <div className="text-[10px] text-emerald-800">Net Member Payable</div>
                  <div className="font-mono tabular-nums font-bold text-emerald-950">
                    {formatInrFromPaise(incomeSheet.netPayableToMemberPaise)}
                  </div>
                </div>
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl">
                  <div className="text-[10px] text-amber-800">Company Reserve</div>
                  <div className="font-mono tabular-nums font-bold text-amber-950">
                    {formatInrFromPaise(incomeSheet.companyReserveRedirectedPaise)}
                  </div>
                </div>
                <div className="p-2.5 bg-[#143f2c] text-[#efebe0] rounded-xl">
                  <div className="text-[10px] text-[#c6a87b]">Senior 2% Total</div>
                  <div className="font-mono tabular-nums font-bold">
                    {formatInrFromPaise(incomeSheet.seniorOverrides.totalOverridePaise)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-800">
                  <ShieldCheck className="w-4 h-4" />
                  {incomeSheet.reconciled ? 'Reconciled (Δ ₹0.00)' : 'Mismatch Detected'}
                </span>
                <button
                  type="button"
                  disabled={verifyingServer}
                  onClick={() => void handleVerifyOnBackend()}
                  className="px-3 py-1.5 bg-[#143f2c] text-[#efebe0] font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifyingServer ? 'animate-spin' : ''}`} />
                  Verify via Backend API
                </button>
              </div>
              {serverVerifyStatus && (
                <div className="text-[11px] text-slate-700 bg-[#f7f4ec] border border-[#d8d1c2] p-2.5 rounded-lg">
                  {serverVerifyStatus}
                </div>
              )}
            </div>
          </div>

          {/* Level-wise Breakdown Table */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 space-y-2">
            <h4 className="font-bold text-sm text-[#143f2c]">
              Level-Wise Breakdown ({incomeSheet.rankLabel} · GPG {incomeSheet.gpg.isQualified ? 'Qualified' : 'Not Qualified'} · Benefit: {incomeSheet.gpg.shirtEntitlementQty} Shirt + {incomeSheet.gpg.pantEntitlementQty} Pant)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                    <th className="p-2">Level</th>
                    <th className="p-2 text-right">BV</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Generated</th>
                    <th className="p-2 text-right">Payable</th>
                    <th className="p-2 text-right">Company Reserve</th>
                    <th className="p-2">Audit Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {incomeSheet.levelBreakdown.map((row) => (
                    <tr key={row.level} className="border-b border-slate-100">
                      <td className="p-2 font-mono font-bold">L{row.level}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{formatInrFromPaise(row.bvPaise)}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{(row.rateBps / 100).toFixed(2)}%</td>
                      <td className="p-2 text-right font-mono tabular-nums">{formatInrFromPaise(row.generatedIncomePaise)}</td>
                      <td className="p-2 text-right font-mono tabular-nums font-bold text-emerald-800">
                        {formatInrFromPaise(row.payableToMemberPaise)}
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums font-bold text-amber-800">
                        {formatInrFromPaise(row.companyReservePaise)}
                      </td>
                      <td className="p-2 text-slate-600">{row.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: GPG PERSONAL / TEAM RENEWAL & MAX 1 SHIRT + 1 PANT             */}
      {/* ===================================================================== */}
      {tab === 'gpg_benefit' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-sm text-[#143f2c]">
                  Record GPG Renewal — {monthKey}
                </h4>
                <p className="text-[11px] text-slate-600">
                  Separate routes: Personal ₹2,500 (41% = ₹1,025) OR Team ₹4,500 (41% = ₹1,845) @ {configuredGpgRatePct.toFixed(2)}% (Admin configurable). Even when BOTH routes complete, each member receives strictly 1 Shirt + 1 Pant per month.
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-semibold text-[#143f2c]">GPG Rate %:</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={configuredGpgRatePct}
                  onChange={(e) => handleSaveGpgRate(Number(e.target.value))}
                  className="w-20 px-2 py-1 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Member</label>
                {customers.length > 0 ? (
                  <select
                    value={gpgMemberId}
                    onChange={(e) => setGpgMemberId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-semibold"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.serialNumber} · {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={gpgMemberId}
                    onChange={(e) => setGpgMemberId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono"
                    placeholder="ELV-001"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Add Personal GPG (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={gpgPersonalInput}
                  onChange={(e) => setGpgPersonalInput(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Add Team GPG (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={gpgTeamInput}
                  onChange={(e) => setGpgTeamInput(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={handleRecordGpgRenewal}
                className="min-h-[38px] px-4 py-2 bg-[#143f2c] text-[#efebe0] font-bold rounded-lg cursor-pointer"
              >
                Save GPG Renewal
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 space-y-2">
            <h4 className="font-bold text-sm text-[#143f2c]">
              Monthly GPG Product Entitlements ({monthKey}) — {monthGpgRows.length} Member(s)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                    <th className="p-2">Member</th>
                    <th className="p-2 text-right">Personal (₹2,500)</th>
                    <th className="p-2 text-right">Team (₹4,500)</th>
                    <th className="p-2">GPG Status</th>
                    <th className="p-2">Allowed Benefit</th>
                    <th className="p-2">Shirt Issued</th>
                    <th className="p-2">Pant Issued</th>
                  </tr>
                </thead>
                <tbody>
                  {monthGpgRows.map((entry) => {
                    const ev = evaluateAuthoritativeGpg({
                      accountId: entry.accountId,
                      monthKey: entry.monthKey,
                      personalPaidPaise: inrToPaise(entry.personalPaidInr),
                      teamPaidPaise: inrToPaise(entry.teamPaidInr),
                      gpgRateBps: Math.round(entry.gpgRatePercent * 100),
                    });
                    return (
                      <tr key={entry.id} className="border-b border-slate-100">
                        <td className="p-2 font-semibold text-[#143f2c]">{entry.memberLabel}</td>
                        <td className="p-2 text-right font-mono tabular-nums">₹{entry.personalPaidInr.toLocaleString('en-IN')}</td>
                        <td className="p-2 text-right font-mono tabular-nums">₹{entry.teamPaidInr.toLocaleString('en-IN')}</td>
                        <td className="p-2 font-bold">
                          {ev.isQualified ? (
                            <span className="text-emerald-800">
                              QUALIFIED ({ev.personalQualified && ev.teamQualified ? 'Both' : ev.personalQualified ? 'Personal' : 'Team'})
                            </span>
                          ) : (
                            <span className="text-amber-800">Not Qualified → Reserve</span>
                          )}
                        </td>
                        <td className="p-2 font-mono font-bold text-[#143f2c]">
                          {ev.shirtEntitlementQty} Shirt + {ev.pantEntitlementQty} Pant
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            disabled={!ev.isQualified}
                            onClick={() => handleToggleGarmentIssued(entry.id, 'shirt')}
                            className="underline font-semibold cursor-pointer disabled:opacity-40"
                          >
                            {entry.shirtIssued ? 'Issued' : 'Pending'}
                          </button>
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            disabled={!ev.isQualified}
                            onClick={() => handleToggleGarmentIssued(entry.id, 'pant')}
                            className="underline font-semibold cursor-pointer disabled:opacity-40"
                          >
                            {entry.pantIssued ? 'Issued' : 'Pending'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {monthGpgRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-4 text-center text-slate-500">
                        No GPG renewals logged for {monthKey} yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: MONTHLY TOKEN GENERATION (15TH RULE) & CLOSING                 */}
      {/* ===================================================================== */}
      {tab === 'monthly_tokens' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Execution Date (Same-Month 15th Rule)</label>
                <input
                  type="date"
                  value={runDate}
                  onChange={(e) => setRunDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono"
                />
              </div>
              <div className="p-2.5 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg text-[11px]">
                <div className="font-bold text-[#143f2c]">
                  Token Window: {tokenGate.allowed ? 'OPEN' : 'LOCKED'}
                </div>
                <div className="text-slate-600 mt-0.5">{tokenGate.reason}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleExecuteMonthlyRun('token_generation')}
                  className="min-h-[38px] px-3.5 py-2 bg-[#143f2c] text-[#efebe0] font-bold rounded-lg cursor-pointer"
                >
                  Generate Monthly Token
                </button>
                <button
                  type="button"
                  onClick={() => handleExecuteMonthlyRun('month_end_close')}
                  className="min-h-[38px] px-3.5 py-2 bg-[#c6a87b] text-[#143f2c] font-bold rounded-lg cursor-pointer"
                >
                  Run Month-End Close
                </button>
              </div>
            </div>

            <div className="text-[11px] font-mono text-slate-600 space-y-0.5 bg-[#f7f4ec] p-3 rounded-xl border border-[#d8d1c2]">
              <div>Token Idempotency Key: <strong>{tokenIdemKey}</strong></div>
              <div>Month-End Close Key: <strong>{closeIdemKey}</strong></div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                    <th className="p-2">Month</th>
                    <th className="p-2">Run Type</th>
                    <th className="p-2">Date</th>
                    <th className="p-2">Idempotency Key</th>
                    <th className="p-2 text-right">Company Reserve</th>
                    <th className="p-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyRuns.map((run) => (
                    <tr key={run.id} className="border-b border-slate-100">
                      <td className="p-2 font-mono">{run.monthKey}</td>
                      <td className="p-2 font-semibold uppercase">{run.runType}</td>
                      <td className="p-2 font-mono">{run.runDate}</td>
                      <td className="p-2 font-mono text-slate-600">{run.idempotencyKey}</td>
                      <td className="p-2 text-right font-mono tabular-nums">
                        ₹{run.companyReserveInr.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-2 font-bold uppercase text-emerald-800">{run.status}</td>
                    </tr>
                  ))}
                  {monthlyRuns.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-4 text-center text-slate-500">
                        No monthly token or closing runs executed yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: PACKAGE PRODUCT QUANTITIES                                     */}
      {/* ===================================================================== */}
      {tab === 'package_products' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 sm:p-5 space-y-3">
            <h4 className="font-bold text-sm text-[#143f2c]">Assign Catalogue Products & Quantities to Package Bundles</h4>
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Package</label>
                <select
                  value={bundlePkg}
                  onChange={(e) => {
                    const nextPkg = e.target.value as AuthPackageCode;
                    setBundlePkg(nextPkg);
                    setBundleGstPct(PACKAGE_DEFAULT_GST_PCT[nextPkg]);
                  }}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-bold"
                >
                  <option value="C">C / Count (₹1,01,000 + 12% GST)</option>
                  <option value="B">B / Baron (₹35,000 + 12% GST)</option>
                  <option value="F">F / Franchise (₹7,000 + 0% GST)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Product</label>
                <select
                  value={bundleProductId}
                  onChange={(e) => handleSelectBundleProduct(e.target.value)}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg"
                >
                  <option value="">
                    {catalogSource.length === 0 ? 'No active catalogue products — add real products first' : 'Select real catalogue product…'}
                  </option>
                  {catalogSource.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Size / Colour</label>
                <div className="flex gap-1">
                  <input
                    value={bundleSize}
                    onChange={(e) => setBundleSize(e.target.value)}
                    placeholder="Size"
                    className="w-1/2 px-2 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg"
                  />
                  <input
                    value={bundleColour}
                    onChange={(e) => setBundleColour(e.target.value)}
                    placeholder="Colour"
                    className="w-1/2 px-2 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Qty / Rate (₹ ex-GST)</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={1}
                    value={bundleQty}
                    onChange={(e) => setBundleQty(Number(e.target.value))}
                    placeholder="Qty"
                    className="w-2/5 px-2 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={bundleRate}
                    onChange={(e) => setBundleRate(e.target.value)}
                    placeholder="Rate ₹"
                    className="w-3/5 px-2 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleAddBundleRow}
                  disabled={catalogSource.length === 0}
                  className="flex-1 min-h-[38px] px-4 py-2 bg-[#143f2c] disabled:bg-slate-400 text-[#efebe0] font-bold rounded-lg cursor-pointer disabled:cursor-not-allowed"
                >
                  {editingBundleId ? 'Update' : 'Add Item'}
                </button>
                {editingBundleId && (
                  <button
                    type="button"
                    onClick={resetBundleForm}
                    className="min-h-[38px] px-3 py-2 border border-[#d8d1c2] text-[#143f2c] font-semibold rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3 pt-3 border-t border-[#d8d1c2]/70">
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Bundle Name</label>
                <input
                  value={bundleName}
                  onChange={(e) => setBundleName(e.target.value)}
                  placeholder={`e.g. Package ${bundlePkg} Seasonal Assortment`}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Assign to Customer (Optional)</label>
                <select
                  value={bundleCustomerId}
                  onChange={(e) => setBundleCustomerId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg"
                >
                  <option value="">All eligible Package {bundlePkg} customers</option>
                  {customers
                    .filter((c) => c.category === bundlePkg)
                    .map((c) => (
                      <option key={c.id} value={c.serialNumber || c.id}>
                        {c.serialNumber || c.id} · {c.businessName || c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex gap-2">
                <div className="w-1/2">
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">GST %</label>
                  <select
                    value={bundleGstPct}
                    onChange={(e) => setBundleGstPct(Number(e.target.value))}
                    className="w-full px-2.5 py-2 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg font-mono"
                  >
                    <option value={0}>0% (F)</option>
                    <option value={5}>5%</option>
                    <option value={12}>12% (C/B)</option>
                    <option value={18}>18%</option>
                  </select>
                </div>
                <div className="w-1/2">
                  <label className="block text-[11px] font-semibold text-[#143f2c] mb-1">Visibility</label>
                  <button
                    type="button"
                    onClick={() => setBundleActive((v) => !v)}
                    className={`w-full px-2.5 py-2 rounded-lg font-bold border cursor-pointer ${
                      bundleActive
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-slate-100 border-slate-300 text-slate-600'
                    }`}
                  >
                    {bundleActive ? 'Active' : 'Inactive'}
                  </button>
                </div>
              </div>
              <div className="flex items-end">
                {(() => {
                  const base = Math.max(1, Math.round(Number(bundleQty) || 1)) * (Number(bundleRate) || 0);
                  const gst = Math.round(base * bundleGstPct) / 100;
                  const finalInv = base + gst;
                  return (
                    <div className="w-full px-3 py-2 rounded-lg bg-[#efebe0] border border-[#c6a87b]/40 text-[11px] text-[#143f2c] space-y-0.5">
                      <div className="flex justify-between">
                        <span>Base (ex-GST):</span>
                        <strong className="font-mono tabular-nums">₹{base.toLocaleString('en-IN')}</strong>
                      </div>
                      <div className="flex justify-between text-[10px] text-[#143f2c]/75">
                        <span>GST ({bundleGstPct}%) / Invoice:</span>
                        <strong className="font-mono tabular-nums">
                          ₹{gst.toLocaleString('en-IN')} / ₹{finalInv.toLocaleString('en-IN')}
                        </strong>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {selectedCatalogProduct && (
              <p className="text-[11px] text-[#143f2c]/70 mt-2">
                Selected live stock: <strong className="font-mono tabular-nums">{selectedCatalogProduct.totalStock} {selectedCatalogProduct.unit}</strong> · GST is calculated separately and does not consume Purchase Limit.
              </p>
            )}
          </div>

          {/* Package Limit vs Bundle Totals Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['C', 'B', 'F'] as AuthPackageCode[]).map((code) => {
              const limit = PACKAGE_BASE_LIMIT_INR[code];
              const used = packageBundleTotals[code];
              const remaining = limit - used.totalInr;
              const invoiceTotal = used.totalInr + used.gstInr;
              const label = code === 'C' ? 'Count' : code === 'B' ? 'Baron' : 'Franchise';
              return (
                <div key={code} className="bg-white border border-[#d8d1c2] rounded-xl p-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <strong className="text-[#143f2c]">{code} / {label}</strong>
                    <span className="font-mono tabular-nums text-[#143f2c]/75">Limit ₹{limit.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex items-baseline justify-between text-xs font-mono tabular-nums">
                    <span className="font-bold text-[#143f2c]">₹{used.totalInr.toLocaleString('en-IN')}</span>
                    <span className={`text-[11px] ${remaining < 0 ? 'text-rose-700 font-bold' : 'text-emerald-800'}`}>
                      {remaining < 0 ? `Over ₹${Math.abs(remaining).toLocaleString('en-IN')}` : `Left ₹${remaining.toLocaleString('en-IN')}`}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {used.pcs} active pc(s) · GST ₹{used.gstInr.toLocaleString('en-IN')} · Final ₹{invoiceTotal.toLocaleString('en-IN')}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 overflow-x-auto">
            {bundles.length === 0 ? (
              <p className="text-center text-xs text-slate-500 py-6">
                No product bundles saved yet. Add real products from Admin → Products, then build and assign bundles here.
              </p>
            ) : (
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#efebe0] text-[#143f2c] text-left">
                    <th className="p-2">Bundle</th>
                    <th className="p-2">Pkg / Customer</th>
                    <th className="p-2">SKU · Product</th>
                    <th className="p-2">Size / Colour</th>
                    <th className="p-2 text-right">Pcs</th>
                    <th className="p-2 text-right">Base (₹)</th>
                    <th className="p-2 text-right">GST</th>
                    <th className="p-2 text-right">Final (₹)</th>
                    <th className="p-2">Active</th>
                    <th className="p-2">Dispatch</th>
                    <th className="p-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {bundles.map((row) => {
                    const rate = row.unitRate || 0;
                    const lineTotal = row.quantityPcs * rate;
                    const gstPct = row.gstPercent ?? PACKAGE_DEFAULT_GST_PCT[row.packageCode];
                    const gstAmt = Math.round(lineTotal * gstPct) / 100;
                    const finalAmt = lineTotal + gstAmt;
                    const active = row.isActive !== false;
                    const bKey = `${row.packageCode}::${row.bundleName || `Package ${row.packageCode}`}`;
                    return (
                      <tr key={row.id} className={`border-b border-slate-100 ${active ? '' : 'opacity-55 bg-slate-50/70'}`}>
                        <td className="p-2 font-semibold text-[#143f2c]">{row.bundleName || `Package ${row.packageCode}`}</td>
                        <td className="p-2 font-mono">
                          <span className="font-bold">{row.packageCode}</span>
                          {row.assignedCustomerId && <span className="block text-[10px] text-slate-500">{row.assignedCustomerId}</span>}
                        </td>
                        <td className="p-2">
                          <span className="font-mono text-[10px] text-slate-500 block">{row.sku}</span>
                          <span className="font-semibold text-[#143f2c]">{row.productName}</span>
                        </td>
                        <td className="p-2">{row.size} / {row.colour}</td>
                        <td className="p-2 text-right font-mono tabular-nums font-bold">{row.quantityPcs}</td>
                        <td className="p-2 text-right font-mono tabular-nums">₹{lineTotal.toLocaleString('en-IN')}</td>
                        <td className="p-2 text-right font-mono tabular-nums text-slate-600">{gstPct}%</td>
                        <td className="p-2 text-right font-mono tabular-nums font-bold text-[#143f2c]">₹{finalAmt.toLocaleString('en-IN')}</td>
                        <td className="p-2">
                          <button
                            type="button"
                            onClick={() =>
                              saveBundles(
                                bundles.map((b) =>
                                  b.id === row.id ? { ...b, isActive: b.isActive === false ? true : false } : b
                                )
                              )
                            }
                            className={`px-2 py-0.5 rounded font-bold text-[10px] cursor-pointer ${
                              active
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-200 text-slate-700 border border-slate-300'
                            }`}
                          >
                            {active ? 'Active' : 'Inactive'}
                          </button>
                        </td>
                        <td className="p-2">
                          <button
                            type="button"
                            onClick={() =>
                              saveBundles(
                                bundles.map((b) =>
                                  b.id === row.id ? { ...b, status: b.status === 'issued' ? 'pending' : 'issued' } : b
                                )
                              )
                            }
                            className={`underline font-bold cursor-pointer ${
                              row.status === 'issued' ? 'text-emerald-800' : 'text-amber-800'
                            }`}
                          >
                            {row.status === 'issued' ? 'Issued' : 'Pending'}
                          </button>
                        </td>
                        <td className="p-2 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setPreviewBundleKey(bKey)}
                            className="text-[#143f2c] hover:underline font-semibold cursor-pointer inline-flex items-center gap-0.5"
                            title="Customer-facing preview"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditBundleRow(row)}
                            className="text-[#143f2c] hover:underline font-semibold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => saveBundles(bundles.filter((b) => b.id !== row.id))}
                            className="text-rose-700 hover:text-rose-900 cursor-pointer"
                            title="Remove row"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Customer-Facing Bundle Preview Modal */}
          {previewBundleKey && previewRows.length > 0 && (() => {
            const first = previewRows[0];
            const visibleRows = previewRows.filter((r) => r.isActive !== false);
            const activeSub = visibleRows.reduce((s, r) => s + r.quantityPcs * (r.unitRate || 0), 0);
            const activeGst = visibleRows.reduce((s, r) => {
              const b = r.quantityPcs * (r.unitRate || 0);
              const pct = r.gstPercent ?? PACKAGE_DEFAULT_GST_PCT[r.packageCode];
              return s + Math.round(b * pct) / 100;
            }, 0);
            const pkgLimit = PACKAGE_BASE_LIMIT_INR[first.packageCode];
            const pkgLabel = first.packageCode === 'C' ? 'Count' : first.packageCode === 'B' ? 'Baron' : 'Franchise';
            return (
              <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
                <div className="bg-[#efebe0] border border-[#c6a87b] rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
                  <div className="flex items-start justify-between gap-3 border-b border-[#d8d1c2] pb-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[#143f2c]/70">
                        Customer-Facing Bundle Preview
                      </p>
                      <h4 className="text-lg font-bold text-[#143f2c]">
                        {first.bundleName || `Package ${first.packageCode} Bundle`}
                      </h4>
                      <p className="text-[11px] text-[#143f2c]/75">
                        Package {first.packageCode} / {pkgLabel} (Limit ₹{pkgLimit.toLocaleString('en-IN')})
                        {first.assignedCustomerId ? ` · Assigned to ${first.assignedCustomerId}` : ' · All eligible members'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewBundleKey(null)}
                      className="p-1.5 rounded-lg border border-[#d8d1c2] bg-white text-[#143f2c] cursor-pointer"
                      aria-label="Close preview"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {visibleRows.length === 0 ? (
                    <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
                      All items in this bundle are currently marked Inactive and hidden from customers.
                    </p>
                  ) : (
                    <div className="bg-white border border-[#d8d1c2] rounded-xl overflow-x-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-[#143f2c] text-[#efebe0] text-left">
                            <th className="p-2.5">Product</th>
                            <th className="p-2.5">Spec</th>
                            <th className="p-2.5 text-right">Qty</th>
                            <th className="p-2.5 text-right">Rate (ex-GST)</th>
                            <th className="p-2.5 text-right">GST %</th>
                            <th className="p-2.5 text-right">Line Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleRows.map((r) => {
                            const b = r.quantityPcs * (r.unitRate || 0);
                            const pct = r.gstPercent ?? PACKAGE_DEFAULT_GST_PCT[r.packageCode];
                            return (
                              <tr key={r.id} className="border-b border-slate-100">
                                <td className="p-2.5 font-semibold text-[#143f2c]">
                                  {r.productName}
                                  <span className="block font-mono text-[10px] text-slate-500">{r.sku}</span>
                                </td>
                                <td className="p-2.5 text-slate-600">{r.size} / {r.colour}</td>
                                <td className="p-2.5 text-right font-mono tabular-nums">{r.quantityPcs}</td>
                                <td className="p-2.5 text-right font-mono tabular-nums">₹{(r.unitRate || 0).toLocaleString('en-IN')}</td>
                                <td className="p-2.5 text-right font-mono tabular-nums">{pct}%</td>
                                <td className="p-2.5 text-right font-mono tabular-nums font-bold text-[#143f2c]">₹{b.toLocaleString('en-IN')}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="bg-white border border-[#d8d1c2] rounded-xl p-4 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Products Subtotal (ex-GST · counts against Purchase Limit)</span>
                      <strong className="font-mono tabular-nums text-[#143f2c]">₹{activeSub.toLocaleString('en-IN')}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">GST (billed separately from Purchase Limit)</span>
                      <strong className="font-mono tabular-nums text-[#143f2c]">₹{activeGst.toLocaleString('en-IN')}</strong>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[#d8d1c2] text-sm">
                      <strong className="text-[#143f2c]">Final Bundle Invoice Price</strong>
                      <strong className="font-mono tabular-nums text-[#143f2c]">₹{(activeSub + activeGst).toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
