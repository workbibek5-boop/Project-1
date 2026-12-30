/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { EntitlementLedgerRecord } from '../types';

export interface PurchaseLimitItemInput {
  productId: string;
  sku?: string;
  variantKey?: string;
  productName: string;
  category?: string;
  quantity: number;
  unitPrice: number;
}

export interface PurchaseLimitSummary {
  hasAmountLimit: boolean;
  totalAmountLimit: number;
  usedAmount: number;
  pendingAmount: number;
  remainingAmount: number;
  hasQuantityLimit: boolean;
  totalQuantityLimit: number;
  usedQuantity: number;
  pendingQuantity: number;
  remainingQuantity: number;
  validFrom?: string;
  validUntil?: string;
  renewalPeriod?: string;
  isExpired: boolean;
  isNotYetValid: boolean;
}

export interface PurchaseLimitValidationResult {
  allowed: boolean;
  reasons: string[];
  summary: PurchaseLimitSummary;
  orderAmount: number;
  orderQuantity: number;
}

const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Computes the customer's live Purchase Limit balance using:
 *   Remaining = Total Limit - Used (Dispatched) - Pending Reserved
 */
export function computePurchaseLimitSummary(
  entitlement: EntitlementLedgerRecord | null | undefined,
  referenceDate: Date = new Date()
): PurchaseLimitSummary {
  const totalAmountLimit = round2(Math.max(0, Number(entitlement?.totalValueLimitNpr || 0)));
  const usedAmount = round2(Math.max(0, Number(entitlement?.usedValueNpr || 0)));
  const pendingAmount = round2(Math.max(0, Number(entitlement?.reservedValueNpr || 0)));
  const remainingAmount = totalAmountLimit > 0 ? round2(Math.max(0, totalAmountLimit - usedAmount - pendingAmount)) : 0;

  const totalQuantityLimit = Math.max(0, Math.floor(Number(entitlement?.maxTotalQuantity || 0)));
  const usedQuantity = Math.max(0, Math.floor(Number(entitlement?.usedQuantity || 0)));
  const pendingQuantity = Math.max(0, Math.floor(Number(entitlement?.reservedQuantity || 0)));
  const remainingQuantity =
    totalQuantityLimit > 0 ? Math.max(0, totalQuantityLimit - usedQuantity - pendingQuantity) : 0;

  const todayIso = referenceDate.toISOString().slice(0, 10);
  const validFrom = entitlement?.validFrom?.slice(0, 10);
  const validUntil = entitlement?.validUntil?.slice(0, 10);

  const isNotYetValid = Boolean(validFrom && todayIso < validFrom);
  const isExpired = Boolean(validUntil && todayIso > validUntil);

  return {
    hasAmountLimit: totalAmountLimit > 0,
    totalAmountLimit,
    usedAmount,
    pendingAmount,
    remainingAmount,
    hasQuantityLimit: totalQuantityLimit > 0,
    totalQuantityLimit,
    usedQuantity,
    pendingQuantity,
    remainingQuantity,
    validFrom,
    validUntil,
    renewalPeriod: entitlement?.renewalPeriod,
    isExpired,
    isNotYetValid,
  };
}

/**
 * Validates both AMOUNT and QUANTITY purchase limits (including validity dates,
 * category limits, and product/SKU quotas). Returns plain-language reasons if blocked.
 */
export function validatePurchaseLimits(params: {
  entitlement: EntitlementLedgerRecord | null | undefined;
  items: PurchaseLimitItemInput[];
  orderGrandTotal: number;
  orderSubtotalExclGst?: number;
  referenceDate?: Date;
}): PurchaseLimitValidationResult {
  const { entitlement, items, orderGrandTotal, orderSubtotalExclGst, referenceDate } = params;
  const summary = computePurchaseLimitSummary(entitlement, referenceDate);
  const reasons: string[] = [];

  // P007: Purchase Limit is ALWAYS GST-exclusive. Prefer orderSubtotalExclGst whenever supplied.
  const limitBasisAmount =
    orderSubtotalExclGst !== undefined && Number.isFinite(orderSubtotalExclGst)
      ? orderSubtotalExclGst
      : orderGrandTotal;
  const safeOrderAmount = round2(Math.max(0, Number(limitBasisAmount || 0)));
  const safeOrderQty = items.reduce((sum, it) => sum + Math.max(0, Number(it.quantity || 0)), 0);

  // 1. Validity period check
  if (summary.isNotYetValid) {
    reasons.push(`Your purchase limit period starts on ${summary.validFrom}. Ordering is not open yet.`);
  }
  if (summary.isExpired) {
    reasons.push(`Your purchase limit expired on ${summary.validUntil}. Please contact administration for renewal.`);
  }

  // 2. Total amount limit check (GST-exclusive)
  if (summary.hasAmountLimit && safeOrderAmount > summary.remainingAmount + 0.01) {
    reasons.push(
      `Eligible order subtotal excl. GST (₹${safeOrderAmount.toLocaleString('en-IN')}) exceeds your remaining purchase limit (₹${summary.remainingAmount.toLocaleString('en-IN')}). Total: ₹${summary.totalAmountLimit.toLocaleString('en-IN')}, Used: ₹${summary.usedAmount.toLocaleString('en-IN')}, Pending: ₹${summary.pendingAmount.toLocaleString('en-IN')}.`
    );
  }

  // 3. Total quantity limit check
  if (summary.hasQuantityLimit && safeOrderQty > summary.remainingQuantity) {
    reasons.push(
      `Order quantity (${safeOrderQty} pcs) exceeds your remaining quantity limit (${summary.remainingQuantity} pcs). Total: ${summary.totalQuantityLimit} pcs, Used: ${summary.usedQuantity} pcs, Pending: ${summary.pendingQuantity} pcs.`
    );
  }

  // 4. Category-level limits (if configured)
  if (entitlement?.categoryLimits) {
    const categoryEntries = Object.entries(entitlement.categoryLimits);
    if (categoryEntries.length > 0) {
      const qtyByCat = new Map<string, number>();
      const amtByCat = new Map<string, number>();
      for (const it of items) {
        if (!it.category) continue;
        const key = it.category.trim().toLowerCase();
        qtyByCat.set(key, (qtyByCat.get(key) || 0) + Math.max(0, it.quantity || 0));
        amtByCat.set(key, round2((amtByCat.get(key) || 0) + Math.max(0, it.quantity || 0) * Math.max(0, it.unitPrice || 0)));
      }
      for (const [categoryName, rule] of categoryEntries) {
        const key = categoryName.trim().toLowerCase();
        const reqQty = qtyByCat.get(key) || 0;
        const reqAmt = amtByCat.get(key) || 0;
        if (reqQty === 0 && reqAmt === 0) continue;

        if (rule.maxQuantity !== undefined && rule.maxQuantity > 0) {
          const remCatQty = Math.max(0, rule.maxQuantity - (rule.usedQuantity || 0) - (rule.reservedQuantity || 0));
          if (reqQty > remCatQty) {
            reasons.push(
              `Category "${categoryName}" quantity (${reqQty} pcs) exceeds remaining allowance (${remCatQty} pcs).`
            );
          }
        }
        if (rule.maxAmount !== undefined && rule.maxAmount > 0) {
          const remCatAmt = round2(Math.max(0, rule.maxAmount - (rule.usedAmount || 0) - (rule.reservedAmount || 0)));
          if (reqAmt > remCatAmt + 0.01) {
            reasons.push(
              `Category "${categoryName}" value (₹${reqAmt.toLocaleString('en-IN')}) exceeds remaining allowance (₹${remCatAmt.toLocaleString('en-IN')}).`
            );
          }
        }
      }
    }
  }

  // 5. Product / SKU / Variant-level quotas (if configured and active)
  if (entitlement?.skuQuotas && entitlement.skuQuotas.length > 0) {
    for (const qRule of entitlement.skuQuotas) {
      if (qRule.isActive === false || qRule.allowedQty <= 0) continue;
      const ruleVariant = (qRule.variantKey || 'ALL').trim().toUpperCase();
      let requestedForSku = 0;
      for (const it of items) {
        const matchesProduct =
          it.productId === qRule.productId || (qRule.sku && it.sku && it.sku === qRule.sku);
        if (!matchesProduct) continue;
        if (ruleVariant !== 'ALL') {
          const itemVariant = (it.variantKey || 'ALL').trim().toUpperCase();
          if (itemVariant !== ruleVariant) continue;
        }
        requestedForSku += Math.max(0, it.quantity || 0);
      }
      if (requestedForSku > 0) {
        const remSkuQty = Math.max(0, qRule.allowedQty - qRule.usedQty - qRule.reservedQty);
        if (requestedForSku > remSkuQty) {
          const varLabel = ruleVariant !== 'ALL' ? ` [Variant: ${ruleVariant}]` : '';
          reasons.push(
            `Product "${qRule.productName}" (${qRule.sku})${varLabel} exceeds remaining quota: requested ${requestedForSku} pcs, remaining ${remSkuQty} pcs.`
          );
        }
      }
    }
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    summary,
    orderAmount: safeOrderAmount,
    orderQuantity: safeOrderQty,
  };
}
