/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BusinessRuleConfig,
  CommissionRuleConfig,
  CommissionRulePreviewLine,
  CommissionConfigPreviewResult,
  CustomerCategory,
  PackageRuleDefinition,
} from '../types';

import {
  AUTHORITATIVE_CATEGORY_RULES,
  calculateAuthoritativePackageSplit,
  paiseToInr,
} from './elevaAuthoritativeEngine';

export function roundMoney2(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function createDefaultBusinessRuleConfig(): BusinessRuleConfig {
  const today = new Date().toISOString().slice(0, 10);
  const splitC = calculateAuthoritativePackageSplit({ packageCode: 'C' });
  const splitB = calculateAuthoritativePackageSplit({ packageCode: 'B' });
  const splitF = calculateAuthoritativePackageSplit({ packageCode: 'F' });

  const pkgC: PackageRuleDefinition = {
    packageCode: 'C',
    displayName: AUTHORITATIVE_CATEGORY_RULES.C.name,
    priceBeforeGst: paiseToInr(splitC.basePricePaise), // ₹1,01,000
    gstPercent: splitC.gstBps / 100, // 12%
    stockCostAllocation: paiseToInr(splitC.productAllocationPaise), // 25% = ₹25,250
    commissionPoolAllocation: paiseToInr(splitC.rapidMoneyPaise + splitC.directUplinePaise + splitC.levelPoolL1ToL5Paise), // Rebate ₹20,810 + Direct ₹17,910 + L1-L5 ₹36,360 = ₹75,080
    companyProfitAllocation: 0,
    unallocatedReserveAllocation: paiseToInr(splitC.remainingBeforeWholeTeamBonusPaise), // ₹670 before 1% WTBV (−₹340 shortfall)
    directUplineAmount: paiseToInr(splitC.directUplinePaise), // ₹17,910 to Sponsor
    binaryBvCredit: 0, // Legacy Binary disabled
    commissionEligible: true,
    rapidMoneyEligible: true,
    allowUpgradeToC: false,
    upgradeToCRequiresDelta: false,
    entitlementMaxOrderValueNpr: 200000,
    entitlementPriceLockEnabled: true,
    entitlementProductQuotas: [],
  };

  const pkgB: PackageRuleDefinition = {
    packageCode: 'B',
    displayName: AUTHORITATIVE_CATEGORY_RULES.B.name,
    priceBeforeGst: paiseToInr(splitB.basePricePaise), // ₹35,000
    gstPercent: splitB.gstBps / 100, // 12%
    stockCostAllocation: paiseToInr(splitB.productAllocationPaise), // 25% = ₹8,750
    commissionPoolAllocation: paiseToInr(splitB.rapidMoneyPaise + splitB.directUplinePaise + splitB.levelPoolL1ToL5Paise), // Rebate ₹7,211 + Direct ₹6,206.44 + L1-L5 ₹12,600 = ₹26,017.44
    companyProfitAllocation: 0,
    unallocatedReserveAllocation: paiseToInr(splitB.remainingBeforeWholeTeamBonusPaise), // ₹232.56 before 1% WTBV (−₹117.44 shortfall)
    directUplineAmount: paiseToInr(splitB.directUplinePaise), // ₹6,206.44 to Sponsor
    binaryBvCredit: 0, // Legacy Binary disabled
    commissionEligible: true,
    rapidMoneyEligible: true,
    allowUpgradeToC: true,
    upgradeToCRequiresDelta: true,
    entitlementMaxOrderValueNpr: 75000,
    entitlementPriceLockEnabled: true,
    entitlementProductQuotas: [],
  };

  const pkgF: PackageRuleDefinition = {
    packageCode: 'F',
    displayName: AUTHORITATIVE_CATEGORY_RULES.F.name,
    priceBeforeGst: paiseToInr(splitF.basePricePaise), // ₹7,000
    gstPercent: splitF.gstBps / 100, // 0% configurable pending owner approval
    stockCostAllocation: paiseToInr(splitF.productAllocationPaise), // 0% = ₹0
    commissionPoolAllocation: 0,
    companyProfitAllocation: 0,
    unallocatedReserveAllocation: paiseToInr(splitF.remainingBeforeWholeTeamBonusPaise), // ₹7,000 held until upgrade
    directUplineAmount: 0,
    binaryBvCredit: 0, // Legacy Binary disabled
    commissionEligible: false,
    rapidMoneyEligible: false,
    allowUpgradeToC: true,
    upgradeToCRequiresDelta: true,
    entitlementMaxOrderValueNpr: 35000,
    entitlementPriceLockEnabled: true,
    entitlementProductQuotas: [],
  };

  return {
    id: 'active',
    version: 1,
    effectiveDate: today,
    packages: {
      C: pkgC,
      B: pkgB,
      F: pkgF,
    },
    cRank: {
      enabled: true,
      permanentNoDemotion: true,
      option1DirectCCount: 4, // 4 direct active paid non-refunded Package C partners
      option2DirectCCount: 3,
      option2DirectFBCount: 1,
      countUpgradedFbWhenC: true,
    },
    binary: {
      enabled: false, // Matrix Plan is the ONLY active network plan; legacy Binary preserved read-only
      pairRatioLeft: 1,
      pairRatioRight: 1,
      bonusPerPairInr: 4000,
      bvPerUnitInr: 60000,
      carryForwardUnmatched: true,
      flushOnCap: false,
      dailyCapInr: 40000,
      monthlyCapInr: 400000,
      govDeductionPercent: 11.11, // Pending tax confirmation (10% vs 11.11%)
      requireBothLegsActive: true,
    },
    gpg: {
      enabled: true,
      monthlyQualificationTargetInr: 4500, // Authoritative Team target fallback
      teamGpgTargetInr: 4500, // Authoritative ₹4,500/month (41% = ₹1,845)
      personalGpgTargetInr: 2500, // Authoritative ₹2,500/month (41% = ₹1,025)
      bonusPercentOfCommissionPool: 0, // GPG does NOT add another 5%
      fixedMonthlyBonusInr: 0,
      calculationMethod: 'percentage',
      switchAppliesNextMonthOnly: true,
      preventRetroactiveClawback: true,
      rule5221Status: 'pending_confirmation',
      dubaiIncomeStatus: 'pending_confirmation',
      dubaiIncomeRatePercent: 0,
    },
    token: {
      enabled: true,
      nonExpiring: true,
      withdrawalOnly: true,
      cashCounterRedemptionOnly: true,
      inrPerToken: 1,
      autoIssuePercentOfReleasedNet: 5,
    },
    release: {
      requireAdminApprovalBeforeRelease: true,
      releaseFrequency: 'monthly',
      monthlyReleaseDay: 1,
      autoReleaseOnSchedule: false,
    },
    updatedAt: new Date().toISOString(),
    updatedBy: 'System Defaults',
    changeNotes: 'Matrix-only confirmed B/C/F baseline with locked unallocated reserves and pending tax/5-2-2-1/Dubai flags',
  };
}

export function validatePackageSplit(pkg: PackageRuleDefinition): { valid: boolean; error?: string } {
  const sum = roundMoney2(
    (Number(pkg.stockCostAllocation) || 0) +
      (Number(pkg.commissionPoolAllocation) || 0) +
      (Number(pkg.companyProfitAllocation) || 0) +
      (Number(pkg.unallocatedReserveAllocation) || 0)
  );
  const base = roundMoney2(Number(pkg.priceBeforeGst) || 0);
  if (base <= 0) {
    return { valid: false, error: `Package ${pkg.packageCode} price before GST must be greater than zero.` };
  }
  if (Math.abs(sum - base) > 0.01) {
    return {
      valid: false,
      error: `Package ${pkg.packageCode} allocations (${sum}) must equal Base Price (${base}).`,
    };
  }
  return { valid: true };
}

export interface CRankEvaluationInput {
  customerId: string;
  alreadyAchieved?: boolean;
  alreadyAchievedAt?: string;
  alreadyAchievedOption?: 'option_1' | 'option_2' | 'legacy';
  directReferrals: Array<{
    customerId: string;
    category: CustomerCategory;
    initialPackageCategory?: CustomerCategory;
    upgradedToCAt?: string;
    isActiveOrQualified: boolean;
    directCReferralsCount?: number;
  }>;
  rule: BusinessRuleConfig['cRank'];
}

export interface CRankEvaluationResult {
  achieved: boolean;
  optionMatched: 'option_1' | 'option_2' | 'already_permanent' | 'none';
  directCCount: number;
  directUpgradedFbCount: number;
  remainingForOption1: number;
  remainingForOption2C: number;
  remainingForOption2Fb: number;
  explanation: string;
}

/**
 * Evaluates permanent C Rank separately from tree Depth Level.
 * - Option 1: >= option1DirectCCount direct Category C referrals (default 4)
 * - Option 2: >= option2DirectCCount direct Category C referrals (default 3)
 *             AND >= option2DirectFBCount direct F/B referrals who upgraded to C and met direct C condition.
 * Once achieved, permanentNoDemotion guarantees no rank loss.
 */
export function evaluatePermanentCRank(input: CRankEvaluationInput): CRankEvaluationResult {
  const opt1Need = Math.max(1, input.rule.option1DirectCCount || 4);
  const opt2CNeed = Math.max(1, input.rule.option2DirectCCount || 3);
  const opt2FbNeed = Math.max(1, input.rule.option2DirectFBCount || 1);

  const directC = input.directReferrals.filter((r) => r.isActiveOrQualified && r.category === 'C');
  // Natural direct C (either registered directly as C or counted towards C)
  const directOriginalC = directC.filter(
    (r) => !r.initialPackageCategory || r.initialPackageCategory === 'C'
  );
  // Direct F/B who upgraded to C (or already count if rule enables)
  const directUpgradedFb = input.directReferrals.filter((r) => {
    if (!r.isActiveOrQualified) return false;
    const startedAsFb = r.initialPackageCategory === 'F' || r.initialPackageCategory === 'B';
    if (!startedAsFb) return false;
    if (r.category !== 'C') return false;
    if (!input.rule.countUpgradedFbWhenC) return false;
    return true;
  });

  // Also count direct F/B who upgraded to C toward total direct C if they met Option 1/C status,
  // while keeping Option 2 explicitly satisfied if Option 1 is not yet met directly.
  const totalDirectC = directC.length;

  if (input.rule.permanentNoDemotion && input.alreadyAchieved) {
    return {
      achieved: true,
      optionMatched: input.alreadyAchievedOption === 'option_1' || input.alreadyAchievedOption === 'option_2'
        ? input.alreadyAchievedOption
        : 'already_permanent',
      directCCount: totalDirectC,
      directUpgradedFbCount: directUpgradedFb.length,
      remainingForOption1: 0,
      remainingForOption2C: 0,
      remainingForOption2Fb: 0,
      explanation: 'Permanent C Rank achieved and locked (no demotion).',
    };
  }

  if (directOriginalC.length >= opt1Need) {
    return {
      achieved: true,
      optionMatched: 'option_1',
      directCCount: totalDirectC,
      directUpgradedFbCount: directUpgradedFb.length,
      remainingForOption1: 0,
      remainingForOption2C: 0,
      remainingForOption2Fb: 0,
      explanation: `Qualified via Option 1 (${directOriginalC.length}/${opt1Need} direct C referrals).`,
    };
  }

  if (directOriginalC.length >= opt2CNeed && directUpgradedFb.length >= opt2FbNeed) {
    return {
      achieved: true,
      optionMatched: 'option_2',
      directCCount: directOriginalC.length,
      directUpgradedFbCount: directUpgradedFb.length,
      remainingForOption1: 0,
      remainingForOption2C: 0,
      remainingForOption2Fb: 0,
      explanation: `Qualified via Option 2 (${directOriginalC.length}/${opt2CNeed} direct C + ${directUpgradedFb.length}/${opt2FbNeed} upgraded F/B referral).`,
    };
  }

  if (totalDirectC >= opt1Need) {
    return {
      achieved: true,
      optionMatched: 'option_1',
      directCCount: totalDirectC,
      directUpgradedFbCount: directUpgradedFb.length,
      remainingForOption1: 0,
      remainingForOption2C: 0,
      remainingForOption2Fb: 0,
      explanation: `Qualified via Option 1 (${totalDirectC}/${opt1Need} total direct C referrals).`,
    };
  }

  return {
    achieved: false,
    optionMatched: 'none',
    directCCount: directOriginalC.length,
    directUpgradedFbCount: directUpgradedFb.length,
    remainingForOption1: Math.max(0, opt1Need - totalDirectC),
    remainingForOption2C: Math.max(0, opt2CNeed - directOriginalC.length),
    remainingForOption2Fb: Math.max(0, opt2FbNeed - directUpgradedFb.length),
    explanation: `Option 1: ${totalDirectC}/${opt1Need} direct C · Option 2: ${directOriginalC.length}/${opt2CNeed} direct C + ${directUpgradedFb.length}/${opt2FbNeed} upgraded F/B.`,
  };
}

export interface UnifiedEngineSimulationInput {
  packageType: CustomerCategory;
  businessRules: BusinessRuleConfig;
  commissionConfig: CommissionRuleConfig;
}

export interface UnifiedEngineSimulationOutput extends CommissionConfigPreviewResult {
  packageRule: PackageRuleDefinition;
  gstAmount: number;
  grossTotalWithGst: number;
  stockCostAllocation: number;
  companyProfitAllocation: number;
  binaryPairEstimate: {
    enabled: boolean;
    grossBonus: number;
    govDeduction: number;
    netBonus: number;
    bvCredited: number;
  };
  gpgEstimate: {
    enabled: boolean;
    monthlyBonusEstimate: number;
  };
  tokenEstimate: {
    enabled: boolean;
    estimatedTokensIssued: number;
    inrValue: number;
  };
  cRankRuleSummary: string;
}

/**
 * Single Source of Truth simulator shared 1:1 between:
 *  - Commission Configuration Preview (Admin)
 *  - Presentation Portal Admin Live Simulator
 *  - Package Allocation & Distribution engine math
 */
export function simulateUnifiedBusinessEngine(
  input: UnifiedEngineSimulationInput
): UnifiedEngineSimulationOutput {
  const pkg = input.businessRules.packages[input.packageType] || input.businessRules.packages.C;
  const cfg = input.commissionConfig;
  const base = roundMoney2(pkg.priceBeforeGst);
  const gstAmount = roundMoney2((base * (pkg.gstPercent || 0)) / 100);
  const grossTotalWithGst = roundMoney2(base + gstAmount);
  const poolTotal = roundMoney2(pkg.commissionPoolAllocation);
  const govPct = roundMoney2(cfg.govDeductionPercent || input.businessRules.binary.govDeductionPercent || 0);
  const warnings: string[] = [];

  const getBaseAmount = (ruleBase: CommissionRuleConfig['rules'][number]): number => {
    if (ruleBase.calculationBase === 'commission_pool') return poolTotal;
    if (ruleBase.calculationBase === 'gross_sale') return grossTotalWithGst;
    if (ruleBase.calculationBase === 'custom_base') return roundMoney2(ruleBase.customBaseAmount || 0);
    return base;
  };

  // Evaluate enabled matrix & rapid money & GPG & rank rules from the Single Source of Truth config
  const lines: CommissionRulePreviewLine[] = (cfg.rules || []).map((rule) => {
    const baseAmount = getBaseAmount(rule);
    let isPayableInLedger = false;
    let unavailableReason: string | undefined;

    if (rule.category === 'rapid_money') {
      isPayableInLedger = pkg.rapidMoneyEligible && pkg.commissionEligible;
      if (!isPayableInLedger) {
        unavailableReason = `Package ${pkg.packageCode} does not grant Rapid Money in active Business Rules.`;
      }
    } else if (rule.category === 'level') {
      isPayableInLedger = pkg.commissionEligible;
      if (!isPayableInLedger) {
        unavailableReason = `Package ${pkg.packageCode} is configured as commission-ineligible until upgraded.`;
      }
    } else if (rule.category === 'gpg') {
      isPayableInLedger = input.businessRules.gpg.enabled && pkg.commissionEligible;
      if (!isPayableInLedger) {
        unavailableReason = 'GPG monthly qualification bonus is disabled or package is ineligible.';
      }
    } else {
      isPayableInLedger = false;
      unavailableReason = 'Gating / structural rule governed by Business Rule Config.';
    }

    let expectedAmount = 0;
    if (rule.isEnabled && isPayableInLedger) {
      if (rule.category === 'rapid_money' && pkg.packageCode !== 'C') {
        expectedAmount = 0;
      } else if (rule.allowCombinedMode) {
        expectedAmount = roundMoney2(
          (baseAmount * (Number(rule.percentage) || 0)) / 100 + (Number(rule.fixedAmount) || 0)
        );
      } else if (rule.calculationMethod === 'percentage') {
        expectedAmount = roundMoney2((baseAmount * (Number(rule.percentage) || 0)) / 100);
      } else {
        expectedAmount = roundMoney2(Number(rule.fixedAmount) || 0);
      }
    }

    const countsAgainstPool = rule.isEnabled && (rule.category === 'rapid_money' || rule.category === 'level') && isPayableInLedger;
    return {
      ruleId: rule.id,
      code: rule.code,
      name: rule.name,
      category: rule.category,
      calculationMethod: rule.calculationMethod,
      allowCombinedMode: Boolean(rule.allowCombinedMode),
      calculationBase: rule.calculationBase,
      baseAmount,
      percentage: roundMoney2(rule.percentage || 0),
      fixedAmount: roundMoney2(rule.fixedAmount || 0),
      expectedAmount,
      isEnabled: rule.isEnabled,
      countsAgainstPool,
      isPayableInLedger,
      unavailableReason,
    };
  });

  // Binary 1:1 pair simulation if this package credits BV into Binary L/R legs
  const binCfg = input.businessRules.binary;
  const bvCredited = pkg.commissionEligible ? roundMoney2(pkg.binaryBvCredit) : 0;
  const bvUnit = Math.max(1, Number(binCfg.bvPerUnitInr) || 60000);
  const potentialPairs = binCfg.enabled && pkg.commissionEligible ? Math.floor(bvCredited / bvUnit) : 0;
  const rawBinaryGross = roundMoney2(potentialPairs * (Number(binCfg.bonusPerPairInr) || 0));
  const cappedBinaryGross = binCfg.dailyCapInr > 0 ? Math.min(rawBinaryGross, binCfg.dailyCapInr) : rawBinaryGross;
  const binaryGovDed = roundMoney2((cappedBinaryGross * (binCfg.govDeductionPercent || govPct)) / 100);
  const binaryNet = roundMoney2(cappedBinaryGross - binaryGovDed);

  // GPG bonus estimate
  const gpgCfg = input.businessRules.gpg;
  const gpgEstimateAmt =
    gpgCfg.enabled && pkg.commissionEligible
      ? gpgCfg.calculationMethod === 'percentage'
        ? roundMoney2((poolTotal * (gpgCfg.bonusPercentOfCommissionPool || 0)) / 100)
        : roundMoney2(gpgCfg.fixedMonthlyBonusInr || 0)
      : 0;

  const rapidAndMatrixAllocated = roundMoney2(
    lines.filter((l) => l.countsAgainstPool).reduce((sum, l) => sum + l.expectedAmount, 0)
  );
  const totalAllocatedAmount = roundMoney2(rapidAndMatrixAllocated + cappedBinaryGross);
  const remainingCommissionPool = roundMoney2(poolTotal - totalAllocatedAmount);
  const exceedsPool = totalAllocatedAmount > poolTotal + 0.01;

  const matrixGrossEstimate = roundMoney2(
    lines.filter((l) => l.countsAgainstPool && l.category === 'level').reduce((sum, l) => sum + l.expectedAmount, 0)
  );
  const govDeductionEstimate = roundMoney2((matrixGrossEstimate * govPct) / 100 + binaryGovDed);
  const netPayableEstimate = roundMoney2(totalAllocatedAmount - govDeductionEstimate);

  const tokenCfg = input.businessRules.token;
  const estimatedTokenInr = tokenCfg.enabled
    ? roundMoney2((netPayableEstimate * (tokenCfg.autoIssuePercentOfReleasedNet || 0)) / 100)
    : 0;
  const estimatedTokensIssued =
    tokenCfg.enabled && tokenCfg.inrPerToken > 0
      ? roundMoney2(estimatedTokenInr / tokenCfg.inrPerToken)
      : 0;

  if (exceedsPool) {
    warnings.push(
      `Allocated commissions + Binary pair estimate (${totalAllocatedAmount}) exceed Package ${pkg.packageCode} Commission Pool (${poolTotal}) by ${roundMoney2(totalAllocatedAmount - poolTotal)}.`
    );
  }
  if (!pkg.commissionEligible) {
    warnings.push(
      `Package ${pkg.packageCode} is configured as non-commissionable until member upgrades or rules enable it.`
    );
  }

  return {
    packageBaseAmount: base,
    commissionPoolAmount: poolTotal,
    lines,
    totalAllocatedAmount,
    remainingCommissionPool,
    differenceOrUnallocatedAmount: remainingCommissionPool,
    exceedsPool,
    warnings,
    govDeductionEstimate,
    netPayableEstimate,
    packageRule: pkg,
    gstAmount,
    grossTotalWithGst,
    stockCostAllocation: pkg.stockCostAllocation,
    companyProfitAllocation: pkg.companyProfitAllocation,
    binaryPairEstimate: {
      enabled: binCfg.enabled,
      grossBonus: cappedBinaryGross,
      govDeduction: binaryGovDed,
      netBonus: binaryNet,
      bvCredited,
    },
    gpgEstimate: {
      enabled: gpgCfg.enabled,
      monthlyBonusEstimate: gpgEstimateAmt,
    },
    tokenEstimate: {
      enabled: tokenCfg.enabled,
      estimatedTokensIssued,
      inrValue: estimatedTokenInr,
    },
    cRankRuleSummary: `Option 1: ${input.businessRules.cRank.option1DirectCCount} direct C | Option 2: ${input.businessRules.cRank.option2DirectCCount} direct C + ${input.businessRules.cRank.option2DirectFBCount} upgraded F/B`,
  };
}

// ============================================================================
// ELEVA TEXTILE PVT LTD — CONFIGURABLE 7-LEVEL RANK, ELIGIBILITY & GPG HELPERS
// (Preserves all existing F/B/C defaults above; does not invent missing formulas)
// ============================================================================

export type SevenLevelRankKey =
  | 'franchise'
  | 'baron'
  | 'count'
  | 'premarq'
  | 'marquis'
  | 'preduke'
  | 'duke_arc_duke';

export interface SevenLevelRankDefinition {
  key: SevenLevelRankKey;
  rankOrder: number; // 0 = excluded from regular rank count (Franchise)
  displayName: string;
  purchaseRequirementInr: number;
  gstPercent: number;
  rankPercent: number;
  gpgPercent: number;
  bvPercent: number;
  countsInRankQualification: boolean;
  commissionEligible: boolean;
  requiresUniqueCCountForR44?: number;
  configurableNote?: string;
}

/**
 * Returns the configurable 7-level rank structure table.
 * Values reflect the owner's stated plan; missing/ambiguous percentages stay 0 or flagged
 * for owner confirmation instead of being guessed.
 */
export function createDefaultSevenLevelRankConfig(): SevenLevelRankDefinition[] {
  return [
    {
      key: 'franchise',
      rankOrder: 0,
      displayName: 'Franchise',
      purchaseRequirementInr: 7000,
      gstPercent: 0,
      rankPercent: 5,
      gpgPercent: 0,
      bvPercent: 0,
      countsInRankQualification: false, // Excluded from regular rank count
      commissionEligible: false,
      configurableNote: 'Excluded from regular rank count. Confirm whether "5" means 5% or ₹5.',
    },
    {
      key: 'baron',
      rankOrder: 1,
      displayName: 'Baron',
      purchaseRequirementInr: 35000,
      gstPercent: 12,
      rankPercent: 25,
      gpgPercent: 0,
      bvPercent: 0,
      countsInRankQualification: true,
      commissionEligible: true,
    },
    {
      key: 'count',
      rankOrder: 2,
      displayName: 'Count',
      purchaseRequirementInr: 101000,
      gstPercent: 12,
      rankPercent: 41,
      gpgPercent: 0,
      bvPercent: 0,
      countsInRankQualification: true,
      commissionEligible: true,
    },
    {
      key: 'premarq',
      rankOrder: 3,
      displayName: 'Premarq',
      purchaseRequirementInr: 0,
      gstPercent: 12,
      rankPercent: 5,
      gpgPercent: 0,
      bvPercent: 0,
      countsInRankQualification: true,
      commissionEligible: true,
      requiresUniqueCCountForR44: 4,
      configurableNote: '44%-ready rank (R44% requires 4 unique valid Category C members).',
    },
    {
      key: 'marquis',
      rankOrder: 4,
      displayName: 'Marquis',
      purchaseRequirementInr: 0,
      gstPercent: 12,
      rankPercent: 44,
      gpgPercent: 5,
      bvPercent: 5,
      countsInRankQualification: true,
      commissionEligible: true,
    },
    {
      key: 'preduke',
      rankOrder: 5,
      displayName: 'Preduke',
      purchaseRequirementInr: 0,
      gstPercent: 12,
      rankPercent: 46,
      gpgPercent: 5,
      bvPercent: 2,
      countsInRankQualification: true,
      commissionEligible: true,
    },
    {
      key: 'duke_arc_duke',
      rankOrder: 6,
      displayName: 'Duke / Arc Duke',
      purchaseRequirementInr: 0,
      gstPercent: 12,
      rankPercent: 46,
      gpgPercent: 5,
      bvPercent: 2,
      countsInRankQualification: true,
      commissionEligible: true,
      configurableNote: 'Extra Arc Duke percentage awaits owner approval (kept configurable at 0).',
    },
  ];
}

export interface MemberQualificationInput {
  customerId: string;
  packageCategory: CustomerCategory;
  isAccountActive: boolean;
  hasActiveRenewal: boolean;
  directMembers: Array<{
    customerId: string;
    category: CustomerCategory;
    isValidActive: boolean;
    hasAchievedX4C?: boolean;
  }>;
  /** Default 4 unique valid C members required for R44%. */
  r44RequiredUniqueCCount?: number;
  /** Default 4 for X4C count qualification. */
  x4cRequiredCount?: number;
}

export interface MemberQualificationResult {
  rankQualified: boolean;
  countQualified: boolean; // X4C
  r44Qualified: boolean; // Strictly 4 unique valid C members
  commissionEligible: boolean; // B/C independent of X4C
  activeRenewalStatus: 'active' | 'inactive';
  uniqueValidCCount: number;
  reasons: string[];
}

/**
 * Evaluates all member qualification flags SEPARATELY so rank count (X4C),
 * commission eligibility (B/C), R44% (4 unique valid C members), and renewal
 * status are never accidentally conflated.
 */
export function evaluateMemberQualificationStatus(
  input: MemberQualificationInput
): MemberQualificationResult {
  const r44Need = Math.max(1, input.r44RequiredUniqueCCount ?? 4);
  const x4cNeed = Math.max(1, input.x4cRequiredCount ?? 4);

  // Deduplicate direct valid C members strictly by customerId (no duplicates / no inactive / no F/B)
  const uniqueValidCIds = new Set<string>();
  for (const m of input.directMembers) {
    if (!m.customerId || m.customerId === input.customerId) continue;
    if (m.isValidActive && m.category === 'C') {
      uniqueValidCIds.add(m.customerId);
    }
  }
  const uniqueValidCCount = uniqueValidCIds.size;

  // Commission eligibility depends on B/C package status (independent of X4C)
  const commissionEligible =
    input.isAccountActive && (input.packageCategory === 'B' || input.packageCategory === 'C');

  // R44% strictly requires 4 unique valid C members
  const r44Qualified = input.isAccountActive && uniqueValidCCount >= r44Need;

  // X4C count qualification (kept strictly separate from B/C commission eligibility)
  const countQualified = input.isAccountActive && uniqueValidCCount >= x4cNeed;

  // Regular rank qualification excludes Franchise (F)
  const rankQualified =
    input.isAccountActive &&
    input.packageCategory !== 'F' &&
    (r44Qualified || countQualified);

  const reasons: string[] = [];
  if (!input.isAccountActive) reasons.push('Account is not active.');
  if (input.packageCategory === 'F') {
    reasons.push('Franchise (F) is excluded from regular rank count and B/C commission eligibility.');
  }
  if (commissionEligible && !countQualified) {
    reasons.push('Eligible for B/C commissions even though X4C count qualification is not yet met.');
  }
  reasons.push(`Unique valid C members: ${uniqueValidCCount}/${r44Need} for R44%.`);
  if (!input.hasActiveRenewal) {
    reasons.push('Monthly renewal is currently inactive.');
  }

  return {
    rankQualified,
    countQualified,
    r44Qualified,
    commissionEligible,
    activeRenewalStatus: input.hasActiveRenewal ? 'active' : 'inactive',
    uniqueValidCCount,
    reasons,
  };
}

export interface MatrixPositionResolutionInput {
  level: number;
  baseAmount: number;
  /** Configurable Level 1 rate (default 5%). */
  level1Percent?: number;
  /** Explicit rate for other levels (must be configured; never guessed). */
  levelPercent?: number;
  positionOccupied: boolean;
  recipientCustomerId?: string;
  recipientEligible?: boolean;
  /** Optional approved fallback upline ID if owner enables roll-up. */
  allowConfiguredFallback?: boolean;
  fallbackCustomerId?: string;
  fallbackEligible?: boolean;
}

export interface MatrixPositionResolutionResult {
  payable: boolean;
  needsAdminReview: boolean;
  recipientCustomerId?: string;
  percentApplied: number;
  amount: number;
  reason: string;
}

/**
 * Resolves a single Matrix commission payout safely.
 * - Level 1 defaults to configurable 5%.
 * - NEVER pays an empty/absent position. Flags unresolvable empty positions for Admin review.
 */
export function resolveMatrixCommissionRecipient(
  input: MatrixPositionResolutionInput
): MatrixPositionResolutionResult {
  const pct = input.level === 1 ? (input.level1Percent ?? 5) : (input.levelPercent ?? 0);
  const base = Math.max(0, Number(input.baseAmount || 0));
  const calculatedAmount = roundMoney2((base * pct) / 100);

  if (input.positionOccupied && input.recipientCustomerId && input.recipientEligible) {
    return {
      payable: calculatedAmount > 0,
      needsAdminReview: false,
      recipientCustomerId: input.recipientCustomerId,
      percentApplied: pct,
      amount: calculatedAmount,
      reason: `Level ${input.level} commission (${pct}%) assigned to occupied eligible position.`,
    };
  }

  if (input.allowConfiguredFallback && input.fallbackCustomerId && input.fallbackEligible) {
    return {
      payable: calculatedAmount > 0,
      needsAdminReview: false,
      recipientCustomerId: input.fallbackCustomerId,
      percentApplied: pct,
      amount: calculatedAmount,
      reason: `Level ${input.level} position empty; routed to configured eligible fallback upline.`,
    };
  }

  return {
    payable: false,
    needsAdminReview: true,
    recipientCustomerId: undefined,
    percentApplied: pct,
    amount: 0,
    reason: !input.positionOccupied
      ? `Matrix Level ${input.level} position is empty — flagged for Admin review (absent position is never paid).`
      : `Matrix Level ${input.level} occupant is ineligible — flagged for Admin review.`,
  };
}

export interface GpgRenewalEvaluationInput {
  renewalType: 'personal' | 'team';
  renewalPrice: number; // Configurable (0 if owner has not set price yet)
  incomeAllocationPercent: number; // Separate Income bucket %
  productAllocationPercent: number; // Separate Product bucket %
  renewalDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  graceDays: number;
  paymentStatus: 'paid' | 'pending' | 'overdue';
  referenceDate?: string; // YYYY-MM-DD
}

export interface GpgRenewalEvaluationResult {
  renewalType: 'personal' | 'team';
  price: number;
  incomeAllocationAmount: number;
  productAllocationAmount: number;
  splitBalanced: boolean;
  eligibilityStatus: 'active' | 'grace' | 'expired' | 'pending_payment';
  expiryWithGrace: string;
}

/**
 * Evaluates GPG Monthly Renewal with strictly separated Personal vs Team mode
 * and separate Income Allocation vs Product Allocation buckets.
 */
export function evaluateGpgMonthlyRenewal(
  input: GpgRenewalEvaluationInput
): GpgRenewalEvaluationResult {
  const price = roundMoney2(Math.max(0, Number(input.renewalPrice || 0)));
  const incPct = Math.max(0, Number(input.incomeAllocationPercent || 0));
  const prodPct = Math.max(0, Number(input.productAllocationPercent || 0));
  const incomeAllocationAmount = roundMoney2((price * incPct) / 100);
  const productAllocationAmount = roundMoney2((price * prodPct) / 100);
  const splitBalanced = Math.abs(incPct + prodPct - 100) < 0.01 || (incPct === 0 && prodPct === 0);

  const refDateStr = (input.referenceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const expDate = new Date(`${input.expiryDate.slice(0, 10)}T00:00:00Z`);
  const graceDate = new Date(expDate.getTime() + Math.max(0, input.graceDays || 0) * 86400000);
  const expiryWithGrace = Number.isNaN(graceDate.getTime())
    ? input.expiryDate.slice(0, 10)
    : graceDate.toISOString().slice(0, 10);

  let eligibilityStatus: GpgRenewalEvaluationResult['eligibilityStatus'] = 'active';
  if (input.paymentStatus !== 'paid') {
    eligibilityStatus = 'pending_payment';
  } else if (refDateStr <= input.expiryDate.slice(0, 10)) {
    eligibilityStatus = 'active';
  } else if (refDateStr <= expiryWithGrace) {
    eligibilityStatus = 'grace';
  } else {
    eligibilityStatus = 'expired';
  }

  return {
    renewalType: input.renewalType,
    price,
    incomeAllocationAmount,
    productAllocationAmount,
    splitBalanced,
    eligibilityStatus,
    expiryWithGrace,
  };
}

/**
 * Deterministic idempotency key preventing duplicate commission payouts for the
 * same source order, recipient, level, and rule.
 */
export function buildCommissionIdempotencyKey(params: {
  sourceOrderId: string;
  recipientCustomerId: string;
  level: number;
  ruleCode: string;
}): string {
  return [
    params.sourceOrderId.trim(),
    params.recipientCustomerId.trim(),
    `L${params.level}`,
    params.ruleCode.trim().toUpperCase(),
  ].join('::');
}
