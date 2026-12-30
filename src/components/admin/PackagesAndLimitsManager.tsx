/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle, Save, ShieldCheck, Layers, Package, Users } from 'lucide-react';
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
  PRICING_CATEGORY_OPTIONS,
  PricingCategoryKey,
  getPricingCategoryLabel,
} from '../../utils/categoryPricing';
import { computePurchaseLimitSummary } from '../../utils/purchaseLimitEngine';
import { getInMemoryCsrfToken } from '../../services/securityApi';

const PACKAGE_CODES: CustomerCategory[] = ['F', 'B', 'C'];

export const PackagesAndLimitsManager: React.FC = () => {
  const { settings, updateSettings } = useClothingWholesale();
  const [ruleConfig, setRuleConfig] = useState<BusinessRuleConfig | null>(null);
  const [packageCategoryMap, setPackageCategoryMap] = useState<
    Record<CustomerCategory, PricingCategoryKey>
  >({
    F: 'cat3',
    B: 'cat2',
    C: 'cat1',
  });
  const [products, setProducts] = useState<ClothingProduct[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementLedgerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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
        setRuleConfig(resolved);
        setProducts(prods.filter((p) => p.isActive !== false));
        setCustomers(custs.filter((c) => !c.isArchived));
        setEntitlements(ledgers);
        setPackageCategoryMap({
          F:
            resolved.packages.F.assignedPricingCategory ||
            settings.packageCategoryMap?.F ||
            'cat3',
          B:
            resolved.packages.B.assignedPricingCategory ||
            settings.packageCategoryMap?.B ||
            'cat2',
          C:
            resolved.packages.C.assignedPricingCategory ||
            settings.packageCategoryMap?.C ||
            'cat1',
        });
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
  }, [settings.packageCategoryMap]);

  const toggleEligibleProduct = (code: CustomerCategory, product: ClothingProduct) => {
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
          [code]: {
            ...pkg,
            entitlementProductQuotas: nextQuotas,
          },
        },
      };
    });
  };

  const updateProductQuotaQty = (
    code: CustomerCategory,
    productId: string,
    maxQuantity: number
  ) => {
    const safeQty = Math.max(0, Math.floor(Number.isFinite(maxQuantity) ? maxQuantity : 0));
    setRuleConfig((prev) => {
      if (!prev) return prev;
      const pkg = prev.packages[code];
      const existing = pkg.entitlementProductQuotas || [];
      return {
        ...prev,
        packages: {
          ...prev.packages,
          [code]: {
            ...pkg,
            entitlementProductQuotas: existing.map((q) =>
              q.productId === productId ? { ...q, maxQuantity: safeQty } : q
            ),
          },
        },
      };
    });
  };

  const updateProductQuotaField = <K extends keyof EntitlementProductQuotaRule>(
    code: CustomerCategory,
    productId: string,
    field: K,
    value: EntitlementProductQuotaRule[K]
  ) => {
    setRuleConfig((prev) => {
      if (!prev) return prev;
      const pkg = prev.packages[code];
      const existing = pkg.entitlementProductQuotas || [];
      return {
        ...prev,
        packages: {
          ...prev.packages,
          [code]: {
            ...pkg,
            entitlementProductQuotas: existing.map((q) =>
              q.productId === productId ? { ...q, [field]: value } : q
            ),
          },
        },
      };
    });
  };

  const customerOverrides = useMemo(() => {
    if (!ruleConfig) return [];
    const custMap = new Map(customers.map((c) => [c.id, c]));
    return entitlements
      .map((ent) => {
        const cust = custMap.get(ent.customerId);
        if (!cust) return null;
        const pkgKey = (ent.packageType || cust.category) as CustomerCategory;
        const custCat = cust.category as CustomerCategory;
        const pkgDef = ruleConfig.packages[pkgKey] || ruleConfig.packages[custCat];
        const amountOverridden =
          Math.abs((ent.totalValueLimitNpr || 0) - (pkgDef?.entitlementMaxOrderValueNpr || 0)) > 0.01;
        const qtyOverridden =
          (ent.maxTotalQuantity || 0) !== (pkgDef?.entitlementMaxQuantity || 0);
        const categoryOverridden = Boolean(
          cust.pricingCategory &&
            cust.pricingCategory !== (pkgDef?.assignedPricingCategory || packageCategoryMap[custCat])
        );
        if (!amountOverridden && !qtyOverridden && !categoryOverridden) return null;
        return {
          ent,
          cust,
          summary: computePurchaseLimitSummary(ent),
          amountOverridden,
          qtyOverridden,
          categoryOverridden,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [ruleConfig, customers, entitlements, packageCategoryMap]);

  const updatePackageField = <K extends keyof PackageRuleDefinition>(
    code: CustomerCategory,
    field: K,
    value: PackageRuleDefinition[K]
  ) => {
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

  const handleSave = async () => {
    if (!ruleConfig) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updatedPackages: Record<CustomerCategory, PackageRuleDefinition> = {
        F: { ...ruleConfig.packages.F, assignedPricingCategory: packageCategoryMap.F },
        B: { ...ruleConfig.packages.B, assignedPricingCategory: packageCategoryMap.B },
        C: { ...ruleConfig.packages.C, assignedPricingCategory: packageCategoryMap.C },
      };

      const nextConfig: BusinessRuleConfig = {
        ...ruleConfig,
        packages: updatedPackages,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Admin',
        changeNotes: 'Updated package terms, assigned categories, and default purchase limits.',
      };

      const saveRuleRes = await clothingDb.saveBusinessRuleConfig({
        config: nextConfig,
        actor: 'Admin',
        changeNotes: 'Updated Packages & Purchase Limits defaults',
      });
      if (!saveRuleRes.success) {
        setFeedback({ type: 'error', text: saveRuleRes.error || 'Could not save package rules.' });
        return;
      }

      await updateSettings({
        packageCategoryMap,
        cbfAmounts: {
          F: updatedPackages.F.entitlementMaxOrderValueNpr,
          B: updatedPackages.B.entitlementMaxOrderValueNpr,
          C: updatedPackages.C.entitlementMaxOrderValueNpr,
        },
      });

      // P006: Sync new rule versions to authoritative PostgreSQL backend (applies to new customers only).
      let pgSynced = 0;
      let pgSyncError: string | null = null;
      const effectiveDate = new Date().toISOString().slice(0, 10);
      for (const code of PACKAGE_CODES) {
        const pkg = updatedPackages[code];
        const basePricePaise = Math.round(Number(pkg.priceBeforeGst || 0) * 100);
        const gstPercentBps = Math.round(Number(pkg.gstPercent || 0) * 100);
        const purchaseLimitPaise = Math.round(Number(pkg.entitlementMaxOrderValueNpr || 0) * 100);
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
            basePricePaise,
            gstPercentBps,
            purchaseLimitPaise,
            effectiveDate,
            changeNotes: 'Admin updated package defaults via Packages & Purchase Limits Manager.',
          }),
        }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: e?.message || 'Network error' }) } as Response));
        if (resp.ok) {
          pgSynced += 1;
        } else {
          const errBody = await resp.json().catch(() => ({}));
          pgSyncError = errBody?.error || `Backend sync failed (HTTP ${resp.status})`;
          break;
        }
      }

      setRuleConfig(saveRuleRes.config || nextConfig);
      if (pgSynced === PACKAGE_CODES.length) {
        setFeedback({
          type: 'success',
          text: 'Packages & Purchase Limits saved to PostgreSQL (new version created). New customers receive these GST-exclusive defaults without overwriting existing customer limits.',
        });
      } else {
        setFeedback({
          type: 'error',
          text: `Saved locally in browser cache, but PostgreSQL sync failed (${pgSyncError}). Re-authenticate as Admin or check database connectivity before relying on these rules.`,
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Unexpected error while saving.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !ruleConfig) {
    return (
      <div className="p-8 text-center text-sm text-[#143f2c]/70 bg-white rounded-2xl border border-[#c6a87b]/30">
        Loading package definitions and purchase limit defaults...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#c6a87b]/35 pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#c6a87b]">
            Wholesale Access & Limits
          </p>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#143f2c] mt-1">
            Packages & Purchase Limits
          </h1>
          <p className="text-xs text-[#143f2c]/75 mt-0.5 max-w-2xl">
            Manage Franchise (F), Baron (B), and Count (C) independently from product pricing. Total Purchase Limit is completely independent from package purchase price.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-5 py-2.5 bg-[#143f2c] hover:bg-[#143f2c]/90 disabled:opacity-60 text-[#efebe0] rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Save className="w-4 h-4 text-[#c6a87b]" />
          <span>{saving ? 'Saving...' : 'Save Package Rules'}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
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

      <div className="p-4 rounded-xl bg-[#efebe0] border border-[#c6a87b]/40 text-xs text-[#143f2c] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#143f2c] shrink-0 mt-0.5" />
        <div className="space-y-1 leading-relaxed">
          <p>
            <strong>Safe Override Protection:</strong> Updating defaults here applies to newly assigned accounts and future package defaults. Existing customers with Admin-customized purchase limits are <strong>never silently overwritten</strong>.
          </p>
          <p className="text-[11px] text-[#143f2c]/80">
            <strong>Approved Base BV Reference:</strong> F = ₹7,000 (GST configurable pending approval), B = ₹35,000 (+12% GST), C = ₹1,01,000 (+12% GST). Stock deducts <strong>only upon dispatch confirmation</strong> (never on order submit). After-sale purchases are non-refundable per company policy.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {PACKAGE_CODES.map((code) => {
          const pkg = ruleConfig.packages[code];
          const isActive = pkg.isPackageActive !== false;
          const grossWithGst = Math.round(
            pkg.priceBeforeGst * (1 + (Number(pkg.gstPercent) || 0) / 100)
          );

          return (
            <div
              key={code}
              className={`bg-white rounded-2xl border p-5 space-y-4 flex flex-col justify-between ${
                isActive ? 'border-[#c6a87b]/45' : 'border-slate-200 opacity-80'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#c6a87b]/25">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#c6a87b]">
                      <Layers className="w-3.5 h-3.5" />
                      <span>PACKAGE {code}</span>
                    </div>
                    <input
                      type="text"
                      value={pkg.displayName}
                      onChange={(e) => updatePackageField(code, 'displayName', e.target.value)}
                      className="mt-1 text-base font-bold text-[#143f2c] bg-transparent border-b border-transparent focus:border-[#c6a87b] focus:outline-none w-full"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-[#143f2c] cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => updatePackageField(code, 'isPackageActive', e.target.checked)}
                    />
                    <span>Active</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#143f2c]/80 mb-1">
                      Package Price (INR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={pkg.priceBeforeGst}
                      onChange={(e) =>
                        updatePackageField(code, 'priceBeforeGst', parseFloat(e.target.value) || 0)
                      }
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 font-mono font-bold text-[#143f2c] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#143f2c]/80 mb-1">
                      GST Rate (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      value={pkg.gstPercent}
                      onChange={(e) =>
                        updatePackageField(code, 'gstPercent', parseFloat(e.target.value) || 0)
                      }
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 font-mono font-bold text-[#143f2c] tabular-nums"
                    />
                  </div>
                </div>

                <div className="px-3 py-2 rounded-lg bg-[#efebe0]/70 text-xs flex justify-between items-center">
                  <span className="text-[#143f2c]/75">Price Incl. GST</span>
                  <strong className="font-mono text-[#143f2c] tabular-nums">
                    ₹{grossWithGst.toLocaleString('en-IN')}
                  </strong>
                </div>

                <div className="space-y-3 text-xs pt-1">
                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">
                      Assigned Pricing Category
                    </label>
                    <select
                      value={packageCategoryMap[code]}
                      onChange={(e) =>
                        setPackageCategoryMap((prev) => ({
                          ...prev,
                          [code]: e.target.value as PricingCategoryKey,
                        }))
                      }
                      className="w-full bg-white border border-[#c6a87b]/50 rounded-lg px-3 py-2 font-semibold text-[#143f2c] cursor-pointer"
                    >
                      {PRICING_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-[#143f2c]/60 mt-1">
                      Determines which confidential product rate customers on this package see by default.
                    </p>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#143f2c] mb-1">
                      Total Purchase Limit (INR · Independent of Price)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={pkg.entitlementMaxOrderValueNpr}
                      onChange={(e) =>
                        updatePackageField(
                          code,
                          'entitlementMaxOrderValueNpr',
                          parseFloat(e.target.value) || 0
                        )
                      }
                      className="w-full bg-white border border-[#c6a87b]/60 rounded-lg px-3 py-2 font-mono font-bold text-[#143f2c] tabular-nums"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#143f2c]/80 mb-1">
                        Max Qty Cap (pcs)
                      </label>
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
                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#143f2c]/80 mb-1">
                        Validity (Days)
                      </label>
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
                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 font-mono tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#c6a87b]/25 space-y-2 text-[11px]">
                <div className="flex items-center justify-between text-[#143f2c]">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-[#c6a87b]" />
                    <span>Eligible Products &amp; Piece Limits (pcs)</span>
                  </span>
                  <span className="text-[10px] text-[#143f2c]/65">
                    {(pkg.entitlementProductQuotas || []).length === 0
                      ? 'All active products'
                      : `${(pkg.entitlementProductQuotas || []).length} selected`}
                  </span>
                </div>
                {products.length > 0 && (
                  <div className="max-h-44 overflow-y-auto border border-[#d8d1c2] rounded-lg p-2 bg-[#efebe0]/35 space-y-1.5">
                    {products.map((prod) => {
                      const quota = (pkg.entitlementProductQuotas || []).find(
                        (q) => q.productId === prod.id
                      );
                      const selected = Boolean(quota);
                      return (
                        <div
                          key={prod.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-[#143f2c] py-0.5"
                        >
                          <label className="flex items-center gap-1.5 truncate cursor-pointer min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => toggleEligibleProduct(code, prod)}
                            />
                            <span className="truncate">{prod.name}</span>
                            <span className="font-mono text-[10px] text-[#143f2c]/50 shrink-0">
                              {prod.sku}
                            </span>
                          </label>
                          {selected && (
                            <div className="flex flex-wrap items-center gap-1 shrink-0">
                              <input
                                type="text"
                                value={quota?.variantKey || 'ALL'}
                                onChange={(e) =>
                                  updateProductQuotaField(
                                    code,
                                    prod.id,
                                    'variantKey',
                                    e.target.value.toUpperCase() || 'ALL'
                                  )
                                }
                                title="Variant or size (e.g. ALL, M, L, XL)"
                                aria-label={`Variant for ${prod.name}`}
                                className="w-12 px-1 py-0.5 bg-white border border-[#d8d1c2] rounded font-mono text-[10px] text-center uppercase text-[#143f2c]"
                              />
                              <input
                                type="number"
                                min={0}
                                step={1}
                                value={quota?.maxQuantity ?? 0}
                                onChange={(e) =>
                                  updateProductQuotaQty(code, prod.id, Number(e.target.value))
                                }
                                title="Max allowed pieces (0 = unlimited)"
                                aria-label={`Max pieces for ${prod.name}`}
                                className="w-14 px-1.5 py-0.5 bg-white border border-[#c6a87b]/70 rounded font-mono text-[11px] text-right tabular-nums text-[#143f2c]"
                              />
                              <span className="text-[10px] text-[#143f2c]/70">pcs</span>
                              <label className="flex items-center gap-0.5 text-[10px] text-[#143f2c]/80 cursor-pointer ml-0.5" title="Activate/deactivate this limit">
                                <input
                                  type="checkbox"
                                  checked={quota?.isActive !== false}
                                  onChange={(e) =>
                                    updateProductQuotaField(code, prod.id, 'isActive', e.target.checked)
                                  }
                                />
                                <span>On</span>
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="text-[10px] text-[#143f2c]/60">
                  Set piece caps per product (e.g., 2 pcs, 1 pc). Enter 0 for no SKU-level cap. Enforced automatically in the Store Portal.
                </p>
              </div>

              <div className="pt-3 border-t border-[#c6a87b]/25 flex flex-wrap items-center gap-4 text-[11px] text-[#143f2c]/80">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pkg.commissionEligible}
                    onChange={(e) =>
                      updatePackageField(code, 'commissionEligible', e.target.checked)
                    }
                  />
                  <span>Commission Eligible</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pkg.entitlementPriceLockEnabled}
                    onChange={(e) =>
                      updatePackageField(code, 'entitlementPriceLockEnabled', e.target.checked)
                    }
                  />
                  <span>Price Lock Enabled</span>
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Customer-Specific Overrides Summary */}
      <div className="bg-white rounded-2xl border border-[#c6a87b]/40 overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c6a87b]/25 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#143f2c]" />
            <div>
              <h2 className="text-sm font-bold text-[#143f2c]">
                Customer-Specific Overrides ({customerOverrides.length})
              </h2>
              <p className="text-[11px] text-[#143f2c]/65">
                Customers with custom purchase limits or rate-tier overrides configured in Customers &amp; User IDs. Saving package defaults never overwrites these rows.
              </p>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#efebe0] text-[#143f2c] font-semibold border-b border-[#c6a87b]/25">
              <tr>
                <th className="py-2.5 px-4">User ID</th>
                <th className="py-2.5 px-4">Customer / Business</th>
                <th className="py-2.5 px-4">Package</th>
                <th className="py-2.5 px-4">Rate Tier</th>
                <th className="py-2.5 px-4 text-right">Custom Limit</th>
                <th className="py-2.5 px-4 text-right">Used / Pending</th>
                <th className="py-2.5 px-4 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#efebe0]">
              {customerOverrides.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 px-4 text-center text-[#143f2c]/60">
                    All active customers are currently using their assigned package defaults.
                  </td>
                </tr>
              ) : (
                customerOverrides.map(({ ent, cust, summary, categoryOverridden }) => (
                  <tr key={ent.id} className="hover:bg-[#efebe0]/40">
                    <td className="py-2.5 px-4 font-mono font-bold text-[#143f2c]">
                      {cust.serialNumber}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[#143f2c]">{cust.businessName}</div>
                      <div className="text-[11px] text-[#143f2c]/65">{cust.name}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#143f2c]">
                      {cust.category}
                    </td>
                    <td className="py-2.5 px-4 text-[#143f2c]">
                      {cust.pricingCategory
                        ? getPricingCategoryLabel(cust.pricingCategory)
                        : 'Default'}
                      {categoryOverridden && (
                        <span className="ml-1.5 text-[10px] font-bold text-[#c6a87b]">
                          (Custom)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#143f2c]">
                      ₹{Number(ent.totalValueLimitNpr || 0).toLocaleString('en-IN')}
                      {ent.maxTotalQuantity ? ` / ${ent.maxTotalQuantity} pcs` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#143f2c]/75">
                      ₹{summary.usedAmount.toLocaleString('en-IN')} / ₹{summary.pendingAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-800">
                      ₹{summary.remainingAmount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
