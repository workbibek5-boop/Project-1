/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Approved 4x4 Authoritative Engine Test Suite
 */

import assert from 'node:assert/strict';
import {
  APPROVED_LEVEL_RATES_BPS,
  APPROVED_TOTAL_LEVEL_RATE_BPS,
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_DEMONSTRATION_TDS_BPS,
  DEFAULT_INCOME_LEVELS,
  DEFAULT_MATRIX_DEPTH,
  DEFAULT_MATRIX_STRUCTURAL_DEPTH,
  DEFAULT_MATRIX_WIDTH,
  ELEVA_RANK_SPECS,
  applyBasisPoints,
  buildMonthlyRunIdempotencyKey,
  calculateApprovedMemberIncomeSummary,
  calculateAuthoritativeIncomeSheet,
  calculateAuthoritativePackageSplit,
  calculateDukeExtra,
  calculatePackageUpgradeDelta,
  calculateSeniorOverrides,
  calculateWholeTeamBvBonus,
  canGenerateMonthlyToken,
  evaluateAuthoritativeGpg,
  evaluateAuthoritativeRank,
  inrToPaise,
  normalizeRankCode,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import { validatePurchaseLimits } from '../src/utils/purchaseLimitEngine.ts';
import {
  FASHION_DEPARTMENTS,
  FASHION_HIERARCHY,
  ALL_FASHION_CATEGORIES,
} from '../src/data/fashionCategories.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error('       ', err instanceof Error ? err.message : err);
  }
}

console.log('\n=== ELEVA APPROVED 4x4 AUTHORITATIVE ENGINE TEST SUITE ===\n');

// 1. Matrix Defaults (4x8 structural, L1-L5 commission paying = 36%)
test('1. Matrix is 4x8 structural with L1-L5 ONLY paying 36%', () => {
  assert.equal(DEFAULT_MATRIX_WIDTH, 4);
  assert.equal(DEFAULT_MATRIX_STRUCTURAL_DEPTH, 8);
  assert.equal(DEFAULT_INCOME_LEVELS, 5);
  assert.equal(DEFAULT_MATRIX_DEPTH, 5);
  assert.equal(APPROVED_LEVEL_RATES_BPS.length, 5);
  assert.deepEqual(
    APPROVED_LEVEL_RATES_BPS.map((l) => l.rateBps),
    [500, 1000, 800, 700, 600]
  );
  assert.equal(
    APPROVED_LEVEL_RATES_BPS.reduce((s, l) => s + l.rateBps, 0),
    APPROVED_TOTAL_LEVEL_RATE_BPS
  );
  assert.equal(APPROVED_TOTAL_LEVEL_RATE_BPS, 3600);
});

// 2. Package B exact reconciliation — approved rebate ₹7,211.00 exposes exact ₹117.44 SHORTFALL
test('2. Package B reconciliation (₹35,000 BV, 12% GST, approved rebate ₹7,211 -> −₹117.44 SHORTFALL)', () => {
  const split = calculateAuthoritativePackageSplit({ packageCode: 'B' });
  assert.equal(split.basePricePaise, 3500000);
  assert.equal(split.gstBps, 1200);
  assert.equal(split.gstAmountPaise, 420000);
  assert.equal(split.grossInvoicePaise, 3920000);
  assert.equal(split.directUplinePaise, 620644); // ₹6,206.44
  assert.equal(split.levelPoolL1ToL5Paise, 1260000); // ₹12,600.00 (36%)
  assert.equal(split.rapidMoneyPaise, 721100); // ₹7,211.00 (approved)
  assert.equal(split.productAllocationPaise, 875000); // ₹8,750.00 (25%)
  assert.equal(split.totalBeforeWholeTeamBonusPaise, 3476744); // ₹34,767.44
  assert.equal(split.remainingBeforeWholeTeamBonusPaise, 23256); // ₹232.56
  assert.equal(split.wholeTeamBonusContributionPaise, 35000); // ₹350.00 (1%)
  assert.equal(split.fundingDeltaPaise, -11744); // −₹117.44 SHORTFALL
  assert.equal(split.fundingStatus, 'SHORTFALL');
  assert.equal(split.isBalanced, true);
});

// 3. Package C exact reconciliation — MUST expose exact ₹340.00 SHORTFALL
test('3. Package C reconciliation exposes exact ₹340.00 SHORTFALL after 1% WTBV', () => {
  const split = calculateAuthoritativePackageSplit({ packageCode: 'C' });
  assert.equal(split.basePricePaise, 10100000);
  assert.equal(split.gstBps, 1200);
  assert.equal(split.directUplinePaise, 1791000); // ₹17,910.00
  assert.equal(split.levelPoolL1ToL5Paise, 3636000); // ₹36,360.00 (36%)
  assert.equal(split.rapidMoneyPaise, 2081000); // ₹20,810.00
  assert.equal(split.productAllocationPaise, 2525000); // ₹25,250.00 (25%)
  assert.equal(split.totalBeforeWholeTeamBonusPaise, 10033000); // ₹1,00,330.00
  assert.equal(split.remainingBeforeWholeTeamBonusPaise, 67000); // ₹670.00
  assert.equal(split.wholeTeamBonusContributionPaise, 101000); // ₹1,010.00 (1%)
  assert.equal(split.totalWithWholeTeamBonusPaise, 10134000); // ₹1,01,340.00
  assert.equal(split.fundingDeltaPaise, -34000); // -₹340.00 SHORTFALL!
  assert.equal(split.fundingStatus, 'SHORTFALL');
  assert.ok(split.warnings.some((w) => w.includes('SHORTFALL') && w.includes('340')));
});

// 4. Package F rules
test('4. Package F is ₹7,000 BV, pending GST, ₹0 direct/rebate/product eligibility', () => {
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.packagePricePaise, 700000);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.gstStatus, 'pending_confirmation');
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.commissionEligibleWhileBase, false);
  const split = calculateAuthoritativePackageSplit({ packageCode: 'F' });
  assert.equal(split.directUplinePaise, 0);
  assert.equal(split.rapidMoneyPaise, 0);
  assert.equal(split.productAllocationPaise, 0);
  assert.equal(split.levelPoolL1ToL5Paise, 0);
  assert.equal(split.commissionEligible, false);
});

// 5. Incremental upgrade deltas (F->B, F->C, B->C)
test('5. Package upgrades charge strictly incremental BV (F->B ₹28k, F->C ₹94k, B->C ₹66k)', () => {
  const fb = calculatePackageUpgradeDelta({ accountId: 'A1', fromPackage: 'F', toPackage: 'B' });
  assert.equal(fb.valid, true);
  assert.equal(fb.incrementalBvPaise, 2800000);
  assert.equal(fb.incrementalLevelPoolL1ToL5Paise, applyBasisPoints(2800000, 3600));

  const fc = calculatePackageUpgradeDelta({ accountId: 'A1', fromPackage: 'F', toPackage: 'C' });
  assert.equal(fc.valid, true);
  assert.equal(fc.incrementalBvPaise, 9400000);

  const bc = calculatePackageUpgradeDelta({ accountId: 'A1', fromPackage: 'B', toPackage: 'C' });
  assert.equal(bc.valid, true);
  assert.equal(bc.incrementalBvPaise, 6600000);

  const bad = calculatePackageUpgradeDelta({ accountId: 'A1', fromPackage: 'C', toPackage: 'B' });
  assert.equal(bad.valid, false);
});

// 6. Rank ladder & Pre-Marg F vs B/C first-line direct rules
test('6. Pre-Marg requires 4 direct C for F, or 3 direct C + 1 direct B/F for B/C', () => {
  assert.equal(ELEVA_RANK_SPECS.length, 7);
  assert.equal(normalizeRankCode('Pre-Marg'), 'PRE_MARQUESS');
  assert.equal(normalizeRankCode('Marg'), 'MARQUESS');
  assert.equal(normalizeRankCode('Pre-Duke'), 'PRE_DUKE');

  const fWith3C1B = evaluateAuthoritativeRank({
    accountId: 'MEM-F',
    currentCategory: 'F',
    previousRank: 'FRANCHISE',
    targetMonthKey: '2026-12',
    teamBvByMonthPaise: [],
    directPartners: [
      { accountId: 'D1', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D2', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D3', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D4', packageCode: 'B', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'BARON' },
    ],
  });
  assert.equal(fWith3C1B.preMarquessQualified, false);

  const cWith3C1F = evaluateAuthoritativeRank({
    accountId: 'MEM-C',
    currentCategory: 'C',
    previousRank: 'COUNT',
    targetMonthKey: '2026-12',
    teamBvByMonthPaise: [],
    directPartners: [
      { accountId: 'D1', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D2', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D3', packageCode: 'C', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'COUNT' },
      { accountId: 'D4', packageCode: 'F', isActive: true, isArchived: false, paymentVerified: true, isRefunded: false, rankCode: 'FRANCHISE' },
    ],
  });
  assert.equal(cWith3C1F.preMarquessQualified, true);
  assert.equal(cWith3C1F.achievedRank, 'PRE_MARQUESS');
});

// 7. Rolling 3-month BV rank thresholds (Marg ₹15.5L, Pre-Duke ₹62L, Duke ₹1.65Cr)
test('7. Rolling 3-month BV qualifies Marg ₹15.5L, Pre-Duke ₹62L, and Duke ₹1.65Cr', () => {
  const marg = evaluateAuthoritativeRank({
    accountId: 'M1',
    currentCategory: 'C',
    previousRank: 'PRE_MARQUESS',
    targetMonthKey: '2026-12',
    directPartners: [],
    teamBvByMonthPaise: [
      { monthKey: '2026-09', eligibleMixedBvPaise: inrToPaise(1000000) }, // outside window
      { monthKey: '2026-10', eligibleMixedBvPaise: inrToPaise(550000) },
      { monthKey: '2026-11', eligibleMixedBvPaise: inrToPaise(500000) },
      { monthKey: '2026-12', eligibleMixedBvPaise: inrToPaise(500000) },
    ],
  });
  assert.equal(marg.rolling3MonthTeamBvPaise, inrToPaise(1550000));
  assert.equal(marg.marquessQualified, true);
  assert.equal(marg.preDukeQualified, false);

  const preDuke = evaluateAuthoritativeRank({
    accountId: 'M2',
    currentCategory: 'C',
    previousRank: 'MARQUESS',
    targetMonthKey: '2026-12',
    directPartners: [],
    teamBvByMonthPaise: [{ monthKey: '2026-12', eligibleMixedBvPaise: inrToPaise(6200000) }],
  });
  assert.equal(preDuke.preDukeQualified, true);
  assert.equal(preDuke.dukeQualified, false);

  const duke = evaluateAuthoritativeRank({
    accountId: 'M3',
    currentCategory: 'C',
    previousRank: 'PRE_DUKE',
    targetMonthKey: '2026-12',
    directPartners: [],
    teamBvByMonthPaise: [{ monthKey: '2026-12', eligibleMixedBvPaise: inrToPaise(16500000) }],
  });
  assert.equal(duke.dukeQualified, true);
  assert.equal(duke.achievedRank, 'DUKE');
});

// 8. Mutually exclusive GPG (Personal ₹2,500 / Team ₹4,500 @ 41% − 10% demo TDS)
test('8. GPG is mutually exclusive: Personal ₹1,025 gross / ₹922.50 net; Team ₹1,845 gross / ₹1,660.50 net', () => {
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise, 250000);
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise, 450000);
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.defaultRateBps, 4100);
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.defaultTdsBps, 1000);

  const personal = evaluateAuthoritativeGpg({
    accountId: 'A1',
    monthKey: '2026-12',
    activeGpgType: 'personal',
    personalPaidPaise: 250000,
    teamPaidPaise: 450000,
  });
  assert.equal(personal.activeGpgType, 'personal');
  assert.equal(personal.personalQualified, true);
  assert.equal(personal.teamQualified, false); // mutually exclusive!
  assert.equal(personal.gpgGrossPaise, 102500); // ₹1,025.00
  assert.equal(personal.gpgTdsPaise, 10250); // ₹102.50
  assert.equal(personal.gpgNetPaise, 92250); // ₹922.50
  assert.equal(personal.unusedProductEntitlementPreserved, true);

  const team = evaluateAuthoritativeGpg({
    accountId: 'A1',
    monthKey: '2026-12',
    activeGpgType: 'team',
    personalPaidPaise: 250000,
    teamPaidPaise: 450000,
  });
  assert.equal(team.activeGpgType, 'team');
  assert.equal(team.gpgGrossPaise, 184500); // ₹1,845.00
  assert.equal(team.gpgTdsPaise, 18450); // ₹184.50
  assert.equal(team.gpgNetPaise, 166050); // ₹1,660.50

  const none = evaluateAuthoritativeGpg({
    accountId: 'A1',
    monthKey: '2026-12',
    activeGpgType: 'none',
    personalPaidPaise: 0,
    teamPaidPaise: 0,
  });
  assert.equal(none.gpgNetPaise, 0);
  assert.equal(none.unusedProductEntitlementPreserved, true);
});

// 9. Option A Whole Team BV Bonus (1%) & Gated Duke Extra (1%)
test('9. Option A WTBV 1% & Duke Extra 1% are properly calculated and gated pending approval', () => {
  const blockedWtbv = calculateWholeTeamBvBonus({
    accountId: 'A1',
    monthKey: '2026-12',
    wholeTeamBvPaise: inrToPaise(1000000),
    fundingApproved: false,
  });
  assert.equal(blockedWtbv.grossPaise, inrToPaise(10000));
  assert.equal(blockedWtbv.tdsPaise, inrToPaise(1000));
  assert.equal(blockedWtbv.netPaise, inrToPaise(9000));
  assert.equal(blockedWtbv.status, 'BLOCKED_PENDING_FUNDING');

  const dukePreview = calculateDukeExtra({
    eligibleTotalTeamBvPaise: inrToPaise(16500000),
  });
  assert.equal(dukePreview.grossPaise, inrToPaise(165000));
  assert.equal(dukePreview.tdsPaise, inrToPaise(16500));
  assert.equal(dukePreview.netPaise, inrToPaise(148500));
  assert.equal(dukePreview.enabledForLivePayout, false);
  assert.equal(dukePreview.status, 'DISABLED_PENDING_APPROVAL');
});

// 10. Full Member Income Summary ALWAYS includes active GPG Net in Total Net
test('10. Member Income Summary includes active GPG Net in Final Total & blocks unfunded WTBV', () => {
  const gpg = evaluateAuthoritativeGpg({
    accountId: 'A1',
    monthKey: '2026-12',
    activeGpgType: 'team',
    personalPaidPaise: 0,
    teamPaidPaise: 450000,
  });
  const summary = calculateApprovedMemberIncomeSummary({
    accountId: 'A1',
    monthKey: '2026-12',
    directGrossPaise: inrToPaise(10000),
    levelGrossPaise: {
      l1: inrToPaise(5000),
      l2: inrToPaise(0),
      l3: inrToPaise(0),
      l4: inrToPaise(0),
      l5: inrToPaise(0),
    },
    wholeTeamBvPaise: inrToPaise(1000000),
    wholeTeamFundingApproved: false,
    rebateGrossPaise: inrToPaise(2000),
    gpg,
    tdsConfig: DEFAULT_DEMONSTRATION_TDS_BPS,
  });
  // Direct net 9,000 + L1 net 4,500 + WTBV blocked 0 + Rebate net 2,000 (0% TDS) + Team GPG net 1,660.50 = 17,160.50
  assert.equal(summary.totalGrossPaise, inrToPaise(18845));
  assert.equal(summary.totalTdsPaise, inrToPaise(1684.5));
  assert.equal(summary.totalNetPaise, inrToPaise(17160.5));
  assert.equal(summary.reconciled, true);
});

// 11. Income Sheet strips L6-L8 from payout & adds GPG Net
test('11. Income Sheet excludes L6/L7/L8 from payout and includes GPG Net in totalNetIncludingGpgPaise', () => {
  const sheet = calculateAuthoritativeIncomeSheet({
    accountId: 'ELV-C-100',
    monthKey: '2026-12',
    packageCode: 'C',
    rankCode: 'COUNT',
    directPartnerBvPaise: inrToPaise(100000),
    levelBvPaise: [
      { level: 1, bvPaise: inrToPaise(10000), rateBps: 500 }, // ₹500
      { level: 5, bvPaise: inrToPaise(10000), rateBps: 600 }, // ₹600
      { level: 6, bvPaise: inrToPaise(100000), rateBps: 500 }, // MUST BE EXCLUDED!
      { level: 8, bvPaise: inrToPaise(100000), rateBps: 500 }, // MUST BE EXCLUDED!
    ],
    gpgPersonalPaidPaise: 250000,
    gpgTeamPaidPaise: 0,
    activeGpgType: 'personal',
    tdsRateBps: 1000,
    uplineSeniors: [],
  });
  assert.equal(sheet.levelBreakdown.length, 2);
  assert.equal(sheet.grossGeneratedIncomePaise, inrToPaise(1100));
  assert.equal(sheet.netPayableToMemberPaise, inrToPaise(990));
  assert.equal(sheet.gpg.gpgNetPaise, inrToPaise(922.5));
  assert.equal(sheet.totalNetIncludingGpgPaise, inrToPaise(1912.5));
  assert.equal(sheet.reconciled, true);
});

// 12. Senior 2% multi-senior override
test('12. Multiple eligible Seniors EACH receive 2% of SAME original generated income', () => {
  const result = calculateSeniorOverrides({
    originalLowerRankIncomePaise: inrToPaise(100000),
    uplineSeniors: [
      { accountId: 'S1', isSeniorS: true, isActive: true, isPresent: true },
      { accountId: 'S2', isSeniorS: true, isActive: true, isPresent: true },
      { accountId: 'S3', isSeniorS: true, isActive: false, isPresent: true },
    ],
  });
  assert.equal(result.eligibleSeniorCount, 2);
  assert.equal(result.totalOverridePaise, inrToPaise(4000));
});

// 13. Store Portal per-product piece-limit enforcement
test('13. Store Portal enforces per-product piece limits (pcs)', () => {
  const entitlement = {
    id: 'ent-1',
    customerId: 'cust-1',
    customerSerial: 'ELV-0001',
    customerName: 'Test Buyer',
    packageType: 'B' as const,
    totalValueLimitNpr: 50000,
    usedValueNpr: 0,
    reservedValueNpr: 0,
    priceLockEnabled: true,
    skuQuotas: [
      {
        productId: 'prod-a',
        sku: 'SKU-A',
        productName: 'Shirt A',
        allowedQty: 2,
        usedQty: 1,
        reservedQty: 0,
        lockedUnitPrice: 1000,
      },
    ],
    ruleVersionLocked: 1,
    effectiveDateLocked: '2026-12-01',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const ok = validatePurchaseLimits({
    entitlement,
    items: [{ productId: 'prod-a', productName: 'Shirt A', quantity: 1, unitPrice: 1000 }],
    orderGrandTotal: 1000,
  });
  assert.equal(ok.allowed, true);

  const blocked = validatePurchaseLimits({
    entitlement,
    items: [{ productId: 'prod-a', productName: 'Shirt A', quantity: 2, unitPrice: 1000 }],
    orderGrandTotal: 2000,
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.reasons.length >= 1);
});

// 14. Monthly token 15th rule & integer-paise rounding
test('14. Monthly token 15th gate & integer-paise half-away-from-zero rounding', () => {
  assert.equal(canGenerateMonthlyToken('2026-12-14', '2026-12').allowed, false);
  assert.equal(canGenerateMonthlyToken('2026-12-15', '2026-12').allowed, true);
  assert.notEqual(
    buildMonthlyRunIdempotencyKey({ environment: 'production', monthKey: '2026-12', runType: 'token_generation' }),
    buildMonthlyRunIdempotencyKey({ environment: 'sandbox', monthKey: '2026-12', runType: 'token_generation' })
  );
  assert.equal(applyBasisPoints(100005, 500), 5000);
  assert.equal(applyBasisPoints(100010, 500), 5001);
  assert.equal(applyBasisPoints(-100010, 500), -5001);
});

// 15. Textile Catalogue check
test('15. Modern catalogue has strictly Men’s Collection (8) and Women’s Collection (7)', () => {
  assert.equal(FASHION_DEPARTMENTS.length, 2);
  assert.equal(FASHION_HIERARCHY['Men’s Collection'].length, 8);
  assert.equal(FASHION_HIERARCHY['Women’s Collection'].length, 7);
  assert.equal(ALL_FASHION_CATEGORIES.length, 15);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
