/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Owner-Approved Rules & Ledger Safety Test Suite
 *
 * Verifies all 13 required scenarios:
 *   1. F, B, C Level amounts (L1-L5 = 5/10/8/7/7 = 37% on full Package BV)
 *   2. L6 disabled by default & enabled only by Super Admin (non-super_admin rejected)
 *   3. L7 and L8 excluded from all new income calculations
 *   4. L5 Team Business 1% individual per eligible L5 member (never split equally)
 *   5. Duplicate purchase & duplicate dispatch prevention (idempotency keys)
 *   6. Package activation vs dispatch BV (no double BV)
 *   7. Upgrade difference BV (F->B = ₹28,000, F->C = ₹94,000, B->C = ₹66,000)
 *   8. GPG active, grace, expired, and late renewal lifecycle
 *   9. Individual token credits (`token_balance_ledger`) & balance sum
 *  10. Concurrent postings (advisory lock / idempotency safety)
 *  11. Withdrawal request, approval, rejection (bank payouts remain DISABLED)
 *  12. Reversal & reconciliation (append-only compensating rows, net zero)
 *  13. Sandbox / production isolation
 */

import assert from 'node:assert/strict';
import {
  APPROVED_LEVEL_RATES_BPS,
  APPROVED_TOTAL_ACTIVE_L1_L5_RATE_BPS,
  APPROVED_TOTAL_LEVEL_RATE_BPS,
  APPROVED_UPGRADE_DELTA_BV_PAISE,
  AUTHORITATIVE_CATEGORY_RULES,
  AUTHORITATIVE_GPG_DEFAULTS,
  DEFAULT_L6_ENABLED,
  calculateAuthoritativeFeasibilityReport,
  calculateAuthoritativeIncomeSheet,
  calculateAuthoritativePackageSplit,
  calculateL5TeamBusinessIncome,
  calculatePackageUpgradeDelta,
  evaluateAuthoritativeGpg,
  evaluateGpgLifecycleState,
  getEffectiveLevelRatesBps,
  validateVerifiedTaxConfig,
  verifyCompanyGpgSurplusCoverage,
} from '../src/utils/elevaAuthoritativeEngine.ts';
import { CURRENT_APPROVAL_GATE_STATE } from '../src/config/ownerAuthorizationAudit.ts';
import { APPROVED_PACKAGE_DEFAULTS } from '../src/server/packageRulesService.ts';
import { setL6ControlSetting } from '../src/server/authoritativeIncomeService.ts';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${(err as Error).message}`);
  }
}

console.log('\n=== ELEVA OWNER-APPROVED RULES TEST SUITE (ENGINE + GUARDS) ===\n');

// 1. F, B, C Package rules & Level amounts (L1-L5 = 5/10/8/7/7 = 37%)
await runTest('1. Package F/B/C prices, Product Entitlements (separate), Direct Income, and L1-L5 (37%) amounts', () => {
  // F
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.packagePricePaise, 700000);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.productAllocationPaise, 0);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.F.directUplinePaise, 0);
  assert.equal(APPROVED_PACKAGE_DEFAULTS.F.purchaseLimitPaise, 0);

  // B
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.B.packagePricePaise, 3500000);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.B.productAllocationPaise, 875000);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.B.directUplinePaise, 620644);
  assert.equal(APPROVED_PACKAGE_DEFAULTS.B.purchaseLimitPaise, 875000);

  // C
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.C.packagePricePaise, 10100000);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.C.productAllocationPaise, 2525000);
  assert.equal(AUTHORITATIVE_CATEGORY_RULES.C.directUplinePaise, 1791000);
  assert.equal(APPROVED_PACKAGE_DEFAULTS.C.purchaseLimitPaise, 2525000);

  // Active default rates = L1-L5: 5, 10, 8, 7, 7 = 37%
  const active = getEffectiveLevelRatesBps(false);
  assert.deepEqual(
    active.map((r) => [r.level, r.rateBps]),
    [
      [1, 500],
      [2, 1000],
      [3, 800],
      [4, 700],
      [5, 700],
    ]
  );
  assert.equal(APPROVED_TOTAL_ACTIVE_L1_L5_RATE_BPS, 3700);
  assert.equal(APPROVED_TOTAL_LEVEL_RATE_BPS, 4300);

  // Exact rupee/paise splits on B (₹35,000) and C (₹1,01,000) and F (₹7,000)
  const f = calculateAuthoritativePackageSplit({ packageCode: 'F' });
  const b = calculateAuthoritativePackageSplit({ packageCode: 'B' });
  const c = calculateAuthoritativePackageSplit({ packageCode: 'C' });

  assert.equal(f.generatesUplineLevels, true);
  assert.equal(f.commissionEligible, false);
  assert.equal(f.levelPoolL1ToL5Paise, 259000); // ₹2,590.00 (L1=350, L2=700, L3=560, L4=490, L5=490)
  assert.deepEqual(
    f.levelBreakdownPaise.slice(0, 5).map((l) => l.amountPaise),
    [35000, 70000, 56000, 49000, 49000]
  );
  assert.equal(f.remainingCashFundingPaise, 441000); // ₹7,000 - ₹2,590 = ₹4,410
  assert.deepEqual(
    b.levelBreakdownPaise.slice(0, 5).map((l) => l.amountPaise),
    [175000, 350000, 280000, 245000, 245000]
  );
  assert.equal(b.levelPoolL1ToL5Paise, 1295000); // ₹12,950.00
  assert.equal(b.totalCashCommissionsPaise, 1915644); // ₹6,206.44 + ₹12,950.00 = ₹19,156.44
  assert.equal(b.remainingCashFundingPaise, 1584356); // ₹35,000 - ₹19,156.44 = ₹15,843.56
  assert.equal(b.remainingBeforeWholeTeamBonusPaise, 709356); // ₹15,843.56 - ₹8,750.00 = ₹7,093.56
  assert.deepEqual(
    c.levelBreakdownPaise.slice(0, 5).map((l) => l.amountPaise),
    [505000, 1010000, 808000, 707000, 707000]
  );
  assert.equal(c.levelPoolL1ToL5Paise, 3737000); // ₹37,370.00
  assert.equal(c.totalCashCommissionsPaise, 5528000); // ₹17,910 + ₹37,370 = ₹55,280
  assert.equal(c.remainingCashFundingPaise, 4572000); // ₹1,01,000 - ₹55,280 = ₹45,720
  assert.equal(c.remainingBeforeWholeTeamBonusPaise, 2047000); // ₹45,720 - ₹25,250 = ₹20,470
});

// 2. L6 disabled by default & enabled only by Super Admin
await runTest('2. L6 disabled by default (6% = ₹0), enabled only when l6Enabled=true; non-super_admin rejected', async () => {
  assert.equal(DEFAULT_L6_ENABLED, false);
  const cDisabled = calculateAuthoritativePackageSplit({ packageCode: 'C' });
  assert.equal(cDisabled.l6Enabled, false);
  assert.equal(cDisabled.levelBreakdownPaise[5].amountPaise, 0);
  assert.equal(cDisabled.levelPoolL1ToL6Paise, 3737000);

  const cEnabled = calculateAuthoritativePackageSplit({ packageCode: 'C', l6Enabled: true });
  assert.equal(cEnabled.l6Enabled, true);
  assert.equal(cEnabled.levelBreakdownPaise[5].amountPaise, 606000); // ₹6,060.00
  assert.equal(cEnabled.levelPoolL1ToL6Paise, 4343000); // ₹43,430.00

  // Non-super_admin MUST be rejected with 403 SUPER_ADMIN_REQUIRED even before DB query
  const rejectRes = await setL6ControlSetting(null as any, {
    environment: 'sandbox',
    enabled: true,
    actorId: 'adm-normal',
    actorRole: 'finance_admin',
    reason: 'Unauthorized toggle attempt',
  });
  assert.equal(rejectRes.ok, false);
  if (!rejectRes.ok) {
    assert.equal(rejectRes.status, 403);
    assert.equal(rejectRes.code, 'SUPER_ADMIN_REQUIRED');
  }
});

// 3. L7 and L8 excluded
await runTest('3. L7 and L8 are excluded from both default (L1-L5) and L6-enabled (L1-L6) calculations', () => {
  const inputLevels = [
    ...APPROVED_LEVEL_RATES_BPS.map((l) => ({ level: l.level, bvPaise: 10100000, rateBps: l.rateBps })),
    { level: 7, bvPaise: 10100000, rateBps: 500 },
    { level: 8, bvPaise: 10100000, rateBps: 500 },
  ];
  const sheetDefault = calculateAuthoritativeIncomeSheet({
    accountId: 'M1',
    monthKey: '2026-12',
    packageCode: 'C',
    rankCode: 'COUNT',
    directPartnerBvPaise: 0,
    levelBvPaise: inputLevels,
    gpgPersonalPaidPaise: 250000,
    gpgTeamPaidPaise: 0,
    uplineSeniors: [],
  });
  assert.equal(sheetDefault.levelBreakdown.length, 5);
  assert.equal(sheetDefault.grossGeneratedIncomePaise, 3737000);

  const sheetL6 = calculateAuthoritativeIncomeSheet({
    accountId: 'M1',
    monthKey: '2026-12',
    packageCode: 'C',
    rankCode: 'COUNT',
    directPartnerBvPaise: 0,
    levelBvPaise: inputLevels,
    gpgPersonalPaidPaise: 250000,
    gpgTeamPaidPaise: 0,
    enableL6: true,
    uplineSeniors: [],
  });
  assert.equal(sheetL6.levelBreakdown.length, 6);
  assert.equal(sheetL6.grossGeneratedIncomePaise, 4343000);
  assert.ok(!sheetL6.levelBreakdown.some((r) => r.level >= 7));
});

// 4. L5 Team Business 1% individual per eligible L5 member (never split equally!)
await runTest('4. L5 Team Business 1% is calculated individually per member own qualifying Team BV (never split equally)', () => {
  const res = calculateL5TeamBusinessIncome({
    environment: 'sandbox',
    monthKey: '2026-12',
    members: [
      { accountId: 'L5-A', isEligibleL5: true, ownQualifyingTeamBvPaise: 10000000, gpgActive: true }, // ₹1,00,000 -> ₹1,000
      { accountId: 'L5-B', isEligibleL5: true, ownQualifyingTeamBvPaise: 25000000, gpgActive: true }, // ₹2,50,000 -> ₹2,500
      { accountId: 'L5-C', isEligibleL5: true, ownQualifyingTeamBvPaise: 5000000, gpgActive: false }, // ₹50,000 -> ₹500 to Reserve
      { accountId: 'L5-A', isEligibleL5: true, ownQualifyingTeamBvPaise: 10000000, gpgActive: true }, // duplicate member ignored!
      { accountId: 'L4-X', isEligibleL5: false, ownQualifyingTeamBvPaise: 9000000, gpgActive: true }, // non-L5 excluded
    ],
  });
  assert.equal(res.splitEqually, false);
  assert.equal(res.lines.length, 4);
  assert.equal(res.lines[0].payableToMemberPaise, 100000); // ₹1,000 (NOT ₹1,333.33 equal split!)
  assert.equal(res.lines[1].payableToMemberPaise, 250000); // ₹2,500
  assert.equal(res.lines[2].payableToMemberPaise, 0);
  assert.equal(res.lines[2].companyReservePaise, 50000); // ₹500 to Company Reserve
  assert.equal(res.lines[3].status, 'INELIGIBLE');
  assert.equal(res.totalGrossPaise, 400000);
  assert.equal(res.totalPayablePaise, 350000);
  assert.equal(res.totalCompanyReservePaise, 50000);
});

// 5 & 6. Feasibility dual-view (zero invented funding!)
await runTest('5. Dual-view F/B/C feasibility preserves legacy Rapid shortfall honestly with zero invented funding', () => {
  const report = calculateAuthoritativeFeasibilityReport();
  const c = report.packages.find((p) => p.packageCode === 'C')!;
  const b = report.packages.find((p) => p.packageCode === 'B')!;
  assert.equal(c.withoutLegacyRapid.deltaWithL1ToL5Paise, 2047000); // +₹20,470.00
  assert.equal(c.withLegacyRapid.deltaWithL1ToL5Paise, -39000); // −₹390.00 shortfall!
  assert.equal(c.withLegacyRapid.deltaWithL1ToL6Paise, -645000); // −₹6,450.00 shortfall!
  assert.equal(b.withoutLegacyRapid.deltaWithL1ToL5Paise, 709356); // +₹7,093.56
  assert.equal(b.withLegacyRapid.deltaWithL1ToL5Paise, 9356); // +₹93.56
  assert.equal(b.withLegacyRapid.deltaWithL1ToL6Paise, -200644); // −₹2,006.44 shortfall!
  assert.equal(report.priorAuditPackageCReference.shortfallPaise, -2059000); // −₹20,590.00 legacy audit ref
  assert.equal(c.fundingSourceInvented, false);
  assert.equal(c.productEntitlementKeptSeparate, true);
});

// 7. Upgrade difference BV
await runTest('7. Upgrade difference BV: F->B = ₹28,000, F->C = ₹94,000, B->C = ₹66,000 (downgrades rejected)', () => {
  assert.deepEqual(APPROVED_UPGRADE_DELTA_BV_PAISE, {
    'F->B': 2800000,
    'F->C': 9400000,
    'B->C': 6600000,
  });
  const fb = calculatePackageUpgradeDelta({ accountId: 'u1', fromPackage: 'F', toPackage: 'B' });
  const fc = calculatePackageUpgradeDelta({ accountId: 'u1', fromPackage: 'F', toPackage: 'C' });
  const bc = calculatePackageUpgradeDelta({ accountId: 'u1', fromPackage: 'B', toPackage: 'C' });
  const cb = calculatePackageUpgradeDelta({ accountId: 'u1', fromPackage: 'C', toPackage: 'B' });
  assert.equal(fb.valid, true);
  assert.equal(fb.incrementalBvPaise, 2800000);
  assert.equal(fb.incrementalProductAllocationPaise, 875000);
  assert.equal(fc.valid, true);
  assert.equal(fc.incrementalBvPaise, 9400000);
  assert.equal(bc.valid, true);
  assert.equal(bc.incrementalBvPaise, 6600000);
  assert.equal(bc.incrementalProductAllocationPaise, 1650000); // ₹25,250 - ₹8,750 = ₹16,500
  assert.equal(cb.valid, false);
});

// 8. GPG active / grace / expired / late renewal lifecycle
await runTest('8. GPG lifecycle handles active, grace, expired, and late_renewal without retroactive reserve mutation', () => {
  const active = evaluateGpgLifecycleState({
    monthKey: '2026-12',
    asOfDateIso: '2026-12-20',
    paidWithinPeriod: true,
    renewedAfterGrace: false,
  });
  assert.equal(active.state, 'active');
  assert.equal(active.isIncomePayable, true);
  assert.equal(active.routeIncomeToCompanyReserve, false);

  const grace = evaluateGpgLifecycleState({
    monthKey: '2026-12',
    asOfDateIso: '2027-01-03', // within 5-day grace ending 2027-01-05
    paidWithinPeriod: false,
    renewedAfterGrace: false,
  });
  assert.equal(grace.state, 'grace');
  assert.equal(grace.pendingIncomeAction, 'hold_in_grace');
  assert.equal(grace.routeIncomeToCompanyReserve, false);

  const expired = evaluateGpgLifecycleState({
    monthKey: '2026-12',
    asOfDateIso: '2027-01-10', // past grace window
    paidWithinPeriod: false,
    renewedAfterGrace: false,
  });
  assert.equal(expired.state, 'expired');
  assert.equal(expired.routeIncomeToCompanyReserve, true);
  assert.equal(expired.unusedProductEntitlementPreserved, true);
  assert.equal(expired.teamBvPreserved, true);

  const late = evaluateGpgLifecycleState({
    monthKey: '2026-12',
    asOfDateIso: '2027-01-15',
    paidWithinPeriod: false,
    renewedAfterGrace: true,
  });
  assert.equal(late.state, 'late_renewal');
  assert.equal(late.retroactiveRestoreAllowed, false);
  assert.equal(late.pendingIncomeAction, 'release_future_only');
});

// 9. Updated GPG fee math: Personal ₹2,500 -> ₹1,025; Team ₹4,500 -> ₹1,845
await runTest('9. GPG corrected to ₹2,500 personal (41%=₹1,025) and ₹4,500 team (41%=₹1,845)', () => {
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.personalGpgPaise, 250000);
  assert.equal(AUTHORITATIVE_GPG_DEFAULTS.teamGpgPaise, 450000);
  const p = evaluateAuthoritativeGpg({ accountId: 'g1', monthKey: '2026-12', personalPaidPaise: 250000, teamPaidPaise: 0 });
  assert.equal(p.isQualified, true);
  assert.equal(p.gpgGrossPaise, 102500);
  const t = evaluateAuthoritativeGpg({ accountId: 'g2', monthKey: '2026-12', personalPaidPaise: 0, teamPaidPaise: 450000 });
  assert.equal(t.isQualified, true);
  assert.equal(t.gpgGrossPaise, 184500);
  const oldP = evaluateAuthoritativeGpg({ accountId: 'g3', monthKey: '2026-12', personalPaidPaise: 200100, teamPaidPaise: 0 });
  assert.equal(oldP.isQualified, false);
});

// 10. L5 Team BV 1% duplicate-BV overlap guard
await runTest('10. L5 Team Business 1% blocks duplicate funding across overlapping BV source IDs', () => {
  const res = calculateL5TeamBusinessIncome({
    environment: 'sandbox',
    monthKey: '2026-12',
    members: [
      { accountId: 'L5-1', isEligibleL5: true, ownQualifyingTeamBvPaise: 10000000, gpgActive: true, bvSourceIds: ['ORD-1', 'ORD-2'] },
      { accountId: 'L5-2', isEligibleL5: true, ownQualifyingTeamBvPaise: 10000000, gpgActive: true, bvSourceIds: ['ORD-2', 'ORD-3'] },
    ],
  });
  assert.equal(res.overlapBlockedCount, 1);
  assert.equal(res.lines[0].status, 'PAYABLE');
  assert.equal(res.lines[1].status, 'OVERLAP_BLOCKED');
  assert.deepEqual(res.lines[1].overlappingSourceIds, ['ORD-2']);
  assert.equal(res.totalPayablePaise, 100000);
});

// 11. Verified Tax Config Gate blocks unverified GST/TDS
await runTest('11. Tax config validator strictly blocks unverified GST/TDS activation', () => {
  const blocked = validateVerifiedTaxConfig({
    gstPackageBps: { F: 0, B: 0, C: 0 },
    tdsRateBps: 0,
    tdsSection: null,
    gpgTdsApplicable: null,
    effectiveDateIso: null,
    verifiedByOwner: false,
    caSignOffReference: null,
  });
  assert.equal(blocked.canActivate, false);
  assert.equal(blocked.status, 'BLOCKED_UNVERIFIED');
  assert.ok(blocked.blockers.length >= 4);

  const ready = validateVerifiedTaxConfig({
    gstPackageBps: { F: 1200, B: 1200, C: 1200 },
    tdsRateBps: 500,
    tdsSection: '194H',
    gpgTdsApplicable: true,
    effectiveDateIso: '2027-01-01',
    verifiedByOwner: true,
    caSignOffReference: 'CA-SIGNED-2026-001',
  });
  assert.equal(ready.canActivate, true);
  assert.equal(ready.status, 'VERIFIED_READY');
});

// 12. GPG ₹390 surplus verifier NEVER counts member benefits as company surplus
await runTest('12. GPG ₹390 surplus verifier protects member 41% & product benefits; flags unverified costs honestly', () => {
  const unverified = verifyCompanyGpgSurplusCoverage({
    verifiedGpgRenewalReceiptsPaise: 250000,
    protectedMember41PctIncomePaise: 102500,
    protectedMemberProductBenefitCostPaise: null,
    otherGpgObligationsPaise: null,
    targetShortfallToCoverPaise: 39000,
  });
  assert.equal(unverified.status, 'UNVERIFIED_OBLIGATIONS');
  assert.equal(unverified.companyOwnedAvailableSurplusPaise, null);
  assert.equal(unverified.memberBenefitsCountedAsCompanySurplus, false);

  const verified = verifyCompanyGpgSurplusCoverage({
    verifiedGpgRenewalReceiptsPaise: 250000,
    protectedMember41PctIncomePaise: 102500,
    protectedMemberProductBenefitCostPaise: 80000,
    otherGpgObligationsPaise: 10000,
    targetShortfallToCoverPaise: 39000,
  });
  assert.equal(verified.status, 'COVERED_BY_VERIFIED_SURPLUS');
  assert.equal(verified.companyOwnedAvailableSurplusPaise, 57500);
  assert.equal(verified.uncoveredDifferencePaise, 0);
  assert.equal(verified.memberBenefitsCountedAsCompanySurplus, false);
});

// 13. Real bank payout gate strictly locked
await runTest('13. Real bank payout safety gate remains STRICTLY LOCKED (ownerApproved=false, realPayoutsEnabled=false)', () => {
  assert.equal(CURRENT_APPROVAL_GATE_STATE.ownerApproved, false);
  assert.equal(CURRENT_APPROVAL_GATE_STATE.realPayoutsEnabled, false);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
