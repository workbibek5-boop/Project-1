/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT. LTD. — Unified Packages, Eligibility & Master Pricing Manager
 *
 * A. Package Information — Locked authoritative fixed table (F: ₹7,000/0%, B: ₹35,000/12%, C: ₹1,01,000/12%)
 * B. Product Eligibility — Search, category filter, Select All/Deselect All, piece caps per package
 * C. Master Price Management — One Product = One Master Selling Rate (same across F, B, C)
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  Package,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { clothingDb, ClothingProduct, WholesaleCustomer } from '../../db/indexedDb';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import {
  BusinessRuleConfig,
  CustomerCategory,
  EntitlementLedgerRecord,
  EntitlementProductQuotaRule,
  PackageRuleDefinition,
} from '../../types';
import { createDefaultBusinessRuleConfig } from '../../utils/businessEngine';
import {
  APPROVED_PACKAGE_PRICING,
  resolveMasterProductRate,
} from '../../utils/categoryPricing';
import { computePurchaseLimitSummary } from '../../utils/purchaseLimitEngine';
import { getInMemoryCsrfToken } from '../../services/securityApi';

const PACKAGE_CODES: CustomerCategory[] = ['F', 'B', 'C'];

export const PackagesAndLimitsManager: React.FC = () => {
  const { updateSettings, saveProduct } = useClothingWholesale();
  const [ruleConfig, setRuleConfig] = useState<BusinessRuleConfig | null>(null);
  const [products, setProducts] = useState<ClothingProduct[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementLedgerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingRateId, setSavingRateId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Section B: Product Eligibility UI controls
  const [activePkgTab, setActivePkgTab] = useState<CustomerCategory>('C');
  const [eligSearch, setEligSearch] = useState('');
  const [eligCategory, setEligCategory] = useState('All');
  const [eligDept, setEligDept] = useState<'All' | 'Men' | 'Women'>('All');
  const [eligMode, setEligMode] = useState<'all' | 'selected' | 'unselected'>('all');

  // Section C: Centralized Master Price Management
  const [priceSearch, setPriceSearch] = useState('');
  const [priceCategory, setPriceCategory] = useState('All');
  const [draftRates, setDraftRates] = useState<Record<string, string>>({});
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [hasUnsavedRules, setHasUnsavedRules] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      clothingDb.getBusinessRuleConfig(),
      clothingDb.getAllProducts(),
      clothingDb.getAllCustomers(),
      clothingDb.getAllEntitlementLedgers(),
    ])
      .then(([cfg, prods, custs, ledgers]) => {
        if (!active) return;
        const resolved = cfg || createDefaultBusinessRuleConfig();
        // Enforce authoritative fixed base limits & GST on view so UI never drifts
        const syncedPackages: Record<CustomerCategory, PackageRuleDefinition> = {
          F: {
            ...resolved.packages.F,
            displayName: APPROVED_PACKAGE_PRICING.F.label,
            priceBeforeGst: APPROVED_PACKAGE_PRICING.F.basePurchaseLimitInr,
            gstPercent: APPROVED_PACKAGE_PRICING.F.gstPercent,
            entitlementMaxOrderValueNpr: APPROVED_PACKAGE_PRICING.F.basePurchaseLimitInr,
          },
          B: {
            ...resolved.packages.B,
            displayName: APPROVED_PACKAGE_PRICING.B.label,
            priceBeforeGst: APPROVED_PACKAGE_PRICING.B.basePurchaseLimitInr,
            gstPercent: APPROVED_PACKAGE_PRICING.B.gstPercent,
            entitlementMaxOrderValueNpr: APPROVED_PACKAGE_PRICING.B.basePurchaseLimitInr,
          },
          C: {
            ...resolved.packages.C,
            displayName: APPROVED_PACKAGE_PRICING.C.label,
            priceBeforeGst: APPROVED_PACKAGE_PRICING.C.basePurchaseLimitInr,
            gstPercent: APPROVED_PACKAGE_PRICING.C.gstPercent,
            entitlementMaxOrderValueNpr: APPROVED_PACKAGE_PRICING.C.basePurchaseLimitInr,
          },
        };
        setRuleConfig({ ...resolved, packages: syncedPackages });
        const activeProds = prods.filter((p) => p.isActive !== false);
        setProducts(activeProds);
        const rateDrafts: Record<string, string> = {};
        for (const p of activeProds) {
          const master = resolveMasterProductRate(p);
          rateDrafts[p.id] = master > 0 ? String(master) : '';
        }
        setDraftRates(rateDrafts);
        setCustomers(custs.filter((c) => !c.isArchived));
        setEntitlements(ledgers);
      })
      .catch((err) => {
        if (active) setFeedback({ type: 'error', text: err?.message || 'Failed to load package rules.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updatePackageField = <K extends keyof PackageRuleDefinition>(
    code: CustomerCategory,
    field: K,
    value: PackageRuleDefinition[K]
  ) => {
    setHasUnsavedRules(true);
    setRuleConfig((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        packages: {
          ...prev.packages,
          [code]: {
            ...prev.packages[code],
            [field]: value,
          },
        },
      };
    });
  };

  const toggleEligibleProduct = (code: CustomerCategory, product: ClothingProduct) => {
    setHasUnsavedRules(true);
    setRuleConfig((prev) => {
      if (!prev) return prev;
      const pkg = prev.packages[code];
      const existing = pkg.entitlementProductQuotas || [];
      const hasIt = existing.some((q) => q.productId === product.id);
      const nextQuotas: EntitlementProductQuotaRule[] = hasIt
        ? existing.filter((q) => q.productId !== product.id)
        : [
            ...existing,
            {
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              maxQuantity: product.maxOrderQuantity || 0,
              variantKey: 'ALL',
              isActive: true,
              lockedUnitPrice: 0,
            },
          ];
      return {
        ...prev,
        packages: {
          ...prev.packages,
          [code]: { ...pkg, entitlementProductQuotas: nextQuotas },
        },
      };
    });
  };

  const setAllFilteredEligibility = (code: CustomerCategory, selectAll: boolean, targetProducts: ClothingProduct[]) => {
    setHasUnsavedRules(true);
    setRuleConfig((prev) => {
      if (!prev) return prev;
      const pkg = prev.packages[code];
      const existing = pkg.entitlementProductQuotas || [];
      const targetIds = new Set(targetProducts.map((p) => p.id));
      let nextQuotas: EntitlementProductQuotaRule[];
      if (!selectAll) {
        nextQuotas = existing.filter((q) => !targetIds.has(q.productId));
      } else {
        const existingIds = new Set(existing.map((q) => q.productId));
        const additions: EntitlementProductQuotaRule[] = targetProducts
          .filter((p) => !existingIds.has(p.id))
          .map((p) => ({
            productId: p.id,
            productName: p.name,
            sku: p.sku,
            maxQuantity: p.maxOrderQuantity || 0,
            variantKey: 'ALL',
            isActive: true,
            lockedUnitPrice: 0,
          }));
        nextQuotas = [...existing, ...additions];
      }
      return {
        ...prev,
        packages: {
          ...prev.packages,
          [code]: { ...pkg, entitlementProductQuotas: nextQuotas },
        },
      };
    });
  };

  const updateProductQuotaQty = (code: CustomerCategory, productId: string, maxQuantity: number) => {
    const safeQty = Math.max(0, Math.floor(Number.isFinite(maxQuantity) ? maxQuantity : 0));
    setHasUnsavedRules(true);
    setRuleConfig((prev) => {
      if (!prev) return prev;
      const pkg = prev.packages[code];
      return {
        ...prev,
        packages: {
          ...prev.packages,
          [code]: {
            ...pkg,
            entitlementProductQuotas: (pkg.entitlementProductQuotas || []).map((q) =>
              q.productId === productId ? { ...q, maxQuantity: safeQty } : q
            ),
          },
        },
      };
    });
  };

  const handleSaveMasterRate = async (product: ClothingProduct) => {
    const raw = draftRates[product.id] ?? '';
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setFeedback({ type: 'error', text: `Enter a valid non-negative master rate for "${product.name}".` });
      return;
    }
    const cleanRate = Math.round(parsed * 100) / 100;
    setSavingRateId(product.id);
    setFeedback(null);
    try {
      const updated: ClothingProduct = {
        ...product,
        sellingPrice: cleanRate,
        // Keep legacy categoryPrices mirrored to the ONE authoritative master rate for compatibility
        categoryPrices: { cat1: cleanRate, cat2: cleanRate, cat3: cleanRate },
        updatedAt: new Date().toISOString(),
      };
      const res = await saveProduct(updated);
      if (!res.success) {
        setFeedback({ type: 'error', text: res.error || 'Could not update master rate.' });
        return;
      }
      setProducts((prev) => prev.map((p) => (p.id === product.id ? updated : p)));
      setDraftRates((prev) => ({ ...prev, [product.id]: cleanRate > 0 ? String(cleanRate) : '' }));
      setFeedback({
        type: 'success',
        text: `Updated master rate for "${product.name}" (${product.sku}) to ₹${cleanRate.toLocaleString('en-IN')} across F, B, and C (effective ${effectiveDate}). Historical invoices remain unchanged.`,
      });
    } finally {
      setSavingRateId(null);
    }
  };

  const handleSavePackageRules = async () => {
    if (!ruleConfig) return;
    setSaving(true);
    setFeedback(null);
    try {
      const fixedPackages: Record<CustomerCategory, PackageRuleDefinition> = {
        F: {
          ...ruleConfig.packages.F,
          priceBeforeGst: APPROVED_PACKAGE_PRICING.F.basePurchaseLimitInr,
          gstPercent: APPROVED_PACKAGE_PRICING.F.gstPercent,
          entitlementMaxOrderValueNpr: APPROVED_PACKAGE_PRICING.F.basePurchaseLimitInr,
        },
        B: {
          ...ruleConfig.packages.B,
          priceBeforeGst: APPROVED_PACKAGE_PRICING.B.basePurchaseLimitInr,
          gstPercent: APPROVED_PACKAGE_PRICING.B.gstPercent,
          entitlementMaxOrderValueNpr: APPROVED_PACKAGE_PRICING.B.basePurchaseLimitInr,
        },
        C: {
          ...ruleConfig.packages.C,
          priceBeforeGst: APPROVED_PACKAGE_PRICING.C.basePurchaseLimitInr,
          gstPercent: APPROVED_PACKAGE_PRICING.C.gstPercent,
          entitlementMaxOrderValueNpr: APPROVED_PACKAGE_PRICING.C.basePurchaseLimitInr,
        },
      };

      const nextConfig: BusinessRuleConfig = {
        ...ruleConfig,
        packages: fixedPackages,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Admin',
        changeNotes: 'Saved unified package rules and product eligibility (fixed ex-GST purchase limits).',
      };

      const saveRuleRes = await clothingDb.saveBusinessRuleConfig({
        config: nextConfig,
        actor: 'Admin',
        changeNotes: 'Updated Packages, Eligibility & Purchase Limits',
      });
      if (!saveRuleRes.success) {
        setFeedback({ type: 'error', text: saveRuleRes.error || 'Could not save package rules.' });
        return;
      }

      await updateSettings({
        cbfAmounts: {
          F: APPROVED_PACKAGE_PRICING.F.basePurchaseLimitInr,
          B: APPROVED_PACKAGE_PRICING.B.basePurchaseLimitInr,
          C: APPROVED_PACKAGE_PRICING.C.basePurchaseLimitInr,
        },
      });

      let pgSynced = 0;
      let pgSyncError: string | null = null;
      const syncDate = new Date().toISOString().slice(0, 10);
      for (const code of PACKAGE_CODES) {
        const spec = APPROVED_PACKAGE_PRICING[code];
        const csrfToken = getInMemoryCsrfToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ElevaPortal',
        };
        if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
        const resp = await fetch('/api/admin/packages/rules', {
          method: 'PUT',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            packageCode: code,
            basePricePaise: spec.basePurchaseLimitInr * 100,
            gstPercentBps: spec.gstPercent * 100,
            purchaseLimitPaise: spec.basePurchaseLimitInr * 100,
            effectiveDate: syncDate,
            changeNotes: 'Synced approved fixed package pricing & purchase limits.',
          }),
        }).catch(
          (e) => ({ ok: false, status: 0, json: async () => ({ error: e?.message || 'Network error' }) } as Response)
        );
        if (resp.ok) pgSynced += 1;
        else {
          const errBody = await resp.json().catch(() => ({}));
          pgSyncError = errBody?.error || `HTTP ${resp.status}`;
          break;
        }
      }

      setRuleConfig(saveRuleRes.config || nextConfig);
      setHasUnsavedRules(false);
      if (pgSynced === PACKAGE_CODES.length) {
        setFeedback({
          type: 'success',
          text: 'Package rules and product eligibility saved and synced to PostgreSQL. Existing customer limits and historical invoices remain protected.',
        });
      } else {
        setFeedback({
          type: 'error',
          text: `Saved locally, but PostgreSQL sync returned (${pgSyncError}). Confirm Admin session or database connectivity.`,
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Unexpected error while saving.' });
    } finally {
      setSaving(false);
    }
  };

  const productCategories = useMemo(
    () => ['All', ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );

  const selectedIdSet = useMemo(
    () => new Set((ruleConfig?.packages[activePkgTab].entitlementProductQuotas || []).map((q) => q.productId)),
    [ruleConfig, activePkgTab]
  );

  const filteredEligProducts = useMemo(() => {
    const q = eligSearch.trim().toLowerCase();
    return products.filter((p) => {
      const okCat = eligCategory === 'All' || p.category === eligCategory;
      const isWomen = (p.department || '').toLowerCase().startsWith('women');
      const okDept = eligDept === 'All' || (eligDept === 'Women' ? isWomen : !isWomen);
      const isSel = selectedIdSet.has(p.id);
      const okMode = eligMode === 'all' || (eligMode === 'selected' ? isSel : !isSel);
      const okSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.department || '').toLowerCase().includes(q) ||
        (p.productType || '').toLowerCase().includes(q);
      return okCat && okDept && okMode && okSearch;
    });
  }, [products, eligSearch, eligCategory, eligDept, eligMode, selectedIdSet]);

  const filteredPriceProducts = useMemo(() => {
    const q = priceSearch.trim().toLowerCase();
    return products.filter((p) => {
      const okCat = priceCategory === 'All' || p.category === priceCategory;
      const okSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return okCat && okSearch;
    });
  }, [products, priceSearch, priceCategory]);

  const customerOverrides = useMemo(() => {
    if (!ruleConfig) return [];
    const custMap = new Map(customers.map((c) => [c.id, c]));
    return entitlements
      .map((ent) => {
        const cust = custMap.get(ent.customerId);
        if (!cust) return null;
        const pkgKey = (ent.packageType || cust.category) as CustomerCategory;
        const spec = APPROVED_PACKAGE_PRICING[pkgKey] || APPROVED_PACKAGE_PRICING.F;
        const amountOverridden =
          Math.abs((ent.totalValueLimitNpr || 0) - spec.basePurchaseLimitInr) > 0.01;
        const qtyOverridden = (ent.maxTotalQuantity || 0) !== (ruleConfig.packages[pkgKey]?.entitlementMaxQuantity || 0);
        if (!amountOverridden && !qtyOverridden) return null;
        return { ent, cust, summary: computePurchaseLimitSummary(ent), amountOverridden, qtyOverridden };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [ruleConfig, customers, entitlements]);

  if (loading || !ruleConfig) {
    return (
      <div className="p-8 text-center text-sm text-[#143f2c]/70 bg-white rounded-xl border border-[#d8d1c2]">
        Loading authoritative package pricing and eligibility...
      </div>
    );
  }

  const activePkgDef = ruleConfig.packages[activePkgTab];
  const selectedEligCount = (activePkgDef.entitlementProductQuotas || []).length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#d8d1c2] pb-4">
        <div>
          <p className="eleva-section-label">Unified Pricing &amp; Entitlements</p>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#143f2c] mt-1">
            Packages, Eligibility &amp; Master Pricing
          </h1>
          <p className="text-xs text-[#5b6962] mt-0.5 max-w-2xl">
            One product = one master selling rate across F, B, and C. Packages control purchase limits and product eligibility only.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {hasUnsavedRules && (
            <span className="text-[11px] font-semibold text-amber-800 whitespace-nowrap">
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={handleSavePackageRules}
            disabled={saving}
            className="eleva-btn-primary min-h-[42px] px-5 shrink-0"
          >
            <Save className="w-4 h-4 text-[#c6a87b]" />
            <span>{saving ? 'Saving...' : 'Save Package Rules'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-lg border text-xs flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* A. PACKAGE INFORMATION (Authoritative Fixed Values) */}
      <section className="eleva-card overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#d8d1c2] bg-[#f7f4ec] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#c6a87b]" />
              <span>A. Package Information</span>
            </h2>
            <p className="text-[11px] text-[#5b6962] mt-0.5">
              Purchase Limit is strictly exclusive of GST. Base rates and GST are locked to prevent drift.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5b6962]">
            <Lock className="w-3.5 h-3.5 text-[#c6a87b]" />
            <span>Locked · Single Source of Truth</span>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-white border-b border-[#d8d1c2] text-[11px] uppercase tracking-wider text-[#5b6962]">
                <th className="py-3 px-5">Package</th>
                <th className="py-3 px-4 text-right">Base Limit (Ex-GST)</th>
                <th className="py-3 px-4 text-right">GST %</th>
                <th className="py-3 px-4 text-right">GST Amount</th>
                <th className="py-3 px-4 text-right">Total Payable</th>
                <th className="py-3 px-4">Max Qty Cap</th>
                <th className="py-3 px-4">Validity (Days)</th>
                <th className="py-3 px-5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efebe0]">
              {PACKAGE_CODES.map((code) => {
                const spec = APPROVED_PACKAGE_PRICING[code];
                const pkg = ruleConfig.packages[code];
                const isActive = pkg.isPackageActive !== false;
                return (
                  <tr key={code} className={isActive ? 'bg-white' : 'bg-slate-50/80 opacity-75'}>
                    <td className="py-3.5 px-5">
                      <div className="font-bold text-[#143f2c]">{spec.label}</div>
                      <div className="text-[10px] text-[#5b6962]">
                        {spec.commissionEligible ? 'Commission eligible' : 'Upgrade to B/C for L1–L5 commission'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-[#143f2c] tabular-nums">
                      ₹{spec.basePurchaseLimitInr.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#143f2c] tabular-nums">
                      {spec.gstPercent}%
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#5b6962] tabular-nums">
                      ₹{spec.gstAmountInr.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-[#143f2c] tabular-nums">
                      ₹{spec.totalPayableInr.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4">
                      <input
                        type="number"
                        min={0}
                        value={pkg.entitlementMaxQuantity ?? ''}
                        onChange={(e) =>
                          updatePackageField(
                            code,
                            'entitlementMaxQuantity',
                            e.target.value === '' ? undefined : parseInt(e.target.value, 10) || 0
                          )
                        }
                        placeholder="Optional"
                        className="w-24 bg-[#f7f4ec] border border-[#d8d1c2] rounded-md px-2.5 py-1.5 font-mono tabular-nums text-[#143f2c]"
                      />
                    </td>
                    <td className="py-3.5 px-4">
                      <input
                        type="number"
                        min={0}
                        value={pkg.entitlementValidityDays ?? ''}
                        onChange={(e) =>
                          updatePackageField(
                            code,
                            'entitlementValidityDays',
                            e.target.value === '' ? undefined : parseInt(e.target.value, 10) || 0
                          )
                        }
                        placeholder="No expiry"
                        className="w-24 bg-[#f7f4ec] border border-[#d8d1c2] rounded-md px-2.5 py-1.5 font-mono tabular-nums text-[#143f2c]"
                      />
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-[#143f2c]">
                        <input
                          type="checkbox"
                          checked={isActive}
                          onChange={(e) => updatePackageField(code, 'isPackageActive', e.target.checked)}
                        />
                        <span>{isActive ? 'Active' : 'Inactive'}</span>
                      </label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* B. PRODUCT ELIGIBILITY PER PACKAGE */}
      <section className="eleva-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#d8d1c2] bg-[#f7f4ec] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
              <Package className="w-4 h-4 text-[#c6a87b]" />
              <span>B. Package Product Eligibility &amp; Quantity Limits</span>
            </h2>
            <p className="text-[11px] text-[#5b6962] mt-0.5">
              Package controls which products can be ordered and piece caps — never product prices.
            </p>
          </div>
          <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-[#d8d1c2] self-start sm:self-auto">
            {PACKAGE_CODES.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setActivePkgTab(code)}
                className={`min-h-[34px] px-3 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                  activePkgTab === code
                    ? 'bg-[#143f2c] text-[#efebe0]'
                    : 'text-[#143f2c] hover:bg-[#efebe0]'
                }`}
              >
                {code} — {APPROVED_PACKAGE_PRICING[code].name}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
                <Search className="w-4 h-4 text-[#5b6962] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={eligSearch}
                  onChange={(e) => setEligSearch(e.target.value)}
                  placeholder="Search products or SKUs..."
                  className="eleva-input w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <select
                value={eligDept}
                onChange={(e) => setEligDept(e.target.value as 'All' | 'Men' | 'Women')}
                aria-label="Filter by department"
                className="eleva-select px-3 py-2 text-xs font-medium"
              >
                <option value="All">All Departments</option>
                <option value="Men">Men’s</option>
                <option value="Women">Women’s</option>
              </select>
              <select
                value={eligCategory}
                onChange={(e) => setEligCategory(e.target.value)}
                aria-label="Filter by category"
                className="eleva-select px-3 py-2 text-xs font-medium"
              >
                {productCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={eligMode}
                onChange={(e) => setEligMode(e.target.value as 'all' | 'selected' | 'unselected')}
                aria-label="Filter by eligibility status"
                className="eleva-select px-3 py-2 text-xs font-medium"
              >
                <option value="all">All Status</option>
                <option value="selected">Selected Only</option>
                <option value="unselected">Unselected Only</option>
              </select>
              {(eligSearch || eligCategory !== 'All' || eligDept !== 'All' || eligMode !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setEligSearch('');
                    setEligCategory('All');
                    setEligDept('All');
                    setEligMode('all');
                  }}
                  className="eleva-btn-secondary min-h-[40px] px-3 text-xs"
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
              <span className="font-semibold text-[#143f2c] tabular-nums pr-1">
                {selectedEligCount === 0
                  ? 'All active eligible'
                  : `${selectedEligCount} selected`}
                <span className="text-[#5b6962] font-normal"> · {filteredEligProducts.length} shown</span>
              </span>
              <button
                type="button"
                onClick={() => setAllFilteredEligibility(activePkgTab, true, filteredEligProducts)}
                disabled={filteredEligProducts.length === 0}
                className="eleva-btn-secondary min-h-[40px] px-3"
              >
                Select Shown
              </button>
              <button
                type="button"
                onClick={() => setAllFilteredEligibility(activePkgTab, false, filteredEligProducts)}
                disabled={filteredEligProducts.length === 0}
                className="eleva-btn-secondary min-h-[40px] px-3 text-[#5b6962]"
              >
                Clear Shown
              </button>
            </div>
          </div>

          {/* Selected Products Summary Strip */}
          {selectedEligCount > 0 && (
            <div className="p-3 bg-[#f7f4ec] border border-[#d8d1c2] rounded-lg space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[#143f2c]">
                  Eligible on Package {activePkgTab} ({selectedEligCount} SKU{selectedEligCount === 1 ? '' : 's'})
                </span>
                {typeof activePkgDef.entitlementMaxQuantity === 'number' && activePkgDef.entitlementMaxQuantity > 0 && (
                  <span className="text-[#5b6962] tabular-nums">
                    Package cap: {activePkgDef.entitlementMaxQuantity} pcs total
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(activePkgDef.entitlementProductQuotas || []).map((q) => {
                  const prod = products.find((p) => p.id === q.productId);
                  const exceedsPkgCap =
                    typeof activePkgDef.entitlementMaxQuantity === 'number' &&
                    activePkgDef.entitlementMaxQuantity > 0 &&
                    (q.maxQuantity || 0) > activePkgDef.entitlementMaxQuantity;
                  return (
                    <span
                      key={q.productId}
                      className={`inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded bg-white border ${
                        exceedsPkgCap ? 'border-amber-400 text-amber-900' : 'border-[#d8d1c2] text-[#143f2c]'
                      }`}
                    >
                      <span className="font-medium truncate max-w-[160px]">{prod?.name || q.productName || q.sku}</span>
                      <span className="text-[#5b6962] font-mono tabular-nums">
                        {q.maxQuantity > 0 ? `≤${q.maxQuantity}` : '∞'}
                      </span>
                      {prod && (
                        <button
                          type="button"
                          onClick={() => toggleEligibleProduct(activePkgTab, prod)}
                          aria-label={`Remove ${prod.name} from Package ${activePkgTab}`}
                          className="text-[#5b6962] hover:text-rose-700 cursor-pointer ml-0.5"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-x-auto border border-[#d8d1c2] rounded-lg">
            <table className="w-full text-xs text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="bg-[#f7f4ec] border-b border-[#d8d1c2] text-[11px] uppercase text-[#5b6962]">
                  <th className="py-2.5 px-3 w-10">Use</th>
                  <th className="py-2.5 px-3">Product &amp; SKU</th>
                  <th className="py-2.5 px-3">Collection</th>
                  <th className="py-2.5 px-3 text-right">Master Rate</th>
                  <th className="py-2.5 px-3 text-right">Max Qty Cap (pcs)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efebe0]">
                {filteredEligProducts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#5b6962]">
                      No active products match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredEligProducts.map((prod) => {
                    const quota = (activePkgDef.entitlementProductQuotas || []).find(
                      (q) => q.productId === prod.id
                    );
                    const selected = Boolean(quota);
                    const masterRate = resolveMasterProductRate(prod);
                    return (
                      <tr key={prod.id} className={selected ? 'bg-[#f6f1e6]/40' : 'bg-white hover:bg-[#f7f4ec]/50'}>
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleEligibleProduct(activePkgTab, prod)}
                            aria-label={`Select ${prod.name} for package ${activePkgTab}`}
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#143f2c]">{prod.name}</div>
                          <div className="font-mono text-[10px] text-[#5b6962]">{prod.sku}</div>
                        </td>
                        <td className="py-2.5 px-3 text-[#5b6962]">
                          {prod.department?.startsWith('Women') ? 'Women’s' : 'Men’s'} · {prod.productType || 'Formal'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#143f2c]">
                          {masterRate > 0 ? `₹${masterRate.toLocaleString('en-IN')}` : 'Unset'}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {selected ? (
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={quota?.maxQuantity ?? 0}
                              onChange={(e) =>
                                updateProductQuotaQty(activePkgTab, prod.id, Number(e.target.value))
                              }
                              title="0 = unlimited within purchase limit"
                              className="w-20 px-2 py-1 bg-white border border-[#c6a87b]/60 rounded font-mono text-right tabular-nums text-[#143f2c]"
                            />
                          ) : (
                            <span className="text-[11px] text-[#5b6962]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-[#5b6962]">
            Leaving 0 products selected allows all active catalogue products on Package {activePkgTab}. Enter `0` in Max Qty Cap for no SKU-level piece cap.
          </p>
        </div>
      </section>

      {/* C. CENTRALIZED MASTER PRICE MANAGEMENT (ONE PRODUCT = ONE RATE) */}
      <section className="eleva-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#d8d1c2] bg-[#f7f4ec] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#143f2c] flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#c6a87b]" />
              <span>C. Centralized Master Price Management</span>
            </h2>
            <p className="text-[11px] text-[#5b6962] mt-0.5">
              Update one master selling rate per product. Identical across F, B, and C. Historical invoices keep original recorded prices.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-[#5b6962] font-medium">Effective Date:</label>
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-[#d8d1c2] rounded-md font-mono text-[#143f2c]"
            />
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#5b6962] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={priceSearch}
                onChange={(e) => setPriceSearch(e.target.value)}
                placeholder="Search catalogue product to update rate..."
                className="eleva-input w-full pl-9 pr-3 py-2 text-xs"
              />
            </div>
            <select
              value={priceCategory}
              onChange={(e) => setPriceCategory(e.target.value)}
              aria-label="Filter pricing by category"
              className="eleva-select px-3 py-2 text-xs font-medium"
            >
              {productCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto border border-[#d8d1c2] rounded-lg">
            <table className="eleva-table min-w-[720px]">
              <thead>
                <tr>
                  <th className="px-4">Product</th>
                  <th>SKU</th>
                  <th>Collection</th>
                  <th className="text-right">GST %</th>
                  <th className="text-right">Master Rate (₹ ex-GST)</th>
                  <th className="text-right">Incl. GST Preview</th>
                  <th className="text-right px-4">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPriceProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#5b6962]">
                      No products match your search or category filter.
                    </td>
                  </tr>
                ) : (
                  filteredPriceProducts.map((prod) => {
                    const savedRate = resolveMasterProductRate(prod);
                    const draftStr = draftRates[prod.id] ?? '';
                    const draftNum = draftStr === '' ? 0 : Number(draftStr);
                    const validNum = Number.isFinite(draftNum) && draftNum >= 0;
                    const isDirty = validNum && Math.abs(draftNum - savedRate) > 0.001;
                    const gstPct = typeof prod.gstRate === 'number' ? prod.gstRate : null;
                    const inclGst =
                      validNum && draftNum > 0 && gstPct !== null
                        ? Math.round(draftNum * (1 + gstPct / 100) * 100) / 100
                        : null;
                    return (
                      <tr
                        key={prod.id}
                        className={isDirty ? 'bg-[#f6f1e6]/60' : 'bg-white hover:bg-[#f7f4ec]/40'}
                      >
                        <td className="px-4 font-semibold text-[#143f2c]">
                          {prod.name}
                          {savedRate <= 0 && !isDirty && (
                            <span className="ml-2 text-[10px] font-medium text-amber-800">Unset</span>
                          )}
                        </td>
                        <td className="font-mono text-[11px] text-[#5b6962]">{prod.sku}</td>
                        <td className="text-[#5b6962]">
                          {prod.department?.startsWith('Women') ? 'Women’s' : 'Men’s'} · {prod.productType || 'Formal'}
                        </td>
                        <td className="text-right font-mono tabular-nums text-[#5b6962]">
                          {gstPct !== null ? `${gstPct}%` : 'Unset'}
                        </td>
                        <td className="text-right">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={draftStr}
                            onChange={(e) =>
                              setDraftRates((prev) => ({ ...prev, [prod.id]: e.target.value }))
                            }
                            placeholder="0.00"
                            aria-label={`Master rate for ${prod.name}`}
                            className={`eleva-input w-28 px-2.5 py-1.5 font-mono font-bold text-right tabular-nums ${
                              isDirty ? 'border-[#c6a87b] bg-white' : ''
                            }`}
                          />
                        </td>
                        <td className="text-right font-mono tabular-nums text-[#5b6962]">
                          {inclGst !== null
                            ? `₹${inclGst.toLocaleString('en-IN')}`
                            : gstPct === null
                            ? 'GST unset'
                            : '—'}
                        </td>
                        <td className="text-right px-4">
                          <div className="inline-flex items-center gap-1.5">
                            {isDirty && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftRates((prev) => ({
                                    ...prev,
                                    [prod.id]: savedRate > 0 ? String(savedRate) : '',
                                  }))
                                }
                                title="Revert to saved rate"
                                aria-label={`Revert ${prod.name} rate`}
                                className="eleva-btn-secondary min-h-[34px] px-2 text-[#5b6962]"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={savingRateId === prod.id || !validNum}
                              onClick={() => handleSaveMasterRate(prod)}
                              className="eleva-btn-primary min-h-[34px] px-3 text-[11px]"
                            >
                              {savingRateId === prod.id ? 'Saving...' : 'Update Rate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Protected Customer-Specific Limit Overrides (Read-only Audit Summary) */}
      <section className="eleva-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#143f2c]">
            <Users className="w-4 h-4 text-[#c6a87b]" />
            <span>Protected Individual Limit Overrides</span>
          </div>
          <span className="text-xs font-mono text-[#5b6962] tabular-nums">
            {customerOverrides.length} account{customerOverrides.length === 1 ? '' : 's'}
          </span>
        </div>

        {customerOverrides.length === 0 ? (
          <p className="text-xs text-[#5b6962]">
            All active customer accounts currently follow the authoritative package purchase limits.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse text-left min-w-[600px]">
              <thead>
                <tr className="border-b border-[#d8d1c2] text-[11px] uppercase text-[#5b6962]">
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 px-3">Package</th>
                  <th className="py-2 px-3 text-right">Total Limit</th>
                  <th className="py-2 px-3 text-right">Used</th>
                  <th className="py-2 px-3 text-right">Reserved</th>
                  <th className="py-2 pl-3 text-right">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efebe0]">
                {customerOverrides.map(({ ent, cust, summary }) => (
                  <tr key={ent.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-[#143f2c]">{cust.businessName || cust.name}</div>
                      <div className="font-mono text-[10px] text-[#5b6962]">{cust.serialNumber}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#143f2c]">
                      {ent.packageType || cust.category}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#143f2c]">
                      ₹{summary.totalAmountLimit.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#5b6962]">
                      ₹{summary.usedAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-800">
                      ₹{summary.pendingAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono font-bold tabular-nums text-emerald-800">
                      ₹{summary.remainingAmount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
