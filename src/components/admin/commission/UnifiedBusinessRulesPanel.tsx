/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useClothingWholesale } from '../../../context/ClothingWholesaleContext';
import {
  BusinessRuleConfig,
  CustomerCategory,
  EntitlementProductQuotaRule,
  PackageRuleDefinition,
} from '../../../types';
import {
  createDefaultSevenLevelRankConfig,
  simulateUnifiedBusinessEngine,
  validatePackageSplit,
} from '../../../utils/businessEngine';
import {
  Sliders,
  Package,
  Award,
  GitFork,
  Coins,
  CalendarClock,
  Calculator,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Plus,
  Trash2,
  History,
  Save,
} from 'lucide-react';

const formatInr = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

export const UnifiedBusinessRulesPanel: React.FC = () => {
  const {
    businessRuleConfig,
    businessRuleHistory,
    commissionRuleConfig,
    products,
    saveBusinessRuleConfig,
  } = useClothingWholesale();

  const [draft, setDraft] = useState<BusinessRuleConfig>(() => businessRuleConfig);
  const [activePackageTab, setActivePackageTab] = useState<CustomerCategory>('C');
  const [simPackageType, setSimPackageType] = useState<CustomerCategory>('C');
  const [changeNotes, setChangeNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // SKU quota adder state
  const [selectedQuotaProductId, setSelectedQuotaProductId] = useState<string>('');
  const [quotaQty, setQuotaQty] = useState<number>(10);
  const [quotaLockedPrice, setQuotaLockedPrice] = useState<number>(0);

  useEffect(() => {
    setDraft(businessRuleConfig);
  }, [businessRuleConfig]);

  const currentPkg = draft.packages[activePackageTab];
  const pkgValidation = useMemo(() => validatePackageSplit(currentPkg), [currentPkg]);

  const simulation = useMemo(
    () =>
      simulateUnifiedBusinessEngine({
        packageType: simPackageType,
        businessRules: draft,
        commissionConfig: commissionRuleConfig,
      }),
    [simPackageType, draft, commissionRuleConfig]
  );

  const updatePackageField = <K extends keyof PackageRuleDefinition>(
    cat: CustomerCategory,
    field: K,
    value: PackageRuleDefinition[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      packages: {
        ...prev.packages,
        [cat]: {
          ...prev.packages[cat],
          [field]: value,
        },
      },
    }));
  };

  const handleAddSkuQuota = () => {
    const prod = products.find((p) => p.id === selectedQuotaProductId);
    if (!prod || quotaQty <= 0) return;
    const priceToLock = quotaLockedPrice > 0 ? quotaLockedPrice : prod.sellingPrice;
    const newEntry: EntitlementProductQuotaRule = {
      productId: prod.id,
      productName: prod.name,
      sku: prod.sku,
      maxQuantity: Math.max(1, Math.floor(quotaQty)),
      lockedUnitPrice: Math.max(0, priceToLock),
    };
    const existing = currentPkg.entitlementProductQuotas || [];
    const filtered = existing.filter((q) => q.productId !== prod.id);
    updatePackageField(activePackageTab, 'entitlementProductQuotas', [...filtered, newEntry]);
    setSelectedQuotaProductId('');
    setQuotaQty(10);
    setQuotaLockedPrice(0);
  };

  const handleRemoveSkuQuota = (productId: string) => {
    const filtered = (currentPkg.entitlementProductQuotas || []).filter(
      (q) => q.productId !== productId
    );
    updatePackageField(activePackageTab, 'entitlementProductQuotas', filtered);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!changeNotes.trim()) {
      setFeedback({
        type: 'error',
        text: 'Please enter a mandatory Change Reason / Audit Note before saving Unified Business Rules.',
      });
      return;
    }

    for (const cat of ['C', 'B', 'F'] as CustomerCategory[]) {
      const check = validatePackageSplit(draft.packages[cat]);
      if (!check.valid) {
        setFeedback({ type: 'error', text: check.error || `Invalid split in Package ${cat}.` });
        setActivePackageTab(cat);
        return;
      }
    }

    setSaving(true);
    try {
      const res = await saveBusinessRuleConfig({
        config: {
          ...draft,
          updatedBy: 'Admin',
          changeNotes: changeNotes.trim(),
        },
        actor: 'Admin',
        changeNotes: changeNotes.trim(),
      });
      if (!res.success) {
        setFeedback({ type: 'error', text: res.error || 'Failed to save unified business rules.' });
      } else {
        setChangeNotes('');
        setFeedback({
          type: 'success',
          text: `Saved Unified Business Rules v${res.config?.version} (Effective ${res.config?.effectiveDate}). Historical records remain locked to their original version.`,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#143f2c]" />
            <h3 className="text-sm font-bold text-[#143f2c]">
              Unified Business Rule Configurator (Single Source of Truth)
            </h3>
            <span className="px-2 py-0.5 rounded bg-[#efebe0] text-[#143f2c] font-mono text-[11px] font-bold">
              v{businessRuleConfig.version}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Admin controls for Packages F/B/C, F/B→C Upgrades, Permanent C Rank, GPG Monthly Rules, Non-Expiring Tokens & Monthly Release Schedule.
          </p>
        </div>
        <div className="text-[11px] text-slate-500 font-mono">
          Effective Date: <strong className="text-[#143f2c]">{draft.effectiveDate}</strong>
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

      <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* Left 2 cols: Rule Editors */}
        <div className="xl:col-span-2 space-y-5">
          {/* 1. PACKAGES F / B / C & UPGRADE POLICY */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d8d1c2] pb-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#143f2c]" />
                <h4 className="text-sm font-bold text-[#143f2c]">1. Packages (F, B, C) & Entitlement Price-Lock</h4>
              </div>
              <div className="flex items-center gap-1 bg-[#efebe0] p-1 rounded-xl">
                {(['C', 'B', 'F'] as CustomerCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActivePackageTab(cat)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg font-bold text-xs cursor-pointer transition-colors ${
                      activePackageTab === cat
                        ? 'bg-[#143f2c] text-white'
                        : 'text-[#26364A] hover:bg-white'
                    }`}
                  >
                    Package {cat}
                  </button>
                ))}
              </div>
            </div>

            {!pkgValidation.valid && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{pkgValidation.error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div className="sm:col-span-2 md:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Package Display Name</label>
                <input
                  type="text"
                  value={currentPkg.displayName}
                  onChange={(e) => updatePackageField(activePackageTab, 'displayName', e.target.value)}
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-slate-50 focus:bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Price Before GST (₹)</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={currentPkg.priceBeforeGst}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'priceBeforeGst', Number(e.target.value))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">GST %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={currentPkg.gstPercent}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'gstPercent', Number(e.target.value))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              {/* Binary BV Credit input hidden from active UI; underlying value preserved in draft */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Stock Cost Allocation (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={currentPkg.stockCostAllocation}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'stockCostAllocation', Number(e.target.value))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Commission Pool Allocation (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={currentPkg.commissionPoolAllocation}
                  onChange={(e) =>
                    updatePackageField(
                      activePackageTab,
                      'commissionPoolAllocation',
                      Number(e.target.value)
                    )
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Company Profit Allocation (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={currentPkg.companyProfitAllocation}
                  onChange={(e) =>
                    updatePackageField(
                      activePackageTab,
                      'companyProfitAllocation',
                      Number(e.target.value)
                    )
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Entitlement Max Value (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={currentPkg.entitlementMaxOrderValueNpr}
                  onChange={(e) =>
                    updatePackageField(
                      activePackageTab,
                      'entitlementMaxOrderValueNpr',
                      Number(e.target.value)
                    )
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentPkg.commissionEligible}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'commissionEligible', e.target.checked)
                  }
                />
                <span className="font-medium text-slate-700">Commission Eligible</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentPkg.rapidMoneyEligible}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'rapidMoneyEligible', e.target.checked)
                  }
                />
                <span className="font-medium text-slate-700">Rapid Money Eligible</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentPkg.allowUpgradeToC}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'allowUpgradeToC', e.target.checked)
                  }
                />
                <span className="font-medium text-slate-700">Allow Upgrade to C</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentPkg.upgradeToCRequiresDelta}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'upgradeToCRequiresDelta', e.target.checked)
                  }
                />
                <span className="font-medium text-slate-700">Charge Only Difference (Delta)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentPkg.entitlementPriceLockEnabled}
                  onChange={(e) =>
                    updatePackageField(activePackageTab, 'entitlementPriceLockEnabled', e.target.checked)
                  }
                />
                <span className="font-medium text-slate-700">Historical Price Lock Enabled</span>
              </label>
            </div>

            {/* Package SKU Quota Rules */}
            <div className="p-3 bg-[#efebe0]/70 border border-[#d8d1c2] rounded-xl space-y-2.5">
              <div className="font-bold text-[#143f2c]">
                Package {activePackageTab} Historical SKU Quotas & Locked Prices (Optional)
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] text-slate-600 mb-0.5">Garment SKU</label>
                  <select
                    value={selectedQuotaProductId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setSelectedQuotaProductId(pid);
                      const p = products.find((x) => x.id === pid);
                      if (p) setQuotaLockedPrice(p.sellingPrice);
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#d8d1c2] rounded-lg text-xs"
                  >
                    <option value="">-- Select Product --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} · {p.name} (₹{p.sellingPrice})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-24">
                  <label className="block text-[11px] text-slate-600 mb-0.5">Max Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={quotaQty}
                    onChange={(e) => setQuotaQty(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#d8d1c2] rounded-lg font-mono text-xs"
                  />
                </div>
                <div className="w-28">
                  <label className="block text-[11px] text-slate-600 mb-0.5">Locked Price</label>
                  <input
                    type="number"
                    min={0}
                    value={quotaLockedPrice}
                    onChange={(e) => setQuotaLockedPrice(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#d8d1c2] rounded-lg font-mono text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddSkuQuota}
                  disabled={!selectedQuotaProductId}
                  className="min-h-[34px] px-3 py-1.5 bg-[#c6a87b] hover:bg-[#143f2c] disabled:opacity-40 text-[#143f2c] hover:text-[#efebe0] font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Quota</span>
                </button>
              </div>
              {(currentPkg.entitlementProductQuotas || []).length > 0 && (
                <div className="space-y-1">
                  {(currentPkg.entitlementProductQuotas || []).map((q) => (
                    <div
                      key={q.productId}
                      className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-[#d8d1c2]"
                    >
                      <span>
                        <strong className="font-mono text-[#143f2c]">{q.sku}</strong> · {q.productName} — Max{' '}
                        <strong>{q.maxQuantity}</strong> pcs @ Locked ₹{q.lockedUnitPrice}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSkuQuota(q.productId)}
                        className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                        title="Remove SKU Quota"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 2. PERMANENT C RANK (SEPARATE FROM DEPTH LEVEL) */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between border-b border-[#d8d1c2] pb-2.5">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-600" />
                <h4 className="text-sm font-bold text-[#143f2c]">
                  2. Permanent C Rank Qualification (Separate from Tree Depth Level)
                </h4>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={draft.cRank.enabled}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, cRank: { ...p.cRank, enabled: e.target.checked } }))
                  }
                />
                <span>Enabled</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Option 1: Direct C Referrals
                </label>
                <input
                  type="number"
                  min={1}
                  value={draft.cRank.option1DirectCCount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      cRank: { ...p.cRank, option1DirectCCount: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Option 2: Direct C Count
                </label>
                <input
                  type="number"
                  min={1}
                  value={draft.cRank.option2DirectCCount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      cRank: { ...p.cRank, option2DirectCCount: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Option 2: Upgraded F/B Count
                </label>
                <input
                  type="number"
                  min={1}
                  value={draft.cRank.option2DirectFBCount}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      cRank: { ...p.cRank, option2DirectFBCount: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.cRank.permanentNoDemotion}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      cRank: { ...p.cRank, permanentNoDemotion: e.target.checked },
                    }))
                  }
                />
                <span>Permanent Once Achieved (No Demotion Ever)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.cRank.countUpgradedFbWhenC}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      cRank: { ...p.cRank, countUpgradedFbWhenC: e.target.checked },
                    }))
                  }
                />
                <span>Count Direct F/B Upgraded to C</span>
              </label>
            </div>
          </div>

          {/* Binary L/R configuration UI intentionally hidden from active screens; draft.binary values remain preserved unchanged on save */}

          {/* 3. GPG, TOKENS & RELEASE SCHEDULE */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 border-b border-[#d8d1c2] pb-2.5">
              <Coins className="w-4 h-4 text-emerald-600" />
              <h4 className="text-sm font-bold text-[#143f2c]">
                3. GPG Monthly Pool, Non-Expiring Tokens & Monthly Release Schedule
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  GPG Qualification Target (₹/mo)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.gpg.monthlyQualificationTargetInr}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      gpg: { ...p.gpg, monthlyQualificationTargetInr: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">GPG Calc Method</label>
                <select
                  value={draft.gpg.calculationMethod}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      gpg: {
                        ...p.gpg,
                        calculationMethod: e.target.value as 'percentage' | 'fixed_amount',
                      },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl bg-white"
                >
                  <option value="percentage">Percentage of Pool (%)</option>
                  <option value="fixed_amount">Fixed Bonus Amount (₹)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {draft.gpg.calculationMethod === 'percentage' ? 'GPG Bonus (%)' : 'GPG Fixed (₹)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={
                    draft.gpg.calculationMethod === 'percentage'
                      ? draft.gpg.bonusPercentOfCommissionPool
                      : draft.gpg.fixedMonthlyBonusInr
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft((p) => ({
                      ...p,
                      gpg:
                        p.gpg.calculationMethod === 'percentage'
                          ? { ...p.gpg, bonusPercentOfCommissionPool: val }
                          : { ...p.gpg, fixedMonthlyBonusInr: val },
                    }));
                  }}
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">INR Value Per Token (₹)</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={draft.token.inrPerToken}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      token: { ...p.token, inrPerToken: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Auto-Issue % on Monthly Release
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={draft.token.autoIssuePercentOfReleasedNet}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      token: { ...p.token, autoIssuePercentOfReleasedNet: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Monthly Release Day (1–28)</label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={draft.release.monthlyReleaseDay}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      release: { ...p.release, monthlyReleaseDay: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-slate-700">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.gpg.switchAppliesNextMonthOnly}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      gpg: { ...p.gpg, switchAppliesNextMonthOnly: e.target.checked },
                    }))
                  }
                />
                <span>GPG Mode Switch Applies Next Month Only (No Retroactive Clawback)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.token.nonExpiring}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      token: { ...p.token, nonExpiring: e.target.checked },
                    }))
                  }
                />
                <span>Tokens Never Expire</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.release.requireAdminApprovalBeforeRelease}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      release: { ...p.release, requireAdminApprovalBeforeRelease: e.target.checked },
                    }))
                  }
                />
                <span>Require Admin Approval Before Monthly Release</span>
              </label>
            </div>
          </div>

          {/* 4. CONFIGURABLE 7-LEVEL RANK STRUCTURE & SEPARATED ELIGIBILITY */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d8d1c2] pb-2.5">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#c6a87b]" />
                <h4 className="text-sm font-bold text-[#143f2c]">
                  4. 7-Level Rank Structure & Qualification Separation
                </h4>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#efebe0] border border-[#d8d1c2] text-[10px] font-semibold text-[#143f2c]">
                Franchise Excluded From Rank Count
              </span>
            </div>

            <div className="overflow-x-auto border border-[#d8d1c2] rounded-xl">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-[#143f2c] text-[#efebe0] uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="py-2 px-3">Rank</th>
                    <th className="py-2 px-3 text-right">Purchase Req.</th>
                    <th className="py-2 px-3 text-center">GST %</th>
                    <th className="py-2 px-3 text-center">Rank %</th>
                    <th className="py-2 px-3 text-center">GPG %</th>
                    <th className="py-2 px-3 text-center">BV %</th>
                    <th className="py-2 px-3 text-center">Counts in Rank?</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {createDefaultSevenLevelRankConfig().map((r) => (
                    <tr key={r.key} className={r.key === 'franchise' ? 'bg-[#efebe0]/60' : 'hover:bg-[#efebe0]/30'}>
                      <td className="py-2 px-3">
                        <div className="font-bold text-[#143f2c]">{r.displayName}</div>
                        {r.configurableNote && (
                          <div className="text-[10px] text-amber-800">{r.configurableNote}</div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {r.purchaseRequirementInr > 0 ? formatInr(r.purchaseRequirementInr) : 'Configurable'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono">{r.gstPercent > 0 ? `${r.gstPercent}%` : '—'}</td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-[#143f2c]">{r.rankPercent}%</td>
                      <td className="py-2 px-3 text-center font-mono">{r.gpgPercent > 0 ? `${r.gpgPercent}%` : '—'}</td>
                      <td className="py-2 px-3 text-center font-mono">{r.bvPercent > 0 ? `${r.bvPercent}%` : '—'}</td>
                      <td className="py-2 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            r.countsInRankQualification
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {r.countsInRankQualification ? 'Yes' : 'Excluded'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[#143f2c]">
              <div className="p-2.5 bg-[#efebe0]/55 rounded-xl border border-[#d8d1c2]">
                <strong className="block">Separate Eligibility Flags</strong>
                <span className="text-slate-600 text-[10px]">
                  rankQualified, countQualified (X4C), commissionEligible (B/C), r44Qualified (4 unique valid C), and activeRenewalStatus are evaluated independently.
                </span>
              </div>
              <div className="p-2.5 bg-[#efebe0]/55 rounded-xl border border-[#d8d1c2]">
                <strong className="block">Empty Matrix Positions</strong>
                <span className="text-slate-600 text-[10px]">
                  Level 1 defaults to 5% (configurable). Absent/empty positions are never paid and are flagged for Admin review.
                </span>
              </div>
              <div className="p-2.5 bg-[#efebe0]/55 rounded-xl border border-[#d8d1c2]">
                <strong className="block">GPG Monthly Renewal Split</strong>
                <span className="text-slate-600 text-[10px]">
                  Personal vs Team modes track separate Income Allocation and Product Allocation buckets (prices & split % await owner sign-off).
                </span>
              </div>
            </div>
          </div>

          {/* Save Footer */}
          <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5 text-[#143f2c]" />
                  <span>Effective Date</span>
                </label>
                <input
                  type="date"
                  value={draft.effectiveDate}
                  onChange={(e) => setDraft((p) => ({ ...p, effectiveDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Mandatory Change Reason / Audit Summary *
                </label>
                <input
                  type="text"
                  value={changeNotes}
                  onChange={(e) => setChangeNotes(e.target.value)}
                  placeholder="e.g. Updated Package B entitlement ceiling & release schedule"
                  className="w-full px-3 py-2 border border-[#d8d1c2] rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-50 text-white font-bold rounded-xl flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving Unified Rules...' : `Save Unified Rules (Next v${(businessRuleConfig.version || 1) + 1})`}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right col: 1:1 LIVE SIMULATION PREVIEW */}
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-4 shadow-2xs space-y-4 sticky top-20">
          <div className="flex items-center justify-between border-b border-[#d8d1c2] pb-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[#143f2c]" />
              <h4 className="text-sm font-bold text-[#143f2c]">1:1 Live Simulation Preview</h4>
            </div>
            <select
              value={simPackageType}
              onChange={(e) => setSimPackageType(e.target.value as CustomerCategory)}
              className="px-2.5 py-1 border border-[#d8d1c2] rounded-lg bg-[#efebe0] text-[#143f2c] font-bold text-xs"
            >
              <option value="C">Simulate Pkg C</option>
              <option value="B">Simulate Pkg B</option>
              <option value="F">Simulate Pkg F</option>
            </select>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Base Price (Pre-GST):</span>
              <span className="font-mono font-bold tabular-nums">{formatInr(simulation.packageBaseAmount)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">GST ({simulation.packageRule.gstPercent}%):</span>
              <span className="font-mono tabular-nums">{formatInr(simulation.gstAmount)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Gross Invoice Total:</span>
              <span className="font-mono font-bold text-[#143f2c] tabular-nums">
                {formatInr(simulation.grossTotalWithGst)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Stock Cost / Company Profit:</span>
              <span className="font-mono tabular-nums">
                {formatInr(simulation.stockCostAllocation)} / {formatInr(simulation.companyProfitAllocation)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Commission Pool Budget:</span>
              <span className="font-mono font-bold text-[#143f2c] tabular-nums">
                {formatInr(simulation.commissionPoolAmount)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Total Allocated (Pool Preview):</span>
              <span className="font-mono font-bold tabular-nums">{formatInr(simulation.totalAllocatedAmount)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Remaining Pool Buffer:</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  simulation.exceedsPool ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {formatInr(simulation.remainingCommissionPool)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">GPG Monthly Estimate:</span>
              <span className="font-mono tabular-nums">{formatInr(simulation.gpgEstimate.monthlyBonusEstimate)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-500">Est. Auto-Issued Tokens:</span>
              <span className="font-mono font-semibold text-amber-700 tabular-nums">
                {simulation.tokenEstimate.estimatedTokensIssued} TKN ({formatInr(simulation.tokenEstimate.inrValue)})
              </span>
            </div>
          </div>

          <div className="p-2.5 bg-[#efebe0]/60 rounded-xl text-[11px] text-[#143f2c]">
            <strong>C-Rank Rule:</strong> {simulation.cRankRuleSummary}
          </div>

          {simulation.warnings.length > 0 && (
            <div className="space-y-1.5">
              {simulation.warnings.map((w, i) => (
                <div
                  key={i}
                  className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-start gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>

      {/* Versioned Business Rule History */}
      <div className="bg-white border border-[#d8d1c2] rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-[#d8d1c2] flex items-center gap-2">
          <History className="w-4 h-4 text-[#143f2c]" />
          <h4 className="text-sm font-bold text-[#143f2c]">
            Unified Business Rule Revision Log ({businessRuleHistory.length})
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold">
              <tr>
                <th className="px-4 py-2.5">Version</th>
                <th className="px-4 py-2.5">Effective Date</th>
                <th className="px-4 py-2.5">Updated At</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Audit Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8d1c2]">
              {businessRuleHistory.map((h) => (
                <tr key={h.id}>
                  <td className="px-4 py-2.5 font-mono font-bold text-[#143f2c]">v{h.version}</td>
                  <td className="px-4 py-2.5 font-mono">{h.effectiveDate}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">
                    {new Date(h.changedAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-semibold">{h.changedBy}</td>
                  <td className="px-4 py-2.5 text-slate-700">{h.changeNotes}</td>
                </tr>
              ))}
              {businessRuleHistory.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No unified rule changes recorded yet. Saving updates creates an immutable snapshot.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
