/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CustomerCategory } from '../types';

export type PricingCategoryKey = 'cat1' | 'cat2' | 'cat3';

export interface CategoryPricesMap {
  cat1?: number;
  cat2?: number;
  cat3?: number;
}

/**
 * Single authoritative fixed package pricing configuration (ex-GST Purchase Limit, GST separate).
 * Source of truth shared across Admin UI, Storefront, Cart, and Order validation.
 */
export interface ApprovedPackagePricingSpec {
  code: CustomerCategory;
  name: string;
  label: string;
  basePurchaseLimitInr: number;
  gstPercent: number;
  gstAmountInr: number;
  totalPayableInr: number;
  commissionEligible: boolean;
}

export const APPROVED_PACKAGE_PRICING: Record<CustomerCategory, ApprovedPackagePricingSpec> = {
  F: {
    code: 'F',
    name: 'Franchise',
    label: 'F — Franchise',
    basePurchaseLimitInr: 7000,
    gstPercent: 0,
    gstAmountInr: 0,
    totalPayableInr: 7000,
    commissionEligible: false,
  },
  B: {
    code: 'B',
    name: 'Baron',
    label: 'B — Baron',
    basePurchaseLimitInr: 35000,
    gstPercent: 12,
    gstAmountInr: 4200,
    totalPayableInr: 39200,
    commissionEligible: true,
  },
  C: {
    code: 'C',
    name: 'Count',
    label: 'C — Count',
    basePurchaseLimitInr: 101000,
    gstPercent: 12,
    gstAmountInr: 12120,
    totalPayableInr: 113120,
    commissionEligible: true,
  },
};

export function getApprovedPackagePricing(code: CustomerCategory | string | undefined): ApprovedPackagePricingSpec {
  const normalized = String(code || '').trim().toUpperCase() as CustomerCategory;
  if (normalized === 'C' || normalized === 'B' || normalized === 'F') {
    return APPROVED_PACKAGE_PRICING[normalized];
  }
  return APPROVED_PACKAGE_PRICING.F;
}

export function resolveMasterProductRate(product: {
  sellingPrice?: number;
  categoryPrices?: CategoryPricesMap | null;
}): number {
  const direct = Number(product.sellingPrice);
  if (Number.isFinite(direct) && direct > 0) {
    return Math.round(direct * 100) / 100;
  }
  const fallback = Number(
    product.categoryPrices?.cat1 ||
      product.categoryPrices?.cat2 ||
      product.categoryPrices?.cat3 ||
      0
  );
  return Number.isFinite(fallback) && fallback > 0 ? Math.round(fallback * 100) / 100 : 0;
}

export interface FuturePlanItem {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  expectedBenefits: string;
  plannedStatus: 'planned' | 'in_progress' | 'upcoming' | 'completed';
  isPublished: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicWebsiteFaqItem {
  id: string;
  question: string;
  answer: string;
  category: string;
  isPublished: boolean;
  sortOrder: number;
}

export interface PublicWebsiteContent {
  heroHeadline?: string;
  heroSubheadline?: string;
  aboutSummary?: string;
  missionText?: string;
  visionText?: string;
  distributionModelText?: string;
  qualityCommitmentText?: string;
  businessModelDisclaimer?: string;
}

export const PRICING_CATEGORY_OPTIONS: Array<{
  key: PricingCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: 'cat1',
    label: 'Category 1',
    shortLabel: 'Cat 1',
    description: 'Independent wholesale rate tier 1 (Admin-assigned)',
  },
  {
    key: 'cat2',
    label: 'Category 2',
    shortLabel: 'Cat 2',
    description: 'Independent wholesale rate tier 2 (Admin-assigned)',
  },
  {
    key: 'cat3',
    label: 'Category 3',
    shortLabel: 'Cat 3',
    description: 'Independent wholesale rate tier 3 (Admin-assigned)',
  },
];

export function getPricingCategoryLabel(key: PricingCategoryKey): string {
  const match = PRICING_CATEGORY_OPTIONS.find((o) => o.key === key);
  return match ? match.label : 'Category 1';
}

/**
 * Resolves the customer's authoritative pricing category key (`cat1` | `cat2` | `cat3`).
 * Explicit Admin assignment (`pricingCategory` or `customerCategory`) always takes priority.
 * Falls back cleanly from legacy package code only when unset (C -> cat1, B -> cat2, F -> cat3).
 * Owner can change package-to-category mapping inside Packages & Purchase Limits.
 */
export function normalizePricingCategory(
  explicitCategory?: string | null,
  fallbackPackage?: CustomerCategory | string | null,
  packageToCategoryMap?: Partial<Record<CustomerCategory, PricingCategoryKey>>
): PricingCategoryKey {
  const cleaned = String(explicitCategory || '').trim().toLowerCase();
  if (cleaned === 'cat1' || cleaned === 'category 1' || cleaned === '1' || cleaned === 'c1') {
    return 'cat1';
  }
  if (cleaned === 'cat2' || cleaned === 'category 2' || cleaned === '2' || cleaned === 'c2') {
    return 'cat2';
  }
  if (cleaned === 'cat3' || cleaned === 'category 3' || cleaned === '3' || cleaned === 'c3') {
    return 'cat3';
  }

  const pkg = String(fallbackPackage || '').trim().toUpperCase() as CustomerCategory;
  if (pkg === 'C' || pkg === 'B' || pkg === 'F') {
    const mapped = packageToCategoryMap?.[pkg];
    if (mapped === 'cat1' || mapped === 'cat2' || mapped === 'cat3') {
      return mapped;
    }
    if (pkg === 'C') return 'cat1';
    if (pkg === 'B') return 'cat2';
    return 'cat3';
  }

  return 'cat1';
}

/**
 * Authoritative Master Product Rate resolver (One Product = One Master Rate).
 * Packages (F / B / C) control Purchase Limit and Product Eligibility ONLY —
 * never the product's selling rate. Returns the same master rate for all packages.
 */
export function resolveCustomerCategoryRate(
  product: { sellingPrice: number; categoryPrices?: CategoryPricesMap | null },
  pricingCategory: PricingCategoryKey
): {
  price: number;
  categoryKey: PricingCategoryKey;
  categoryLabel: string;
  isFallbackToBase: boolean;
  isMissingCategoryPrice: boolean;
} {
  const masterPrice = resolveMasterProductRate(product);
  return {
    price: masterPrice,
    categoryKey: pricingCategory,
    categoryLabel: 'Master Rate',
    isFallbackToBase: false,
    isMissingCategoryPrice: masterPrice <= 0,
  };
}

/**
 * Strict order-time master rate validator.
 * Blocks ordering if the product's authoritative master selling rate is missing or <= 0.
 */
export function requireStrictCustomerCategoryRate(
  product: { name?: string; sku?: string; sellingPrice?: number; categoryPrices?: CategoryPricesMap | null },
  pricingCategory: PricingCategoryKey
):
  | { ok: true; price: number; categoryKey: PricingCategoryKey; categoryLabel: string }
  | { ok: false; code: 'CATEGORY_PRICE_NOT_CONFIGURED'; error: string } {
  const masterPrice = resolveMasterProductRate(product);
  if (!Number.isFinite(masterPrice) || masterPrice <= 0) {
    const label = product.name || product.sku || 'Product';
    return {
      ok: false,
      code: 'CATEGORY_PRICE_NOT_CONFIGURED',
      error: `Master selling rate is missing or zero for "${label}". Configure the product master rate before ordering.`,
    };
  }
  return {
    ok: true,
    price: masterPrice,
    categoryKey: pricingCategory,
    categoryLabel: 'Master Rate',
  };
}

export const DEFAULT_FUTURE_PLANS: FuturePlanItem[] = [
  {
    id: 'plan-regional-hubs',
    title: 'Regional Wholesale Experience Centres',
    description:
      'Dedicated showroom hubs allowing approved trade partners to inspect seasonal textile weaves, verify embroidery craftsmanship, and place structured bulk allocations in person.',
    expectedBenefits: 'Faster sample verification, direct partner consultations, and regional dispatch staging.',
    plannedStatus: 'planned',
    isPublished: true,
    sortOrder: 1,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z',
  },
  {
    id: 'plan-heritage-linen',
    title: 'Heritage Handloom & Pure Linen Line',
    description:
      'Expanding our textile portfolio with breathable Indian handloom cottons, pure mulberry silk blends, and natural-dyed festive shirting crafted with vetted weaving clusters.',
    expectedBenefits: 'Broader year-round retail assortment with consistent lot-level shade matching.',
    plannedStatus: 'in_progress',
    isPublished: true,
    sortOrder: 2,
    createdAt: '2026-02-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
  },
  {
    id: 'plan-digital-dispatch',
    title: 'Barcode Dispatch & Live Bilty Tracking',
    description:
      'Upgrading central warehouse packing with carton-level verification, GST-compliant digital dispatch slips, and milestone tracking from order approval to transport handover.',
    expectedBenefits: 'Higher dispatch accuracy, clear invoice records, and reduced fulfillment turnaround time.',
    plannedStatus: 'upcoming',
    isPublished: true,
    sortOrder: 3,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  },
];

export const DEFAULT_PUBLIC_FAQS: PublicWebsiteFaqItem[] = [
  {
    id: 'faq-user-id',
    question: 'How do I receive a Customer User ID?',
    answer:
      'Wholesale accounts are created through ELEVA TEXTILE PVT LTD Administration after the required verification and package purchase process. Once your payment is verified and your account is approved, Administration issues your official User ID.',
    category: '01 — Account & Access',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'faq-public-reg',
    question: 'Can anyone register on the website?',
    answer:
      'No. The wholesale Store Portal is designed for verified trade partners. Public self-registration and unverified purchasing are not available.',
    category: '01 — Account & Access',
    isPublished: true,
    sortOrder: 2,
  },
  {
    id: 'faq-set-password',
    question: 'How do I set my password?',
    answer:
      'After receiving your official User ID, you can complete the registration process and create your own password. Your password remains private.',
    category: '01 — Account & Access',
    isPublished: true,
    sortOrder: 3,
  },
  {
    id: 'faq-packages',
    question: 'Do different packages have different product prices?',
    answer:
      'No. Every product has one unified Master Selling Rate across all packages (F — Franchise, B — Baron, and C — Count). Your package determines your approved Purchase Limit (₹7,000, ₹35,000, or ₹1,01,000 ex-GST) and product eligibility.',
    category: '02 — Packages & Pricing',
    isPublished: true,
    sortOrder: 4,
  },
  {
    id: 'faq-pricing',
    question: 'Why are wholesale prices not visible to everyone?',
    answer:
      'Our wholesale pricing is intended for authorized trade partners. After signing in, you can view the unified master product rate along with your available purchase entitlement.',
    category: '02 — Packages & Pricing',
    isPublished: true,
    sortOrder: 5,
  },
  {
    id: 'faq-limits',
    question: 'How does my Purchase Limit work?',
    answer:
      'Your Purchase Limit defines the approved value of purchases available to your account. As orders are processed and dispatched, the applicable used and available balances are updated according to company policy.',
    category: '03 — Orders & Purchase Limits',
    isPublished: true,
    sortOrder: 6,
  },
  {
    id: 'faq-qty',
    question: 'Can I order any quantity I want?',
    answer:
      'Orders are subject to your available Purchase Limit, product availability, and any applicable quantity restrictions.',
    category: '03 — Orders & Purchase Limits',
    isPublished: true,
    sortOrder: 7,
  },
  {
    id: 'faq-gst',
    question: 'Are orders billed with Indian GST?',
    answer:
      'Applicable GST is calculated according to the product, transaction, and relevant tax rules. Eligible orders receive an itemized invoice showing the applicable tax details.',
    category: '04 — Billing & GST',
    isPublished: true,
    sortOrder: 8,
  },
  {
    id: 'faq-currency',
    question: 'Which currency is used?',
    answer: "The company's wholesale system operates in Indian Rupees (INR ₹).",
    category: '04 — Billing & GST',
    isPublished: true,
    sortOrder: 9,
  },
  {
    id: 'faq-income',
    question: 'Does ELEVA TEXTILE guarantee any income or business returns?',
    answer:
      'No. ELEVA TEXTILE supplies fashion and textile products to authorized trade partners. Business results depend on individual purchasing, sales, market conditions, and business decisions. No income or return is guaranteed.',
    category: '05 — Business & Policies',
    isPublished: true,
    sortOrder: 10,
  },
  {
    id: 'faq-return-policy',
    question: 'What is the return and refund policy?',
    answer:
      "Package purchases and normal product orders are subject to the company's No Refund and No Return policy, subject to applicable legal requirements. Please review the applicable terms before confirming a purchase.",
    category: '05 — Business & Policies',
    isPublished: true,
    sortOrder: 11,
  },
];

export const DEFAULT_WEBSITE_CONTENT: PublicWebsiteContent = {
  heroHeadline: 'Premium Fashion. Trusted Textile Supply.',
  heroSubheadline:
    "ELEVA TEXTILE PVT LTD is an Indian fashion and textile company focused on creating and supplying quality clothing for everyday wear, modern lifestyles, and special occasions. From elegant sarees and contemporary kurtas to refined men's suits and formal wear, we bring together style, comfort, quality, and dependable wholesale service for retailers, boutiques, and fashion businesses.",
  aboutSummary:
    'ELEVA TEXTILE PVT LTD is an India-based fashion and textile company dedicated to the development, sourcing, and wholesale supply of clothing for modern Indian lifestyles.',
  distributionModelText:
    "Our collections bring together the elegance of traditional Indian fashion and the appeal of contemporary clothing. From beautifully styled sarees and versatile kurtas to sophisticated men's suits, formal wear, and everyday fashion essentials, we aim to serve a wide range of clothing needs. We work with product manufacturers and garment production partners to develop clothing collections that balance design, comfort, finishing, and commercial value.",
  visionText:
    "To become a trusted name in India's fashion and textile wholesale industry by connecting quality clothing collections, dependable supply, and long-term business relationships.",
  missionText:
    'To develop and supply thoughtfully designed clothing collections—from everyday essentials to elegant ethnic wear and refined formal fashion—while supporting retailers, boutiques, and wholesale partners with reliable service and organized digital operations.',
  qualityCommitmentText:
    'We are committed to careful product selection, consistent finishing, comfortable fabrics, and attention to colour, fit, stitching, and presentation. Our goal is to help our trade partners offer clothing that customers can enjoy wearing every day and on special occasions.',
  businessModelDisclaimer:
    "Package purchases and normal product orders are subject to the company's No Refund and No Return policy, subject to applicable legal requirements. No income or business return is guaranteed.",
};
