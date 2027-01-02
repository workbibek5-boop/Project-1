/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — AUTHORITATIVE UNIFIED FINANCIAL & MLM ENGINE
 *
 * Single source of truth used by BOTH the Express/PostgreSQL backend and the
 * React frontend (zero duplicate calculation formulas across components).
 *
 * Node.js 22 native strip-only TypeScript compatible (no enums, no namespaces,
 * no constructor parameter properties).
 *
 * Precision: All currency uses integer PAISE (1 INR = 100 paise) and all
 * percentages use integer BASIS POINTS (1% = 100 bps) with BigInt
 * half-away-from-zero rounding.
 *
 * Owner-Approved Rules (REAL BANK PAYOUTS REMAIN STRICTLY DISABLED):
 *   - ownerApproved (unresolved pool/TDS/Rank/GPG funding): FALSE
 *   - realPayoutsEnabled: FALSE (bank payout disabled; approved credits use Internal Token Ledger only)
 *   - Packages (Product Entitlement is SEPARATE from all cash income and token balances):
 *       F: Price/BV ₹7,000    | Product Entitlement ₹0      | Direct ₹0
 *       B: Price/BV ₹35,000   | Product Entitlement ₹8,750  | Direct ₹6,206.44
 *       C: Price/BV ₹1,01,000 | Product Entitlement ₹25,250 | Direct ₹17,910.00
 *   - Level Income (calculation base = FULL Package BV; L7 and L8 excluded from new calculations):
 *       Default active L1–L5: L1 5% | L2 10% | L3 8% | L4 7% | L5 7%  ==> 37%
 *       Optional L6: 6% — DISABLED by default, payable ONLY after explicit Super Admin enablement (43% when enabled)
 *   - L5 Team Business Income: Each eligible L5 member receives an additional 1% of THEIR OWN
 *     qualifying Team Business Volume (separate from normal L5 7% Level Income; NEVER split equally).
 *   - Legacy Rapid Money references (C: ₹20,860, B: ₹7,000) are preserved strictly for transparent
 *     feasibility reconciliation without inventing funding sources.
 *   - TDS, commission pool funding formula, Rank funding/overlap, GPG funding source, Team GPG
 *     coverage, and bank settlement remain PENDING_OWNER_APPROVAL.
 */

import type {
  AccountingCommissionRecord,
  AccountingSettlementRecord,
  CustomerCategory,
  MatrixPlacementNode,
  MatrixTreeConfig,
  PackageAllocationRecord,
} from '../types';
import type { WholesaleCustomer } from '../db/indexedDb';

export type AuthPaise = number;
export type AuthBps = number;
export type AuthPackageCode = 'C' | 'B' | 'F';
export type AuthApprovalStatus = 'confirmed' | 'pending_confirmation';
export type ActiveGpgType = 'none' | 'personal' | 'team';

export type ElevaRankCode =
  | 'FRANCHISE'
  | 'BARON'
  | 'COUNT'
  | 'PRE_MARQUESS'
  | 'MARQUESS'
  | 'PRE_DUKE'
  | 'DUKE';

// ----------------------------------------------------------------------------
// 1. PRECISION INTEGER-PAISE MATH
// ----------------------------------------------------------------------------

export function inrToPaise(inr: number): AuthPaise {
  const n = Number(inr);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function paiseToInr(paise: AuthPaise): number {
  return Math.round(Number(paise) || 0) / 100;
}

export function formatInrFromPaise(paise: AuthPaise): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paiseToInr(paise));
}

export function applyBasisPoints(amountPaise: AuthPaise, bps: AuthBps): AuthPaise {
  const a = BigInt(Math.round(Number(amountPaise) || 0));
  const b = BigInt(Math.round(Number(bps) || 0));
  const num = a * b;
  const sign = num < 0n ? -1n : 1n;
  const absNum = num < 0n ? -num : num;
  return Number(sign * ((absNum + 5000n) / 10000n));
}

// ----------------------------------------------------------------------------
// 2. APPROVED MATRIX, LEVEL, TDS & GPG CONSTANTS
// ----------------------------------------------------------------------------

export const CONFIGURATION_APPROVAL_STATUS = 'PENDING_OWNER_APPROVAL' as const;
export const OWNER_APPROVED = false as const;

export const DEFAULT_MATRIX_WIDTH = 4;
export const MAX_COMMISSION_LEVEL = 6; // L6 is the FINAL possible commission level when Super Admin enables L6; L7, L8+ ALWAYS excluded
export const DEFAULT_MATRIX_STRUCTURAL_DEPTH = 6; // 4 x 6 structural depth (L6 kept for Super Admin toggle)
export const DEFAULT_INCOME_LEVELS = 5; // Default active commission levels: L1–L5 (37%). L6 disabled by default.
export const DEFAULT_MATRIX_DEPTH = 6; // Structural depth cap including optional L6 (L7/L8 excluded)
export const DEFAULT_L6_ENABLED = false as const; // L6 MUST remain disabled until explicit Super Admin enablement

export const APPROVED_LEVEL_RATES_BPS: ReadonlyArray<{ level: number; rateBps: AuthBps; label: string }> = [
  { level: 1, rateBps: 500, label: '5%' },
  { level: 2, rateBps: 1000, label: '10%' },
  { level: 3, rateBps: 800, label: '8%' },
  { level: 4, rateBps: 700, label: '7%' },
  { level: 5, rateBps: 700, label: '7%' },
  { level: 6, rateBps: 600, label: '6%' },
];
export const DEFAULT_ACTIVE_LEVEL_RATES_BPS: ReadonlyArray<{ level: number; rateBps: AuthBps; label: string }> =
  APPROVED_LEVEL_RATES_BPS.slice(0, 5); // L1–L5 only = 37%
export const APPROVED_TOTAL_ACTIVE_L1_L5_RATE_BPS: AuthBps = 3700; // 5 + 10 + 8 + 7 + 7 = 37% (default active)
export const APPROVED_TOTAL_LEVEL_RATE_BPS: AuthBps = 4300; // 5 + 10 + 8 + 7 + 7 + 6 = 43% (when L6 enabled by Super Admin)
export const OPTIONAL_L6_RATE_BPS: AuthBps = 600; // L6 = 6% (disabled by default; Super Admin controlled)
export const L5_TEAM_BUSINESS_RATE_BPS: AuthBps = 100; // Separate 1% of each eligible L5 member's own qualifying Team BV
export const INACTIVE_GPG_DEDUCTION_BPS: AuthBps = 0; // Deprecated 5pp deduction disabled — non-GPG routes 100% payable income to Company Reserve

export function getEffectiveLevelRatesBps(l6Enabled: boolean = false): ReadonlyArray<{ level: number; rateBps: AuthBps; label: string }> {
  return l6Enabled ? APPROVED_LEVEL_RATES_BPS : DEFAULT_ACTIVE_LEVEL_RATES_BPS;
}

export function getEffectiveTotalLevelRateBps(l6Enabled: boolean = false): AuthBps {
  return l6Enabled ? APPROVED_TOTAL_LEVEL_RATE_BPS : APPROVED_TOTAL_ACTIVE_L1_L5_RATE_BPS;
}

export const WHOLE_TEAM_BV_BONUS_RATE_BPS: AuthBps = 100; // Review-only: 1% Team Business Bonus (NOT auto-added to L1–L6)
export const DUKE_EXTRA_RATE_BPS: AuthBps = 50; // Review-only: 0.5% Duke additional (NOT auto-added to L1–L6)

/**
 * Retained ELEVA Rank Structure (REVIEW ONLY — MUST NOT be auto-added to L1–L6 commissions!)
 * Prevents double-paying any purchase through both rank and level commission.
 */
export interface ReviewOnlyRankBenefit {
  key: string;
  label: string;
  rateBps: AuthBps;
  displayRate: string;
  approximate: boolean;
  activeInCalculation: false;
  autoAddedToL1ToL6: false;
  status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL';
  notes: string;
}

export const REVIEW_ONLY_RANK_BENEFITS: ReadonlyArray<ReviewOnlyRankBenefit> = [
  { key: 'pre_marg', label: 'Pre-Marg', rateBps: 500, displayRate: '5%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Retained for review only; relationship with L1–L6 requires owner confirmation before activation.' },
  { key: 'marg', label: 'Marg', rateBps: 800, displayRate: '8%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Retained for review only; never double-paid with L1–L6.' },
  { key: 's_marg', label: 'S. Marg', rateBps: 300, displayRate: '3%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Retained for review only.' },
  { key: 'pre_duke', label: 'Pre-Duke', rateBps: 200, displayRate: '2%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Retained for review only.' },
  { key: 's_pre_duke', label: 'S. Pre-Duke', rateBps: 200, displayRate: '~2%', approximate: true, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Approximately 2% — exact percentage pending owner confirmation.' },
  { key: 'duke', label: 'Duke', rateBps: 100, displayRate: '1%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Qualification: ₹1.65 crore (₹1,65,00,000) rolling 3-month BV.' },
  { key: 'duke_additional', label: 'Duke additional', rateBps: 50, displayRate: '0.5%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Retained for review only.' },
  { key: 'team_business', label: 'Team Business', rateBps: 100, displayRate: '1%', approximate: false, activeInCalculation: false, autoAddedToL1ToL6: false, status: 'REVIEW_ONLY_PENDING_OWNER_APPROVAL', notes: 'Duke team-business bonus: 1% based on direct Duke team rolling 3-month BV (review only).' },
];

export const RANK_QUALIFICATION_RULES = {
  sSeniorDirectDukesRequired: 4,
  dukeRolling3MonthBvPaise: 1650000000, // ₹1.65 crore = ₹1,65,00,000
  dukeTeamBusinessBonusBps: 100, // 1% on direct Duke team's 3-month rolling BV (review only)
} as const;

export interface ApprovedTdsConfigBps {
  direct: AuthBps;
  levels: AuthBps;
  wholeTeamBvBonus: AuthBps;
  gpg: AuthBps;
  dukeExtra: AuthBps;
  rebate: AuthBps;
  other: AuthBps;
  approvalStatus: AuthApprovalStatus;
}

export const DEFAULT_DEMONSTRATION_TDS_BPS: ApprovedTdsConfigBps = {
  direct: 0, // PENDING_OWNER_APPROVAL (10% vs 11.11%) — never deduct guessed TDS
  levels: 0,
  wholeTeamBvBonus: 0,
  gpg: 0,
  dukeExtra: 0,
  rebate: 0,
  other: 0,
  approvalStatus: 'pending_confirmation',
};

export const AUTHORITATIVE_GPG_DEFAULTS = {
  personalGpgPaise: 250000, // ₹2,500.00/month (41% = ₹1,025.00 gross | 10% TDS ₹102.50 | Net ₹922.50)
  teamGpgPaise: 450000, // ₹4,500.00/month (41% = ₹1,845.00 gross | 10% TDS ₹184.50 | Net ₹1,660.50)
  defaultRateBps: 4100, // 41.00%
  defaultTdsBps: 1000, // 10.00% approved GPG TDS
  shirtQtyPerMonth: 1, // Personal: 1 Shirt + 1 Pant
  pantQtyPerMonth: 1,
  teamShirtQtyPerMonth: 2, // Team: 2 Shirts + 1 Pant
  teamPantQtyPerMonth: 1,
  tokenGenerationStartDay: 15,
  gracePeriodDays: 5,
  seniorOverrideRateBps: 200, // 2.00% per eligible Senior S deducted from lower-rank payout
} as const;

export const RANK_BV_THRESHOLDS_PAISE = {
  marg3MonthBvPaise: 155000000,     // ₹15,50,000.00
  preDuke3MonthBvPaise: 620000000,  // ₹62,00,000.00
  duke3MonthBvPaise: 1650000000,    // ₹1,65,00,000.00
} as const;

export const APPROVED_UPGRADE_DELTA_BV_PAISE: Record<string, AuthPaise> = {
  'F->B': 2800000, // ₹35,000 - ₹7,000 = ₹28,000.00
  'F->C': 9400000, // ₹1,01,000 - ₹7,000 = ₹94,000.00
  'B->C': 6600000, // ₹1,01,000 - ₹35,000 = ₹66,000.00
};

// ----------------------------------------------------------------------------
// 3. APPROVED PACKAGE DEFINITIONS (F, B, C)
// ----------------------------------------------------------------------------

export interface AuthoritativeCategoryRule {
  code: AuthPackageCode;
  name: string;
  packagePricePaise: AuthPaise; // Owner-approved full Package Price / BV (excl. GST)
  rapidMoneyPaise: AuthPaise; // Active Rapid Money (0 unless Owner re-confirms active funding)
  legacyRapidMoneyReferencePaise: AuthPaise; // Historical reference retained strictly for transparent feasibility views
  rapidMoneyRecipient: 'PURCHASING_MEMBER' | 'NONE';
  productAllocationBps: AuthBps; // Product Entitlement % (SEPARATE from cash income and token balances)
  productAllocationPaise: AuthPaise;
  directUplinePaise: AuthPaise; // Owner-approved Direct Income (strictly to Direct Sponsor)
  generatesUplineLevels: boolean; // Whether purchasing this package generates L1–L5 (and opt. L6) for eligible uplines
  commissionEligibleWhileBase: boolean; // Whether a member holding this package can RECEIVE commission as an upline
  canUpgradeTo: AuthPackageCode[];
  carryForwardBvOnUpgrade: boolean;
  priceStatus: AuthApprovalStatus;
  gstStatus: AuthApprovalStatus;
  defaultGstBps: AuthBps;
  notes: string;
}

export const AUTHORITATIVE_CATEGORY_RULES: Record<AuthPackageCode, AuthoritativeCategoryRule> = {
  C: {
    code: 'C',
    name: 'Count (Package C)',
    packagePricePaise: 10100000, // ₹1,01,000.00 (Purchase Limit, GST-exclusive)
    rapidMoneyPaise: 0, // Active Rapid Money not assumed until funding source is approved
    legacyRapidMoneyReferencePaise: 2086000, // ₹20,860.00 legacy reference for dual-view feasibility
    rapidMoneyRecipient: 'NONE',
    productAllocationBps: 10000, // 100% = ₹1,01,000.00 Purchase Limit (separate from GST)
    productAllocationPaise: 10100000,
    directUplinePaise: 1791000, // ₹17,910.00 Direct Income (Sponsor)
    generatesUplineLevels: true,
    commissionEligibleWhileBase: true,
    canUpgradeTo: [],
    carryForwardBvOnUpgrade: true,
    priceStatus: 'confirmed',
    gstStatus: 'confirmed',
    defaultGstBps: 1200, // 12% GST → ₹1,13,120.00 Invoice Total
    notes: 'Approved Package C: Purchase Limit ₹1,01,000 | GST 12% (₹12,120) | Invoice ₹1,13,120 | Direct ₹17,910. GST stays separate from Purchase Limit.',
  },
  B: {
    code: 'B',
    name: 'Baron (Package B)',
    packagePricePaise: 3500000, // ₹35,000.00 (Purchase Limit, GST-exclusive)
    rapidMoneyPaise: 0, // Active Rapid Money not assumed until funding source is approved
    legacyRapidMoneyReferencePaise: 700000, // ₹7,000.00 legacy reference for dual-view feasibility
    rapidMoneyRecipient: 'NONE',
    productAllocationBps: 10000, // 100% = ₹35,000.00 Purchase Limit (separate from GST)
    productAllocationPaise: 3500000,
    directUplinePaise: 620644, // ₹6,206.44 Direct Income (Sponsor)
    generatesUplineLevels: true,
    commissionEligibleWhileBase: true,
    canUpgradeTo: ['C'],
    carryForwardBvOnUpgrade: true,
    priceStatus: 'confirmed',
    gstStatus: 'confirmed',
    defaultGstBps: 1200, // 12% GST → ₹39,200.00 Invoice Total
    notes: 'Approved Package B: Purchase Limit ₹35,000 | GST 12% (₹4,200) | Invoice ₹39,200 | Direct ₹6,206.44. GST stays separate from Purchase Limit.',
  },
  F: {
    code: 'F',
    name: 'Franchise (Package F)',
    packagePricePaise: 700000, // ₹7,000.00 (Purchase Limit, GST-exclusive)
    rapidMoneyPaise: 0,
    legacyRapidMoneyReferencePaise: 0,
    rapidMoneyRecipient: 'NONE',
    productAllocationBps: 10000, // 100% = ₹7,000.00 Purchase Limit (0% GST)
    productAllocationPaise: 700000,
    directUplinePaise: 0,
    generatesUplineLevels: true, // Owner-approved: F purchases generate eligible upline L1–L5
    commissionEligibleWhileBase: false, // F members CANNOT receive L1–L5 commission until upgraded to B or C
    canUpgradeTo: ['B', 'C'],
    carryForwardBvOnUpgrade: true,
    priceStatus: 'confirmed',
    gstStatus: 'confirmed',
    defaultGstBps: 0, // 0% GST → ₹7,000.00 Invoice Total
    notes: 'Approved Package F: Purchase Limit ₹7,000 | GST 0% | Invoice ₹7,000 | Direct ₹0. F members cannot receive L1–L5 commission until upgraded to B or C.',
  },
};

// ----------------------------------------------------------------------------
// 4. AUTHORITATIVE RANK LADDER (PRE-MARG === PRE-MARQUESS)
// ----------------------------------------------------------------------------

export interface ElevaRankSpec {
  code: ElevaRankCode;
  order: number;
  label: string;
  aliases: string[];
  rateBps: AuthBps;
  canReceiveCommission: boolean;
  preMarquessDirectCountRequired?: number;
  rolling3MonthBvRequiredPaise?: AuthPaise;
  notes: string;
}

export const ELEVA_RANK_SPECS: ElevaRankSpec[] = [
  {
    code: 'FRANCHISE',
    order: 0,
    label: 'Franchise',
    aliases: ['F'],
    rateBps: 2000,
    canReceiveCommission: false,
    notes: 'Entry category (F). Earns ₹0 direct/level commission until upgraded to B or C; BV carries forward.',
  },
  {
    code: 'BARON',
    order: 1,
    label: 'Baron',
    aliases: ['B'],
    rateBps: 2500,
    canReceiveCommission: true,
    notes: 'Category B wholesale partner.',
  },
  {
    code: 'COUNT',
    order: 2,
    label: 'Count',
    aliases: ['C'],
    rateBps: 4100,
    canReceiveCommission: true,
    notes: 'Category C partner.',
  },
  {
    code: 'PRE_MARQUESS',
    order: 3,
    label: 'Pre-Marg',
    aliases: ['Pre-Margin', 'Pre-Marquess', 'R44%', 'PREMARQ'],
    rateBps: 4400,
    canReceiveCommission: true,
    preMarquessDirectCountRequired: 4,
    notes: 'Requires 4 unique direct Category C partners, each meeting Count 41% rank.',
  },
  {
    code: 'MARQUESS',
    order: 4,
    label: 'Marg',
    aliases: ['Marquess', 'MARQ'],
    rateBps: 4400,
    canReceiveCommission: true,
    rolling3MonthBvRequiredPaise: RANK_BV_THRESHOLDS_PAISE.marg3MonthBvPaise, // ₹15,50,000
    notes: 'Requires ₹15,50,000 eligible BV within 3 rolling months.',
  },
  {
    code: 'PRE_DUKE',
    order: 5,
    label: 'Pre-Duke',
    aliases: ['R46%', 'PREDUKE'],
    rateBps: 4600,
    canReceiveCommission: true,
    rolling3MonthBvRequiredPaise: RANK_BV_THRESHOLDS_PAISE.preDuke3MonthBvPaise, // ₹62,00,000
    notes: 'Requires ₹62,00,000 eligible BV within 3 rolling months.',
  },
  {
    code: 'DUKE',
    order: 6,
    label: 'Duke',
    aliases: ['DUKE'],
    rateBps: 4600,
    canReceiveCommission: true,
    rolling3MonthBvRequiredPaise: RANK_BV_THRESHOLDS_PAISE.duke3MonthBvPaise, // ₹1,65,00,000
    notes: 'Requires ₹1,65,00,000 eligible BV within 3 rolling months.',
  },
];

export function getRankSpec(code: ElevaRankCode): ElevaRankSpec {
  return ELEVA_RANK_SPECS.find((r) => r.code === code) || ELEVA_RANK_SPECS[0];
}

export function normalizeRankCode(raw: string | null | undefined): ElevaRankCode {
  const s = String(raw || '').trim().toUpperCase().replace(/[\s_-]+/g, '_');
  if (
    s === 'PRE_MARGIN' ||
    s === 'PREMARGIN' ||
    s === 'PRE_MARQUESS' ||
    s === 'PREMARQUESS' ||
    s === 'PRE_MARG' ||
    s === 'PREMARG' ||
    s === 'R44%' ||
    s === 'PREMARQ'
  ) {
    return 'PRE_MARQUESS';
  }
  if (s === 'MARQUESS' || s === 'MARQ' || s === 'MARG') return 'MARQUESS';
  if (s === 'PRE_DUKE' || s === 'PREDUKE' || s === 'R46%') return 'PRE_DUKE';
  if (s === 'DUKE') return 'DUKE';
  if (s === 'COUNT' || s === 'C') return 'COUNT';
  if (s === 'BARON' || s === 'B') return 'BARON';
  return 'FRANCHISE';
}

// ----------------------------------------------------------------------------
// 5. PACKAGE SPLIT, UPGRADE DELTA & FINANCIAL FUNDING VALIDATOR
// ----------------------------------------------------------------------------

export interface AuthoritativePackageSplit {
  packageCode: AuthPackageCode;
  basePricePaise: AuthPaise;
  gstBps: AuthBps;
  gstAmountPaise: AuthPaise;
  grossInvoicePaise: AuthPaise;
  productAllocationBps: AuthBps;
  productAllocationPaise: AuthPaise;
  rapidMoneyPaise: AuthPaise;
  rapidMoneyRecipient: 'PURCHASING_MEMBER' | 'NONE';
  directUplinePaise: AuthPaise;
  directUplineRecipient: 'SPONSOR' | 'NONE';
  l6Enabled: boolean;
  l6PotentialPaise: AuthPaise;
  legacyRapidMoneyReferencePaise: AuthPaise;
  fundingDeltaWithLegacyRapidPaise: AuthPaise;
  levelPoolL1ToL5Bps: AuthBps; // L1–L5 active default BPS (3700 bps = 37%)
  levelPoolL1ToL5Paise: AuthPaise; // L1–L5 paise on full Package BV
  levelPoolL1ToL6Bps: AuthBps; // Effective active BPS (3700 default, 4300 when Super Admin enables L6)
  levelPoolL1ToL6Paise: AuthPaise; // Effective active level pool paise
  levelBreakdownPaise: Array<{
    level: number;
    originalPackageAmountPaise: AuthPaise;
    rateBps: AuthBps;
    amountPaise: AuthPaise;
    eligible: boolean;
    enabled: boolean;
  }>;
  totalCashCommissionsPaise: AuthPaise; // Direct + Active Levels + Active Rapid Money (EXCLUDES non-cash Product Entitlement)
  remainingCashFundingPaise: AuthPaise; // Package BV minus cash commissions ONLY (before Product Entitlement obligation)
  totalBeforeWholeTeamBonusPaise: AuthPaise; // Cash commissions + non-cash Product Entitlement obligation
  remainingBeforeWholeTeamBonusPaise: AuthPaise; // Remaining total package funding after Product Entitlement obligation
  wholeTeamBonusContributionPaise: AuthPaise; // Review-only (0 auto-added to level pool)
  totalWithWholeTeamBonusPaise: AuthPaise;
  fundingDeltaPaise: AuthPaise; // Negative = SHORTAGE, Positive = EXCESS, Zero = BALANCED
  shortagePaise: AuthPaise; // Positive magnitude when over-allocated
  excessPaise: AuthPaise; // Positive magnitude when remaining
  allocationStatus: 'SHORTAGE' | 'EXCESS' | 'BALANCED';
  fundingStatus: 'FUNDED' | 'SHORTFALL';
  matrixCommissionBaseBvPaise: AuthPaise;
  unallocatedReservePaise: AuthPaise;
  totalAllocatedPaise: AuthPaise;
  isBalanced: boolean;
  generatesUplineLevels: boolean;
  commissionEligible: boolean;
  ownerApproved: false;
  configurationApprovalStatus: 'PENDING_OWNER_APPROVAL';
  formulaTrace: string[];
  warnings: string[];
}

export function calculateAuthoritativePackageSplit(params: {
  packageCode: AuthPackageCode;
  eligibleBvPaise?: AuthPaise;
  customGstBps?: AuthBps;
  customProductAllocationBps?: AuthBps;
  customRebatePaise?: AuthPaise;
  customDirectPaise?: AuthPaise;
  includeL1ToL6InAllocation?: boolean;
  l6Enabled?: boolean;
  includeLegacyRapidMoney?: boolean;
}): AuthoritativePackageSplit {
  const rule = AUTHORITATIVE_CATEGORY_RULES[params.packageCode];
  const basePricePaise = rule.packagePricePaise;
  const gstBps = params.customGstBps ?? rule.defaultGstBps;
  const gstAmountPaise = applyBasisPoints(basePricePaise, gstBps);
  const grossInvoicePaise = basePricePaise + gstAmountPaise;
  const l6Enabled = Boolean(params.l6Enabled ?? DEFAULT_L6_ENABLED);

  // Product entitlement is strictly separate from all cash income and token balances.
  const productAllocationBps = params.customProductAllocationBps ?? rule.productAllocationBps;
  const productAllocationPaise =
    params.customProductAllocationBps !== undefined
      ? applyBasisPoints(basePricePaise, productAllocationBps)
      : rule.productAllocationPaise;

  const legacyRapidMoneyReferencePaise = rule.legacyRapidMoneyReferencePaise;
  const rapidMoneyPaise =
    params.customRebatePaise ??
    (params.includeLegacyRapidMoney ? legacyRapidMoneyReferencePaise : rule.rapidMoneyPaise);
  const directUplinePaise = params.customDirectPaise ?? rule.directUplinePaise;

  // Commission calculation base = FULL Package BV
  const matrixCommissionBaseBvPaise =
    params.eligibleBvPaise !== undefined
      ? Math.max(0, Math.round(params.eligibleBvPaise))
      : basePricePaise;

  const includeLevels = params.includeL1ToL6InAllocation !== false;
  const levelBreakdownPaise = APPROVED_LEVEL_RATES_BPS.map((lvl) => {
    const enabled = lvl.level <= 5 ? true : l6Enabled;
    const eligible = rule.generatesUplineLevels && enabled;
    return {
      level: lvl.level,
      originalPackageAmountPaise: matrixCommissionBaseBvPaise,
      rateBps: lvl.rateBps,
      amountPaise: eligible ? applyBasisPoints(matrixCommissionBaseBvPaise, lvl.rateBps) : 0,
      eligible,
      enabled,
    };
  });

  const l6PotentialPaise = rule.generatesUplineLevels
    ? applyBasisPoints(matrixCommissionBaseBvPaise, OPTIONAL_L6_RATE_BPS)
    : 0;
  const levelPoolL1ToL5Paise = includeLevels
    ? levelBreakdownPaise
        .filter((r) => r.level >= 1 && r.level <= 5)
        .reduce((sum, row) => sum + row.amountPaise, 0)
    : 0;
  const levelPoolL1ToL5Bps =
    includeLevels && rule.generatesUplineLevels ? APPROVED_TOTAL_ACTIVE_L1_L5_RATE_BPS : 0;

  const activeLevelPoolPaise = includeLevels
    ? levelBreakdownPaise.reduce((sum, row) => sum + row.amountPaise, 0)
    : 0;
  const activeLevelPoolBps =
    includeLevels && rule.generatesUplineLevels ? getEffectiveTotalLevelRateBps(l6Enabled) : 0;

  // SEPARATED: Cash commissions ONLY vs. Non-cash Product Entitlement obligation
  const totalCashCommissionsPaise = directUplinePaise + activeLevelPoolPaise + rapidMoneyPaise;
  const remainingCashFundingPaise = basePricePaise - totalCashCommissionsPaise;
  const totalBeforeWholeTeamBonusPaise = totalCashCommissionsPaise + productAllocationPaise;
  const remainingBeforeWholeTeamBonusPaise = basePricePaise - totalBeforeWholeTeamBonusPaise;

  const totalWithLegacyRapid =
    params.includeLegacyRapidMoney
      ? totalBeforeWholeTeamBonusPaise
      : totalBeforeWholeTeamBonusPaise + legacyRapidMoneyReferencePaise;
  const fundingDeltaWithLegacyRapidPaise = basePricePaise - totalWithLegacyRapid;

  // Review-only rank bonuses are NEVER auto-added to level pool to prevent double-paying
  const wholeTeamBonusContributionPaise = 0;
  const totalWithWholeTeamBonusPaise = totalBeforeWholeTeamBonusPaise;
  const fundingDeltaPaise = remainingBeforeWholeTeamBonusPaise;
  const shortagePaise = fundingDeltaPaise < 0 ? -fundingDeltaPaise : 0;
  const excessPaise = fundingDeltaPaise > 0 ? fundingDeltaPaise : 0;
  const allocationStatus: 'SHORTAGE' | 'EXCESS' | 'BALANCED' =
    fundingDeltaPaise < 0 ? 'SHORTAGE' : fundingDeltaPaise > 0 ? 'EXCESS' : 'BALANCED';
  const fundingStatus: 'FUNDED' | 'SHORTFALL' = fundingDeltaPaise >= 0 ? 'FUNDED' : 'SHORTFALL';

  const unallocatedReservePaise = Math.max(0, remainingBeforeWholeTeamBonusPaise);
  const totalAllocatedPaise = totalBeforeWholeTeamBonusPaise + unallocatedReservePaise;

  const activeLabel = l6Enabled ? 'L1–L6 (43%, L6 Super Admin enabled)' : 'L1–L5 (37%, L6 disabled by default)';
  const warnings: string[] = [
    `PENDING_OWNER_APPROVAL: Final commission pool funding, TDS, Rank/GPG funding sources, and bank payouts remain locked. Active level config: ${activeLabel}.`,
    'Product Entitlement is tracked strictly separately from cash commissions and Internal Income Credit Token balances.',
  ];
  if (rule.code === 'F') {
    warnings.push('Package F purchases generate eligible upline L1–L5 (₹2,590.00); F members cannot receive commissions as uplines until upgraded to B or C.');
  }
  if (rule.gstStatus === 'pending_confirmation') {
    warnings.push(`Package ${rule.code} GST treatment (${(gstBps / 100).toFixed(2)}%) is configurable pending verified tax approval.`);
  }
  if (shortagePaise > 0) {
    warnings.push(
      `SHORTAGE on Package ${rule.code}: Cash commissions (${formatInrFromPaise(totalCashCommissionsPaise)}) + separate Product Obligation (${formatInrFromPaise(productAllocationPaise)}) equal ${formatInrFromPaise(totalBeforeWholeTeamBonusPaise)}, exceeding package BV ${formatInrFromPaise(basePricePaise)} by ${formatInrFromPaise(shortagePaise)}. Live bank payout remains disabled.`
    );
  } else if (excessPaise > 0 && rule.generatesUplineLevels) {
    warnings.push(
      `REMAINING on Package ${rule.code} (without legacy Rapid): ${formatInrFromPaise(excessPaise)} unallocated before TDS, L5 Team Business 1%, Rank, GPG, and any approved Rapid Money.`
    );
  }
  if (legacyRapidMoneyReferencePaise > 0 && fundingDeltaWithLegacyRapidPaise < 0) {
    warnings.push(
      `FEASIBILITY ALERT (with legacy Rapid ${formatInrFromPaise(legacyRapidMoneyReferencePaise)}): Package ${rule.code} shows SHORTFALL of ${formatInrFromPaise(fundingDeltaWithLegacyRapidPaise)}. No funding source has been invented.`
    );
  }
  if (!rule.commissionEligibleWhileBase) {
    warnings.push('Package F members cannot receive commissions as uplines until upgraded to B or C (BV carries forward on upgrade; F purchases generate upline L1–L5 = ₹2,590.00).');
  }

  return {
    packageCode: rule.code,
    basePricePaise,
    gstBps,
    gstAmountPaise,
    grossInvoicePaise,
    productAllocationBps,
    productAllocationPaise,
    rapidMoneyPaise,
    rapidMoneyRecipient: rapidMoneyPaise > 0 ? 'PURCHASING_MEMBER' : 'NONE',
    directUplinePaise,
    directUplineRecipient: directUplinePaise > 0 ? 'SPONSOR' : 'NONE',
    l6Enabled,
    l6PotentialPaise,
    legacyRapidMoneyReferencePaise,
    fundingDeltaWithLegacyRapidPaise,
    levelPoolL1ToL5Bps,
    levelPoolL1ToL5Paise,
    levelPoolL1ToL6Bps: activeLevelPoolBps,
    levelPoolL1ToL6Paise: activeLevelPoolPaise,
    levelBreakdownPaise,
    totalCashCommissionsPaise,
    remainingCashFundingPaise,
    totalBeforeWholeTeamBonusPaise,
    remainingBeforeWholeTeamBonusPaise,
    wholeTeamBonusContributionPaise,
    totalWithWholeTeamBonusPaise,
    fundingDeltaPaise,
    shortagePaise,
    excessPaise,
    allocationStatus,
    fundingStatus,
    matrixCommissionBaseBvPaise,
    unallocatedReservePaise,
    totalAllocatedPaise,
    isBalanced: fundingDeltaPaise >= 0 && totalAllocatedPaise === basePricePaise,
    generatesUplineLevels: rule.generatesUplineLevels,
    commissionEligible: rule.commissionEligibleWhileBase,
    ownerApproved: false,
    configurationApprovalStatus: 'PENDING_OWNER_APPROVAL',
    formulaTrace: [
      `Base Package BV (${rule.code}) = ${formatInrFromPaise(basePricePaise)} | GST (${(gstBps / 100).toFixed(2)}%) = ${formatInrFromPaise(gstAmountPaise)} -> Gross = ${formatInrFromPaise(grossInvoicePaise)}`,
      `Cash Commissions: Direct (Sponsor) = ${formatInrFromPaise(directUplinePaise)} | Active Levels ${activeLabel} = ${formatInrFromPaise(activeLevelPoolPaise)} | Rapid (Active) = ${formatInrFromPaise(rapidMoneyPaise)} -> Remaining Cash Funding = ${formatInrFromPaise(remainingCashFundingPaise)}`,
      `Separate Non-Cash Product Entitlement (${(productAllocationBps / 100).toFixed(0)}%) = ${formatInrFromPaise(productAllocationPaise)} -> Remaining Total Package Funding = ${formatInrFromPaise(remainingBeforeWholeTeamBonusPaise)}`,
      ...levelBreakdownPaise.map((l) => `L${l.level} (${(l.rateBps / 100).toFixed(0)}% of ${formatInrFromPaise(l.originalPackageAmountPaise)}) = ${formatInrFromPaise(l.amountPaise)}${!l.enabled ? ' [L6 DISABLED]' : !l.eligible ? ' [INELIGIBLE]' : ''}`),
      `Reconciliation (excl. legacy Rapid): ${allocationStatus} ${formatInrFromPaise(fundingDeltaPaise)} | With legacy Rapid (${formatInrFromPaise(legacyRapidMoneyReferencePaise)}): ${formatInrFromPaise(fundingDeltaWithLegacyRapidPaise)}`,
    ],
    warnings,
  };
}

export interface PackageUpgradeCalculation {
  fromPackage: AuthPackageCode;
  toPackage: AuthPackageCode;
  valid: boolean;
  error?: string;
  previousPaidBvPaise: AuthPaise;
  targetBvPaise: AuthPaise;
  incrementalBvPaise: AuthPaise;
  incrementalProductAllocationPaise: AuthPaise;
  incrementalDirectPaise: AuthPaise;
  incrementalRebatePaise: AuthPaise;
  incrementalLevelPoolL1ToL5Paise: AuthPaise;
  idempotencyKey: string;
}

export function calculatePackageUpgradeDelta(params: {
  accountId: string;
  fromPackage: AuthPackageCode;
  toPackage: AuthPackageCode;
}): PackageUpgradeCalculation {
  const fromRule = AUTHORITATIVE_CATEGORY_RULES[params.fromPackage];
  const toRule = AUTHORITATIVE_CATEGORY_RULES[params.toPackage];
  const key = `${params.fromPackage}->${params.toPackage}`;
  const expectedDelta = APPROVED_UPGRADE_DELTA_BV_PAISE[key];

  if (expectedDelta === undefined) {
    return {
      fromPackage: params.fromPackage,
      toPackage: params.toPackage,
      valid: false,
      error: `Invalid upgrade path: ${params.fromPackage} to ${params.toPackage}. Only F→B, F→C, and B→C are permitted.`,
      previousPaidBvPaise: fromRule.packagePricePaise,
      targetBvPaise: toRule.packagePricePaise,
      incrementalBvPaise: 0,
      incrementalProductAllocationPaise: 0,
      incrementalDirectPaise: 0,
      incrementalRebatePaise: 0,
      incrementalLevelPoolL1ToL5Paise: 0,
      idempotencyKey: `upgrade::${params.accountId}::${key}`,
    };
  }

  const incrementalBvPaise = toRule.packagePricePaise - fromRule.packagePricePaise;
  const incrementalProductAllocationPaise = Math.max(0, toRule.productAllocationPaise - fromRule.productAllocationPaise);
  const incrementalDirectPaise = Math.max(0, toRule.directUplinePaise - fromRule.directUplinePaise);
  const incrementalRebatePaise = Math.max(0, toRule.rapidMoneyPaise - fromRule.rapidMoneyPaise);
  const incrementalLevelPoolL1ToL5Paise = applyBasisPoints(incrementalBvPaise, APPROVED_TOTAL_LEVEL_RATE_BPS);

  return {
    fromPackage: params.fromPackage,
    toPackage: params.toPackage,
    valid: incrementalBvPaise === expectedDelta,
    previousPaidBvPaise: fromRule.packagePricePaise,
    targetBvPaise: toRule.packagePricePaise,
    incrementalBvPaise,
    incrementalProductAllocationPaise,
    incrementalDirectPaise,
    incrementalRebatePaise,
    incrementalLevelPoolL1ToL5Paise,
    idempotencyKey: `upgrade::${params.accountId}::${key}`,
  };
}

// ----------------------------------------------------------------------------
// 6. RANK & BUSINESS VOLUME QUALIFICATION (SEPARATE FROM PAYOUTS)
// ----------------------------------------------------------------------------

export interface DirectPartnerRankInput {
  accountId: string;
  packageCode: AuthPackageCode;
  isActive: boolean;
  isArchived: boolean;
  paymentVerified: boolean;
  isRefunded: boolean;
  rankCode: ElevaRankCode;
}

export interface RankChallengeRow {
  rankTarget: 'Pre-Marg' | 'Marg' | 'Pre-Duke' | 'Duke';
  metricType: 'direct_members' | 'rolling_3m_bv';
  requiredDisplay: string;
  requiredValue: number;
  achievedValue: number;
  remainingValue: number;
  status: 'achieved' | 'pending';
  note: string;
}

export interface RankEvaluationResult {
  accountId: string;
  currentCategory: AuthPackageCode;
  previousRank: ElevaRankCode;
  achievedRank: ElevaRankCode;
  rankRateBps: AuthBps;
  canReceiveCommission: boolean;
  qualifyingDirectCountC41: number;
  qualifyingDirectCountBF: number;
  preMarquessQualified: boolean;
  rolling3MonthTeamBvPaise: AuthPaise;
  carriedForwardBvPaise: AuthPaise;
  marquessQualified: boolean;
  preDukeQualified: boolean;
  dukeQualified: boolean;
  challengeRows: RankChallengeRow[];
  explanation: string;
}

export function evaluateAuthoritativeRank(params: {
  accountId: string;
  currentCategory: AuthPackageCode;
  previousRank: ElevaRankCode;
  directPartners: DirectPartnerRankInput[]; // Strictly FIRST-LINE sponsor === accountId
  teamBvByMonthPaise: Array<{ monthKey: string; eligibleMixedBvPaise: AuthPaise }>;
  targetMonthKey: string; // YYYY-MM
  carriedForwardBvPaise?: AuthPaise;
}): RankEvaluationResult {
  const seen = new Set<string>();
  let qualifyingDirectCountC41 = 0;
  let qualifyingDirectCountBF = 0;

  for (const p of params.directPartners) {
    if (!p.accountId || p.accountId === params.accountId || seen.has(p.accountId)) continue;
    seen.add(p.accountId);
    if (!p.isActive || p.isArchived || !p.paymentVerified || p.isRefunded) continue;

    if (p.packageCode === 'C') {
      const rankOrder = getRankSpec(p.rankCode).order;
      if (rankOrder >= getRankSpec('COUNT').order) {
        qualifyingDirectCountC41 += 1;
      }
    } else if (p.packageCode === 'B' || p.packageCode === 'F') {
      qualifyingDirectCountBF += 1;
    }
  }

  // Rolling 3-month window ending at targetMonthKey (inclusive)
  const [yStr, mStr] = params.targetMonthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const validMonths = new Set<string>();
  if (Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12) {
    for (let back = 0; back < 3; back++) {
      const dt = new Date(Date.UTC(y, m - 1 - back, 1));
      validMonths.add(dt.toISOString().slice(0, 7));
    }
  }

  const carriedForwardBvPaise = Math.max(0, Math.round(params.carriedForwardBvPaise ?? 0));
  const rolling3MonthTeamBvPaise =
    params.teamBvByMonthPaise
      .filter((row) => validMonths.has(row.monthKey))
      .reduce((sum, row) => sum + Math.max(0, Math.round(row.eligibleMixedBvPaise)), 0) +
    carriedForwardBvPaise;

  const baseRankFromCategory: ElevaRankCode =
    params.currentCategory === 'C'
      ? 'COUNT'
      : params.currentCategory === 'B'
      ? 'BARON'
      : 'FRANCHISE';

  // Approved Pre-Marquess rule:
  //   Strictly 4 unique direct Category C partners, each meeting Count 41% rank.
  const preMarquessQualified = qualifyingDirectCountC41 >= 4;
  const preMargAchievedCount = Math.min(4, qualifyingDirectCountC41);

  const marquessQualified = rolling3MonthTeamBvPaise >= RANK_BV_THRESHOLDS_PAISE.marg3MonthBvPaise;
  const preDukeQualified = rolling3MonthTeamBvPaise >= RANK_BV_THRESHOLDS_PAISE.preDuke3MonthBvPaise;
  const dukeQualified = rolling3MonthTeamBvPaise >= RANK_BV_THRESHOLDS_PAISE.duke3MonthBvPaise;

  let computedRank: ElevaRankCode = baseRankFromCategory;
  if (preMarquessQualified) computedRank = 'PRE_MARQUESS';
  if (marquessQualified && getRankSpec(computedRank).order < getRankSpec('MARQUESS').order) {
    computedRank = 'MARQUESS';
  }
  if (preDukeQualified && getRankSpec(computedRank).order < getRankSpec('PRE_DUKE').order) {
    computedRank = 'PRE_DUKE';
  }
  if (dukeQualified && getRankSpec(computedRank).order < getRankSpec('DUKE').order) {
    computedRank = 'DUKE';
  }

  // Never demote previously earned higher rank
  const achievedRank =
    getRankSpec(params.previousRank).order > getRankSpec(computedRank).order
      ? params.previousRank
      : computedRank;

  const spec = getRankSpec(achievedRank);
  const canReceiveCommission = params.currentCategory !== 'F' || spec.order >= getRankSpec('BARON').order;

  const challengeRows: RankChallengeRow[] = [
    {
      rankTarget: 'Pre-Marg',
      metricType: 'direct_members',
      requiredDisplay: '4 unique direct Category C (Count 41%)',
      requiredValue: 4,
      achievedValue: Math.min(4, preMargAchievedCount),
      remainingValue: Math.max(0, 4 - preMargAchievedCount),
      status: preMarquessQualified ? 'achieved' : 'pending',
      note: 'Strictly 4 unique first-line direct Category C partners each at Count 41% rank.',
    },
    {
      rankTarget: 'Marg',
      metricType: 'rolling_3m_bv',
      requiredDisplay: formatInrFromPaise(RANK_BV_THRESHOLDS_PAISE.marg3MonthBvPaise),
      requiredValue: RANK_BV_THRESHOLDS_PAISE.marg3MonthBvPaise,
      achievedValue: rolling3MonthTeamBvPaise,
      remainingValue: Math.max(0, RANK_BV_THRESHOLDS_PAISE.marg3MonthBvPaise - rolling3MonthTeamBvPaise),
      status: marquessQualified ? 'achieved' : 'pending',
      note: 'Rolling 3-month team BV.',
    },
    {
      rankTarget: 'Pre-Duke',
      metricType: 'rolling_3m_bv',
      requiredDisplay: formatInrFromPaise(RANK_BV_THRESHOLDS_PAISE.preDuke3MonthBvPaise),
      requiredValue: RANK_BV_THRESHOLDS_PAISE.preDuke3MonthBvPaise,
      achievedValue: rolling3MonthTeamBvPaise,
      remainingValue: Math.max(0, RANK_BV_THRESHOLDS_PAISE.preDuke3MonthBvPaise - rolling3MonthTeamBvPaise),
      status: preDukeQualified ? 'achieved' : 'pending',
      note: 'Rolling 3-month team BV.',
    },
    {
      rankTarget: 'Duke',
      metricType: 'rolling_3m_bv',
      requiredDisplay: formatInrFromPaise(RANK_BV_THRESHOLDS_PAISE.duke3MonthBvPaise),
      requiredValue: RANK_BV_THRESHOLDS_PAISE.duke3MonthBvPaise,
      achievedValue: rolling3MonthTeamBvPaise,
      remainingValue: Math.max(0, RANK_BV_THRESHOLDS_PAISE.duke3MonthBvPaise - rolling3MonthTeamBvPaise),
      status: dukeQualified ? 'achieved' : 'pending',
      note: 'Rolling 3-month team BV.',
    },
  ];

  return {
    accountId: params.accountId,
    currentCategory: params.currentCategory,
    previousRank: params.previousRank,
    achievedRank,
    rankRateBps: spec.rateBps,
    canReceiveCommission,
    qualifyingDirectCountC41,
    qualifyingDirectCountBF,
    preMarquessQualified,
    rolling3MonthTeamBvPaise,
    carriedForwardBvPaise,
    marquessQualified,
    preDukeQualified,
    dukeQualified,
    challengeRows,
    explanation: `Pre-Marg direct: ${preMargAchievedCount}/4 (C=${qualifyingDirectCountC41}, B/F=${qualifyingDirectCountBF}). Rolling 3m BV: ${formatInrFromPaise(rolling3MonthTeamBvPaise)}. Achieved: ${spec.label}.`,
  };
}

// ----------------------------------------------------------------------------
// 7. MUTUALLY EXCLUSIVE PERSONAL / TEAM GPG (₹2,500 / ₹4,500 × 41%, TDS pending verification)
// ----------------------------------------------------------------------------

export interface AuthoritativeGpgEvalResult {
  accountId: string;
  monthKey: string;
  activeGpgType: ActiveGpgType;
  renewalAmountPaise: AuthPaise;
  gpgRateBps: AuthBps;
  gpgGrossPaise: AuthPaise;
  gpgTdsBps: AuthBps;
  gpgTdsPaise: AuthPaise;
  gpgNetPaise: AuthPaise;
  personalTargetPaise: AuthPaise;
  teamTargetPaise: AuthPaise;
  personalPaidPaise: AuthPaise;
  teamPaidPaise: AuthPaise;
  personalQualified: boolean;
  teamQualified: boolean;
  isQualified: boolean;
  staysInTeamBv: true;
  incomeRedirectedToCompanyReserve: boolean;
  unusedProductEntitlementPreserved: true;
  shirtEntitlementQty: number;
  pantEntitlementQty: number;
  formulaTrace: string[];
}

export function evaluateAuthoritativeGpg(params: {
  accountId: string;
  monthKey: string;
  activeGpgType?: ActiveGpgType;
  personalPaidPaise: AuthPaise;
  teamPaidPaise: AuthPaise;
  personalTargetPaise?: AuthPaise;
  teamTargetPaise?: AuthPaise;
  gpgRateBps?: AuthBps;
  gpgTdsBps?: AuthBps;
}): AuthoritativeGpgEvalResult {
  const personalTargetPaise = params.personalTargetPaise ?? AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise;
  const teamTargetPaise = params.teamTargetPaise ?? AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise;
  const gpgRateBps = params.gpgRateBps ?? AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps;
  const gpgTdsBps = params.gpgTdsBps ?? AUTHORITATIVE_GPG_DEFAULTS.defaultTdsBps;
  const personalPaidPaise = Math.max(0, Math.round(params.personalPaidPaise));
  const teamPaidPaise = Math.max(0, Math.round(params.teamPaidPaise));

  // Enforce STRICT mutual exclusion: ONLY one GPG type can be active at a time.
  let activeGpgType: ActiveGpgType = 'none';
  if (params.activeGpgType) {
    activeGpgType = params.activeGpgType;
  } else if (teamPaidPaise >= teamTargetPaise) {
    activeGpgType = 'team';
  } else if (personalPaidPaise >= personalTargetPaise) {
    activeGpgType = 'personal';
  }

  const personalQualified = activeGpgType === 'personal' && personalPaidPaise >= personalTargetPaise;
  const teamQualified = activeGpgType === 'team' && teamPaidPaise >= teamTargetPaise;
  const isQualified = personalQualified || teamQualified;

  const renewalAmountPaise =
    activeGpgType === 'team'
      ? teamTargetPaise
      : activeGpgType === 'personal'
      ? personalTargetPaise
      : 0;

  const gpgGrossPaise = isQualified ? applyBasisPoints(renewalAmountPaise, gpgRateBps) : 0;
  const gpgTdsPaise = isQualified ? applyBasisPoints(gpgGrossPaise, gpgTdsBps) : 0;
  const gpgNetPaise = gpgGrossPaise - gpgTdsPaise;

  return {
    accountId: params.accountId,
    monthKey: params.monthKey,
    activeGpgType: isQualified ? activeGpgType : 'none',
    renewalAmountPaise: isQualified ? renewalAmountPaise : 0,
    gpgRateBps: isQualified ? gpgRateBps : 0,
    gpgGrossPaise,
    gpgTdsBps,
    gpgTdsPaise,
    gpgNetPaise,
    personalTargetPaise,
    teamTargetPaise,
    personalPaidPaise,
    teamPaidPaise,
    personalQualified,
    teamQualified,
    isQualified,
    staysInTeamBv: true,
    incomeRedirectedToCompanyReserve: !isQualified,
    unusedProductEntitlementPreserved: true,
    shirtEntitlementQty: teamQualified
      ? AUTHORITATIVE_GPG_DEFAULTS.teamShirtQtyPerMonth
      : personalQualified
      ? AUTHORITATIVE_GPG_DEFAULTS.shirtQtyPerMonth
      : 0,
    pantEntitlementQty: teamQualified
      ? AUTHORITATIVE_GPG_DEFAULTS.teamPantQtyPerMonth
      : personalQualified
      ? AUTHORITATIVE_GPG_DEFAULTS.pantQtyPerMonth
      : 0,
    formulaTrace: [
      `Active GPG Type (mutually exclusive): ${(isQualified ? activeGpgType : 'none').toUpperCase()}`,
      `Renewal Amount: ${formatInrFromPaise(isQualified ? renewalAmountPaise : 0)} × ${(gpgRateBps / 100).toFixed(2)}% = ${formatInrFromPaise(gpgGrossPaise)} gross`,
      `GPG TDS (${(gpgTdsBps / 100).toFixed(2)}%): ${formatInrFromPaise(gpgTdsPaise)} -> Net GPG Income: ${formatInrFromPaise(gpgNetPaise)}`,
      `Unused product entitlement remains SAFE when GPG stops.`,
    ],
  };
}

// ----------------------------------------------------------------------------
// 8. WHOLE TEAM BV BONUS (OPTION A ONLY) & DUKE EXTRA (GATED)
// ----------------------------------------------------------------------------

export function calculateWholeTeamBvBonus(params: {
  wholeTeamBvPaise: AuthPaise;
  rateBps?: AuthBps;
  tdsBps?: AuthBps;
  fundingApproved: boolean;
  monthKey: string;
  accountId: string;
}): {
  idempotencyKey: string;
  wholeTeamBvPaise: AuthPaise;
  rateBps: AuthBps;
  grossPaise: AuthPaise;
  tdsBps: AuthBps;
  tdsPaise: AuthPaise;
  netPaise: AuthPaise;
  status: 'PAYABLE' | 'BLOCKED_PENDING_FUNDING';
  reason: string;
} {
  const wholeTeamBvPaise = Math.max(0, Math.round(params.wholeTeamBvPaise));
  const rateBps = params.rateBps ?? WHOLE_TEAM_BV_BONUS_RATE_BPS;
  const tdsBps = params.tdsBps ?? DEFAULT_DEMONSTRATION_TDS_BPS.wholeTeamBvBonus;
  const grossPaise = applyBasisPoints(wholeTeamBvPaise, rateBps);
  const tdsPaise = applyBasisPoints(grossPaise, tdsBps);
  const netPaise = grossPaise - tdsPaise;
  return {
    idempotencyKey: `wtbv_bonus::${params.accountId}::${params.monthKey}`,
    wholeTeamBvPaise,
    rateBps,
    grossPaise,
    tdsBps,
    tdsPaise,
    netPaise,
    status: params.fundingApproved ? 'PAYABLE' : 'BLOCKED_PENDING_FUNDING',
    reason: params.fundingApproved
      ? `Option A: ${formatInrFromPaise(wholeTeamBvPaise)} × ${(rateBps / 100).toFixed(2)}% = ${formatInrFromPaise(grossPaise)} gross.`
      : 'Blocked until funding source for 1% Whole Team BV Bonus is approved.',
  };
}

export function calculateDukeExtra(params: {
  eligibleTotalTeamBvPaise: AuthPaise;
  rateBps?: AuthBps;
  tdsBps?: AuthBps;
  enabledForLivePayout?: boolean;
}): {
  eligibleTotalTeamBvPaise: AuthPaise;
  rateBps: AuthBps;
  grossPaise: AuthPaise;
  tdsBps: AuthBps;
  tdsPaise: AuthPaise;
  netPaise: AuthPaise;
  enabledForLivePayout: boolean;
  status: 'DISABLED_PENDING_APPROVAL' | 'PAYABLE';
  reason: string;
} {
  const eligibleTotalTeamBvPaise = Math.max(0, Math.round(params.eligibleTotalTeamBvPaise));
  const rateBps = params.rateBps ?? DUKE_EXTRA_RATE_BPS;
  const tdsBps = params.tdsBps ?? DEFAULT_DEMONSTRATION_TDS_BPS.dukeExtra;
  const grossPaise = applyBasisPoints(eligibleTotalTeamBvPaise, rateBps);
  const tdsPaise = applyBasisPoints(grossPaise, tdsBps);
  const netPaise = grossPaise - tdsPaise;
  const enabled = Boolean(params.enabledForLivePayout);
  return {
    eligibleTotalTeamBvPaise,
    rateBps,
    grossPaise,
    tdsBps,
    tdsPaise,
    netPaise,
    enabledForLivePayout: enabled,
    status: enabled ? 'PAYABLE' : 'DISABLED_PENDING_APPROVAL',
    reason: enabled
      ? `Duke Extra: ${formatInrFromPaise(eligibleTotalTeamBvPaise)} × ${(rateBps / 100).toFixed(2)}%.`
      : 'Disabled for live payout until recipient eligibility, period, and genuine funding source are approved.',
  };
}

// ----------------------------------------------------------------------------
// 9. COMPLETE 12-ROW FINAL MEMBER INCOME BREAKDOWN (INCLUDES GPG NET!)
// ----------------------------------------------------------------------------

export interface MemberIncomeLineItem {
  key: string;
  label: string;
  grossPaise: AuthPaise;
  tdsBps: AuthBps;
  tdsPaise: AuthPaise;
  netPaise: AuthPaise;
  status: 'ACTIVE' | 'BLOCKED' | 'DISABLED';
}

export interface ApprovedMemberIncomeSummary {
  accountId: string;
  monthKey: string;
  activeGpgType: ActiveGpgType;
  rows: MemberIncomeLineItem[];
  totalGrossPaise: AuthPaise;
  totalTdsPaise: AuthPaise;
  totalNetPaise: AuthPaise;
  companyReservePaise: AuthPaise;
  reconciled: boolean;
}

export function calculateApprovedMemberIncomeSummary(params: {
  accountId: string;
  monthKey: string;
  directGrossPaise: AuthPaise;
  levelGrossPaise: { l1: AuthPaise; l2: AuthPaise; l3: AuthPaise; l4: AuthPaise; l5: AuthPaise; l6?: AuthPaise };
  enableL6?: boolean;
  wholeTeamBvPaise: AuthPaise;
  wholeTeamFundingApproved?: boolean;
  rebateGrossPaise: AuthPaise;
  gpg: AuthoritativeGpgEvalResult;
  otherApprovedGrossPaise?: AuthPaise;
  companyReservePaise?: AuthPaise;
  tdsConfig?: ApprovedTdsConfigBps;
}): ApprovedMemberIncomeSummary {
  const tds = params.tdsConfig ?? DEFAULT_DEMONSTRATION_TDS_BPS;
  const makeRow = (
    key: string,
    label: string,
    gross: AuthPaise,
    tdsBps: AuthBps,
    status: MemberIncomeLineItem['status'] = 'ACTIVE'
  ): MemberIncomeLineItem => {
    const safeGross = status === 'ACTIVE' ? Math.max(0, Math.round(gross)) : 0;
    const tdsPaise = applyBasisPoints(safeGross, tdsBps);
    return {
      key,
      label,
      grossPaise: safeGross,
      tdsBps,
      tdsPaise,
      netPaise: safeGross - tdsPaise,
      status,
    };
  };

  const wtbv = calculateWholeTeamBvBonus({
    accountId: params.accountId,
    monthKey: params.monthKey,
    wholeTeamBvPaise: params.wholeTeamBvPaise,
    tdsBps: tds.wholeTeamBvBonus,
    fundingApproved: Boolean(params.wholeTeamFundingApproved),
  });

  const gpgLabel =
    params.gpg.activeGpgType === 'personal'
      ? 'Personal GPG'
      : params.gpg.activeGpgType === 'team'
      ? 'Team GPG'
      : 'GPG (None Active)';

  const l6Active = params.enableL6 === true;
  const rows: MemberIncomeLineItem[] = [
    makeRow('direct', 'Direct Income', params.directGrossPaise, tds.direct),
    makeRow('l1', 'Level 1 (5%)', params.levelGrossPaise.l1, tds.levels),
    makeRow('l2', 'Level 2 (10%)', params.levelGrossPaise.l2, tds.levels),
    makeRow('l3', 'Level 3 (8%)', params.levelGrossPaise.l3, tds.levels),
    makeRow('l4', 'Level 4 (7%)', params.levelGrossPaise.l4, tds.levels),
    makeRow('l5', 'Level 5 (7%)', params.levelGrossPaise.l5, tds.levels),
    ...(!l6Active
      ? [
          {
            key: 'l6',
            label: 'Level 6 (6% — Disabled by Default / Super Admin Controlled)',
            grossPaise: 0,
            tdsBps: tds.levels,
            tdsPaise: 0,
            netPaise: 0,
            status: 'DISABLED' as const,
          },
        ]
      : [makeRow('l6', 'Level 6 (6% — Super Admin Enabled)', params.levelGrossPaise.l6 ?? 0, tds.levels)]),
    wtbv.status === 'PAYABLE'
      ? makeRow('whole_team_bv_bonus', 'Whole Team BV Bonus (1%)', wtbv.grossPaise, tds.wholeTeamBvBonus, 'ACTIVE')
      : {
          key: 'whole_team_bv_bonus',
          label: 'Whole Team BV Bonus (1% — Pending Funding)',
          grossPaise: 0,
          tdsBps: tds.wholeTeamBvBonus,
          tdsPaise: 0,
          netPaise: 0,
          status: 'BLOCKED',
        },
    makeRow('rebate', 'Rebate', params.rebateGrossPaise, tds.rebate),
    makeRow('gpg', gpgLabel, params.gpg.gpgGrossPaise, params.gpg.gpgTdsBps, params.gpg.isQualified ? 'ACTIVE' : 'DISABLED'),
    makeRow('other', 'Other Approved Income', params.otherApprovedGrossPaise ?? 0, tds.other),
  ];

  const totalGrossPaise = rows.reduce((s, r) => s + r.grossPaise, 0);
  const totalTdsPaise = rows.reduce((s, r) => s + r.tdsPaise, 0);
  const totalNetPaise = rows.reduce((s, r) => s + r.netPaise, 0);

  return {
    accountId: params.accountId,
    monthKey: params.monthKey,
    activeGpgType: params.gpg.activeGpgType,
    rows,
    totalGrossPaise,
    totalTdsPaise,
    totalNetPaise,
    companyReservePaise: Math.max(0, Math.round(params.companyReservePaise ?? 0)),
    reconciled: totalNetPaise === totalGrossPaise - totalTdsPaise,
  };
}

// ----------------------------------------------------------------------------
// 10. COMPATIBLE LEGACY HELPERS (SENIOR OVERRIDE, INCOME SHEET, MONTHLY RUN)
// ----------------------------------------------------------------------------

export interface SeniorOverrideCandidate {
  accountId: string;
  label?: string;
  isSeniorS: boolean;
  isActive: boolean;
  isPresent: boolean;
}

export interface SeniorOverrideLine {
  seniorAccountId: string;
  label: string;
  eligible: boolean;
  routedTo: 'senior' | 'company_pool' | 'excluded_absent';
  ineligibleReason: string | null;
  rateBps: AuthBps;
  originalLowerIncomePaise: AuthPaise;
  overrideAmountPaise: AuthPaise;
  companyPoolAmountPaise: AuthPaise;
}

export function calculateSeniorOverrides(params: {
  originalLowerRankIncomePaise: AuthPaise;
  uplineSeniors: SeniorOverrideCandidate[];
  overrideRateBps?: AuthBps;
}): {
  rateBps: AuthBps;
  originalLowerRankIncomePaise: AuthPaise;
  lines: SeniorOverrideLine[];
  totalOverridePaise: AuthPaise;
  companyPoolPaise: AuthPaise;
  eligibleSeniorCount: number;
  inactiveToPoolCount: number;
} {
  const rateBps = params.overrideRateBps ?? AUTHORITATIVE_GPG_DEFAULTS.seniorOverrideRateBps;
  const original = Math.max(0, Math.round(params.originalLowerRankIncomePaise));
  const seen = new Set<string>();
  const lines: SeniorOverrideLine[] = [];
  let totalOverridePaise = 0;
  let companyPoolPaise = 0;
  let eligibleSeniorCount = 0;
  let inactiveToPoolCount = 0;

  for (const s of params.uplineSeniors) {
    if (!s.accountId || seen.has(s.accountId)) continue;
    seen.add(s.accountId);
    if (!s.isSeniorS) continue;

    let reason: string | null = null;
    let routedTo: SeniorOverrideLine['routedTo'] = 'senior';
    if (!s.isActive) {
      reason = 'S. Senior is inactive — applicable income routes to Company Pool (no automatic upline transfer).';
      routedTo = 'company_pool';
    } else if (!s.isPresent) {
      reason = 'Senior is not Present.';
      routedTo = 'excluded_absent';
    }

    const eligible = routedTo === 'senior';
    const overrideAmountPaise = eligible ? applyBasisPoints(original, rateBps) : 0;
    const poolAmt = routedTo === 'company_pool' ? applyBasisPoints(original, rateBps) : 0;

    if (eligible) {
      totalOverridePaise += overrideAmountPaise;
      eligibleSeniorCount += 1;
    } else if (routedTo === 'company_pool') {
      companyPoolPaise += poolAmt;
      inactiveToPoolCount += 1;
    }

    lines.push({
      seniorAccountId: s.accountId,
      label: s.label || s.accountId,
      eligible,
      routedTo,
      ineligibleReason: reason,
      rateBps: eligible || routedTo === 'company_pool' ? rateBps : 0,
      originalLowerIncomePaise: original,
      overrideAmountPaise,
      companyPoolAmountPaise: poolAmt,
    });
  }

  return {
    rateBps,
    originalLowerRankIncomePaise: original,
    lines,
    totalOverridePaise,
    companyPoolPaise,
    eligibleSeniorCount,
    inactiveToPoolCount,
  };
}

export interface AuthoritativeIncomeSheetInput {
  accountId: string;
  monthKey: string;
  packageCode: AuthPackageCode;
  rankCode: ElevaRankCode;
  directPartnerBvPaise: AuthPaise;
  levelBvPaise: Array<{ level: number; bvPaise: AuthPaise; rateBps: AuthBps }>;
  gpgPersonalPaidPaise: AuthPaise;
  gpgTeamPaidPaise: AuthPaise;
  activeGpgType?: ActiveGpgType;
  gpgRateBps?: AuthBps;
  tdsRateBps?: AuthBps;
  enableL6?: boolean;
  uplineSeniors: SeniorOverrideCandidate[];
  carriedForwardBvPaise?: AuthPaise;
}

export interface AuthoritativeIncomeSheet {
  accountId: string;
  monthKey: string;
  packageCode: AuthPackageCode;
  rankCode: ElevaRankCode;
  rankLabel: string;
  rankRateBps: AuthBps;
  directPartnerBvPaise: AuthPaise;
  totalTeamBvPaise: AuthPaise;
  carriedForwardBvPaise: AuthPaise;
  levelBreakdown: Array<{
    level: number;
    bvPaise: AuthPaise;
    rateBps: AuthBps;
    generatedIncomePaise: AuthPaise;
    payableToMemberPaise: AuthPaise;
    companyReservePaise: AuthPaise;
    reason: string;
  }>;
  gpg: AuthoritativeGpgEvalResult;
  grossGeneratedIncomePaise: AuthPaise;
  memberGrossPayablePaise: AuthPaise;
  companyReserveRedirectedPaise: AuthPaise;
  tdsRateBps: AuthBps;
  deductionsPaise: AuthPaise;
  netPayableToMemberPaise: AuthPaise;
  totalNetIncludingGpgPaise: AuthPaise;
  seniorOverrides: ReturnType<typeof calculateSeniorOverrides>;
  reconciled: boolean;
  formulaTrace: string[];
}

export function calculateAuthoritativeIncomeSheet(
  input: AuthoritativeIncomeSheetInput
): AuthoritativeIncomeSheet {
  const rankSpec = getRankSpec(input.rankCode);
  const gpg = evaluateAuthoritativeGpg({
    accountId: input.accountId,
    monthKey: input.monthKey,
    activeGpgType: input.activeGpgType,
    personalPaidPaise: input.gpgPersonalPaidPaise,
    teamPaidPaise: input.gpgTeamPaidPaise,
    gpgRateBps: input.gpgRateBps,
    gpgTdsBps: input.tdsRateBps ?? 0,
  });

  const canEarnByCategory = input.packageCode !== 'F' || rankSpec.order >= getRankSpec('BARON').order;
  const directPartnerBvPaise = Math.max(0, Math.round(input.directPartnerBvPaise));
  const carriedForwardBvPaise = Math.max(0, Math.round(input.carriedForwardBvPaise ?? 0));

  let totalLevelBvPaise = 0;
  let grossGeneratedIncomePaise = 0;
  let memberGrossPayablePaise = 0;
  let companyReserveRedirectedPaise = 0;

  // Enforce L1–L5 by default; L6 ONLY when explicitly enabled by Super Admin. L7 & L8+ ALWAYS excluded!
  const effectiveMaxLevel = input.enableL6 === true ? MAX_COMMISSION_LEVEL : DEFAULT_INCOME_LEVELS;
  const levelBreakdown = input.levelBvPaise
    .filter((row) => row.level >= 1 && row.level <= effectiveMaxLevel)
    .map((row) => {
      const bv = Math.max(0, Math.round(row.bvPaise));
      const bps = Math.max(0, Math.round(row.rateBps));
      totalLevelBvPaise += bv;
      const generated = applyBasisPoints(bv, bps);
      grossGeneratedIncomePaise += generated;

      let payable = 0;
      let reserve = 0;
      let reason = 'Qualified and payable.';

      if (!canEarnByCategory) {
        payable = 0;
        reserve = generated;
        reason = 'Package F cannot receive commission until upgraded (routed to Company Reserve).';
      } else if (!gpg.isQualified) {
        payable = 0;
        reserve = generated;
        reason = 'Non-GPG member: eligible BV counts toward team BV, and payable income routes 100% to Company Reserve.';
      } else {
        payable = generated;
      }

      memberGrossPayablePaise += payable;
      companyReserveRedirectedPaise += reserve;

      return {
        level: row.level,
        bvPaise: bv,
        rateBps: bps,
        generatedIncomePaise: generated,
        payableToMemberPaise: payable,
        companyReservePaise: reserve,
        reason,
      };
    });

  // Calculate Senior S 2% overrides strictly from the SAME original payable lower-rank income
  // Inactive S. Senior income routes separately to Company Pool (NEVER transferred to upline!)
  const seniorOverrides = calculateSeniorOverrides({
    originalLowerRankIncomePaise: memberGrossPayablePaise,
    uplineSeniors: input.uplineSeniors,
  });

  // Deduct aggregate active Senior S overrides + inactive S. Senior Company Pool share BEFORE TDS
  const totalSeniorAndPoolPaise = seniorOverrides.totalOverridePaise + seniorOverrides.companyPoolPaise;
  const afterSeniorOverridePaise = Math.max(0, memberGrossPayablePaise - totalSeniorAndPoolPaise);
  const tdsRateBps = Math.max(0, Math.round(input.tdsRateBps ?? 0));
  const deductionsPaise = applyBasisPoints(afterSeniorOverridePaise, tdsRateBps);
  const netPayableToMemberPaise = afterSeniorOverridePaise - deductionsPaise;
  // Critical rule: GPG Net Income is ALWAYS included in the member's Final Total Net Income
  const totalNetIncludingGpgPaise = netPayableToMemberPaise + gpg.gpgNetPaise;

  const reconciled =
    grossGeneratedIncomePaise === memberGrossPayablePaise + companyReserveRedirectedPaise &&
    memberGrossPayablePaise ===
      seniorOverrides.totalOverridePaise + seniorOverrides.companyPoolPaise + deductionsPaise + netPayableToMemberPaise &&
    totalNetIncludingGpgPaise === netPayableToMemberPaise + gpg.gpgNetPaise;

  return {
    accountId: input.accountId,
    monthKey: input.monthKey,
    packageCode: input.packageCode,
    rankCode: rankSpec.code,
    rankLabel: rankSpec.label,
    rankRateBps: rankSpec.rateBps,
    directPartnerBvPaise,
    totalTeamBvPaise: totalLevelBvPaise + carriedForwardBvPaise,
    carriedForwardBvPaise,
    levelBreakdown,
    gpg,
    grossGeneratedIncomePaise,
    memberGrossPayablePaise,
    companyReserveRedirectedPaise,
    tdsRateBps,
    deductionsPaise,
    netPayableToMemberPaise,
    totalNetIncludingGpgPaise,
    seniorOverrides,
    reconciled,
    formulaTrace: [
      `Rank: ${rankSpec.label} (review-only, not auto-added) | Package: ${input.packageCode} | Active Levels: ${input.enableL6 === true ? 'L1–L6 (43%, L6 Super Admin enabled)' : 'L1–L5 (37%, L6 disabled by default)'} | L7/L8 excluded`,
      `Gross Generated = ${formatInrFromPaise(grossGeneratedIncomePaise)} | Payable Before Senior/Pool/Tax = ${formatInrFromPaise(memberGrossPayablePaise)} | Company Reserve = ${formatInrFromPaise(companyReserveRedirectedPaise)}`,
      `Senior S 2% Overrides (${seniorOverrides.eligibleSeniorCount} active) = -${formatInrFromPaise(seniorOverrides.totalOverridePaise)} | Company Pool (inactive S. Senior: ${seniorOverrides.inactiveToPoolCount}) = -${formatInrFromPaise(seniorOverrides.companyPoolPaise)}`,
      `TDS (${(tdsRateBps / 100).toFixed(2)}%) = -${formatInrFromPaise(deductionsPaise)} | Level Net = ${formatInrFromPaise(netPayableToMemberPaise)}`,
      `Active GPG Net (${gpg.activeGpgType.toUpperCase()}) = ${formatInrFromPaise(gpg.gpgNetPaise)} -> FINAL TOTAL NET = ${formatInrFromPaise(totalNetIncludingGpgPaise)}`,
      ...gpg.formulaTrace,
    ],
  };
}

export function canGenerateMonthlyToken(dateIso: string, targetMonthKey: string): {
  allowed: boolean;
  reason: string;
} {
  const cleanDate = String(dateIso || '').slice(0, 10);
  const parts = cleanDate.split('-');
  if (parts.length !== 3) {
    return { allowed: false, reason: 'Invalid date format; expected YYYY-MM-DD.' };
  }
  const dateMonth = `${parts[0]}-${parts[1]}`;
  const day = Number(parts[2]);
  if (dateMonth !== targetMonthKey) {
    return {
      allowed: false,
      reason: `Token generation applies strictly to the same month (${targetMonthKey}), got ${dateMonth}.`,
    };
  }
  if (!Number.isInteger(day) || day < AUTHORITATIVE_GPG_DEFAULTS.tokenGenerationStartDay) {
    return {
      allowed: false,
      reason: `Monthly token generation starts on the ${AUTHORITATIVE_GPG_DEFAULTS.tokenGenerationStartDay}th of ${targetMonthKey} (current day: ${day}).`,
    };
  }
  return {
    allowed: true,
    reason: `Eligible for ${targetMonthKey} token generation (day ${day} >= 15).`,
  };
}

export function buildMonthlyRunIdempotencyKey(params: {
  environment: 'production' | 'sandbox';
  monthKey: string;
  runType: 'token_generation' | 'month_end_close';
}): string {
  return `monthly_run::${params.environment}::${params.monthKey}::${params.runType}`;
}

// ----------------------------------------------------------------------------
// 11. GPG LEVEL INCOME RULE (NON-GPG -> 100% COMPANY RESERVE) & FUNDING CHECK
// ----------------------------------------------------------------------------

export interface LevelGpgSplitResult {
  bvPaise: AuthPaise;
  fullRateBps: AuthBps;
  memberRateBps: AuthBps;
  reserveRateBps: AuthBps;
  generatedPaise: AuthPaise;
  memberPayablePaise: AuthPaise;
  companyReservePaise: AuthPaise;
  gpgDeductionApplied: boolean;
  reconciled: boolean;
}

/**
/**
 * Authoritative GPG Level Income Rule (L1–L5):
 *  - Active GPG: full level rate goes to member; 0 to Company Reserve.
 *  - Inactive GPG: eligible BV may still count toward team BV, and 100% of
 *    payable income routes to Company Reserve (NO 5 pp deduction, NO multi-path reallocation).
 */
export function calculateLevelCommissionWithGpgRule(params: {
  bvPaise: AuthPaise;
  fullRateBps: AuthBps;
  gpgActive: boolean;
  commissionEligible: boolean;
  deductionBps?: AuthBps;
}): LevelGpgSplitResult {
  const bv = Math.max(0, Math.round(Number(params.bvPaise) || 0));
  const fullRateBps = Math.max(0, Math.round(Number(params.fullRateBps) || 0));

  if (!params.commissionEligible || fullRateBps <= 0) {
    return {
      bvPaise: bv,
      fullRateBps: 0,
      memberRateBps: 0,
      reserveRateBps: 0,
      generatedPaise: 0,
      memberPayablePaise: 0,
      companyReservePaise: 0,
      gpgDeductionApplied: false,
      reconciled: true,
    };
  }

  const generatedPaise = applyBasisPoints(bv, fullRateBps);
  if (params.gpgActive) {
    return {
      bvPaise: bv,
      fullRateBps,
      memberRateBps: fullRateBps,
      reserveRateBps: 0,
      generatedPaise,
      memberPayablePaise: generatedPaise,
      companyReservePaise: 0,
      gpgDeductionApplied: false,
      reconciled: true,
    };
  }

  return {
    bvPaise: bv,
    fullRateBps,
    memberRateBps: 0,
    reserveRateBps: fullRateBps,
    generatedPaise,
    memberPayablePaise: 0,
    companyReservePaise: generatedPaise,
    gpgDeductionApplied: true,
    reconciled: true,
  };
}

export interface GpgFundingReconciliationResult {
  gpgFundingAvailablePaise: AuthPaise;
  approvedShortfallCoveragePaise: AuthPaise;
  usedForShortfallCoveragePaise: AuthPaise;
  unusedToCompanyReservePaise: AuthPaise;
  packageShortfallBeforeCoveragePaise: AuthPaise;
  remainingUncoveredShortfallPaise: AuthPaise;
  doubleCounted: false;
  reconciled: boolean;
}

/**
 * Transparently reconciles GPG funding without double-counting:
 *  - Any approved shortfall coverage is applied once (up to available GPG funding and shortfall).
 *  - Unused GPG funding after approved shortfall coverage routes permanently to Company Reserve.
 *  - Uncovered shortfall stays openly visible — never hidden or invented.
 */
export function calculateGpgFundingReconciliation(params: {
  gpgFundingAvailablePaise: AuthPaise;
  packageShortfallPaise: AuthPaise;
  approvedShortfallCoveragePaise?: AuthPaise;
}): GpgFundingReconciliationResult {
  const available = Math.max(0, Math.round(params.gpgFundingAvailablePaise || 0));
  const shortfall = Math.max(0, Math.round(params.packageShortfallPaise || 0));
  const approvedCap = Math.max(0, Math.round(params.approvedShortfallCoveragePaise ?? 0));
  const used = Math.min(available, shortfall, approvedCap);
  const unusedToCompanyReservePaise = available - used;
  const remainingUncoveredShortfallPaise = shortfall - used;

  return {
    gpgFundingAvailablePaise: available,
    approvedShortfallCoveragePaise: approvedCap,
    usedForShortfallCoveragePaise: used,
    unusedToCompanyReservePaise,
    packageShortfallBeforeCoveragePaise: shortfall,
    remainingUncoveredShortfallPaise,
    doubleCounted: false,
    reconciled:
      used + unusedToCompanyReservePaise === available &&
      used + remainingUncoveredShortfallPaise === shortfall,
  };
}

// ----------------------------------------------------------------------------
// 12. UNIFIED ENGINE EXPORTS (REPLACES RETIRED elevaCompensationEngine.ts)
// ----------------------------------------------------------------------------

export type Paise = AuthPaise;
export type BasisPoints = AuthBps;
export type ConfirmationStatus = AuthApprovalStatus;
export type IncomeVisibilityStatus =
  | 'QUALIFIED'
  | 'NOT QUALIFIED'
  | 'PREMIUM'
  | 'PENDING'
  | 'PAID'
  | 'BLOCKED'
  | 'PRESENT'
  | 'ABSENT'
  | 'HOLD';

export const toPaise = inrToPaise;
export const fromPaise = paiseToInr;
export const formatPaiseInr = formatInrFromPaise;
export const applyBps = applyBasisPoints;

export const CONFIRMED_TEAM_GPG_TARGET_PAISE: Paise = AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise; // ₹4,500.00/month
export const CONFIRMED_PERSONAL_GPG_TARGET_PAISE: Paise = AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise; // ₹2,500.00/month
export const PREMIUM_DIRECT_C_REQUIRED = 4;
export const PREMIUM_STARTING_BV_RATE_BPS: BasisPoints = 500; // 5% of eligible BV

export interface ConfirmedPackageSpec {
  code: CustomerCategory;
  displayName: string;
  basePricePaise: Paise;
  productAllocationPaise: Paise;
  productAllocationBps: BasisPoints;
  rapidMoneyPaise: Paise;
  rapidMoneyEligible: boolean;
  directUplinePaise: Paise;
  unallocatedHoldPaise: Paise;
  matrixEligible: boolean;
  commissionLockedUntilPremium: boolean;
  gstPercentBps: BasisPoints;
  gstStatus: ConfirmationStatus;
  directPartnerBps: BasisPoints;
  directPartnerRateStatus: ConfirmationStatus;
  defaultBvPaise: Paise;
  bvStatus: ConfirmationStatus;
  notes: string;
}

function buildConfirmedSpec(code: CustomerCategory): ConfirmedPackageSpec {
  const rule = AUTHORITATIVE_CATEGORY_RULES[code];
  const split = calculateAuthoritativePackageSplit({ packageCode: code });
  return {
    code,
    displayName: rule.name,
    basePricePaise: rule.packagePricePaise,
    productAllocationPaise: rule.productAllocationPaise,
    productAllocationBps: rule.productAllocationBps,
    rapidMoneyPaise: rule.rapidMoneyPaise,
    rapidMoneyEligible: rule.rapidMoneyPaise > 0,
    directUplinePaise: rule.directUplinePaise,
    unallocatedHoldPaise: split.unallocatedReservePaise,
    matrixEligible: rule.commissionEligibleWhileBase,
    commissionLockedUntilPremium: !rule.commissionEligibleWhileBase,
    gstPercentBps: rule.defaultGstBps,
    gstStatus: rule.gstStatus,
    directPartnerBps: 0,
    directPartnerRateStatus: rule.commissionEligibleWhileBase ? 'confirmed' : 'pending_confirmation',
    defaultBvPaise: rule.packagePricePaise,
    bvStatus: 'confirmed',
    notes: rule.notes,
  };
}

export const CONFIRMED_PACKAGE_SPECS: Record<CustomerCategory, ConfirmedPackageSpec> = {
  B: buildConfirmedSpec('B'),
  C: buildConfirmedSpec('C'),
  F: buildConfirmedSpec('F'),
};

export interface PackageSplitCalculationResult {
  packageCode: CustomerCategory;
  basePricePaise: Paise;
  gstPercentBps: BasisPoints;
  gstAmountPaise: Paise;
  grossInvoiceTotalPaise: Paise;
  productAllocationPaise: Paise;
  rapidMoneyPaise: Paise;
  rapidMoneyRecipient: 'PURCHASING_CUSTOMER' | 'NONE';
  directUplinePaise: Paise;
  directUplineRecipient: 'SPONSOR' | 'NONE';
  matrixPoolPaise: Paise;
  companyProfitPaise: Paise;
  unallocatedHoldPaise: Paise;
  totalAllocatedPaise: Paise;
  isBalanced: boolean;
  balanceDeltaPaise: Paise;
  fundingStatus: 'FUNDED' | 'SHORTFALL';
  fundingDeltaPaise: Paise;
  warnings: string[];
}

export function calculatePackagePurchaseSplit(params: {
  packageCode: CustomerCategory;
  customBasePricePaise?: Paise;
  customGstPercentBps?: BasisPoints;
  customProductAllocationBps?: BasisPoints;
  customMatrixPoolPaise?: Paise;
  customCompanyProfitPaise?: Paise;
}): PackageSplitCalculationResult {
  const split = calculateAuthoritativePackageSplit({
    packageCode: params.packageCode,
    eligibleBvPaise: params.customBasePricePaise,
    customGstBps: params.customGstPercentBps,
    customProductAllocationBps: params.customProductAllocationBps,
  });
  const basePricePaise = params.customBasePricePaise ?? split.basePricePaise;
  const gstAmountPaise = applyBasisPoints(basePricePaise, split.gstBps);
  const grossInvoiceTotalPaise = basePricePaise + gstAmountPaise;
  const productAllocationPaise =
    params.customBasePricePaise !== undefined || params.customProductAllocationBps !== undefined
      ? applyBasisPoints(basePricePaise, split.productAllocationBps)
      : split.productAllocationPaise;
  const matrixPoolPaise = params.customMatrixPoolPaise ?? split.levelPoolL1ToL5Paise;
  const companyProfitPaise = params.customCompanyProfitPaise ?? 0;
  const committed =
    productAllocationPaise +
    split.rapidMoneyPaise +
    split.directUplinePaise +
    matrixPoolPaise +
    companyProfitPaise;
  const unallocatedHoldPaise = basePricePaise - committed;
  const totalAllocatedPaise = committed + unallocatedHoldPaise;
  const balanceDeltaPaise = basePricePaise - totalAllocatedPaise;
  const warnings = [...split.warnings];
  if (unallocatedHoldPaise < 0) {
    warnings.push(
      `Over-allocation detected: allocations exceed base BV by ${formatInrFromPaise(-unallocatedHoldPaise)}.`
    );
  }

  return {
    packageCode: params.packageCode,
    basePricePaise,
    gstPercentBps: split.gstBps,
    gstAmountPaise,
    grossInvoiceTotalPaise,
    productAllocationPaise,
    rapidMoneyPaise: split.rapidMoneyPaise,
    rapidMoneyRecipient: split.rapidMoneyPaise > 0 ? 'PURCHASING_CUSTOMER' : 'NONE',
    directUplinePaise: split.directUplinePaise,
    directUplineRecipient: split.directUplinePaise > 0 ? 'SPONSOR' : 'NONE',
    matrixPoolPaise,
    companyProfitPaise,
    unallocatedHoldPaise,
    totalAllocatedPaise,
    isBalanced: balanceDeltaPaise === 0 && unallocatedHoldPaise >= 0,
    balanceDeltaPaise,
    fundingStatus: split.fundingStatus,
    fundingDeltaPaise: split.fundingDeltaPaise,
    warnings,
  };
}

export interface GpgRulePolicyConfig {
  teamTargetPaise: Paise;
  personalTargetPaise: Paise;
  inactiveGpgDeductionBps: BasisPoints;
  levelAdjustment5221: {
    label: '5pp-inactive-gpg';
    status: ConfirmationStatus;
    enabled: boolean;
    rawExpression: string;
    note: string;
  };
  dubaiSideIncome: {
    status: ConfirmationStatus;
    enabled: boolean;
    requirementMode: 'either_gpg' | 'both_gpg' | 'team_only' | 'personal_only' | 'pending_confirmation';
    rateBps: BasisPoints;
    note: string;
  };
  tdsConfig: {
    status: ConfirmationStatus;
    rateBps: BasisPoints;
    note: string;
  };
}

export const DEFAULT_GPG_POLICY: GpgRulePolicyConfig = {
  teamTargetPaise: CONFIRMED_TEAM_GPG_TARGET_PAISE,
  personalTargetPaise: CONFIRMED_PERSONAL_GPG_TARGET_PAISE,
  inactiveGpgDeductionBps: 0,
  levelAdjustment5221: {
    label: '5pp-inactive-gpg',
    status: 'confirmed',
    enabled: false,
    rawExpression: 'Non-GPG -> 100% payable income to Company Reserve (no 5pp deduction)',
    note: 'Authoritative Rule: Eligible BV counts toward team BV; payable income of non-GPG members routes 100% to Company Reserve without multi-path reallocation.',
  },
  dubaiSideIncome: {
    status: 'pending_confirmation',
    enabled: false,
    requirementMode: 'pending_confirmation',
    rateBps: 0,
    note: 'PENDING_OWNER_APPROVAL: Dubai-side percentage rate and GPG condition remain unconfigured (0%).',
  },
  tdsConfig: {
    status: 'pending_confirmation',
    rateBps: 0,
    note: 'PENDING_OWNER_APPROVAL: TDS (10% vs 11.11%) requires tax-advisor sign-off before live payout release.',
  },
};

export interface GpgContributionItem {
  sourceTransactionId: string;
  sourceCustomerId: string;
  sourceCustomerSerial: string;
  sourceCustomerName: string;
  monthKey: string;
  amountPaise: Paise;
  isDirectPartner: boolean;
  countsTowardTeamGpg: boolean;
  countsTowardPersonalGpg: boolean;
}

export interface MonthlyGpgEvaluation {
  customerId: string;
  monthKey: string;
  teamTargetPaise: Paise;
  personalTargetPaise: Paise;
  teamGpgPaise: Paise;
  personalGpgPaise: Paise;
  teamRemainingPaise: Paise;
  personalRemainingPaise: Paise;
  teamQualified: boolean;
  personalQualified: boolean;
  isQualified: boolean;
  statusLabel: 'QUALIFIED' | 'NOT QUALIFIED';
  reason: string;
  contributions: GpgContributionItem[];
  contributingMemberCount: number;
  dubaiEligible: boolean;
  dubaiBlockedReason: string | null;
}

export function evaluateMonthlyGpg(params: {
  customerId: string;
  monthKey: string;
  directPartnerIds: Set<string>;
  teamMemberIds: Set<string>;
  transactions: Array<{
    id: string;
    customerId: string;
    customerSerial: string;
    customerName: string;
    monthKey: string;
    qualifyingGpgPaise: Paise;
    isValidPaid: boolean;
    isRefundedOrCancelled: boolean;
  }>;
  policy?: GpgRulePolicyConfig;
}): MonthlyGpgEvaluation {
  const policy = params.policy ?? DEFAULT_GPG_POLICY;
  const seenTxIds = new Set<string>();
  const contributions: GpgContributionItem[] = [];
  const contributingMembers = new Set<string>();
  let teamGpgPaise = 0;
  let personalGpgPaise = 0;

  for (const tx of params.transactions) {
    if (tx.monthKey !== params.monthKey) continue;
    if (!tx.isValidPaid || tx.isRefundedOrCancelled) continue;
    if (tx.customerId === params.customerId) continue;
    if (tx.qualifyingGpgPaise <= 0) continue;
    if (seenTxIds.has(tx.id)) continue;

    const isDirect = params.directPartnerIds.has(tx.customerId);
    const isTeam = isDirect || params.teamMemberIds.has(tx.customerId);
    if (!isTeam) continue;

    seenTxIds.add(tx.id);
    contributingMembers.add(tx.customerId);

    const amount = Math.round(tx.qualifyingGpgPaise);
    teamGpgPaise += amount;
    if (isDirect) personalGpgPaise += amount;

    contributions.push({
      sourceTransactionId: tx.id,
      sourceCustomerId: tx.customerId,
      sourceCustomerSerial: tx.customerSerial,
      sourceCustomerName: tx.customerName,
      monthKey: tx.monthKey,
      amountPaise: amount,
      isDirectPartner: isDirect,
      countsTowardTeamGpg: true,
      countsTowardPersonalGpg: isDirect,
    });
  }

  const teamQualified = teamGpgPaise >= policy.teamTargetPaise;
  const personalQualified = personalGpgPaise >= policy.personalTargetPaise;
  const isQualified = teamQualified || personalQualified;

  const reason = teamQualified && personalQualified
    ? `Qualified by both Team GPG (${formatInrFromPaise(teamGpgPaise)} / ${formatInrFromPaise(policy.teamTargetPaise)}) and Personal GPG (${formatInrFromPaise(personalGpgPaise)} / ${formatInrFromPaise(policy.personalTargetPaise)}).`
    : teamQualified
    ? `Qualified via Team GPG (${formatInrFromPaise(teamGpgPaise)} / ${formatInrFromPaise(policy.teamTargetPaise)}).`
    : personalQualified
    ? `Qualified via Personal GPG (${formatInrFromPaise(personalGpgPaise)} / ${formatInrFromPaise(policy.personalTargetPaise)}).`
    : `GPG inactive for ${params.monthKey} (Team ${formatInrFromPaise(teamGpgPaise)} / ${formatInrFromPaise(policy.teamTargetPaise)}, Personal ${formatInrFromPaise(personalGpgPaise)} / ${formatInrFromPaise(policy.personalTargetPaise)}). Eligible BV counts toward team BV; payable income routes 100% to Company Reserve.`;

  return {
    customerId: params.customerId,
    monthKey: params.monthKey,
    teamTargetPaise: policy.teamTargetPaise,
    personalTargetPaise: policy.personalTargetPaise,
    teamGpgPaise,
    personalGpgPaise,
    teamRemainingPaise: Math.max(0, policy.teamTargetPaise - teamGpgPaise),
    personalRemainingPaise: Math.max(0, policy.personalTargetPaise - personalGpgPaise),
    teamQualified,
    personalQualified,
    isQualified,
    statusLabel: isQualified ? 'QUALIFIED' : 'NOT QUALIFIED',
    reason,
    contributions,
    contributingMemberCount: contributingMembers.size,
    dubaiEligible: false,
    dubaiBlockedReason: 'PENDING_OWNER_APPROVAL: Dubai-side percentage rate & GPG condition remain unconfigured.',
  };
}

export interface PremiumQualificationEvaluation {
  customerId: string;
  originalPackage: CustomerCategory;
  alreadyPremium: boolean;
  isEligibleForUpgrade: boolean;
  isPremium: boolean;
  requiredDirectCCount: number;
  verifiedDirectCCount: number;
  qualifyingPartnerIds: string[];
  excludedReasons: Array<{ customerId: string; reason: string }>;
  startingBvRateBps: BasisPoints;
  idempotencyKey: string;
  explanation: string;
}

export function evaluatePremiumQualification(params: {
  customer: WholesaleCustomer;
  allCustomers: WholesaleCustomer[];
  allocations: PackageAllocationRecord[];
  refundedAllocationIds?: Set<string>;
  refundedOrderIds?: Set<string>;
  refundedSaleIds?: Set<string>;
}): PremiumQualificationEvaluation {
  const { customer } = params;
  const originalPackage: CustomerCategory = customer.initialPackageCategory || customer.category;
  const alreadyPremium = Boolean(customer.premiumStatus === 'premium' || customer.cRankAchieved);

  const validPaidCByCustomer = new Set<string>();
  for (const a of params.allocations) {
    if (a.packageType !== 'C') continue;
    if (params.refundedAllocationIds?.has(a.id)) continue;
    if (a.orderId && params.refundedOrderIds?.has(a.orderId)) continue;
    if (a.saleId && params.refundedSaleIds?.has(a.saleId)) continue;
    if ((Number(a.basePriceBeforeGst) || 0) <= 0) continue;
    validPaidCByCustomer.add(a.customerId);
  }

  const qualifyingPartnerIds: string[] = [];
  const excludedReasons: Array<{ customerId: string; reason: string }> = [];
  const seenIds = new Set<string>();

  for (const c of params.allCustomers) {
    if (c.sponsorCustomerId !== customer.id) continue;
    if (c.id === customer.id) { excludedReasons.push({ customerId: c.id, reason: 'Self-referral excluded.' }); continue; }
    if (seenIds.has(c.id)) { excludedReasons.push({ customerId: c.id, reason: 'Duplicate account excluded.' }); continue; }
    seenIds.add(c.id);
    if (c.isArchived || c.approvalStatus === 'rejected' || c.status !== 'active') {
      excludedReasons.push({ customerId: c.id, reason: 'Inactive, archived, or rejected account.' }); continue;
    }
    if (c.category !== 'C') {
      excludedReasons.push({ customerId: c.id, reason: `Package ${c.category} is not Package C.` }); continue;
    }
    if (!validPaidCByCustomer.has(c.id)) {
      excludedReasons.push({ customerId: c.id, reason: 'No valid paid non-refunded Package C purchase found.' }); continue;
    }
    qualifyingPartnerIds.push(c.id);
  }

  const eligiblePackageStart = originalPackage === 'B' || originalPackage === 'F';
  const meetsThreshold = qualifyingPartnerIds.length >= PREMIUM_DIRECT_C_REQUIRED;
  const isPremium = alreadyPremium || (eligiblePackageStart && meetsThreshold);

  return {
    customerId: customer.id,
    originalPackage,
    alreadyPremium,
    isEligibleForUpgrade: eligiblePackageStart && meetsThreshold && !alreadyPremium,
    isPremium,
    requiredDirectCCount: PREMIUM_DIRECT_C_REQUIRED,
    verifiedDirectCCount: qualifyingPartnerIds.length,
    qualifyingPartnerIds,
    excludedReasons,
    startingBvRateBps: isPremium ? PREMIUM_STARTING_BV_RATE_BPS : 0,
    idempotencyKey: `premium_upgrade::${customer.id}`,
    explanation: alreadyPremium
      ? `Already Premium (original package ${originalPackage} preserved). Starting rate: 5% of eligible BV.`
      : eligiblePackageStart && meetsThreshold
      ? `Qualified for Premium upgrade with ${qualifyingPartnerIds.length}/${PREMIUM_DIRECT_C_REQUIRED} verified direct Package C partners.`
      : eligiblePackageStart
      ? `${qualifyingPartnerIds.length}/${PREMIUM_DIRECT_C_REQUIRED} verified direct Package C partners (${Math.max(0, PREMIUM_DIRECT_C_REQUIRED - qualifyingPartnerIds.length)} more needed).`
      : `Package ${originalPackage} members already hold top wholesale tier.`,
  };
}

export function calculatePremiumBvCommission(params: {
  eligibleBvPaise: Paise;
  rateBps?: BasisPoints;
  isPremium: boolean;
  isMonthlyGpgQualified: boolean;
  tdsRateBps?: BasisPoints;
}): {
  eligibleBvPaise: Paise;
  rateBps: BasisPoints;
  grossCommissionPaise: Paise;
  tdsPaise: Paise;
  netCommissionPaise: Paise;
  status: IncomeVisibilityStatus;
  reason: string;
} {
  const rateBps = params.rateBps ?? PREMIUM_STARTING_BV_RATE_BPS;
  if (!params.isPremium) {
    return {
      eligibleBvPaise: params.eligibleBvPaise,
      rateBps: 0,
      grossCommissionPaise: 0,
      tdsPaise: 0,
      netCommissionPaise: 0,
      status: 'BLOCKED',
      reason: 'Member has not qualified for Premium status (requires 4 valid direct Package C partners).',
    };
  }
  const grossCommissionPaise = applyBasisPoints(params.eligibleBvPaise, rateBps);
  const tdsPaise = applyBasisPoints(grossCommissionPaise, params.tdsRateBps ?? 0);
  const netCommissionPaise = grossCommissionPaise - tdsPaise;
  return {
    eligibleBvPaise: params.eligibleBvPaise,
    rateBps,
    grossCommissionPaise,
    tdsPaise,
    netCommissionPaise,
    status: params.isMonthlyGpgQualified ? 'PENDING' : 'BLOCKED',
    reason: params.isMonthlyGpgQualified
      ? `Calculated at ${(rateBps / 100).toFixed(2)}% of eligible BV (${formatInrFromPaise(params.eligibleBvPaise)}). GPG does not add another 5%.`
      : 'Monthly GPG inactive — eligible BV counts toward team BV, and payable income routes 100% to Company Reserve.',
  };
}

export interface MatrixLevelAllocationEntry {
  level: number;
  presence: 'PRESENT' | 'ABSENT';
  originalMemberId: string | null;
  originalMemberSerial: string | null;
  originalMemberName: string | null;
  originalSharePaise: Paise;
  isReallocated: boolean;
  reason: string;
  actualRecipientId: string | null;
  actualRecipientSerial: string | null;
  actualRecipientName: string | null;
  reallocatedPaise: Paise;
  status: 'ELIGIBLE' | 'HOLD_NO_ELIGIBLE_UPLINE';
  explanationText: string;
}

export function resolveMatrixLevelAllocations(params: {
  sourceCustomerId: string;
  treeId: string;
  levelSharesPaise: Array<{ level: number; sharePaise: Paise }>;
  placements: MatrixPlacementNode[];
  customers: WholesaleCustomer[];
  gpgQualifiedByCustomerId: Map<string, boolean>;
  eligibleCategories?: CustomerCategory[];
}): MatrixLevelAllocationEntry[] {
  const treeNodes = params.placements.filter((n) => (n.treeId || 'main') === params.treeId);
  const nodeMap = new Map(treeNodes.map((n) => [n.customerId, n]));
  const custMap = new Map(params.customers.map((c) => [c.id, c]));

  const ancestorChain: MatrixPlacementNode[] = [];
  const seen = new Set<string>([params.sourceCustomerId]);
  const srcNode = nodeMap.get(params.sourceCustomerId);
  let cursor = srcNode?.parentCustomerId || null;
  while (cursor && !seen.has(cursor)) {
    const parentNode = nodeMap.get(cursor);
    if (!parentNode) break;
    ancestorChain.push(parentNode);
    seen.add(parentNode.customerId);
    cursor = parentNode.parentCustomerId;
  }

  const checkEligibility = (node: MatrixPlacementNode): { ok: boolean; reason: string } => {
    const cust = custMap.get(node.customerId);
    if (!cust) return { ok: false, reason: 'Member record missing' };
    if (cust.isArchived || cust.approvalStatus === 'rejected' || cust.status !== 'active') {
      return { ok: false, reason: `Account status is ${cust.status}` };
    }
    const isPremium = Boolean(cust.premiumStatus === 'premium' || cust.cRankAchieved);
    if (cust.category === 'F' && !isPremium) return { ok: false, reason: 'Package F commission locked until upgrade' };
    if (params.eligibleCategories && !params.eligibleCategories.includes(cust.category) && !isPremium) {
      return { ok: false, reason: `Package ${cust.category} not eligible for this tree` };
    }
    if (!params.gpgQualifiedByCustomerId.get(cust.id)) {
      return { ok: false, reason: 'Monthly GPG inactive — payable income routes 100% to Company Reserve (no 5 pp deduction, no reallocation).' };
    }
    return { ok: true, reason: 'Eligible & GPG Active' };
  };

  return params.levelSharesPaise
    .filter((item) => item.sharePaise > 0)
    .map((item) => {
      const slotNode = ancestorChain[item.level - 1] || null;
      if (!slotNode) {
        let recipient: MatrixPlacementNode | null = null;
        for (let i = ancestorChain.length - 1; i >= 0; i--) {
          if (checkEligibility(ancestorChain[i]).ok) { recipient = ancestorChain[i]; break; }
        }
        return {
          level: item.level,
          presence: 'ABSENT' as const,
          originalMemberId: null,
          originalMemberSerial: null,
          originalMemberName: null,
          originalSharePaise: item.sharePaise,
          isReallocated: Boolean(recipient),
          reason: recipient ? 'Absent Matrix level — reallocated to nearest eligible upline.' : 'Absent Matrix level — held safely (no eligible upline).',
          actualRecipientId: recipient?.customerId || null,
          actualRecipientSerial: recipient?.customerSerial || null,
          actualRecipientName: recipient?.customerName || null,
          reallocatedPaise: recipient ? item.sharePaise : 0,
          status: recipient ? ('ELIGIBLE' as const) : ('HOLD_NO_ELIGIBLE_UPLINE' as const),
          explanationText: recipient
            ? `L${item.level} ABSENT | Reallocated ${formatInrFromPaise(item.sharePaise)} to ${recipient.customerSerial}.`
            : `L${item.level} ABSENT | No eligible upline (HOLD).`,
        };
      }
      const ownCheck = checkEligibility(slotNode);
      if (ownCheck.ok) {
        return {
          level: item.level,
          presence: 'PRESENT' as const,
          originalMemberId: slotNode.customerId,
          originalMemberSerial: slotNode.customerSerial,
          originalMemberName: slotNode.customerName,
          originalSharePaise: item.sharePaise,
          isReallocated: false,
          reason: ownCheck.reason,
          actualRecipientId: slotNode.customerId,
          actualRecipientSerial: slotNode.customerSerial,
          actualRecipientName: slotNode.customerName,
          reallocatedPaise: 0,
          status: 'ELIGIBLE' as const,
          explanationText: `L${item.level} ${slotNode.customerSerial} PRESENT & QUALIFIED (${formatInrFromPaise(item.sharePaise)}).`,
        };
      }
      let recipient: MatrixPlacementNode | null = null;
      for (let upIdx = item.level; upIdx < ancestorChain.length; upIdx++) {
        if (checkEligibility(ancestorChain[upIdx]).ok) { recipient = ancestorChain[upIdx]; break; }
      }
      return {
        level: item.level,
        presence: 'PRESENT' as const,
        originalMemberId: slotNode.customerId,
        originalMemberSerial: slotNode.customerSerial,
        originalMemberName: slotNode.customerName,
        originalSharePaise: item.sharePaise,
        isReallocated: Boolean(recipient),
        reason: ownCheck.reason,
        actualRecipientId: recipient?.customerId || null,
        actualRecipientSerial: recipient?.customerSerial || null,
        actualRecipientName: recipient?.customerName || null,
        reallocatedPaise: recipient ? item.sharePaise : 0,
        status: recipient ? ('ELIGIBLE' as const) : ('HOLD_NO_ELIGIBLE_UPLINE' as const),
        explanationText: recipient
          ? `L${item.level} ${slotNode.customerSerial}: ${ownCheck.reason} -> ${recipient.customerSerial} (${formatInrFromPaise(item.sharePaise)}).`
          : `L${item.level} ${slotNode.customerSerial}: ${ownCheck.reason} (HOLD).`,
      };
    });
}

export interface MatrixIntegrityIssue {
  severity: 'error' | 'warning';
  code:
    | 'DUPLICATE_CUSTOMER_IN_TREE'
    | 'DUPLICATE_SLOT_UNDER_PARENT'
    | 'MISSING_PARENT'
    | 'CHILD_ARRAY_DESYNC'
    | 'CIRCULAR_REFERENCE'
    | 'DEPTH_EXCEEDED'
    | 'POSITION_OUT_OF_RANGE'
    | 'MULTIPLE_ROOTS'
    | 'MISSING_CUSTOMER_RECORD'
    | 'INELIGIBLE_F_WITHOUT_PREMIUM';
  customerId: string;
  customerSerial?: string;
  message: string;
}

export interface MatrixTreeIntegrityReport {
  treeId: string;
  treeName: string;
  totalNodes: number;
  rootCount: number;
  maxOccupiedDepth: number;
  healthy: boolean;
  errorCount: number;
  warningCount: number;
  issues: MatrixIntegrityIssue[];
  checkedAt: string;
}

export function checkMatrixTreeIntegrity(params: {
  tree: MatrixTreeConfig;
  placements: MatrixPlacementNode[];
  customers: WholesaleCustomer[];
}): MatrixTreeIntegrityReport {
  const nodes = params.placements.filter((n) => (n.treeId || 'main') === params.tree.id);
  const custMap = new Map(params.customers.map((c) => [c.id, c]));
  const issues: MatrixIntegrityIssue[] = [];

  const seenCustomerIds = new Map<string, number>();
  for (const n of nodes) seenCustomerIds.set(n.customerId, (seenCustomerIds.get(n.customerId) || 0) + 1);
  for (const [cid, count] of seenCustomerIds.entries()) {
    if (count > 1) issues.push({ severity: 'error', code: 'DUPLICATE_CUSTOMER_IN_TREE', customerId: cid, message: `Customer ${cid} appears ${count} times in tree "${params.tree.treeName}".` });
  }

  const nodeMap = new Map(nodes.map((n) => [n.customerId, n]));
  const roots = nodes.filter((n) => !n.parentCustomerId);
  if (roots.length > 1) {
    for (const r of roots) issues.push({ severity: 'error', code: 'MULTIPLE_ROOTS', customerId: r.customerId, customerSerial: r.customerSerial, message: `Multiple root nodes detected in tree "${params.tree.treeName}" (${r.customerSerial}).` });
  }

  const slotsByParent = new Map<string, Map<number, string>>();
  const actualChildrenByParent = new Map<string, Set<string>>();
  let maxOccupiedDepth = 0;

  for (const n of nodes) {
    if (n.depth > maxOccupiedDepth) maxOccupiedDepth = n.depth;
    const cust = custMap.get(n.customerId);
    if (!cust) {
      issues.push({ severity: 'error', code: 'MISSING_CUSTOMER_RECORD', customerId: n.customerId, customerSerial: n.customerSerial, message: `Placement node ${n.customerSerial} has no matching customer record.` });
    } else if (cust.category === 'F' && !(cust.premiumStatus === 'premium' || cust.cRankAchieved) && n.isEligible) {
      issues.push({ severity: 'warning', code: 'INELIGIBLE_F_WITHOUT_PREMIUM', customerId: n.customerId, customerSerial: n.customerSerial, message: `Package F member ${n.customerSerial} is marked eligible without Premium status.` });
    }
    if (n.depth > params.tree.maxDepth) {
      issues.push({ severity: 'error', code: 'DEPTH_EXCEEDED', customerId: n.customerId, customerSerial: n.customerSerial, message: `${n.customerSerial} is at depth L${n.depth}, exceeding configured maxDepth L${params.tree.maxDepth}.` });
    }
    if (n.parentCustomerId) {
      if (!nodeMap.has(n.parentCustomerId)) {
        issues.push({ severity: 'error', code: 'MISSING_PARENT', customerId: n.customerId, customerSerial: n.customerSerial, message: `${n.customerSerial} references missing parent ${n.parentCustomerId}.` });
      } else {
        if (!actualChildrenByParent.has(n.parentCustomerId)) actualChildrenByParent.set(n.parentCustomerId, new Set());
        actualChildrenByParent.get(n.parentCustomerId)!.add(n.customerId);
      }
      const slot = n.positionIndex || 1;
      if (slot < 1 || slot > params.tree.positionsPerParent) {
        issues.push({ severity: 'error', code: 'POSITION_OUT_OF_RANGE', customerId: n.customerId, customerSerial: n.customerSerial, message: `${n.customerSerial} occupies slot #${slot}, outside 1..${params.tree.positionsPerParent}.` });
      }
      if (!slotsByParent.has(n.parentCustomerId)) slotsByParent.set(n.parentCustomerId, new Map());
      const pSlots = slotsByParent.get(n.parentCustomerId)!;
      if (pSlots.has(slot)) {
        issues.push({ severity: 'error', code: 'DUPLICATE_SLOT_UNDER_PARENT', customerId: n.customerId, customerSerial: n.customerSerial, message: `Slot #${slot} under parent ${n.parentCustomerId} is occupied by both ${pSlots.get(slot)} and ${n.customerSerial}.` });
      } else {
        pSlots.set(slot, n.customerSerial);
      }
      const visited = new Set<string>([n.customerId]);
      let up: string | null = n.parentCustomerId;
      while (up) {
        if (visited.has(up)) {
          issues.push({ severity: 'error', code: 'CIRCULAR_REFERENCE', customerId: n.customerId, customerSerial: n.customerSerial, message: `Circular parent-child cycle detected involving ${n.customerSerial}.` });
          break;
        }
        visited.add(up);
        up = nodeMap.get(up)?.parentCustomerId || null;
      }
    }
  }

  for (const n of nodes) {
    const expected = actualChildrenByParent.get(n.customerId) || new Set<string>();
    const listed = new Set(n.childCustomerIds || []);
    const missingInArray = [...expected].filter((id) => !listed.has(id));
    const extraInArray = [...listed].filter((id) => !expected.has(id));
    if (missingInArray.length > 0 || extraInArray.length > 0) {
      issues.push({ severity: 'warning', code: 'CHILD_ARRAY_DESYNC', customerId: n.customerId, customerSerial: n.customerSerial, message: `${n.customerSerial} childCustomerIds array out of sync (missing: ${missingInArray.length}, extra: ${extraInArray.length}).` });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    treeId: params.tree.id,
    treeName: params.tree.treeName,
    totalNodes: nodes.length,
    rootCount: roots.length,
    maxOccupiedDepth,
    healthy: errorCount === 0,
    errorCount,
    warningCount,
    issues,
    checkedAt: new Date().toISOString(),
  };
}

export interface ReversalAdjustmentItem {
  originalCommissionId: string;
  recipientCustomerId: string;
  recipientSerial: string;
  commissionType: string;
  originalNetPaise: Paise;
  alreadySettledPaise: Paise;
  reversalPaise: Paise;
  strategy: 'CANCEL_UNPAID' | 'NEGATIVE_RECOVERY_ADJUSTMENT';
  reason: string;
  idempotencyKey: string;
}

export function buildRefundReversalPlan(params: {
  packageAllocationId: string;
  reason: string;
  commissions: AccountingCommissionRecord[];
}): {
  allocationId: string;
  totalReversalPaise: Paise;
  unpaidCancelledPaise: Paise;
  settledRecoveryRequiredPaise: Paise;
  entries: ReversalAdjustmentItem[];
} {
  const affected = params.commissions.filter((c) => c.packageAllocationId === params.packageAllocationId);
  const entries: ReversalAdjustmentItem[] = [];
  let unpaidCancelledPaise = 0;
  let settledRecoveryRequiredPaise = 0;

  for (const c of affected) {
    const netPaise = inrToPaise(c.netPayableAmount);
    const settledPaise = inrToPaise(c.settledAmount);
    const isAlreadySettled = settledPaise > 0;
    if (isAlreadySettled) {
      settledRecoveryRequiredPaise += settledPaise;
      unpaidCancelledPaise += Math.max(0, netPaise - settledPaise);
    } else {
      unpaidCancelledPaise += netPaise;
    }
    entries.push({
      originalCommissionId: c.id,
      recipientCustomerId: c.recipientCustomerId,
      recipientSerial: c.recipientCustomerSerial,
      commissionType: c.commissionSourceTag || c.commissionType,
      originalNetPaise: netPaise,
      alreadySettledPaise: settledPaise,
      reversalPaise: -netPaise,
      strategy: isAlreadySettled ? 'NEGATIVE_RECOVERY_ADJUSTMENT' : 'CANCEL_UNPAID',
      reason: params.reason,
      idempotencyKey: `reversal::${params.packageAllocationId}::${c.id}`,
    });
  }

  return {
    allocationId: params.packageAllocationId,
    totalReversalPaise: -(unpaidCancelledPaise + settledRecoveryRequiredPaise),
    unpaidCancelledPaise,
    settledRecoveryRequiredPaise,
    entries,
  };
}

export interface CustomerIncomeProfile {
  customerId: string;
  customerSerial: string;
  customerName: string;
  originalPackage: CustomerCategory;
  currentStatus: 'F' | 'B' | 'C' | 'PREMIUM';
  isPremium: boolean;
  sponsorId: string | null;
  sponsorSerial: string | null;
  sponsorName: string | null;
  matrixParentId: string | null;
  matrixParentSerial: string | null;
  matrixParentName: string | null;
  matrixBranchPath: string | null;
  matrixPositionIndex: number | null;
  matrixLevel: number | null;
  directReferralCount: number;
  totalTeamMemberCount: number;
  qualifyingCCount: number;
  premiumEvaluation: PremiumQualificationEvaluation;
  monthKey: string;
  gpgEvaluation: MonthlyGpgEvaluation;
  matrixIncomePaise: Paise;
  directUplineIncomePaise: Paise;
  directPartnerIncomePaise: Paise;
  rapidMoneyIncomePaise: Paise;
  teamIncomePaise: Paise;
  personalIncomePaise: Paise;
  dubaiSideIncomePaise: Paise;
  absentLevelReceivedPaise: Paise;
  absentLevelMissedPaise: Paise;
  legacyBinaryIncomePaise: Paise;
  grossIncomePaise: Paise;
  deductionsPaise: Paise;
  netIncomePaise: Paise;
  paidIncomePaise: Paise;
  pendingIncomePaise: Paise;
  blockedIncomePaise: Paise;
  blockedReasons: string[];
  monthlyHistory: Array<{
    monthKey: string;
    grossPaise: Paise;
    deductionsPaise: Paise;
    netPaise: Paise;
    paidPaise: Paise;
    count: number;
  }>;
  transactions: AccountingCommissionRecord[];
  settlements: AccountingSettlementRecord[];
  allocations: PackageAllocationRecord[];
}

export function buildCustomerIncomeProfile(params: {
  customerId: string;
  monthKey: string;
  dateFrom?: string;
  dateTo?: string;
  customers: WholesaleCustomer[];
  placements: MatrixPlacementNode[];
  allocations: PackageAllocationRecord[];
  commissions: AccountingCommissionRecord[];
  settlements: AccountingSettlementRecord[];
  treeId?: string;
}): CustomerIncomeProfile | null {
  const customer = params.customers.find((c) => c.id === params.customerId);
  if (!customer) return null;

  const targetTreeId = params.treeId || 'main';
  const custMap = new Map(params.customers.map((c) => [c.id, c]));
  const treeNodes = params.placements.filter((n) => (n.treeId || 'main') === targetTreeId);
  const placement = treeNodes.find((n) => n.customerId === customer.id) || null;
  const sponsorId = customer.sponsorCustomerId || placement?.sponsorCustomerId || null;
  const sponsorCust = sponsorId ? custMap.get(sponsorId) : undefined;
  const matrixParentId = placement?.parentCustomerId || null;
  const matrixParentCust = matrixParentId ? custMap.get(matrixParentId) : undefined;
  const directPartners = params.customers.filter((c) => c.sponsorCustomerId === customer.id);
  const directPartnerIds = new Set(directPartners.map((c) => c.id));

  const teamMemberIds = new Set<string>();
  const queue: string[] = [...directPartnerIds];
  if (placement) queue.push(...(placement.childCustomerIds || []));
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (id === customer.id || teamMemberIds.has(id)) continue;
    teamMemberIds.add(id);
    for (const c of params.customers) {
      if (c.sponsorCustomerId === id && !teamMemberIds.has(c.id)) queue.push(c.id);
    }
    const pNode = treeNodes.find((n) => n.customerId === id);
    if (pNode) {
      for (const chId of pNode.childCustomerIds || []) {
        if (!teamMemberIds.has(chId)) queue.push(chId);
      }
    }
  }

  const premiumEvaluation = evaluatePremiumQualification({
    customer,
    allCustomers: params.customers,
    allocations: params.allocations,
  });

  const gpgEvaluation = evaluateMonthlyGpg({
    customerId: customer.id,
    monthKey: params.monthKey,
    directPartnerIds,
    teamMemberIds,
    transactions: params.allocations.map((a) => ({
      id: a.id,
      customerId: a.customerId,
      customerSerial: a.customerSerial,
      customerName: a.customerName,
      monthKey: (a.createdAt || '').slice(0, 7),
      qualifyingGpgPaise: inrToPaise(a.basePriceBeforeGst),
      isValidPaid: true,
      isRefundedOrCancelled: false,
    })),
  });

  const inRange = (iso: string) => {
    const d = (iso || '').slice(0, 10);
    if (params.dateFrom && d < params.dateFrom) return false;
    if (params.dateTo && d > params.dateTo) return false;
    return true;
  };

  const ownCommsAll = params.commissions.filter((c) => c.recipientCustomerId === customer.id);
  const ownComms = ownCommsAll.filter((c) => inRange(c.createdAt));
  const ownSetts = params.settlements.filter((s) => s.targetType === 'member_payable' && s.customerId === customer.id && inRange(s.settledAt));
  const ownAllocs = params.allocations.filter((a) => a.customerId === customer.id);

  let matrixIncomePaise = 0;
  let directUplineIncomePaise = 0;
  let directPartnerIncomePaise = 0;
  let rapidMoneyIncomePaise = 0;
  let teamIncomePaise = 0;
  const personalIncomePaise = 0;
  const dubaiSideIncomePaise = 0;
  let absentLevelReceivedPaise = 0;
  let legacyBinaryIncomePaise = 0;
  let grossIncomePaise = 0;
  let deductionsPaise = 0;
  let netIncomePaise = 0;
  let paidIncomePaise = 0;
  let pendingIncomePaise = 0;
  let blockedIncomePaise = 0;
  const blockedReasons: string[] = [];

  for (const c of ownComms) {
    const gross = inrToPaise(c.grossAmount);
    const ded = inrToPaise(c.govDeductionAmount);
    const net = inrToPaise(c.netPayableAmount);
    const settled = inrToPaise(c.settledAmount);
    grossIncomePaise += gross;
    deductionsPaise += ded;
    netIncomePaise += net;

    const tag = String(c.commissionSourceTag || c.commissionType || '').toLowerCase();
    if (tag.includes('rapid') || tag.includes('rebate')) rapidMoneyIncomePaise += gross;
    else if (tag === 'binary_matching' || tag.includes('binary')) legacyBinaryIncomePaise += gross;
    else if (tag.includes('gpg')) teamIncomePaise += gross;
    else if (tag.includes('direct_upline')) directUplineIncomePaise += gross;
    else if (tag.includes('direct')) directPartnerIncomePaise += gross;
    else if (c.commissionType === 'matrix' || tag.includes('matrix') || (c.matrixLevel && c.matrixLevel >= 1 && c.matrixLevel <= 6)) {
      matrixIncomePaise += gross;
    }
    if (c.passedUpFromLevel) absentLevelReceivedPaise += gross;

    const isPaymentUnverified = customer.paymentVerified === false;
    const isFBlocked = (customer.initialPackageCategory || customer.category) === 'F' && !premiumEvaluation.isPremium && !tag.includes('rapid') && !tag.includes('rebate') && !tag.includes('binary');
    if (settled >= net && net > 0) {
      paidIncomePaise += settled;
    } else if (isPaymentUnverified) {
      blockedIncomePaise += Math.max(0, net - settled);
      paidIncomePaise += settled;
      const r = 'Package payment is not verified by Admin yet.';
      if (!blockedReasons.includes(r)) blockedReasons.push(r);
    } else if (isFBlocked) {
      blockedIncomePaise += Math.max(0, net - settled);
      paidIncomePaise += settled;
      const r = 'Package F commission locked until upgrade to B/C or Premium (4 direct C partners).';
      if (!blockedReasons.includes(r)) blockedReasons.push(r);
    } else {
      pendingIncomePaise += Math.max(0, net - settled);
      paidIncomePaise += settled;
    }
  }

  if (ownComms.length === 0) {
    if (customer.paymentVerified === false) blockedReasons.push('Package payment not verified by Admin — income generation is blocked.');
    if (!placement) blockedReasons.push('Member is not placed in the Matrix tree yet — L1–L5 income cannot distribute.');
    if (ownAllocs.length === 0) blockedReasons.push('No verified package allocation recorded yet.');
    if ((customer.initialPackageCategory || customer.category) === 'F' && !premiumEvaluation.isPremium) {
      blockedReasons.push('Package F cannot earn commission until upgraded to B/C or Premium.');
    }
    if (!gpgEvaluation.isQualified) {
      blockedReasons.push(`Monthly GPG inactive for ${params.monthKey} (Personal ₹2,500 or Team ₹4,500). Payable income routes 100% to Company Reserve.`);
    }
  }
  blockedReasons.push('PENDING_OWNER_APPROVAL: L1–L5 exact splits, optional L6, TDS (10% vs 11.11%), package-specific GST, and Dubai % remain unconfigured.');

  const absentLevelMissedPaise = params.commissions
    .filter((c) => c.passedUpFromCustomerId === customer.id && inRange(c.createdAt))
    .reduce((sum, c) => sum + inrToPaise(c.grossAmount), 0);

  const byMonth = new Map<string, { monthKey: string; grossPaise: Paise; deductionsPaise: Paise; netPaise: Paise; paidPaise: Paise; count: number }>();
  for (const c of ownCommsAll) {
    const mk = (c.createdAt || '').slice(0, 7) || 'unknown';
    const row = byMonth.get(mk) || { monthKey: mk, grossPaise: 0, deductionsPaise: 0, netPaise: 0, paidPaise: 0, count: 0 };
    row.grossPaise += inrToPaise(c.grossAmount);
    row.deductionsPaise += inrToPaise(c.govDeductionAmount);
    row.netPaise += inrToPaise(c.netPayableAmount);
    row.paidPaise += inrToPaise(c.settledAmount);
    row.count += 1;
    byMonth.set(mk, row);
  }

  return {
    customerId: customer.id,
    customerSerial: customer.serialNumber,
    customerName: customer.name,
    originalPackage: customer.initialPackageCategory || customer.category,
    currentStatus: premiumEvaluation.isPremium ? 'PREMIUM' : customer.category,
    isPremium: premiumEvaluation.isPremium,
    sponsorId,
    sponsorSerial: sponsorCust?.serialNumber || placement?.sponsorSerial || null,
    sponsorName: sponsorCust?.name || placement?.sponsorName || null,
    matrixParentId,
    matrixParentSerial: matrixParentCust?.serialNumber || placement?.parentSerial || null,
    matrixParentName: matrixParentCust?.name || placement?.parentName || null,
    matrixBranchPath: placement?.branchPath || null,
    matrixPositionIndex: placement?.positionIndex ?? null,
    matrixLevel: placement?.depth ?? null,
    directReferralCount: directPartners.length,
    totalTeamMemberCount: teamMemberIds.size,
    qualifyingCCount: premiumEvaluation.verifiedDirectCCount,
    premiumEvaluation,
    monthKey: params.monthKey,
    gpgEvaluation,
    matrixIncomePaise,
    directUplineIncomePaise,
    directPartnerIncomePaise,
    rapidMoneyIncomePaise,
    teamIncomePaise,
    personalIncomePaise,
    dubaiSideIncomePaise,
    absentLevelReceivedPaise,
    absentLevelMissedPaise,
    legacyBinaryIncomePaise,
    grossIncomePaise,
    deductionsPaise,
    netIncomePaise,
    paidIncomePaise,
    pendingIncomePaise,
    blockedIncomePaise,
    blockedReasons,
    monthlyHistory: Array.from(byMonth.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey)),
    transactions: ownComms,
    settlements: ownSetts,
    allocations: ownAllocs,
  };
}

// ----------------------------------------------------------------------------
// 13. OWNER-APPROVED L5 TEAM BUSINESS 1% (INDIVIDUAL, NEVER SPLIT EQUALLY)
// ----------------------------------------------------------------------------

export interface L5TeamBusinessMemberInput {
  accountId: string;
  isEligibleL5: boolean;
  ownQualifyingTeamBvPaise: AuthPaise;
  gpgActive: boolean;
  /** Optional list of source BV event/order IDs backing ownQualifyingTeamBvPaise to block duplicate funding across overlapping L5 members */
  bvSourceIds?: string[];
}

export interface L5TeamBusinessLine {
  accountId: string;
  ownQualifyingTeamBvPaise: AuthPaise;
  rateBps: AuthBps;
  grossIncomePaise: AuthPaise;
  payableToMemberPaise: AuthPaise;
  companyReservePaise: AuthPaise;
  idempotencyKey: string;
  status: 'PAYABLE' | 'ROUTED_TO_RESERVE' | 'INELIGIBLE' | 'OVERLAP_BLOCKED';
  overlappingSourceIds: string[];
  reason: string;
}

/**
 * Each eligible L5 member receives an additional 1% (100 bps) of THEIR OWN
 * qualifying Team Business Volume.
 *   - Separate from normal L5 7% Level Income.
 *   - NEVER split equally among L5 members.
 *   - Prevents duplicate funding when overlapping `bvSourceIds` are supplied.
 *   - Deterministic idempotency key prevents duplicate posting.
 */
export function calculateL5TeamBusinessIncome(params: {
  environment: 'production' | 'sandbox';
  monthKey: string;
  members: L5TeamBusinessMemberInput[];
}): {
  rateBps: AuthBps;
  lines: L5TeamBusinessLine[];
  totalGrossPaise: AuthPaise;
  totalPayablePaise: AuthPaise;
  totalCompanyReservePaise: AuthPaise;
  overlapBlockedCount: number;
  splitEqually: false;
} {
  const seen = new Set<string>();
  const claimedBvSources = new Map<string, string>(); // sourceId -> claiming accountId
  const lines: L5TeamBusinessLine[] = [];
  let totalGrossPaise = 0;
  let totalPayablePaise = 0;
  let totalCompanyReservePaise = 0;
  let overlapBlockedCount = 0;

  for (const m of params.members) {
    if (!m.accountId || seen.has(m.accountId)) continue;
    seen.add(m.accountId);
    const bv = Math.max(0, Math.round(Number(m.ownQualifyingTeamBvPaise) || 0));
    const idempotencyKey = `l5_team_biz::${params.environment}::${params.monthKey}::${m.accountId}`;

    if (!m.isEligibleL5 || bv <= 0) {
      lines.push({
        accountId: m.accountId,
        ownQualifyingTeamBvPaise: bv,
        rateBps: 0,
        grossIncomePaise: 0,
        payableToMemberPaise: 0,
        companyReservePaise: 0,
        idempotencyKey,
        status: 'INELIGIBLE',
        overlappingSourceIds: [],
        reason: !m.isEligibleL5 ? 'Member is not an eligible L5 member.' : 'Zero qualifying Team BV.',
      });
      continue;
    }

    // Overlap guard: block duplicate funding if any BV source ID was already claimed by another L5 member in this batch
    const overlappingSourceIds: string[] = [];
    if (Array.isArray(m.bvSourceIds) && m.bvSourceIds.length > 0) {
      for (const sid of m.bvSourceIds) {
        const cleanSid = String(sid || '').trim();
        if (!cleanSid) continue;
        const owner = claimedBvSources.get(cleanSid);
        if (owner && owner !== m.accountId) {
          overlappingSourceIds.push(cleanSid);
        }
      }
      if (overlappingSourceIds.length > 0) {
        overlapBlockedCount += 1;
        lines.push({
          accountId: m.accountId,
          ownQualifyingTeamBvPaise: bv,
          rateBps: 0,
          grossIncomePaise: 0,
          payableToMemberPaise: 0,
          companyReservePaise: 0,
          idempotencyKey,
          status: 'OVERLAP_BLOCKED',
          overlappingSourceIds,
          reason: `Duplicate L5 Team BV funding blocked (${overlappingSourceIds.length} overlapping BV source ID(s) already attributed). Owner-approved overlap allocation rule required before paying overlapping BV.`,
        });
        continue;
      }
      for (const sid of m.bvSourceIds) {
        const cleanSid = String(sid || '').trim();
        if (cleanSid) claimedBvSources.set(cleanSid, m.accountId);
      }
    }

    const gross = applyBasisPoints(bv, L5_TEAM_BUSINESS_RATE_BPS);
    const payable = m.gpgActive ? gross : 0;
    const reserve = m.gpgActive ? 0 : gross;
    totalGrossPaise += gross;
    totalPayablePaise += payable;
    totalCompanyReservePaise += reserve;

    lines.push({
      accountId: m.accountId,
      ownQualifyingTeamBvPaise: bv,
      rateBps: L5_TEAM_BUSINESS_RATE_BPS,
      grossIncomePaise: gross,
      payableToMemberPaise: payable,
      companyReservePaise: reserve,
      idempotencyKey,
      status: m.gpgActive ? 'PAYABLE' : 'ROUTED_TO_RESERVE',
      overlappingSourceIds: [],
      reason: m.gpgActive
        ? `Individual 1% of own qualifying Team BV (${formatInrFromPaise(bv)}) — separate from L5 7% Level Income.`
        : 'Eligible L5 member GPG inactive — individual 1% routed to Company Reserve (not split to others).',
    });
  }

  return {
    rateBps: L5_TEAM_BUSINESS_RATE_BPS,
    lines,
    totalGrossPaise,
    totalPayablePaise,
    totalCompanyReservePaise,
    overlapBlockedCount,
    splitEqually: false,
  };
}

// ----------------------------------------------------------------------------
// 14. GPG LIFECYCLE STATE MACHINE (ACTIVE / GRACE / EXPIRED / LATE RENEWAL)
// ----------------------------------------------------------------------------

export type GpgLifecycleState = 'active' | 'grace' | 'expired' | 'late_renewal';

export interface GpgLifecycleEvaluation {
  state: GpgLifecycleState;
  isIncomePayable: boolean;
  routeIncomeToCompanyReserve: boolean;
  pendingIncomeAction: 'release_eligible' | 'hold_in_grace' | 'route_to_company_reserve' | 'release_future_only';
  retroactiveRestoreAllowed: false;
  unusedProductEntitlementPreserved: true;
  teamBvPreserved: true;
  reason: string;
}

export function evaluateGpgLifecycleState(params: {
  monthKey: string;
  asOfDateIso: string; // YYYY-MM-DD
  paidWithinPeriod: boolean;
  renewedAfterGrace: boolean;
  gracePeriodDays?: number;
}): GpgLifecycleEvaluation {
  const graceDays = Math.max(0, Math.floor(params.gracePeriodDays ?? AUTHORITATIVE_GPG_DEFAULTS.gracePeriodDays));
  const [yStr, mStr] = params.monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);

  // Month end date in UTC
  const monthEnd = new Date(Date.UTC(y, m, 0));
  const graceEnd = new Date(monthEnd.getTime() + graceDays * 86400000);
  const asOfMs = Date.parse(`${String(params.asOfDateIso).slice(0, 10)}T00:00:00Z`);

  if (params.paidWithinPeriod) {
    return {
      state: 'active',
      isIncomePayable: true,
      routeIncomeToCompanyReserve: false,
      pendingIncomeAction: 'release_eligible',
      retroactiveRestoreAllowed: false,
      unusedProductEntitlementPreserved: true,
      teamBvPreserved: true,
      reason: `GPG active for ${params.monthKey}. Eligible income payable to Internal Token Ledger.`,
    };
  }

  if (params.renewedAfterGrace) {
    return {
      state: 'late_renewal',
      isIncomePayable: false,
      routeIncomeToCompanyReserve: false,
      pendingIncomeAction: 'release_future_only',
      retroactiveRestoreAllowed: false,
      unusedProductEntitlementPreserved: true,
      teamBvPreserved: true,
      reason: `Late GPG renewal recorded after grace window for ${params.monthKey}. Prior expired-period income stays in Company Reserve (no silent retroactive mutation); future periods become active once paid on time.`,
    };
  }

  if (Number.isFinite(asOfMs) && asOfMs <= graceEnd.getTime()) {
    return {
      state: 'grace',
      isIncomePayable: false,
      routeIncomeToCompanyReserve: false,
      pendingIncomeAction: 'hold_in_grace',
      retroactiveRestoreAllowed: false,
      unusedProductEntitlementPreserved: true,
      teamBvPreserved: true,
      reason: `Within ${graceDays}-day GPG grace period ending ${graceEnd.toISOString().slice(0, 10)}. Pending income held without routing to reserve until grace expires.`,
    };
  }

  return {
    state: 'expired',
    isIncomePayable: false,
    routeIncomeToCompanyReserve: true,
    pendingIncomeAction: 'route_to_company_reserve',
    retroactiveRestoreAllowed: false,
    unusedProductEntitlementPreserved: true,
    teamBvPreserved: true,
    reason: `GPG expired for ${params.monthKey} (past grace window ${graceEnd.toISOString().slice(0, 10)}). Team BV and unused product entitlement remain preserved; payable income routes to Company Reserve.`,
  };
}

// ----------------------------------------------------------------------------
// 15. AUTHORITATIVE F / B / C FEASIBILITY REPORT (DUAL VIEW, ZERO INVENTED FUNDING)
// ----------------------------------------------------------------------------

export interface PackageFeasibilityRow {
  packageCode: AuthPackageCode;
  name: string;
  packageBvPaise: AuthPaise;
  productEntitlementPaise: AuthPaise;
  directIncomePaise: AuthPaise;
  legacyRapidMoneyReferencePaise: AuthPaise;
  legacyRapidMoneyRecipient: 'PURCHASING_MEMBER' | 'NONE';
  generatesUplineLevels: boolean;
  recipientEligibleAsUpline: boolean;
  levelRatesL1ToL5Paise: AuthPaise;
  l6Paise: AuthPaise;
  levelRatesL1ToL6Paise: AuthPaise;
  // Separated Cash Funding vs. Product Obligation (NO double-subtraction, NO conflation)
  withoutLegacyRapid: {
    totalCashCommissionsL1ToL5Paise: AuthPaise;
    remainingCashFundingL1ToL5Paise: AuthPaise;
    totalCashCommissionsL1ToL6Paise: AuthPaise;
    remainingCashFundingL1ToL6Paise: AuthPaise;
    totalWithL1ToL5Paise: AuthPaise;
    deltaWithL1ToL5Paise: AuthPaise;
    totalWithL1ToL6Paise: AuthPaise;
    deltaWithL1ToL6Paise: AuthPaise;
  };
  withLegacyRapid: {
    totalCashCommissionsL1ToL5Paise: AuthPaise;
    remainingCashFundingL1ToL5Paise: AuthPaise;
    totalCashCommissionsL1ToL6Paise: AuthPaise;
    remainingCashFundingL1ToL6Paise: AuthPaise;
    totalWithL1ToL5Paise: AuthPaise;
    deltaWithL1ToL5Paise: AuthPaise;
    totalWithL1ToL6Paise: AuthPaise;
    deltaWithL1ToL6Paise: AuthPaise;
  };
  productEntitlementKeptSeparate: true;
  fundingSourceInvented: false;
}

export function calculateAuthoritativeFeasibilityReport(): {
  packages: PackageFeasibilityRow[];
  priorAuditPackageCReference: {
    packageBvPaise: AuthPaise;
    rapidMoneyPaise: AuthPaise;
    legacyProductAllocation40PctPaise: AuthPaise;
    directIncomePaise: AuthPaise;
    legacyL1ToL6_42PctPaise: AuthPaise;
    totalPaise: AuthPaise;
    shortfallPaise: AuthPaise;
  };
  gpgDefaults: {
    personalFeePaise: AuthPaise;
    personal41PctIncomePaise: AuthPaise;
    personalCompanyGrossRemainderBeforeBenefitsPaise: AuthPaise;
    teamFeePaise: AuthPaise;
    team41PctIncomePaise: AuthPaise;
    teamCompanyGrossRemainderBeforeBenefitsPaise: AuthPaise;
  };
  notes: string[];
} {
  const codes: AuthPackageCode[] = ['F', 'B', 'C'];
  const packages: PackageFeasibilityRow[] = codes.map((code) => {
    const rule = AUTHORITATIVE_CATEGORY_RULES[code];
    const base = rule.packagePricePaise;
    const prod = rule.productAllocationPaise;
    const direct = rule.directUplinePaise;
    const legacyRapid = rule.legacyRapidMoneyReferencePaise;
    const l1ToL5 = rule.generatesUplineLevels ? applyBasisPoints(base, APPROVED_TOTAL_ACTIVE_L1_L5_RATE_BPS) : 0;
    const l6 = rule.generatesUplineLevels ? applyBasisPoints(base, OPTIONAL_L6_RATE_BPS) : 0;
    const l1ToL6 = l1ToL5 + l6;

    const cashNoRapidL5 = direct + l1ToL5;
    const cashNoRapidL6 = direct + l1ToL6;
    const cashWithRapidL5 = cashNoRapidL5 + legacyRapid;
    const cashWithRapidL6 = cashNoRapidL6 + legacyRapid;

    const totalNoRapidL5 = cashNoRapidL5 + prod;
    const totalNoRapidL6 = cashNoRapidL6 + prod;
    const totalWithRapidL5 = cashWithRapidL5 + prod;
    const totalWithRapidL6 = cashWithRapidL6 + prod;

    return {
      packageCode: code,
      name: rule.name,
      packageBvPaise: base,
      productEntitlementPaise: prod,
      directIncomePaise: direct,
      legacyRapidMoneyReferencePaise: legacyRapid,
      legacyRapidMoneyRecipient: legacyRapid > 0 ? 'PURCHASING_MEMBER' : 'NONE',
      generatesUplineLevels: rule.generatesUplineLevels,
      recipientEligibleAsUpline: rule.commissionEligibleWhileBase,
      levelRatesL1ToL5Paise: l1ToL5,
      l6Paise: l6,
      levelRatesL1ToL6Paise: l1ToL6,
      withoutLegacyRapid: {
        totalCashCommissionsL1ToL5Paise: cashNoRapidL5,
        remainingCashFundingL1ToL5Paise: base - cashNoRapidL5,
        totalCashCommissionsL1ToL6Paise: cashNoRapidL6,
        remainingCashFundingL1ToL6Paise: base - cashNoRapidL6,
        totalWithL1ToL5Paise: totalNoRapidL5,
        deltaWithL1ToL5Paise: base - totalNoRapidL5,
        totalWithL1ToL6Paise: totalNoRapidL6,
        deltaWithL1ToL6Paise: base - totalNoRapidL6,
      },
      withLegacyRapid: {
        totalCashCommissionsL1ToL5Paise: cashWithRapidL5,
        remainingCashFundingL1ToL5Paise: base - cashWithRapidL5,
        totalCashCommissionsL1ToL6Paise: cashWithRapidL6,
        remainingCashFundingL1ToL6Paise: base - cashWithRapidL6,
        totalWithL1ToL5Paise: totalWithRapidL5,
        deltaWithL1ToL5Paise: base - totalWithRapidL5,
        totalWithL1ToL6Paise: totalWithRapidL6,
        deltaWithL1ToL6Paise: base - totalWithRapidL6,
      },
      productEntitlementKeptSeparate: true,
      fundingSourceInvented: false,
    };
  });

  const personal41 = applyBasisPoints(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise, AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps);
  const team41 = applyBasisPoints(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise, AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps);

  return {
    packages,
    priorAuditPackageCReference: {
      packageBvPaise: 10100000,
      rapidMoneyPaise: 2086000,
      legacyProductAllocation40PctPaise: 4040000,
      directIncomePaise: 1791000,
      legacyL1ToL6_42PctPaise: 4242000,
      totalPaise: 12159000,
      shortfallPaise: -2059000,
    },
    gpgDefaults: {
      personalFeePaise: AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise,
      personal41PctIncomePaise: personal41,
      personalCompanyGrossRemainderBeforeBenefitsPaise: AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise - personal41,
      teamFeePaise: AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise,
      team41PctIncomePaise: team41,
      teamCompanyGrossRemainderBeforeBenefitsPaise: AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise - team41,
    },
    notes: [
      'Package F (₹7,000) generates eligible upline L1–L5 (₹2,590.00); F members cannot receive commissions as uplines until upgraded to B or C.',
      'Cash commissions and remaining cash funding are displayed separately from non-cash Product Entitlement obligations (zero double-subtraction).',
      'L5 Team Business 1% is separate from normal L5 7% Level Income and prevents duplicate funding from overlapping BV.',
      'GPG updated to Owner-approved Personal ₹2,500 (41% = ₹1,025.00) and Team ₹4,500 (41% = ₹1,845.00). Member product benefits are NEVER counted as company surplus.',
      'Legacy Rapid Money references (B: ₹7,000; C: ₹20,860) remain visible so Package C ₹390 difference (with Rapid + L1–L5 + Product Obligation) is never hidden.',
      'No funding source or tax rate has been invented.',
    ],
  };
}

// ----------------------------------------------------------------------------
// 16. VERIFIED TAX CONFIGURATION FRAMEWORK (BLOCKS UNVERIFIED ACTIVATION)
// ----------------------------------------------------------------------------

export interface VerifiedTaxConfigInput {
  gstPackageBps: Record<AuthPackageCode, AuthBps>;
  tdsRateBps: AuthBps;
  tdsSection: string | null;
  gpgTdsApplicable: boolean | null;
  effectiveDateIso: string | null;
  verifiedByOwner: boolean;
  caSignOffReference: string | null;
}

export function validateVerifiedTaxConfig(input: VerifiedTaxConfigInput): {
  canActivate: boolean;
  status: 'VERIFIED_READY' | 'BLOCKED_UNVERIFIED';
  blockers: string[];
} {
  const blockers: string[] = [];
  if (!input.verifiedByOwner) {
    blockers.push('Owner verification flag (verifiedByOwner) is false.');
  }
  if (!input.caSignOffReference || input.caSignOffReference.trim().length < 4) {
    blockers.push('Verified CA/tax advisor sign-off reference is missing.');
  }
  if (!input.effectiveDateIso || !/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDateIso)) {
    blockers.push('Valid ISO effective date (YYYY-MM-DD) is missing.');
  }
  if (!input.tdsSection || !input.tdsSection.trim()) {
    blockers.push('TDS section reference is missing.');
  }
  if (input.gpgTdsApplicable === null) {
    blockers.push('GPG TDS applicability is not yet confirmed.');
  }
  if (input.tdsRateBps < 0 || input.tdsRateBps > 3000) {
    blockers.push('TDS rate BPS out of valid range (0–3000 bps).');
  }
  for (const code of ['F', 'B', 'C'] as const) {
    const rate = input.gstPackageBps[code];
    if (!Number.isInteger(rate) || rate < 0 || rate > 2800) {
      blockers.push(`Package ${code} GST rate BPS invalid (must be integer 0–2800 bps).`);
    }
  }
  return {
    canActivate: blockers.length === 0,
    status: blockers.length === 0 ? 'VERIFIED_READY' : 'BLOCKED_UNVERIFIED',
    blockers,
  };
}

// ----------------------------------------------------------------------------
// 17. COMPANY-OWNED GPG SURPLUS COVERAGE VERIFIER (NEVER USES MEMBER BENEFITS)
// ----------------------------------------------------------------------------

export function verifyCompanyGpgSurplusCoverage(params: {
  verifiedGpgRenewalReceiptsPaise: AuthPaise;
  protectedMember41PctIncomePaise: AuthPaise;
  protectedMemberProductBenefitCostPaise: AuthPaise | null; // null = unverified cost!
  otherGpgObligationsPaise: AuthPaise | null; // null = unverified!
  targetShortfallToCoverPaise: AuthPaise; // e.g., 39000 paise = ₹390.00 per Package C
}): {
  status: 'COVERED_BY_VERIFIED_SURPLUS' | 'PARTIAL_SURPLUS' | 'UNVERIFIED_OBLIGATIONS' | 'NO_SURPLUS';
  verifiedGpgReceiptsPaise: AuthPaise;
  protectedMember41PctIncomePaise: AuthPaise;
  protectedMemberProductBenefitCostPaise: AuthPaise | null;
  otherGpgObligationsPaise: AuthPaise | null;
  companyOwnedAvailableSurplusPaise: AuthPaise | null;
  targetShortfallPaise: AuthPaise;
  uncoveredDifferencePaise: AuthPaise | null;
  memberBenefitsCountedAsCompanySurplus: false;
  explanation: string;
} {
  const receipts = Math.max(0, Math.round(params.verifiedGpgRenewalReceiptsPaise));
  const member41 = Math.max(0, Math.round(params.protectedMember41PctIncomePaise));
  const target = Math.max(0, Math.round(params.targetShortfallToCoverPaise));

  if (params.protectedMemberProductBenefitCostPaise === null || params.otherGpgObligationsPaise === null) {
    return {
      status: 'UNVERIFIED_OBLIGATIONS',
      verifiedGpgReceiptsPaise: receipts,
      protectedMember41PctIncomePaise: member41,
      protectedMemberProductBenefitCostPaise: params.protectedMemberProductBenefitCostPaise,
      otherGpgObligationsPaise: params.otherGpgObligationsPaise,
      companyOwnedAvailableSurplusPaise: null,
      targetShortfallPaise: target,
      uncoveredDifferencePaise: null,
      memberBenefitsCountedAsCompanySurplus: false,
      explanation:
        'Cannot verify available company-owned GPG surplus because exact member product benefit fulfillment cost (1 shirt + 1 pant) and/or other GPG obligations are not yet verified. Member-owned benefits are NEVER counted as company surplus.',
    };
  }

  const productCost = Math.max(0, Math.round(params.protectedMemberProductBenefitCostPaise));
  const otherObs = Math.max(0, Math.round(params.otherGpgObligationsPaise));
  const availableSurplus = Math.max(0, receipts - member41 - productCost - otherObs);
  const uncovered = Math.max(0, target - availableSurplus);

  const status =
    availableSurplus <= 0
      ? 'NO_SURPLUS'
      : uncovered === 0
      ? 'COVERED_BY_VERIFIED_SURPLUS'
      : 'PARTIAL_SURPLUS';

  return {
    status,
    verifiedGpgReceiptsPaise: receipts,
    protectedMember41PctIncomePaise: member41,
    protectedMemberProductBenefitCostPaise: productCost,
    otherGpgObligationsPaise: otherObs,
    companyOwnedAvailableSurplusPaise: availableSurplus,
    targetShortfallPaise: target,
    uncoveredDifferencePaise: uncovered,
    memberBenefitsCountedAsCompanySurplus: false,
    explanation:
      status === 'COVERED_BY_VERIFIED_SURPLUS'
        ? `Verified company-owned GPG surplus (${formatInrFromPaise(availableSurplus)}) covers the ${formatInrFromPaise(target)} Package C difference after protecting member 41% income, product benefits, and other GPG obligations.`
        : `Verified company-owned GPG surplus (${formatInrFromPaise(availableSurplus)}) leaves ${formatInrFromPaise(uncovered)} uncovered against ${formatInrFromPaise(target)} target after protecting all member obligations.`,
  };
}



